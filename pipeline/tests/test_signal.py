import numpy as np
import pandas as pd
from signal_model import backtest, decide, latest


def wide(y, n=12, seed=0):
    r = np.random.default_rng(seed)
    i = pd.date_range('2018-01-01', periods=len(y))
    return pd.DataFrame({k: y + r.normal(0, 8, len(y)) for k in range(n)}, index=i)


def cycle(days=3000):
    """Jumps 300 (30 c/L) every 35 days or so, then falls."""
    r = np.random.default_rng(1)
    y, left, v = [], 0, 1800.0
    for _ in range(days):
        if left == 0:
            v, left = 2050 + r.normal(0, 10), int(r.integers(32, 38))
        y.append(v); v -= 8.5; left -= 1
    return np.array(y)


def test_decide_at_three_cents():
    assert [decide(x) for x in (30, 29, -29, -30)] == ['up', 'flat', 'flat', 'down']


def test_a_cycle_passes_and_noise_fails():
    good = backtest([wide(cycle()), wide(cycle(), seed=3)], first_year=2023)
    assert good['ok'] and good['direction'] >= .75 and good['mae'] < .75 * good['naive']
    noise = 1800 + np.cumsum(np.random.default_rng(2).normal(0, 12, 3000))
    assert not backtest([wide(noise)], first_year=2023)['ok']


def test_no_signal_after_a_gap_in_the_last_42_days():
    w = wide(cycle())
    seen = pd.Series(True, index=w.index)
    assert latest([w], seen) is not None
    seen.iloc[-20] = False
    assert latest([w], seen) is None
