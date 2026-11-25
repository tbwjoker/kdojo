import csv
import io
from zipfile import ZipFile

import pyarrow.parquet as pq
import pytest

from replay_pipeline import build
from replay_pipeline.verify import verify


def test_build_requires_explicit_paths(monkeypatch):
    monkeypatch.setattr('sys.argv', ['replay-build'])
    with pytest.raises(SystemExit) as error:
        build.main()
    assert error.value.code == 2


def test_cli_build_daily_store_from_portable_vendor_layout(tmp_path, monkeypatch):
    raw = tmp_path / 'raw'
    store = tmp_path / 'output'
    (raw / '复权因子').mkdir(parents=True)
    (raw / '全A日K').mkdir()
    with ZipFile(raw / '复权因子/复权因子_后复权.zip', 'w') as archive:
        archive.writestr('600519.SH.csv', '股票代码,交易日期,复权因子\n600519.SH,2024-01-02,1\n600519.SH,2024-01-03,2\n')
    fields = ['code', 'datetime', 'open', 'high', 'low', 'close', 'pre_close', 'change',
              'pct_chg', 'volume', 'amount', 'turnover', 'turnover_free', 'volume_ratio',
              'pe', 'pe_ttm', 'pb', 'ps', 'ps_ttm', 'dv_yield', 'dv_ttm', 'total_share',
              'float_share', 'free_share', 'total_mv', 'circ_mv']
    stream = io.StringIO()
    writer = csv.DictWriter(stream, fieldnames=fields)
    writer.writeheader()
    for day in ['2024-01-02', '2024-01-03']:
        row = {field: 10 for field in fields}
        row.update(code='600519.SH', datetime=day, high=11, low=9)
        writer.writerow(row)
    with ZipFile(raw / '全A日K/2024.zip', 'w') as archive:
        archive.writestr('2024/600519.SH.csv', stream.getvalue())
    monkeypatch.setattr('sys.argv', ['replay-build', '--raw', str(raw), '--store', str(store), '--skip-minute'])
    build.main()
    rows = pq.read_table(store / 'daily/2024.parquet').to_pylist()
    assert [row['hfq'] for row in rows] == [1, 2]
    assert (store / 'daily_flags/2024.parquet').is_file()
    assert (store / 'sentiment.parquet').is_file()
    assert not list(store.rglob('*.tmp'))


def test_compatible_api_and_verification_never_create_store_journal(client):
    repository = client.app.state.repository
    store = repository.store
    assert not (store / 'journal.sqlite').exists()
    result = verify(store, '600519.SH', '2024-01-02')
    assert result['minute_bars'] == 241
    assert result['l2_crosscheck'] is None
    assert not (store / 'journal.sqlite').exists()
    assert not (store / 'verification.json').exists()
