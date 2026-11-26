from datetime import date, datetime
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest

from replay_pipeline import baostock_source as source
from replay_pipeline import network
from replay_pipeline.tencent import UpdateStopped


def record(**changes):
    return {'date': '2026-11-23', 'code': 'sh.600001', 'open': '10', 'high': '11', 'low': '10',
            'close': '11', 'preclose': '10', 'volume': '123400', 'amount': '1295700',
            'adjustflag': '3', 'turn': '2', 'tradestatus': '1', 'pctChg': '10', 'peTTM': '12',
            'pbMRQ': '1.5', 'psTTM': '2', 'pcfNcfTTM': '99', 'isST': '0', **changes}


def test_baostock_fixed_units_and_valuation():
    row = source.normalize_daily(record())
    assert row['code'] == '600001.SH'
    assert row['date'] == date(2026, 11, 23)
    assert row['volume'] == 1234
    assert row['amount'] == 1295.7
    assert row['pre_close'] == 10
    assert row['change'] == 1
    assert row['turnover'] == 2
    assert row['float_share'] == 617
    assert row['circ_mv'] == 6787
    assert row['pe_ttm'] == 12
    assert row['pb'] == 1.5
    assert row['ps_ttm'] == 2
    assert 'pcfNcfTTM' not in row


def test_suspended_rows_are_absent_and_valuations_can_be_null():
    assert source.normalize_daily(record(tradestatus='0')) is None
    row = source.normalize_daily(record(turn='', peTTM='', pbMRQ='', psTTM=''))
    assert row['turnover'] is None
    assert row['pe_ttm'] is None
    assert row.get('circ_mv') is None
    with pytest.raises(UpdateStopped, match='复权'):
        source.normalize_daily(record(adjustflag='2'))
    with pytest.raises(UpdateStopped, match='昨收'):
        source.normalize_daily(record(preclose=''))


class Result:
    def __init__(self, records):
        self.error_code = '0'
        self.error_msg = ''
        self.records = records
        self.fields = list(records[0]) if records else []
        self.position = 0

    def next(self):
        return self.position < len(self.records)

    def get_row_data(self):
        row = self.records[self.position]
        self.position += 1
        return [row[field] for field in self.fields]


def test_official_history_api_is_unadjusted_and_skips_bj(monkeypatch):
    calls = []

    def query(code, fields, **kwargs):
        calls.append((code, fields, kwargs))
        return Result([record()])

    monkeypatch.setattr(source.bs, 'query_history_k_data_plus', query)
    client = source.BaostockSource()
    assert client.history('600001.SH', date(2026, 11, 20), date(2026, 11, 25))[0]['volume'] == 1234
    assert calls[0][0] == 'sh.600001'
    assert calls[0][2] == {'start_date': '2026-11-20', 'end_date': '2026-11-25', 'frequency': 'd', 'adjustflag': '3'}
    assert client.history('920002.BJ', date(2026, 11, 20), date(2026, 11, 25)) == []
    assert len(calls) == 1


def test_calendar_filters_holidays_and_open_session(monkeypatch):
    def query(**kwargs):
        assert kwargs['end_date'] == '2026-11-22'
        return Result([{'calendar_date': '2026-11-20', 'is_trading_day': '1'},
                       {'calendar_date': '2026-11-21', 'is_trading_day': '0'},
                       {'calendar_date': '2026-11-22', 'is_trading_day': '0'}])

    monkeypatch.setattr(source.bs, 'query_trade_dates', query)
    now = datetime(2026, 11, 23, 12, tzinfo=ZoneInfo('Asia/Shanghai'))
    assert source.BaostockSource().calendar(date(2026, 11, 20), now) == [date(2026, 11, 20)]


@pytest.mark.parametrize('rows', [[record(), record()], [record(code='sh.600002')], [record(date='2026-11-26')]])
def test_mismatched_or_duplicate_history_is_rejected(rows, monkeypatch):
    monkeypatch.setattr(source.bs, 'query_history_k_data_plus', lambda *args, **kwargs: Result(rows))
    with pytest.raises(UpdateStopped):
        source.BaostockSource().history('600001.SH', date(2026, 11, 20), date(2026, 11, 25))


