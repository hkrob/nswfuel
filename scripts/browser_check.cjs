/**
 * Drives the production build with its production headers (dist/_headers, which vite preview ignores).
 *   npm run build && node scripts/browser_check.cjs DATA_DIR OUT_DIR
 * DATA_DIR stands in for the data host: live/latest.json, history/, signal.json, holidays.json (pipeline/build.py --local).
 */
const { chromium } = require('playwright');
const fs = require('fs'), http = require('http'), path = require('path'), assert = require('assert');
const [data, out] = process.argv.slice(2);
const dist = path.join(__dirname, '..', 'dist');
const csp = /Content-Security-Policy: (.*)/.exec(fs.readFileSync(`${dist}/_headers`, 'utf8'))[1];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream', 'content-security-policy': csp });
  r.end(fs.readFileSync(f));
});
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(new Date());
const SIGNAL = { asOf: today, areas: { Sydney: { petrol: { signal: 'up', change: 84, right: { up: 0.82, down: 0.93 }, direction: 0.86 } } } };
const SCORES = { areas: { Sydney: { petrol: [['2027-01-05', 'down', -62, -80], ['2027-01-06', 'flat', -11, 40], ['2027-01-07', 'up', 45, -12], ['2027-01-08', 'up', 84, 91], ['2027-01-16', 'up', 60, null]] } } };

// The browser runs below have no service worker, so check here that it holds the whole app: without this list it can't start offline.
const sw = fs.readFileSync(`${dist}/sw.js`, 'utf8');
for (const f of ['index.html', ...fs.readdirSync(`${dist}/assets`).filter((x) => /\.(js|css)$/.test(x)).map((x) => `assets/${x}`), 'fonts/lato_regular.woff2']) assert.ok(sw.includes(`"${f}"`), `not kept for offline use: ${f}`);

