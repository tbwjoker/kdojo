from __future__ import annotations

import argparse
from datetime import date, datetime, timedelta
import json
import math
from pathlib import Path
import re
import sqlite3
from threading import RLock
from typing import Literal
from uuid import uuid4

import duckdb
from fastapi import FastAPI, HTTPException, Query
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
import uvicorn



def missing(message='股票或交易日不存在'):
    raise HTTPException(404, detail=message)


class JournalInput(BaseModel):
    quiz_id: str = Field(min_length=1, max_length=128)
    mode: Literal['daily', 'minute']
    code: str = Field(pattern=r'^\d{6}\.(SH|SZ|BJ)$')
    date: date
    step_date: date
    step_time: str | None = Field(default=None, pattern=r'^\d{2}:\d{2}$')
    action: Literal['buy', 'sell', 'hold', 'flat']
    confidence: int = Field(ge=1, le=5)
    note: str = Field(default='', max_length=10000)
    sentiment_snapshot: dict | None = None


class Repository:
    def __init__(self, store: Path, journal_path: Path | None = None):
        self.store = store
        self.lock = RLock()
        self.connection = duckdb.connect(config={'threads': 2})
        for name, pattern in [('daily', 'daily/*.parquet'), ('flags', 'daily_flags/*.parquet'),
                              ('sentiment', 'sentiment.parquet'), ('names', 'names.parquet'),
                              ('minute_index', 'minute_index.parquet')]:
            path = str(store / pattern).replace("'", "''")
            if list(store.glob(pattern)):
                self.connection.execute(f"CREATE VIEW {name} AS SELECT * FROM read_parquet('{path}', hive_partitioning=false)")
        if not (store / 'names.parquet').exists():
            self.connection.execute('CREATE TABLE names (code VARCHAR, name VARCHAR)')
        if not (store / 'minute_index.parquet').exists():
            self.connection.execute('CREATE TABLE minute_index (code VARCHAR, month VARCHAR, first DATE, last DATE, rows BIGINT)')
        self.connection.execute('''CREATE VIEW bars AS SELECT daily_record.*, name_record.name,
            flag.* EXCLUDE (code,date) FROM daily daily_record LEFT JOIN flags flag USING (code,date)
            LEFT JOIN names name_record USING (code)''')
        self.sqlite = sqlite3.connect(str(journal_path) if journal_path else ':memory:', check_same_thread=False)
        self.sqlite.execute('''CREATE TABLE IF NOT EXISTS journal (
            id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            payload TEXT NOT NULL)''')
        self.sqlite.commit()

    def query(self, sql, parameters=()):
        with self.lock:
            cursor = self.connection.execute(sql, parameters)
            columns = [description[0] for description in cursor.description]
            return [dict(zip(columns, values)) for values in cursor.fetchall()]

    def bar(self, code, day):
        rows = self.query('SELECT * FROM bars WHERE code=? AND date=?', [code, day])
        if not rows:
            missing()
        return rows[0]

    def minute(self, code, day):
        if not re.fullmatch(r'\d{6}\.(SH|SZ)', code):
            missing()
        path = self.store / 'minute' / str(day)[:7] / f'{code}.parquet'
        if not path.exists():
            missing('该股票或日期没有分钟数据')
        rows = self.query('''SELECT strftime(datetime, '%H:%M') AS time,
            open_cents / 100.0 AS open, high_cents / 100.0 AS high,
            low_cents / 100.0 AS low, close_cents / 100.0 AS close, volume, amount
            FROM read_parquet(?, hive_partitioning=false) WHERE date=? ORDER BY datetime''', [str(path), day])
        if not rows:
            missing('该股票或日期没有分钟数据')
        return rows

    def snapshot(self, mode, day):
        if mode == 'minute':
            rows = self.query('SELECT * FROM sentiment WHERE date < ? ORDER BY date DESC LIMIT 1', [day])
        else:
            rows = self.query('SELECT * FROM sentiment WHERE date=?', [day])
        if not rows:
            return None
        row = rows[0]
        row['date'] = str(row['date'])
        row['board_ladder'] = json.loads(row['board_ladder'])
        return row

    def outcome(self, entry):
        day = date.fromisoformat(entry['step_date'])
        current = self.bar(entry['code'], day)
        following = self.query('SELECT min(date) AS date FROM sentiment WHERE date > ?', [day])[0]['date']
        unavailable = {'available': False, 'correct': None, 'message': '次日数据未到或次日停牌，不能评估'}
        if following is None:
            return unavailable
        rows = self.query('SELECT * FROM daily WHERE code=? AND date=?', [entry['code'], following])
        if not rows:
            return unavailable
        following_bar = rows[0]
        entry_price = current['close']
        execution_time = None
        if entry['mode'] == 'minute':
            rows = self.minute(entry['code'], day)
            execution = next((row for row in rows if row['time'] > (entry.get('step_time') or '99:99')), None)
            step_time = entry.get('step_time')
            expected = '13:01' if step_time == '11:30' else (
                datetime.fromisoformat(f'{day}T{step_time}') + timedelta(minutes=1)).strftime('%H:%M')
            if execution is None or execution['time'] != expected:
                return {'available': False, 'correct': None, 'message': '下一交易分钟缺失或已经收盘，无法成交'}
            entry_price = execution['open']
            execution_time = execution['time']
        if entry_price <= 0:
            return unavailable
        open_return = (following_bar['open'] / entry_price - 1) * 100
        close_return = (following_bar['close'] / entry_price - 1) * 100
        comparison = open_return if entry['mode'] == 'minute' else close_return
        bullish = entry['action'] in ('buy', 'hold')
        return {'available': True, 'next_date': str(following), 'entry_price': entry_price,
                'execution_time': execution_time, 'next_open': following_bar['open'],
                'next_close': following_bar['close'], 'next_open_ret': open_return,
                'next_close_ret': close_return, 'correct': comparison > 0 if bullish else comparison <= 0}

    def journal(self, limit=None):
        with self.lock:
            sql = 'SELECT id, created_at, payload FROM journal ORDER BY id DESC'
            rows = self.sqlite.execute(sql + (' LIMIT ?' if limit else ''), [limit] if limit else []).fetchall()
        return [{'id': identifier, 'created_at': created, **json.loads(payload)} for identifier, created, payload in rows]


