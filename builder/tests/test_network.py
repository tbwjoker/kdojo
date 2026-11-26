from datetime import date
from contextlib import contextmanager
import json
from types import SimpleNamespace
from urllib.error import HTTPError, URLError

import pytest
import requests
import pyarrow as pa
import pyarrow.parquet as pq

import update_daily
from replay_pipeline import network
from replay_pipeline.tencent import RateLimited, UpdateStopped


@pytest.mark.parametrize('url', ['https://ifzq.gtimg.cn/test', update_daily.SSE_URL,
                               'https://flash-api.xuangubao.cn/api/pool/detail'])
@pytest.mark.parametrize('error', [requests.Timeout(), requests.ConnectionError(), URLError('DNS'),
                                 ConnectionResetError(), requests.exceptions.ChunkedEncodingError()])
def test_http_transient_retries_same_request(url, error, monkeypatch):
    waits, calls = [], []
    monkeypatch.setattr(network.time, 'sleep', waits.append)
    client = update_daily.SerialClient()

    def request(method, target, **kwargs):
        calls.append((method, target, kwargs['params']))
        if len(calls) < 4:
            raise error
        return SimpleNamespace(status_code=200, content=b'{}')

    monkeypatch.setattr(client.session, 'request', request)
    try:
        assert client.request(url, {'stock': '600001'}).content == b'{}'
        assert client.requests == 4
        assert client.retries == 3
        assert [wait for wait in waits if wait >= 15] == [15, 30, 60]
        assert calls == [calls[0]] * 4
    finally:
        client.close()


def test_exhaustion_does_not_start_fifth_request(monkeypatch):
    monkeypatch.setattr(network.time, 'sleep', lambda seconds: None)
    client = update_daily.SerialClient()

    def request(*args, **kwargs):
        raise requests.Timeout()

    monkeypatch.setattr(client.session, 'request', request)
    try:
        with pytest.raises(UpdateStopped, match='3 次退避重试耗尽'):
            client.request('https://qt.gtimg.cn/test', {})
        assert client.requests == 4
        assert client.retries == 3
    finally:
        client.close()


def test_urllib_http_error_is_not_a_transient_url_error():
    calls = []

    def refused():
        calls.append('request')
        raise HTTPError('https://example.invalid', 403, 'denied', {}, None)

    with pytest.raises(RateLimited, match='HTTP 403'):
        network.retry_transient(refused, 'test', lambda: pytest.fail('must not retry'))
    assert calls == ['request']


@pytest.mark.parametrize('response', [
    SimpleNamespace(status_code=403), SimpleNamespace(status_code=429), SimpleNamespace(status_code=501),
    SimpleNamespace(status_code=302, headers={'Location': 'https://waf.tencent.com/'}),
    SimpleNamespace(status_code=200, content=b'<html>captcha</html>'),
    SimpleNamespace(status_code=200, content=json.dumps({'message': '请输入验证码'}).encode()),
])
def test_refusal_never_retries(response, monkeypatch):
    client = update_daily.SerialClient()
    monkeypatch.setattr(client.session, 'request', lambda *args, **kwargs: response)
    try:
        with pytest.raises(RateLimited):
            client.request('https://example.invalid', {})
        assert client.requests == 1
        assert client.retries == 0
    finally:
        client.close()


def test_history_cache_resumes_completed_stock_only(tmp_path):
    calls = []
    client = SimpleNamespace(cache_hits=0)
    start, end = date(2026, 11, 20), date(2026, 11, 25)

    def history(code, first, last):
        calls.append(code)
        if len(calls) == 2:
            raise UpdateStopped('interrupted')
        return [{'code': code, 'date': first, 'close': 10.}]

    source = SimpleNamespace(history=history)
    expected = update_daily.cached_history(source, tmp_path, '600001.SH', start, end, client)
    with pytest.raises(UpdateStopped):
        update_daily.cached_history(source, tmp_path, '600002.SH', start, end, client)
    assert update_daily.cached_history(source, tmp_path, '600001.SH', start, end, client) == expected
    update_daily.cached_history(source, tmp_path, '600002.SH', start, end, client)
    assert calls == ['600001.SH', '600002.SH', '600002.SH']
    assert client.cache_hits == 1
    assert len(list(tmp_path.rglob('*.json'))) == 2
    assert not list(tmp_path.rglob('*.tmp'))


def test_xgb_uses_shared_retries_and_reuses_raw(tmp_path, monkeypatch):
    waits, calls = [], []
    monkeypatch.setattr(network.time, 'sleep', waits.append)
    day = date(2026, 11, 25)
    root = tmp_path / 'fetch'
    raw = root / 'raw/xgb'
    raw.mkdir(parents=True)
    output = root / 'out/xgb_limitup.parquet'
    output.parent.mkdir()
    script = root / 'xgb_limitup.py'
    client = update_daily.SerialClient()
    store = tmp_path / 'store'
    store.mkdir()
    transaction = update_daily.StoreTransaction(store, tmp_path / 'backup')

    @contextmanager
    def atomic_target(path):
        yield path

    def rebuild():
        pq.write_table(pa.table({'date': [day], 'code': ['600001.SH']}), output)

    module = {'RAW': raw, 'URL': 'https://flash-api.xuangubao.cn/api/pool/detail',
              'parse_day': lambda payload, date: [{'code': '600001.SH'}],
              'atomic_target': atomic_target, 'rebuild': rebuild, 'read_gzip_json': lambda path: {}}
    monkeypatch.setattr(update_daily.runpy, 'run_path', lambda path: module)

    def request(method, url, **kwargs):
        calls.append(kwargs['params'])
        if len(calls) == 1:
            raise requests.Timeout()
        return SimpleNamespace(status_code=200, content=b'{"code":20000,"data":[]}',
                               json=lambda: {'code': 20000, 'data': []})

    monkeypatch.setattr(client.session, 'request', request)
    try:
        update_daily.fetch_xgb(script, [day], transaction, client)
        assert client.xgb_requests == 2
        assert client.requests == 0
        assert client.retries == 1
        assert 15 in waits
        assert (raw / f'{day}.json.gz').exists()
        assert pq.read_table(transaction.stage / 'extras/xgb_limitup.parquet').num_rows == 1
        update_daily.fetch_xgb(script, [day], transaction, client)
        assert len(calls) == 2
    finally:
        client.close()
        transaction.close()
