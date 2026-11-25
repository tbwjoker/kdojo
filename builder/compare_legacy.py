import argparse
from datetime import datetime, timedelta, timezone
import importlib.util
import json
import math
from pathlib import Path
import socket
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory
import threading
import time
import types

import httpx
import uvicorn


def camel(key):
    first, *remaining = key.split('_')
    return first + ''.join(part[:1].upper() + part[1:] for part in remaining)


def normalize(value):
    if isinstance(value, dict):
        return {camel(key): normalize(item) for key, item in value.items()}
    if isinstance(value, list):
        return [normalize(item) for item in value]
    return value


def equal(actual, expected, location='response'):
    if isinstance(expected, dict):
        for key, value in expected.items():
            assert key in actual, f'{location}.{key}: 缺失字段'
            equal(actual[key], value, f'{location}.{key}')
    elif isinstance(expected, list):
        assert len(actual) == len(expected), f'{location}: 长度不同'
        for index, (actual_item, expected_item) in enumerate(zip(actual, expected)):
            equal(actual_item, expected_item, f'{location}[{index}]')
    elif isinstance(expected, (int, float)) and not isinstance(expected, bool):
        assert actual is not None and math.isclose(actual, expected, rel_tol=1e-10, abs_tol=1e-8), f'{location}: {actual} != {expected}'
    else:
        assert actual == expected, f'{location}: {actual} != {expected}'


