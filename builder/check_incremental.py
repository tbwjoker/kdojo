import argparse
import json
from pathlib import Path
import subprocess
import sys
import time


def main():
    parser = argparse.ArgumentParser(description='Optional incremental rebuild check; writes only the specified store')
    parser.add_argument('--raw', type=Path, required=True)
    parser.add_argument('--store', type=Path, required=True)
    args = parser.parse_args()
    tracked = [*args.store.glob('daily/*.parquet'), *args.store.glob('daily_flags/*.parquet'),
               *args.store.glob('minute/*/*.parquet'), args.store / 'sentiment.parquet']
    before = {str(path.relative_to(args.store)): path.stat().st_mtime_ns for path in tracked}
    started = time.perf_counter()
    subprocess.run([sys.executable, '-m', 'replay_pipeline.build', '--raw', str(args.raw), '--store', str(args.store)], check=True)
    changed = [name for name, modified in before.items() if (args.store / name).stat().st_mtime_ns != modified]
    result = {'seconds': time.perf_counter() - started, 'tracked_files': len(tracked), 'rewritten_files': changed}
    (args.store / 'incremental_verification.json').write_text(json.dumps(result, ensure_ascii=False, indent=2))
    print(json.dumps(result, ensure_ascii=False, indent=2))
    assert not changed, '未更新源数据时不应重写行情和情绪产物'


if __name__ == '__main__':
    main()
