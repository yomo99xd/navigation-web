// Bilder der Häuser in mehreren Zoomstufen, in Safaris Browserkern mit echten Kartendaten.
import { webkit, devices } from 'playwright';
import http from 'node:http'; import fs from 'node:fs';
const T = { js: 'text/javascript', css: 'text/css', webp: 'image/webp', html: 'text/html', json: 'application/json', woff2: 'font/woff2' };
const server = http.createServer((q, s) => { const u = q.url.split('?')[0], f = '.' + (u === '/' ? '/index.html' : u); if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); } s.setHeader('content-type', T[f.split('.').pop()] ?? 'text/plain'); s.end(fs.readFileSync(f)); }).listen(8081);
fs.mkdirSync('bilder', { recursive: true }); const b = await webkit.launch(), ORTE = { vorort: [13.6155, 52.5065], altstadt: [7.6262, 51.9617], gewerbe: [13.5560, 52.5290] }; let fehler = 0;
await Promise.all(Object.entries(ORTE).map(async ([name, [longitude, latitude]]) => {
  const c = await b.newContext({ ...devices['iPhone 15'], locale: 'de-DE', geolocation: { longitude, latitude, accuracy: 8 }, permissions: ['geolocation'] }), p = await c.newPage(); { const tap = p.tap.bind(p); p.tap = async (...a) => { await p.evaluate(() => window.wecken?.()).catch(() => {}); return tap(...a); }; } p.on('pageerror', e => { fehler = 1; console.log('FEHLER ' + e.message); });
  const raus = n => p.evaluate(async n => { const e = document.querySelector('.maplibregl-canvas'); for (let i = 0; i < n; i++) { e.dispatchEvent(new WheelEvent('wheel', { deltaY: 60, clientX: 196, clientY: 330, bubbles: true, cancelable: true })); await new Promise(r => setTimeout(r, 60)); } }, n);
  await p.goto('http://localhost:8081/?grob'); await p.tap('#los'); await p.waitForTimeout(1500); await p.tap('[data-a=navi]'); await p.waitForTimeout(9000); await p.screenshot({ path: `bilder/h-${name}-1.png` });
  for (const [i, n] of [[2, 10], [3, 12], [4, 14]]) { await raus(n); await p.waitForTimeout(6500); await p.screenshot({ path: `bilder/h-${name}-${i}.png` }); }
  if (name === 'vorort') { await p.tap('[data-a=zahn]'); await p.tap('[data-k=look][data-v=day]'); await p.tap('#sheet [data-a=zu]'); await p.tap('#mitte').catch(() => {}); await p.waitForTimeout(6000); await raus(10); await p.waitForTimeout(6000); await p.screenshot({ path: 'bilder/h-tag.png' }); }
}));
await b.close(); server.close(); process.exitCode = fehler;
