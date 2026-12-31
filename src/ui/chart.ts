import type { Holidays, Values } from '../data/history';
import { dayAt, daysBetween, hasGap, niceDay, windowed } from '../data/history';
import { cents } from '../data/prices';
import { h, s } from './dom';

export interface Series { name: string; color: string; values: Values }
export interface ChartOptions { label: string; start: string; series: Series[]; days: number; holidays?: Holidays; height?: number }

function niceStep(range: number): number {
  for (const x of [10, 20, 50, 100, 200, 500, 1000]) if (range / x <= 5) return x;
  return 2000;
}
const monthTick = (d: string, long: boolean) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { timeZone: 'UTC', ...(long ? { year: 'numeric' } : { month: 'short', day: 'numeric' }) });

/** Prices over time: hairline grid, 2px lines, one crosshair that reads out every series, and the same data as a table. */
export function lineChart(o: ChartOptions): HTMLElement {
  const w = windowed(o.start, o.series.map((x) => x.values), o.days);
  const n = w.series[0]?.length ?? 0;
  const all = w.series.flat().filter((x): x is number => x !== null);
  if (!all.length) return h('div', { class: 'chart-empty' }, 'No prices in this period.');
  const long = w.step > 1;
  const end = dayAt(w.start, (n - 1) * w.step);
  // Marks for holidays only where single days can be seen.
  const marks = o.days <= 366 ? (o.holidays ?? []).filter(([d]) => d >= w.start && d <= end) : [];

  const root = h('div', { class: 'chart' });
  const box = h('div', { class: 'plot', tabindex: '0', role: 'img', 'aria-label': `${o.label}. Left and right arrow keys read the prices.` });
  const tip = h('div', { class: 'tip', role: 'status' });
  tip.hidden = true;
  const H = o.height ?? 230, T = 10, B = marks.length ? 34 : 22, L = 38, R = 8;

  let lo = Math.min(...all), hi = Math.max(...all);
  const step = niceStep(Math.max(hi - lo, 20));
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  if (lo === hi) hi += step;
  const y = (p: number) => T + (1 - (p - lo) / (hi - lo)) * (H - T - B);
  let W = 0, x = (_i: number) => 0, at = -1;
  let cross: SVGElement | null = null;
  let dots: SVGElement[] = [];

  function draw() {
    W = box.clientWidth;
    if (!W) return;
    x = (i) => L + (n < 2 ? 0 : i / (n - 1)) * (W - L - R);
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
    for (let p = lo; p <= hi; p += step) {
      const t = s('text', { x: L - 8, y: y(p) + 4, class: 'axis', 'text-anchor': 'end' });
      t.textContent = String(Math.round(p / 10));
      svg.append(s('line', { x1: L, x2: W - R, y1: y(p), y2: y(p), class: 'grid' }), t);
    }
    const ticks = Math.min(n, W < 420 ? 4 : 6);
    const years = o.days > 800;
    const seen = new Set<string>();
    for (let k = 0; k < ticks; k++) {
      const i = Math.round((k + 0.5) * (n - 1) / ticks);
      const text = monthTick(dayAt(w.start, i * w.step), years);
      if (seen.has(text)) continue;
      seen.add(text);
      const t = s('text', { x: x(i), y: H - 4, class: 'axis', 'text-anchor': 'middle' });
      t.textContent = text;
      svg.append(t);
    }
    for (const [d] of marks) {
      const X = x(daysBetween(w.start, d) / w.step);
      svg.append(s('line', { x1: X, x2: X, y1: T, y2: H - B, class: 'hol' }), s('path', { d: `M${X} ${H - B + 3}l4 7h-8z`, class: 'hol-mark' }));
    }
    o.series.forEach((q, k) => {
      let d = '', open = false;
      w.series[k].forEach((p, i) => { if (p === null) open = false; else { d += `${open ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p).toFixed(1)}`; open = true; } });
      // A day alone between two gaps makes no line: it gets a dot.
      w.series[k].forEach((p, i, v) => { if (p !== null && (v[i - 1] ?? null) === null && (v[i + 1] ?? null) === null) svg.append(s('circle', { cx: x(i), cy: y(p), r: 3, class: 'alone', style: `fill:${q.color}` })); });
      svg.append(s('path', { d, class: 'line', style: `stroke:${q.color}` }));
    });
    cross = s('line', { y1: T, y2: H - B, class: 'cross', visibility: 'hidden' });
    dots = o.series.map((q) => s('circle', { r: 4.5, class: 'pt', style: `fill:${q.color}`, visibility: 'hidden' }));
    svg.append(cross, ...dots);
    box.replaceChildren(svg, tip);
    if (at >= 0) show(at);
  }

  function show(i: number) {
    at = Math.max(0, Math.min(n - 1, i));
    const day = dayAt(w.start, at * w.step);
    cross?.setAttribute('visibility', 'visible');
    cross?.setAttribute('x1', String(x(at))); cross?.setAttribute('x2', String(x(at)));
    o.series.forEach((_, k) => {
      const p = w.series[k][at];
      dots[k].setAttribute('visibility', p === null ? 'hidden' : 'visible');
      if (p !== null) { dots[k].setAttribute('cx', String(x(at))); dots[k].setAttribute('cy', String(y(p))); }
    });
    const hol = marks.filter(([d]) => { const g = daysBetween(day, d); return g >= 0 && g < w.step; });
    tip.replaceChildren(
      h('div', { class: 'tip-day' }, long ? `${niceDay(day)}, ${w.step}-day average` : niceDay(day)),
      ...o.series.map((q, k) => ({ q, p: w.series[k][at] })).sort((a, b) => (b.p ?? 0) - (a.p ?? 0)).map(({ q, p }) => h('div', { class: 'tip-row' },
        h('span', { class: 'key', style: `background:${q.color}` }), h('b', null, p === null ? 'no price' : cents(p)), h('span', null, q.name))),
      ...hol.map(([, name]) => h('div', { class: 'tip-hol' }, name)));
    tip.hidden = false;
    const tw = tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(W - tw, x(at) < W / 2 ? x(at) + 12 : x(at) - tw - 12))}px`;
  }
  const hide = () => { at = -1; tip.hidden = true; cross?.setAttribute('visibility', 'hidden'); dots.forEach((d) => d.setAttribute('visibility', 'hidden')); };
  const point = (e: PointerEvent) => show(Math.round((e.clientX - box.getBoundingClientRect().left - L) / Math.max(1, W - L - R) * (n - 1)));
  box.addEventListener('pointermove', point);
  box.addEventListener('pointerdown', point);
  box.addEventListener('pointerleave', hide);
  box.addEventListener('blur', hide);
  box.addEventListener('keydown', (e) => {
    const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (by) { e.preventDefault(); show(at < 0 ? n - 1 : at + by); }
  });
  new ResizeObserver(() => { if (box.clientWidth !== W) draw(); }).observe(box);

  const table = h('details', { class: 'table' }, h('summary', null, 'Show as table'));
  table.addEventListener('toggle', () => {
    if (!table.open || table.children.length > 1) return;
    const every = Math.max(1, Math.ceil(n / 60));
    const rows = [];
    for (let i = n - 1; i >= 0; i -= every) rows.push(h('tr', null, h('th', { scope: 'row' }, niceDay(dayAt(w.start, i * w.step))), ...w.series.map((v) => h('td', null, v[i] === null ? '–' : cents(v[i]!)))));
    table.append(h('div', { class: 'table-scroll' }, h('table', null, h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Day'), ...o.series.map((q) => h('th', { scope: 'col' }, q.name)))), h('tbody', null, ...rows))));
  });
  root.append(box, marks.length ? h('div', { class: 'chart-note' }, h('span', { class: 'tri' }), 'Public holiday') : '',
    hasGap(w.series) ? h('div', { class: 'chart-note' }, "Gap: no data yet. NSW publishes each month's prices the month after.") : '', table);
  return root;
}