def create_app(store: Path, journal_path: Path | None = None, web_dir: Path | None = None):
    repository = Repository(Path(store), journal_path)
    app = FastAPI(title='短线回放训练器（仅本机）')
    app.state.repository = repository

    @app.exception_handler(HTTPException)
    async def http_error(request, exception):
        return JSONResponse({'message': exception.detail}, status_code=exception.status_code)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request, exception):
        return JSONResponse({'message': '请求参数格式错误，请检查日期、代码和字段范围'}, status_code=422)

    @app.get('/api/meta')
    def meta():
        daily = repository.query('SELECT min(date) AS first, max(date) AS last FROM daily')[0]
        minute = repository.query('SELECT min(first) AS first, max(last) AS last FROM minute_index')[0]
        return {'daily_range': list(daily.values()), 'minute_range': list(minute.values())}

    @app.get('/api/days')
    def days(start: date | None = None, end: date | None = None):
        rows = repository.query('''SELECT date FROM sentiment WHERE (? IS NULL OR date >= ?)
            AND (? IS NULL OR date <= ?) ORDER BY date''', [start, start, end, end])
        if not rows:
            missing('区间内没有交易日')
        return [row['date'] for row in rows]

    @app.get('/api/sentiment')
    def sentiment(start: date | None = None, end: date | None = None):
        rows = repository.query('''SELECT * FROM sentiment WHERE (? IS NULL OR date >= ?)
            AND (? IS NULL OR date <= ?) ORDER BY date''', [start, start, end, end])
        if not rows:
            missing('区间内没有情绪数据')
        for row in rows:
            row['board_ladder'] = json.loads(row['board_ladder'])
        return rows

    @app.get('/api/ladder/{day}')
    def ladder(day: date):
        if not repository.query('SELECT date FROM sentiment WHERE date=?', [day]):
            missing('交易日不存在')
        return repository.query('''SELECT code, coalesce(name,code) AS name, board, is_limit_up, broken,
            pct_chg, amount * 1000 AS amount, turnover, circ_mv * 10000 AS circ_mv FROM bars WHERE date=? AND (is_limit_up OR broken)
            ORDER BY board DESC, amount DESC, code''', [day])

    @app.get('/api/daily/{code}')
    def daily(code: str, asof: date, n: int = Query(250, ge=1, le=2000), adj: Literal['qfq', 'none'] = 'qfq'):
        reference = repository.bar(code, asof)
        if adj == 'qfq' and not reference['hfq']:
            missing('缺少光标日复权因子，不能安全复权')
        rows = repository.query('''SELECT date,open,high,low,close,volume,amount,pct_chg,turnover,
            limit_up,limit_down,is_limit_up,board,hfq FROM bars WHERE code=? AND date<=?
            ORDER BY date DESC LIMIT ?''', [code, asof, n])
        for row in rows:
            factor = row.pop('hfq')
            if adj == 'qfq':
                if not factor:
                    missing('历史复权因子缺失')
                scale = factor / reference['hfq']
                for field in ['open', 'high', 'low', 'close', 'limit_up', 'limit_down']:
                    if row[field] is not None:
                        row[field] *= scale
            for field in ['limit_up', 'limit_down']:
                if row[field] is not None and not math.isfinite(row[field]):
                    row[field] = None
        return {'code': code, 'name': reference['name'] or code, 'bars': list(reversed(rows))}

    @app.get('/api/minute/{code}/{day}')
    def minute(code: str, day: date):
        reference = repository.bar(code, day)
        rows = repository.minute(code, day)
        return {'code': code, 'name': reference['name'] or code, 'date': day,
                'pre_close': reference['pre_close'],
                'limit_up': reference['limit_up'] if math.isfinite(reference['limit_up'] or float('nan')) else None,
                'limit_down': reference['limit_down'] if math.isfinite(reference['limit_down'] or float('nan')) else None,
                'bars': rows}

    @app.get('/api/quiz/random')
    def quiz(mode: Literal['daily', 'minute'] = 'daily',
             pool: Literal['all', 'limitup', 'broken', 'first_board', 'board2plus'] = 'all',
             start: date | None = None, end: date | None = None):
        condition = {'all': 'true', 'limitup': 'is_limit_up', 'broken': 'broken',
                     'first_board': 'first_board', 'board2plus': 'board>=2'}[pool]
        if mode == 'daily':
            query = f'''WITH candidates AS (SELECT *, row_number() OVER (PARTITION BY code ORDER BY date) AS position,
                count(*) OVER (PARTITION BY code) AS total FROM bars)
                SELECT code,date FROM candidates WHERE position>=121 AND total-position>=30 AND {condition}
                AND (? IS NULL OR date>=?) AND (? IS NULL OR date<=?) ORDER BY random() LIMIT 1'''
        else:
            query = f'''SELECT flag.code,flag.date FROM flags flag JOIN minute_index minute_metadata
                ON flag.code=minute_metadata.code AND strftime(flag.date,'%Y-%m')=minute_metadata.month
                AND flag.date BETWEEN minute_metadata.first AND minute_metadata.last
                WHERE {condition} AND (? IS NULL OR flag.date>=?) AND (? IS NULL OR flag.date<=?)
                ORDER BY random() LIMIT 100'''
        candidates = repository.query(query, [start, start, end, end])
        for candidate in candidates:
            if mode == 'minute':
                try:
                    repository.minute(candidate['code'], candidate['date'])
                except HTTPException:
                    continue
            return {'quiz_id': str(uuid4()), 'mode': mode, **candidate}
        missing('该区间和题池没有符合历史长度要求的题目')

    @app.post('/api/journal')
    def add_journal(entry: JournalInput):
        repository.bar(entry.code, entry.date)
        repository.bar(entry.code, entry.step_date)
        if entry.step_date < entry.date:
            raise HTTPException(422, '判断日期不能早于题目起点')
        if entry.mode == 'minute':
            if entry.step_date != entry.date or entry.step_time is None:
                raise HTTPException(422, '分时判断必须指定当日 step_time')
            if entry.step_time not in {row['time'] for row in repository.minute(entry.code, entry.step_date)}:
                missing('分钟光标不存在')
        payload = entry.model_dump(mode='json')
        payload['sentiment_snapshot'] = repository.snapshot(entry.mode, entry.step_date)
        with repository.lock:
            cursor = repository.sqlite.execute('INSERT INTO journal(payload) VALUES (?)', [json.dumps(payload, ensure_ascii=False)])
            repository.sqlite.commit()
        return {'id': cursor.lastrowid}

    @app.get('/api/journal')
    def journal(limit: int = Query(200, ge=1, le=10000)):
        entries = repository.journal(limit)
        return [{**entry, 'outcome': repository.outcome(entry)} for entry in entries]

    @app.get('/api/journal/stats')
    def stats():
        entries = repository.journal()
        categories = {'by_mode': {}, 'by_action': {}, 'by_sentiment': {}}
        total = {'count': len(entries), 'evaluated': 0, 'correct': 0, 'accuracy': None}
        for entry in entries:
            outcome = repository.outcome(entry)
            snapshot = entry.get('sentiment_snapshot') or {}
            broken = snapshot.get('broken_rate')
            bucket = '未知' if broken is None else '炸板率<20%' if broken < .2 else '炸板率20%-40%' if broken < .4 else '炸板率≥40%'
            total['evaluated'] += int(outcome['available'])
            total['correct'] += int(outcome.get('correct') is True)
            for category, key in [('by_mode', entry['mode']), ('by_action', entry['action']), ('by_sentiment', bucket)]:
                group = categories[category].setdefault(key, {'count': 0, 'evaluated': 0, 'correct': 0, 'accuracy': None})
                group['count'] += 1
                group['evaluated'] += int(outcome['available'])
                group['correct'] += int(outcome.get('correct') is True)
        for group in [total, *(group for category in categories.values() for group in category.values())]:
            if group['evaluated']:
                group['accuracy'] = group['correct'] / group['evaluated']
        return {'total': total, **categories}

    @app.get('/api/journal/{identifier}/outcome')
    def outcome(identifier: int):
        with repository.lock:
            row = repository.sqlite.execute('SELECT payload FROM journal WHERE id=?', [identifier]).fetchone()
        if row is None:
            missing('日志不存在')
        return repository.outcome(json.loads(row[0]))

    if web_dir is not None and web_dir.is_dir():
        app.mount('/', StaticFiles(directory=web_dir, html=True), name='web')

    return app


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--store', type=Path, required=True)
    parser.add_argument('--journal', type=Path, help='SQLite file outside store; default is an in-memory journal')
    parser.add_argument('--web-dir', type=Path)
    args = parser.parse_args()
    uvicorn.run(create_app(args.store, args.journal, args.web_dir), host='127.0.0.1', port=8765)


if __name__ == '__main__':
    main()
