from __future__ import annotations

import argparse
from contextlib import closing, contextmanager, ExitStack
from datetime import date, datetime, time as clock_time, timedelta
import fcntl
import gzip
import hashlib
from io import BytesIO
import json
import logging
import math
import os
from pathlib import Path
import shutil
import runpy
import sys
import tempfile
import time
from zoneinfo import ZoneInfo
from urllib.parse import urljoin, urlsplit

import duckdb
import numpy as np
import pyarrow as pa
import pyarrow.compute as ac
import pyarrow.parquet as pq
import requests
from openpyxl import load_workbook

from replay_pipeline.build import atomic_json, build_flags, write_table
from replay_pipeline.rules import cents, limit_cents
from replay_pipeline.baostock_source import BaostockSource, SOURCE_VERSION
from replay_pipeline.network import check_refusal, retry_transient
from replay_pipeline.tencent import (RateLimited, SourceError, UpdateStopped, aggregate_daily, fetch_minutes,
                                     fetch_quotes, fetch_timeline, normalize_minutes, snapshot_daily)

LOG = logging.getLogger('update_daily')
SHANGHAI = ZoneInfo('Asia/Shanghai')
BENCHMARK = date(2026, 11, 20)
MINUTE_VALIDATION_VERSION = 2
MINUTE_WINDOW_DAYS = 5
MINUTE_RATE_THRESHOLDS = {'open_cents': .90, 'high_cents': .90, 'low_cents': .90,
                          'close_cents': .995, 'volume': .995, 'amount': .95}
SSE_URL = 'https://query.sse.com.cn/sseQuery/commonQuery.do'
SZSE_URL = 'https://www.szse.cn/api/report/ShowReport'
BSE_URL = 'https://www.bse.cn/nqxxController/nqxxCnzq.do'


class SerialClient:
    def __init__(self, gap=0.4):
        self.gap = max(0.4, gap)
        self.last_finished = 0.0
        self.requests = 0
        self.xgb_requests = 0
        self.baostock_requests = 0
        self.retries = 0
        self.baostock_retries = 0
        self.cache_hits = 0
        self.errors = 0
        self.network_seconds = 0.0
        self.session = requests.Session()
        self.session.trust_env = False
        proxy = os.environ.get('KDOJO_PROXY')
        if proxy:
            self.session.proxies = {'http': proxy, 'https': proxy}
        self.session.headers.update({'User-Agent': 'Mozilla/5.0', 'Referer': 'https://gu.qq.com/'})
        self.session.mount('https://', requests.adapters.HTTPAdapter(max_retries=0))

    def fail(self, reason):
        self.errors += 1
        if self.errors >= 3:
            raise UpdateStopped(f'连续 {self.errors} 次错误：{reason}；整次运行停止')
        raise SourceError(reason)

    def request(self, url, params, method='GET', headers=None):
        for redirect in range(4):
            response = self.request_once(url, params, method, headers)
            if response.status_code not in (301, 302, 303, 307, 308):
                return response
            target = urljoin(url, response.headers.get('Location', ''))
            if redirect == 3 or not response.headers.get('Location') or urlsplit(target).hostname != urlsplit(url).hostname:
                raise UpdateStopped('官方接口重定向循环或跨域，停止请求')
            url = target
            if response.status_code in (301, 302, 303):
                method, params = 'GET', {}
        raise UpdateStopped('重定向次数超限')

    def request_once(self, url, params, method='GET', headers=None):
        try:
            return retry_transient(lambda: self.request_attempt(url, params, method, headers),
                                   url.split('?')[0], self.record_retry)
        except requests.RequestException as error:
            raise UpdateStopped(f'{url.split("?")[0]} 请求错误 {type(error).__name__}；不重试') from None

    def record_retry(self):
        self.retries += 1

    def request_attempt(self, url, params, method='GET', headers=None):
        gap = max(self.gap, 2.) if 'xuangubao.cn' in url else (max(self.gap, 1.) if '.gtimg.cn' in url else self.gap)
        time.sleep(max(0, gap - (time.monotonic() - self.last_finished)))
        self.requests += 1
        started = time.monotonic()
        try:
            response = self.session.request(method, url, params=params if method == 'GET' else None,
                data=params if method == 'POST' else None, headers=headers,
                timeout=(10, 40), allow_redirects=False)
            check_refusal(response, url.split('?')[0])
            if response.status_code >= 500:
                raise UpdateStopped(f'{url} HTTP {response.status_code}；立即停止，不重试')
            if response.status_code in (301, 302, 303, 307, 308):
                return response
            if response.status_code != 200:
                self.fail(f'HTTP {response.status_code}')
            if not response.content.strip():
                raise UpdateStopped(f'{url} 空响应；立即停止，不重试')
            return response
        finally:
            self.last_finished = time.monotonic()
            self.network_seconds += self.last_finished - started

    def get(self, url, params, headers=None):
        response = self.request(url, params, headers=headers)
        try:
            payload = response.json()
        except ValueError:
            self.fail('响应不是合法 JSON')
        if not isinstance(payload, dict):
            self.fail('JSON 顶层不是对象')
        if payload.get('code', 0) not in (0, '0'):
            self.fail('行情接口业务状态异常')
        self.errors = 0
        return payload

    def close(self):
        self.session.close()


def exchange_entry(code, name, listing, suffix):
    symbol = str(code).strip().zfill(6)
    if len(symbol) != 6 or not symbol.isdigit() or not name:
        raise UpdateStopped(f'{suffix} 官方名单字段无效')
    if listing in (None, '', '-', '--'):
        listed = None
    elif isinstance(listing, datetime):
        listed = listing.date()
    elif isinstance(listing, date):
        listed = listing
    else:
        listed = date.fromisoformat(str(listing).strip()[:10].replace('/', '-'))
    return f'{symbol}.{suffix}', {'name': str(name).strip(), 'listing_date': listed}


def parse_sse(payload):
    rows = payload.get('result')
    if not isinstance(rows, list) or not rows:
        raise UpdateStopped('上交所股票名单为空')
    total = int((payload.get('pageHelp') or {}).get('total', len(rows)))
    if total != len(rows):
        raise UpdateStopped('上交所股票名单分页不完整')
    return dict(exchange_entry(row.get('A_STOCK_CODE') or row.get('SEC_CODE_A') or row.get('SEC_CODE') or row.get('COMPANY_CODE'),
                row.get('COMPANY_ABBR') or row.get('SEC_NAME_A') or row.get('SEC_NAME_CN'), row.get('LISTING_DATE'), 'SH') for row in rows)


def parse_szse(content):
    workbook = load_workbook(BytesIO(content), read_only=True, data_only=True)
    try:
        workbook.active.reset_dimensions()
        rows = iter(workbook.active.values)
        header = [str(value or '').strip().replace(' ', '') for value in next(rows)]
        required = ['A股代码', 'A股简称', 'A股上市日期']
        if any(field not in header for field in required):
            raise UpdateStopped('深交所 XLSX 缺少 A 股列')
        positions = [header.index(field) for field in required]
        result = dict(exchange_entry(*(row[position] for position in positions), 'SZ')
                      for row in rows if row[positions[0]] is not None)
        if not result:
            raise UpdateStopped('深交所股票名单为空')
        return result
    finally:
        workbook.close()


