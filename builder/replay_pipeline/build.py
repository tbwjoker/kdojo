from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor
from datetime import date
import hashlib
import json
import logging
from pathlib import Path
import re
import time
from zipfile import ZipFile

import duckdb
import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.csv as pc
import pyarrow.compute as ac
import pyarrow.parquet as pq

from .rules import cents, limit_cents, next_board, st_proxy

LOG = logging.getLogger('build')
ARCHIVE = None
MINUTE_STORE = None
OLD_MEMBERS = None


def atomic_json(path, content):
    temporary = path.with_suffix('.tmp')
    try:
        temporary.write_text(json.dumps(content, ensure_ascii=False, indent=2))
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def write_table(table, path, row_group_size=65536):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix('.tmp')
    try:
        pq.write_table(table, temporary, compression='zstd', compression_level=6,
                       row_group_size=row_group_size, write_statistics=True)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def members(archive):
    return [entry for entry in archive.infolist() if entry.filename.endswith('.csv')
            and not entry.filename.startswith('__MACOSX/') and '/.' not in entry.filename]


def read_csv(stream, columns, types):
    return pc.read_csv(stream, read_options=pc.ReadOptions(encoding='utf-8-sig', use_threads=False),
                       convert_options=pc.ConvertOptions(include_columns=columns, column_types=types,
                                                        strings_can_be_null=True,
                                                        timestamp_parsers=[pc.ISO8601, '%Y/%m/%d %H:%M',
                                                                           '%Y/%m/%d %H:%M:%S']))


def build_factors(store, manifest, raw):
    path = raw / '复权因子/复权因子_后复权.zip'
    stamp = [path.stat().st_size, path.stat().st_mtime_ns]
    target = store / 'factors.parquet'
    if manifest.get('factors') == stamp and target.exists():
        return
    tables = []
    with ZipFile(path) as archive:
        for entry in members(archive):
            with archive.open(entry) as stream:
                table = read_csv(stream, ['股票代码', '交易日期', '复权因子'],
                                 {'股票代码': pa.string(), '交易日期': pa.string(), '复权因子': pa.float64()})
            table = table.rename_columns(['code', 'date', 'hfq'])
            parsed = ac.coalesce(ac.strptime(table['date'], '%Y-%m-%d', unit='s', error_is_null=True),
                                 ac.strptime(table['date'], '%Y%m%d', unit='s', error_is_null=True))
            if parsed.null_count:
                raise ValueError(f'Invalid factor dates: {entry.filename}')
            table = table.set_column(1, 'date', ac.cast(parsed, pa.date32()))
            tables.append(table)
    table = pa.concat_tables(tables)
    connection = duckdb.connect()
    connection.register('source', table)
    result = connection.sql('''SELECT *, min(date) OVER (PARTITION BY code) AS listing_date,
        row_number() OVER (PARTITION BY code ORDER BY date)::INTEGER AS listing_age
        FROM source WHERE hfq > 0 ORDER BY code, date''').to_arrow_table()
    write_table(result, target)
    connection.close()
    manifest['factors'] = stamp
    LOG.info('factors rows=%s', result.num_rows)


def build_daily(store, years, manifest, raw):
    connection = duckdb.connect()
    factor_path = str(store / 'factors.parquet').replace("'", "''")
    connection.execute(f"CREATE VIEW factors AS SELECT * FROM read_parquet('{factor_path}')")
    fields = ['code', 'datetime', 'open', 'high', 'low', 'close', 'pre_close', 'change',
              'pct_chg', 'volume', 'amount', 'turnover', 'turnover_free', 'volume_ratio',
              'pe', 'pe_ttm', 'pb', 'ps', 'ps_ttm', 'dv_yield', 'dv_ttm', 'total_share',
              'float_share', 'free_share', 'total_mv', 'circ_mv']
    types = {field: pa.float64() for field in fields[2:]}
    types.update(code=pa.string(), datetime=pa.date32())
    for year in years:
        path = raw / f'全A日K/{year}.zip'
        if not path.exists():
            continue
        stamp = [path.stat().st_size, path.stat().st_mtime_ns, manifest['factors']]
        target = store / 'daily' / f'{year}.parquet'
        if manifest.get(f'daily:{year}') == stamp and target.exists():
            continue
        tables = []
        with ZipFile(path) as archive:
            for entry in members(archive):
                with archive.open(entry) as stream:
                    tables.append(read_csv(stream, fields, types))
        table = pa.concat_tables(tables).rename_columns(['code', 'date', *fields[2:]])
        connection.register('source', table)
        result = connection.sql('''SELECT daily_source.*, factor.hfq, factor.listing_date, factor.listing_age
            FROM source daily_source ASOF LEFT JOIN factors factor
            ON daily_source.code=factor.code AND daily_source.date >= factor.date
            ORDER BY daily_source.code, daily_source.date''').to_arrow_table()
        write_table(result, target)
        manifest[f'daily:{year}'] = stamp
        LOG.info('daily %s rows=%s missing_hfq=%s', year, result.num_rows, result['hfq'].null_count)
    connection.close()


