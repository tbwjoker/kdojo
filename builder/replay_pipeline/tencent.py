from datetime import datetime, time
import math
import logging
import re

from .rules import cents

QUOTE_URL = 'https://qt.gtimg.cn/q='
MINUTE_URL = 'https://ifzq.gtimg.cn/appstock/app/kline/mkline'
TIMELINE_URL = 'https://ifzq.gtimg.cn/appstock/app/day/query'
MINUTE_LIMIT = 800
QUOTE_BATCH = 100
LOG = logging.getLogger('tencent')


class UpdateStopped(RuntimeError):
    pass


class SourceError(RuntimeError):
    pass


class RateLimited(UpdateStopped):
    pass


def number(value):
    if value in (None, '', '-', '--'):
        return None
    result = float(value)
    return result if math.isfinite(result) else None


def symbol(code):
    if not re.fullmatch(r'\d{6}\.(SH|SZ|BJ)', code):
        raise UpdateStopped(f'股票代码无效：{code}')
    return code[-2:].lower() + code[:6]


def parse_snapshots(content):
    text = content.decode('gbk') if isinstance(content, bytes) else content
    result = {}
    for prefix, digits, body in re.findall(r'v_((?:sh|sz|bj))(\d{6})="([^"]*)";', text):
        fields = body.split('~')
        if len(fields) < 58 or fields[2] != digits:
            raise UpdateStopped('腾讯快照字段布局变化')
        code = f'{digits}.{prefix.upper()}'
        if code in result:
            raise UpdateStopped('腾讯快照重复代码')
        stamp = datetime.strptime(fields[30], '%Y%m%d%H%M%S') if fields[30] else None
        row = {'code': code, 'name': fields[1], 'date': stamp.date() if stamp else None,
               'timestamp': stamp, 'close': number(fields[3]), 'pre_close': number(fields[4]),
               'open': number(fields[5]), 'volume': number(fields[6]), 'change': number(fields[31]),
               'pct_chg': number(fields[32]), 'high': number(fields[33]), 'low': number(fields[34]),
               'amount': number(fields[57]), 'turnover': number(fields[38]), 'pe_ttm': number(fields[39]),
               'circ_mv': number(fields[44]), 'total_mv': number(fields[45]), 'pb': number(fields[46]),
               'limit_up': number(fields[47]), 'limit_down': number(fields[48]), 'volume_ratio': number(fields[49])}
        for field, multiplier in [('amount', 10), ('circ_mv', 10000), ('total_mv', 10000)]:
            row[field] = row[field] * multiplier if row[field] is not None else None
        if len(fields) > 73:
            row['float_share'] = number(fields[72])
            row['total_share'] = number(fields[73])
            for field in ('float_share', 'total_share'):
                row[field] = row[field] / 10000 if row[field] is not None else None
        result[code] = row
    if not result and 'v_pv_none_match' not in text:
        raise UpdateStopped('腾讯快照内容无法识别')
    return result


def fetch_quotes(client, codes):
    result = {}
    ordered = sorted(codes)
    for offset in range(0, len(ordered), QUOTE_BATCH):
        batch = ordered[offset:offset + QUOTE_BATCH]
        response = client.request(QUOTE_URL + ','.join(symbol(code) for code in batch), {})
        rows = parse_snapshots(response.content)
        if not set(rows).issubset(batch):
            raise UpdateStopped('腾讯快照包含非请求代码')
        result.update(rows)
        client.errors = 0
    return result


def fetch_minutes(client, code, get=None):
    payload = (get or client.get)(MINUTE_URL, {'param': f'{symbol(code)},m1,,{MINUTE_LIMIT}'})
    rows = ((payload.get('data') or {}).get(symbol(code)) or {}).get('m1', [])
    if not isinstance(rows, list):
        raise UpdateStopped(f'{code} 腾讯分钟布局变化')
    return rows


def fetch_timeline(client, code, get=None):
    payload = (get or client.get)(TIMELINE_URL, {'code': symbol(code)})
    entries = ((payload.get('data') or {}).get(symbol(code)) or {}).get('data', [])
    if not isinstance(entries, list):
        raise UpdateStopped(f'{code} 腾讯五日分时布局变化')
    return parse_timeline(entries)


