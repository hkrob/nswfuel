import { expect, it } from 'vitest';
import type { SignalFile } from '../src/data/history';
import type { Call } from '../src/data/history';
import { hasGap, signalText, summary, tally, windowed } from '../src/data/history';
import { clean } from '../src/data/settings';

const file = (signal: 'up' | 'down' | 'flat', change: number): SignalFile => ({ asOf: '2026-12-30', areas: { Sydney: { petrol: { signal, change, right: { up: 0.82, down: 0.93 }, direction: 0.86 } } } });

it('says what to do and how often it was right', () => {
  expect(signalText(file('up', 84), 'Sydney', 'U91', '2026-12-31')).toEqual({ kind: 'up', title: 'Fill up now', body: 'Sydney petrol will probably rise about 8 c in the next 7 days. Past calls like this were right 82% of the time.' });
  expect(signalText(file('down', -60), 'Sydney', 'E10', '2026-12-31')!.title).toBe('Wait if you can');
  expect(signalText(file('flat', 5), 'Sydney', 'P98', '2026-12-31')).toBeNull();
});
it('says nothing without a tested or recent signal', () => {
  expect(signalText(file('up', 84), 'Sydney', 'U91', '2027-01-02')).toBeNull();
  expect(signalText(file('up', 84), 'Illawarra', 'U91', '2026-12-31')).toBeNull();
  expect(signalText(file('up', 84), 'Sydney', 'PDL', '2026-12-31')).toBeNull();
  expect(signalText(file('up', 84), 'Sydney', 'LPG', '2026-12-31')).toBeNull();
  expect(signalText(null, 'Sydney', 'U91', '2026-12-31')).toBeNull();
});
it('cuts and joins long series, and keeps gaps', () => {
  expect(windowed('2026-01-01', [[1, 2, 3, 4]], 2)).toEqual({ start: '2026-01-03', step: 1, series: [[3, 4]] });
  expect(windowed('2026-01-01', [[1, 3, null, null, 8]], 10, 3)).toEqual({ start: '2026-01-01', step: 2, series: [[2, null, 8]] });
});
it('sums up a series', () => {
  expect(summary([100, 90, null, 95, 96, 97, 98, 99, 110, null])).toEqual({ last: 110, week: 20, low: 90, high: 110 });
  expect(summary([null])).toBeNull();
});
it('survives damaged settings', () => {
  expect(clean({ fuel: 'X' as never, place: { name: 'a' } as never, places: 'no' as never })).toMatchObject({ fuel: 'U91', place: { name: 'Sydney' }, places: [], stations: [] });
});

it('counts finished calls only, each against its own direction', () => {
  const calls: Call[] = [['2027-01-05', 'up', 40, 12], ['2027-01-06', 'up', 40, 0], ['2027-01-07', 'up', 40, null], ['2027-01-08', 'down', -40, -5], ['2027-01-09', 'flat', 3, 90]];
  expect(tally(calls, 'up')).toEqual({ done: 2, right: 1 });
  expect(tally(calls, 'down')).toEqual({ done: 1, right: 1 });
});

it('sees a gap only when every series misses it and a price follows', () => {
  const gap = [1, null, null, null, null, null, 2];
  expect(hasGap([gap, gap])).toBe(true);
  expect(hasGap([gap, [1, 1, 1, 1, 1, 1, 1]])).toBe(false);
  expect(hasGap([[1, null, null, null, null, null]])).toBe(false);
  expect(hasGap([])).toBe(false);
});