def test_empty_socket_response_stops_without_retry_and_restores_hooks(monkeypatch):
    connection = SimpleNamespace(close=lambda: None)
    monkeypatch.setattr(source, 'connect_socket', lambda: connection)
    calls = []

    def send(message):
        calls.append(message)
        return None

    monkeypatch.setattr(source.socketutil, 'send_msg', send)
    original_connect = source.socketutil.SocketUtil.connect
    client = source.BaostockSource()
    with pytest.raises(UpdateStopped, match='空响应'):
        with client:
            pytest.fail('login should fail')
    assert client.requests == len(calls) == 1
    assert source.socketutil.send_msg is send
    assert source.socketutil.SocketUtil.connect is original_connect
    assert source.context.default_socket is None


def test_baostock_http_connect_uses_explicit_proxy(monkeypatch):
    sent = []
    data = bytearray(b'HTTP/1.1 200 Connection established\r\n\r\n')

    class Socket:
        def sendall(self, content):
            sent.append(content)

        def recv(self, count):
            value = bytes(data[:count])
            del data[:count]
            return value

        def close(self):
            pass

    def connect(address, timeout):
        assert address == ('127.0.0.1', 6152)
        assert timeout == 40
        return Socket()

    monkeypatch.setenv('KDOJO_PROXY', 'http://127.0.0.1:6152')
    monkeypatch.setattr(source.socket, 'create_connection', connect)
    connection = source.connect_socket()
    assert b'CONNECT public-api.baostock.com:10030 HTTP/1.1' in sent[0]
    with pytest.raises(ConnectionError):
        connection.recv(1024)


def test_disconnect_relogs_and_retries_current_stock(monkeypatch):
    calls, waits = [], []
    monkeypatch.setattr(network.time, 'sleep', waits.append)
    client = source.BaostockSource()
    client.original_send = object()
    client.logged_in = True

    def query(code, *args, **kwargs):
        calls.append(code)
        if len(calls) == 1:
            raise network.TransientNetworkError('socket timeout')
        return Result([record()])

    def login():
        calls.append('login')
        return Result([])

    monkeypatch.setattr(source.bs, 'login', login)
    monkeypatch.setattr(source.bs, 'query_history_k_data_plus', query)
    assert client.history('600001.SH', date(2026, 11, 20), date(2026, 11, 25))[0]['volume'] == 1234
    assert calls == ['sh.600001', 'login', 'sh.600001']
    assert waits == [15]
    assert client.retries == 1


def test_baostock_returned_error_code_never_retries(monkeypatch):
    calls = []

    def query(*args, **kwargs):
        calls.append(args)
        return SimpleNamespace(error_code='10002007', error_msg='synthetic rejection')

    monkeypatch.setattr(source.bs, 'query_history_k_data_plus', query)
    client = source.BaostockSource()
    with pytest.raises(UpdateStopped, match='10002007 synthetic rejection'):
        client.history('600001.SH', date(2026, 11, 20), date(2026, 11, 25))
    assert len(calls) == 1
    assert client.retries == 0


def test_official_package_swallowed_socket_timeout_is_retried(monkeypatch):
    waits, connections = [], []
    monkeypatch.setattr(network.time, 'sleep', waits.append)

    class Socket:
        def recv(self, size):
            raise TimeoutError('synthetic socket timeout')

        def close(self):
            pass

    def connect():
        connection = source.CheckedSocket(Socket())
        connections.append(connection)
        return connection

    def swallowed(message):
        try:
            source.context.default_socket.recv(8192)
        except OSError:
            return None

    monkeypatch.setattr(source, 'connect_socket', connect)
    monkeypatch.setattr(source.socketutil, 'send_msg', swallowed)
    client = source.BaostockSource()
    with pytest.raises(UpdateStopped, match='3 次退避重试耗尽'):
        with client:
            pytest.fail('login must exhaust retries')
    assert len(connections) == client.requests == 4
    assert waits == [15, 30, 60]
    assert source.context.default_socket is None
