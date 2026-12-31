export interface LatLon { lat: number; lon: number }

export const SYDNEY = { name: 'Sydney', pc: 2000, lat: -33.8688, lon: 151.2093 };

const rad = (d: number) => (d * Math.PI) / 180;
export function metres(a: LatLon, b: LatLon): number {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6_371_000 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}
export const distanceLabel = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`);
/** NSW and the ACT, roughly. From Hong Kong, "near me" is no use. */
export const inNsw = (p: LatLon) => p.lat > -37.6 && p.lat < -28.1 && p.lon > 140.9 && p.lon < 153.7;
export const directionsUrl = (p: LatLon) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(6)}%2C${p.lon.toFixed(6)}`;

export const AREAS = ['Sydney', 'Central Coast', 'Newcastle & Hunter', 'Illawarra', 'Regional NSW'] as const;
/** The same split as area_of in pipeline/stations.py. */
export function areaOf(pc: number): (typeof AREAS)[number] {
  if ((pc >= 2000 && pc <= 2249) || (pc >= 2555 && pc <= 2574) || (pc >= 2740 && pc <= 2770)) return 'Sydney';
  if (pc >= 2250 && pc <= 2263) return 'Central Coast';
  if (pc >= 2264 && pc <= 2338) return 'Newcastle & Hunter';
  if (pc >= 2500 && pc <= 2534) return 'Illawarra';
  return 'Regional NSW';
}
