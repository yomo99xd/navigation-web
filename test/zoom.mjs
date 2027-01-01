// Prüft den Auto-Zoom an echten Stellen einer Route: Stadt, Landstraße, Autobahn, Ausfahrt und Abbiegung. Start: Münster, Ziel: Lüdinghausen.
import { webkit, devices } from 'playwright';
import http from 'node:http'; import fs from 'node:fs'; import * as N from '../nav.js';
const T = { js: 'text/javascript', css: 'text/css', png: 'image/png', webp: 'image/webp', html: 'text/html', json: 'application/json', woff2: 'font/woff2' };
const server = http.createServer((q, s) => { const u = q.url.split('?')[0], f = '.' + (u === '/' ? '/index.html' : u); if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); } s.setHeader('content-type', T[f.split('.').pop()] ?? 'text/plain'); s.end(fs.readFileSync(f)); }).listen(8083);
fs.mkdirSync('bilder', { recursive: true }); const log = [], b = await webkit.launch(), c = await b.newContext({ ...devices['iPhone 15'], locale: 'de-DE', timezoneId: 'Europe/Berlin' }), p = await c.newPage(); let route = null, road = null;
p.on('pageerror', e => log.push('FEHLER ' + e.stack));
p.on('response', async r => { try { const u = r.url(); if (/\/route\?/.test(u) && r.ok()) route = N.parseRoutes(await r.json())[0]; else if (/trace_attributes/.test(u) && r.ok()) road = N.parseRoad(await r.json(), route.line.length); } catch (e) { log.push('Dienst ' + e.message); } });
await p.addInitScript(() => {
  let cb = null; window.fahre = (c, v, h) => cb?.({ coords: { longitude: c[0], latitude: c[1], speed: v, heading: h, accuracy: 5 }, timestamp: Date.now() });
  Object.defineProperty(navigator, 'geolocation', { value: { watchPosition: f => { cb = f; setTimeout(() => window.fahre([7.6163, 51.95], 0, null), 200); return 1; }, clearWatch() {}, getCurrentPosition() {} } });
});
const wait = ms => p.waitForTimeout(ms);
try {
  await p.goto('http://localhost:8083/?grob'); await wait(3000); await p.evaluate(() => document.querySelector('#los')?.click()); await wait(3000); await p.evaluate(() => document.querySelector('[data-a=navi]')?.click()); await wait(1500);
  await p.tap('[data-a=such]'); await p.fill('#q', 'Lüdinghausen Bahnhof'); await p.waitForFunction(() => /dinghausen/.test(document.querySelector('#hits')?.innerText), null, { timeout: 20000 });
  await p.tap('.row[data-p="0"]'); await p.waitForSelector('[data-a=los]', { timeout: 25000 }); await wait(1500); await p.tap('[data-a=los]'); for (let i = 0; i < 40 && !road; i++) await wait(1000);
  if (!road?.length) throw Error('Keine Straßendaten'); const L = route.line, art = d => { const a = N.sectionAt(road, d); return a && { w: N.weite(a.limit, a.klasse), ...a }; }, rest = d => N.bisAbbiegung(route.man, d) ?? 1e9;
  log.push('Straßenarten: ' + [...new Set(road.map(a => a.klasse + ' ' + a.limit))].join(', '));
  const suche = (ok, r) => { for (let d = 400; d < L.length - 900; d += 50) if (rest(d) > r && ok(art(d)) && ok(art(d + 300)) && ok(art(Math.max(0, d - 300)))) return d; return null; };
  const stellen = { stadt: [suche(a => a?.limit === 50 && a.klasse !== 'motorway', 500), 48], landstrasse: [suche(a => a && a.klasse !== 'motorway' && a.limit >= 80, 800), 95], autobahn: [suche(a => a?.klasse === 'motorway', 1500), 125] };
  const ab = route.man.find(m => /rechts|links/.test(m.kind) && !/halb/.test(m.kind) && m.along > 300); stellen.abbiegung = [ab ? ab.along - 130 : null, 40]; const aus = route.man.find(m => /halb/.test(m.kind) && art(m.along - 200)?.klasse === 'motorway'); stellen.ausfahrt = [aus ? aus.along - 250 : null, 90];
  const k = {}; for (const [n, [d, kmh]] of Object.entries(stellen)) {
    if (d == null) { log.push(n + ': keine passende Stelle'); continue; } const v = kmh / 3.6, s0 = Math.max(0, d - v * 6);
    for (let i = 0; i <= 12; i++) { const s = Math.min(d, s0 + i * v * .5); await p.evaluate(([c, v, h]) => window.fahre(c, v, h), [L.at(s), v, N.bearing(L.at(s), L.at(s + 8))]); await wait(500); }
    for (let i = 0; i < 9; i++) { await p.evaluate(([c, v, h]) => window.fahre(c, v, h), [L.at(d), v, N.bearing(L.at(d), L.at(d + 8))]); await wait(1000); }
    k[n] = await p.evaluate(() => window.kamera()); const a = art(d); log.push(`${n}: ${k[n]} m, Limit ${a?.limit}, ${a?.klasse}, nächste Abbiegung ${Math.round(rest(d))} m`); await p.screenshot({ path: `bilder/z-${n}.png` });
  }
  const reihe = ['abbiegung', 'stadt', 'landstrasse', 'autobahn'].map(n => k[n]).filter(Boolean); for (let i = 1; i < reihe.length; i++) if (reihe[i] <= reihe[i - 1]) log.push('FEHLER Reihenfolge ' + reihe.join(' ')); if (k.ausfahrt && k.autobahn && k.ausfahrt > k.autobahn * .6) log.push('FEHLER Ausfahrt nicht nah genug');
  // Ohne Route entscheidet die Karte selbst.
  await p.evaluate(() => document.querySelector('[data-a=ende]')?.click()); for (const n of ['landstrasse', 'stadt']) { const [d, kmh] = stellen[n]; if (d == null) continue; for (let i = 0; i < 16; i++) { await p.evaluate(([c, v, h]) => window.fahre(c, v, h), [L.at(d), kmh / 3.6, N.bearing(L.at(d), L.at(d + 8))]); await wait(1000); } log.push(`ohne Route, ${n}: ${await p.evaluate(() => window.kamera())} m`); await p.screenshot({ path: `bilder/z-frei-${n}.png` }); }
} catch (e) { log.push('FEHLER ' + e.stack); await p.screenshot({ path: 'bilder/z-fehler.png' }).catch(() => {}); }
fs.writeFileSync('bilder/log.txt', log.join('\n')); console.log(log.join('\n')); await b.close(); server.close(); if (log.some(l => l.startsWith('FEHLER'))) process.exitCode = 1;
