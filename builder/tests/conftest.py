from datetime import date, datetime, timedelta
import json

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from fastapi.testclient import TestClient

from replay_pipeline.api import create_app


@pytest.fixture
def client(tmp_path):
    (tmp_path / 'daily').mkdir()
    (tmp_path / 'daily_flags').mkdir()
    (tmp_path / 'minute/2024-01').mkdir(parents=True)
    daily = []
    flags = []
    sentiment = []
    first = date(2023, 6, 1)
    days = [first + timedelta(days=offset) for offset in range(250)]
    for position, day in enumerate(days):
        daily.append({'code': '600519.SH', 'date': day, 'open': 10., 'high': 11., 'low': 9.,
                      'close': 10. if day <= date(2024, 1, 2) else 12., 'pre_close': 10.,
                      'volume': 100., 'amount': 1000., 'pct_chg': 0., 'turnover': 1.,
                      'circ_mv': 1000., 'hfq': 1. if day < date(2024, 1, 2) else 2.})
        flags.append({'code': '600519.SH', 'date': day, 'limit_up': 11., 'limit_down': 9.,
                      'is_limit_up': position % 3 == 0, 'is_limit_down': False, 'touched_up': True,
                      'broken': position % 3 != 0, 'board': 2 if position % 3 == 0 else 0,
                      'first_board': False})
        sentiment.append({'date': day, 'n_stocks': 1, 'n_up': 0, 'n_down': 0, 'n_limit_up': 1,
                          'n_limit_down': 0, 'n_broken': 0, 'broken_rate': .1, 'max_board': 2,
                          'board_ladder': json.dumps({'2': 1}), 'yday_limitup_ret': 1.,
                          'yday_board_ret': 1., 'total_amount': 1.})
    pq.write_table(pa.Table.from_pylist(daily), tmp_path / 'daily/2024.parquet')
    pq.write_table(pa.Table.from_pylist(flags), tmp_path / 'daily_flags/2024.parquet')
    pq.write_table(pa.Table.from_pylist(sentiment), tmp_path / 'sentiment.parquet')
    pq.write_table(pa.table({'code': ['600519.SH'], 'name': ['贵州茅台']}), tmp_path / 'names.parquet')
    minute_times = [datetime(2024, 1, 2, 9, 30) + timedelta(minutes=offset) for offset in range(121)]
    minute_times += [datetime(2024, 1, 2, 13, 1) + timedelta(minutes=offset) for offset in range(120)]
    rows = [{'datetime': stamp, 'date': date(2024, 1, 2), 'open_cents': 1000,
             'high_cents': 1000, 'low_cents': 1000, 'close_cents': 1000, 'volume': 1., 'amount': 1000.}
            for stamp in minute_times]
    pq.write_table(pa.Table.from_pylist(rows), tmp_path / 'minute/2024-01/600519.SH.parquet')
    pq.write_table(pa.table({'code': ['600519.SH'], 'month': ['2024-01'], 'first': [date(2024, 1, 2)],
                            'last': [date(2024, 1, 2)], 'rows': [241]}), tmp_path / 'minute_index.parquet')
    app = create_app(tmp_path)
    with TestClient(app) as test_client:
        yield test_client
    app.state.repository.sqlite.close()
    app.state.repository.connection.close()
