"""Reads one monthly FuelCheck price history file. The files come in several shapes: see the tests."""
import pandas as pd

FUELS = ['E10', 'U91', 'P95', 'P98', 'DL', 'PDL', 'LPG', 'E85', 'B20']
NAMES = {'ServiceStationName': 'name', 'Address': 'addr', 'Postcode': 'pc', 'Brand': 'brand', 'FuelCode': 'fuel', 'FuelType': 'fuel', 'PriceUpdatedDate': 't', 'Price': 'p'}
COLUMNS = ['name', 'addr', 'pc', 'brand', 'fuel', 't', 'p']


def tidy(d: pd.DataFrame) -> pd.DataFrame:
    """Prices to tenths of a cent, known fuels only, and no typing errors (a price must be 20 c to 500 c)."""
    p = (pd.to_numeric(d['p'], errors='coerce') * 10).round()
    d = d.assign(p=p, pc=pd.to_numeric(d['pc'], errors='coerce').fillna(0).astype(int))
    return d[d['fuel'].isin(FUELS) & d['p'].between(200, 5000) & d['t'].notna()].astype({'p': int})[COLUMNS].reset_index(drop=True)


def read_month(path, month: str) -> pd.DataFrame:
    with open(path, 'rb') as f:
        excel = f.read(2) == b'PK'  # The extension and the listed format are sometimes wrong.
    d = pd.read_excel(path, engine='calamine', header=None, dtype=object) if excel else pd.read_csv(path, header=None, dtype=object, encoding='utf-8-sig')
    heads = [i for i in range(min(20, len(d))) if {'FuelCode', 'FuelType'} & {str(v).strip() for v in d.iloc[i]}]
    if not heads:
        raise ValueError(f'{month}: no header row found')
    d.columns = [NAMES.get(str(v).strip(), f'_{i}') for i, v in enumerate(d.iloc[heads[0]])]
    d = d.iloc[heads[0] + 1:][COLUMNS]
    d = d[d['fuel'].notna()].copy()
    # Some months list the station once, then leave its cells blank for its other fuels.
    station = ['name', 'addr', 'pc', 'brand']
    d[station] = d[station].ffill()
    d['fuel'] = d['fuel'].astype(str).str.strip()
    # 03/05/2024 can be read two ways: take the one that falls in the month of the file.
    day_first = pd.to_datetime(d['t'], errors='coerce', format='mixed', dayfirst=True)
    month_first = pd.to_datetime(d['t'], errors='coerce', format='mixed', dayfirst=False)
    swap = (day_first.dt.strftime('%Y-%m') != month) & (month_first.dt.strftime('%Y-%m') == month)
    d['t'] = day_first.where(~swap, month_first)
    # Two files also hold the month after. Anything else out of range is a bad date.
    start = pd.Timestamp(f'{month}-01')
    d = d[(d['t'] >= start) & (d['t'] < start + pd.DateOffset(months=2))]
    return tidy(d)
