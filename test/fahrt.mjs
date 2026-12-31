// Fährt eine echte Route in Safaris Browserkern ab und macht Bilder. Start: Münster, Ziel: Dortmund.
import { webkit, devices } from 'playwright';
import http from 'node:http'; import fs from 'node:fs';
const T = { js: 'text/javascript', css: 'text/css', png: 'image/png', webp: 'image/webp', html: 'text/html', json: 'application/json', woff2: 'font/woff2' };
const server = http.createServer((q, s) => { const u = q.url.split('?')[0], f = '.' + (u === '/' ? '/index.html' : u); if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); } s.setHeader('content-type', T[f.split('.').pop()] ?? 'text/plain'); s.end(fs.readFileSync(f)); }).listen(8080);
fs.mkdirSync('bilder', { recursive: true }); const log = [], b = await webkit.launch();
const c = await b.newContext({ ...devices['iPhone 15'], locale: 'de-DE', timezoneId: 'Europe/Berlin', geolocation: { longitude: 7.6163, latitude: 51.9500, accuracy: 8 }, permissions: ['geolocation'] }), p = await c.newPage();
p.on('pageerror', e => log.push('FEHLER ' + e.stack)); p.on('console', m => ['error', 'warning'].includes(m.type()) && log.push(m.type() + ' ' + m.text().slice(0, 300)));
p.on('response', r => { const h = new URL(r.url()).hostname; if (h !== 'localhost' && (r.status() >= 400 || !/pbf|tile/.test(r.url()))) log.push(`${r.status()} ${h}${new URL(r.url()).pathname.slice(0, 60)}`); }); p.on('requestfailed', r => log.push('abgebrochen ' + r.url().slice(0, 120) + ' ' + r.failure()?.errorText));
const shot = n => p.screenshot({ path: `bilder/${n}.png` }), wait = ms => p.waitForTimeout(ms);
try {
  await p.goto('http://localhost:8080/'); await wait(3000); await shot('1-start'); await p.tap('#los'); await wait(6000); await shot('2-karte');
  await p.tap('[data-a=such]'); await p.fill('#q', 'Dortmund Hauptbahnhof'); await p.waitForSelector('.row[data-p="0"]', { timeout: 20000 }); await shot('3-suche');
  await p.tap('.row[data-p="0"]'); await p.waitForSelector('[data-a=probe]', { timeout: 25000 }); await wait(5000); await shot('4-routen');
  await p.tap('[data-a=probe]'); await wait(25000); await shot('5-fahrt'); log.push('Limit: ' + await p.textContent('#lim') + ' Straße: ' + await p.textContent('#str'));
  await p.waitForFunction(() => { const m = /^(\d+) m$/.exec(document.querySelector('#turn b').textContent); return m && +m[1] <= 250; }, null, { timeout: 60000 }); await shot('51-abbiegen'); await wait(9000); await shot('52-kreuzung'); await p.evaluate(async () => { const e = document.querySelector('.maplibregl-canvas'); for (let i = 0; i < 12; i++) { e.dispatchEvent(new WheelEvent('wheel', { deltaY: 60, clientX: 196, clientY: 330, bubbles: true, cancelable: true })); await new Promise(r => setTimeout(r, 60)); } }); await wait(3500); await shot('6-gezoomt'); await p.tap('#mitte'); await wait(1500); await p.tap('#turn'); await wait(700); await shot('7-liste'); await p.tap('#turn');
  await p.tap('[data-a=zahn]'); await p.tap('[data-k=sat][data-v="1"]'); await p.tap('[data-a=zu]'); await wait(8000); await shot('8-satellit');
  await p.tap('[data-a=zahn]'); await p.tap('[data-k=sat][data-v="0"]'); await p.tap('[data-a=zu]'); await p.tap('#komp'); await wait(7000); await shot('91-von-oben'); await p.tap('[data-a=zahn]'); await p.tap('[data-k=d3][data-v="1"]'); await p.tap('[data-k=look][data-v=day]'); await p.tap('[data-a=zu]'); await wait(7000); await shot('92-tag');
} catch (e) { log.push('FEHLER ' + e.stack); await shot('fehler').catch(() => {}); process.exitCode = 1; }
fs.writeFileSync('bilder/log.txt', log.join('\n')); console.log(log.join('\n')); await b.close(); server.close(); if (log.some(l => l.startsWith('FEHLER'))) process.exitCode = 1;
