import type { App } from '../app';
import * as feed from '../data/feed';
import type { Fill } from '../data/fills';
import { cleanFill, fromCsv, nearNow, nearThen, putFill, readPrice, saved, spent, toCsv, totals } from '../data/fills';
import { distanceLabel, metres } from '../data/geo';
import { dollars } from '../data/cost';
import { niceDay } from '../data/history';
import type { Fuel, Station } from '../data/prices';
import { cents, current, FUEL_NAMES, FUELS, sydneyDay } from '../data/prices';
import { empty, h, heading, icon, iconBtn } from './dom';

const today = () => sydneyDay(Date.now());

function sheet(label: string, ...children: HTMLElement[]): HTMLDialogElement {
  const d = h('dialog', { class: 'sheet', 'aria-label': label }, ...children);
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}

/** Which station? Recent ones and the closest first, or a search by name or suburb. */
export function pickStation(app: App) {
  const all = app.live?.stations ?? [];
  const list = h('div', { class: 'sheet-list' });
  const input = h('input', { type: 'search', class: 'search-input', placeholder: 'Station or suburb', 'aria-label': 'Station or suburb', autocomplete: 'off', spellcheck: 'false' });
  const from = app.settings.place;
  const recent = [...new Set([...app.fills.map((f) => f.code), ...app.settings.stations.map((s) => s.code)])].slice(0, 5);
  const row = (s: Station) => h('button', { class: 'link-row', onclick: () => { d.close(); openFill(app, s); } }, icon('fuel'), h('span', { class: 'grow' }, s.name, h('span', { class: 'sub block' }, s.suburb)), h('span', { class: 'sub' }, distanceLabel(metres(from, s))));
  const close = [...all].sort((a, b) => metres(from, a) - metres(from, b));
  const draw = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const found = words.length ? close.filter((s) => { const t = `${s.name} ${s.suburb}`.toLowerCase(); return words.every((w) => t.includes(w)); }).slice(0, 30)
      : [...recent.map((c) => all.find((s) => s.code === c)).filter((s): s is Station => !!s), ...close.filter((s) => !recent.includes(s.code)).slice(0, 15)];
    list.replaceChildren(...(found.length ? found.map(row) : [h('p', { class: 'note' }, all.length ? 'No station with that name.' : 'The station list is not loaded yet.')]));
  };
  input.addEventListener('input', draw);
  const d = sheet('Choose a station', h('div', { class: 'sheet-top' }, h('label', { class: 'search' }, icon('search'), input), iconBtn('close', 'Close', () => d.close())), list);
  draw();
  input.focus();
}

/** The form, for a new fill-up at a station or to change one. */
export function openFill(app: App, at: Pick<Station, 'code' | 'name'>, old?: Fill) {
  const s = app.live?.stations.find((x) => x.code === at.code);
  const now = Date.now();
  const sells = FUELS.filter((f) => f === old?.fuel || current(s, f, now));
  const start = old?.fuel ?? (sells.includes(app.settings.fuel) ? app.settings.fuel : sells[0] ?? app.settings.fuel);
  const fuel = h('select', { 'aria-label': 'Fuel', class: 'wide' }, ...(sells.length ? sells : FUELS).map((f) => h('option', { value: f, selected: f === start }, FUEL_NAMES[f])));
  const day = h('input', { type: 'date', 'aria-label': 'Date', max: today(), min: '2016-08-01', value: old?.day ?? today(), class: 'wide' });
  const litres = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': 'Litres', value: old ? String(old.litres) : '', autocomplete: 'off' });
  const price = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': 'Price, cents a litre', value: old ? cents(old.price) : '', autocomplete: 'off' });
  const total = h('p', { class: 'note', role: 'status' });
  let typed = !!old;
  const read = () => cleanFill({ id: old?.id, day: day.value, code: at.code, name: at.name, fuel: fuel.value as Fuel, litres: Number(litres.value.trim().replace(',', '.')), price: readPrice(price.value) ?? NaN, near: old && old.day === day.value && old.fuel === fuel.value ? old.near : null });
  const guess = () => {
    if (typed) return;
    const x = day.value === today() ? current(s, fuel.value as Fuel, now) : null;
    price.value = x ? cents(x.p - (app.settings.car.off[s!.brand] ?? 0)) : '';
  };
  const show = () => { const f = read(); total.textContent = f ? `Total ${dollars(spent(f))}` : 'Price: cents (188.5) or dollars (1.885) a litre, after any discount.'; };
  price.addEventListener('input', () => { typed = true; show(); });
  litres.addEventListener('input', show);
  for (const x of [day, litres, price]) x.addEventListener('input', () => x.removeAttribute('aria-invalid'));
  for (const x of [fuel, day]) x.addEventListener('change', () => { guess(); show(); });
  const mark = (x: HTMLElement, bad: boolean) => { x.setAttribute('aria-invalid', String(bad)); return bad; };
  const save = () => {
    const f = read();
    const l = Number(litres.value.trim().replace(',', '.'));
    const wrong = [mark(day, !day.value || day.value > today()) && day, mark(litres, !(l > 0 && l <= 1000)) && litres, mark(price, readPrice(price.value) === null) && price].find(Boolean);
    if (wrong || !f) { (wrong || price).focus(); return; }
    d.close();
    app.setFills(putFill(app.fills, f));
    app.go('log');
  };
  const field = (label: string, x: HTMLElement, unit = '') => h('label', { class: 'field' }, h('span', { class: 'grow' }, label), x, h('span', { class: 'sub unit' }, unit));
  const form = h('form', { class: 'sheet-list', novalidate: true },
    field('Fuel', fuel), field('Date', day), field('Litres', litres, 'L'), field('Price', price, 'c/L'), total,
    h('div', { class: 'field' }, h('button', { class: 'pill-btn flat', type: 'submit' }, 'Save'),
      old && h('button', { class: 'chip', type: 'button', onclick: () => { d.close(); const before = app.fills; app.setFills(before.filter((x) => x.id !== old.id)); app.say('Fill-up deleted', 'Undo', () => app.setFills(before)); } }, 'Delete')));
  form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  const d = sheet(old ? 'Change fill-up' : 'Log a fill-up', h('div', { class: 'sheet-top' }, h('h2', { class: 'sheet-title grow' }, at.name), iconBtn('close', 'Close', () => d.close())), form);
  guess(); show();
  litres.focus();
}