def load_legacy(path):
    sys.dont_write_bytecode = True
    package = types.ModuleType('legacy_reference')
    package.__path__ = [str(path / 'replay_pipeline')]
    sys.modules[package.__name__] = package
    spec = importlib.util.spec_from_file_location('legacy_reference.api', path / 'replay_pipeline/api.py')
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def compare(legacy, store, probe):
    requests = []
    expected = []
    protected = [*store.glob('daily/*.parquet'), *store.glob('daily_flags/*.parquet'),
                 store / 'sentiment.parquet', store / 'factors.parquet', store / 'names.parquet',
                 store / 'minute_index.parquet', store / 'journal.sqlite',
                 legacy / 'replay_pipeline/api.py', legacy / 'replay_pipeline/config.py']
    signatures = {path: (path.stat().st_mtime_ns, path.stat().st_size) for path in protected if path.is_file()}
    with TemporaryDirectory(prefix='kdojo-legacy-') as temporary:
        original_connect = sqlite3.connect
        sqlite3.connect = lambda *arguments, **keywords: original_connect(Path(temporary) / 'legacy.sqlite', check_same_thread=False)
        try:
            app = load_legacy(legacy).create_app(store)
        finally:
            sqlite3.connect = original_connect
        repository = app.state.repository
        repository.connection.execute("SET temp_directory=''; SET autoinstall_known_extensions=false; SET autoload_known_extensions=false")
        listener = socket.socket()
        listener.bind(('127.0.0.1', 0))
        listener.listen(128)
        port = listener.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(app, log_level='error'))
        thread = threading.Thread(target=server.run, kwargs={'sockets': [listener]}, daemon=True)
        thread.start()
        try:
            with httpx.Client(base_url=f'http://127.0.0.1:{port}', timeout=120) as client:
                for attempt in range(200):
                    if server.started:
                        break
                    time.sleep(.025)
                assert server.started, '旧版 HTTP 服务启动失败'

                def get(path):
                    response = client.get(path)
                    response.raise_for_status()
                    return response.json()

                for code, date, count, adjust in [('300313.SZ', '2020-08-24', 3, 'none'), ('600519.SH', '2024-02-08', 500, 'qfq')]:
                    old = get(f'/api/daily/{code}?asof={date}&n={count}&adj={adjust}')
                    selected = []
                    for bar in old['bars']:
                        converted = normalize(bar)
                        converted['t'] = int(datetime.fromisoformat(bar['date'] + 'T15:00:00').replace(tzinfo=timezone(timedelta(hours=8))).timestamp() * 1000)
                        converted.pop('date')
                        converted.pop('pctChg')
                        converted['volume'] *= 100
                        converted['amount'] *= 1000
                        for optional in ['limitUp', 'limitDown', 'turnover']:
                            if converted.get(optional) is None:
                                converted.pop(optional, None)
                        selected.append(converted)
                    requests.append({'command': 'get_bars', 'code': code, 'period': '1d', 'end': date, 'limit': count, 'adjust': adjust})
                    expected.append({'code': code, 'name': old['name'], 'bars': selected})
                old = get('/api/minute/600519.SH/2024-02-08')
                selected = []
                for bar in old['bars']:
                    converted = {key: value for key, value in bar.items() if key != 'time'}
                    converted['t'] = int(datetime.fromisoformat('2024-02-08T' + bar['time']).replace(tzinfo=timezone(timedelta(hours=8))).timestamp() * 1000)
                    converted['volume'] *= 100
                    selected.append(converted)
                requests.append({'command': 'get_bars', 'code': '600519.SH', 'period': '1m', 'end': '2024-02-08', 'limit': 241, 'adjust': 'qfq'})
                expected.append({'bars': selected})
                old = normalize(get('/api/sentiment?start=2024-02-08&end=2024-02-08'))
                old[0]['totalAmount'] *= 1e8
                requests.append({'command': 'get_sentiment', 'start': '2024-02-08', 'end': '2024-02-08'})
                expected.append(old)
                requests.append({'command': 'get_ladder', 'date': '2024-02-08'})
                expected.append(normalize(get('/api/ladder/2024-02-08')))
                count = 0
                for mode, step in [('daily', None), ('minute', '09:30'), ('minute', '11:30'), ('minute', '15:00')]:
                    for action in ['buy', 'hold', 'sell', 'flat']:
                        entry = {'quiz_id': 'reference', 'mode': mode, 'code': '600519.SH', 'date': '2024-02-08',
                                 'step_date': '2024-02-08', 'step_time': step, 'action': action, 'confidence': 4, 'note': '对照'}
                        response = client.post('/api/journal', json=entry)
                        response.raise_for_status()
                        identifier = response.json()['id']
                        count += 1
                        requests.append({'command': 'journal_add', 'entry': normalize(entry)})
                        expected.append({'id': count})
                        requests.append({'command': 'journal_outcome', 'id': count})
                        outcome = normalize(get(f'/api/journal/{identifier}/outcome'))
                        outcome.pop('message', None)
                        expected.append(outcome)
                requests.append({'command': 'journal_stats'})
                expected.append(normalize(get('/api/journal/stats')))
                result = subprocess.run([str(probe), str(store)], input=json.dumps(requests), capture_output=True, text=True, check=True)
                actual = json.loads(result.stdout)
                equal(actual, expected)
                assert all((path.stat().st_mtime_ns, path.stat().st_size) == signature for path, signature in signatures.items()), '只读源文件被修改'
                return {'passed': True, 'transport': '127.0.0.1 HTTP', 'comparisons': len(expected), 'journalEntries': count,
                        'checks': ['500 daily qfq', '300313 limit price / consecutive board', '241 minute bars / units',
                                   'sentiment / ladder / market value units', 'daily and minute outcomes for all actions',
                                   '11:30 lunch execution', '15:00 unavailable', 'stats denominators and buckets'],
                        'legacySqlite': 'temporary directory, automatically removed', 'storeReadOnly': True}
        finally:
            server.should_exit = True
            thread.join(timeout=15)
            listener.close()
            repository.sqlite.close()
            repository.connection.close()
            assert not thread.is_alive(), '旧版 HTTP 服务未退出'


def main():
    parser = argparse.ArgumentParser(description='Read-only real-store Rust vs original Python HTTP comparison')
    parser.add_argument('--legacy', type=Path, required=True)
    parser.add_argument('--store', type=Path, required=True)
    parser.add_argument('--probe', type=Path, required=True)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    result = compare(args.legacy, args.store, args.probe.resolve())
    text = json.dumps(result, ensure_ascii=False, indent=2)
    if args.output:
        args.output.write_text(text)
    print(text)


if __name__ == '__main__':
    main()
