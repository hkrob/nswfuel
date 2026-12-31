import { describe, expect, it } from 'vitest';
import { brandsOf, CAR, cleanCar, fillCost, usualDiff, usuallyCheap, usualText } from '../src/data/cost';
import { nearby, parsePrices } from '../src/data/prices';
import { clean } from '../src/data/settings';

describe('fillCost', () => {
  it('is litres times price', () => expect(fillCost(CAR, 'BP', 2000)).toBeCloseTo(80));
  it('adds the drive there and back', () => expect(fillCost(CAR, 'BP', 2000, 10_000)).toBeCloseTo(80 + 26 * 0.08 * 2));
  it('takes off the discount of that brand only', () => {
    const car = { ...CAR, off: { BP: 40 } };
    expect(fillCost(car, 'BP', 2000)).toBeCloseTo(78.4);
    expect(fillCost(car, 'Shell', 2000)).toBeCloseTo(80);
  });
});

describe('best value', () => {
  const now = Date.parse('2026-12-31T00:00:00Z');
  const st = (code: string, brand: string, lat: number) => ({ brand, code, name: code, address: '1 A St, X NSW 2000', location: { latitude: lat, longitude: 151 } });
  const pr = (stationcode: string, price: number) => ({ stationcode, fueltype: 'U91', price, lastupdated: '30/12/2026 08:00:00' });
  const list = parsePrices({ stations: [st('close', 'BP', -33.801), st('far', 'Shell', -33.86)], prices: [pr('close', 190), pr('far', 189)] });
  const order = (sort: 'cost' | 'price', car = CAR) => nearby(list, 'U91', { lat: -33.8, lon: 151 }, 10, sort, now, car).map((r) => r.s.code);
  it('does not drive 7 km to save 1 c', () => { expect(order('price')).toEqual(['far', 'close']); expect(order('cost')).toEqual(['close', 'far']); });
  it('does for a good discount', () => expect(order('cost', { ...CAR, off: { Shell: 100 } })).toEqual(['far', 'close']));
  it('offers only brands with enough stations', () => { expect(brandsOf(list, 1)).toEqual(['BP', 'Shell']); expect(brandsOf(list, 2)).toEqual([]); });
});

it('repairs a saved car, and moves old settings to best value', () => {
  expect(cleanCar({ litres: 0, use: NaN, off: { BP: 40, X: -5, Y: 'a' as never } })).toEqual({ litres: 40, use: 8, off: { BP: 40 } });
  expect(clean({ sort: 'price' }).sort).toBe('cost');
  expect(clean({ sort: 'distance' }).sort).toBe('distance');
  expect(clean({ sort: 'price', car: CAR }).sort).toBe('price');
});

it('says how a station usually compares', () => {
  const f = { asOf: '2026-11-30', days: 90, km: 10, stations: { a: -62, b: 5, c: 41 } };
  expect(['a', 'b', 'c'].map((k) => usualText(usualDiff(f, k, '2026-12-31')!))).toEqual(['Usually 6 c below the average nearby', 'Usually close to the average nearby', 'Usually 4 c above the average nearby']);
  expect(usualDiff(f, 'zz', '2026-12-31')).toBeNull();
  expect(usualDiff(f, 'a', '2027-03-01')).toBeNull();
  expect([usuallyCheap(-62), usuallyCheap(-29), usuallyCheap(null)]).toEqual([true, false, false]);
});
