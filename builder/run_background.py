import argparse
from datetime import datetime
import json
from pathlib import Path
import subprocess
import sys


def main():
    parser = argparse.ArgumentParser(description='Run a build in the background; metadata goes to the output store')
    parser.add_argument('--raw', type=Path, required=True)
    parser.add_argument('--store', type=Path, required=True)
    args, remaining = parser.parse_known_args()
    args.store.mkdir(parents=True, exist_ok=True)
    with (args.store / 'build.log').open('w') as log:
        process = subprocess.Popen(
            [sys.executable, '-m', 'replay_pipeline.build', '--raw', str(args.raw), '--store', str(args.store), *remaining],
            cwd=Path(__file__).resolve().parent, stdout=log, stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL, start_new_session=True)
    metadata = {'pid': process.pid, 'started_at': datetime.now().astimezone().isoformat(),
                'log': str(args.store / 'build.log')}
    (args.store / 'build_process.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2))
    print(json.dumps(metadata, ensure_ascii=False))


if __name__ == '__main__':
    main()
