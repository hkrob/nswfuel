"""The fill-up signal: the expected change of an area's average price in 7 days, from the price cycle alone.

Public holidays are not an input: over 2020 to 2026 they did not improve the forecast (see the design).
The petrol grades move together, so they share one signal: the mean of their forecasts. One forecast each was no
better, and on some days said "up" for one grade and "down" for another.
Prices are in tenths of a cent. A signal is published only where it passed `backtest`.
"""
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

AHEAD = 7
BIG = 30  # 3 c/L
WINDOW = 42


def features(w: pd.DataFrame) -> tuple[pd.Series, pd.DataFrame]:
    y = w.mean(axis=1)
    x = pd.DataFrame({f'd{n}': y - y.shift(n) for n in (1, 2, 3, 5, 7, 10, 14, 21, 28, 42)})
    r = y.rolling(WINDOW)
    low, high = r.min(), r.max()
    x['pos'] = (y - low) / (high - low + 1)
    x['above_low'] = y - low
    x['below_high'] = high - y
    x['since_low'] = r.apply(lambda a: len(a) - 1 - np.argmin(a), raw=True)
    x['since_high'] = r.apply(lambda a: len(a) - 1 - np.argmax(a), raw=True)
    # The jump starts at a few stations before the average shows it.
    x['jumped'] = (w.diff() > 50).sum(axis=1) / w.notna().sum(axis=1).clip(lower=1)
    x['jumped3'] = x['jumped'].rolling(3).sum()
    x['spread'] = w.std(axis=1)
    return y, x


def model():
    return HistGradientBoostingRegressor(max_iter=200, learning_rate=.04, min_samples_leaf=40, l2_regularization=5, random_state=0)


def decide(change: float) -> str:
    return 'up' if change >= BIG else 'down' if change <= -BIG else 'flat'


def _table(w: pd.DataFrame) -> tuple[pd.DataFrame, list[str], pd.Series]:
    y, x = features(w)
    return x.join((y.shift(-AHEAD) - y).rename('t')).dropna(), list(x.columns), x.iloc[-1]


def backtest(grades: list[pd.DataFrame], first_year: int = 2020) -> dict:
    """Each year is forecast by a model that saw only the years before it."""
    said_by_grade, real_by_grade = [], []
    for w in grades:
        d, cols, _ = _table(w)
        parts = []
        for year in range(first_year, d.index[-1].year + 1) if len(d) else []:
            train, test = d[d.index < pd.Timestamp(year, 1, 1) - pd.Timedelta(days=AHEAD)], d[d.index.year == year]
            if len(train) >= 365 and len(test):
                parts.append(pd.Series(model().fit(train[cols], train['t']).predict(test[cols]), index=test.index))
        if not parts:
            return {'ok': False}
        said_by_grade.append(pd.concat(parts))
        real_by_grade.append(d['t'])
    r = pd.DataFrame({'p': pd.concat(said_by_grade, axis=1).mean(axis=1, skipna=False), 't': pd.concat(real_by_grade, axis=1).mean(axis=1, skipna=False)}).dropna()
    if r.empty:
        return {'ok': False}
    moved = r[r['t'].abs() > BIG]
    said = r['p'].map(decide)
    right = {k: float((np.sign(r['t'][said == k]) == s).mean()) if (said == k).any() else None for k, s in (('up', 1), ('down', -1))}
    out = {'mae': float((r['p'] - r['t']).abs().mean()), 'naive': float(r['t'].abs().mean()),
           'direction': float((np.sign(moved['p']) == np.sign(moved['t'])).mean()) if len(moved) else 0.0, 'moves': len(moved), 'right': right}
    out['ok'] = bool(out['mae'] <= .75 * out['naive'] and out['direction'] >= .75 and len(moved) >= 100)
    return out


def latest(grades: list[pd.DataFrame], seen: pd.Series) -> float | None:
    """Expected change from the last day. [seen] marks days with real reports: a gap in the window means no answer."""
    if not seen.iloc[-(WINDOW + 1):].all():
        return None
    out = []
    for w in grades:
        d, cols, now = _table(w)
        if now.isna().any() or len(d) < 365:
            return None
        out.append(float(model().fit(d[cols], d['t']).predict(now[cols].to_frame().T)[0]))
    return sum(out) / len(out)
