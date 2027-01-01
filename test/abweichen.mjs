// Fährt zwei Fälle nach: falsch abbiegen oder umdrehen, und eine Autobahnabfahrt. Start: Münster, Ziel: Dortmund.
import { webkit, devices } from 'playwright';
import http from 'node:http'; import fs from 'node:fs'; import * as N from '../nav.js';
const T = { js: 'text/javascript', css: 'text/css', png: 'image/png', webp: 'image/webp', html: 'text/html', json: 'application/json', woff2: 'font/woff2' };
const server = http.createServer((q, s) => { const u = q.url.split('?')[0], f = '.' + (u === '/' ? '/index.html' : u); if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); } s.setHeader('content-type', T[f.split('.').pop()] ?? 'text/plain'); s.end(fs.readFileSync(f)); }).listen(8085);
fs.mkdirSync('bilder', { recursive: true }); const log = [], b = await webkit.launch(), c = await b.newContext({ ...devices['iPhone 15'], locale: 'de-DE', timezoneId: 'Europe/Berlin' }), p = await c.newPage(); let route = null;
p.on('pageerror', e => log.push('FEHLER ' + e.stack));
p.on('response', async r => { try { const u = r.url(); if (/\/route\?/.test(u) && r.ok()) route = N.parseRoutes(await r.json())[0]; } catch (e) { log.push('Dienst ' + e.message); } });
await p.addInitScript(() => {
  let cb = null; window.fahre = (c, v, h) => cb?.({ coords: { longitude: c[0], latitude: c[1], speed: v, heading: h, accuracy: 5 }, timestamp: Date.now() });
  Object.defineProperty(navigator, 'geolocation', { value: { watchPosition: f => { cb = f; setTimeout(() => window.fahre([7.6163, 51.95], 0, null), 200); return 1; }, clearWatch() {}, getCurrentPosition() {} } });
});
const wait = ms => p.waitForTimeout(ms);
try {
  await p.goto('http://localhost:8085/?grob'); await wait(3000); await p.evaluate(() => document.querySelector('#los')?.click()); await wait(3000); await p.evaluate(() => document.querySelector('[data-a=navi]')?.click()); await wait(1500);
  const los = async () => { await p.tap('[data-a=such]'); await p.fill('#q', 'Dortmund Hauptbahnhof'); await p.waitForFunction(() => /Dortmund/.test(document.querySelector('#hits')?.innerText), null, { timeout: 20000 }); await p.tap('.row[data-p="0"]'); await p.waitForSelector('[data-a=los]', { timeout: 25000 }); await wait(1200); await p.tap('[data-a=los]'); await wait(1000); };
  const fahr = (c, v, h) => p.evaluate(([c, v, h]) => window.fahre(c, v, h), [c, v, h]), da = () => p.evaluate(() => window.fahrer()), pruefe = (n, ok, was) => log.push((ok ? 'ok ' : 'FEHLER ') + n + ': ' + was), feld = () => p.evaluate(() => document.body.classList.contains('abfahren') ? document.querySelector('#abfahrt').innerText.replace(/\n+/g, ' | ') : '');
  await los(); let L = route.line; const erste = route;
  for (let s = 0; s <= 260; s += 13) { await fahr(L.at(s), 13, N.bearing(L.at(s), L.at(s + 8))); await wait(330); } pruefe('Auf der Route', (await da()).treu, JSON.stringify(await da()));
  // Umdrehen und die Route zurückfahren
  let h = 0; for (let s = 260; s >= 180; s -= 10) { h = N.bearing(L.at(s), L.at(s - 8)); await fahr(L.at(s), 10, h); await wait(900); } let f = await da(); pruefe('Umgedreht', Math.abs(N.delta(f.h, h)) < 30, `Pfeil ${Math.round(f.h)}, Auto ${Math.round(h)}`); await p.screenshot({ path: 'bilder/a-umgedreht.png' });
  await wait(2500); pruefe('Neue Route nach dem Umdrehen', route !== erste, 'berechnet'); pruefe('Kein Fehler danach', !!(await p.textContent('#turn')), (await p.innerText('#turn')).replace(/\n+/g, ' | '));
  // Querfeldein weg von der neuen Route
  const zweite = route; L = route.line; const ab = L.project(f.c).along, q = N.norm(N.bearing(L.at(ab), L.at(ab + 10)) + 90); let c0 = L.at(ab); await wait(3000); for (let d = 0; d <= 110; d += 11) { await fahr(N.offset(c0, q, d), 11, q); await wait(800); } f = await da(); pruefe('Quer weg', N.dist(f.c, N.offset(c0, q, 110)) < 40 && Math.abs(N.delta(f.h, q)) < 35 || f.treu, `Abstand ${Math.round(N.dist(f.c, N.offset(c0, q, 110)))} m, Pfeil ${Math.round(f.h)}, Auto ${Math.round(q)}`); await wait(2500); pruefe('Neue Route quer', route !== zweite, 'berechnet');
  // Autobahnabfahrten mit Nummer
  L = route.line; const aus = route.man.filter(m => m.ab && m.exit); log.push('Abfahrten: ' + aus.map(m => m.exit).join(', ')); let n = 0;
  for (const m of aus) { const texte = new Set(); let sprech = ''; for (const r of [2600, 2550, 2500, 2450, 2400, 1900, 1800, 1700, 1600, 1500, 1400, 1200, 1000, 800, 600, 400, 300, 200]) { const s = m.along - r; if (s < 0) continue; await fahr(L.at(s), 30, N.bearing(L.at(s), L.at(s + 8))); await wait(r > 2300 ? 1300 : 700); const t = await feld(); if (r > 2100 && t) texte.add('ZU FRÜH'); if (t) texte.add(t.replace(/^[^|]*\| /, '').replace('Sie | die', 'Sie die')); const o = await p.evaluate(() => document.querySelector('#toast.on')?.textContent ?? ''); if (/Ausfahrt/.test(o)) sprech = o; if (r === 1500 || r === 400) await p.screenshot({ path: `bilder/a-abfahrt-${m.exit}-${r}.png` }); }
    pruefe('Abfahrt ' + m.exit, texte.size && !texte.has('ZU FRÜH') && [...texte].at(-1).includes('Bitte nehmen Sie die nächste Abfahrt') && [...texte].some(t => t.startsWith(m.exit)) && !sprech, [...texte].join(' >> ') + ' ' + sprech); if (++n > 2) break; }
} catch (e) { log.push('FEHLER ' + e.stack); await p.screenshot({ path: 'bilder/a-fehler.png' }).catch(() => {}); }
fs.writeFileSync('bilder/log.txt', log.join('\n')); console.log(log.join('\n')); await b.close(); server.close(); if (log.some(l => l.startsWith('FEHLER'))) process.exitCode = 1;
