import 'leaflet/dist/leaflet.css'; // first, so our own styles win
import './styles.css';
import { registerSW } from 'virtual:pwa-register';
import type { App, Tab } from './app';
import * as feed from './data/feed';
import { loadFills, saveFills } from './data/fills';
import type { LatLon } from './data/geo';
import { inNsw, metres } from './data/geo';
import { loadSettings, samePlace, saveSettings } from './data/settings';
import { protectAfterSave } from './data/protect';
import type { IconName } from './ui/dom';
import { h, icon, keepFocus } from './ui/dom';
import { logScreen } from './ui/log';
import { FuelMap } from './ui/map';
import { nearbyList, nearbyTop, savedScreen, settingsScreen, stationScreen, trendsScreen } from './ui/screens';

const TABS: [Tab, string, IconName][] = [['nearby', 'Nearby', 'fuel'], ['trends', 'Trends', 'chart'], ['log', 'Log', 'log'], ['saved', 'Saved', 'star']];
const REFRESH = 5 * 60_000;

// ---------------------------------------------------------------- Shell

const root = document.getElementById('app')!;
const nav = h('nav', { 'aria-label': 'Sections' });
const mapBox = h('div', { class: 'map-box' });
const top = h('div', { class: 'near-top' });
const list = h('div', { class: 'near-list scroll' });
const near = h('div', { class: 'view near' }, top, mapBox, list);
const page = h('div', { class: 'view scroll' });
const snack = h('div', { class: 'snack-slot', 'aria-live': 'polite' });
const main = h('main', null, near, page);
root.append(h('div', { class: 'frame' }, main, snack, nav));
/** Room for the map beside everything else: then a station opens next to it, not over it. The same width as in styles.css. */
const roomy = matchMedia('(min-width: 700px)');

let map: FuelMap | null = null;
let shown = '';
let moved: LatLon | null = null;
const here = h('button', { class: 'pill-btn here-btn', onclick: () => { if (moved) app.setPlace({ name: 'Map area', pc: 0, ...moved }); } }, 'Search here');
const locateBtn = h('button', { class: 'locate', 'aria-label': 'Use my location', title: 'Use my location', onclick: () => app.locate() }, icon('myLocation'));
here.hidden = true;

let snackTimer: number | undefined;
function say(text: string, action?: string, onAction?: () => void) {
  clearTimeout(snackTimer);
  snack.replaceChildren(h('div', { class: 'snack' }, h('span', { class: 'grow' }, text), action && h('button', { onclick: () => { snack.replaceChildren(); onAction?.(); } }, action)));
  if (!action) snackTimer = window.setTimeout(() => snack.replaceChildren(), 5000);
}

// ---------------------------------------------------------------- Where we are: in the address, so Back works

const route = () => location.hash.replace(/^#\/?/, '') || 'nearby';
const onStation = () => /^station\/(.+)$/.exec(route())?.[1];
let steps = 0;
const goTo = (r: string) => { if (route() !== r) { steps++; location.hash = `/${r}`; } };

const app: App = {
  settings: loadSettings(),
  live: null,
  failed: false,
  signal: null,
  usual: {},
  fills: loadFills(),
  setFills(f) {
    const more = f.length > app.fills.length;
    app.fills = f;
    if (!saveFills(f)) say('Could not store the log on this device');
    else if (more) void protectAfterSave();
    app.draw();
  },
  say: (...a) => say(...a),
  install: null,
  set(s, redraw = true) { app.settings = { ...app.settings, ...s }; saveSettings(app.settings); if (redraw) app.draw(); },
  setPlace(place) { moved = null; list.scrollTop = listTop = 0; app.set({ place }); },
  togglePlace(p) {
    const has = app.settings.places.some((x) => samePlace(x, p));
    app.set({ places: has ? app.settings.places.filter((x) => !samePlace(x, p)) : [...app.settings.places, p] });
    if (has) say(`Removed ${p.name}`, 'Undo', () => app.togglePlace(p));
    else void protectAfterSave();
  },
  toggleStation(s) {
    const has = app.settings.stations.some((x) => x.code === s.code);
    app.set({ stations: has ? app.settings.stations.filter((x) => x.code !== s.code) : [...app.settings.stations, s] });
    if (has) say(`Removed ${s.name}`, 'Undo', () => app.toggleStation(s));
    else void protectAfterSave();
  },
  locate() {
    if (!navigator.geolocation) { say("This browser can't find your location"); return; }
    navigator.geolocation.getCurrentPosition((g) => {
      const p = { lat: g.coords.latitude, lon: g.coords.longitude };
      if (!inNsw(p)) say('You are outside NSW. Choose a suburb instead.');
      else app.setPlace({ name: 'My location', pc: 0, ...p });
    }, (e) => say(e.code === e.PERMISSION_DENIED ? 'Location is off for this app. Choose a suburb instead.' : "Couldn't find your location"), { enableHighAccuracy: true, maximumAge: 60_000, timeout: 15_000 });
  },
  async refresh() {
    try { app.live = await feed.fetchLive(); app.failed = false; } catch { app.failed = true; }
    app.draw();
  },
  go(t) { goTo(t); },
  open(code) { goTo(`station/${code}`); },
  back() { if (steps > 0) { steps--; history.back(); } else goTo('nearby'); },
  draw: () => draw(),
};

// ---------------------------------------------------------------- Draw

const dark = matchMedia('(prefers-color-scheme: dark)');
const BG = { light: '#F3F4F7', dark: '#0F1013', amoled: '#000000' };
function applyTheme() {
  const m = app.settings.theme;
  const t = (m === 'System' ? dark.matches : m !== 'Light') ? (m === 'Dark' ? 'dark' : 'amoled') : 'light';
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BG[t]);
}

