from datetime import date, datetime, timedelta
from io import BytesIO
import json
from types import SimpleNamespace
from zoneinfo import ZoneInfo
from zipfile import ZipFile

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from openpyxl import Workbook

import update_daily

from replay_pipeline.build import build_flags, write_table
from replay_pipeline.tencent import RateLimited, parse_snapshots, parse_timeline
from update_daily import (SerialClient, SourceError, StoreTransaction, UpdateStopped, append_table, closed_calendar,
                          extend_factor, normalize_minutes,
                          parse_bse, parse_sse, parse_szse, validate_overlap)


def test_factor_ex_rights_and_new_listing():
    previous = {'close': 10., 'hfq': 3., 'listing_date': date(2000, 1, 1), 'listing_age': 500}
    row = {'code': '600001.SH', 'date': date(2026, 11, 23), 'pre_close': 8., 'close': 8.8}
    updated = extend_factor(row, previous)
    assert updated['hfq'] == 3.75
    assert updated['listing_age'] == 501
    assert extend_factor({**row, 'pre_close': 8.8}, updated)['hfq'] == 3.75
    assert extend_factor(row, None, row['date'])['hfq'] == 1.
    assert extend_factor(row, {**previous, 'hfq': None})['hfq'] is None
    with pytest.raises(UpdateStopped):
        extend_factor(row, None)


def test_minute_units():
    day = date(2026, 11, 23)
    timeline = parse_timeline([{'date': '20261123', 'prec': '10', 'data':
                               ['0930 10 1 1000', '0931 10.01 13 13012', '1500 11 1234 1295700', '1530 11 1300 1300000']}])
    minute = normalize_minutes([['202611230931', '10.005', '10.01', '10.02', '10', '12', {}, '0.1']], {day}, timeline)[0]
    assert minute['open_cents'] == 1001
    assert minute['close_cents'] == 1001
    assert minute['volume'] == 12
    assert minute['amount'] == 12012


def test_append_idempotence_keeps_history(tmp_path):
    path = tmp_path / 'daily.parquet'
    first = pa.table({'code': ['600001.SH'], 'date': [date(2026, 11, 20)], 'close': [10.]})
    incoming = pa.table({'code': ['600001.SH', '600001.SH'],
                         'date': [date(2026, 11, 20), date(2026, 11, 23)], 'close': [99., 11.]})
    write_table(first, path)
    assert append_table(path, incoming, ['code', 'date'], ['code', 'date'])
    assert pq.read_table(path)['close'].to_pylist() == [10., 11.]
    modified = path.stat().st_mtime_ns
    assert not append_table(path, incoming, ['code', 'date'], ['code', 'date'])
    assert path.stat().st_mtime_ns == modified
    assert not list(tmp_path.glob('*.tmp'))


def test_nullable_xgb_keys_and_minute_row_groups(tmp_path):
    xgb = tmp_path / 'xgb.parquet'
    rows = pa.table({'date': [date(2026, 11, 23)], 'code': pa.array([None], type=pa.string())})
    assert append_table(xgb, rows, ['date', 'code'], ['date', 'code'])
    assert not append_table(xgb, rows, ['date', 'code'], ['date', 'code'])
    minute = tmp_path / 'minute.parquet'
    rows = pa.table({'datetime': range(2500), 'close_cents': [1000] * 2500})
    assert append_table(minute, rows, ['datetime'], ['datetime'], 1205)
    assert pq.read_metadata(minute).row_group(0).num_rows == 1205


def test_validation_rejects_wrong_amount_unit():
    day = date(2026, 11, 20)
    row = {'code': '600001.SH', 'date': day, 'open': 10., 'close': 11., 'high': 11., 'low': 10.,
           'volume': 1234., 'pre_close': 10., 'amount': 1295.7}
    flags = [{'code': row['code'], 'is_st': False, 'unlimited': False, 'is_limit_up': True}]
    assert validate_overlap([row], [row], flags)['passed']
    report = validate_overlap([{**row, 'amount': row['amount'] * 1000}], [row], flags)
    assert not report['passed']
    assert report['metrics']['amount']['median_source_store_ratio'] == 1000


def minute_comparison_totals():
    return {'stocks': 200, 'bars': 1000,
            'matches': {'open_cents': 900, 'high_cents': 900, 'low_cents': 900,
                        'close_cents': 995, 'volume': 995, 'amount': 950},
            'differences': {'open_cents': [.01, .01, .02], 'high_cents': [.01], 'low_cents': [.01],
                            'close_cents': [], 'amount': [.003, .005, .007]}}


def test_minute_thresholds_accept_snapshot_vendor_differences(tmp_path):
    totals = minute_comparison_totals()
    path = tmp_path / 'minute_validation.json'
    update_daily.check_minute_sample(totals, path)
    report = json.loads(path.read_text())
    assert report['passed']
    assert report['differences']['open_cents']['median'] == .01
    assert report['differences']['amount']['median'] == .005
    assert report['differences']['open_cents']['p99'] > .01
    assert report['rate_thresholds']['close_cents'] == .995