def parse_bse(text):
    stripped = text.strip()
    if not stripped.startswith('['):
        opening, closing = stripped.find('(['), stripped.rfind(']')
        if opening < 0 or closing < opening:
            raise UpdateStopped('北交所响应不是股票名单')
        stripped = stripped[opening + 1:closing + 1]
    else:
        stripped = stripped.rstrip(';')
    payload = json.loads(stripped)
    if not isinstance(payload, list) or len(payload) != 1 or not isinstance(payload[0], dict):
        raise UpdateStopped('北交所股票名单格式变化')
    data = payload[0]
    rows = data.get('content')
    pages = int(data.get('totalPages', 0))
    if not rows or pages < 1:
        raise UpdateStopped('北交所股票名单为空')
    result = dict(exchange_entry(row['xxzqdm'], row['xxzqjc'],
                  row.get('xxssrq') or row.get('ssrq'), 'BJ') for row in rows)
    return result, pages, int(data.get('totalElements', 0))


def fetch_official_stocks(client):
    result = {}
    for stock_type in ('1', '8'):
        payload = client.get(SSE_URL, {'STOCK_TYPE': stock_type, 'REG_PROVINCE': '', 'CSRC_CODE': '',
            'STOCK_CODE': '', 'sqlId': 'COMMON_SSE_CP_GPJCTPZ_GPLB_GP_L', 'COMPANY_STATUS': '2,4,5,7,8',
            'type': 'inParams', 'isPagination': 'true', 'pageHelp.pageSize': 10000, 'pageHelp.pageNo': 1,
            'pageHelp.beginPage': 1, 'pageHelp.endPage': 1, 'pageHelp.cacheSize': 1},
            headers={'Referer': 'https://www.sse.com.cn/assortment/stock/list/share/'})
        result.update(parse_sse(payload))
    response = client.request(SZSE_URL, {'SHOWTYPE': 'xlsx', 'CATALOGID': '1110', 'TABKEY': 'tab1'},
                              headers={'Referer': 'https://www.szse.cn/market/product/stock/list/index.html'})
    result.update(parse_szse(response.content))
    client.errors = 0
    beijing = {}
    page, pages, total = 0, 1, 0
    while page < pages:
        response = client.request(BSE_URL, {'page': page, 'typejb': 'T', 'xxfcbj[]': '2', 'xxzqdm': '',
            'sortfield': 'xxzqdm', 'sorttype': 'asc', 'pageSize': 10000}, method='POST',
            headers={'Referer': 'https://www.bse.cn/nq/listedcompany.html'})
        entries, pages, total = parse_bse(response.text)
        if set(entries) & set(beijing):
            raise UpdateStopped('北交所股票名单分页重复')
        beijing.update(entries)
        client.errors = 0
        page += 1
    if total and total != len(beijing):
        raise UpdateStopped('北交所股票名单分页不完整')
    result.update(beijing)
    LOG.info('官方股票名单 SH=%s SZ=%s BJ=%s', *(sum(code.endswith(suffix) for code in result) for suffix in ('.SH', '.SZ', '.BJ')))
    return result


def closed_calendar(source, start, now):
    return source.calendar(start, now)


def trading_calendar(store, extra_days=()):
    path = store / 'sentiment.parquet'
    days = set(pq.read_table(path, columns=['date'])['date'].to_pylist()) if path.exists() else set()
    return sorted(days | set(extra_days))


def trading_days_between(calendar, start, end):
    """calendar 中 start < d <= end 的交易日数。"""
    import bisect
    return bisect.bisect_right(calendar, end) - bisect.bisect_right(calendar, start)


def extend_factor(row, previous, listing_date=None, calendar=None):
    if not row.get('pre_close') or row['pre_close'] <= 0:
        raise UpdateStopped(f'{row["code"]} {row["date"]} 缺少可靠昨收，禁止递推因子')
    beijing = row['code'].endswith('.BJ')
    if previous is None:
        if listing_date == row['date']:
            return {**row, 'hfq': 1.0, 'listing_date': listing_date, 'listing_age': 1}
        # 北交所：上市日落在我们拿不到数据的缺口里，从第一条可得日线起以 hfq=1 起算
        if beijing and listing_date is None:
            # 北交所官方名单不给上市日；缺口内新上市的股票从首条可得日线起算，上市天数未知
            LOG.warning('BEIJING_LATE_INIT %s 无上市日、无历史日线，首条 %s，hfq 从 1 起算', row['code'], row['date'])
            return {**row, 'hfq': 1.0, 'listing_date': None, 'listing_age': None}
        if beijing and calendar and listing_date and listing_date < row['date']:
            age = trading_days_between(calendar, listing_date, row['date']) + 1
            LOG.warning('BEIJING_LATE_INIT %s 上市 %s 首条日线 %s，hfq 从 1 起算', row['code'], listing_date, row['date'])
            return {**row, 'hfq': 1.0, 'listing_date': listing_date, 'listing_age': age}
        raise UpdateStopped(f'{row["code"]} 缺少历史基准，不能当作新股初始化')
    factor = previous.get('hfq')
    steps = trading_days_between(calendar, previous['date'], row['date']) if calendar else 1
    if beijing and steps > 1:
        # 北交所缺口：缺口内昨收未知，跨缺口价格比不是除权比例；假定缺口内无除权，沿用因子
        LOG.warning('BEIJING_FACTOR_CARRY %s %s -> %s 跨 %s 个交易日，沿用 hfq', row['code'], previous['date'], row['date'], steps)
    elif factor is not None and math.isfinite(factor):
        factor *= previous['close'] / row['pre_close']
    else:
        factor = None
    age = previous.get('listing_age')
    return {**row, 'hfq': factor, 'listing_date': previous.get('listing_date'),
            'listing_age': age + 1 if age is not None else None}  # 与 build.py 一致：按已有日线行数计


