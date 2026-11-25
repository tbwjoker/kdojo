from datetime import date
from zipfile import ZipFile

import pyarrow.parquet as pq

from replay_pipeline import build


def test_factor_mixed_date_formats_and_skip_resource_forks(tmp_path):
    raw = tmp_path / 'raw'
    (raw / '复权因子').mkdir(parents=True)
    store = tmp_path / 'store'
    store.mkdir()
    with ZipFile(raw / '复权因子/复权因子_后复权.zip', 'w') as archive:
        archive.writestr('600519.SH.csv', '股票代码,交易日期,复权因子\n600519.SH,2024-01-02,1\n600519.SH,20240103,2\n')
        archive.writestr('__MACOSX/._600519.SH.csv', 'not a csv')
    manifest = {}
    build.build_factors(store, manifest, raw)
    rows = pq.read_table(store / 'factors.parquet').to_pylist()
    assert [row['date'] for row in rows] == [date(2024,1,2), date(2024,1,3)]
    assert [row['listing_age'] for row in rows] == [1, 2]
    assert rows[1]['listing_date'] == date(2024,1,2)
    assert rows[1]['hfq'] == 2
    before = (store / 'factors.parquet').stat().st_mtime_ns
    build.build_factors(store, manifest, raw)
    assert (store / 'factors.parquet').stat().st_mtime_ns == before
    assert not list(store.glob('*.tmp'))