@pytest.mark.parametrize('field', list(update_daily.MINUTE_RATE_THRESHOLDS))
def test_minute_thresholds_reject_rate_below_boundary(field):
    totals = minute_comparison_totals()
    totals['matches'][field] -= 1
    assert not update_daily.minute_validation_report(totals)['passed']


@pytest.mark.parametrize('field,differences', [('open_cents', [.01, .02, .02]),
                                              ('amount', [.0051, .006])])
def test_minute_preflight_rejects_median_and_preserves_distribution(tmp_path, field, differences):
    totals = minute_comparison_totals()
    totals['differences'][field] = differences
    totals['stocks'] = 199
    update_daily.check_minute_sample(totals)
    totals['stocks'] = 200
    path = tmp_path / 'minute_validation.json'
    with pytest.raises(UpdateStopped, match='分钟预检'):
        update_daily.check_minute_sample(totals, path)
    report = json.loads(path.read_text())
    assert report['rates_passed']
    assert not report['differences_passed']
    assert report['differences'][field]['max'] == max(differences)


def test_minute_difference_scope_includes_one_tick_changes_and_excludes_float_noise(tmp_path):
    day = date(2026, 11, 20)
    stamp = datetime(2026, 11, 20, 14)
    baseline = {'datetime': stamp, 'date': day, 'open_cents': 1000, 'high_cents': 1010,
                'low_cents': 990, 'close_cents': 1005, 'volume': 100., 'amount': 100000.}
    path = tmp_path / 'minute/2026-11/600001.SH.parquet'
    write_table(pa.Table.from_pylist([baseline]), path)
    totals = {'stocks': 0, 'bars': 0, 'matches': dict.fromkeys(update_daily.MINUTE_RATE_THRESHOLDS, 0)}
    update_daily.compare_minutes(tmp_path, '600001.SH', [{**baseline, 'open_cents': 1001,
                                                        'amount': 100000.0000001}], totals)
    report = update_daily.minute_validation_report(totals)
    assert report['passed']
    assert report['metrics']['open_cents'] == 1.
    assert report['differences']['open_cents']['median'] == .01
    assert report['differences']['amount']['count'] == 0


def test_minute_zero_amount_and_null_are_reported():
    totals = minute_comparison_totals()
    totals['differences']['amount'] = [float('inf')]
    report = update_daily.minute_validation_report(totals)
    assert not report['passed']
    assert report['differences']['amount']['median'] is None
    assert report['differences']['amount']['unbounded'] == 1
    json.dumps(report, allow_nan=False)


def test_flags_append_matches_full_rebuild_and_preserves_history(tmp_path):
    incremental, full = tmp_path / 'incremental', tmp_path / 'full'
    old_day, new_day = date(2026, 11, 20), date(2026, 11, 23)
    first = {'code': '600001.SH', 'date': old_day, 'pre_close': 10., 'high': 11., 'low': 10.,
             'close': 11., 'amount': 1000., 'listing_date': date(2000, 1, 1), 'listing_age': 500}
    second = {**first, 'date': new_day, 'pre_close': 11., 'high': 12.1, 'close': 12.1, 'listing_age': 501}
    write_table(pa.Table.from_pylist([first]), incremental / 'daily/2026.parquet')
    build_flags(incremental)
    old_flags = pq.read_table(incremental / 'daily_flags/2026.parquet')
    old_sentiment = pq.read_table(incremental / 'sentiment.parquet')
    write_table(pa.Table.from_pylist([first, second]), incremental / 'daily/2026.parquet')
    build_flags(incremental, after=old_day)
    write_table(pa.Table.from_pylist([first, second]), full / 'daily/2026.parquet')
    build_flags(full)
    for relative in ['daily_flags/2026.parquet', 'sentiment.parquet', 'flag_state/2026.parquet']:
        assert pq.read_table(incremental / relative).equals(pq.read_table(full / relative))
    assert pq.read_table(incremental / 'daily_flags/2026.parquet').slice(0, 1).equals(old_flags)
    assert pq.read_table(incremental / 'sentiment.parquet').slice(0, 1).to_pylist() == old_sentiment.to_pylist()


def test_transaction_failure_restores_originals(tmp_path, monkeypatch):
    store = tmp_path / 'store'
    store.mkdir()
    write_table(pa.table({'value': [1]}), store / 'names.parquet')
    original = (store / 'names.parquet').read_bytes()
    transaction = StoreTransaction(store, tmp_path / 'backup')
    write_table(pa.table({'value': [2]}), transaction.stage / 'names.parquet')
    write_table(pa.table({'value': [3]}), transaction.stage / 'sentiment.parquet')
    original_replace = type(store).replace

    def fail_replace(path, target):
        if path == transaction.stage / 'sentiment.parquet':
            raise OSError('synthetic failure')
        return original_replace(path, target)

    monkeypatch.setattr(type(store), 'replace', fail_replace)
    try:
        with pytest.raises(OSError):
            transaction.commit()
        assert (store / 'names.parquet').read_bytes() == original
        assert not (store / 'sentiment.parquet').exists()
        assert not (store / 'update_transaction.json').exists()
    finally:
        transaction.close()
    assert not list(store.glob('.daily-update-*'))
    assert not (store / '.update-cache').exists()


