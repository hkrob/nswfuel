import datetime as dt
import pandas as pd
import pytest
from parse import read_month

HEAD = ['ServiceStationName', 'Address', 'Suburb', 'Postcode', 'Brand', 'FuelCode', 'PriceUpdatedDate', 'Price']
A = ['Metro A', '1 High Road, ASHFIELD NSW 2131', 'ASHFIELD', 2131, 'Metro Fuel']


def xlsx(path, rows):
    pd.DataFrame(rows).to_excel(path, header=False, index=False)
    return path


def test_header_on_row_one_with_real_dates(tmp_path):
    d = read_month(xlsx(tmp_path / 'a.xlsx', [HEAD, A + ['U91', dt.datetime(2024, 3, 5, 6, 0), 189.9]]), '2024-03')
    assert list(d.columns) == ['name', 'addr', 'pc', 'brand', 'fuel', 't', 'p']
    assert d.iloc[0].to_dict() == {'name': 'Metro A', 'addr': A[1], 'pc': 2131, 'brand': 'Metro Fuel', 'fuel': 'U91', 't': pd.Timestamp(2024, 3, 5, 6), 'p': 1899}


def test_title_rows_above_and_blank_cells_repeat(tmp_path):
    n = [None] * 5
    d = read_month(xlsx(tmp_path / 'a.xlsx', [['Price History'] + [None] * 7, [None] * 8, HEAD,
                   A + ['E10', '1/06/2019 12:04:30 AM', 109.9], n + ['P98', '12/06/2019 1:00:00 PM', 128.9]]), '2019-06')
    assert d['name'].tolist() == ['Metro A', 'Metro A']
    assert d['t'].tolist() == [pd.Timestamp(2019, 6, 1, 0, 4, 30), pd.Timestamp(2019, 6, 12, 13)]


def test_fueltype_header(tmp_path):
    head = [('FuelType' if c == 'FuelCode' else c) for c in HEAD]
    assert len(read_month(xlsx(tmp_path / 'a.xlsx', [head, A + ['E10', dt.datetime(2016, 8, 2), 105.9]]), '2016-08')) == 1


def test_csv_with_the_wrong_extension(tmp_path):
    f = tmp_path / 'a.xlsx'
    f.write_text('\ufeff' + ','.join(HEAD) + '\nMetro A,"1 High Road, ASHFIELD NSW 2131",ASHFIELD,2131,Metro Fuel,U91,2025-01-05 07:00:00,189.9\n', encoding='utf-8')
    assert read_month(f, '2025-01')['t'].iloc[0] == pd.Timestamp(2025, 1, 5, 7)


def test_ambiguous_text_dates_follow_the_month_of_the_file(tmp_path):
    f = xlsx(tmp_path / 'a.xlsx', [HEAD, A + ['U91', '03/05/2024 06:00', 189.9]])
    assert read_month(f, '2024-05')['t'].iloc[0] == pd.Timestamp(2024, 5, 3, 6)
    assert read_month(f, '2024-03')['t'].iloc[0] == pd.Timestamp(2024, 3, 5, 6)


def test_a_second_month_in_the_file_is_kept(tmp_path):
    d = read_month(xlsx(tmp_path / 'a.xlsx', [HEAD, A + ['U91', dt.datetime(2022, 5, 2), 189.9], A + ['U91', dt.datetime(2022, 6, 20), 199.9]]), '2022-05')
    assert d['t'].dt.month.tolist() == [5, 6]


def test_ev_and_impossible_prices_are_dropped(tmp_path):
    t = dt.datetime(2026, 9, 2)
    d = read_month(xlsx(tmp_path / 'a.xlsx', [HEAD, A + ['EV', t, 55], A + ['U91', t, 9999], A + ['U91', t, 0], A + ['LPG', t, 99.9]]), '2026-09')
    assert d['fuel'].tolist() == ['LPG']


def test_a_file_without_a_header_is_an_error(tmp_path):
    with pytest.raises(ValueError, match='no header'):
        read_month(xlsx(tmp_path / 'a.xlsx', [['x', 'y']]), '2024-03')