/** Kept by hand: a hidden list forgets where it was scrolled to. */
let listTop = 0;
list.addEventListener('scroll', () => { if (!near.hidden) listTop = list.scrollTop; }, { passive: true });

const draw = keepFocus(root, () => {
  applyTheme();
  const r = route(), code = onStation();
  const tab: Tab = code ? 'nearby' : (['trends', 'log', 'saved', 'settings'] as const).find((t) => t === r) ?? 'nearby';
  nav.replaceChildren(...TABS.map(([t, name, i]) => h('button', { class: t === tab && !code ? 'nav-item sel' : 'nav-item', 'aria-current': t === tab && !code ? 'page' : undefined, onclick: () => goTo(t) }, h('span', { class: 'nav-pill' }, icon(i)), name)));
  const { fuel } = app.settings;
  if (!app.usual[fuel]) void feed.usual(fuel).then((u) => { if (u && !app.usual[fuel]) { app.usual[fuel] = u; if (route() === 'nearby') app.draw(); } }, () => undefined);
  const isNear = tab === 'nearby' && !code;
  const beside = !!code && roomy.matches;
  main.classList.toggle('beside', beside);
  near.hidden = !isNear && !beside;
  page.hidden = isNear;
  if (isNear) {
    top.replaceChildren(...nearbyTop(app));
    list.replaceChildren(...nearbyList(app));
  } else {
    page.replaceChildren(...(code ? stationScreen(app, code) : tab === 'trends' ? trendsScreen(app) : tab === 'log' ? logScreen(app) : tab === 'saved' ? savedScreen(app) : settingsScreen(app)));
  }
  if (isNear || beside) drawMap(code);
  if (shown !== r) { shown = r; page.scrollTop = 0; if (isNear) list.scrollTop = listTop; }
});

let mapTurn = 0;
/** After the list is on screen: the pins take longest, and a tap must show its result at once. */
function drawMap(code?: string) {
  const turn = ++mapTurn;
  requestAnimationFrame(() => setTimeout(() => {
    if (turn !== mapTurn || near.hidden) return;
    if (!map) {
      map = new FuelMap(app.settings.place, (s) => app.open(s.code), (c) => { moved = c; here.hidden = metres(c, app.settings.place) < app.settings.radius * 500; });
      mapBox.append(map.el, here, locateBtn);
    }
    map.attached();
    map.update(app.live?.stations ?? [], app.settings.fuel, app.settings.place, app.settings.radius);
    map.select(app.live?.stations.find((s) => s.code === code) ?? null);
    here.hidden = !moved || metres(moved, app.settings.place) < app.settings.radius * 500;
  }));
}

// ---------------------------------------------------------------- Life cycle

addEventListener('hashchange', () => draw());
addEventListener('online', () => void app.refresh());
dark.addEventListener('change', () => draw());
roomy.addEventListener('change', () => draw());
new ResizeObserver(() => map?.attached()).observe(mapBox);

let tried = 0;
async function tick() {
  if (document.visibilityState !== 'visible' || Date.now() - tried < REFRESH) return;
  tried = Date.now();
  await app.refresh();
}
document.addEventListener('visibilitychange', () => void tick());
setInterval(() => void tick(), 60_000);

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  app.install = () => { app.install = null; void (e as Event & { prompt(): Promise<void> }).prompt(); draw(); };
});
// An installed app is one that Chrome will protect: a good moment, once something is saved.
addEventListener('appinstalled', () => { if (app.settings.places.length || app.settings.stations.length || app.fills.length) void protectAfterSave(); });

if ('serviceWorker' in navigator) {
  const update = registerSW({
    onNeedRefresh() { say('A new version is ready', 'Update', () => { void update(true); setTimeout(() => location.reload(), 4000); }); },
    onRegisteredSW(_u, reg) { if (reg) setInterval(() => reg.update().catch(() => undefined), 3 * 3_600_000); },
  });
}

draw();
// The saved prices first: they are on screen before the network answers.
void feed.savedLive().then((l) => { if (l && !app.live) { app.live = l; draw(); } });
void tick();
void feed.signals().then((s) => { app.signal = s; if (s && route() === 'nearby') draw(); });
