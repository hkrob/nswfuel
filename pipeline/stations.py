"""Stations have no code in the history files, only a name and an address."""
import re
from collections import Counter, defaultdict

SHORT = {'ROAD': 'RD', 'STREET': 'ST', 'HIGHWAY': 'HWY', 'AVENUE': 'AVE', 'AV': 'AVE', 'PARADE': 'PDE', 'DRIVE': 'DR', 'CRESCENT': 'CRES', 'PLACE': 'PL', 'LANE': 'LN',
         'BOULEVARD': 'BVD', 'BLVD': 'BVD', 'MOTORWAY': 'MWY', 'TERRACE': 'TCE', 'CLOSE': 'CL', 'CIRCUIT': 'CCT', 'CORNER': '', 'CNR': '', 'AND': '', 'NSW': ''}
AREAS = ['Sydney', 'Central Coast', 'Newcastle & Hunter', 'Illawarra', 'Regional NSW']


def norm(text) -> str:
    words = re.sub(r'[^A-Z0-9]+', ' ', str(text).upper()).split()
    return ' '.join(x for x in (SHORT.get(w, w) for w in words) if x)


def area_of(pc) -> str:
    pc = int(pc or 0)
    if 2000 <= pc <= 2249 or 2555 <= pc <= 2574 or 2740 <= pc <= 2770:
        return 'Sydney'
    if 2250 <= pc <= 2263:
        return 'Central Coast'
    if 2264 <= pc <= 2338:
        return 'Newcastle & Hunter'
    if 2500 <= pc <= 2534:
        return 'Illawarra'
    return 'Regional NSW'


def postcode(address: str) -> int:
    found = re.findall(r'\b\d{4}\b', address)
    return int(found[-1]) if found else 0


def match(live: list[dict], hist) -> dict[str, str]:
    """History key (normalised address) to live station code. Never a guess: a tie is no match."""
    keys, by_name = set(), defaultdict(set)
    for name, addr, pc in zip(hist['name'], hist['addr'], hist['pc']):
        k = norm(addr)
        keys.add(k)
        by_name[(norm(name), int(pc))].add(k)
    here = Counter(norm(s['address']) for s in live)
    out: dict[str, str] = {}
    rest = []
    for s in live:
        k = norm(s['address'])
        if k in keys:
            if here[k] == 1:
                out[k] = s['code']
        else:
            rest.append(s)
    names = Counter((norm(s['name']), postcode(s['address'])) for s in rest)
    for s in rest:
        n = (norm(s['name']), postcode(s['address']))
        found = by_name.get(n, set())
        if names[n] == 1 and len(found) == 1 and (k := next(iter(found))) not in out:
            out[k] = s['code']
    return out
