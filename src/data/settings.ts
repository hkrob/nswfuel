import type { Car } from './cost';
import { cleanCar } from './cost';
import { SYDNEY } from './geo';
import type { Fuel, Place, Sort } from './prices';
import { FUELS } from './prices';

export type Theme = 'System' | 'Light' | 'Dark' | 'Amoled';
export const RADII = [2, 5, 10, 25, 50];
export interface SavedStation { code: string; name: string }
export interface Settings { theme: Theme; fuel: Fuel; radius: number; sort: Sort; place: Place; places: Place[]; stations: SavedStation[]; car: Car }

const KEY = 'nf.settings';
const isPlace = (p: unknown): p is Place => !!p && typeof (p as Place).name === 'string' && Number.isFinite((p as Place).lat) && Number.isFinite((p as Place).lon);

export function clean(s: Partial<Settings>): Settings {
  return {
    theme: (['System', 'Light', 'Dark', 'Amoled'] as const).find((t) => t === s.theme) ?? 'System',
    fuel: FUELS.find((f) => f === s.fuel) ?? 'U91',
    radius: RADII.find((r) => r === s.radius) ?? 5,
    // Settings from before version 1.1 have no car: 'price' was the default then, not a choice.
    sort: s.sort === 'distance' ? 'distance' : s.sort === 'price' && s.car ? 'price' : 'cost',
    place: isPlace(s.place) ? s.place : SYDNEY,
    places: Array.isArray(s.places) ? s.places.filter(isPlace) : [],
    stations: Array.isArray(s.stations) ? s.stations.filter((x) => x && typeof x.code === 'string') : [],
    car: cleanCar(s.car),
  };
}
export function loadSettings(): Settings {
  try { return clean(JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}); } catch { return clean({}); }
}
export function saveSettings(s: Settings) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode or full */ } }
export const samePlace = (a: Place, b: Place) => a.name === b.name && a.pc === b.pc;
