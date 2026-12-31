"""What the signal said on each day it was shown, and what the price then did.

The log keeps forecasts only, each written once and never changed. Results are worked out again every night, so
they use NSW's official prices when those arrive.
"""
import pandas as pd
from signal_model import AHEAD, decide

FRESH_DAYS = 2  # The app hides an older signal: nobody saw it, so it does not count.


def record(log: dict, key: str, day: str, change: float, today: str) -> dict:
    """log: {"Sydney|petrol": {"2027-01-05": change, ...}}"""
    age = (pd.Timestamp(today) - pd.Timestamp(day)).days
    if 0 <= age <= FRESH_DAYS:
        log.setdefault(key, {}).setdefault(day, round(change))
    return log


def results(calls: dict[str, int], y: pd.Series, seen: pd.Series) -> list[list]:
    """[day, signal, expected change, real change or None], oldest first. y: the average price, by day."""
    out = []
    for day, change in sorted(calls.items()):
        a = pd.Timestamp(day)
        b = a + pd.Timedelta(days=AHEAD)
        known = a in y.index and b in y.index and seen[a] and seen[b] and pd.notna(y[a]) and pd.notna(y[b])
        out.append([day, decide(change), change, round(float(y[b] - y[a])) if known else None])
    return out
