import pandas as pd
from series import daily_close, fill, merge_state, snapshot_rows, to_json


def rows(*r):
    return pd.DataFrame(r, columns=['name', 'addr', 'pc', 'brand', 'fuel', 't', 'p']).assign(t=lambda d: pd.to_datetime(d.t))


def test_daily_close_is_the_last_price_of_the_day():
    d = daily_close(rows(('A', '1 X Rd', 2000, 'BP', 'U91', '2024-01-01 08:00', 1800), ('A', '1 X Road', 2000, 'BP', 'U91', '2024-01-01 20:00', 1900)))
    assert len(d) == 1 and d.p.iloc[0] == 1900


def test_fill_carries_a_price_30_days_and_no_more():
    d = daily_close(rows(('A', '1 X Rd', 2000, 'BP', 'U91', '2024-01-01', 1800), ('B', '2 X Rd', 2000, 'BP', 'U91', '2024-03-01', 1900)))
    w = fill(d[d.fuel == 'U91'])
    a = w.columns[0]
    assert w[a].loc['2024-01-31'] == 1800 and pd.isna(w[a].loc['2024-02-01'])


def test_the_official_month_replaces_snapshots():
    snap = daily_close(rows(('A', '1 X Rd', 2000, 'BP', 'U91', '2024-02-10', 1800), ('A', '1 X Rd', 2000, 'BP', 'U91', '2024-03-02', 1700)))
    off = daily_close(rows(('A', '1 X Rd', 2000, 'BP', 'U91', '2024-02-10', 1850)))
    m = merge_state(off, snap, official_until=pd.Timestamp(2024, 2, 29))
    assert m.p.tolist() == [1850, 1700]


def test_snapshot_rows_read_the_live_format():
    body = {'stations': [{'brand': 'BP', 'code': '7', 'name': 'BP A', 'address': '1 X Rd, Y NSW 2131'}],
            'prices': [{'stationcode': '7', 'fueltype': 'U91', 'price': 189.9, 'lastupdated': '05/12/2026 23:30:48'}, {'stationcode': '7', 'fueltype': 'EV', 'price': 50, 'lastupdated': '05/12/2026 23:30:48'}, {'stationcode': '9', 'fueltype': 'U91', 'price': 1, 'lastupdated': '05/12/2026 23:30:48'}]}
    d = snapshot_rows(body)
    assert len(d) == 1 and d.p.iloc[0] == 1899 and d.pc.iloc[0] == 2131 and d.t.iloc[0] == pd.Timestamp(2026, 12, 5, 23, 30, 48)


def test_to_json_uses_integers_and_null():
    assert to_json(pd.Series([1899.4, None])) == [1899, None]
