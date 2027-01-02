import type { LatLon } from './geo';
import { metres } from './geo';
import type { StationHistory } from './history';
import { daysBetween } from './history';
import type { Fuel, Station } from './prices';
import { current, FUELS } from './prices';

/** One fill-up. price: what you paid, in tenths of a cent a litre. near: the average nearby that day, null until known. */
export interface Fill { id: string; day: string; code: string; name: string; fuel: Fuel; litres: number; price: number; near: number | null }

const KEY = 'nf.fills';
const OTHERS = 15, KM = 10, MIN_OTHERS = 3;
const isDay = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d);
const isPrice = (p: unknown): p is number => typeof p === 'number' && p >= 200 && p <= 5000;

export function cleanFill(x: Partial<Fill> | null | undefined): Fill | null {
  if (!x || !isDay(x.day) || typeof x.code !== 'string' || !x.code || !FUELS.some((f) => f === x.fuel) || !(typeof x.litres === 'number' && x.litres > 0 && x.litres <= 1000) || !isPrice(x.price)) return null;
  return { id: typeof x.id === 'string' && x.id ? x.id : crypto.randomUUID(), day: x.day, code: x.code, name: String(x.name ?? 'Station'), fuel: x.fuel!, litres: x.litres, price: x.price, near: isPrice(x.near) ? x.near : null };
}
const newest = (f: Fill[]) => [...f].sort((a, b) => b.day.localeCompare(a.day));
export function loadFills(): Fill[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? newest(v.map(cleanFill).filter((f): f is Fill => !!f)) : []; } catch { return []; }
}
/** False when the browser would not store it: the screen must say so. */
export function saveFills(f: Fill[]): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(f)); return true; } catch { return false; }
}
export const putFill = (all: Fill[], f: Fill) => newest([...all.filter((x) => x.id !== f.id), f]);

/** "188.5" is cents, "1.885" is what the receipt says: dollars. Tenths of a cent, or null. */
export function readPrice(text: string): number | null {
  const v = Number(text.trim().replace(',', '.').replace(/^\$/, ''));
  const p = Math.round(v < 10 ? v * 1000 : v * 10);
  return text.trim() && isPrice(p) ? p : null;
}

export const spent = (f: Fill) => (f.price * f.litres) / 1000;
/** Dollars saved against the average nearby; less than zero when you paid more. */
export const saved = (f: Fill) => (f.near === null ? null : ((f.near - f.price) * f.litres) / 1000);
export function totals(all: Fill[]) {
  const known = all.filter((f) => f.near !== null);
  const litres = all.reduce((a, f) => a + f.litres, 0), cost = all.reduce((a, f) => a + spent(f), 0);
  return { saved: known.length ? known.reduce((a, f) => a + saved(f)!, 0) : null, known: known.length, litres, cost, price: litres ? (cost / litres) * 1000 : 0 };
}

/** The closest stations around one station, itself left out. */
export function others(stations: Station[], code: string): Station[] {
  const at: (LatLon & { code: string }) | undefined = stations.find((s) => s.code === code);
  if (!at) return [];
  return stations.filter((s) => s.code !== code).map((s) => ({ s, d: metres(at, s) })).filter((x) => x.d <= KM * 1000).sort((a, b) => a.d - b.d).map((x) => x.s);
}
const mean = (v: (number | null | undefined)[]): number | null => {
  const x = v.filter((p): p is number => p !== null && p !== undefined).slice(0, OTHERS);
  return x.length >= MIN_OTHERS ? Math.round(x.reduce((a, b) => a + b, 0) / x.length) : null;
};
/** From the live list: for a fill-up today. */
export const nearNow = (stations: Station[], code: string, fuel: Fuel, now: number) => mean(others(stations, code).map((s) => current(s, fuel, now)?.p));
/** From the history files: for an earlier day. Null while that day is not in them yet. */
export async function nearThen(stations: Station[], f: Pick<Fill, 'code' | 'fuel' | 'day'>, get: (code: string) => Promise<StationHistory | null>): Promise<number | null> {
  const now = others(stations, f.code).filter((s) => s.prices[f.fuel]).slice(0, OTHERS);
  const files = await Promise.all(now.map((s) => get(s.code)));
  return mean(files.map((h) => h?.fuels[f.fuel]?.[daysBetween(h.start, f.day)]));
}

// One file for both jobs: a backup that the app can read back, and a table for a spreadsheet.
const HEAD = ['date', 'station_code', 'station', 'fuel', 'litres', 'cents_per_litre', 'nearby_average'];
// A name that starts like a formula would run as one in a spreadsheet.
const cell = (x: string | number) => { const t = typeof x === 'string' && /^[=+\-@\t\r]/.test(x) ? `'${x}` : String(x); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export const toCsv = (all: Fill[]) => `${[HEAD, ...all.map((f) => [f.day, f.code, f.name, f.fuel, f.litres, f.price / 10, f.near === null ? '' : f.near / 10])].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;

function rows(text: string): string[][] {
  const out: string[][] = [[]];
  for (const m of text.replace(/^\uFEFF/, '').matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    out[out.length - 1].push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]);
    if (m[3] !== ',') { if (m.index + m[0].length >= text.length) break; out.push([]); }
  }
  return out.filter((r) => r.some((c) => c));
}
/** Adds what is not there yet. bad: lines that could not be read. Null: not a file from this app. */
export function fromCsv(text: string, all: Fill[]): { fills: Fill[]; added: number; bad: number } | null {
  const [head, ...body] = rows(text);
  const at = HEAD.map((k) => head?.indexOf(k) ?? -1);
  if (at.slice(0, 6).some((i) => i < 0)) return null;
  const same = (f: Fill) => [f.day, f.code, f.fuel, f.litres, f.price].join('|');
  const have = new Set(all.map(same));
  const fills = [...all];
  let bad = 0;
  for (const r of body) {
    const [day, code, name, fuel, litres, price, near] = at.map((i) => r[i] ?? '');
    const f = cleanFill({ day, code, name: name.replace(/^'(?=[=+\-@])/, ''), fuel: fuel as Fuel, litres: Number(litres), price: Math.round(Number(price) * 10), near: near ? Math.round(Number(near) * 10) : null });
    if (!f) bad++;
    else if (!have.has(same(f))) { have.add(same(f)); fills.push(f); }
  }
  return { fills: newest(fills), added: fills.length - all.length, bad };
}
