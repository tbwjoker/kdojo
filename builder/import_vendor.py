from __future__ import annotations

import json
import logging
from pathlib import Path
import re
import tempfile
import time
from zipfile import ZipFile

import duckdb
import pyarrow as pa
import pyarrow.compute as ac
import pyarrow.parquet as pq

from replay_pipeline import build
from replay_pipeline.tencent import UpdateStopped

LOG = logging.getLogger('vendor_import')


def stamp(path):
    return [path.stat().st_size, path.stat().st_mtime_ns]


def load_json(path):
    return json.loads(path.read_text()) if path.exists() else {}


def fill_missing(path, source, keys, ordering, row_group_size=65536):
    if source.num_rows == 0:
        return
    connection = duckdb.connect()
    try:
        if path.exists():
            source = source.cast(pq.read_schema(path))
        connection.register('vendor', source)
        key_columns = ', '.join(f'"{key}"' for key in keys)
        duplicate = connection.sql(f'SELECT 1 FROM vendor GROUP BY {key_columns} HAVING count(*) > 1 LIMIT 1').fetchall()
        if duplicate:
            raise UpdateStopped('供应商数据有重复键，拒绝导入')
        query = 'SELECT * FROM vendor'
        if path.exists():
            connection.read_parquet(str(path)).create_view('existing')
            condition = ' AND '.join(f'existing."{key}" IS NOT DISTINCT FROM vendor."{key}"' for key in keys)
            selected = []
            for field in source.schema:
                existing = f'existing."{field.name}"'
                if pa.types.is_floating(field.type):
                    existing = f'CASE WHEN isfinite({existing}) THEN {existing} END'
                selected.append(f'coalesce({existing}, vendor."{field.name}") AS "{field.name}"')
            query = f'SELECT {", ".join(selected)} FROM existing FULL OUTER JOIN vendor ON {condition}'
        columns = ', '.join(f'"{key}"' for key in ordering)
        result = connection.sql(f'{query} ORDER BY {columns}').to_arrow_table()
        if path.exists() and result.equals(pq.read_table(path), check_metadata=False):
            return
        build.write_table(result, path, row_group_size=row_group_size)
    finally:
        connection.close()


def archive_tasks(path):
    with ZipFile(path) as archive:
        groups = {}
        for entry in build.members(archive):
            match = re.search(r'(?:sh|sz|bj)\d{6}', Path(entry.filename).name.lower())
            if match:
                groups.setdefault(match.group(), []).append(entry)
        result = []
        for raw_code, entries in sorted(groups.items()):
            entries = sorted(entries, key=lambda entry: entry.filename)
            key = entries[0].filename if len(entries) == 1 else raw_code
            signature = [entries[0].CRC, entries[0].file_size] if len(entries) == 1 else [
                [entry.filename, entry.CRC, entry.file_size] for entry in entries]
            result.append((key, [entry.filename for entry in entries], signature, raw_code))
        return result


def minute_archives(raw):
    paths = []
    for directory in (raw / '沪深分钟数据', raw / '京市分钟数据'):
        paths.extend(path for path in directory.rglob('*.zip')
                     if re.match(r'^\d{4}', path.name) and int(path.name[:4]) >= 2023)
    return sorted(paths)


