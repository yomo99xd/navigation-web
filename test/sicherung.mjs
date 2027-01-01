// Plant eine Route mit Zwischenstopps, schließt die Seite ohne Vorwarnung und prüft, ob sie nach der Abfrage vollständig zurückkommt.
import { webkit, devices } from 'playwright';
import http from 'node:http'; import fs from 'node:fs';
const T = { js: 'text/javascript', css: 'text/css', png: 'image/png', webp: 'image/webp', html: 'text/html', json: 'application/json', woff2: 'font/woff2' };
const server = http.createServer((q, s) => { const u = q.url.split('?')[0], f = '.' + (u === '/' ? '/index.html' : u); if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); } s.setHeader('content-type', T[f.split('.').pop()] ?? 'text/plain'); s.end(fs.readFileSync(f)); }).listen(8084);
fs.mkdirSync('bilder', { recursive: true }); const log = [], b = await webkit.launch(), c = await b.newContext({ ...devices['iPhone 15'], locale: 'de-DE', timezoneId: 'Europe/Berlin', geolocation: { longitude: 7.6163, latitude: 51.95, accuracy: 8 }, permissions: ['geolocation'] });
let p; const wait = ms => p.waitForTimeout(ms), shot = n => p.screenshot({ path: `bilder/r-${n}.png` }), pruefe = (n, ok, was) => log.push((ok ? 'ok ' : 'FEHLER ') + n + ': ' + was);
const auf = async () => { const alt = p; p = await c.newPage(); await alt?.close(); p.on('pageerror', e => log.push('FEHLER ' + e.stack)); await p.goto('http://localhost:8084/?grob'); await wait(3000); await p.evaluate(() => document.querySelector('#los')?.click()); await wait(1500); };
const frage = () => p.evaluate(() => document.querySelector('#nochmal').classList.contains('on') ? document.querySelector('#nochmal').innerText : ''), lager = k => p.evaluate(k => JSON.parse(localStorage.getItem('nav-' + k)), k), klick = s => p.evaluate(s => document.querySelector(s).click(), s);
const stopps = ['Domplatz Münster', 'Marktplatz Telgte', 'Rathaus Warendorf', 'Bahnhof Beckum', 'Marktplatz Ahlen'], ziel = 'Hauptbahnhof Hamm';
const suche = async t => { await p.waitForSelector('#q'); await p.fill('#q', t); await p.waitForFunction(() => document.querySelector('#hits [data-p]') && !document.querySelector('#hits h3'), null, { timeout: 30000 }); await wait(600); await klick('#hits [data-p]'); await p.waitForSelector('#sheet [data-a=los]', { timeout: 40000 }); await wait(700); };
try {
  await auf(); pruefe('Erster Start fragt nicht', !(await frage()), 'keine Abfrage');
  await klick('[data-a=menuesuche]'); await suche(ziel);
  for (const t of stopps) { await klick('#sheet [data-a=plan]'); await wait(400); if (!await p.$('#sheet [data-a=adresse]')) { await klick('#sheet [data-a=mehr]'); await wait(300); } await klick('#sheet [data-a=adresse]'); await suche(t); }
  const plan = await lager('entwurf'), namen = l => l.map(x => x.name).join(' > '); pruefe('Entwurf', plan.stopps.length === 5, namen([...plan.stopps, plan.ziel]));
  await auf(); await shot('abfrage'); pruefe('Abfrage nach Absturz beim Planen', /letzte Route öffnen/.test(await frage()) && /5 Zwischenstopps/.test(await frage()), (await frage()).replace(/\n+/g, ' | '));
  await klick('#nochmal [data-a=letzte]'); await p.waitForSelector('#sheet [data-a=los]', { timeout: 60000 }); await wait(2500); await shot('zurueck'); const neu = await lager('entwurf'); pruefe('Reihenfolge', namen(neu.stopps) === namen(plan.stopps) && neu.ziel.name === plan.ziel.name, namen([...neu.stopps, neu.ziel]));
  await klick('#sheet [data-a=los]'); await wait(2500); pruefe('Fahrt gemerkt', (await lager('route')).lief && !(await lager('entwurf')), 'läuft');
  // Mitten in der Fahrt weg, dazu ist der schnelle Speicher leer: Die Sicherung muss alles zurückbringen.
  await p.evaluate(() => { localStorage.setItem('nav-fav', JSON.stringify({ Zuhause: { name: 'Domplatz', detail: 'Münster', c: [7.6252, 51.9629] } })); }); await auf(); await wait(500); await p.evaluate(() => localStorage.clear());
  await auf(); pruefe('Aus der Sicherung', /5 Zwischenstopps/.test(await frage()) && (await lager('fav'))?.Zuhause?.name === 'Domplatz', 'Route und Adresse zurück'); await klick('#nochmal [data-a=letzte]');
  await p.waitForFunction(() => !document.body.classList.contains('idle'), null, { timeout: 60000 }); await wait(2500); await shot('weiter'); pruefe('Fahrt geht weiter', (await lager('route')).stopps.length === 5, (await p.innerText('#turn')).replace(/\n+/g, ' '));
  await klick('#bar [data-a=ende]'); await wait(600); await auf(); pruefe('Abfrage nach Ende', !!(await frage()), 'fragt'); await klick('#nochmal [data-a=nein]'); await wait(600); await shot('menue'); await auf(); pruefe('Nein gilt', !(await frage()) && await p.isVisible('#letzte'), (await p.innerText('#letzte')).replace(/\n+/g, ' | '));
  // Sicherungsdatei laden
  await klick('[data-a=navi]'); await wait(600); await klick('#bar [data-a=zahn]'); await wait(600); await p.setInputFiles('#datei', { name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'navigation-web', fav: { Arbeit: { name: 'Rathaus', detail: 'Hamm', c: [7.82, 51.68] } }, recent: [], set: {} })) }); await wait(900);
  const f = await lager('fav'); pruefe('Datei', f.Arbeit?.name === 'Rathaus' && f.Zuhause?.name === 'Domplatz', await p.textContent('#toast')); await p.evaluate(() => document.querySelector('[data-a=sichern]').scrollIntoView({ block: 'center' })); await wait(400); await shot('einstellungen');
  await p.setViewportSize({ width: 852, height: 393 }); await klick('#sheet header .rund:last-child'); await wait(600); await p.evaluate(() => window.wecken()); await klick('#heim'); await wait(900); await shot('quer');
} catch (e) { log.push('FEHLER ' + e.stack); await shot('fehler').catch(() => {}); }
fs.writeFileSync('bilder/log.txt', log.join('\n')); console.log(log.join('\n')); await b.close(); server.close(); if (log.some(l => l.startsWith('FEHLER'))) process.exitCode = 1;