def validate_overlap(source, stored, stored_flags):
    fresh = {row['code']: row for row in source}
    old = {row['code']: row for row in stored}
    flags = {row['code']: row for row in stored_flags}
    common = sorted(fresh.keys() & old.keys() & flags.keys())
    report = {'date': str(BENCHMARK), 'source_rows': len(fresh), 'store_rows': len(old),
              'matched_rows': len(common), 'coverage': len(common) / max(1, len(old)), 'metrics': {}}
    for field, absolute, relative in [('close', .005, 0), ('pre_close', .005, 0),
                                       ('volume', 1.01, .0001), ('amount', .001, .0001)]:
        expected = np.array([old[code][field] for code in common], dtype=float)
        actual = np.array([fresh[code][field] for code in common], dtype=float)
        matches = np.isclose(actual, expected, rtol=relative, atol=absolute)
        nonzero = (expected > 0) & np.isfinite(actual)
        report['metrics'][field] = {'rate': float(matches.mean()) if common else 0,
            'absolute_tolerance': absolute, 'relative_tolerance': relative,
            'median_source_store_ratio': float(np.median(actual[nonzero] / expected[nonzero])) if nonzero.any() else None}
    matches = []
    positive_matches = []
    for code in common:
        row, saved = fresh[code], flags[code]
        if row.get('pre_close') is None or row['pre_close'] <= 0:
            matches.append(False)
            if saved['is_limit_up']:
                positive_matches.append(False)
            continue
        rate = .3 if code.endswith('.BJ') else (.2 if code.startswith(('30', '68')) else (.05 if saved['is_st'] else .1))
        upper = int(limit_cents(row['pre_close'], rate))
        lower = int(limit_cents(row['pre_close'], -rate))
        defined = not saved['unlimited'] and int(cents(row['high'])) <= upper and int(cents(row['low'])) >= lower
        sealed = defined and int(cents(row['close'])) == upper
        matches.append(sealed == saved['is_limit_up'])
        if sealed or saved['is_limit_up']:
            positive_matches.append(sealed == saved['is_limit_up'])
    report['metrics']['is_limit_up'] = {'rate': float(np.mean(matches)) if matches else 0,
                                      'positive_agreement': float(np.mean(positive_matches)) if positive_matches else 1,
                                      'st_basis': 'stored causal proxy; IPO exclusion from stored flags'}
    report['passed'] = (report['coverage'] >= .99 and all(metric['rate'] >= .99 for metric in report['metrics'].values())
                        and report['metrics']['is_limit_up']['positive_agreement'] >= .95)
    return report


def append_table(path, incoming, keys, sort_keys, row_group_size=65536, *, replace_keys=False):
    if not incoming.num_rows:
        return False
    connection = duckdb.connect()
    temporary = path.with_suffix('.tmp')
    try:
        connection.register('incoming', incoming)
        columns = ', '.join(f'"{column}"' for column in keys)
        if connection.sql(f'SELECT count(*) FROM (SELECT {columns} FROM incoming GROUP BY {columns} HAVING count(*) > 1)').fetchall()[0][0]:
            raise UpdateStopped('待追加数据存在重复键')
        if path.exists():
            schema = pq.read_schema(path)
            connection.unregister('incoming')
            connection.register('incoming', incoming.cast(schema))
            connection.read_parquet(str(path)).create_view('existing')
            condition = ' AND '.join(f'incoming."{column}" IS NOT DISTINCT FROM existing."{column}"' for column in keys)
            if replace_keys:
                query = f'SELECT existing.* FROM existing ANTI JOIN incoming ON {condition} UNION ALL SELECT * FROM incoming'
            else:
                connection.sql(f'SELECT incoming.* FROM incoming ANTI JOIN existing ON {condition}').create_view('new_rows')
                if connection.sql('SELECT count(*) FROM new_rows').fetchall()[0][0] == 0:
                    return False
                query = 'SELECT * FROM existing UNION ALL SELECT * FROM new_rows'
        else:
            query = 'SELECT * FROM incoming'
        ordering = ', '.join(f'"{column}"' for column in sort_keys)
        result = connection.sql(f'{query} ORDER BY {ordering}')
        path.parent.mkdir(parents=True, exist_ok=True)
        if row_group_size < 2048:
            write_table(result.to_arrow_table(), path, row_group_size=row_group_size)
        else:
            result.write_parquet(str(temporary), compression='zstd', row_group_size=row_group_size)
            temporary.replace(path)
        return True
    finally:
        connection.close()
        temporary.unlink(missing_ok=True)


@contextmanager
def store_lock(store):
    with (store / '.daily-update.lock').open('a') as stream:
        try:
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise UpdateStopped('同一 store 已有每日更新进程') from None
        try:
            yield
        finally:
            fcntl.flock(stream, fcntl.LOCK_UN)


def restore_transaction(store):
    journal = store / 'update_transaction.json'
    if not journal.exists():
        return
    record = json.loads(journal.read_text())
    for item in record['files']:
        target = store / item['relative']
        if item['backup'] is None:
            target.unlink(missing_ok=True)
        else:
            temporary = target.with_suffix('.restore.tmp')
            try:
                shutil.copy2(item['backup'], temporary)
                temporary.replace(target)
            finally:
                temporary.unlink(missing_ok=True)
    journal.unlink()
    LOG.warning('已回滚未完成事务：%s', record['backup_root'])


class StoreTransaction:
    def __init__(self, store, backup_root):
        self.store = store
        self.backup_root = backup_root / datetime.now(SHANGHAI).strftime('%H%M%S-%f')
        self.temporary = tempfile.TemporaryDirectory(prefix='.daily-update-', dir=store)
        self.stage = Path(self.temporary.name)
        for directory in ('daily', 'daily_flags', 'flag_state'):
            (self.stage / directory).mkdir()
            for path in (store / directory).glob('*.parquet'):
                (self.stage / directory / path.name).symlink_to(path)
        for name in ('sentiment.parquet', 'names.parquet', 'minute_index.parquet', 'factors.parquet',
                     'flags_manifest.json', 'build_manifest.json'):
            path = store / name
            if path.exists():
                (self.stage / name).symlink_to(path)

    def commit(self):
        changes = sorted(path for path in self.stage.rglob('*') if path.is_file() and not path.is_symlink())
        record = {'backup_root': str(self.backup_root), 'files': []}
        for source in changes:
            relative = source.relative_to(self.stage)
            target = self.store / relative
            backup = self.backup_root / relative
            if target.exists():
                backup.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(target, backup)
            record['files'].append({'relative': str(relative), 'backup': str(backup) if target.exists() else None})
        atomic_json(self.store / 'update_transaction.json', record)
        try:
            for source in changes:
                target = self.store / source.relative_to(self.stage)
                target.parent.mkdir(parents=True, exist_ok=True)
                source.replace(target)
            (self.store / 'update_transaction.json').unlink()
        except BaseException:
            restore_transaction(self.store)
            raise
        LOG.info('提交 %s 个文件；备份 %s', len(changes), self.backup_root)

    def close(self):
        self.temporary.cleanup()


def read_day(store, directory, day):
    return pq.read_table(store / directory / f'{day.year}.parquet', filters=[('date', '=', day)]).to_pylist()


def latest_rows(store, before=None, codes=None):
    connection = duckdb.connect()
    try:
        connection.read_parquet(str(store / 'daily/*.parquet')).create_view('daily_history')
        restriction = 'WHERE date < ? AND code IN (SELECT unnest(?))' if before else ''
        return connection.sql(f'SELECT * FROM daily_history {restriction} QUALIFY '
                              'row_number() OVER (PARTITION BY code ORDER BY date DESC)=1',
                              params=[before, codes] if before else None).to_arrow_table().to_pylist()
    finally:
        connection.close()


def progress(client, phase, position, total, started):
    if position % 25 == 0 or position == total:
        elapsed = time.monotonic() - started
        remaining = elapsed / max(position, 1) * (total - position)
        LOG.info('%s %s/%s，阶段耗时 %.1f 分钟，预计剩余 %.1f 分钟，请求 %s',
                 phase, position, total, elapsed / 60, remaining / 60, client.requests)


