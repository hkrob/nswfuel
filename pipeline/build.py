"""The nightly run: new monthly files and our own daily snapshots in, history and signal files out.

  python pipeline/build.py                 # against R2 (see .github/workflows/nightly.yml for the variables)
  python pipeline/build.py --local DIR     # against a folder; put a live price list in DIR/live/latest.json for station files
"""
import argparse
import os

os.environ.setdefault('OMP_NUM_THREADS', '1')  # The forecasts run side by side: one thread each is about 40 times faster.

import io
import json
import re
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from datetime import datetime
from zoneinfo import ZoneInfo

import holidays
import numpy as np
import pandas as pd
import requests

import scorecard
import signal_model
from parse import read_month
from series import daily_close, fill, mean_of, merge_state, snapshot_rows, to_json
from stations import AREAS, area_of, match
from store import R2, Folder
from usual import DAYS, KM, neighbours, usual

DATASET = 'https://data.nsw.gov.au/data/api/3/action/package_show?id=a97a46fc-2bdd-4b90-ac7f-0cb1e8d7ac3b'
MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
GROUPS = {'petrol': ['E10', 'U91', 'P95', 'P98'], 'diesel': ['DL', 'PDL']}
STATION_DAYS = 731
RETEST_DAYS = 30
LIVE_HOURS = 3
BRANDS = {'Ampol Foodary': 'Ampol', 'EG Ampol': 'Ampol', 'Coles Express': 'Reddy Express'}


def dump(x) -> bytes:
    return json.dumps(x, separators=(',', ':')).encode()


def month_of(name: str) -> str | None:
    m = re.search(r'\b(' + '|'.join(MONTHS) + r')[a-z]*\s+(20\d\d)\b', name.lower())
    return f'{m[2]}-{MONTHS.index(m[1]) + 1:02d}' if m and 'history' in name.lower() else None


def published() -> dict[str, str]:
    r = requests.get(DATASET, timeout=60)
    r.raise_for_status()
    return {k: x['url'] for x in r.json()['result']['resources'] if (k := month_of(x['name']))}


def _load(args) -> pd.DataFrame:
    month, path = args
    return daily_close(read_month(path, month))


def fetch_months(todo: dict[str, str]) -> list[pd.DataFrame]:
    with tempfile.TemporaryDirectory() as tmp:
        def get(kv):
            month, url = kv
            for attempt in range(3):
                try:
                    r = requests.get(url, timeout=180)
                    r.raise_for_status()
                    break
                except requests.RequestException:
                    if attempt == 2:
                        raise
                    time.sleep(5)
            path = f'{tmp}/{month}.bin'
            with open(path, 'wb') as f:
                f.write(r.content)
            return month, path
        with ThreadPoolExecutor(3) as t:
            files = list(t.map(get, sorted(todo.items())))
        with ProcessPoolExecutor() as p:
            return list(p.map(_load, files))


def load_official(store) -> tuple[pd.DataFrame, dict[str, str]]:
    done = json.loads(store.get('state/months.json') or b'{}')
    raw = store.get('state/closes.parquet')
    old = pd.read_parquet(io.BytesIO(raw)) if raw and done else None
    if old is None:
        done = {}
    now = published()
    todo = {m: u for m, u in now.items() if done.get(m) != u}
    print(f'{len(now)} months published, {len(todo)} new or changed: {sorted(todo)[-6:]}')
    if not todo:
        return old, done
    parts = fetch_months(todo)
    d = pd.concat(([old] if old is not None else []) + parts, ignore_index=True)
    d = d.drop_duplicates(['key', 'fuel', 'day'], keep='last').sort_values('day', kind='stable').reset_index(drop=True)
    done |= todo
    for c in ('key', 'name', 'addr', 'brand', 'fuel'):
        d[c] = d[c].astype(str).astype('category')
    out = io.BytesIO()
    d.to_parquet(out, index=False, compression='zstd')
    store.put('state/closes.parquet', out.getvalue())
    store.put('state/months.json', dump(done))
    return d, done


