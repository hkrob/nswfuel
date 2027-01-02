import type { App } from '../app';
import { brandsOf, dollars, fillCost, usualDiff, usuallyCheap, usualText } from '../data/cost';
import * as feed from '../data/feed';
import { AREAS, areaOf, directionsUrl, distanceLabel, metres } from '../data/geo';
import type { Averages, Call, Holidays, Values } from '../data/history';
import { dayAt, niceDay, signalText, summary, tally, wasRight } from '../data/history';
import type { Fuel, Row, Sort, Station } from '../data/prices';
import { ageText, cents, current, FUEL_NAMES, FUELS, nearby, OLD_AFTER, sydneyDay, tiers } from '../data/prices';
import { isProtected, protect, protectAfterSave } from '../data/protect';
import type { Theme } from '../data/settings';
import { RADII, samePlace } from '../data/settings';
import { lineChart } from './chart';
import { chips, empty, h, heading, icon, iconBtn, keepFocus, skeleton } from './dom';
import { openFill } from './log';
import { openPlaces } from './places';

const slot = (i: number) => `var(--series-${i + 1})`;
/** The names on NSW price boards. The list itself has them in full. */
const SHORT: Partial<Record<Fuel, string>> = { DL: 'Diesel', PDL: 'Premium Diesel' };
const old = (t: number) => Date.now() - t > OLD_AFTER;

export function fuelSelect(app: App): HTMLElement {
  const sel = h('select', { 'aria-label': 'Fuel' }, ...FUELS.map((f) => h('option', { value: f, selected: f === app.settings.fuel }, FUEL_NAMES[f])));
  sel.addEventListener('change', () => app.set({ fuel: sel.value as Fuel }));
  return h('label', { class: 'pick' }, icon('fuel', 20), h('span', null, SHORT[app.settings.fuel] ?? app.settings.fuel), icon('expand', 20), sel);
}

/** "Updated 12 min ago", in the warning colour once it is over 2 hours. */
export function freshness(app: App): HTMLElement {
  if (!app.live) return h('span', { class: 'fresh' }, app.failed ? 'No prices yet' : 'Loading…');
  const age = Date.now() - app.live.updated;
  const late = age > 2 * 3_600_000;
  return h('span', { class: late ? 'fresh late' : 'fresh' }, `${late ? 'Old prices: updated' : 'Updated'} ${ageText(age)}${app.failed ? ' · offline' : ''}`);
}

function priceRow(app: App, r: Row, tier: string): HTMLElement {
  const x = usualDiff(app.usual[app.settings.fuel], r.s.code, sydneyDay(Date.now()));
  const cheap = usuallyCheap(x);
  return h('button', { class: 'row', onclick: () => app.open(r.s.code) },
    h('span', { class: `price ${tier}` }, cents(r.p)),
    h('span', { class: 'grow' }, h('span', { class: 'name' }, r.s.name), h('span', { class: 'sub' }, [r.s.suburb, r.s.brand === 'Costco' ? 'members only' : '', old(r.t) ? `reported ${ageText(Date.now() - r.t)}` : ''].filter(Boolean).join(' · ')), cheap && h('span', { class: 'sub good' }, `Usually ${Math.round(-x! / 10)} c cheaper`)),
    h('span', { class: 'dist' }, h('b', null, dollars(r.cost)), h('span', { class: 'sub' }, distanceLabel(r.d))));
}

// ---------------------------------------------------------------- Nearby

const SORTS: Record<Sort, { name: string; next: Sort }> = { cost: { name: 'Best value', next: 'price' }, price: { name: 'Lowest price', next: 'distance' }, distance: { name: 'Closest', next: 'cost' } };

export function nearbyTop(app: App): HTMLElement[] {
  const { place, places } = app.settings;
  const saved = places.some((p) => samePlace(p, place));
  return [
    h('div', { class: 'top-bar' }, fuelSelect(app),
      h('button', { class: 'pick grow', 'aria-label': `Place: ${place.name}. Change`, onclick: () => openPlaces(app) }, icon('place', 20), h('span', { class: 'ellipsis' }, place.name), icon('expand', 20)),
      place.pc ? iconBtn(saved ? 'star' : 'starOutline', saved ? `Remove ${place.name} from saved` : `Save ${place.name}`, () => app.togglePlace(place), saved ? 'on' : '') : null,
      iconBtn('gear', 'Settings', () => app.go('settings'))),
  ];
}