def collect_minutes(client, transaction, day, universe, names, cache, daily_codes):
    stage, store = transaction.stage, transaction.store
    schema_paths = (store / 'minute').glob('*/*.parquet')
    sample = next(schema_paths, None)
    if sample is None:
        raise UpdateStopped('store 缺少分钟样例 schema')
    schema = pq.read_schema(sample)
    index = {(row['code'], row['month']): row for row in pq.read_table(store / 'minute_index.parquet').to_pylist()}
    summary = {'pool': len(universe), 'daily_stocks': len(daily_codes), 'available': 0,
               'daily_available': 0, 'complete': 0, 'rows': 0, 'missing': [], 'partial': [], 'errors': []}
    started = time.monotonic()
    for position, code in enumerate(sorted(universe), 1):
        cached = cache / f'{code}.parquet'
        if not cached.exists():
            raise UpdateStopped(f'{code} 分钟缓存缺失；当日不提交')
        rows = pq.read_table(cached, filters=[('date', '=', day)]).to_pylist()
        if rows:
            summary['available'] += 1
            summary['daily_available'] += int(code in daily_codes)
            summary['rows'] += len(rows)
            complete = len(rows) >= 240 and rows[-1]['datetime'].time() == clock_time(15)
            summary['complete'] += int(complete)
            if not complete:
                summary['partial'].append(code)
        else:
            summary['missing'].append(code)
            LOG.warning('MINUTE_MISSING %s %s：公开分钟窗口无数据（日线=%s）', day, code, code in daily_codes)
        if rows:
            month = day.strftime('%Y-%m')
            relative = Path('minute') / month / f'{code}.parquet'
            target = stage / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            if (store / relative).exists():
                target.symlink_to(store / relative)
            incoming = pa.Table.from_pylist(rows, schema=schema)
            append_table(target, incoming, ['datetime'], ['datetime'], 1205)
            table = pq.read_table(target, columns=['date'])
            index[(code, month)] = {'code': code, 'month': month, 'name': names.get(code, code),
                'first': ac.min(table['date']).as_py(), 'last': ac.max(table['date']).as_py(), 'rows': table.num_rows}
        progress(client, f'分钟 {day}', position, len(universe), started)
    if summary['errors']:
        raise UpdateStopped(f'{day} 分钟请求有 {len(summary["errors"])} 只错误；当日不提交')
    index_schema = pq.read_schema(store / 'minute_index.parquet')
    write_table(pa.Table.from_pylist([index[key] for key in sorted(index)], schema=index_schema), stage / 'minute_index.parquet')
    return summary


def fetch_xgb(script, days, transaction, client):
    output = script.parent / 'out/xgb_limitup.parquet'
    for path in (output, script.parent / 'logs/xgb.log', script.parent / 'STOP_REASON.txt'):
        if path.exists():
            backup = transaction.backup_root / 'xgb-fetch' / path.relative_to(script.parent)
            backup.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, backup)
    sys.path.insert(0, str(script.parent))
    try:
        module = runpy.run_path(str(script))
    finally:
        sys.path.pop(0)
    for day in days:
        path = module['RAW'] / f'{day}.json.gz'
        if path.exists():
            module['parse_day'](module['read_gzip_json'](path), day)
            continue
        before = client.requests
        try:
            response = client.request(module['URL'], {'pool_name': 'limit_up', 'date': day.isoformat()})
        finally:
            client.xgb_requests += client.requests - before
            client.requests = before
        payload = response.json()
        if not isinstance(payload, dict):
            raise UpdateStopped('选股宝响应不是对象')
        for field in ('code', 'error_code'):
            if field in payload and str(payload[field]) not in ('0', '200', '20000'):
                raise UpdateStopped(f'选股宝 {field}={payload[field]}；不重试')
        records = module['parse_day'](payload, day)
        with module['atomic_target'](path) as temporary:
            with gzip.open(temporary, 'wb') as stream:
                stream.write(response.content)
        LOG.info('XGB %s rows=%s', day, len(records))
    module['rebuild']()
    rows = pq.read_table(output)
    if not set(days).issubset(set(rows['date'].to_pylist())):
        raise UpdateStopped('选股宝输出缺少请求日期')
    target = transaction.stage / 'extras/xgb_limitup.parquet'
    target.parent.mkdir(parents=True, exist_ok=True)
    previous = transaction.store / 'extras/xgb_limitup.parquet'
    if previous.exists():
        target.symlink_to(previous)
    append_table(target, rows, ['date', 'code'], ['date', 'code'])


def run_update(args, client, now):
    source = BaostockSource()
    try:
        return run_update_source(args, client, source, now)
    finally:
        client.baostock_requests = source.requests
        client.baostock_retries = getattr(source, 'retries', 0)


def run_update_source(args, client, source, now):
    with tempfile.TemporaryDirectory(prefix='kdojo-minute-cache-') as directory:
        report = run_update_cached(args, client, source, now, Path(directory))
    cache = args.store / '.update-cache'
    if cache.exists():
        shutil.rmtree(cache)
    return report


def cached_history(source, root, code, start, end, client):
    path = root / SOURCE_VERSION / str(end) / f'{code}.json'
    if path.exists():
        saved = json.loads(path.read_text())
        if saved['code'] == code and saved['start'] <= str(start) and saved['end'] == str(end):
            rows = [{**row, 'date': date.fromisoformat(row['date'])} for row in saved['rows']]
            client.cache_hits = getattr(client, 'cache_hits', 0) + 1
            return [row for row in rows if start <= row['date'] <= end]
    rows = source.history(code, start, end)
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_json(path, {'code': code, 'start': str(start), 'end': str(end),
                      'rows': [{**row, 'date': str(row['date'])} for row in rows]})
    return rows


def downgrade_minutes(args, now, error):
    policy = args.store / 'minute_policy.json'
    if policy.exists():
        backup = args.backup_root / datetime.now(SHANGHAI).strftime('%H%M%S-%f') / policy.name
        backup.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(policy, backup)
    atomic_json(policy, {'mode': 'candidates', 'reason': str(error), 'since': str(now),
                         'effective': 'next invocation; no requests after WAF'})
    LOG.error('MINUTE_DOWNGRADE mode=candidates reason=%s；本次停止且未完成日期不提交，后续运行使用候选股', error)


def cached_getter(client, root, code, kind):
    path = root / f'{code}.{kind}.json'

    def get(url, params, headers=None):
        if path.exists():
            client.cache_hits = getattr(client, 'cache_hits', 0) + 1
            return json.loads(path.read_text())
        payload = client.get(url, params, headers)
        root.mkdir(parents=True, exist_ok=True)
        atomic_json(path, payload)
        return payload
    return get


