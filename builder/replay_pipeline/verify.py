import argparse
import json
from pathlib import Path
import statistics
import time

from fastapi.testclient import TestClient
import pyarrow.parquet as pq

from .api import create_app


def verify(store, code, day, l2=None):
    app = create_app(store)
    repository = app.state.repository
    try:
        with TestClient(app) as client:
            metadata = client.get('/api/meta').json()
            timings = []
            for attempt in range(12):
                started = time.perf_counter()
                response = client.get(f'/api/minute/{code}/{day}')
                response.raise_for_status()
                timings.append((time.perf_counter() - started) * 1000)
            result = {'meta': metadata, 'minute_bars': len(response.json()['bars']),
                      'minute_cold_ms': timings[0], 'minute_median_ms': statistics.median(timings[1:]),
                      'minute_max_ms': max(timings), 'l2_crosscheck': None}
            if l2 is not None:
                ratios = []
                matched = []
                for path in sorted(l2.glob('*.parquet')):
                    if len(path.stem) != 8 or not path.stem.isdigit():
                        continue
                    date_text = f'{path.stem[:4]}-{path.stem[4:6]}-{path.stem[6:]}'
                    daily = repository.query('SELECT code,amount * 1000 AS amount FROM daily WHERE date=?', [date_text])
                    if not daily:
                        continue
                    vendor = {row['code']: row['amount'] or 0 for row in daily}
                    frame = pq.read_table(path, columns=['code', 'amount']).to_pandas()
                    comparable = frame[frame.code.isin(vendor)]
                    amount = float(comparable.amount.sum())
                    if not amount:
                        continue
                    vendor_amount = sum(vendor[code] for code in comparable.code)
                    ratios.append(vendor_amount / amount)
                    matched.append({'date': date_text, 'common_codes': len(comparable),
                                    'vendor_yuan': vendor_amount, 'l2_yuan': amount, 'ratio': ratios[-1]})
                result['l2_crosscheck'] = {'days': len(ratios), 'median_ratio': statistics.median(ratios) if ratios else None,
                                          'details': matched}
            return result
    finally:
        repository.sqlite.close()
        repository.connection.close()


def main():
    parser = argparse.ArgumentParser(description='Read-only store checks; proprietary L2 crosscheck is optional')
    parser.add_argument('--store', type=Path, required=True)
    parser.add_argument('--code', required=True)
    parser.add_argument('--date', required=True)
    parser.add_argument('--l2', type=Path, help='Optional directory of YYYYMMDD.parquet (code, amount in yuan)')
    parser.add_argument('--output', type=Path, help='Optional report path outside the read-only store')
    args = parser.parse_args()
    result = verify(args.store, args.code, args.date, args.l2)
    text = json.dumps(result, ensure_ascii=False, indent=2, default=str)
    if args.output:
        args.output.write_text(text)
    print(text)


if __name__ == '__main__':
    main()