def test_calendar_excludes_open_session_and_weekend():
    class FakeClient:
        def calendar(self, start, now):
            return [date(2026, 11, 20)]

    assert closed_calendar(FakeClient(), date(2026, 11, 20),
                           datetime(2026, 11, 23, 12, tzinfo=ZoneInfo('Asia/Shanghai'))) == [date(2026, 11, 20)]


@pytest.mark.parametrize('status', [403, 429, 500, 501])
def test_http_error_stops_without_retry(status, monkeypatch):
    client = SerialClient()
    calls = []

    class Response:
        status_code = status

    def get(*args, **kwargs):
        calls.append(args)
        return Response()

    monkeypatch.setattr(client.session, 'request', get)
    try:
        with pytest.raises(UpdateStopped, match=f'HTTP {status}'):
            client.get('https://example.invalid', {})
        assert len(calls) == 1
    finally:
        client.close()


def test_proxy_environment_is_ignored(monkeypatch):
    monkeypatch.setenv('HTTPS_PROXY', 'http://127.0.0.1:6152')
    monkeypatch.setenv('HTTP_PROXY', 'http://127.0.0.1:6152')
    monkeypatch.delenv('KDOJO_PROXY', raising=False)
    client = SerialClient()
    try:
        assert client.session.merge_environment_settings('https://qt.gtimg.cn', {}, False, None, None)['proxies'] == {}
    finally:
        client.close()


def test_explicit_surge_proxy_is_used(monkeypatch):
    monkeypatch.setenv('KDOJO_PROXY', 'http://127.0.0.1:6152')
    client = SerialClient()
    try:
        assert client.session.proxies == {'http': 'http://127.0.0.1:6152', 'https': 'http://127.0.0.1:6152'}
    finally:
        client.close()


def test_redirect_preserves_post_and_observes_gap(monkeypatch):
    client = SerialClient()
    starts = []
    timeline = [10.]
    monkeypatch.setattr(update_daily.time, 'monotonic', lambda: timeline[0])
    monkeypatch.setattr(update_daily.time, 'sleep', lambda duration: timeline.__setitem__(0, timeline[0] + duration))

    def respond(method, url, **kwargs):
        starts.append(timeline[0])
        assert method == 'POST'
        assert kwargs['data'] == {'page': 0}
        return SimpleNamespace(status_code=307 if len(starts) == 1 else 200,
                               headers={'Location': url}, content=b'{}')

    monkeypatch.setattr(client.session, 'request', respond)
    try:
        assert client.request('https://www.bse.cn/example', {'page': 0}, method='POST').content == b'{}'
        assert starts == pytest.approx([10., 10.4])
        assert client.requests == 2
    finally:
        client.close()


def test_empty_response_stops_immediately(monkeypatch):
    client = SerialClient()
    monkeypatch.setattr(client.session, 'request', lambda *args, **kwargs: SimpleNamespace(status_code=200, content=b' '))
    try:
        with pytest.raises(UpdateStopped, match='空响应'):
            client.get('https://example.invalid', {})
        assert client.requests == 1
    finally:
        client.close()


def test_three_errors_stop_and_requests_are_spaced(monkeypatch):
    client = SerialClient()
    clock = [10.]
    starts = []

    def sleep(seconds):
        clock[0] += seconds

    def request(*args, **kwargs):
        starts.append(clock[0])
        clock[0] += .1
        return SimpleNamespace(status_code=400)

    monkeypatch.setattr(update_daily.time, 'monotonic', lambda: clock[0])
    monkeypatch.setattr(update_daily.time, 'sleep', sleep)
    monkeypatch.setattr(client.session, 'request', request)
    try:
        for expected in [SourceError, SourceError, UpdateStopped]:
            with pytest.raises(expected):
                client.get('https://example.invalid', {})
        assert starts == pytest.approx([10., 10.5, 11.])
        assert client.requests == 3
    finally:
        client.close()


def test_exchange_lists_and_listing_dates():
    shanghai = parse_sse({'result': [{'A_STOCK_CODE': '600001', 'COMPANY_ABBR': '沪股', 'LISTING_DATE': '2000-01-01'}],
                          'pageHelp': {'total': 1}})
    assert shanghai['600001.SH']['listing_date'] == date(2000, 1, 1)
    workbook = Workbook()
    workbook.active.append(['A股代码', 'A股简称', 'A股上市日期'])
    workbook.active.append(['000001', '深股', '1991-04-03'])
    content = BytesIO()
    workbook.save(content)
    workbook.close()
    assert parse_szse(content.getvalue())['000001.SZ']['name'] == '深股'
    bad_dimension = BytesIO()
    with ZipFile(content) as original, ZipFile(bad_dimension, 'w') as broken:
        for name in original.namelist():
            data = original.read(name)
            if name == 'xl/worksheets/sheet1.xml':
                data = data.replace(b'ref="A1:C2"', b'ref="A1"')
            broken.writestr(name, data)
    assert parse_szse(bad_dimension.getvalue())['000001.SZ']['name'] == '深股'
    beijing = [{'content': [{'xxzqdm': '920001', 'xxzqjc': '京股', 'xxssrq': '2026-11-23'}], 'totalPages': 1, 'totalElements': 1}]
    entries, pages, total = parse_bse(f'callback({json.dumps(beijing)});')
    assert entries['920001.BJ']['listing_date'] == date(2026, 11, 23)
    assert pages == total == 1
    with pytest.raises(UpdateStopped, match='分页不完整'):
        parse_sse({'result': [{'A_STOCK_CODE': '600001', 'COMPANY_ABBR': '沪股'}], 'pageHelp': {'total': 2}})