def parse_timeline(entries):
    result = {}
    for entry in entries:
        day = datetime.strptime(entry['date'], '%Y%m%d').date()
        points = {}
        for line in entry['data']:
            fields = line.split()
            if len(fields) == 3:
                fields.append(None)  # 北交所部分股票的五日分时不带累计金额，金额留空
            elif len(fields) != 4:
                raise UpdateStopped('腾讯五日分时布局变化')
            stamp = datetime.strptime(entry['date'] + fields[0], '%Y%m%d%H%M')
            if not time(9, 30) <= stamp.time() <= time(15):
                continue
            points[stamp] = {'close': number(fields[1]), 'volume': number(fields[2]), 'amount': number(fields[3])}
        final = points.get(datetime.combine(day, time(15)))
        amounts = {}
        previous_amount = 0.0
        previous_stamp = None
        for stamp, point in sorted(points.items()):
            cumulative = point['amount']
            valid_amount = (cumulative is not None and previous_amount is not None and
                            cumulative >= previous_amount)
            if not valid_amount:
                LOG.warning('MINUTE_AMOUNT_MISSING %s：累计金额缺失或修正 previous=%s current=%s',
                            stamp, previous_amount, cumulative)
            continuous = (stamp.time() == time(9, 30) or (previous_stamp is not None and
                          ((stamp - previous_stamp).total_seconds() == 60 or
                           (previous_stamp.time() == time(11, 30) and stamp.time() in (time(13), time(13, 1))))))
            if continuous and valid_amount:
                amounts[stamp] = cumulative - previous_amount
            previous_amount, previous_stamp = cumulative, stamp
        result[day] = {'pre_close': number(entry.get('prec')), 'amount': final['amount'] / 1000 if final and final['amount'] is not None else None,
                       'volume': final['volume'] if final else None, 'minutes': amounts}
    return result


def check_ohlcv(row):
    values = [row.get(field) for field in ('open', 'close', 'high', 'low', 'volume')]
    if any(value is None or not math.isfinite(value) for value in values):
        raise UpdateStopped('腾讯行情缺少 OHLCV')
    opening, close, high, low, volume = values
    if min(opening, close, high, low) <= 0 or high < max(opening, close) or low > min(opening, close) or volume < 0:
        raise UpdateStopped('腾讯 OHLCV 无效')


def snapshot_daily(snapshot):
    if not snapshot or snapshot.get('timestamp') is None or snapshot['timestamp'].time() < time(15):
        return None
    if not snapshot.get('volume') or not snapshot.get('open'):
        return None
    row = {key: value for key, value in snapshot.items() if key not in ('timestamp', 'name', 'limit_up', 'limit_down')}
    check_ohlcv(row)
    if not row.get('pre_close') or row['pre_close'] <= 0:
        raise UpdateStopped('腾讯快照昨收无效')
    return row


def normalize_minutes(lines, days, timeline, code=''):
    # 腾讯科创板 1 分钟成交量单位是股，其他板块是手；库里统一用手
    volume_scale = 100 if code.startswith('688') else 1
    rows = {}
    for fields in lines:
        if len(fields) < 6:
            raise UpdateStopped('腾讯分钟字段不足')
        stamp = datetime.strptime(fields[0], '%Y%m%d%H%M')
        if stamp.date() not in days or not time(9, 30) <= stamp.time() <= time(15):
            continue
        opening, close, high, low, volume = [number(value) for value in fields[1:6]]
        check_ohlcv({'open': opening, 'close': close, 'high': high, 'low': low, 'volume': volume})
        row = {'datetime': stamp, 'date': stamp.date(), 'volume': round(volume / volume_scale) if volume_scale > 1 else volume,
               'amount': timeline.get(stamp.date(), {}).get('minutes', {}).get(stamp)}
        for field, value in [('open', opening), ('high', high), ('low', low), ('close', close)]:
            row[f'{field}_cents'] = int(cents(value))
        if stamp in rows and rows[stamp] != row:
            raise UpdateStopped('腾讯分钟时间戳冲突')
        rows[stamp] = row
    return [rows[stamp] for stamp in sorted(rows)]


def aggregate_daily(code, minutes, timeline):
    result = []
    for day in sorted({row['date'] for row in minutes}):
        bars = sorted((row for row in minutes if row['date'] == day), key=lambda row: row['datetime'])
        if len(bars) < 240 or bars[0]['datetime'].time() != time(9, 30) or bars[-1]['datetime'].time() != time(15):
            LOG.warning('DAILY_MINUTE_INCOMPLETE %s %s bars=%s，不能聚合日线', code, day, len(bars))
            continue
        details = timeline.get(day, {})
        reference = details.get('pre_close')
        if not reference or reference <= 0:
            raise UpdateStopped(f'{code} {day} 分钟聚合缺少可靠昨收')
        close = bars[-1]['close_cents'] / 100
        volume = sum(row['volume'] for row in bars)
        if details.get('volume') is not None and not math.isclose(volume, details['volume'], rel_tol=.0001, abs_tol=1.01):
            raise UpdateStopped(f'{code} {day} 分钟量与全日累计量不一致，不能聚合')
        row = {'code': code, 'date': day, 'open': bars[0]['open_cents'] / 100,
               'high': max(row['high_cents'] for row in bars) / 100, 'low': min(row['low_cents'] for row in bars) / 100,
               'close': close, 'pre_close': reference, 'volume': volume, 'amount': details.get('amount'),
               'change': close - reference, 'pct_chg': (close / reference - 1) * 100, 'turnover': None}
        check_ohlcv(row)
        result.append(row)
    return result
