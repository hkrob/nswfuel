import L from 'leaflet';
import type { LatLon } from '../data/geo';
import type { Fuel, Station } from '../data/prices';
import { cents, current, tiers } from '../data/prices';

const PIN = { w: 50, h: 26 };
const MAX_DOTS = 400;

/** Prices on a map: the cheapest get a label, the others a dot, so labels never cover each other. */
export class FuelMap {
  readonly el = document.createElement('div');
  private map: L.Map;
  private pins = L.layerGroup();
  private canvas = L.canvas({ padding: 0.2 });
  private you: L.CircleMarker;
  private stations: Station[] = [];
  private fuel: Fuel = 'U91';
  private at: LatLon | null = null;
  private radius = 0;
  /** Only a move by the user counts: the map also moves itself, to show a new place. */
  private byUser = false;
  private drawn = false;
  private open = '';

  constructor(from: LatLon, private onOpen: (s: Station) => void, private onMoved: (c: LatLon) => void) {
    this.el.className = 'fuelmap';
    this.map = L.map(this.el, { zoomControl: false, center: [from.lat, from.lon], zoom: 12, minZoom: 5, maxZoom: 18, zoomSnap: 0.5, renderer: this.canvas });
    this.map.attributionControl.setPrefix(false).setPosition('bottomleft');
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, crossOrigin: 'anonymous', attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(this.map);
    this.pins.addTo(this.map);
    this.you = L.circleMarker([from.lat, from.lon], { radius: 8, weight: 3, color: '#fff', fillOpacity: 1, className: 'here', interactive: false }).addTo(this.map);
    this.map.on('dragstart', () => { this.byUser = true; });
    this.map.on('moveend', () => {
      this.redraw();
      const c = this.map.getCenter();
      if (this.byUser) this.onMoved({ lat: c.lat, lon: c.lng });
    });
  }

  attached() { this.map.invalidateSize({ pan: false }); }

  update(stations: Station[], fuel: Fuel, at: LatLon, km: number) {
    const moved = !this.at || this.at.lat !== at.lat || this.at.lon !== at.lon || this.radius !== km;
    this.stations = stations; this.fuel = fuel; this.at = at; this.radius = km;
    this.you.setLatLng([at.lat, at.lon]).setStyle({ fillColor: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() });
    this.drawn = false;
    if (moved && this.map.getSize().x) {
      this.byUser = false;
      this.map.fitBounds(L.latLng(at.lat, at.lon).toBounds(km * 2000), { animate: false });
    }
    if (!this.drawn) this.redraw(); // The move above has drawn them already.

  }

  /** Marks the station whose page is open beside the map, and brings it into view. Empty: none. */
  select(s: Station | null) {
    if (this.open === (s?.code ?? '')) return;
    this.open = s?.code ?? '';
    this.byUser = false;
    if (s && this.map.getSize().x && !this.map.getBounds().pad(-0.1).contains([s.lat, s.lon])) this.map.panTo([s.lat, s.lon], { animate: false });
    this.redraw();
  }

  private redraw() {
    this.drawn = true;
    const now = Date.now();
    const b = this.map.getBounds().pad(0.05);
    const seen = this.stations.filter((s) => b.contains([s.lat, s.lon])).map((s) => ({ s, x: current(s, this.fuel, now) })).filter((r) => r.x).map((r) => ({ s: r.s, p: r.x!.p })).sort((a, c) => a.p - c.p);
    const tier = tiers(seen.map((r) => r.p));
    const boxes: L.Point[] = [];
    this.pins.clearLayers();
    // The open station first: it always gets its label.
    const chosen = seen.filter((r) => r.s.code === this.open);
    for (const { s, p } of [...chosen, ...seen.filter((r) => r.s.code !== this.open).slice(0, MAX_DOTS)]) {
      const q = this.map.latLngToContainerPoint([s.lat, s.lon]);
      if (boxes.length < 60 && !boxes.some((o) => Math.abs(o.x - q.x) < PIN.w + 4 && Math.abs(o.y - q.y) < PIN.h + 4)) {
        boxes.push(q);
        L.marker([s.lat, s.lon], {
          icon: L.divIcon({ className: `pin ${tier(p)}${s.code === this.open ? ' open' : ''}`, html: `<span>${cents(p)}</span>`, iconSize: [PIN.w, PIN.h], iconAnchor: [PIN.w / 2, PIN.h] }), title: s.name, alt: `${s.name}, ${cents(p)}`, riseOnHover: true,
        }).on('click', () => this.onOpen(s)).addTo(this.pins);
      } else {
        L.circleMarker([s.lat, s.lon], { radius: 5, weight: 1.5, color: '#fff', fillColor: '#7b808a', fillOpacity: 1 }).on('click', () => this.onOpen(s)).addTo(this.pins);
      }
    }
  }
}