def test_quote_batches_never_exceed_100():
    sizes = []

    class Client:
        def request(self, url, params):
            assert url.startswith('https://qt.gtimg.cn/q=')
            codes = url.split('=')[1].split(',')
            sizes.append(len(codes))
            lines = []
            for code in codes:
                fields = [''] * 58
                fields[1], fields[2] = '股票', code[2:]
                lines.append(f'v_{code}="' + '~'.join(fields) + '";')
            return SimpleNamespace(content='\n'.join(lines).encode('gbk'))

    quotes = update_daily.fetch_quotes(Client(), [f'{position:06}.SZ' for position in range(205)])
    assert len(quotes) == 205
    assert sizes == [100, 100, 5]


@pytest.fixture
def update_case(tmp_path, monkeypatch):
    store = tmp_path / 'store'
    code = '600001.SH'
    baseline = date(2026, 11, 20)
    daily = [{'code': code, 'date': date(2026, 11, day), 'open': prior, 'pre_close': prior, 'close': close,
              'high': max(prior, close), 'low': min(prior, close), 'volume': 1000., 'amount': 1000.,
              'pct_chg': (close / prior - 1) * 100, 'change': close - prior, 'turnover': None}
             for day, prior, close in [(20, 10., 10.), (23, 10., 11.), (24, 11., 12.1), (25, 12.1, 10.9)]]
    timeline = {date(2026, 11, day): {'pre_close': prior, 'amount': 1000.,
                                    'minutes': {datetime(2026, 11, day, 15): 1000.}} for day, prior in [(20, 10.), (23, 10.), (24, 11.), (25, 12.1)]}
    first = {**daily[0], 'hfq': 2., 'listing_date': date(2000, 1, 1), 'listing_age': 500}
    write_table(pa.Table.from_pylist([first]), store / 'daily/2026.parquet')
    factor_schema = pa.schema([('code', pa.string()), ('date', pa.date32()), ('hfq', pa.float64()),
                              ('listing_date', pa.date32()), ('listing_age', pa.int32())])
    write_table(pa.Table.from_pylist([first], schema=factor_schema), store / 'factors.parquet')
    write_table(pa.table({'code': [code, '000099.SZ'], 'name': ['测试', '退市测试']}), store / 'names.parquet')
    minute_schema = pa.schema([('datetime', pa.timestamp('ms')), ('date', pa.date32()),
        ('open_cents', pa.int32()), ('high_cents', pa.int32()), ('low_cents', pa.int32()),
        ('close_cents', pa.int32()), ('volume', pa.float64()), ('amount', pa.float64())])
    minute = normalize_minutes([['202611201500', '10', '10', '10', '10', '1']], {baseline}, timeline)
    write_table(pa.Table.from_pylist(minute, schema=minute_schema), store / 'minute/2026-11/600001.SH.parquet')
    write_table(pa.Table.from_pylist([{'code': code, 'month': '2026-11', 'name': '测试',
                                     'first': baseline, 'last': baseline, 'rows': 1}]), store / 'minute_index.parquet')
    build_flags(store)
    monkeypatch.setattr(update_daily, 'fetch_official_stocks', lambda client: {code: {'name': '官方名', 'listing_date': date(2000, 1, 1)}})
    monkeypatch.setattr(update_daily, 'fetch_quotes', lambda client, codes: {code: {'name': '新名称', 'timestamp': None, 'date': None}})
    monkeypatch.setattr(update_daily, 'fetch_xgb', lambda *args: None)
    minute_requests = []

    class FakeSource:
        requests = 0

        def __enter__(self):
            return self

        def __exit__(self, *arguments):
            pass

        def calendar(self, start, now):
            return [date(2026, 11, day) for day in [20, 23, 24, 25]]

        def history(self, symbol, start, end):
            self.requests += 1
            return daily if symbol == code else []

    def minutes(client, symbol, get=None):
        if symbol not in minute_requests:  # 实际运行中第二遍走磁盘缓存，不重复请求
            minute_requests.append(symbol)
        return ([[f'202611{day}1500', '10', '10', '10', '10', '1'] for day in [20, 23, 24, 25]] if symbol == code else [])

    monkeypatch.setattr(update_daily, 'BaostockSource', FakeSource)
    monkeypatch.setattr(update_daily, 'fetch_minutes', minutes)
    monkeypatch.setattr(update_daily, 'fetch_timeline', lambda client, symbol, get=None: timeline if symbol == code else {})
    client = SimpleNamespace(requests=0, xgb_requests=0, network_seconds=0, gap=.4)

    args = SimpleNamespace(store=store, backup_root=tmp_path / 'backups', xgb_script=tmp_path / 'xgb.py')
    now = datetime(2026, 11, 25, 16, 40, tzinfo=ZoneInfo('Asia/Shanghai'))
    return args, client, now, minute_requests