export function nearbyList(app: App): HTMLElement[] {
  const { settings: o } = app;
  if (!app.live) return app.failed ? [empty('No prices yet', "Couldn't get the price list. Check your connection.", 'Try again', () => void app.refresh())] : [skeleton()];
  const rows = nearby(app.live.stations, o.fuel, o.place, o.radius, o.sort, Date.now(), o.car);
  const closest = rows.reduce<Row | null>((a, r) => (!a || r.d < a.d ? r : a), null);
  const saves = o.sort === 'cost' && closest ? closest.cost - rows[0].cost : 0;
  const tier = tiers(rows.map((r) => r.p));
  const area = areaOf(o.place.pc || nearest(app.live.stations, o.place)?.pc || 0);
  const sig = signalText(app.signal, area, o.fuel, sydneyDay(Date.now()));
  return [
    sig ? h('button', { class: `signal ${sig.kind}`, onclick: () => app.go('trends') }, h('span', { class: 'signal-icon' }, icon(sig.kind)), h('span', { class: 'grow' }, h('b', null, sig.title), h('span', { class: 'sub' }, sig.body))) : h('span'),
    h('div', { class: 'filters' }, chips('Distance', RADII.map((r) => [r, `${r} km`]), o.radius, (radius) => app.set({ radius })),
      h('button', { class: 'chip sort', onclick: () => app.set({ sort: SORTS[o.sort].next }), 'aria-label': `Sorted by: ${SORTS[o.sort].name}. Change` }, SORTS[o.sort].name)),
    h('div', { class: 'list-meta' }, h('span', null, rows.length === 1 ? '1 station' : `${rows.length} stations`), freshness(app)),
    rows.length ? h('button', { class: 'car-note', onclick: () => app.go('settings') }, `${o.car.litres} L plus the drive${saves >= 1 ? ` · saves ${dollars(saves)} on the closest` : ''} · `, h('b', null, 'Change')) : h('span'),
    ...(rows.length ? rows.slice(0, 60).map((r) => priceRow(app, r, tier(r.p))) : [empty('None here', `No ${FUEL_NAMES[o.fuel]} within ${o.radius} km of ${o.place.name}.`, o.radius < 50 ? 'Look further' : undefined, () => app.set({ radius: RADII[RADII.indexOf(o.radius) + 1] }))]),
    rows.length > 60 ? h('p', { class: 'note' }, 'Showing the first 60.') : h('span'),
  ];
}
function nearest(stations: Station[], from: { lat: number; lon: number }): Station | null {
  let best: Station | null = null, m = Infinity;
  for (const s of stations) { const d = metres(from, s); if (d < m) { m = d; best = s; } }
  return best;
}

// ---------------------------------------------------------------- Station

const ui = { fuel: null as Fuel | null, code: '', days: 183, tDays: 365, by: 'areas' as 'areas' | 'brands' | 'fuels', off: new Set<string>() };