def minute_init(path, store, old):
    global ARCHIVE, MINUTE_STORE, OLD_MEMBERS
    ARCHIVE = ZipFile(path)
    MINUTE_STORE = Path(store)
    OLD_MEMBERS = old


def minute_member(filename):
    key, filenames = filename if isinstance(filename, tuple) else (filename, [filename])
    entries = [ARCHIVE.getinfo(member) for member in filenames]
    stamp = [entries[0].CRC, entries[0].file_size] if len(entries) == 1 else [
        [entry.filename, entry.CRC, entry.file_size] for entry in entries]
    old = OLD_MEMBERS.get(key, {})
    if old.get('stamp') == stamp and old.get('hash_version') == 2:
        return key, old
    fields = ['datetime', 'code', 'name', 'open', 'high', 'low', 'close', 'volume', 'amount']
    types = {'datetime': pa.timestamp('s'), 'code': pa.string(), 'name': pa.string(),
             **{field: pa.float64() for field in fields[3:]}}
    tables = []
    for entry in entries:
        with ARCHIVE.open(entry) as stream:
            tables.append(read_csv(stream, fields, types))
    table = pa.concat_tables(tables)
    if not table.num_rows:
        return key, {'stamp': stamp, 'hash_version': 2, 'months': {}}
    raw_code = table['code'][0].as_py()
    if not raw_code.startswith(('sh', 'sz', 'bj')):
        return key, {'stamp': stamp, 'hash_version': 2, 'months': {}}
    code = f'{raw_code[2:]}.{raw_code[:2].upper()}'
    table = table.sort_by([('datetime', 'ascending')])
    months = ac.strftime(table['datetime'], format='%Y-%m').to_numpy()
    unique_months, starts = np.unique(months, return_index=True)
    boundaries = [*starts[1:], table.num_rows]
    info = {'stamp': stamp, 'hash_version': 2, 'code': code, 'name': table['name'][-1].as_py(), 'months': {}}
    for month, start, end in zip(unique_months, starts, boundaries):
        chunk = table.slice(int(start), int(end - start))
        name = chunk['name'][-1].as_py()
        arrays = {'datetime': chunk['datetime'], 'date': ac.cast(chunk['datetime'], pa.date32())}
        for field in fields[3:7]:
            arrays[f'{field}_cents'] = pa.array(cents(chunk[field].to_numpy()), type=pa.int32())
        arrays.update(volume=chunk['volume'], amount=chunk['amount'])
        output = pa.table(arrays)
        digest = hashlib.sha256()
        for column in output.columns:
            digest.update(column.to_numpy(zero_copy_only=False).tobytes())
        fingerprint = digest.hexdigest()
        target = MINUTE_STORE / 'minute' / month / f'{code}.parquet'
        unchanged = old.get('months', {}).get(month, {}).get('hash') == fingerprint
        if not unchanged and old.get('hash_version') != 2 and target.exists():
            unchanged = pq.read_table(target).equals(output)
        if not unchanged or not target.exists():
            write_table(output, target, row_group_size=241 * 5)
        info['months'][month] = {'hash': fingerprint, 'rows': output.num_rows, 'name': name,
                                  'first': str(output['date'][0].as_py()),
                                  'last': str(output['date'][-1].as_py())}
    for removed in set(old.get('months', {})) - set(info['months']):
        (MINUTE_STORE / 'minute' / removed / f'{code}.parquet').unlink(missing_ok=True)
    return key, info


