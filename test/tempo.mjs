// Fährt ohne Route über echte Straßen und vergleicht das gezeigte Tempolimit mit den Straßendaten.
import { webkit, devices } from 'playwright';
import http from 'node:http'; import fs from 'node:fs'; import * as N from '../nav.js';
const T = { js: 'text/javascript', css: 'text/css', png: 'image/png', webp: 'image/webp', html: 'text/html', json: 'application/json', woff2: 'font/woff2' };
const server = http.createServer((q, s) => { const u = q.url.split('?')[0], f = '.' + (u === '/' ? '/index.html' : u); if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); } s.setHeader('content-type', T[f.split('.').pop()] ?? 'text/plain'); s.end(fs.readFileSync(f)); }).listen(8087);
fs.mkdirSync('bilder', { recursive: true }); const log = [], b = await webkit.launch(), c = await b.newContext({ ...devices['iPhone 15'], locale: 'de-DE', timezoneId: 'Europe/Berlin' }), p = await c.newPage(); let route = null, road = null;
p.on('pageerror', e => log.push('FEHLER ' + e.stack));
p.on('response', async r => { try { const u = r.url(); if (/\/route\?/.test(u) && r.ok()) route = N.parseRoutes(await r.json())[0]; else if (/trace_attributes/.test(u) && r.ok()) road = N.parseRoad(await r.json(), route.line.length); } catch (e) { log.push('Dienst ' + e.message); } });
await p.addInitScript(() => {
  let cb = null; window.fahre = (c, v, h) => cb?.({ coords: { longitude: c[0], latitude: c[1], speed: v, heading: h, accuracy: 5 }, timestamp: Date.now() });
  Object.defineProperty(navigator, 'geolocation', { value: { watchPosition: f => { cb = f; setTimeout(() => window.fahre([7.6163, 51.95], 0, null), 200); return 1; }, clearWatch() {}, getCurrentPosition() {} } });
});
const wait = ms => p.waitForTimeout(ms);
try {
  await p.goto('http://localhost:8087/?grob'); await wait(3000); await p.evaluate(() => document.querySelector('#los')?.click()); await wait(3000); await p.evaluate(() => document.querySelector('[data-a=navi]')?.click()); await wait(1500);
  const R = 'https://valhalla1.openstreetmap.de', frag = async (u, o) => { for (let i = 0; ; i++) { const r = await fetch(u, o); if (r.ok) return r.json(); if (i > 3) throw Error('Dienst ' + r.status); await wait(4000); } };
  route = N.parseRoutes(await frag(R + '/route?json=' + encodeURIComponent(JSON.stringify(N.routeRequest([7.6163, 51.95], null, [7.4436, 51.7686], {}, 0)))))[0]; const L = route.line;
  road = N.parseRoad(await frag(R + '/trace_attributes', { method: 'POST', body: JSON.stringify({ shape: L.p.map(([lon, lat]) => ({ lat, lon })), costing: 'auto', shape_match: 'walk_or_snap', filters: { attributes: ['edge.names', 'edge.speed_limit', 'edge.road_class', 'edge.begin_shape_index', 'edge.end_shape_index', 'shape'], action: 'include' } }) }), L.length);
  const schild = () => p.evaluate(() => (e => e.className === 'offen' ? 'frei' : e.textContent === '?' ? '?' : +e.textContent)(document.querySelector('#lim'))), pruefe = (n, ok, was) => log.push((ok ? 'ok ' : 'FEHLER ') + n + ': ' + was);
  // Stellen, an denen das Limit auf den letzten 350 Metern gleich bleibt, je Limit eine
  const stellen = {}; for (let d = 600; d < L.length - 300; d += 40) { const a = N.sectionAt(road, d)?.limit, rein = [-350, -250, -150, -80, 0].every(x => N.sectionAt(road, d + x)?.limit === a); if (a && rein && !stellen[a]) stellen[a] = d; } log.push('Stellen: ' + JSON.stringify(stellen));
  const fahrt = async (von, bis, v) => { for (let s = von; s <= bis; s += v) { await p.evaluate(([c, v, h]) => window.fahre(c, v, h), [L.at(s), v, N.bearing(L.at(s), L.at(s + 6))]); await wait(1000); } await wait(1200); };
  pruefe('Unbekannt', await schild() === '?', await schild()); await p.screenshot({ path: 'bilder/t-unbekannt.png' });
  let n = 0; for (const [a, d] of Object.entries(stellen).slice(0, 5)) { await fahrt(d - 190, d, Math.min(24, a / 3.6)); const g = await schild(); if (g === +a) n++; log.push(`Limit ${a}: gezeigt ${g}`); await p.screenshot({ path: `bilder/t-${a}.png` }); } pruefe('Richtig', n >= Math.min(5, Object.keys(stellen).length) - 1 && n > 1, n + ' Schilder stimmen'); const au = road.find(a => a.offen && a.to - a.from > 300); if (au) { await fahrt(au.to - 220, au.to - 30, 27); pruefe('Unbegrenzt', await schild() === 'frei', await schild()); await p.screenshot({ path: 'bilder/t-frei.png' }); } else log.push('Kein unbegrenzter Abschnitt'); pruefe('Ohne Route', await p.evaluate(() => document.body.classList.contains('idle')), 'keine Route aktiv');
} catch (e) { log.push('FEHLER ' + e.stack); await p.screenshot({ path: 'bilder/t-fehler.png' }).catch(() => {}); }
fs.writeFileSync('bilder/log.txt', log.join('\n')); console.log(log.join('\n')); await b.close(); server.close(); if (log.some(l => l.startsWith('FEHLER'))) process.exitCode = 1;
