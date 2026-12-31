import type { UsualFile } from './cost';
import { idb } from './kv';
import type { Averages, Holidays, ScorecardFile, SignalFile, StationHistory } from './history';
import type { Fuel, Station } from './prices';
import { parsePrices } from './prices';

const DATA: string = import.meta.env.VITE_DATA ?? 'https://nswfuel-data.robcloud.org';

/** updated: when our copy was made. The app shows this age, not the time of its own request. */
export interface Live { stations: Station[]; updated: number }
const KEY = 'live-v1';

export const savedLive = () => idb.get<Live>(KEY);

export async function fetchLive(): Promise<Live> {
  // no-cache asks "changed?" and gets a short answer when it hasn't.
  const r = await fetch(`${DATA}/live/latest.json`, { cache: 'no-cache', signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const stations = parsePrices(await r.json());
  if (stations.length < 500) throw new Error('The price list is too short');
  const live = { stations, updated: Date.parse(r.headers.get('last-modified') ?? '') || Date.now() };
  void idb.set(KEY, live);
  return live;
}

const kept = new Map<string, Promise<unknown>>();
/** Read once per visit. A file that isn't there is null; a failed request throws, and is tried again next time. */
function once<T>(path: string): Promise<T | null> {
  let p = kept.get(path) as Promise<T | null> | undefined;
  if (!p) {
    p = fetch(`${DATA}/${path}`, { signal: AbortSignal.timeout(15_000) }).then((r) => {
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<T>;
    });
    kept.set(path, p);
    p.catch(() => kept.delete(path));
  }
  return p;
}
export const forgetHistory = () => kept.clear();
export const averages = (f: Fuel) => once<Averages>(`history/avg-${f}.json`);
export const usual = (f: Fuel) => once<UsualFile>(`history/usual-${f}.json`);
export const stationHistory = (code: string) => once<StationHistory>(`history/station/${encodeURIComponent(code)}.json`);
export const holidays = () => once<Holidays>('holidays.json').then((x) => x ?? [], () => [] as Holidays);
export const scorecard = () => once<ScorecardFile>('scorecard.json');
export const signals = () => once<SignalFile>('signal.json').catch(() => null);
