from datetime import date
import json
from zipfile import ZipFile

import pyarrow as pa
import pyarrow.parquet as pq

from replay_pipeline import build


def test_minute_incremental_only_changed_month(tmp_path):
    archive_path = tmp_path / 'sample.zip'
    filename = '2024/sh600519_2024.csv'
    header = 'datetime,code,name,open,close,high,low,volume,amount\n'
    january = '2024-01-02 09:30:00,sh600519,贵州茅台,10,10,10,10,1,1000\n'
    february = '2024-02-01 09:30:00,sh600519,贵州茅台,11,11,11,11,2,2200\n'
    with ZipFile(archive_path, 'w') as archive:
        archive.writestr(filename, header + january)
    build.minute_init(archive_path, tmp_path, {})
    _, first = build.minute_member(filename)
    build.ARCHIVE.close()
    target = tmp_path / 'minute/2024-01/600519.SH.parquet'
    first_mtime = target.stat().st_mtime_ns
    with ZipFile(archive_path, 'w') as archive:
        archive.writestr(filename, header + january + february)
    build.minute_init(archive_path, tmp_path, {filename: first})
    _, second = build.minute_member(filename)
    build.ARCHIVE.close()
    assert first['months']['2024-01']['hash'] == second['months']['2024-01']['hash']
    assert target.stat().st_mtime_ns == first_mtime
    assert (tmp_path / 'minute/2024-02/600519.SH.parquet').exists()
    assert not list(tmp_path.rglob('*.tmp'))


def test_flags_real_300313_case_and_incremental(tmp_path):
    (tmp_path / 'daily').mkdir()
    rows = [
        {'code': '300313.SZ', 'date': date(2020, 8, 21), 'pre_close': 7.39,
         'open': 7.39, 'high': 7.76, 'low': 7.39, 'close': 7.76, 'amount': 1000.,
         'listing_date': date(2012,4,25), 'listing_age': 1000},
        {'code': '300313.SZ', 'date': date(2020, 8, 24), 'pre_close': 7.76,
         'open': 7.99, 'high': 9.31, 'low': 7.8, 'close': 9.31, 'amount': 239978.052,
         'listing_date': date(2012,4,25), 'listing_age': 1001},
        {'code': '688999.SH', 'date': date(2020, 8, 24), 'pre_close': 10.,
         'open': 10., 'high': 12., 'low': 10., 'close': 12., 'amount': 1000.,
         'listing_date': date(2020,8,24), 'listing_age': 1},
    ]
    pq.write_table(pa.Table.from_pylist(rows), tmp_path / 'daily/2020.parquet')
    build.build_flags(tmp_path)
    flags = pq.read_table(tmp_path / 'daily_flags/2020.parquet').to_pylist()
    case = next(row for row in flags if row['code'] == '300313.SZ' and row['date'] == date(2020,8,24))
    assert case['limit_up'] == 9.31
    assert case['is_limit_up'] and case['board'] == 2
    new_stock = next(row for row in flags if row['code'] == '688999.SH')
    assert not new_stock['is_limit_up'] and new_stock['unlimited']
    target = tmp_path / 'sentiment.parquet'
    before = target.stat().st_mtime_ns
    build.build_flags(tmp_path)
    assert target.stat().st_mtime_ns == before
    summary = pq.read_table(target).to_pylist()[-1]
    assert summary['n_limit_up'] == 1 and summary['board_ladder'] == json.dumps({'2': 1})
    assert summary['yday_limitup_ret'] > 19


def test_incremental_year_preserves_board_and_previous_return(tmp_path):
    (tmp_path / 'daily').mkdir()
    first = {'code': '600519.SH', 'date': date(2020,12,31), 'pre_close': 10., 'high': 11.,
             'low': 10., 'close': 11., 'amount': 1000., 'listing_date': date(2001,8,27), 'listing_age': 4000}
    pq.write_table(pa.Table.from_pylist([first]), tmp_path / 'daily/2020.parquet')
    build.build_flags(tmp_path)
    old_mtime = (tmp_path / 'daily_flags/2020.parquet').stat().st_mtime_ns
    second = {**first, 'date': date(2021,1,4), 'pre_close': 11., 'high': 12.1,
              'close': 12.1, 'listing_age': 4001}
    pq.write_table(pa.Table.from_pylist([second]), tmp_path / 'daily/2021.parquet')
    build.build_flags(tmp_path)
    assert (tmp_path / 'daily_flags/2020.parquet').stat().st_mtime_ns == old_mtime
    assert pq.read_table(tmp_path / 'daily_flags/2021.parquet')['board'][0].as_py() == 2
    sentiments = pq.read_table(tmp_path / 'sentiment.parquet').to_pylist()
    assert len(sentiments) == 2
    assert round(sentiments[-1]['yday_limitup_ret'], 8) == 10.


def test_2026_month_archive_daily_members_are_merged(tmp_path):
    archive_path = tmp_path / 'month.zip'
    first_member = '2026-02/20260202_1min/sh600519.csv'
    second_member = '2026-02/20260203_1min/sh600519.csv'
    header = 'datetime,code,name,open,close,high,low,volume,amount\n'
    with ZipFile(archive_path, 'w') as archive:
        archive.writestr(first_member, header + '2026-02-02 09:30:00,sh600519,贵州茅台,10,10,10,10,1,1000\n')
        archive.writestr(second_member, header + '2026/02/03 09:30,sh600519,贵州茅台,11,11,11,11,1,1100\n')
    build.minute_init(archive_path, tmp_path, {})
    key, info = build.minute_member(('sh600519', [second_member, first_member]))
    build.ARCHIVE.close()
    assert key == 'sh600519'
    rows = pq.read_table(tmp_path / 'minute/2026-02/600519.SH.parquet').to_pylist()
    assert [row['date'] for row in rows] == [date(2026,2,2), date(2026,2,3)]
    assert info['months']['2026-02']['rows'] == 2


def test_ipo_missing_first_factor_still_excludes_exactly_five_days(tmp_path):
    (tmp_path / 'daily').mkdir()
    days = [date(2026,11,day) for day in [10,11,12,13,16,17]]
    rows = [{'code': '688827.SH', 'date': day, 'pre_close': 10., 'high': 12., 'low': 10.,
             'close': 12., 'amount': 1000., 'listing_date': date(2026,11,11) if position else None,
             'listing_age': position if position else None} for position, day in enumerate(days)]
    pq.write_table(pa.Table.from_pylist(rows), tmp_path / 'daily/2026.parquet')
    build.build_flags(tmp_path)
    flags = pq.read_table(tmp_path / 'daily_flags/2026.parquet').to_pylist()
    assert [row['unlimited'] for row in flags] == [True] * 5 + [False]
    assert [row['is_limit_up'] for row in flags] == [False] * 5 + [True]
