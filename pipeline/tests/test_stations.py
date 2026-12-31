import pandas as pd
from stations import area_of, match, norm


def test_norm_joins_spellings_of_one_address():
    assert norm('2 Rawson Road, GUILDFORD NSW 2161') == norm('2 RAWSON RD., Guildford NSW 2161')
    assert norm('Cnr King St & Queen St, X NSW 2000') == norm('King Street and Queen Street, X NSW 2000')


def test_areas():
    assert [area_of(p) for p in (2000, 2234, 2560, 2750, 2250, 2300, 2500, 2795, None)] == [
        'Sydney', 'Sydney', 'Sydney', 'Sydney', 'Central Coast', 'Newcastle & Hunter', 'Illawarra', 'Regional NSW', 'Regional NSW']


def live(code, name, addr):
    return {'code': code, 'name': name, 'address': addr}


def test_match_by_address_then_by_a_unique_name():
    hist = pd.DataFrame([('BP A', '1 King St, X NSW 2000', 2000), ('BP B', 'Old Rd, Y NSW 2001', 2001), ('BP C', '3 A St, Z NSW 2002', 2002), ('BP C', '9 B St, Z NSW 2002', 2002)], columns=['name', 'addr', 'pc'])
    m = match([live('1', 'BP A', '1 King Street, X NSW 2000'), live('2', 'BP B', '7 New Rd, Y NSW 2001'), live('3', 'BP C', '5 C St, Z NSW 2002')], hist)
    # Two stations called BP C: guessing would show the wrong history.
    assert m == {norm('1 King St, X NSW 2000'): '1', norm('Old Rd, Y NSW 2001'): '2'}


def test_two_live_stations_at_one_address_are_not_matched():
    hist = pd.DataFrame([('BP A', '1 King St, X NSW 2000', 2000)], columns=['name', 'addr', 'pc'])
    assert match([live('1', 'BP A', '1 King St, X NSW 2000'), live('2', 'BP A2', '1 King St, X NSW 2000')], hist) == {}
