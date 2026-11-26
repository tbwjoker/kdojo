from datetime import date
import csv
from io import StringIO
from zipfile import ZipFile

import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from import_vendor import fill_missing, import_vendor
from replay_pipeline.build import build_daily, build_factors, build_flags, minute_init, minute_member, write_table
from replay_pipeline import build
from replay_pipeline.tencent import UpdateStopped


def zip_csv(path, filename, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    content = StringIO()
    writer = csv.DictWriter(content, fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
    with ZipFile(path, 'w') as archive:
        archive.writestr(filename, content.getvalue())


def test_vendor_preserves_public_values_and_is_idempotent(tmp_path):
    store, raw = tmp_path / 'store', tmp_path / 'raw'
    store.mkdir()
    fields = ['open', 'high', 'low', 'close', 'pre_close', 'change', 'pct_chg', 'volume', 'amount',
              'turnover', 'turnover_free', 'volume_ratio', 'pe', 'pe_ttm', 'pb', 'ps', 'ps_ttm',
              'dv_yield', 'dv_ttm', 'total_share', 'float_share', 'free_share', 'total_mv', 'circ_mv']
    first = {'code': '600001.SH', 'datetime': '2026-11-20', **dict.fromkeys(fields, 1.)}
    first.update(open=10., high=10., low=10., close=10., pre_close=10.)
    second = {**first, 'datetime': '2026-11-23', 'close': 11., 'high': 11.}
    factor_path = raw / '复权因子/复权因子_后复权.zip'
    factor_rows = [{'股票代码': '600001.SH', '交易日期': '2026-11-20', '复权因子': 1.},
                   {'股票代码': '600001.SH', '交易日期': '2026-11-23', '复权因子': 1.}]
    zip_csv(factor_path, '600001.csv', factor_rows)
    zip_csv(raw / '全A日K/2026.zip', '600001.csv', [first, second])
    manifest = {}
    build_factors(store, manifest, raw)
    build_daily(store, [2026], manifest, raw)
    daily_path = store / 'daily/2026.parquet'
    initial = pq.read_table(daily_path)
    tail = {**initial.to_pylist()[-1], 'date': date(2026, 11, 24), 'pre_close': 11., 'close': 11.5,
            'high': 11.5, 'hfq': 1., 'listing_age': 3}
    write_table(pa.Table.from_pylist([*initial.to_pylist(), tail], schema=initial.schema), daily_path)
    factor_table = pq.read_table(store / 'factors.parquet')
    write_table(pa.Table.from_pylist([*factor_table.to_pylist(), tail], schema=factor_table.schema), store / 'factors.parquet')
    build_flags(store)
    write_table(pa.table({'code': ['600001.SH'], 'name': ['测试']}), store / 'names.parquet')
    minute_path = raw / '沪深分钟数据/Stock_1min_2000-now/2026-11_1min.zip'
    minute_first = {'datetime': '2026-11-23 15:00:00', 'code': 'sh600001', 'name': '测试',
                    'open': 11., 'high': 11., 'low': 11., 'close': 11., 'volume': 10., 'amount': 11000.}
    minute_tail = {**minute_first, 'datetime': '2026-11-24 15:00:00', 'close': 11.5, 'high': 11.5}
    zip_csv(minute_path, 'sh600001.csv', [minute_first, minute_tail])
    minute_init(minute_path, store, {})
    try:
        minute_member('sh600001.csv')
    finally:
        build.ARCHIVE.close()
    write_table(pa.table({'code': ['600001.SH'], 'month': ['2026-11'], 'name': ['测试'],
                          'first': pa.array([date(2026, 11, 23)], type=pa.date32()),
                          'last': pa.array([date(2026, 11, 24)], type=pa.date32()), 'rows': [2]}), store / 'minute_index.parquet')
    zip_csv(factor_path, '600001.csv', [{**row, '复权因子': 2.} for row in factor_rows])
    zip_csv(raw / '全A日K/2026.zip', '600001.csv', [first, {**second, 'close': 10.5}])
    zip_csv(minute_path, 'sh600001.csv', [{**minute_first, 'close': 10.5}])
    result = import_vendor(store, raw, tmp_path / 'backup')
    assert result['years'] == [2026]
    rows = pq.read_table(daily_path).to_pylist()
    assert [row['close'] for row in rows] == [10., 11., 11.5]
    assert rows[-1]['hfq'] == 1.
    assert pq.read_table(store / 'minute/2026-11/600001.SH.parquet')['close_cents'].to_pylist() == [1100, 1150]
    assert pq.read_table(store / 'minute_index.parquet')['rows'].to_pylist() == [2]
    before = {path: path.stat().st_mtime_ns for path in store.rglob('*.parquet')}
    assert import_vendor(store, raw, tmp_path / 'backup') == {'unchanged': True}
    assert before == {path: path.stat().st_mtime_ns for path in store.rglob('*.parquet')}
    assert not list(store.glob('.daily-update-*'))


def test_vendor_rejects_duplicate_keys(tmp_path):
    table = pa.table({'code': ['600001.SH', '600001.SH'], 'date': [date(2026, 11, 20)] * 2})
    with pytest.raises(UpdateStopped, match='重复键'):
        fill_missing(tmp_path / 'daily.parquet', table, ['code', 'date'], ['code', 'date'])
    assert not (tmp_path / 'daily.parquet').exists()


def test_vendor_fills_absent_rows_null_nan_and_preserves_zero(tmp_path):
    target = tmp_path / 'daily.parquet'
    write_table(pa.table({'code': ['600001.SH'] * 2, 'date': [date(2026, 11, 20), date(2026, 11, 23)],
                          'close': [10., 11.], 'pe_ttm': pa.array([None, float('nan')], type=pa.float64()),
                          'turnover_free': [0., 1.]}), target)
    source = pa.table({'code': ['600001.SH'] * 3, 'date': [date(2026, 11, day) for day in [20, 23, 24]],
                       'close': [99., 99., 12.], 'pe_ttm': [5., 6., 7.], 'turnover_free': [8., 8., 8.]})
    fill_missing(target, source, ['code', 'date'], ['code', 'date'])
    result = pq.read_table(target)
    assert result['close'].to_pylist() == [10., 11., 12.]
    assert result['pe_ttm'].to_pylist() == [5., 6., 7.]
    assert result['turnover_free'].to_pylist() == [0., 1., 8.]
    before = target.stat().st_mtime_ns
    fill_missing(target, source, ['code', 'date'], ['code', 'date'])
    assert target.stat().st_mtime_ns == before
