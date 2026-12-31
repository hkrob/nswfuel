import type { Fuel } from './prices';

/** One value a day from start, in tenths of a cent; null where there is no price. */
export type Values = (number | null)[];
export interface Averages { start: string; areas: Record<string, Values>; brands: Record<string, Values> }
export interface StationHistory { start: string; fuels: Partial<Record<Fuel, Values>> }
export type Holidays = [string, string][];
export interface AreaSignal { signal: 'up' | 'down' | 'flat'; change: number; right: { up: number | null; down: number | null }; direction: number }
export interface SignalFile { asOf: string; areas: Record<string, { petrol?: AreaSignal; diesel?: AreaSignal }> }

const DAY = 86_400_000;
export const dayAt = (start: string, i: number) => new Date(Date.parse(`${start}T00:00:00Z`) + i * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const niceDay = (d: string, year = true) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });

/** The last [days] of a series, and joined into steps when there are more points than a phone can show. */
export function windowed(start: string, series: Values[], days: number, maxPoints = 400): { start: string; step: number; series: Values[] } {
  const n = series[0]?.length ?? 0;
  const from = Math.max(0, n - days);
  const step = Math.max(1, Math.ceil((n - from) / maxPoints));
  const out = series.map((v) => {
    const r: Values = [];
    for (let i = from; i < n; i += step) {
      let sum = 0, k = 0;
      for (let j = i; j < Math.min(n, i + step); j++) { const x = v[j]; if (x !== null && x !== undefined) { sum += x; k++; } }
      r.push(k ? Math.round(sum / k) : null);
    }
    return r;
  });
  return { start: dayAt(start, from), step, series: out };
}

/** True when all series together miss 5 points or more in a row, with a price after them. */
export function hasGap(series: Values[]): boolean {
  let run = 0;
  for (let i = 0; i < (series[0]?.length ?? 0); i++) {
    if (series.every((v) => (v[i] ?? null) === null)) run++;
    else if (run >= 5) return true;
    else run = 0;
  }
  return false;
}

/** Latest price, its change over 7 days, and the range of the last year. */
export function summary(v: Values): { last: number; week: number | null; low: number; high: number } | null {
  let i = v.length - 1;
  while (i >= 0 && v[i] === null) i--;
  if (i < 0) return null;
  const last = v[i]!;
  const before = v[i - 7] ?? null;
  const year = v.slice(Math.max(0, i - 364), i + 1).filter((x): x is number => x !== null);
  return { last, week: before === null ? null : last - before, low: Math.min(...year), high: Math.max(...year) };
}

const GROUP: Partial<Record<Fuel, 'petrol' | 'diesel'>> = { E10: 'petrol', U91: 'petrol', P95: 'petrol', P98: 'petrol', DL: 'diesel', PDL: 'diesel' };
export interface SignalText { kind: 'up' | 'down'; title: string; body: string }
/** What to tell the driver, or null when there is no tested signal here or it is more than 2 days old.
 * Null for 'flat' too: it means "no idea", not "no change". On past prices, the price then stayed within 3 c only 29% of the time. */
export function signalText(f: SignalFile | null, area: string, fuel: Fuel, today: string): SignalText | null {
  const g = GROUP[fuel];
  const s = g && f?.areas[area]?.[g];
  if (!f || !s || s.signal === 'flat' || daysBetween(f.asOf, today) > 2) return null;
  const c = Math.round(Math.abs(s.change) / 10);
  const right = s.right[s.signal];
  const proof = right ? ` Past calls like this were right ${Math.round(right * 100)}% of the time.` : '';
  if (s.signal === 'up') return { kind: 'up', title: 'Fill up now', body: `${area} ${g} will probably rise about ${c} c in the next 7 days.${proof}` };
  return { kind: 'down', title: 'Wait if you can', body: `${area} ${g} will probably fall about ${c} c in the next 7 days.${proof}` };
}

/** [day, signal, expected change, real change after 7 days or null]. */
export type Call = [string, 'up' | 'down' | 'flat', number, number | null];
export interface ScorecardFile { areas: Record<string, { petrol?: Call[]; diesel?: Call[] }> }
export const wasRight = ([, kind, , real]: Call) => real !== null && (kind === 'up' ? real > 0 : real < 0);
/** How many finished calls of one kind there are, and how many were right. The same rule as backtest in pipeline/signal_model.py. */
export function tally(calls: Call[], kind: 'up' | 'down'): { done: number; right: number } {
  const done = calls.filter((c) => c[1] === kind && c[3] !== null);
  return { done: done.length, right: done.filter(wasRight).length };
}
