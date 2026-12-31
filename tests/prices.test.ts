import { describe, expect, it } from 'vitest';
import { areaOf, inNsw } from '../src/data/geo';
import { ageText, current, nearby, parsePrices, placesOf, searchPlaces, sydneyDay, stationName, sydneyTime, tiers, titleCase } from '../src/data/prices';

const now = Date.parse('2026-12-31T00:00:00Z');
const st = (code: string, address: string, lat = -33.8, lon = 151) => ({ brand: 'BP', code, name: `BP ${code}`, address, location: { latitude: lat, longitude: lon } });
const pr = (stationcode: string, fueltype: string, price: number, lastupdated = '30/12/2026 08:00:00') => ({ stationcode, fueltype, price, lastupdated });

describe('parsePrices', () => {
  it('reads stations, suburbs and prices, without EV chargers', () => {
    const r = parsePrices({ stations: [st('1', '2 Rawson Road, UMINA BEACH NSW 2257'), st('2', '1 X St, Y NSW 2000')], prices: [pr('1', 'U91', 189.9), pr('1', 'EV', 60), pr('2', 'EV', 55)] });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ code: '1', suburb: 'Umina Beach', pc: 2257, prices: { U91: { p: 1899 } } });
  });
  it('drops impossible prices and prices without a station', () => {
    expect(parsePrices({ stations: [st('1', 'A, B NSW 2000')], prices: [pr('1', 'U91', 0), pr('1', 'E10', 999.9), pr('9', 'U91', 180)] })).toEqual([]);
  });
});

it('reads times on a Sydney clock, summer and winter', () => {
  expect(sydneyTime('31/12/2026 10:22:05')).toBe(Date.parse('2026-12-30T23:22:05Z'));
  expect(sydneyTime('01/07/2026 10:00:00')).toBe(Date.parse('2026-07-01T00:00:00Z'));
  expect(sydneyTime('soon')).toBeNaN();
  expect(sydneyDay(Date.parse('2026-12-31T13:30:00Z'))).toBe('2027-01-01');
});

describe('nearby', () => {
  const list = parsePrices({
    stations: [st('near', '1 A St, X NSW 2000', -33.80), st('far', '1 B St, X NSW 2000', -33.83), st('stale', '1 C St, X NSW 2000', -33.80), st('away', '1 D St, X NSW 2000', -34.5)],
    prices: [pr('near', 'U91', 199.9), pr('far', 'U91', 189.9), pr('stale', 'U91', 99.9, '01/06/2022 08:00:00'), pr('away', 'U91', 150)],
  });
  const codes = (sort: 'price' | 'distance') => nearby(list, 'U91', { lat: -33.8, lon: 151 }, 10, sort, now).map((r) => r.s.code);
  it('puts the cheapest first, and never a price from years ago', () => expect(codes('price')).toEqual(['far', 'near']));
  it('can sort by distance', () => expect(codes('distance')).toEqual(['near', 'far']));
  it('is empty for a fuel nobody sells', () => expect(nearby(list, 'E85', { lat: -33.8, lon: 151 }, 10, 'price', now)).toEqual([]));
  it('has no current price for a closed or unknown station', () => {
    expect(current(list.find((s) => s.code === 'stale'), 'U91', now)).toBeNull();
    expect(current(undefined, 'U91', now)).toBeNull();
  });
});

it('finds places by name, later word and postcode', () => {
  const p = placesOf(parsePrices({ stations: [st('1', '1 A, NORTH PARRAMATTA NSW 2151'), st('2', '1 B, PARRAMATTA NSW 2150'), st('3', '1 C, PARRAMATTA NSW 2150', -33.9)], prices: ['1', '2', '3'].map((c) => pr(c, 'U91', 180)) }));
  expect(searchPlaces(p, 'parra').map((x) => x.name)).toEqual(['Parramatta', 'North Parramatta']);
  expect(searchPlaces(p, '2151')).toHaveLength(1);
  expect(p.find((x) => x.name === 'Parramatta')!.lat).toBeCloseTo(-33.85);
  expect(searchPlaces(p, ' ')).toEqual([]);
});

it('small helpers', () => {
  expect(['METRO ROZELLE', 'BP WEST HOXTON', 'U-Go Rozelle'].map(stationName)).toEqual(['Metro Rozelle', 'BP West Hoxton', 'U-Go Rozelle']);
  expect(titleCase("MCGRATHS HILL")).toBe('McGraths Hill');
  expect([ageText(30_000), ageText(12 * 60_000), ageText(3_600_000), ageText(50 * 3_600_000)]).toEqual(['just now', '12 min ago', '1 hour ago', '2 days ago']);
  const t = tiers([1800, 1850, 1900, 1950, 2000]);
  expect([t(1800), t(1900), t(2000)]).toEqual(['low', 'mid', 'high']);
  expect(tiers([1800, 1800, 1800])(1800)).toBe('mid');
  expect(areaOf(2150)).toBe('Sydney'); expect(areaOf(2830)).toBe('Regional NSW');
  expect(inNsw({ lat: 22.3, lon: 114.2 })).toBe(false); expect(inNsw({ lat: -33.8, lon: 151 })).toBe(true);
});
