import logging
import json
import socket
import time
from urllib.error import HTTPError, URLError

import requests

from .tencent import RateLimited, UpdateStopped

LOG = logging.getLogger('update_daily')
BACKOFF = (15, 30, 60)


class TransientNetworkError(ConnectionError):
    pass


def retry_transient(operation, label, on_retry):
    for attempt in range(len(BACKOFF) + 1):
        try:
            return operation()
        except HTTPError as error:
            stopped = RateLimited if error.code in (403, 429, 501) else UpdateStopped
            raise stopped(f'{label} HTTP {error.code}；收到错误响应，不重试') from None
        except (TimeoutError, ConnectionError, socket.gaierror, URLError,
                requests.Timeout, requests.ConnectionError, requests.exceptions.ChunkedEncodingError) as error:
            if attempt == len(BACKOFF):
                raise UpdateStopped(f'{label} 瞬时网络错误 {type(error).__name__}；3 次退避重试耗尽') from None
            delay = BACKOFF[attempt]
            on_retry()
            LOG.warning('NETWORK_RETRY source=%s retry=%s/3 backoff=%ss error=%s',
                        label, attempt + 1, delay, type(error).__name__)
            time.sleep(delay)


def check_refusal(response, label):
    location = getattr(response, 'headers', {}).get('Location', '').lower()
    body = getattr(response, 'content', b'')[:65536].lower()
    if body.lstrip().startswith(b'{'):
        try:
            body = json.dumps(json.loads(body), ensure_ascii=False).encode('utf-8').lower()
        except (ValueError, UnicodeDecodeError):
            pass
    signals = ('waf.tencent', 'captcha', '验证码', '人机验证', '访问频繁', '访问受限')
    refused = any(signal in location or signal.encode('utf-8') in body or
                  signal.encode('gbk') in body for signal in signals)
    if response.status_code in (403, 429, 501) or refused:
        raise RateLimited(f'{label} HTTP {response.status_code}/WAF/验证码；立即停止，不重试')
