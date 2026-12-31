import numpy as np
import pandas as pd
from usual import neighbours, usual

LAT = np.array([-33.80, -33.81, -33.82, -33.83, -35.0])
NEAR = neighbours(LAT, np.full(5, 151.0))


def prices(days=60, **more):
    d = pd.DataFrame({'a': 1800.0, 'b': 1900.0, 'c': 1900.0, 'd': 1900.0, 'far': 1000.0}, index=pd.date_range('2026-01-01', periods=days))
    return d.assign(**more)


def test_neighbours_are_close_and_never_the_station_itself():
    assert NEAR[0].tolist() == [False, True, True, True, False]


def test_compares_with_the_others_and_ignores_far_ones():
    u = usual(prices(), NEAR)
    assert u['a'] == -100 and round(u['b'], 1) == 33.3 and 'far' not in u


def test_a_station_open_only_in_a_cheap_month_does_not_look_cheap():
    w = prices(100) - np.where(np.arange(100) < 50, 300, 0)[:, None]
    w.loc[w.index[50:], 'a'] = np.nan
    w['a'] += 100
    assert usual(w, NEAR)['a'] == 0


def test_too_few_days_or_neighbours_give_no_score():
    assert usual(prices(44), NEAR).empty
    assert usual(prices(d=np.nan), NEAR).empty
