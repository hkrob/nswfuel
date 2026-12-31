import type { Place } from '../data/prices';
import { placesOf, searchPlaces } from '../data/prices';
import type { App } from '../app';
import { h, icon, iconBtn } from './dom';

/** Choose where to look: here, a saved place, or a search by suburb or postcode. */
export function openPlaces(app: App) {
  const all = placesOf(app.live?.stations ?? []);
  const list = h('div', { class: 'sheet-list' });
  const input = h('input', { type: 'search', class: 'search-input', placeholder: 'Suburb or postcode', 'aria-label': 'Suburb or postcode', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' });
  const d = h('dialog', { class: 'sheet', 'aria-label': 'Choose a place' },
    h('div', { class: 'sheet-top' }, h('label', { class: 'search' }, icon('search'), input), iconBtn('close', 'Close', () => d.close())), list);
  const pick = (p: Place) => { d.close(); app.setPlace(p); };
  const row = (p: Place) => h('button', { class: 'link-row', onclick: () => pick(p) }, icon('place'), h('span', { class: 'grow' }, p.name), h('span', { class: 'sub' }, p.pc ? String(p.pc) : ''));
  const draw = () => {
    const q = input.value;
    if (q.trim()) {
      const found = searchPlaces(all, q);
      list.replaceChildren(...(found.length ? found.map(row) : [h('p', { class: 'note' }, 'No fuel station there. Try a suburb close by, or a postcode.')]));
    } else {
      list.replaceChildren(
        h('button', { class: 'link-row accent', onclick: () => { d.close(); app.locate(); } }, icon('myLocation'), h('span', { class: 'grow' }, 'Use my location')),
        ...app.settings.places.map(row),
        app.settings.places.length ? '' : h('p', { class: 'note' }, 'Star a place to keep it here.'));
    }
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const [p] = searchPlaces(all, input.value); if (p) pick(p); } });
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  draw();
  d.showModal();
  input.focus();
}
