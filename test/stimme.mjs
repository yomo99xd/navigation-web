// Spricht der App Ziele vor (nachgestellte Spracherkennung, echte Suche und Routen) und prüft, was daraus wird.
import { webkit, devices } from 'playwright';
import http from 'node:http'; import fs from 'node:fs';
const T = { js: 'text/javascript', css: 'text/css', png: 'image/png', webp: 'image/webp', html: 'text/html', json: 'application/json', woff2: 'font/woff2' };
const server = http.createServer((q, s) => { const u = q.url.split('?')[0], f = '.' + (u === '/' ? '/index.html' : u); if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); } s.setHeader('content-type', T[f.split('.').pop()] ?? 'text/plain'); s.end(fs.readFileSync(f)); }).listen(8084);
fs.mkdirSync('bilder', { recursive: true }); const log = [], b = await webkit.launch(), c = await b.newContext({ ...devices['iPhone 15'], locale: 'de-DE', timezoneId: 'Europe/Berlin', geolocation: { longitude: 7.6163, latitude: 51.95, accuracy: 8 }, permissions: ['geolocation'] }), p = await c.newPage();
p.on('pageerror', e => log.push('FEHLER ' + e.stack)); const wait = ms => p.waitForTimeout(ms), shot = n => p.screenshot({ path: `bilder/s-${n}.png` });
await p.addInitScript(() => {
  window.webkitSpeechRecognition = window.SpeechRecognition = class { start() { window.ohr = this; } stop() { this.onend?.(); } abort() {} };
  window.sprich = (t, fertig) => window.ohr.onresult({ results: [Object.assign([{ transcript: t }], { isFinal: fertig })] });
  localStorage.setItem('nav-fav', JSON.stringify({ Zuhause: { name: 'Domplatz', detail: 'Münster', c: [7.6252, 51.9629] } }));
});
const sage = async t => { await p.tap(await p.$('#sheet.on [data-a=mikro]') ? '#sheet [data-a=mikro]' : '#mikro'); await wait(400); await p.evaluate(t => window.sprich(t, true), t); }, titel = () => p.textContent('#sheet h2').catch(() => ''), sucheWeg = () => p.evaluate(() => document.querySelector('#sheet [data-a=abbruch],#sheet [data-a=zu]')?.click());
const pruefe = (n, ok, was) => log.push((ok ? 'ok ' : 'FEHLER ') + n + ': ' + was);
try {
  await p.goto('http://localhost:8084/?grob'); await wait(3000); await p.evaluate(() => document.querySelector('#los')?.click()); await wait(3000); await shot('menue');
  // Aus dem Startmenü heraus, mit Zwischenstand und Pause statt fertigem Ergebnis
  await p.tap('#mikro'); await wait(500); await shot('hoert'); await p.evaluate(() => window.sprich('Navigiere zum Hauptbahnhof', false)); await wait(600); await p.evaluate(() => window.sprich('Navigiere zum Hauptbahnhof Dortmund', false)); await wait(300); await shot('text');
  await p.waitForSelector('#sheet [data-a=los]', { timeout: 40000 }); await wait(2500); await shot('ziel'); pruefe('Ziel', /hauptbahnhof/i.test(await titel()) && /Dortmund/.test(await p.innerText('#sheet')), await titel() + ' | ' + (await p.innerText('#sheet')).split('\n')[1]);
  await sage('Los'); await wait(4000); pruefe('Los', !(await p.evaluate(() => document.body.classList.contains('idle'))), await p.innerText('#turn'));
  await sage('Nächste Tankstelle'); await p.waitForFunction(() => /Zwischenstopp hinzugefügt/.test(document.querySelector('#toast').textContent), null, { timeout: 60000 }); await wait(1500); const km = parseFloat((await p.textContent('#eta span:last-child b')).replace(',', '.')); pruefe('Umweg', km < 80, km + ' km gesamt'); await p.evaluate(() => document.querySelector('#bar [data-a=such]').click()); await wait(700); await shot('tanken'); pruefe('Tankstelle', /Tankstelle|Zwischenstopp/.test(await p.innerText('#sheet')), (await p.innerText('#sheet')).replace(/\n/g, ' | ').slice(0, 220)); await p.evaluate(() => document.querySelector('#sheet [data-a=planzu]')?.click()); await wait(800);
  await sage('Ladesäule am Ziel'); await p.waitForSelector('#sheet [data-a=los]', { timeout: 40000 }); await wait(800); await shot('laden'); pruefe('Ladesäule am Ziel', /Ladestation/.test(await p.innerText('#sheet')), (await p.innerText('#sheet')).split('\n').slice(0, 2).join(' | ')); await sucheWeg(); await wait(800);
  await sage('Route beenden'); await wait(1000); pruefe('Ende', await p.evaluate(() => document.body.classList.contains('idle')), 'Route beendet');
  await sage('Bring mich bitte nach Hause'); await p.waitForSelector('#sheet [data-a=los]', { timeout: 40000 }); pruefe('Zuhause', /Domplatz/.test(await titel()), await titel()); await sucheWeg(); await wait(600);
  await sage('Zur Arbeit'); await wait(900); pruefe('Arbeit fehlt', /Arbeit festlegen/.test(await titel()), await titel()); await sucheWeg(); await wait(600);
  await sage('Nächster Supermarkt'); await p.waitForSelector('#sheet [data-a=los]', { timeout: 60000 }); await wait(800); await shot('markt'); pruefe('Supermarkt', /\n\d min/.test(await p.innerText('#sheet')), (await p.innerText('#sheet')).split('\n').slice(0, 2).join(' | ')); await sucheWeg(); await wait(600);
  // Kein Zugriff auf das Mikrofon: Eingabefeld für das Mikrofon der Tastatur
  await p.tap('#mikro'); await wait(300); await p.evaluate(() => window.ohr.onerror({ error: 'not-allowed' })); await wait(600); await shot('diktat'); await p.fill('#diktat', 'Nach Hause'); await p.press('#diktat', 'Enter'); await p.waitForSelector('#sheet [data-a=los]', { timeout: 40000 }); pruefe('Diktat', /Domplatz/.test(await titel()), await titel());
} catch (e) { log.push('FEHLER ' + e.stack); await shot('fehler').catch(() => {}); }
fs.writeFileSync('bilder/log.txt', log.join('\n')); console.log(log.join('\n')); await b.close(); server.close(); if (log.some(l => l.startsWith('FEHLER'))) process.exitCode = 1;
