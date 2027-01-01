// Bilder der räumlichen Darstellung auf drei echten Strecken, in Safaris Browserkern.
import { webkit, devices } from 'playwright';
import http from 'node:http'; import fs from 'node:fs';
const T = { js: 'text/javascript', css: 'text/css', png: 'image/png', webp: 'image/webp', html: 'text/html', json: 'application/json', woff2: 'font/woff2' };
const server = http.createServer((q, s) => { const u = q.url.split('?')[0], f = '.' + (u === '/' ? '/index.html' : u); if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); } s.setHeader('content-type', T[f.split('.').pop()] ?? 'text/plain'); s.end(fs.readFileSync(f)); }).listen(8082);
fs.mkdirSync('bilder', { recursive: true }); const log = [], b = await webkit.launch();
const WEGE = { autobahn: [[13.2822, 52.5085], [13.3300, 52.4700], [14, 14, 14, 14, 14]], stadt: [[7.6163, 51.9500], [7.6405, 51.9625], [9, 12, 14, 14, 14]], bruecke: [[6.9575, 50.9352], [6.9790, 50.9375], [8, 10, 10, 10, 10]] };
await Promise.all(Object.entries(WEGE).map(async ([name, [von, nach, pausen]]) => {
  const c = await b.newContext({ ...devices['iPhone 15'], locale: 'de-DE', geolocation: { longitude: von[0], latitude: von[1], accuracy: 8 }, permissions: ['geolocation'] }), p = await c.newPage(), shot = n => p.screenshot({ path: `bilder/i-${name}-${n}.png` }); { const tap = p.tap.bind(p); p.tap = async (...a) => { await p.evaluate(() => window.wecken?.()).catch(() => {}); return tap(...a); }; }
  p.on('pageerror', e => log.push(`FEHLER ${name} ${e.stack}`)); p.on('console', m => m.type() === 'error' && log.push(`${name} ${m.text().slice(0, 220)}`));
  await p.addInitScript(nach => { localStorage.setItem('nav-set', JSON.stringify({ bau: 1, musik: 0 })); localStorage.setItem('nav-pfeil', '1'); localStorage.setItem('nav-schraeg', '1'); localStorage.setItem('nav-fav', JSON.stringify({ Zuhause: { name: 'Testziel', detail: '', c: nach } })); }, nach);
  try {
    await p.goto('http://localhost:8082/?grob'); await p.tap('#los'); await p.waitForTimeout(3500); await p.tap('[data-a=navi]'); await p.waitForTimeout(8000); await shot('0');
    await p.tap('#heim'); await p.waitForTimeout(600); await p.tap('#heimweg'); await p.waitForSelector('[data-a=probe]', { timeout: 30000 }); await p.waitForTimeout(1500); await p.tap('[data-a=probe]');
    let i = 1; for (const s of pausen) { await p.waitForTimeout(s * 1000); await shot(i++); }
    await p.waitForTimeout(10500); await shot('ruhe'); await p.evaluate(() => window.wecken()); await p.waitForTimeout(700); await shot('wach');
    const raus = n => p.evaluate(async n => { const e = document.querySelector('.maplibregl-canvas'); for (let i = 0; i < n; i++) { e.dispatchEvent(new WheelEvent('wheel', { deltaY: 60, clientX: 196, clientY: 330, bubbles: true, cancelable: true })); await new Promise(r => setTimeout(r, 60)); } }, n);
    await raus(8); await p.waitForTimeout(6000); await shot('weit'); await raus(9); await p.waitForTimeout(6000); await shot('weiter'); await p.evaluate(() => document.querySelector('#mitte').click()); await p.waitForTimeout(4000); // der Knopf verschwindet nach zehn Sekunden von selbst
   
    if (name === 'stadt') {
      await p.tap('#komp'); await p.waitForTimeout(7000); await shot('2d'); await p.tap('#komp'); await p.tap('[data-a=zahn]'); await p.waitForTimeout(500); await shot('einstellungen'); await p.tap('[data-k=look][data-v=day]'); await p.tap('#sheet [data-a=zu]'); await p.waitForTimeout(8000); await shot('tag');
      await p.tap('[data-a=zahn]'); await p.tap('[data-k=bau][data-v="0"]'); await p.tap('[data-k=look][data-v=night]'); await p.tap('#sheet [data-a=zu]'); await p.waitForTimeout(7000); await shot('weich');
    }
  } catch (e) { log.push(`FEHLER ${name} ${e.stack}`); await shot('fehler').catch(() => {}); }
}));
fs.writeFileSync('bilder/log.txt', log.join('\n')); console.log(log.join('\n')); await b.close(); server.close(); process.exitCode = log.some(l => l.startsWith('FEHLER')) ? 1 : 0;
