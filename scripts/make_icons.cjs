// Renders public/icons/icon.svg to the PNGs the manifest lists. Needs Playwright: node scripts/make_icons.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const dir = `${__dirname}/../public/icons`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const svg = fs.readFileSync(`${dir}/icon.svg`, 'utf8');
  for (const [size, radius, name] of [[192, 22, 'icon-192'], [512, 22, 'icon-512'], [512, 0, 'maskable-512'], [180, 0, 'apple-touch-icon']]) {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px;border-radius:${radius}%;overflow:hidden">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</div>`);
    await p.screenshot({ path: `${dir}/${name}.png`, omitBackground: true });
  }
  await b.close();
})();