def compare_minutes(store, code, source, totals):
    source = [row for row in source if row['date'] == BENCHMARK]
    path = store / 'minute' / BENCHMARK.strftime('%Y-%m') / f'{code}.parquet'
    if not source or not path.exists():
        return
    saved = {row['datetime']: row for row in pq.read_table(path, filters=[('date', '=', BENCHMARK)]).to_pylist()}
    overlap = [row for row in source if row['datetime'] in saved]
    if not overlap:
        return
    totals['stocks'] += 1
    differences = totals.setdefault('differences', {field: [] for field in MINUTE_RATE_THRESHOLDS if field != 'volume'})
    missing = totals.setdefault('missing', dict.fromkeys(MINUTE_RATE_THRESHOLDS, 0))
    for row in overlap:
        prior = saved[row['datetime']]
        totals['bars'] += 1
        for field in ('open_cents', 'high_cents', 'low_cents', 'close_cents', 'volume', 'amount'):
            absolute, relative = (1, 0) if field.endswith('_cents') else ((1.01, .0001) if field == 'volume' else (1., .001))
            actual, expected = row[field], prior[field]
            valid = actual is not None and expected is not None and math.isfinite(actual) and math.isfinite(expected)
            matched = valid and np.isclose(actual, expected, atol=absolute, rtol=relative)
            totals['matches'][field] += int(matched)
            missing[field] += int(not valid)
            if not valid:
                continue
            difference = abs(actual - expected)
            if field.endswith('_cents') and difference > 0:
                differences[field].append(difference / 100)
            elif field == 'amount' and difference >= .005:
                differences[field].append(difference / abs(expected) if expected else math.inf)


def difference_distribution(values):
    if not values:
        return {'count': 0, 'median': 0., 'p90': 0., 'p95': 0., 'p99': 0., 'max': 0., 'unbounded': 0}
    ordered = sorted(values)
    result = {'count': len(values), 'unbounded': sum(not math.isfinite(value) for value in values)}
    for label, quantile in [('median', .5), ('p90', .9), ('p95', .95), ('p99', .99), ('max', 1.)]:
        position = (len(ordered) - 1) * quantile
        lower, upper = ordered[math.floor(position)], ordered[math.ceil(position)]
        value = lower if lower == upper else lower + (upper - lower) * (position % 1)
        result[label] = value if math.isfinite(value) else None
    return result


def minute_validation_report(totals):
    distributions = {field: difference_distribution(values) for field, values in totals.get('differences', {}).items()}
    report = {'version': MINUTE_VALIDATION_VERSION, 'stocks': totals['stocks'], 'bars': totals['bars'],
              'matches': dict(totals['matches']), 'missing': dict(totals.get('missing', {})),
              'metrics': {field: matched / max(1, totals['bars']) for field, matched in totals['matches'].items()},
              'differences': distributions, 'rate_thresholds': MINUTE_RATE_THRESHOLDS,
              'median_thresholds': {'price_yuan': .01, 'amount_relative': .005},
              'difference_scope': '逐字段源值实际不等的重叠分钟；价格差单位元；amount 差>=0.005元排除浮点噪声，相对差分母为store金额；缺值计入不一致率',
              'scope': '11-20 在 800 根窗口中的重叠分钟，非全日覆盖',
              'tolerances': '价格 1 分；量 1.01 手+0.01%；金额 1 元+0.1%'}
    report['rates_passed'] = totals['bars'] > 0 and all(report['metrics'].get(field, 0) >= threshold
                                                      for field, threshold in MINUTE_RATE_THRESHOLDS.items())
    report['differences_passed'] = all(field in distributions and distributions[field]['median'] is not None and
                                      distributions[field]['median'] <= (.005 if field == 'amount' else .01)
                                      for field in MINUTE_RATE_THRESHOLDS if field != 'volume')
    report['passed'] = report['rates_passed'] and report['differences_passed']
    return report


def check_minute_sample(totals, report_path=None):
    if totals['stocks'] < 200 or totals['stocks'] % 25:
        return
    report = minute_validation_report(totals)
    if report_path is not None:
        report_path.parent.mkdir(parents=True, exist_ok=True)
        atomic_json(report_path, report)
    if not report['passed']:
        LOG.error('MINUTE_PREFLIGHT_FAILED %s', json.dumps(report, ensure_ascii=False))
        raise UpdateStopped('11-20 分钟预检（至少 200 只重叠股）不达标；停止抓取且禁止写入，不降低校验门槛')
    if totals['stocks'] == 200 or totals['stocks'] % 500 == 0:
        LOG.info('MINUTE_PREFLIGHT_PASSED %s', json.dumps(report, ensure_ascii=False))


def minute_candidates(rows, previous_limits, st_codes=()):
    selected = set(previous_limits)
    by_day = {}
    for row in rows:
        by_day.setdefault(row['date'], []).append(row)
        if row.get('pct_chg') is not None and abs(row['pct_chg']) >= 5:
            selected.add(row['code'])
        reference = row.get('pre_close')
        if reference and row.get('high') is not None:
            rate = .3 if row['code'].endswith('.BJ') else (.2 if row['code'].startswith(('30', '68')) else
                                                        (.05 if row['code'] in st_codes else .1))
            if int(cents(row['high'])) == int(limit_cents(reference, rate)):
                selected.add(row['code'])
    for daily in by_day.values():
        selected.update(row['code'] for row in sorted(daily, key=lambda row: row.get('amount') or 0, reverse=True)[:200])
    return selected


def load_calibration(store, baseline):
    baseline_fields = ('code', 'date', 'open', 'high', 'low', 'close', 'pre_close', 'volume', 'amount')
    baseline_prices = [{field: row[field] for field in baseline_fields} for row in sorted(baseline, key=lambda row: row['code'])]
    fingerprint = hashlib.sha256(json.dumps(baseline_prices, default=str, sort_keys=True).encode()).hexdigest()
    calibration_path = store / 'public_validation.json'
    calibration = json.loads(calibration_path.read_text()) if calibration_path.exists() else {}
    if calibration.get('source') != SOURCE_VERSION or calibration.get('fingerprint') != fingerprint:
        return {'source': SOURCE_VERSION, 'fingerprint': fingerprint, 'passed': False}
    return calibration


def fetch_daily_rows(store, client, source, days, last_day, universe, names, baseline, calibration):
    calibrated = calibration.get('daily', {}).get('passed', False)
    quotes = fetch_quotes(client, universe) if calibrated and len(days) == 1 else {}
    baseline_source = []
    fetched_daily = []
    daily_started = time.monotonic()
    for position, code in enumerate(universe, 1):
        current = snapshot_daily(quotes.get(code))
        if calibrated and len(days) == 1 and current and current['date'] == days[0]:
            daily_rows = [current]
        else:
            daily_rows = cached_history(source, store / '.update-cache/baostock', code,
                                        last_day if calibrated else BENCHMARK, days[-1], client)
        for row in daily_rows:
            if row['date'] == BENCHMARK:
                baseline_source.append(row)
            if row['date'] in days:
                fetched_daily.append(row)
        progress(source, 'Baostock 日线', position, len(universe), daily_started)
    supported_baseline = [row for row in baseline if not row['code'].endswith('.BJ')]
    LOG.info('DAILY_CACHE hits=%s cache=%s', getattr(client, 'cache_hits', 0), store / '.update-cache/baostock')
    validation = calibration.get('daily') if calibrated else validate_overlap(baseline_source, supported_baseline, read_day(store, 'daily_flags', BENCHMARK))
    validation.update(scope='Baostock 沪深 A 股；北交所不在支持范围，单列分钟聚合',
                      excluded_beijing=len(baseline) - len(supported_baseline))
    LOG.info('11-20 日线一致性 %s', json.dumps(validation, ensure_ascii=False))
    if not validation['passed']:
        raise UpdateStopped('Baostock 日线基准一致性不达标；不请求腾讯分钟且禁止写入')
    if not quotes:
        quotes = fetch_quotes(client, universe)
    names.update({code: quote['name'] for code, quote in quotes.items() if quote['name']})
    by_key = {(row['code'], row['date']): row for row in fetched_daily}
    for code, quote in quotes.items():
        current = snapshot_daily(quote)
        if current and current['date'] in days:
            key = (code, current['date'])
            if key not in by_key:
                by_key[key] = current
            else:
                for field, value in current.items():
                    if by_key[key].get(field) is None:
                        by_key[key][field] = value
    calibration['daily'] = validation
    return by_key