export function stationScreen(app: App, code: string): HTMLElement[] {
  const s = app.live?.stations.find((x) => x.code === code);
  const kept = app.settings.stations.find((x) => x.code === code);
  const name = s?.name ?? kept?.name ?? 'Station';
  const bar = h('div', { class: 'top-bar' }, iconBtn('back', 'Back', () => app.back()), h('span', { class: 'grow' }),
    iconBtn(kept ? 'star' : 'starOutline', kept ? 'Remove from saved' : 'Save this station', () => app.toggleStation({ code, name }), kept ? 'on' : ''));
  if (!s) return [bar, h('h1', { class: 'title' }, name), app.live ? h('p', { class: 'note' }, 'This station has no current prices. It may be closed.') : skeleton(3)];
  if (ui.code !== code) { ui.code = code; ui.fuel = null; }
  const now = Date.now();
  const sells = FUELS.filter((f) => current(s, f, now));
  const fuel = ui.fuel ?? (sells.includes(app.settings.fuel) ? app.settings.fuel : sells[0]);
  const { car } = app.settings;
  const about = h('p', { class: 'note' });
  if (fuel) {
    const off = car.off[s.brand];
    const cost = `${dollars(fillCost(car, s.brand, s.prices[fuel]!.p))} for ${car.litres} L${off ? ` with your ${cents(off)} c discount` : ''}.${s.brand === 'Costco' ? ' Members only.' : ''}`;
    about.textContent = cost;
    void feed.usual(fuel).then((u) => {
      const x = usualDiff(u ?? undefined, code, sydneyDay(now));
      if (u && x !== null) about.textContent = `${cost} ${usualText(x)} (${u.km} km, ${u.days} days to ${niceDay(u.asOf, false)}).`;
    }, () => undefined);
  }
  const chart = h('div', { class: 'chart-slot' }, h('div', { class: 'sk chart-sk' }));
  if (fuel) void Promise.all([feed.stationHistory(code), feed.holidays()]).then(([hist, hol]) => {
    const v = hist?.fuels[fuel];
    const last = hist && v ? v.reduce<number>((a, x, i) => (x === null ? a : i), 0) : 0;
    chart.replaceChildren(v ? lineChart({ label: `${FUEL_NAMES[fuel]} at ${name}`, start: hist.start, series: [{ name: FUEL_NAMES[fuel], color: 'var(--accent)', values: v }], days: ui.days, holidays: hol })
      : h('div', { class: 'chart-empty' }, 'No history for this fuel here yet.'),
      hist && v ? h('p', { class: 'note small' }, `Daily prices to ${niceDay(dayAt(hist.start, last))}.`) : '');
  }, () => chart.replaceChildren(h('div', { class: 'chart-empty' }, "Couldn't load the history. Check your connection.")));
  return [
    bar,
    h('h1', { class: 'title' }, name),
    h('p', { class: 'addr' }, s.address),
    h('div', { class: 'actions' },
      h('a', { class: 'pill-btn', href: directionsUrl(s), target: '_blank', rel: 'noopener' }, icon('directions', 20), 'Directions'),
      h('button', { class: 'pill-btn quiet', onclick: () => openFill(app, s) }, icon('add', 20), 'Log a fill-up')),
    heading('Prices now', freshness(app)),
    sells.length ? h('div', { class: 'tiles' }, ...sells.map((f) => h('button', { class: f === fuel ? 'tile sel' : 'tile', 'aria-pressed': String(f === fuel), onclick: () => { ui.fuel = f; app.draw(); } },
      h('span', { class: 'sub' }, FUEL_NAMES[f]), h('b', null, cents(s.prices[f]!.p)), h('span', { class: 'sub' }, ageText(now - s.prices[f]!.t))))) : h('p', { class: 'note' }, 'No price reported in the last 90 days.'),
    ...(fuel ? [about, heading(`${FUEL_NAMES[fuel]} history`), chips('Period', [[31, '1M'], [183, '6M'], [365, '1Y'], [731, '2Y']], ui.days, (d) => { ui.days = d; app.draw(); }), chart] : []),
  ];
}

// ---------------------------------------------------------------- Trends

const GRADES: Fuel[] = ['E10', 'U91', 'P95', 'P98', 'PDL'];
const LONG = 100_000;

