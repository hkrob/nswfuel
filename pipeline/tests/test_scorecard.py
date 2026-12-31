import pandas as pd
from scorecard import record, results


def test_a_forecast_is_written_once_and_only_while_the_app_shows_it():
    log = record({}, 'k', '2027-01-05', 41.6, '2027-01-06')
    assert log == {'k': {'2027-01-05': 42}}
    assert record(log, 'k', '2027-01-05', -99, '2027-01-07') == {'k': {'2027-01-05': 42}}
    assert record({}, 'k', '2026-11-30', 50, '2027-01-06') == {}


def test_results_wait_for_seven_days_of_real_prices():
    y = pd.Series([1800.0 + 10 * i for i in range(10)], index=pd.date_range('2027-01-01', periods=10))
    seen = pd.Series(True, index=y.index)
    calls = {'2027-01-02': -40, '2027-01-01': 35, '2027-01-05': 5}
    assert results(calls, y, seen) == [['2027-01-01', 'up', 35, 70], ['2027-01-02', 'down', -40, 70], ['2027-01-05', 'flat', 5, None]]
    seen['2027-01-08'] = False
    assert results(calls, y, seen)[0][3] is None
