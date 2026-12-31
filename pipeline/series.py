"""Daily prices per station, and averages of them."""
import numpy as np
import pandas as pd
from parse import tidy
from stations import norm, postcode

CARRY_DAYS = 30  # A station only reports changes. After this long without one, leave it out of the averages.


def daily_close(rows: pd.DataFrame) -> pd.DataFrame:
    """One row per station, fuel and day: key, name, addr, pc, brand, fuel, day, p."""
    keys = {a: norm(a) for a in rows['addr'].unique()}
    d = rows.assign(key=rows['addr'].map(keys), day=rows['t'].dt.normalize()).sort_values('t', kind='stable')
    return d.drop_duplicates(['key', 'fuel', 'day'], keep='last').drop(columns='t').reset_index(drop=True)


def snapshot_rows(body: dict) -> pd.DataFrame:
    """The live price list, in the shape of a history file."""
    s = {x['code']: x for x in body['stations']}
    rows = [(s[p['stationcode']]['name'], s[p['stationcode']]['address'], postcode(s[p['stationcode']]['address']), s[p['stationcode']]['brand'], p['fueltype'], p['lastupdated'], p['price'])
            for p in body['prices'] if p['stationcode'] in s]
    d = pd.DataFrame(rows, columns=['name', 'addr', 'pc', 'brand', 'fuel', 't', 'p'])
    return tidy(d.assign(t=pd.to_datetime(d['t'], format='%d/%m/%Y %H:%M:%S', errors='coerce')))


def merge_state(official: pd.DataFrame, snaps: pd.DataFrame, official_until: pd.Timestamp) -> pd.DataFrame:
    """Snapshots count only after the last official month."""
    d = pd.concat([official, snaps[snaps['day'] > official_until]], ignore_index=True)
    return d.drop_duplicates(['key', 'fuel', 'day'], keep='last').sort_values('day', kind='stable').reset_index(drop=True)


def fill(one_fuel: pd.DataFrame, until: pd.Timestamp | None = None) -> pd.DataFrame:
    """Day by station, with each price carried forward."""
    w = one_fuel.pivot(index='day', columns='key', values='p').astype('float32')
    return w.reindex(pd.date_range(w.index.min(), until or w.index.max())).ffill(limit=CARRY_DAYS)


def mean_of(w: pd.DataFrame, at_least: int = 5) -> pd.Series:
    return w.mean(axis=1).where(w.notna().sum(axis=1) >= at_least)


def to_json(s: pd.Series) -> list:
    return [None if np.isnan(v) else int(round(v)) for v in s.astype(float)]