def fetch_minute_rows(args, client, now, cache, days, minute_universe, calibration):
    store = args.store
    sample = next((store / 'minute').glob('*/*.parquet'), None)
    if sample is None:
        raise UpdateStopped('store 缺少分钟 schema')
    minute_schema = pq.read_schema(sample)
    calibrated = (calibration.get('passed') and calibration.get('minute', {}).get('passed') and
                  calibration['minute'].get('version') == MINUTE_VALIDATION_VERSION)
    minute_totals = {'stocks': 0, 'bars': 0, 'matches': dict.fromkeys(MINUTE_RATE_THRESHOLDS, 0)}
    validation_days = set(days) | {BENCHMARK}
    errors = []
    beijing = {day: [] for day in days}
    # 腾讯原始响应落盘，重跑时断点续抓；先抓只保留最近 800 根的 1 分钟 K 线，再抓保留五日的分时
    raw_root = store / '.update-cache/tencent' / str(days[-1])
    minute_started = time.monotonic()
    for position, code in enumerate(minute_universe, 1):
        try:
            fetch_minutes(client, code, cached_getter(client, raw_root, code, 'm1'))
        except SourceError as error:
            LOG.error('MINUTE_PREFETCH_ERROR %s %s', code, error)
        except RateLimited as error:
            downgrade_minutes(args, now, error)
            raise
        progress(client, '腾讯1分钟K线预取', position, len(minute_universe), minute_started)
    minute_started = time.monotonic()
    for position, code in enumerate(minute_universe, 1):
        try:
            timeline = fetch_timeline(client, code, cached_getter(client, raw_root, code, 'timeline'))
            minute_rows = normalize_minutes(fetch_minutes(client, code, cached_getter(client, raw_root, code, 'm1')),
                                            validation_days, timeline, code)
            if not calibrated:
                compare_minutes(store, code, minute_rows, minute_totals)
                check_minute_sample(minute_totals, store / '.update-cache/minute_validation.json')
            write_table(pa.Table.from_pylist(minute_rows, schema=minute_schema), cache / f'{code}.parquet', row_group_size=1205)
            if code.endswith('.BJ'):
                for row in aggregate_daily(code, minute_rows, timeline):
                    if row['date'] in beijing:
                        beijing[row['date']].append(row)
        except SourceError as error:
            errors.append(code)
            LOG.error('MINUTE_ERROR %s %s', code, error)
            continue
        except RateLimited as error:
            downgrade_minutes(args, now, error)
            raise
        except UpdateStopped as error:
            raise UpdateStopped(f'{code}：{error}') from None
        progress(client, '腾讯分钟', position, len(minute_universe), minute_started)
    if errors:
        raise UpdateStopped(f'{len(errors)} 只分钟请求错误；不提交缺口交易日')
    if not calibrated:
        minute_validation = minute_validation_report(minute_totals)
        (store / '.update-cache').mkdir(exist_ok=True)
        atomic_json(store / '.update-cache/minute_validation.json', minute_validation)
        calibration.update(minute=minute_validation, passed=calibration['daily']['passed'] and minute_validation['passed'])
    LOG.info('11-20 分钟一致性 %s', json.dumps(calibration['minute'], ensure_ascii=False))
    if not calibration['passed']:
        raise UpdateStopped('日线或分钟基准一致性不达标；禁止写入，检查单位和数据源')
    return beijing


def prepare_daily_rows(by_key, days, old_rows, last_day, official, calendar=None):
    previous = {row['code']: row for row in old_rows}
    additions = {day: [] for day in days}
    for (code, day), row in sorted(by_key.items()):
        row = extend_factor(row, previous.get(code), official.get(code, {}).get('listing_date'), calendar)
        previous[code] = row
        additions[day].append(row)
    expected = sum(row['date'] == last_day and not row['code'].endswith('.BJ') for row in old_rows)
    for day in days:
        present = sum(not row['code'].endswith('.BJ') for row in additions[day])
        if present < expected * .98:
            raise UpdateStopped(f'{day} 沪深覆盖不足：{present}/{expected}')
    return additions


def stage_daily_rows(stage, year, rows, schema, *, repair=False):
    keys = ['code', 'date']
    append_table(stage / 'daily' / f'{year}.parquet', pa.Table.from_pylist(rows, schema=schema),
                 keys, keys, replace_keys=repair)
    factor_path = stage / 'factors.parquet'
    factors = pa.Table.from_pylist([row for row in rows if row['hfq'] is not None], schema=pq.read_schema(factor_path))
    append_table(factor_path, factors, keys, keys, replace_keys=repair)


def repair_beijing(transaction, day, missing_rows, official):
    codes = [row['code'] for row in missing_rows]
    previous = {row['code']: row for row in latest_rows(transaction.store, before=day, codes=codes)}
    calendar = trading_calendar(transaction.stage if (transaction.stage / 'sentiment.parquet').exists() else transaction.store, [day])
    for path in sorted((transaction.stage / 'daily').glob('*.parquet')):
        if int(path.stem) < day.year:
            continue
        later = pq.read_table(path, filters=[('code', 'in', codes), ('date', '>', day)]).to_pylist()
        rows = (missing_rows if int(path.stem) == day.year else []) + later
        repaired = []
        for row in sorted(rows, key=lambda item: item['date']):
            code = row['code']
            updated = extend_factor(row, previous.get(code), official.get(code, {}).get('listing_date'), calendar)
            previous[code] = updated
            repaired.append(updated)
        if repaired:
            stage_daily_rows(transaction.stage, path.stem, repaired, pq.read_schema(path), repair=True)
    build_flags(transaction.stage)


def phase_status(days):
    return {'status': 'pending' if days else 'skipped', 'pending': list(map(str, days)), 'committed': []}


def record_minute_failure(store, backup_root, error):
    path = store / 'daily_update_report.json'
    if not path.exists():
        return
    committed = json.loads(path.read_text())
    state = committed.get('phases', {}).get('minute', {})
    if not state.get('pending'):
        return
    state.update(status='failed', error=str(error) or type(error).__name__)
    with closing(StoreTransaction(store, backup_root)) as transaction:
        atomic_json(transaction.stage / path.name, committed)
        transaction.commit()