def test_full_update_transaction_and_second_run(update_case, caplog):
    args, client, now, minute_requests = update_case
    store = args.store
    original = (store / 'daily/2026.parquet').read_bytes()
    caplog.set_level('INFO', logger='update_daily')
    report = update_daily.run_update(args, client, now)
    assert report['last_day'] == '2026-11-25'
    days = ['2026-11-23', '2026-11-24', '2026-11-25']
    assert report['phases'] == {phase: {'status': 'committed', 'pending': [], 'committed': days}
                                for phase in ('daily', 'minute')}
    assert caplog.text.index('DAILY_PHASE_COMMITTED 2026-11-25') < caplog.text.index('MINUTE_MODE')
    assert caplog.text.count('MINUTE_PHASE_COMMITTED') == caplog.text.count('DAY_COMMITTED') == 3
    assert [item['rows'] for item in report['days'].values()] == [1, 1, 1]
    assert [item['max_board'] for item in report['sentiment']] == [1, 2, 0]
    assert [item['minute']['available'] for item in report['days'].values()] == [1, 1, 1]
    assert [item['minute']['missing'] for item in report['days'].values()] == [['000099.SZ']] * 3
    assert minute_requests == ['000099.SZ', '600001.SH']
    assert pq.read_table(store / 'factors.parquet')['hfq'].to_pylist() == [2.] * 4
    assert pq.read_table(store / 'names.parquet')['name'].to_pylist() == ['退市测试', '新名称']
    assert sorted(args.backup_root.glob('*/daily/2026.parquet'))[0].read_bytes() == original
    assert not list(store.glob('.daily-update-*'))
    modified = (store / 'daily/2026.parquet').stat().st_mtime_ns
    assert update_daily.run_update(args, client, now)['unchanged']
    assert (store / 'daily/2026.parquet').stat().st_mtime_ns == modified


def test_later_day_failure_keeps_committed_day(update_case, monkeypatch):
    args, client, now, minute_requests = update_case

    def fail_second_day(script, days, transaction, client):
        if days == [date(2026, 11, 24)]:
            raise UpdateStopped('synthetic 429')

    monkeypatch.setattr(update_daily, 'fetch_xgb', fail_second_day)
    with pytest.raises(UpdateStopped, match='synthetic 429'):
        update_daily.run_update(args, client, now)
    for relative in ['daily/2026.parquet', 'daily_flags/2026.parquet', 'sentiment.parquet', 'factors.parquet']:
        assert max(pq.read_table(args.store / relative)['date'].to_pylist()) == date(2026, 11, 25)
    assert max(pq.read_table(args.store / 'minute_index.parquet')['last'].to_pylist()) == date(2026, 11, 23)
    assert max(pq.read_table(args.store / 'minute/2026-11/600001.SH.parquet')['date'].to_pylist()) == date(2026, 11, 23)
    report = json.loads((args.store / 'daily_update_report.json').read_text())
    assert report['phases']['daily']['status'] == 'committed'
    assert report['phases']['minute']['pending'] == ['2026-11-24', '2026-11-25']
    assert not list(args.store.glob('.daily-update-*'))
    assert not (args.store / 'update_transaction.json').exists()
    monkeypatch.setattr(update_daily, 'fetch_xgb', lambda *args: None)
    resumed = update_daily.run_update(args, client, now)
    assert resumed['phases']['minute']['committed'] == report['phases']['minute']['pending']


def test_all_market_minutes_exceed_top_200(update_case):
    args, client, now, minute_requests = update_case
    names_path = args.store / 'names.parquet'
    names = pq.read_table(names_path).to_pylist()
    names.extend({'code': f'{position:06}.SZ', 'name': '全市场测试'} for position in range(1000, 1205))
    write_table(pa.Table.from_pylist(names), names_path)
    report = update_daily.run_update(args, client, now)
    assert len(minute_requests) == 207
    assert set(minute_requests) == {row['code'] for row in names}
    assert all(summary['minute']['pool'] == 207 for summary in report['days'].values())