def build_minutes(store, years, workers, raw):
    names = []
    directory = raw / '沪深分钟数据/Stock_1min_2000-now'
    for path in sorted(directory.glob('*.zip')):
        if int(path.name[:4]) not in years or int(path.name[:4]) < 2023:
            continue
        manifest_path = store / 'manifests' / f'{path.stem}.json'
        manifest_path.parent.mkdir(parents=True, exist_ok=True)
        old = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
        with ZipFile(path) as archive:
            entries = [entry.filename for entry in members(archive)]
        groups = {}
        for filename in entries:
            match = re.search(r'(?:sh|sz)\d{6}', Path(filename).name.lower())
            if match:
                groups.setdefault(match.group(), []).append(filename)
        tasks = [(filenames[0] if len(filenames) == 1 else code, sorted(filenames))
                 for code, filenames in sorted(groups.items())]
        started = time.monotonic()
        result = {}
        with ProcessPoolExecutor(max_workers=workers, initializer=minute_init,
                                 initargs=(str(path), str(store), old)) as executor:
            for count, (filename, info) in enumerate(executor.map(minute_member, tasks, chunksize=8), 1):
                result[filename] = info
                if count % 500 == 0:
                    LOG.info('minute %s %s/%s stocks (%s CSVs) %.1fs', path.name, count, len(tasks),
                             len(entries), time.monotonic() - started)
        atomic_json(manifest_path, result)
        LOG.info('minute %s finished %.1fs', path.name, time.monotonic() - started)
    for manifest_path in sorted((store / 'manifests').glob('*.json')):
        for info in json.loads(manifest_path.read_text()).values():
            for month, details in info.get('months', {}).items():
                names.append({'code': info['code'], 'month': month, 'name': details['name'] or info['code'],
                              'first': date.fromisoformat(details['first']),
                              'last': date.fromisoformat(details['last']), 'rows': details['rows']})
    if names:
        frame = pd.DataFrame(names).drop_duplicates(['code', 'month'], keep='last').sort_values(['code', 'month'])
        write_table(pa.Table.from_pandas(frame, preserve_index=False), store / 'minute_index.parquet')
        latest = frame.groupby('code', as_index=False).last()[['code', 'name']]
        write_table(pa.Table.from_pandas(latest, preserve_index=False), store / 'names.parquet')