(async () => {
  fs.mkdirSync(out, { recursive: true });
  await new Promise((ok) => server.listen(4180, ok));
  const browser = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost' } } : {});
  const run = async (name, viewport, theme, colorScheme) => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme, serviceWorkers: 'block', ignoreHTTPSErrors: true, timezoneId: 'Asia/Hong_Kong', hasTouch: viewport.width < 600 });
    const state = { down: false };
    await ctx.route('https://nswfuel-data.robcloud.org/**', (route) => {
      const p = new URL(route.request().url()).pathname, f = path.join(data, p);
      if (state.down) return route.abort();
      const headers = { 'access-control-allow-origin': '*', 'content-type': 'application/json', 'last-modified': new Date(Date.now() - 12 * 60_000).toUTCString() };
      if (p === '/scorecard.json') return route.fulfill({ headers, body: JSON.stringify(SCORES) });
      if (p === '/signal.json') return route.fulfill({ headers, body: JSON.stringify(SIGNAL) });
      return fs.existsSync(f) ? route.fulfill({ headers, body: fs.readFileSync(f) }) : route.fulfill({ status: 404, headers, body: '' });
    });
    await ctx.addInitScript(() => {
      window.asks = 0; window.answer = false; let safe = false;
      navigator.storage.persisted = async () => safe;
      navigator.storage.persist = async () => { window.asks++; return (safe = window.answer); };
    });
    await ctx.addInitScript((t) => { if (!localStorage.getItem('nf.settings')) localStorage.setItem('nf.settings', JSON.stringify({ theme: t })); }, theme);
    const p = await ctx.newPage();
    const bad = [];
    p.on('console', (m) => { if (m.type() === 'error' && !state.down && !/404/.test(m.text())) bad.push(m.text()); });
    p.on('pageerror', (e) => bad.push(String(e)));
    const shot = (s) => p.screenshot({ path: `${out}/${name}-${s}.png` });
    const wide = async (where) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} ${where}: page scrolls sideways`);
    await p.goto('http://localhost:4180/');
    await p.waitForSelector('.near-list .row');
    const col = (q) => p.$$eval(q, (e) => e.map((x) => Number(x.textContent.replace('$', ''))));
    const rising = (v, what) => assert.ok(v.length > 3 && v.every((x, i) => !i || x >= v[i - 1]), what);
    rising(await col('.near-list .dist b'), 'best value first');
    await p.waitForSelector('.sub.good');
    await p.click('.sort'); rising(await col('.near-list .price'), 'lowest price first');
    await p.click('.sort'); await p.click('.sort'); rising(await col('.near-list .dist b'), 'best value again');
    assert.match(await p.textContent('.fresh'), /Updated 1[23] min ago/);
    await p.waitForSelector('.signal.up');
    await p.waitForTimeout(1500); await shot('nearby'); await wide('nearby');
    assert.ok(!await p.isVisible('.here-btn'), 'the map has not been moved');
    const m = await p.locator('.map-box').boundingBox();
    await p.mouse.move(m.x + m.width / 2, m.y + m.height - 20); await p.mouse.down(); await p.mouse.move(m.x + m.width / 2, m.y + 20, { steps: 6 }); await p.mouse.up();
    await p.waitForSelector('.here-btn', { state: 'visible' });
    await p.click('.here-btn'); await p.waitForSelector('[aria-label^="Place: Map area"]');
    await p.click('[aria-label^="Place:"]'); await p.fill('.search-input', 'parram'); await shot('places');
    await p.click('.sheet-list .link-row'); assert.equal(await p.evaluate(() => window.asks), 0, 'no question before something is saved');
    await p.click('[aria-label="Save Parramatta"]'); await p.waitForFunction(() => window.asks === 1);
    await p.click('.near-list .row'); await p.waitForSelector('.plot svg');
    await p.click('[aria-label="Save this station"]'); await p.waitForSelector('.plot svg');
    const box = await p.locator('.plot').boundingBox();
    await p.mouse.move(box.x + box.width * 0.6, box.y + 80); assert.ok(await p.isVisible('.tip')); await shot('station'); await wide('station');
    assert.equal(await p.isVisible('.map-box'), viewport.width >= 700, 'the map stays beside a station when there is room');
    if (viewport.width >= 700) await p.waitForSelector('.pin.open');
    else { await p.setViewportSize({ width: viewport.height, height: viewport.width }); await p.waitForSelector('.pin.open'); await shot('landscape'); await wide('landscape'); await p.setViewportSize(viewport); await p.waitForFunction(() => !document.querySelector('.map-box').offsetParent); }
    await p.click('[aria-label="Back"]'); await p.waitForSelector('.near-list .row');
    await p.click('nav >> text=Trends'); await p.waitForSelector('.plot svg'); await p.waitForTimeout(200); await shot('trends'); await wide('trends');
    await p.waitForSelector('.score'); assert.deepEqual(await p.$$eval('.score', (e) => e.map((x) => [...x.querySelectorAll('tbody tr')].map((r) => r.lastChild.textContent))), [['82%', '93%'], ['waiting', '✓ right', '✗ wrong', '✓ right']]);
    assert.equal(await p.textContent('.score tbody td'), '1 of 2');
    await p.locator('.score').last().scrollIntoViewIfNeeded(); await shot('score'); await wide('score');
    await p.click('text=Brands in Sydney'); await p.waitForSelector('.key-chip'); await p.click('.chip:text-is("All")'); await p.waitForTimeout(400); await shot('brands');
    await p.click('text=Fuels in Sydney'); await p.waitForTimeout(600); assert.equal(await p.locator('.key-chip').count(), 5); await p.click('summary'); await p.waitForSelector('.table tbody tr'); assert.ok(await p.locator('.table tbody tr').count() > 20); await shot('fuels');
    await p.click('nav >> text=Log'); await p.waitForSelector('text=No fill-ups yet'); await p.click('button:text-is("Log a fill-up")');
    await p.fill('[aria-label="Station or suburb"]', '7-eleven parra'); await p.click('.sheet-list .link-row');
    await p.click('button:text-is("Save")'); assert.equal(await p.getAttribute('[aria-label="Litres"]', 'aria-invalid'), 'true');
    await p.fill('[aria-label="Litres"]', '42.5'); await p.fill('[aria-label="Price, cents a litre"]', '1.805'); await shot('fill'); await p.click('button:text-is("Save")');
    await p.waitForSelector('text=1 of 1 compared'); assert.match(await p.textContent('.view.scroll .row .dist'), /\$76\.71\$[\d.]+ (saved|over)/);
    await p.click('text=Add'); await p.click('.sheet-list .link-row'); await p.fill('[aria-label="Date"]', '2026-11-10'); await p.fill('[aria-label="Litres"]', '30'); await p.fill('[aria-label="Price, cents a litre"]', '225.9'); await p.click('button:text-is("Save")');
    await p.waitForSelector('text=2 of 2 compared'); await shot('log'); await wide('log');
    const [file] = await Promise.all([p.waitForEvent('download'), p.click('text=Export a backup')]).catch(() => [null]);
    if (file) {
      const csv = fs.readFileSync(await file.path(), 'utf8'); assert.match(csv, /42\.5,180\.5/);
      await p.click('.view.scroll .row >> nth=0'); await p.click('button:text-is("Delete")'); await p.waitForSelector('text=1 of 1 compared');
      const [pick] = await Promise.all([p.waitForEvent('filechooser'), p.click('text=Import a backup')]); await pick.setFiles({ name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
      await p.waitForSelector('text=2 of 2 compared'); await p.waitForSelector('text=1 added');
    }
    await p.click('nav >> text=Saved'); await p.waitForSelector('.saved-row'); assert.equal(await p.locator('.saved-row').count(), 2); await shot('saved'); await wide('saved');
    await p.click('nav >> text=Nearby'); await p.click('[aria-label="Settings"]'); await p.waitForSelector('.para');
    await p.selectOption('[aria-label="Brand"]', '7-Eleven'); await p.click('text=Add'); await p.waitForSelector('[aria-label="Remove 7-Eleven discount"]');
    await p.fill('[aria-label="Usual fill, L"]', '55'); await p.press('[aria-label="Usual fill, L"]', 'Tab');
    assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Fuel use, L/100 km');
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('nf.settings')).car), { litres: 55, use: 8, off: { '7-Eleven': 40 } });
    const protectBtn = p.locator('button:text-is("Protect")');
    await protectBtn.click(); await p.waitForSelector('text=The browser said no'); await protectBtn.scrollIntoViewIfNeeded(); await shot('protect');
    assert.equal(await p.evaluate(() => window.asks), 2, 'one automatic question, one from the button');
    await p.evaluate(() => { window.answer = true; }); await protectBtn.click(); await p.waitForSelector('text=/^Protected$/'); assert.equal(await protectBtn.count(), 0);
    await shot('settings'); await wide('settings');
    state.down = true;
    await p.goto('http://localhost:4180/#/nearby'); await p.reload(); await p.waitForSelector('.near-list .row'); await p.waitForTimeout(300);
    assert.match(await p.textContent('.fresh'), /offline/); assert.match(await p.textContent('.car-note'), /55 L/);
    assert.deepEqual(bad, [], `${name}: errors`);
    await ctx.close();
    console.log(`${name} ok`);
  };
  await Promise.all([run('phone-light', { width: 390, height: 844 }, 'Light', 'light'), run('phone-dark', { width: 360, height: 740 }, 'System', 'dark'), run('tablet', { width: 820, height: 1180 }, 'Light', 'light'), run('desktop', { width: 1680, height: 900 }, 'Dark', 'dark')]);
  await browser.close(); server.close();
})().catch((e) => { console.error(e); process.exit(1); });