def test_minute_transport_failure_resumes_without_daily_source(update_case, monkeypatch):
    args, client, now, minute_requests = update_case
    original_index = (args.store / 'minute_index.parquet').read_bytes()
    original_minute = (args.store / 'minute/2026-11/600001.SH.parquet').read_bytes()

    def fetch(*arguments, **kwargs):
        raise UpdateStopped('synthetic empty response')

    with monkeypatch.context() as failure:
        failure.setattr(update_daily, 'fetch_minutes', fetch)
        with pytest.raises(UpdateStopped, match='synthetic empty response'):
            update_daily.run_update(args, client, now)
    assert (args.store / 'minute_index.parquet').read_bytes() == original_index
    assert (args.store / 'minute/2026-11/600001.SH.parquet').read_bytes() == original_minute
    assert pq.read_table(args.store / 'sentiment.parquet')['n_limit_up'].to_pylist() == [0, 1, 1, 0]
    daily = args.store / 'daily/2026.parquet'
    assert max(pq.read_table(daily)['date'].to_pylist()) == date(2026, 11, 25)
    modified = daily.stat().st_mtime_ns
    report = json.loads((args.store / 'daily_update_report.json').read_text())
    pending = report['phases']['minute']['pending']
    assert report['phases']['minute']['status'] == 'failed'
    assert pending == report['phases']['daily']['committed'] == ['2026-11-23', '2026-11-24', '2026-11-25']
    monkeypatch.setattr(update_daily.BaostockSource, '__enter__', lambda *_: pytest.fail('不应连接日线源'))
    monkeypatch.setattr(update_daily, 'fetch_quotes', lambda *_: pytest.fail('不应重复取日线快照'))
    resumed = update_daily.run_update(args, client, now)
    assert resumed['phases']['daily']['status'] == 'skipped'
    assert resumed['phases']['minute']['committed'] == pending
    assert max(pq.read_table(args.store / 'minute_index.parquet')['last'].to_pylist()) == date(2026, 11, 25)
    assert daily.stat().st_mtime_ns == modified
    assert not list(args.store.glob('.daily-update-*'))


def test_empty_minute_coverage_is_not_a_pending_transaction(update_case, monkeypatch):
    args, client, now, minute_requests = update_case
    original = update_daily.fetch_minutes
    monkeypatch.setattr(update_daily, 'fetch_minutes', lambda *args: [row for row in original(*args)
                                                                      if row[0].startswith('20261120')])
    report = update_daily.run_update(args, client, now)
    assert all(details['minute']['available'] == 0 for details in report['days'].values())
    assert max(pq.read_table(args.store / 'minute_index.parquet')['last'].to_pylist()) == update_daily.BENCHMARK
    monkeypatch.setattr(update_daily, 'fetch_minutes', lambda *_: pytest.fail('已提交的分钟缺口不重复请求'))
    assert update_daily.run_update(args, client, now)['unchanged']


def test_beijing_fill_repairs_later_snapshot_and_sentiment(update_case, monkeypatch, caplog):
    args, client, now, minute_requests = update_case
    store = args.store
    code = '920001.BJ'
    baseline = {**update_daily.read_day(store, 'daily', update_daily.BENCHMARK)[0], 'code': code}
    for relative in ['daily/2026.parquet', 'factors.parquet']:
        path = store / relative
        append_table(path, pa.Table.from_pylist([baseline], schema=pq.read_schema(path)), ['code', 'date'], ['code', 'date'])
    build_flags(store)
    official = update_daily.fetch_official_stocks(client)
    official[code] = {'name': '京股', 'listing_date': baseline['listing_date']}
    monkeypatch.setattr(update_daily, 'fetch_official_stocks', lambda *_: official)
    first, last = date(2026, 11, 23), date(2026, 11, 25)
    quote = {**baseline, 'date': last, 'timestamp': datetime(2026, 11, 25, 15), 'name': '京股', 'pre_close': 13.,
             'open': 13., 'high': 13., 'low': 13., 'close': 13.}
    monkeypatch.setattr(update_daily, 'fetch_quotes', lambda *_: {code: quote})
    original_minutes, original_timeline = update_daily.fetch_minutes, update_daily.fetch_timeline
    stamps = [datetime(2026, 11, 23, 9, 30) + timedelta(minutes=offset) for offset in range(121)]
    stamps.extend(datetime(2026, 11, 23, 13, 1) + timedelta(minutes=offset) for offset in range(120))
    bars = [[stamp.strftime('%Y%m%d%H%M'), '10', '13', '13', '10', '1'] for stamp in stamps]

    def minutes(client, symbol, get=None):
        daily_report = json.loads((store / 'daily_update_report.json').read_text())
        assert [details['beijing_gap'] for details in daily_report['days'].values()] == [1, 1, 0]
        assert [entry['n_limit_up'] for entry in daily_report['sentiment']] == [1, 1, 0]
        return bars if symbol == code else original_minutes(client, symbol, get)

    monkeypatch.setattr(update_daily, 'fetch_minutes', minutes)
    monkeypatch.setattr(update_daily, 'fetch_timeline', lambda client, symbol, get=None:
                        {first: {'pre_close': 10., 'volume': 241., 'amount': None, 'minutes': {}}} if symbol == code
                        else original_timeline(client, symbol, get))
    report = update_daily.run_update(args, client, now)
    assert 'BEIJING_GAP 2026-11-23' in caplog.text
    assert [details['beijing_gap'] for details in report['days'].values()] == [0, 1, 0]
    assert [entry['n_limit_up'] for entry in report['sentiment']] == [2, 1, 0]
    assert report['sentiment'][0]['total_amount'] is None
    for relative in ['daily/2026.parquet', 'factors.parquet']:
        rows = pq.read_table(store / relative, filters=[('code', '=', code)]).to_pylist()
        assert [(row['date'], row['listing_age'], row['hfq']) for row in rows] == [
            (update_daily.BENCHMARK, 500, 2.), (first, 501, 2.), (last, 502, 2.)]
    assert next(row for row in update_daily.read_day(store, 'daily_flags', first) if row['code'] == code)['is_limit_up']