export function trendsScreen(app: App): HTMLElement[] {
  const { fuel } = app.settings;
  const body = h('div', null, h('div', { class: 'sk chart-sk' }));
  const draw = keepFocus(body, (series: { name: string; values: Values }[], start: string, hol: Holidays) => {
    // A colour belongs to its series: hiding one never repaints the others.
    const all = series.map((x, i) => ({ ...x, color: slot(i) }));
    const on = all.filter((x) => !ui.off.has(x.name));
    const lead = on[0] ?? all[0];
    const sum = summary(lead.values);
    body.replaceChildren(
      sum ? h('div', { class: 'stats' },
        h('div', { class: 'stat big' }, h('span', { class: 'sub' }, `${lead.name}, average`), h('b', null, cents(sum.last)), h('span', { class: 'sub' }, sum.week === null ? 'c/L' : `${sum.week > 0 ? '+' : sum.week < 0 ? '−' : ''}${cents(Math.abs(sum.week))} in 7 days`)),
        h('div', { class: 'stat' }, h('span', { class: 'sub' }, '1-year low'), h('b', null, cents(sum.low))),
        h('div', { class: 'stat' }, h('span', { class: 'sub' }, '1-year high'), h('b', null, cents(sum.high)))) : '',
      h('div', { class: 'chips legend', role: 'group', 'aria-label': 'Lines shown' }, ...all.map((x) => {
        const shown = !ui.off.has(x.name);
        return h('button', { class: shown ? 'chip key-chip sel' : 'chip key-chip', 'aria-pressed': String(shown), onclick: () => { if (shown && on.length === 1) return; if (shown) ui.off.add(x.name); else ui.off.delete(x.name); draw(series, start, hol); } },
          h('span', { class: 'key', style: `background:${x.color}` }), x.name);
      })),
      lineChart({ label: 'Average daily prices', start, series: on, days: ui.tDays, holidays: hol, height: 260 }),
      h('p', { class: 'note small' }, `Cents a litre, daily averages to ${niceDay(dayAt(start, lead.values.length - 1))}.`));
  });
  const load = async () => {
    const hol = await feed.holidays();
    if (ui.by === 'fuels') {
      const files = await Promise.all(GRADES.map(feed.averages));
      const have = GRADES.map((f, i) => ({ name: FUEL_NAMES[f], file: files[i] })).filter((x): x is { name: string; file: Averages } => !!x.file?.areas.Sydney);
      if (!have.length) return none();
      return draw(have.map((x) => ({ name: x.name, values: x.file.areas.Sydney })), have[0].file.start, hol);
    }
    const a = await feed.averages(fuel);
    const group = a?.[ui.by] ?? {};
    const names = ui.by === 'areas' ? AREAS.filter((n) => group[n]) : Object.keys(group);
    if (!a || !names.length) return none();
    draw(names.map((name) => ({ name, values: group[name] })), a.start, hol);
  };
  const none = () => body.replaceChildren(empty('No averages', `Too few stations report ${FUEL_NAMES[fuel]}.`));
  load().catch(() => body.replaceChildren(empty('No history yet', "Couldn't load the averages. Check your connection.", 'Try again', () => app.draw())));
  return [
    h('div', { class: 'top-bar' }, h('h1', { class: 'title grow' }, 'Trends'), ui.by === 'fuels' ? '' : fuelSelect(app)) as HTMLElement,
    chips('Period', [[31, '1M'], [183, '6M'], [365, '1Y'], [1826, '5Y'], [LONG, 'All']], ui.tDays, (d) => { ui.tDays = d; app.draw(); }),
    chips('Compare', [['areas', 'Areas'], ['brands', 'Brands in Sydney'], ['fuels', 'Fuels in Sydney']], ui.by, (b) => { ui.by = b as typeof ui.by; ui.off = new Set(); if (b === 'brands') ui.off = new Set(HIDE_FIRST); app.draw(); }),
    body,
    scorecard(app),
  ];
}