def stage_progress(transaction, phase, day, report, calibration, client, source, started):
    stage = transaction.stage
    state = report['phases'][phase]
    state['pending'].remove(str(day))
    state['committed'].append(str(day))
    state['status'] = 'partial' if state['pending'] else 'committed'
    dates = [date.fromisoformat(stamp) for stamp in report['days']]
    sentiments = pq.read_table(stage / 'sentiment.parquet', filters=[('date', 'in', dates)]).to_pylist()
    report['sentiment'] = [{**entry, 'date': str(entry['date'])} for entry in sentiments]
    report.update(last_day=max(report['last_day'], str(day)), validation=calibration['daily'],
                  minute_validation=calibration.get('minute'), market_requests=client.requests,
                  xgb_requests=client.xgb_requests, baostock_requests=source.requests,
                  requests=client.requests + client.xgb_requests + source.requests,
                  retries=getattr(client, 'retries', 0) + getattr(source, 'retries', 0),
                  cache_hits=getattr(client, 'cache_hits', 0), seconds=round(time.monotonic() - started, 2))
    manifest_path = transaction.store / 'daily_update_manifest.json'
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {'days': {}}
    manifest['days'][str(day)] = report['days'][str(day)]
    manifest.update(source=SOURCE_VERSION, last_day=report['last_day'], validation=report['validation'])
    atomic_json(stage / manifest_path.name, manifest)
    atomic_json(stage / 'daily_update_report.json', report)
    atomic_json(stage / 'public_validation.json', calibration)
    return next(entry for entry in sentiments if entry['date'] == day)


def commit_daily_phase(args, client, source, started, days, last_day, additions, names, official, report, calibration):
    store = args.store.resolve()
    schema = pq.read_schema(store / 'daily' / f'{last_day.year}.parquet')
    names_table = pa.Table.from_pylist([{'code': code, 'name': names[code]} for code in sorted(names)],
                                       schema=pq.read_schema(store / 'names.parquet'))
    expected_beijing = {row['code'] for row in read_day(store, 'daily', last_day) if row['code'].endswith('.BJ')}
    expected_beijing.update(code for code in official if code.endswith('.BJ'))
    for day in days:
        rows = additions[day]
        present = {row['code'] for row in rows}
        gaps = sum((official.get(code, {}).get('listing_date') or day) <= day for code in expected_beijing - present)
        if gaps:
            LOG.warning('BEIJING_GAP %s 北交所缺 %s 只，待分钟聚合或卖家数据补齐', day, gaps)
        with closing(StoreTransaction(store, args.backup_root)) as transaction:
            stage_daily_rows(transaction.stage, day.year, rows, schema)
            build_flags(transaction.stage, after=last_day)
            if any(row.get('amount') is None for row in rows):
                LOG.warning('DAILY_AMOUNT_MISSING %s：日线金额缺失，total_amount 留空', day)
            write_table(names_table, transaction.stage / 'names.parquet')
            report['days'][str(day)] = {'rows': len(rows), 'beijing_gap': gaps,
                                        'daily_backup_root': str(transaction.backup_root)}
            sentiment = stage_progress(transaction, 'daily', day, report, calibration, client, source, started)
            transaction.commit()
        last_day = day
        LOG.info('DAILY_PHASE_COMMITTED %s 涨停=%s 炸板率=%.6f 最高板=%s 昨日涨停溢价=%s', day,
                 sentiment['n_limit_up'], sentiment['broken_rate'], sentiment['max_board'], sentiment['yday_limitup_ret'])


def run_minute_phase(args, client, source, started, now, cache, days, prior_day, universe, names, official, report, calibration):
    store = args.store.resolve()
    daily = {day: read_day(store, 'daily', day) for day in days}
    daily_codes = {day: {row['code'] for row in rows} for day, rows in daily.items()}
    last_flags = read_day(store, 'daily_flags', prior_day)
    missing_beijing = {code for code in universe if code.endswith('.BJ') and any(
        code not in daily_codes[day] and (official.get(code, {}).get('listing_date') or day) <= day for day in days)}
    report['beijing_daily_supplement'] = len(missing_beijing)
    if report['minute_mode'] == 'candidates':
        candidates = minute_candidates([row for rows in daily.values() for row in rows],
                                       {row['code'] for row in last_flags if row['is_limit_up']},
                                       {row['code'] for row in last_flags if row['is_st']})
        universe = sorted((candidates | missing_beijing) & set(universe))
    LOG.info('MINUTE_MODE %s 股票数=%s 原因=%s', report['minute_mode'], len(universe), report['downgrade_reason'])
    beijing = fetch_minute_rows(args, client, now, cache, days, universe, calibration)
    manifest_path = store / 'daily_update_manifest.json'
    saved_days = json.loads(manifest_path.read_text())['days'] if manifest_path.exists() else {}
    for day in days:
        codes = daily_codes[day]
        missing_rows = [row for row in beijing[day] if row['code'] not in codes]
        with closing(StoreTransaction(store, args.backup_root)) as transaction:
            if missing_rows:
                repair_beijing(transaction, day, missing_rows, official)
                codes.update(row['code'] for row in missing_rows)
            day_universe = [code for code in universe if (official.get(code, {}).get('listing_date') or day) <= day]
            coverage = collect_minutes(client, transaction, day, day_universe, names, cache, codes)
            fetch_xgb(args.xgb_script, [day], transaction, client)
            minute_manifest = transaction.stage / 'manifests/public' / f'{day}.json'
            minute_manifest.parent.mkdir(parents=True, exist_ok=True)
            atomic_json(minute_manifest, {'source': SOURCE_VERSION, 'date': str(day), 'coverage': coverage,
                                         'universe': day_universe})
            details = report['days'].setdefault(str(day), saved_days.get(str(day), {}))
            details.update(rows=len(codes), minute=coverage, backup_root=str(transaction.backup_root),
                           beijing_filled=len(missing_rows), beijing_gap=sum(code not in codes for code in day_universe
                                                                          if code.endswith('.BJ')))
            sentiment = stage_progress(transaction, 'minute', day, report, calibration, client, source, started)
            transaction.commit()
        LOG.info('MINUTE_PHASE_COMMITTED %s', day)
        LOG.info('DAY_COMMITTED %s 日线=%s 分钟=%s/%s 缺失=%s；涨停=%s 炸板率=%.6f 最高板=%s 昨日涨停溢价=%s；耗时 %.1f 秒 请求=%s',
                 day, len(codes), coverage['available'], coverage['pool'], len(coverage['missing']),
                 sentiment['n_limit_up'], sentiment['broken_rate'], sentiment['max_board'], sentiment['yday_limitup_ret'],
                 time.monotonic() - started, report['requests'])


