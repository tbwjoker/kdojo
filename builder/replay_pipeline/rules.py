from datetime import date
import numpy as np


def cents(price):
    return np.floor(np.asarray(price) * 100 + .5 + 1e-8).astype(np.int64)


def limit_cents(reference, rate):
    return cents(np.asarray(reference) * (1 + np.asarray(rate)))


def board_rate(code: str, day: date, is_st: bool = False) -> float:
    if code.startswith('68') or (code.startswith('30') and day >= date(2020, 8, 24)):
        return .2
    return .05 if is_st else .1


def unlimited_ipo(code: str, listing: date, age: int) -> bool:
    registration = code.startswith('68') or (
        code.startswith('30') and listing >= date(2020, 8, 24)
    ) or (not code.startswith(('30', '68', '8', '4', '9')) and listing >= date(2023, 4, 10))
    return age <= (5 if registration else 1)


def st_proxy(reference, high, low, close, valid, day, last_evidence):
    upper = limit_cents(reference, .05)
    lower = limit_cents(reference, -.05)
    bounded = (cents(high) <= upper) & (cents(low) >= lower)
    confirmed = valid & bounded & (
        ((cents(high) == upper) & (cents(close) == upper))
        | ((cents(low) == lower) & (cents(close) == lower))
    )
    last_evidence[valid & ~bounded] = -10000
    last_evidence[confirmed] = day
    return valid & bounded & (day - last_evidence <= 20)


def next_board(sealed, previous, continuous):
    return np.where(sealed, np.where(continuous, previous, 0) + 1, 0)
