from datetime import date
import numpy as np
import pytest

from replay_pipeline.rules import board_rate, limit_cents, next_board, st_proxy, unlimited_ipo


@pytest.mark.parametrize('price,rate,expected', [(5.55,.2,666), (3.33,.1,366), (10.1,.05,1061), (10.1,-.05,960)])
def test_half_up(price, rate, expected):
    assert limit_cents(price, rate) == expected


def test_board_rates():
    assert board_rate('600519.SH', date(2024, 1, 2), True) == .05
    assert board_rate('688001.SH', date(2024, 1, 2), True) == .2
    assert board_rate('300313.SZ', date(2020, 8, 23), True) == .05
    assert board_rate('300313.SZ', date(2020, 8, 24), True) == .2
    assert limit_cents(7.76, board_rate('300313.SZ', date(2020, 8, 24), True)) == 931


@pytest.mark.parametrize('code,listing', [('688001.SH', date(2019,7,22)), ('300999.SZ', date(2020,8,24)),
                                        ('601999.SH', date(2023,4,10))])
def test_registration_ipo(code, listing):
    assert unlimited_ipo(code, listing, 1)
    assert unlimited_ipo(code, listing, 5)
    assert not unlimited_ipo(code, listing, 6)


def test_old_ipo_first_day_only():
    assert unlimited_ipo('600001.SH', date(2023, 4, 7), 1)
    assert not unlimited_ipo('600001.SH', date(2023, 4, 7), 2)


def test_board_counts_and_suspension():
    np.testing.assert_array_equal(next_board(np.array([True, True, False]), np.array([2, 2, 2]),
                                             np.array([True, False, True])), [3, 1, 0])


def test_st_proxy_no_future():
    evidence = np.array([-10000])
    assert not st_proxy(np.array([10.]), np.array([10.3]), np.array([10.]), np.array([10.2]),
                        np.array([True]), 0, evidence)[0]
    assert st_proxy(np.array([10.]), np.array([10.5]), np.array([10.]), np.array([10.5]),
                    np.array([True]), 1, evidence)[0]
    assert not st_proxy(np.array([10.]), np.array([11.]), np.array([10.]), np.array([11.]),
                        np.array([True]), 2, evidence)[0]