def build_flags(store, after=None):
    files = sorted((store / 'daily').glob('*.parquet'))
    rules_hash = hashlib.sha256(Path(__file__).with_name('rules.py').read_bytes() + b'ipo-age-v2').hexdigest()
    manifest_path = store / 'flags_manifest.json'
    old = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    signatures = {path.stem: [path.stat().st_size, path.stat().st_mtime_ns] for path in files}
    dirty = [position for position, path in enumerate(files) if old.get('files', {}).get(path.stem) != signatures[path.stem]
             or not (store / 'daily_flags' / path.name).exists()]
    if old.get('rules_hash') != rules_hash or not (store / 'sentiment.parquet').exists():
        dirty = [0]
    if not dirty:
        LOG.info('flags and sentiment unchanged; skip')
        return
    if after is not None and old.get('rules_hash') != rules_hash:
        raise ValueError('逐日追加要求已有 flags 使用当前规则')
    first_dirty = min(dirty)
    codes = sorted({code for path in files for code in pq.read_table(path, columns=['code'])['code'].unique().to_pylist()})
    index = {code: position for position, code in enumerate(codes)}
    previous_board = np.zeros(len(codes), dtype=np.int32)
    previous_close = np.full(len(codes), np.nan)
    previous_day = np.full(len(codes), -2, dtype=np.int32)
    evidence = np.full(len(codes), -10000, dtype=np.int32)
    day_number = 0
    sentiments = []
    anomalies = 0
    if after is not None:
        first_dirty = next(position for position, path in enumerate(files) if int(path.stem) >= after.year)
        state = pq.read_table(store / 'flag_state' / f'{after.year}.parquet').to_pandas()
        positions = np.array([index[code] for code in state.code])
        previous_board[positions] = state.previous_board
        previous_close[positions] = state.previous_close
        previous_day[positions] = state.previous_day
        evidence[positions] = state.evidence
        day_number = int(state.day_number.iloc[0])
        sentiments = pq.read_table(store / 'sentiment.parquet').to_pylist()
        if max(row['date'] for row in sentiments) != after or len(sentiments) != day_number:
            raise ValueError('flag_state 与 sentiment 的增量起点不一致')
    elif first_dirty:
        state_path = store / 'flag_state' / files[first_dirty - 1].name
        if state_path.exists():
            state = pq.read_table(state_path).to_pandas()
            positions = np.array([index[code] for code in state.code])
            previous_board[positions] = state.previous_board
            previous_close[positions] = state.previous_close
            previous_day[positions] = state.previous_day
            evidence[positions] = state.evidence
            day_number = int(state.day_number.iloc[0])
            sentiments = [row for row in pq.read_table(store / 'sentiment.parquet').to_pylist()
                          if row['date'].year < int(files[first_dirty].stem)]
        else:
            first_dirty = 0
    for path in files[first_dirty:]:
        frame = pq.read_table(path).to_pandas().sort_values(['date', 'code']).reset_index(drop=True)
        observed_first = pd.to_datetime(frame.date).groupby(frame.code).transform('min')
        factor_first = pd.to_datetime(frame.listing_date).groupby(frame.code).transform('min')
        missing_ipo_rows = (observed_first < factor_first) & (factor_first.dt.year == int(path.stem))
        if missing_ipo_rows.any():
            frame.loc[missing_ipo_rows, 'listing_date'] = observed_first[missing_ipo_rows].dt.date
            frame.loc[missing_ipo_rows, 'listing_age'] = (frame.groupby('code').cumcount() + 1)[missing_ipo_rows]
        day_flags = []
        if after is not None:
            frame = frame.loc[frame.date > after]
            if frame.empty:
                continue
            previous_flags = store / 'daily_flags' / path.name
            if previous_flags.exists():
                history = pq.read_table(previous_flags)
                if ac.max(history['date']).as_py() > after:
                    raise ValueError('daily_flags 已包含增量日期')
                day_flags.append(history)
        for stamp, group in frame.groupby('date', sort=True):
            day = stamp.date() if hasattr(stamp, 'date') else stamp
            positions = np.array([index[code] for code in group.code])
            reference = group.pre_close.fillna(0).to_numpy()
            high = group.high.fillna(0).to_numpy()
            low = group.low.fillna(0).to_numpy()
            close = group.close.fillna(0).to_numpy()
            listing = pd.to_datetime(group.listing_date).dt.date
            age = group.listing_age.fillna(999).to_numpy()
            growth = group.code.str.startswith('30').to_numpy()
            star = group.code.str.startswith('68').to_numpy()
            beijing = group.code.str.endswith('.BJ').to_numpy()
            registration = star | (growth & (listing >= date(2020, 8, 24)).to_numpy()) | (
                ~growth & ~star & ~beijing & (listing >= date(2023, 4, 10)).to_numpy())
            unlimited = age <= np.where(registration, 5, 1)
            valid = (reference > 0) & ~unlimited
            saved = evidence[positions].copy()
            is_st = st_proxy(reference, high, low, close, valid, day_number, saved)
            evidence[positions] = saved
            rate = np.where(is_st, .05, .1)
            rate[star | (growth & (day >= date(2020, 8, 24)))] = .2
            rate[beijing] = .3
            upper = limit_cents(reference, rate)
            lower = limit_cents(reference, -rate)
            outside = valid & ((cents(high) > upper) | (cents(low) < lower))
            anomalies += int(outside.sum())
            defined = valid & ~outside
            sealed = defined & (cents(close) == upper)
            touched = defined & (cents(high) == upper)
            down = defined & (cents(close) == lower)
            continuous = previous_day[positions] == day_number - 1
            boards = next_board(sealed, previous_board[positions], continuous)
            returns = (close / np.where(previous_close[positions] > 0, previous_close[positions], np.nan) - 1) * 100
            yday_up = continuous & (previous_board[positions] >= 1)
            yday_board = continuous & (previous_board[positions] >= 2)
            broken = touched & ~sealed
            ladder = {str(board): int((boards == board).sum()) for board in sorted(set(boards) - {0})}
            sentiments.append({'date': day, 'n_stocks': len(group), 'n_up': int((close > reference).sum()),
                'n_down': int((close < reference).sum()), 'n_limit_up': int(sealed.sum()),
                'n_limit_down': int(down.sum()), 'n_broken': int(broken.sum()),
                'broken_rate': float(broken.sum() / max(1, (sealed | broken).sum())),
                'max_board': int(boards.max(initial=0)), 'board_ladder': json.dumps(ladder),
                'yday_limitup_ret': float(np.mean(returns[yday_up])) if yday_up.any() else None,
                'yday_board_ret': float(np.mean(returns[yday_board])) if yday_board.any() else None,
                'total_amount': None if group.amount.isna().any() else float(group.amount.sum() / 100000)})
            day_flags.append(pa.table({'date': pa.array([day] * len(group), type=pa.date32()),
                'code': group.code.tolist(), 'is_st': is_st, 'limit_up': np.where(defined, upper / 100, np.nan),
                'limit_down': np.where(defined, lower / 100, np.nan), 'is_limit_up': sealed,
                'touched_up': touched, 'is_limit_down': down, 'broken': broken,
                'board': boards.astype(np.int32), 'first_board': boards == 1, 'unlimited': unlimited}))
            previous_board[positions] = boards
            previous_close[positions] = close
            previous_day[positions] = day_number
            day_number += 1
        write_table(pa.concat_tables(day_flags), store / 'daily_flags' / path.name)
        write_table(pa.table({'code': codes, 'previous_board': previous_board, 'previous_close': previous_close,
                              'previous_day': previous_day, 'evidence': evidence,
                              'day_number': [day_number] * len(codes)}), store / 'flag_state' / path.name)
        LOG.info('flags %s days=%s', path.stem, len(day_flags))
    write_table(pa.Table.from_pylist(sentiments), store / 'sentiment.parquet')
    atomic_json(manifest_path, {'rules_hash': rules_hash, 'files': signatures})
    LOG.info('sentiment days=%s out_of_limit_rows=%s', len(sentiments), anomalies)