def test_minute_validation_failure_cannot_publish_minute_phase(update_case, monkeypatch):
    args, client, now, minute_requests = update_case
    monkeypatch.setattr(update_daily, 'compare_minutes', lambda *_: None)
    with pytest.raises(UpdateStopped, match='分钟基准一致性不达标'):
        update_daily.run_update(args, client, now)
    assert not json.loads((args.store / 'public_validation.json').read_text())['passed']
    assert max(pq.read_table(args.store / 'minute_index.parquet')['last'].to_pylist()) == update_daily.BENCHMARK
    report = json.loads((args.store / 'daily_update_report.json').read_text())
    assert report['phases']['daily']['status'] == 'committed'
    assert not report['phases']['minute']['committed']


def test_waf_stops_requests_and_records_next_run_downgrade(update_case, monkeypatch):
    args, client, now, minute_requests = update_case
    original = (args.store / 'minute_index.parquet').read_bytes()
    calls = []

    def blocked(*arguments, **kwargs):
        calls.append(arguments)
        raise RateLimited('HTTP 501 waf.tencent')

    monkeypatch.setattr(update_daily, 'fetch_minutes', blocked)
    with pytest.raises(RateLimited):
        update_daily.run_update(args, client, now)
    assert len(calls) == 1
    assert (args.store / 'minute_index.parquet').read_bytes() == original
    assert max(pq.read_table(args.store / 'sentiment.parquet')['date'].to_pylist()) == date(2026, 11, 25)
    policy = json.loads((args.store / 'minute_policy.json').read_text())
    assert policy['mode'] == 'candidates'
    assert '501' in policy['reason']
    assert not list(args.store.glob('.daily-update-*'))


def test_waf_page_is_limited_even_with_200(monkeypatch):
    client = SerialClient()
    monkeypatch.setattr(client.session, 'request', lambda *args, **kwargs:
                        SimpleNamespace(status_code=200, headers={}, content=b'<a href="https://waf.tencent.com">'))
    try:
        with pytest.raises(RateLimited):
            client.get('https://ifzq.gtimg.cn/example', {})
        assert client.requests == 1
    finally:
        client.close()


def test_bad_baostock_baseline_blocks_all_tencent_requests(update_case, monkeypatch):
    args, client, now, minute_requests = update_case
    source_class = update_daily.BaostockSource
    original_history = source_class.history

    def wrong_units(self, *arguments):
        return [{**row, 'volume': row['volume'] * 100} for row in original_history(self, *arguments)]

    monkeypatch.setattr(source_class, 'history', wrong_units)
    monkeypatch.setattr(update_daily, 'fetch_quotes', lambda *arguments: pytest.fail('日线校验前不得请求腾讯'))
    with pytest.raises(UpdateStopped, match='日线基准一致性不达标'):
        update_daily.run_update(args, client, now)
    assert not minute_requests
    assert not (args.store / 'daily_update_report.json').exists()


def test_candidate_mode_is_bounded_and_records_coverage(update_case):
    args, client, now, minute_requests = update_case
    (args.store / 'minute_policy.json').write_text(json.dumps({'mode': 'candidates', 'reason': 'prior WAF'}))
    report = update_daily.run_update(args, client, now)
    assert report['minute_mode'] == 'candidates'
    assert report['downgrade_reason'] == 'prior WAF'
    assert minute_requests == ['600001.SH']
    assert all(item['minute']['pool'] == 1 for item in report['days'].values())


def test_candidates_include_broken_prior_limit_and_top_amount():
    rows = [{'code': f'{position:06}.SZ', 'date': date(2026, 11, 23), 'amount': float(position),
             'pct_chg': 0., 'pre_close': 10., 'high': 10.} for position in range(210)]
    rows[0]['high'] = 11.
    rows[1]['pct_chg'] = -5.
    selected = update_daily.minute_candidates(rows, {'000002.SZ'})
    assert {'000000.SZ', '000001.SZ', '000002.SZ', '000010.SZ', '000209.SZ'} <= selected
    assert '000003.SZ' not in selected
    assert len(selected) == 203


def test_tencent_minute_request_gap_is_one_second(monkeypatch):
    client = SerialClient()
    timeline = [10.]
    starts = []
    monkeypatch.setattr(update_daily.time, 'monotonic', lambda: timeline[0])
    monkeypatch.setattr(update_daily.time, 'sleep', lambda duration: timeline.__setitem__(0, timeline[0] + duration))

    def respond(*args, **kwargs):
        starts.append(timeline[0])
        return SimpleNamespace(status_code=200, headers={}, content=b'{}')

    monkeypatch.setattr(client.session, 'request', respond)
    try:
        client.request('https://ifzq.gtimg.cn/example', {})
        client.request('https://ifzq.gtimg.cn/example', {})
        assert starts == pytest.approx([10., 11.])
    finally:
        client.close()