def load_snapshots(store, after: pd.Timestamp, today: str) -> tuple[pd.DataFrame | None, list[pd.Timestamp]]:
    """Whole days only: today's file is still changing."""
    days, rows = [], []
    for k in store.list('snapshots/'):
        day = k.split('/')[-1].removesuffix('.json')
        if re.fullmatch(r'\d{4}-\d\d-\d\d', day) and str(after.date()) < day < today:
            days.append(pd.Timestamp(day))
            rows.append(snapshot_rows(json.loads(store.get(k))))
    return (daily_close(pd.concat(rows, ignore_index=True)) if rows else None), days


def _signal(key, grades, seen, tested):
    t = tested or signal_model.backtest(grades)
    return t, signal_model.latest(grades, seen) if t['ok'] else None


def run(store):
    t0 = time.time()
    lap = lambda s: print(f'[{time.time() - t0:5.0f}s] {s}', flush=True)
    today = datetime.now(ZoneInfo('Australia/Sydney')).strftime('%Y-%m-%d')
    d, _ = load_official(store)
    until = d['day'].max()
    snaps, snap_days = load_snapshots(store, until, today)
    if snaps is not None:
        d = merge_state(d.astype({c: str for c in ('key', 'name', 'addr', 'brand', 'fuel')}), snaps, until)
        d = d[d['day'] <= snap_days[-1]]
    end = snap_days[-1] if snap_days else until
    days = pd.date_range(d['day'].min(), end)
    seen = pd.Series((days <= until) | days.isin(snap_days), index=days)
    lap(f'{len(d):,} daily prices, official until {until.date()}, {len(snap_days)} snapshot days after that')

    last = d.drop_duplicates('key', keep='last').set_index('key')
    area = last['pc'].map(area_of)
    brand = last['brand'].astype(str).replace(BRANDS)
    live = json.loads(store.get('live/latest.json') or b'{"stations":[],"prices":[]}')
    selling = {p['stationcode'] for p in live['prices'] if p['fueltype'] != 'EV'}
    stations = [s for s in live['stations'] if s['code'] in selling]
    recent = d[d['day'] > end - pd.Timedelta(days=STATION_DAYS)]
    codes = match(stations, recent.drop_duplicates(['name', 'addr'], keep='last'))
    at = {s['code']: (s['location']['latitude'], s['location']['longitude']) for s in stations}
    lap(f'{len(codes)} of {len(stations)} live stations matched to their history')

    tests = json.loads(store.get('state/backtest.json') or b'{}')
    retest = not tests or (pd.Timestamp(today) - pd.Timestamp(tests['date'])).days >= RETEST_DAYS
    if retest:
        tests = {'date': today, 'results': {}}
    out: dict[str, bytes] = {}
    per_station: dict[str, dict] = {}
    jobs: dict[tuple[str, str], list[pd.DataFrame]] = {}
    for fuel, one in d.groupby('fuel', observed=True):
        one = one.assign(key=one['key'].astype(str))
        w = fill(one, end).reindex(days)
        by_area = {a: w[[k for k in w.columns if area[k] == a]] for a in AREAS}
        sydney = by_area['Sydney']
        now = sydney.iloc[-1].dropna().index
        top = brand[now].value_counts()
        top = [b for b in top[top >= 8].index if b != 'Independent'][:8]
        clean = lambda s: to_json(s.where(seen))
        areas = {a: clean(mean_of(x)) for a, x in by_area.items() if x.shape[1] and x.notna().sum(axis=1).max() >= 5}
        if areas:
            out[f'history/avg-{fuel}.json'] = dump({'start': str(days[0].date()), 'areas': areas, 'brands': {b: clean(mean_of(sydney[[k for k in sydney.columns if brand[k] == b]])) for b in top}})
        near = w[[k for k in w.columns if k in codes]].where(seen, axis=0).iloc[-DAYS:]
        if near.shape[1]:
            lat, lon = np.array([at[codes[k]] for k in near.columns], dtype=float).T
            score = usual(near, neighbours(lat, lon))
            out[f'history/usual-{fuel}.json'] = dump({'asOf': str(end.date()), 'days': DAYS, 'km': KM, 'stations': {codes[k]: round(v) for k, v in score.items()}})
        mine = one[one['key'].isin(codes) & (one['day'] > days[-1] - pd.Timedelta(days=STATION_DAYS + 90))]
        if len(mine):
            each = mine.pivot(index='day', columns='key', values='p').reindex(days[-STATION_DAYS - 90:]).ffill(limit=90).where(seen, axis=0).iloc[-STATION_DAYS:]
            for k in each.columns[each.notna().any()]:
                per_station.setdefault(codes[k], {})[str(fuel)] = to_json(each[k])
        for g, fuels in GROUPS.items():
            if fuel in fuels:
                for a, x in by_area.items():
                    x = x.loc[:, x.notna().any()]
                    if x.shape[1] >= 20:
                        jobs.setdefault((a, g), []).append(x.iloc[60:])  # The first weeks are still filling up.
        lap(f'{fuel}: {w.shape[1]} stations')
    signals: dict[str, dict] = {}
    with ProcessPoolExecutor() as pool:
        runs = {k: pool.submit(_signal, k, ws, seen.iloc[60:], tests['results'].get('|'.join(k))) for k, ws in jobs.items() if len(ws) == len(GROUPS[k[1]])}
        for (a, g), f in runs.items():
            t, change = f.result()
            tests['results'][f'{a}|{g}'] = t
            if change is not None:
                signals.setdefault(a, {})[g] = {'signal': signal_model.decide(change), 'change': round(change), 'right': t['right'], 'direction': round(t['direction'], 3)}
    lap('signals done')
    log = json.loads(store.get('state/signal-log.json') or b'{}')
    for a, x in signals.items():
        for g, s in x.items():
            scorecard.record(log, f'{a}|{g}', str(end.date()), s['change'], today)
    cards: dict[str, dict] = {}
    for k, calls in log.items():
        a, g = k.split('|')
        if (a, g) in jobs:
            cards.setdefault(a, {})[g] = scorecard.results(calls, pd.concat([w.mean(axis=1) for w in jobs[a, g]], axis=1).mean(axis=1, skipna=False), seen)
    out['scorecard.json'] = dump({'areas': cards})
    start = str(days[-STATION_DAYS:][0].date())
    for code, fuels in per_station.items():
        out[f'history/station/{code}.json'] = dump({'start': start, 'fuels': fuels})
    years = range(days[0].year, int(today[:4]) + 2)
    out['holidays.json'] = dump([[str(k), v] for k, v in sorted(holidays.Australia(subdiv='NSW', years=years).items())])
    out['signal.json'] = dump({'asOf': str(end.date()), 'areas': signals})
    if retest:
        store.put('state/backtest.json', dump(tests))
        for k, r in tests['results'].items():
            print(k, {x: (round(v, 2) if isinstance(v, float) else v) for x, v in r.items()})
    if 'history/avg-U91.json' not in out:
        raise SystemExit('No U91 averages: nothing uploaded')
    store.put('state/signal-log.json', dump(log))
    store.put_all(out)
    lap(f'{len(out)} files, {sum(map(len, out.values())) / 1e6:.1f} MB; signals: { {a: {f: v["signal"] for f, v in x.items()} for a, x in signals.items()} }')


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--local')
    a = p.parse_args()
    where = Folder(a.local) if a.local else R2()
    run(where)
    # The price Worker watches this job, and this job watches the Worker: a red run makes GitHub send an email.
    if not a.local and ((age := where.age_hours('live/latest.json')) is None or age > LIVE_HOURS):
        raise SystemExit(f'The history is published, but the live prices are {"missing" if age is None else f"{age:.0f} hours old"}: check the Worker nswfuel-prices')