def import_vendor(store, raw, backup_root):
    from update_daily import StoreTransaction

    started = time.monotonic()
    raw = raw.resolve()
    if not (raw / '全A日K').is_dir() or not (raw / '复权因子/复权因子_后复权.zip').is_file():
        raise UpdateStopped('供应商目录缺少全A日K或后复权因子 ZIP')
    manifest_path = store / 'vendor_import_manifest.json'
    previous = load_json(manifest_path)
    legacy = load_json(store / 'build_manifest.json')
    current = {'files': {}, 'version': 2, 'mode': 'fill_missing'}
    factor_path = raw / '复权因子/复权因子_后复权.zip'
    factor_signature = stamp(factor_path)
    current['files'][str(factor_path.relative_to(raw))] = factor_signature
    factor_changed = previous.get('files', {}).get(str(factor_path.relative_to(raw)), legacy.get('factors')) != factor_signature
    changed_years = []
    for path in sorted((raw / '全A日K').glob('*.zip')):
        relative = str(path.relative_to(raw))
        signature = stamp(path)
        current['files'][relative] = signature
        old_signature = previous.get('files', {}).get(relative)
        if old_signature is None and legacy.get(f'daily:{path.stem}'):
            old_signature = legacy[f'daily:{path.stem}'][:2]
        if old_signature != signature or factor_changed:
            changed_years.append(int(path.stem))
    changed_minutes = []
    for path in minute_archives(raw):
        relative = str(path.relative_to(raw))
        signature = stamp(path)
        current['files'][relative] = signature
        if previous.get('files', {}).get(relative) != signature:
            changed_minutes.append(path)
    if previous.get('version') == 2 and previous.get('files') == current['files']:
        LOG.info('VENDOR_UNCHANGED ZIP 签名均未变化，不重写任何行情')
        return {'unchanged': True}
    transaction = StoreTransaction(store, backup_root)
    touched_minutes = {}
    try:
        stage = transaction.stage
        with tempfile.TemporaryDirectory(prefix='kdojo-vendor-') as directory:
            scratch = Path(directory)
            built = scratch / 'vendor'
            built.mkdir()
            build_manifest = dict(legacy)
            if factor_changed:
                build_manifest.pop('factors', None)
                build.build_factors(built, build_manifest, raw)
                fill_missing(stage / 'factors.parquet', pq.read_table(built / 'factors.parquet'),
                                    ['code', 'date'], ['code', 'date'])
                (built / 'factors.parquet').unlink()
                (built / 'factors.parquet').symlink_to(stage / 'factors.parquet')
            else:
                (built / 'factors.parquet').symlink_to(store / 'factors.parquet')
                build_manifest['factors'] = factor_signature
            if changed_years:
                build.build_daily(built, changed_years, build_manifest, raw)
                for year in changed_years:
                    source = pq.read_table(built / 'daily' / f'{year}.parquet')
                    fill_missing(stage / 'daily' / f'{year}.parquet', source,
                                 ['code', 'date'], ['code', 'date'])
            for archive_path in changed_minutes:
                market = 'bj' if '京市分钟数据' in archive_path.parts else 'hs'
                manifest_relative = Path('manifests/vendor') / market / f'{archive_path.stem}.json'
                old = load_json(store / manifest_relative)
                if not old and market == 'hs':
                    old = load_json(store / 'manifests' / f'{archive_path.stem}.json')
                tasks = archive_tasks(archive_path)
                result = dict(old)
                archive_store = scratch / f'minute-{market}-{archive_path.stem}'
                for position, (key, filenames, signature, raw_code) in enumerate(tasks, 1):
                    if old.get(key, {}).get('stamp') == signature and old.get(key, {}).get('hash_version') == 2:
                        continue
                    build.minute_init(archive_path, archive_store, {})
                    try:
                        _, info = build.minute_member((key, filenames))
                    finally:
                        build.ARCHIVE.close()
                    result[key] = info
                    code = info.get('code')
                    for month, details in info.get('months', {}).items():
                        relative = Path('minute') / month / f'{code}.parquet'
                        target = stage / relative
                        target.parent.mkdir(parents=True, exist_ok=True)
                        if not target.exists() and (store / relative).exists():
                            target.symlink_to(store / relative)
                        source = pq.read_table(archive_store / relative)
                        fill_missing(target, source, ['datetime'], ['datetime'], row_group_size=1205)
                        dates = pq.read_table(target, columns=['date'])
                        touched_minutes[(code, month)] = {'code': code, 'month': month, 'name': details.get('name') or code,
                            'first': ac.min(dates['date']).as_py(), 'last': ac.max(dates['date']).as_py(), 'rows': dates.num_rows}
                        (archive_store / relative).unlink()
                    if position % 100 == 0:
                        LOG.info('VENDOR_MINUTE %s %s/%s', archive_path.name, position, len(tasks))
                target_manifest = stage / manifest_relative
                target_manifest.parent.mkdir(parents=True, exist_ok=True)
                build.atomic_json(target_manifest, result)
            if touched_minutes:
                index_path = store / 'minute_index.parquet'
                indices = {(row['code'], row['month']): row for row in pq.read_table(index_path).to_pylist()}
                indices.update(touched_minutes)
                build.write_table(pa.Table.from_pylist([indices[key] for key in sorted(indices)], schema=pq.read_schema(index_path)),
                                  stage / 'minute_index.parquet')
                name_path = store / 'names.parquet'
                names = {row['code']: row['name'] for row in pq.read_table(name_path).to_pylist()}
                for row in touched_minutes.values():
                    names.setdefault(row['code'], row['name'])
                build.write_table(pa.Table.from_pylist([{'code': code, 'name': names[code]} for code in sorted(names)],
                                  schema=pq.read_schema(name_path)), stage / 'names.parquet')
            if changed_years:
                build.build_flags(stage)
            build.atomic_json(stage / 'build_manifest.json', build_manifest)
            current.update(years=changed_years, minute_files=len(touched_minutes), seconds=round(time.monotonic() - started, 2),
                           backup_root=str(transaction.backup_root))
            build.atomic_json(stage / 'vendor_import_manifest.json', current)
            transaction.commit()
        LOG.info('VENDOR_COMPLETE years=%s minute_files=%s seconds=%.1f', changed_years, len(touched_minutes), time.monotonic() - started)
        return current
    finally:
        transaction.close()