def test_wait_gate_has_no_long_block_and_reaches_beijing_time(monkeypatch):
    moment = [datetime(2026, 11, 26, 1, 29, tzinfo=ZoneInfo('Asia/Shanghai'))]
    sleeps = []

    class Clock:
        @staticmethod
        def now(zone):
            return moment[0]

    def sleep(seconds):
        sleeps.append(seconds)
        moment[0] += timedelta(seconds=seconds)

    monkeypatch.setattr(update_daily, 'datetime', Clock)
    monkeypatch.setattr(update_daily.time, 'sleep', sleep)
    deadline = datetime(2026, 11, 26, 1, 30, 5, tzinfo=ZoneInfo('Asia/Shanghai'))
    update_daily.wait_until(deadline)
    assert moment[0] == deadline
    assert sleeps == [30., 30., 5.]


def test_calibrated_next_day_uses_snapshot_without_history(update_case, monkeypatch):
    args, client, now, minute_requests = update_case
    update_daily.run_update(args, client, now)
    day = date(2026, 11, 26)
    source_class = update_daily.BaostockSource
    monkeypatch.setattr(source_class, 'calendar', lambda *arguments: [date(2026, 11, value) for value in [20, 23, 24, 25, 26]])

    def history(self, code, *arguments):
        if code == '600001.SH':
            pytest.fail('收盘快照已经齐全，不应查询历史日线')
        return []

    monkeypatch.setattr(source_class, 'history', history)
    quote = {'code': '600001.SH', 'date': day, 'timestamp': datetime(2026, 11, 26, 16, 30), 'name': '快照名',
             'open': 10.9, 'high': 11., 'low': 10.8, 'close': 11., 'pre_close': 10.9,
             'volume': 1000., 'amount': 1000., 'pct_chg': (11 / 10.9 - 1) * 100, 'change': .1, 'turnover': None}
    monkeypatch.setattr(update_daily, 'fetch_quotes', lambda *arguments: {'600001.SH': quote})
    monkeypatch.setattr(update_daily, 'fetch_minutes', lambda client, code, get=None:
                        [['202611261500', '10.9', '11', '11', '10.8', '1']] if code == '600001.SH' else [])
    report = update_daily.run_update(args, client, datetime(2026, 11, 26, 16, 40, tzinfo=ZoneInfo('Asia/Shanghai')))
    assert report['days']['2026-11-26']['rows'] == 1
    assert report['days']['2026-11-26']['minute']['available'] == 1
    assert max(pq.read_table(args.store / 'daily/2026.parquet')['date'].to_pylist()) == day


def test_cached_getter_reuses_payload_on_disk(tmp_path):
    calls = []
    client = SimpleNamespace(cache_hits=0, get=lambda url, params, headers=None: calls.append(url) or {'ok': 1})
    first = update_daily.cached_getter(client, tmp_path, '000001.SZ', 'm1')('u', {})
    second = update_daily.cached_getter(client, tmp_path, '000001.SZ', 'm1')('u', {})
    assert first == second == {'ok': 1} and calls == ['u'] and client.cache_hits == 1


def test_beijing_gap_carries_factor_instead_of_cross_gap_ratio():
    from datetime import date
    calendar = [date(2026, 11, d) for d in (20, 23, 24, 25, 26)]
    previous = {'code': '920002.BJ', 'date': date(2026, 11, 20), 'close': 40.0, 'hfq': 2.0,
                'listing_date': date(2020, 1, 1), 'listing_age': 100}
    row = {'code': '920002.BJ', 'date': date(2026, 11, 26), 'pre_close': 45.0, 'close': 46.0}
    result = update_daily.extend_factor(row, previous, date(2020, 1, 1), calendar)
    assert result['hfq'] == 2.0 and result['listing_age'] == 101
    main = dict(row, code='600000.SH')
    previous_main = dict(previous, code='600000.SH', date=date(2026, 11, 25))
    assert update_daily.extend_factor(main, previous_main, None, calendar)['hfq'] == pytest.approx(2.0 * 40 / 45)


def test_beijing_listed_inside_gap_initializes_from_first_row():
    from datetime import date
    calendar = [date(2026, 11, d) for d in (20, 23, 24, 25, 26)]
    row = {'code': '920067.BJ', 'date': date(2026, 11, 26), 'pre_close': 10.0, 'close': 11.0}
    result = update_daily.extend_factor(row, None, date(2026, 11, 24), calendar)
    assert result['hfq'] == 1.0 and result['listing_age'] == 3
    with pytest.raises(UpdateStopped):
        update_daily.extend_factor(dict(row, code='600001.SH'), None, date(2026, 11, 24), calendar)


def test_beijing_without_listing_date_or_history_initializes():
    from datetime import date
    row = {'code': '920067.BJ', 'date': date(2026, 11, 26), 'pre_close': 10.0, 'close': 11.0}
    result = update_daily.extend_factor(row, None, None, [date(2026, 11, 26)])
    assert result['hfq'] == 1.0 and result['listing_age'] is None
