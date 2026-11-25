import argparse
from pathlib import Path
from zipfile import ZipFile

import pyarrow.parquet as pq

from replay_pipeline.build import members


def main():
    parser = argparse.ArgumentParser(description='Read-only inspection of vendor ZIP headers and optional L2 schema')
    parser.add_argument('--raw', type=Path, required=True)
    parser.add_argument('--year', type=int, required=True)
    parser.add_argument('--l2', type=Path)
    args = parser.parse_args()
    paths = [args.raw / f'全A日K/{args.year}.zip', args.raw / '复权因子/复权因子_后复权.zip',
             *sorted((args.raw / '沪深分钟数据/Stock_1min_2000-now').glob(f'{args.year}*.zip'))]
    for path in paths:
        if not path.is_file():
            continue
        with ZipFile(path) as archive:
            entries = members(archive)
            print(path.name, 'CSV 数量:', len(entries))
            if entries:
                with archive.open(entries[0]) as stream:
                    print(stream.readline().decode('utf-8-sig').strip())
    if args.l2:
        print('L2', pq.read_schema(args.l2))


if __name__ == '__main__':
    main()