def main():
    parser = argparse.ArgumentParser(description='Stream local ZIPs into replay parquet; no trading/network.')
    parser.add_argument('--years', type=int, nargs='+', help='Default all available daily years; minutes >=2023')
    parser.add_argument('--workers', type=int, default=4)
    parser.add_argument('--raw', type=Path, required=True, help='Root containing 全A日K, 复权因子 and 沪深分钟数据')
    parser.add_argument('--store', type=Path, required=True, help='Output directory; never use your raw directory')
    parser.add_argument('--skip-minute', action='store_true')
    args = parser.parse_args()
    if args.workers < 1:
        parser.error('--workers 必须大于零')
    if not (args.raw / '全A日K').is_dir() or not (args.raw / '复权因子/复权因子_后复权.zip').is_file():
        parser.error('原始数据目录缺少 全A日K 或后复权因子 ZIP')
    if (args.store.resolve() == args.raw.resolve() or args.store.resolve() in args.raw.resolve().parents
            or args.raw.resolve() in args.store.resolve().parents):
        parser.error('输出目录与原始数据目录不能相互包含')
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(message)s')
    started = time.monotonic()
    args.store.mkdir(parents=True, exist_ok=True)
    manifest_path = args.store / 'build_manifest.json'
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    years = args.years or sorted(int(path.stem) for path in (args.raw / '全A日K').glob('*.zip'))
    if not years:
        parser.error('没有可构建的日线年包')
    build_factors(args.store, manifest, args.raw)
    build_daily(args.store, years, manifest, args.raw)
    atomic_json(manifest_path, manifest)
    if not args.skip_minute:
        build_minutes(args.store, years, args.workers, args.raw)
    build_flags(args.store)
    summary = {'seconds': round(time.monotonic() - started, 2), 'years': years,
               'bytes': sum(path.stat().st_size for path in args.store.rglob('*.parquet')),
               'minute_bytes': sum(path.stat().st_size for path in (args.store / 'minute').rglob('*.parquet'))}
    atomic_json(args.store / 'build_summary.json', summary)
    LOG.info('BUILD COMPLETE %s', summary)


if __name__ == '__main__':
    main()
