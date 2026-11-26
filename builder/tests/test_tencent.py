from datetime import date, datetime, timedelta

import pytest

from replay_pipeline.tencent import (UpdateStopped, aggregate_daily, fetch_minutes, parse_snapshots,
                                     parse_timeline, snapshot_daily)


@pytest.mark.parametrize('prefix', ['sh', 'sz', 'bj'])
def test_snapshot_fixed_fields_and_units(prefix):
    fields = [''] * 88
    values = {1: '贵州茅台', 2: '600519', 3: '1474.84', 4: '1460.00', 5: '1458.00', 6: '46674',
              30: '20261125161439', 31: '14.84', 32: '1.02', 33: '1480.00', 34: '1447.00',
              35: '1474.84/46674/6842300000', 37: '684234', 38: '0.37', 39: '21.5',
              44: '18436.70', 45: '18436.70', 46: '6.5', 47: '1606', 48: '1314', 49: '1.2',
              57: '684233.5769', 72: '1250081601', 73: '1250081601'}
    for position, value in values.items():
        fields[position] = value
    payload = f'v_{prefix}600519="{"~".join(fields)}";'.encode('gbk')
    row = parse_snapshots(payload)[f'600519.{prefix.upper()}']
    assert row['name'] == '贵州茅台'
    assert row['timestamp'] == datetime(2026, 11, 25, 16, 14, 39)
    assert row['pre_close'] == 1460
    assert row['volume'] == 46674
    assert row['amount'] == pytest.approx(6842335.769)
    assert row['circ_mv'] == row['total_mv'] == 184367000
    assert row['float_share'] == row['total_share'] == pytest.approx(125008.1601)
    assert row['limit_up'] == 1606
    assert row['limit_down'] == 1314
    assert snapshot_daily(row)['date'] == date(2026, 11, 25)
    assert snapshot_daily({**row, 'volume': 0}) is None
    assert snapshot_daily({**row, 'timestamp': datetime(2026, 11, 25, 14, 59)}) is None


def test_minutes_use_confirmed_800_limit():
    class Client:
        def get(self, url, params):
            assert params == {'param': 'bj920002,m1,,800'}
            return {'code': 0, 'data': {'bj920002': {'m1': []}}}

    assert fetch_minutes(Client(), '920002.BJ') == []


def test_timeline_does_not_fill_missing_minutes_or_include_after_hours():
    day = date(2026, 11, 25)
    result = parse_timeline([{'date': '20261125', 'prec': '10', 'data':
                             ['0930 10 1 1000', '0932 10 3 3000', '1130 10 100 100000',
                              '1300 10 102 102000', '1500 10 200 200000', '1530 10 300 300000']}])[day]
    assert result['amount'] == 200
    assert datetime(2026, 11, 25, 9, 32) not in result['minutes']
    assert result['minutes'][datetime(2026, 11, 25, 13)] == 2000
    corrected = parse_timeline([{'date': '20261125', 'prec': '10', 'data':
                                ['0930 10 2 2000', '0931 10 2 1999.9', '0932 10 3 3000']}])[day]
    assert datetime(2026, 11, 25, 9, 31) not in corrected['minutes']
    assert corrected['minutes'][datetime(2026, 11, 25, 9, 32)] == pytest.approx(1000.1)


def test_beijing_daily_requires_full_minutes_and_real_reference():
    day = date(2026, 11, 23)
    stamps = [datetime(2026, 11, 23, 9, 30) + timedelta(minutes=minute) for minute in range(121)]
    stamps += [datetime(2026, 11, 23, 13, 1) + timedelta(minutes=minute) for minute in range(120)]
    bars = [{'datetime': stamp, 'date': day, 'open_cents': 1000, 'close_cents': 1100,
             'high_cents': 1200, 'low_cents': 950, 'volume': 10., 'amount': 10000.} for stamp in stamps]
    timeline = {day: {'pre_close': 10., 'amount': 2410., 'volume': 2410.}}
    row = aggregate_daily('920002.BJ', bars, timeline)[0]
    assert row['open'] == 10
    assert row['high'] == 12
    assert row['low'] == 9.5
    assert row['close'] == 11
    assert row['pre_close'] == 10
    assert row['volume'] == 2410
    assert row['amount'] == 2410
    assert aggregate_daily('920002.BJ', bars[1:], timeline) == []
    assert aggregate_daily('920002.BJ', bars[:-1], timeline) == []
    with pytest.raises(UpdateStopped, match='可靠昨收'):
        aggregate_daily('920002.BJ', bars, {})
    with pytest.raises(UpdateStopped, match='累计量'):
        aggregate_daily('920002.BJ', bars, {day: {**timeline[day], 'volume': 3000}})


def test_timeline_without_cumulative_amount_keeps_amount_empty():
    from replay_pipeline.tencent import parse_timeline
    result = parse_timeline([{'date': '20261124', 'prec': '18.00',
                              'data': ['0930 18.25 102', '0931 18.19 185', '1500 18.20 300']}])
    day = next(iter(result.values()))
    assert day['amount'] is None and day['volume'] == 300 and day['minutes'] == {}


def test_star_market_minute_volume_converted_from_shares_to_lots():
    from datetime import date
    from replay_pipeline.tencent import normalize_minutes
    line = ['202611201344', '29.00', '29.10', '29.20', '28.90', '3542.00']
    star = normalize_minutes([line], {date(2026, 11, 20)}, {}, '688027.SH')
    main = normalize_minutes([line], {date(2026, 11, 20)}, {}, '600519.SH')
    assert star[0]['volume'] == 35 and main[0]['volume'] == 3542
