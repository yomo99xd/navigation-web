// Spielt Spotify nach: Anmeldung hält, ein zweiter Tab stört nicht, und eine abgelaufene Anmeldung ist überall sichtbar.
import { webkit, devices } from 'playwright';
import http from 'node:http'; import fs from 'node:fs';
const T = { js: 'text/javascript', css: 'text/css', png: 'image/png', webp: 'image/webp', html: 'text/html', json: 'application/json', woff2: 'font/woff2' };
const server = http.createServer((q, s) => { const u = q.url.split('?')[0], f = '.' + (u === '/' ? '/index.html' : u); if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); } s.setHeader('content-type', T[f.split('.').pop()] ?? 'text/plain'); s.end(fs.readFileSync(f)); }).listen(8086);
fs.mkdirSync('bilder', { recursive: true }); const log = [], b = await webkit.launch(), c = await b.newContext({ ...devices['iPhone 15'], locale: 'de-DE', timezoneId: 'Europe/Berlin', geolocation: { longitude: 7.6163, latitude: 51.95, accuracy: 8 }, permissions: ['geolocation'] });
let gueltig = 'r1', n = 1, lied = null; const kopf = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
await c.route('https://accounts.spotify.com/**', r => { const q = new URLSearchParams(r.request().postData() ?? ''); if (q.get('refresh_token') !== gueltig) return r.fulfill({ status: 400, headers: kopf, json: { error: 'invalid_grant' } }); gueltig = 'r' + ++n; return r.fulfill({ headers: kopf, json: { access_token: 'a' + n, refresh_token: gueltig, expires_in: 3600 } }); });
await c.route('https://api.spotify.com/**', r => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: kopf }) : lied ? r.fulfill({ headers: kopf, json: { is_playing: true, item: { name: lied, artists: [{ name: 'Testband' }], album: { images: [] } } } }) : r.fulfill({ status: 204, headers: kopf }));
const pruefe = (k, ok, was) => log.push((ok ? 'ok ' : 'FEHLER ') + k + ': ' + was); let p; const wait = ms => p.waitForTimeout(ms), text = s => p.evaluate(s => document.querySelector(s)?.innerText.replace(/\n+/g, ' | ') ?? '', s), lager = () => p.evaluate(() => JSON.parse(localStorage.getItem('nav-spotify-schluessel')));
const auf = async () => { await p?.close(); p = await c.newPage(); p.on('pageerror', e => log.push('FEHLER ' + e.stack)); await p.goto('http://localhost:8086/?grob'); await wait(2000); await p.evaluate(() => document.querySelector('#los')?.click()); await wait(1800); };
const setze = s => p.evaluate(s => localStorage.setItem('nav-spotify-schluessel', JSON.stringify(s)), s);
try {
  await auf(); pruefe('Neu', /Verbinden/.test(await text('#tasten')), await text('#tasten'));
  await setze({ access: 'a1', refresh: 'r1', bis: 1 }); await auf(); await wait(1500); pruefe('Nichts läuft', /läuft nichts/.test(await text('#lied')) && (await lager()).refresh === 'r2', await text('#lied')); await p.screenshot({ path: 'bilder/m-leer.png' });
  lied = 'Testlied'; await auf(); await wait(1500); pruefe('Lied', await text('#lied') === 'Testlied', await text('#lied'));
  // Anderer Speicher leer: Die Anmeldung kommt aus der Sicherung zurück
  await p.evaluate(() => localStorage.clear()); await auf(); await wait(1500); pruefe('Aus der Sicherung', (await lager())?.refresh === 'r2' && await text('#lied') === 'Testlied', await text('#lied'));
  // Anmeldung wirklich abgelaufen
  lied = null; gueltig = 'x'; await setze({ access: 'a', refresh: 'r2', bis: 1 }); await auf(); await wait(1500); pruefe('Abgelaufen', /abgelaufen/.test(await text('#lied')) && /Neu verbinden/.test(await text('#tasten')), await text('#lied') + ' ' + await text('#tasten')); await p.screenshot({ path: 'bilder/m-getrennt.png' });
  await p.evaluate(() => document.querySelector('[data-a=navi]').click()); await wait(1500); pruefe('Auf der Karte', await p.isVisible('#musik .verbinden'), await text('#musik')); await p.screenshot({ path: 'bilder/m-karte.png' });
  await p.evaluate(() => document.querySelector('#bar [data-a=zahn]').click()); await wait(800); await p.screenshot({ path: 'bilder/m-einstellungen.png' });
  // Tippen im Startmenü führt zur Anmeldung, auch wenn Spotify nicht in der Mitte steht
  await p.evaluate(() => { document.querySelector('#sheet header .rund:last-child').click(); window.wecken(); document.querySelector('#heim').click(); }); await wait(900); const weg = p.waitForRequest(/accounts\.spotify\.com\/authorize/, { timeout: 8000 }); await p.tap('#tasten .verbinden'); pruefe('Anmelden', !!await weg, 'Seite von Spotify geht auf');
} catch (e) { log.push('FEHLER ' + e.stack); await p.screenshot({ path: 'bilder/m-fehler.png' }).catch(() => {}); }
fs.writeFileSync('bilder/log.txt', log.join('\n')); console.log(log.join('\n')); await b.close(); server.close(); if (log.some(l => l.startsWith('FEHLER'))) process.exitCode = 1;
