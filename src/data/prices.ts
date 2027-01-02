import type { Car } from './cost';
import { CAR, fillCost } from './cost';
import type { LatLon } from './geo';
import { metres } from './geo';

export const FUELS = ['E10', 'U91', 'P95', 'P98', 'DL', 'PDL', 'LPG', 'E85', 'B20'] as const;
export type Fuel = (typeof FUELS)[number];
export const FUEL_NAMES: Record<Fuel, string> = {
  E10: 'E10', U91: 'Unleaded 91', P95: 'Premium 95', P98: 'Premium 98', DL: 'Diesel', PDL: 'Premium Diesel', LPG: 'LPG', E85: 'E85', B20: 'Biodiesel 20',
};

/** p: tenths of a cent a litre. t: when the station last reported it. */
export interface Price { p: number; t: number }
export interface Station extends LatLon { code: string; name: string; brand: string; address: string; suburb: string; pc: number; prices: Partial<Record<Fuel, Price>> }
export interface Place extends LatLon { name: string; pc: number }
/** cost: dollars for a fill, with the drive. */
export interface Row { s: Station; p: number; t: number; d: number; cost: number }
export type Sort = 'cost' | 'price' | 'distance';

const DAY = 86_400_000;
/** Some listed prices are years old. After this long, a price is not shown as a price at all. */
export const HIDE_AFTER = 90 * DAY;
/** From here on, a row says how old its price is. */
export const OLD_AFTER = 7 * DAY;

interface Body {
  stations: { brand: string; code: string; name: string; address: string; location: { latitude: number; longitude: number } }[];
  prices: { stationcode: string; fueltype: string; price: number; lastupdated: string }[];
}

const offsets = new Map<string, number>();
const sydney = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' });
/** "31/12/2026 10:22:05" on a Sydney clock, whatever clock the phone keeps. */
export function sydneyTime(s: string): number {
  const [, d, m, y, time] = /^(\d\d)\/(\d\d)\/(\d{4}) (\d\d:\d\d:\d\d)$/.exec(s) ?? [];
  if (!y) return NaN;
  const day = `${y}-${m}-${d}`;
  let off = offsets.get(day);
  if (off === undefined) {
    const noon = Date.parse(`${day}T00:00:00Z`);
    const p = Object.fromEntries(sydney.formatToParts(noon).map((x) => [x.type, x.value]));
    off = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:00:00Z`) - noon;
    offsets.set(day, off);
  }
  return Date.parse(`${day}T${time}Z`) - off;
}
/** Today's date in Sydney, as 2026-12-31. */
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }); // Slow to make, quick to use.
export const sydneyDay = (t: number) => dayFormat.format(t);

export const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s\-'(])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase()).replace(/\bMc([a-z])/g, (_, c: string) => `Mc${c.toUpperCase()}`);

/** "METRO ROZELLE" reads as "Metro Rozelle", "BP WEST HOXTON" as "BP West Hoxton". Names in mixed case stay as they are. */
export const stationName = (s: string) => (s !== s.toUpperCase() ? s : s.split(' ').map((w) => (w.replace(/[^A-Z]/g, '').length > 3 ? titleCase(w) : w)).join(' ')).trim();

function suburbOf(address: string): [string, number] {
  const m = /([^,]*?)\s*,?\s+(?:NSW|ACT)\s+(\d{4})\s*$/i.exec(address);
  if (!m) return ['', Number(/\b(\d{4})\s*$/.exec(address)?.[1] ?? 0)];
  // No comma before the suburb means that street words are in it too.
  return [/\d/.test(m[1]) || !address.includes(',') ? '' : titleCase(m[1].trim()), Number(m[2])];
}

export function parsePrices(body: Body): Station[] {
  const by = new Map<string, Station>();
  for (const s of body.stations) {
    const [suburb, pc] = suburbOf(s.address);
    if (!s.location?.latitude || !s.location.longitude) continue;
    by.set(s.code, { code: s.code, name: stationName(s.name), brand: s.brand, address: s.address, suburb, pc, lat: s.location.latitude, lon: s.location.longitude, prices: {} });
  }
  for (const x of body.prices) {
    const s = by.get(x.stationcode);
    const p = Math.round(x.price * 10);
    const t = sydneyTime(x.lastupdated);
    // EV chargers are in the same list. A price outside 20 c to 500 c is a typing error.
    if (!s || !(FUELS as readonly string[]).includes(x.fueltype) || !(p >= 200 && p <= 5000) || Number.isNaN(t)) continue;
    s.prices[x.fueltype as Fuel] = { p, t };
  }
  return [...by.values()].filter((s) => Object.keys(s.prices).length > 0);
}

export function current(s: Station | undefined, fuel: Fuel, now: number): Price | null {
  const x = s?.prices[fuel];
  return x && now - x.t <= HIDE_AFTER ? x : null;
}

export function nearby(stations: Station[], fuel: Fuel, from: LatLon, km: number, sort: Sort, now: number, car: Car = CAR): Row[] {
  const rows: Row[] = [];
  const box = km / 111 / 0.8; // A cheap first cut: NSW lies between 28 and 38 degrees south.
  for (const s of stations) {
    if (Math.abs(s.lat - from.lat) > box || Math.abs(s.lon - from.lon) > box) continue;
    const x = current(s, fuel, now);
    if (!x) continue;
    const d = metres(from, s);
    if (d <= km * 1000) rows.push({ s, p: x.p, t: x.t, d, cost: fillCost(car, s.brand, x.p, d) });
  }
  if (sort === 'cost') return rows.sort((a, b) => a.cost - b.cost || a.d - b.d);
  return rows.sort(sort === 'price' ? (a, b) => a.p - b.p || a.d - b.d : (a, b) => a.d - b.d || a.p - b.p);
}

/** The suburbs that have a station, each at the middle of its stations. */
export function placesOf(stations: Station[]): Place[] {
  const by = new Map<string, { name: string; pc: number; lat: number; lon: number; n: number }>();
  for (const s of stations) {
    if (!s.suburb) continue;
    const k = `${s.suburb}|${s.pc}`;
    const x = by.get(k) ?? { name: s.suburb, pc: s.pc, lat: 0, lon: 0, n: 0 };
    x.lat += s.lat; x.lon += s.lon; x.n++;
    by.set(k, x);
  }
  return [...by.values()].map((x) => ({ name: x.name, pc: x.pc, lat: x.lat / x.n, lon: x.lon / x.n })).sort((a, b) => a.name.localeCompare(b.name));
}

export function searchPlaces(places: Place[], q: string, max = 12): Place[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  if (/^\d+$/.test(s)) return places.filter((p) => String(p.pc).startsWith(s)).slice(0, max);
  const starts = places.filter((p) => p.name.toLowerCase().startsWith(s));
  return [...starts, ...places.filter((p) => !p.name.toLowerCase().startsWith(s) && p.name.toLowerCase().includes(` ${s}`))].slice(0, max);
}

/** Where a price sits among the prices around it: the cheapest quarter, the dearest quarter, or between. */
export function tiers(prices: number[]): (p: number) => 'low' | 'mid' | 'high' {
  const v = [...prices].sort((a, b) => a - b);
  const low = v[Math.floor((v.length - 1) * 0.25)], high = v[Math.ceil((v.length - 1) * 0.75)];
  return (p) => (v.length < 3 || low === high ? 'mid' : p <= low ? 'low' : p >= high ? 'high' : 'mid');
}

export const cents = (p: number) => (p / 10).toFixed(1);

export function ageText(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return h === 1 ? '1 hour ago' : `${h} hours ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? '1 day ago' : `${d} days ago`;
}
