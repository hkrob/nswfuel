import type { Fuel, Station } from './prices';

/** litres: a usual fill. use: litres per 100 km. off: discount per brand, in tenths of a cent a litre. */
export interface Car { litres: number; use: number; off: Record<string, number> }
export const CAR: Car = { litres: 40, use: 8, off: {} };
/** Roads are longer than the straight line that we measure: about 1.3 times, in towns. */
const ROAD = 1.3;

const within = (x: unknown, min: number, max: number, other: number) => (typeof x === 'number' && x >= min && x <= max ? x : other);
export function cleanCar(c: Partial<Car> | undefined): Car {
  const off = c?.off && typeof c.off === 'object' ? Object.entries(c.off).filter(([, v]) => within(v, 1, 500, 0) > 0) : [];
  return { litres: within(c?.litres, 5, 200, CAR.litres), use: within(c?.use, 1, 40, CAR.use), off: Object.fromEntries(off) };
}

/** Dollars for a fill at pump price p, less the brand's discount, with the fuel to drive [m] metres there and back. */
export function fillCost(car: Car, brand: string, p: number, m = 0): number {
  const drive = (2 * ROAD * m) / 1000 * (car.use / 100);
  return ((p - (car.off[brand] ?? 0)) * (car.litres + drive)) / 1000;
}
export const dollars = (x: number) => `$${x.toFixed(2)}`;

/** The brands worth offering in a list: at least [min] stations that sell fuel. */
export function brandsOf(stations: Station[], min = 10): string[] {
  const n = new Map<string, number>();
  for (const s of stations) n.set(s.brand, (n.get(s.brand) ?? 0) + 1);
  return [...n].filter(([b, k]) => k >= min && b !== 'Independent').map(([b]) => b).sort((a, b) => a.localeCompare(b));
}

/** diff: tenths of a cent, against the other stations within km over the last days. */
export interface UsualFile { asOf: string; days: number; km: number; stations: Record<string, number> }
export type UsualFiles = Partial<Record<Fuel, UsualFile>>;
/** From 3 c, a station that was cheap for 90 days stayed below average the next month 9 times in 10. */
const CLEAR = 30;
/** Null when there is no score, or it is too old to mean anything. */
export function usualDiff(f: UsualFile | undefined, code: string, today: string): number | null {
  const x = f?.stations[code];
  return !f || x === undefined || Date.parse(today) - Date.parse(f.asOf) > 60 * 86_400_000 ? null : x;
}
export const usuallyCheap = (x: number | null) => x !== null && x <= -CLEAR;
export function usualText(x: number): string {
  const c = Math.round(Math.abs(x) / 10);
  return Math.abs(x) < CLEAR ? 'Usually close to the average nearby' : `Usually ${c} c ${x < 0 ? 'below' : 'above'} the average nearby`;
}
