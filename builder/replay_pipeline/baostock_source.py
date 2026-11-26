from datetime import date, time, timedelta
import os
import socket
import time as timer
from urllib.parse import urlsplit

import baostock as bs
from baostock.common import context, contants
from baostock.util import socketutil

from .tencent import UpdateStopped, check_ohlcv, number
from .network import TransientNetworkError, retry_transient

FIELDS = 'date,code,open,high,low,close,preclose,volume,amount,adjustflag,turn,tradestatus,pctChg,peTTM,pbMRQ,psTTM,pcfNcfTTM,isST'
SOURCE_VERSION = 'baostock-unadjusted-tencent-v2'


class CheckedSocket:
    def __init__(self, connection):
        self.connection = connection
        self.error = None

    def send(self, content):
        try:
            self.connection.sendall(content)
            return len(content)
        except OSError as error:
            self.error = error
            raise

    def recv(self, size):
        try:
            content = self.connection.recv(size)
            if not content:
                raise ConnectionError('Baostock socket 已关闭')
            return content
        except OSError as error:
            self.error = error
            raise

    def close(self):
        self.connection.close()


def connect_socket():
    host, port = contants.BAOSTOCK_SERVER_IP, contants.BAOSTOCK_SERVER_PORT
    proxy = os.environ.get('KDOJO_PROXY')
    if not proxy:
        return CheckedSocket(socket.create_connection((host, port), timeout=40))
    parsed = urlsplit(proxy)
    if parsed.scheme != 'http' or parsed.username or parsed.password or not parsed.hostname:
        raise UpdateStopped('Baostock KDOJO_PROXY 仅支持无认证 HTTP 代理')
    connection = socket.create_connection((parsed.hostname, parsed.port or 80), timeout=40)
    try:
        connection.sendall(f'CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n\r\n'.encode('ascii'))
        response = bytearray()
        while not response.endswith(b'\r\n\r\n'):
            chunk = connection.recv(1)
            if not chunk or len(response) > 16384:
                raise TransientNetworkError('Baostock 代理 CONNECT 响应不完整')
            response.extend(chunk)
        status = response.split(b'\r\n', 1)[0].split()
        if len(status) < 2 or status[1] != b'200':
            raise UpdateStopped(f'Baostock 代理 CONNECT 失败：HTTP {status[1].decode() if len(status) > 1 else "unknown"}')
        return CheckedSocket(connection)
    except BaseException:
        connection.close()
        raise


class BaostockSource:
    def __init__(self):
        self.requests = 0
        self.network_seconds = 0.
        self.original_connect = None
        self.original_send = None
        self.logged_in = False
        self.retries = 0

    def __enter__(self):
        self.original_connect = socketutil.SocketUtil.connect
        self.original_send = socketutil.send_msg

        def connect(instance, api_key):
            try:
                context.default_socket = connect_socket()
            except OSError as error:
                raise TransientNetworkError(type(error).__name__) from None

        def send(message):
            self.requests += 1
            started = timer.monotonic()
            try:
                result = self.original_send(message)
                if not result:
                    connection = getattr(context, 'default_socket', None)
                    if getattr(connection, 'error', None) is not None:
                        raise TransientNetworkError(type(connection.error).__name__)
                    raise UpdateStopped('Baostock 空响应或协议解析失败，停止且不重试')
                return result
            finally:
                self.network_seconds += timer.monotonic() - started

        socketutil.SocketUtil.connect = connect
        socketutil.send_msg = send
        try:
            retry_transient(self.login, 'Baostock login', self.prepare_retry)
            return self
        except BaseException:
            self.__exit__(None, None, None)
            raise

    def __exit__(self, error_type, error, traceback):
        socketutil.SocketUtil.connect = self.original_connect
        socketutil.send_msg = self.original_send
        self.disconnect()

    def disconnect(self):
        connection = getattr(context, 'default_socket', None)
        if connection is not None:
            connection.close()
            context.default_socket = None
        self.logged_in = False

    def login(self):
        self.disconnect()
        self.check(bs.login())
        self.logged_in = True

    def prepare_retry(self):
        self.retries += 1
        self.disconnect()

    def query(self, operation, label):
        def attempt():
            if self.original_send is not None and not self.logged_in:
                self.login()
            return self.rows(operation())

        return retry_transient(attempt, f'Baostock {label}', self.prepare_retry)

    @staticmethod
    def check(result):
        if result.error_code != '0':
            raise UpdateStopped(f'Baostock error={result.error_code} {result.error_msg}；不重试')

    def rows(self, result):
        self.check(result)
        rows = []
        while result.next():
            self.check(result)
            values = result.get_row_data()
            if len(values) != len(result.fields):
                raise UpdateStopped('Baostock 字段长度变化')
            rows.append(dict(zip(result.fields, values)))
        self.check(result)
        return rows

    def calendar(self, start, now):
        cutoff = now.date() if now.time() >= time(15, 10) else now.date() - timedelta(days=1)
        result = self.query(lambda: bs.query_trade_dates(start_date=str(start), end_date=str(cutoff)), 'calendar')
        days = sorted(date.fromisoformat(row['calendar_date']) for row in result if row['is_trading_day'] == '1')
        if not days or days[-1] > cutoff or any(day.weekday() >= 5 for day in days):
            raise UpdateStopped('Baostock 交易日历为空或越界')
        return days

    def history(self, code, start, end):
        if code.endswith('.BJ'):
            return []
        symbol = code[-2:].lower() + '.' + code[:6]
        rows = self.query(lambda: bs.query_history_k_data_plus(symbol, FIELDS, start_date=str(start), end_date=str(end),
                                                              frequency='d', adjustflag='3'), code)
        result = [row for raw in rows if (row := normalize_daily(raw)) is not None]
        if any(row['code'] != code or not start <= row['date'] <= end for row in result):
            raise UpdateStopped(f'{code} Baostock 返回非请求股票或越界日期')
        if len({row['date'] for row in result}) != len(result):
            raise UpdateStopped(f'{code} Baostock 日线日期重复')
        return result


def normalize_daily(raw):
    if raw.get('adjustflag') != '3':
        raise UpdateStopped('Baostock 返回复权数据，拒绝写入')
    if raw.get('tradestatus') == '0':
        return None
    market, digits = raw['code'].split('.')
    row = {'code': f'{digits}.{market.upper()}', 'date': date.fromisoformat(raw['date'])}
    for target, source in [('open', 'open'), ('high', 'high'), ('low', 'low'), ('close', 'close'),
                           ('pre_close', 'preclose'), ('volume', 'volume'), ('amount', 'amount'),
                           ('turnover', 'turn'), ('pct_chg', 'pctChg'), ('pe_ttm', 'peTTM'),
                           ('pb', 'pbMRQ'), ('ps_ttm', 'psTTM')]:
        row[target] = number(raw.get(source))
    row['volume'] = row['volume'] / 100 if row['volume'] is not None else None
    row['amount'] = row['amount'] / 1000 if row['amount'] is not None else None
    row['change'] = row['close'] - row['pre_close'] if row['close'] and row['pre_close'] else None
    if row['turnover'] and row['volume'] is not None:
        row['float_share'] = row['volume'] / row['turnover']
        row['circ_mv'] = row['float_share'] * row['close']
    check_ohlcv(row)
    if not row['pre_close'] or row['pre_close'] <= 0:
        raise UpdateStopped('Baostock 昨收为空或非正数')
    return row