const tried = new Set<string>();
/** Looks up the average nearby for fill-ups that have none yet. An earlier day can take until NSW publishes its month. */
async function compare(app: App) {
  const stations = app.live?.stations;
  if (!stations) return;
  for (const f of app.fills.filter((x) => x.near === null)) {
    const key = `${f.id}|${f.day}|${f.fuel}`;
    if (tried.has(key)) continue;
    tried.add(key);
    const near = f.day === today() ? nearNow(stations, f.code, f.fuel, Date.now()) : await nearThen(stations, f, feed.stationHistory).catch(() => { tried.delete(key); return null; });
    // Read the list again: it can have changed while we waited.
    const same = app.fills.find((x) => x.id === f.id && x.day === f.day && x.fuel === f.fuel);
    if (near !== null && same) app.setFills(putFill(app.fills, { ...same, near }));
  }
}

async function exportFile(app: App) {
  const name = `nswfuel-log-${today()}.csv`;
  const file = new File([toCsv(app.fills)], name, { type: 'text/csv' });
  // An installed app on an iPhone can't download: there the share sheet saves the file.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
function importFile(app: App) {
  const pick = h('input', { type: 'file', accept: '.csv,text/csv' });
  pick.addEventListener('change', async () => {
    const r = pick.files?.[0] ? fromCsv(await pick.files[0].text(), app.fills) : null;
    if (!r) { app.say('This is not a log file from this app'); return; }
    if (r.added) app.setFills(r.fills);
    app.say(`${r.added} added${r.bad ? `, ${r.bad} lines not readable` : r.added ? '' : ': you had them all'}`);
  });
  pick.click();
}

export function logScreen(app: App): HTMLElement[] {
  const add = h('button', { class: 'pick', onclick: () => pickStation(app) }, icon('add', 20), 'Add');
  const top = h('div', { class: 'top-bar' }, h('h1', { class: 'title grow' }, 'Log'), add);
  const restore = h('button', { class: 'chip', onclick: () => importFile(app) }, 'Import a backup');
  if (!app.fills.length) return [top, empty('No fill-ups yet', 'Log what you paid, and see what you saved against the stations nearby.', 'Log a fill-up', () => pickStation(app)), h('div', { class: 'chips center' }, restore)];
  void compare(app);
  const t = totals(app.fills);
  return [
    top,
    h('div', { class: 'stats' },
      h('div', { class: 'stat big' }, h('span', { class: 'sub' }, t.saved !== null && t.saved < 0 ? 'Paid more than nearby' : 'Saved against nearby'), h('b', null, t.saved === null ? '–' : dollars(Math.abs(t.saved))), h('span', { class: 'sub' }, `${t.known} of ${app.fills.length} compared`)),
      h('div', { class: 'stat' }, h('span', { class: 'sub' }, 'Spent'), h('b', null, dollars(t.cost))),
      h('div', { class: 'stat' }, h('span', { class: 'sub' }, 'Average'), h('b', null, cents(t.price)))),
    heading('Fill-ups'),
    ...app.fills.map((f) => {
      const x = saved(f);
      return h('button', { class: 'row', 'aria-label': `${f.name}, ${niceDay(f.day)}. Change`, onclick: () => openFill(app, f, f) },
        h('span', { class: 'price' }, cents(f.price)),
        h('span', { class: 'grow' }, h('span', { class: 'name' }, f.name), h('span', { class: 'sub' }, `${niceDay(f.day)} · ${f.fuel} · ${f.litres} L`)),
        h('span', { class: 'dist' }, h('b', null, dollars(spent(f))), h('span', { class: x !== null && x > 0 ? 'sub good' : 'sub' }, x === null ? 'not compared' : x >= 0 ? `${dollars(x)} saved` : `${dollars(-x)} over`)));
    }),
    h('p', { class: 'note small' }, 'Compared with the average of the 15 closest stations within 10 km on the same day. For an earlier day, this can wait until NSW publishes the prices of that month.'),
    h('div', { class: 'chips' }, h('button', { class: 'chip', onclick: () => void exportFile(app) }, 'Export a backup'), restore),
  ];
}