def run_update_cached(args, client, source, now, cache):
    started = time.monotonic()
    store = args.store.resolve()
    old_rows = latest_rows(store)
    last_day = max(row['date'] for row in old_rows)
    stored_days = sorted(pq.read_table(store / 'sentiment.parquet', columns=['date'])['date'].to_pylist())
    cutoff = now.date() if now.time() >= clock_time(15, 10) else now.date() - timedelta(days=1)
    with ExitStack() as sessions:
        daily_days = []
        if last_day < cutoff:
            sessions.enter_context(source)
            calendar = closed_calendar(source, min(BENCHMARK, last_day), now)
            daily_days = [day for day in calendar if day > last_day]
            if daily_days and BENCHMARK not in calendar:
                raise UpdateStopped('公开日历没有基准日 2026-11-20')
        calendar = stored_days + daily_days
        minute_last = ac.max(pq.read_table(store / 'minute_index.parquet', columns=['last'])['last']).as_py()
        backlog = [day for day in calendar[-MINUTE_WINDOW_DAYS:] if BENCHMARK < day <= last_day and
                   (minute_last is None or day > minute_last) and not (store / 'manifests/public' / f'{day}.json').exists()]
        minute_days = backlog + daily_days
        if backlog:
            LOG.info('MINUTE_RESUME 已有日线、待补分钟 %s', backlog)
        phases = {'daily': phase_status(daily_days), 'minute': phase_status(minute_days)}
        if not minute_days:
            LOG.info('无需更新：store=%s', last_day)
            return {'last_day': str(last_day), 'days': {}, 'phases': phases, 'unchanged': True}
        LOG.info('待补日线 %s；待补分钟 %s；最新已有日线 %s', daily_days, minute_days, last_day)
        baseline = read_day(store, 'daily', BENCHMARK)
        calibration = load_calibration(store, baseline)
        official = fetch_official_stocks(client)
        names = {row['code']: row['name'] for row in pq.read_table(store / 'names.parquet').to_pylist()}
        universe = sorted(set(names) | set(official) | {row['code'] for row in old_rows})
        estimate_requests = len(universe) * 2 + math.ceil(len(universe) / 100) + len(minute_days)
        estimate_seconds = estimate_requests * (1. + client.network_seconds / max(client.requests, 1))
        LOG.info('ESTIMATE 股票池=%s，腾讯预计请求=%s，按已观察延迟估计 %.1f 分钟；严格串行',
                 len(universe), estimate_requests, estimate_seconds / 60)
        policy_path = store / 'minute_policy.json'
        policy = json.loads(policy_path.read_text()) if policy_path.exists() else {'mode': 'all'}
        report = {'source': SOURCE_VERSION, 'last_day': str(last_day), 'phases': phases, 'days': {}, 'sentiment': [],
                  'minute_mode': policy['mode'], 'downgrade_reason': policy.get('reason'),
                  'estimate_requests': estimate_requests, 'estimate_seconds': estimate_seconds,
                  'valuation_note': 'Baostock 股/100→手、元/1000→千元；历史 circ_mv 由成交量/换手率推算，total_mv 无可靠源时为空。'}
        if daily_days:
            names.update({code: entry['name'] for code, entry in official.items()})
            by_key = fetch_daily_rows(store, client, source, daily_days, last_day, universe, names, baseline, calibration)
            additions = prepare_daily_rows(by_key, daily_days, old_rows, last_day, official,
                                           trading_calendar(store, daily_days))
            commit_daily_phase(args, client, source, started, daily_days, last_day, additions, names, official, report, calibration)
    if not calibration.get('daily', {}).get('passed'):
        raise UpdateStopped('缺少匹配当前基准的日线一致性校验；禁止分钟提交')
    prior_day = max(day for day in calendar if day < minute_days[0])
    try:
        run_minute_phase(args, client, source, started, now, cache, minute_days, prior_day,
                         universe, names, official, report, calibration)
    except (UpdateStopped, SourceError, ValueError, KeyError, duckdb.Error, pa.ArrowException) as error:
        record_minute_failure(store, args.backup_root, error)
        raise
    LOG.info('COMPLETE 日期=%s 耗时=%.1f秒 请求=%s 日线与分钟报告=%s',
             report['last_day'], time.monotonic() - started, report['requests'], store / 'daily_update_report.json')
    return report


def trim_log(path):
    if path.exists():
        lines = path.read_text(errors='replace').splitlines(keepends=True)
        with path.open('w') as stream:
            stream.writelines(lines[-2000:])


def wait_until(not_before):
    while not_before is not None:
        remaining = (not_before - datetime.now(SHANGHAI)).total_seconds()
        if remaining <= 0:
            return
        LOG.info('WAIT_BEFORE_RUN %s 剩余 %.0f 秒；尚未请求行情', not_before.isoformat(), remaining)
        time.sleep(min(30., remaining))


def main():
    parser = argparse.ArgumentParser(description='串行补齐公开日线、全市场分钟和选股宝；先校验，再按交易日提交')
    parser.add_argument('--store', type=Path, required=True)
    parser.add_argument('--backup-root', type=Path)
    parser.add_argument('--xgb-script', type=Path)
    parser.add_argument('--log-file', type=Path)
    parser.add_argument('--not-before', type=datetime.fromisoformat, help='北京时间开始门槛，ISO 日期时间；等待期间不联网')
    parser.add_argument('--from-vendor', action='store_true', help='从供应商 ZIP 补缺行与空字段，不改已有数值，不联网')
    parser.add_argument('--raw', type=Path, help='供应商数据根目录（--from-vendor 时必填）')
    args = parser.parse_args()
    if args.not_before is not None and args.not_before.tzinfo is None:
        args.not_before = args.not_before.replace(tzinfo=SHANGHAI)
    now = datetime.now(SHANGHAI)
    args.backup_root = args.backup_root or Path.home() / '.local/share/agent-backups' / now.strftime('%Y%m%d') / 'kdojo-store'
    stream = None
    if args.log_file:
        args.log_file.parent.mkdir(parents=True, exist_ok=True)
        trim_log(args.log_file)
        stream = args.log_file.open('a', buffering=1)
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s', stream=stream or sys.stdout)
    client = SerialClient()
    started = time.monotonic()
    try:
        if not args.store.is_dir():
            raise UpdateStopped('store 不存在')
        if not args.from_vendor and (args.xgb_script is None or not args.xgb_script.is_file()):
            raise UpdateStopped('选股宝脚本不存在')
        if args.from_vendor and (args.raw is None or not args.raw.is_dir()):
            raise UpdateStopped('供应商数据目录不存在（--raw）')
        wait_until(args.not_before)
        started = time.monotonic()
        now = datetime.now(SHANGHAI)
        LOG.info('RUN_START %s source=%s', now.isoformat(), 'vendor-fill-missing' if args.from_vendor else SOURCE_VERSION)
        with store_lock(args.store):
            restore_transaction(args.store)
            if args.from_vendor:
                from import_vendor import import_vendor
                import_vendor(args.store.resolve(), args.raw, args.backup_root)
            else:
                run_update(args, client, now)
        return 0
    except (UpdateStopped, SourceError, OSError, ValueError, KeyError, duckdb.Error, pa.ArrowException, KeyboardInterrupt) as error:
        LOG.error('STOP %s', str(error) or type(error).__name__)
        return 1
    finally:
        LOG.info('RUN_END elapsed_seconds=%.2f requests=%s market_requests=%s baostock_requests=%s xgb_requests=%s retries=%s baostock_retries=%s cache_hits=%s cache=%s',
                 time.monotonic() - started, client.requests + client.xgb_requests + client.baostock_requests,
                 client.requests, client.baostock_requests, client.xgb_requests,
                 client.retries + client.baostock_retries, client.baostock_retries, client.cache_hits,
                 args.store / '.update-cache')
        client.close()
        logging.shutdown()
        if stream:
            stream.close()
            trim_log(args.log_file)


if __name__ == '__main__':
    raise SystemExit(main())
