import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Fill } from '../src/data/fills';
import { cleanFill, fromCsv, loadFills, nearNow, nearThen, putFill, readPrice, saved, saveFills, toCsv, totals } from '../src/data/fills';
import { parsePrices } from '../src/data/prices';

const fill = (o: Partial<Fill> = {}): Fill => ({ id: 'a', day: '2026-12-31', code: '1', name: 'BP X', fuel: 'U91', litres: 40, price: 1900, near: 2000, ...o });
const now = Date.parse('2026-12-31T00:00:00Z');
const list = parsePrices({
  stations: ['1', '2', '3', '4', '9'].map((code, i) => ({ brand: 'BP', code, name: code, address: '1 A St, X NSW 2000', location: { latitude: code === '9' ? -35 : -33.8 - i / 1000, longitude: 151 } })),
  prices: [['1', 150], ['2', 190], ['3', 200], ['4', 210], ['9', 100]].map(([c, price]) => ({ stationcode: c as string, fueltype: 'U91', price: price as number, lastupdated: '30/12/2026 08:00:00' })),
});
afterEach(() => vi.unstubAllGlobals());

it('reads cents and dollars', () => {
  expect(['188.5', '1.885', '$1.885', '1,885', ' 188.5 '].map(readPrice)).toEqual([1885, 1885, 1885, 1885, 1885]);
  expect(['', 'abc', '0', '-5', '15', '900'].map(readPrice)).toEqual([null, null, null, null, null, null]);
});

it('adds up savings only where there is a comparison', () => {
  expect(saved(fill())).toBeCloseTo(4);
  expect(saved(fill({ near: null }))).toBeNull();
  const t = totals([fill(), fill({ near: 1850 }), fill({ near: null })]);
  expect(t).toMatchObject({ known: 2, litres: 120 }); expect(t.saved).toBeCloseTo(2); expect(t.cost).toBeCloseTo(228); expect(t.price).toBeCloseTo(1900);
  expect(totals([]).saved).toBeNull();
});

describe('the average nearby', () => {
  it('leaves out the station itself and far ones', () => expect(nearNow(list, '1', 'U91', now)).toBe(2000));
  it('needs three others', () => { expect(nearNow(list.slice(0, 3), '1', 'U91', now)).toBeNull(); expect(nearNow(list, 'closed', 'U91', now)).toBeNull(); });
  it('takes an earlier day from the history, and waits when that day is missing', async () => {
    const get = async (code: string) => ({ start: '2026-11-01', fuels: { U91: code === '2' ? [1800, null] : [1830, null] } });
    expect(await nearThen(list, fill({ day: '2026-11-01' }), get)).toBe(1820);
    for (const day of ['2026-11-02', '2026-11-20', '2026-10-01']) expect(await nearThen(list, fill({ day }), get)).toBeNull();
  });
});

describe('storage', () => {
  it('drops broken entries and keeps the newest first', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
    saveFills([fill({ day: '2026-01-01' }), fill({ id: 'b' }), { ...fill(), litres: NaN }]);
    expect(loadFills().map((f) => f.id)).toEqual(['b', 'a']);
    kept.set('nf.fills', '{broken'); expect(loadFills()).toEqual([]);
  });
  it('says when it could not store', () => { vi.stubGlobal('localStorage', { setItem: () => { throw new Error('full'); } }); expect(saveFills([])).toBe(false); });
  it('refuses impossible values', () => {
    for (const o of [{ day: '2026-02-31' }, { day: '31/12/2026' }, { litres: 0 }, { price: 50 }, { fuel: 'EV' as never }, { code: '' }]) expect(cleanFill(fill(o))).toBeNull();
  });
  it('replaces an entry on edit', () => expect(putFill([fill()], fill({ litres: 10 }))).toEqual([fill({ litres: 10 })]));
});

describe('backup file', () => {
  const all = [fill({ name: 'Joe\'s "Best", Fuel' }), fill({ id: 'b', day: '2026-11-01', name: '=1+1', near: null, litres: 12.34 })];
  it('comes back as it was', () => {
    const r = fromCsv(toCsv(all), [])!;
    expect(r).toMatchObject({ added: 2, bad: 0 });
    expect(r.fills.map(({ id: _, ...f }) => f)).toEqual(all.map(({ id: _, ...f }) => f));
    expect(toCsv(all)).toContain("'=1+1");
  });
  it('adds nothing twice, counts bad lines, and refuses another file', () => {
    expect(fromCsv(toCsv(all), all)!.added).toBe(0);
    expect(fromCsv(`${toCsv(all)}31/12/2026,1,X,U91,40,190,\r\n`, all)).toMatchObject({ added: 0, bad: 1 });
    expect(fromCsv('a,b\n1,2', [])).toBeNull(); expect(fromCsv('', [])).toBeNull();
  });
});