const SAID = { up: 'Fill up now', down: 'Wait' } as const;
const signed = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${cents(Math.abs(x))}`;
/** Was the signal right? Only days on which the app showed one. */
function scorecard(app: App): HTMLElement {
  const box = h('div', null);
  void feed.scorecard().then((f) => {
    const calls = (f?.areas.Sydney?.petrol ?? []).filter((c): c is Call => c[1] !== 'flat');
    const tested = app.signal?.areas.Sydney?.petrol?.right;
    const pct = (x: number | null | undefined) => (x ? `${Math.round(x * 100)}%` : '–');
    const line = (kind: 'up' | 'down') => { const t = tally(calls, kind); return h('tr', null, h('th', { scope: 'row' }, SAID[kind]), h('td', null, t.done ? `${t.right} of ${t.done}` : '–'), h('td', null, pct(tested?.[kind]))); };
    const row = (c: Call) => h('tr', null, h('th', { scope: 'row' }, niceDay(c[0], false)), h('td', null, SAID[c[1] as 'up' | 'down']), h('td', null, signed(c[2])), h('td', null, c[3] === null ? '–' : signed(c[3])), h('td', null, c[3] === null ? 'waiting' : wasRight(c) ? '✓ right' : '✗ wrong'));
    const table = (head: string[], rows: HTMLElement[]) => h('div', { class: 'table-scroll score' }, h('table', null, h('thead', null, h('tr', null, ...head.map((x) => h('th', { scope: 'col' }, x)))), h('tbody', null, ...rows)));
    box.replaceChildren(
      heading('Signal scorecard, Sydney petrol'),
      table(['Signal', 'Right so far', 'In tests'], [line('up'), line('down')]),
      calls.length ? table(['Day', 'Signal', 'Expected', 'Real', ''], calls.slice(-10).reverse().map(row)) : h('p', { class: 'note' }, 'No signals shown yet. A result comes 7 days after each one.'),
      h('p', { class: 'note small' }, 'Each day with a signal counts once. Change of the average price in 7 days, in cents a litre. In tests: 2020 to 2026, on past prices.'));
  }, () => undefined);
  return box;
}
/** Eight brand lines at once are a tangle: start with the biggest few. */
const HIDE_FIRST = ['Metro Fuel', 'Shell', 'Speedway', 'Mobil', 'United', 'Budget', 'Pearl Energy', 'Liberty', 'Enhance', 'Caltex'];

// ---------------------------------------------------------------- Saved

export function savedScreen(app: App): HTMLElement[] {
  const o = app.settings, now = Date.now();
  const top = h('div', { class: 'top-bar' }, h('h1', { class: 'title grow' }, 'Saved'), fuelSelect(app));
  if (!o.places.length && !o.stations.length) return [top, empty('Nothing saved', 'Tap the star on a place or a station to keep it here.')];
  if (!app.live) return [top, skeleton(3)];
  const stations = o.stations.map((k) => ({ k, s: app.live!.stations.find((x) => x.code === k.code) }));
  return [
    top,
    h('div', { class: 'list-meta' }, h('span'), freshness(app)),
    ...(o.places.length ? [heading('Places')] : []),
    ...o.places.map((p) => {
      const best = nearby(app.live!.stations, o.fuel, p, o.radius, 'price', now)[0];
      return h('div', { class: 'saved-row' }, h('button', { class: 'row', onclick: () => { app.setPlace(p); app.go('nearby'); } },
        h('span', { class: 'price' }, best ? cents(best.p) : '–'), h('span', { class: 'grow' }, h('span', { class: 'name' }, p.name), h('span', { class: 'sub' }, best ? `Cheapest within ${o.radius} km: ${best.s.name}` : `None within ${o.radius} km`))),
      iconBtn('star', `Remove ${p.name}`, () => app.togglePlace(p), 'on'));
    }),
    ...(stations.length ? [heading('Stations')] : []),
    ...stations.map(({ k, s }) => {
      const x = current(s, o.fuel, now);
      return h('div', { class: 'saved-row' }, h('button', { class: 'row', onclick: () => app.open(k.code) },
        h('span', { class: 'price' }, x ? cents(x.p) : '–'), h('span', { class: 'grow' }, h('span', { class: 'name' }, s?.name ?? k.name), h('span', { class: 'sub' }, x ? [s!.suburb, `reported ${ageText(now - x.t)}`].filter(Boolean).join(' · ') : `No current ${FUEL_NAMES[o.fuel]} price`))),
      iconBtn('star', `Remove ${k.name}`, () => app.toggleStation(k), 'on'));
    }),
  ];
}

// ---------------------------------------------------------------- Settings

export function settingsScreen(app: App): HTMLElement[] {
  return [
    h('div', { class: 'top-bar' }, iconBtn('back', 'Back', () => app.back()), h('h1', { class: 'title grow' }, 'Settings')),
    heading('Theme'),
    chips<Theme>('Theme', [['System', 'Auto'], ['Light', 'Light'], ['Dark', 'Dark'], ['Amoled', 'Black']], app.settings.theme, (theme) => app.set({ theme })),
    app.install ? h('button', { class: 'pill-btn', onclick: () => app.install?.() }, 'Install the app') : h('span'),
    ...carForm(app),
    savedData(),
    heading('The fill-up signal'),
    h('p', { class: 'para' }, 'Sydney petrol jumps every five or six weeks, then falls slowly. The signal reads where the price is in that cycle and estimates the change over the next 7 days. When it expects less than 3 c, it says nothing. Trends has a scorecard of every signal.'),
    h('p', { class: 'para' }, 'It appears only where it did well on past prices. Tested on 2020 to 2026, only Sydney petrol did. Public holidays are marked on the charts but not used: over ten years, prices did not reliably rise before them.'),
    heading('Best value and usually cheap'),
    h('p', { class: 'para' }, 'Best value adds the fuel you burn to get there and back from the place you chose. It takes the road as 1.3 times the straight line.'),
    h('p', { class: 'para' }, 'Usually cheap compares a station with the others within 10 km, day by day, for 90 days. Over the last year, stations 3 c or more below the average were still below it the next month about 9 times in 10.'),
    heading('About the prices'),
    h('p', { class: 'para' }, 'Prices come from NSW FuelCheck and are checked every 30 minutes. A price older than 7 days says so, and one older than 90 days is hidden. Always check the price at the pump.'),
    h('p', { class: 'para' }, 'Data: ', h('a', { href: 'https://data.nsw.gov.au/data/dataset/fuel-check', target: '_blank', rel: 'noopener' }, 'NSW Government, FuelCheck'), ', Creative Commons Attribution Share-Alike. Map: © OpenStreetMap contributors. This app is not made or approved by the NSW Government.'),
    h('p', { class: 'para sub' }, `Version ${__APP_VERSION__}. Your places, car, log and location stay on this device, but OpenStreetMap sees which part of the map you load.`),
  ];
}

/** Is the saved data safe from the browser's own clean-up? */
function savedData(): HTMLElement {
  const box = h('div', null);
  const show = (safe: boolean | null, refused = false) => {
    if (safe === null) return;
    box.replaceChildren(
      heading('Saved data'),
      h('div', { class: 'field' }, h('span', { class: 'grow', role: 'status' }, safe ? 'Protected' : 'Not protected'), safe ? '' : h('button', { class: 'chip sel', onclick: () => void protect().then((ok) => show(ok, !ok)) }, 'Protect')),
      h('p', { class: 'note small' }, safe ? 'The browser will not delete your places, car and log to save space.'
        : refused ? 'The browser said no. Install the app, or allow persistent storage in the browser\'s settings for this site. Then try again.'
          : 'The browser can delete your places, car and log when the device is low on space.'));
  };
  void isProtected().then((safe) => show(safe));
  return box;
}

function carForm(app: App): HTMLElement[] {
  const { car } = app.settings;
  const number = (label: string, unit: string, value: number, min: number, max: number, step: number, onPick: (v: number) => void) => {
    const box = h('input', { type: 'number', inputmode: 'decimal', min, max, step, value, 'aria-label': `${label}, ${unit}` });
    box.addEventListener('change', () => { const v = box.valueAsNumber; const ok = v >= min && v <= max; box.setAttribute('aria-invalid', String(!ok)); if (ok) onPick(v); });
    return h('label', { class: 'field' }, h('span', { class: 'grow' }, label), box, h('span', { class: 'sub unit' }, unit));
  };
  // Read the car again at each change: these fields save without a redraw.
  const save = (x: Partial<typeof car>, redraw: boolean) => { app.set({ car: { ...app.settings.car, ...x } }, redraw); void protectAfterSave(); };
  const brand = h('select', { 'aria-label': 'Brand' }, h('option', { value: '' }, 'Brand'), ...brandsOf(app.live?.stations ?? []).filter((b) => !car.off[b]).map((b) => h('option', { value: b }, b)));
  const cut = h('input', { type: 'number', inputmode: 'decimal', min: 0.1, max: 50, step: 0.1, value: 4, 'aria-label': 'Discount, cents a litre' });
  const add = () => {
    const c = cut.valueAsNumber;
    if (!brand.value) { brand.focus(); return; }
    if (!(c >= 0.1 && c <= 50)) { cut.focus(); return; }
    save({ off: { ...app.settings.car.off, [brand.value]: Math.round(c * 10) } }, true);
  };
  return [
    heading('Your car'),
    number('Usual fill', 'L', car.litres, 5, 200, 1, (litres) => save({ litres }, false)),
    number('Fuel use', 'L/100 km', car.use, 1, 40, 0.1, (use) => save({ use }, false)),
    heading('Your discounts'),
    ...Object.entries(car.off).sort(([a], [b]) => a.localeCompare(b)).map(([b, v]) => h('div', { class: 'field' }, h('span', { class: 'grow' }, b), h('span', null, `${cents(v)} c/L`),
      iconBtn('close', `Remove ${b} discount`, () => { const off = { ...app.settings.car.off }; delete off[b]; save({ off }, true); }))),
    h('div', { class: 'field' }, brand, cut, h('span', { class: 'sub' }, 'c/L'), h('button', { class: 'chip sel', onclick: add }, 'Add')),
  ];
}
