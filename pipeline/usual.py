"""Is a station usually cheaper than the stations around it?"""
import numpy as np
import pandas as pd

DAYS = 90
KM = 10
MIN_OTHERS = 3   # Fewer stations than this around it are no yardstick.
MIN_DAYS = 45


def neighbours(lat: np.ndarray, lon: np.ndarray, km: float = KM) -> np.ndarray:
    """True where two different stations are at most [km] apart."""
    a, o = np.radians(lat)[:, None], np.radians(lon)[:, None]
    h = np.sin((a - a.T) / 2) ** 2 + np.cos(a) * np.cos(a.T) * np.sin((o - o.T) / 2) ** 2
    near = 2 * 6371 * np.arcsin(np.sqrt(np.clip(h, 0, 1))) <= km
    np.fill_diagonal(near, False)
    return near


def usual(w: pd.DataFrame, near: np.ndarray) -> pd.Series:
    """Mean difference to the average of the others on the same day, for each column of w. Same day only: a
    station must not look cheap because it was open in a cheap month."""
    v = w.to_numpy(dtype=float)
    has = ~np.isnan(v)
    n = has.astype(float) @ near.T
    with np.errstate(divide='ignore', invalid='ignore'):
        diff = np.where(has & (n >= MIN_OTHERS), v - np.nan_to_num(v) @ near.T / n, np.nan)
    d = pd.DataFrame(diff, index=w.index, columns=w.columns)
    return d.mean().where(d.notna().sum() >= MIN_DAYS).dropna()
