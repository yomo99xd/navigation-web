// Legt echte Kacheln der Hallertau in Bayern ab, um die Landschaft ohne Netz zu gestalten.
import fs from 'node:fs';
const t = (await (await fetch('https://tiles.openfreemap.org/planet')).json()).tiles[0]; fs.mkdirSync('bilder', { recursive: true });
const [lon, lat] = [11.75, 48.60], jobs = [];
for (const z of [10, 11, 12, 13, 14]) {
  const n = 2 ** z, x = Math.floor((lon + 180) / 360 * n), y = Math.floor((1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2 * n), r = { 10: 1, 11: 1, 12: 2, 13: 3, 14: 3 }[z];
  for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) jobs.push([z, x + i, y + j]);
}
for (let k = 0; k < jobs.length; k += 12) await Promise.all(jobs.slice(k, k + 12).map(async ([z, x, y]) => { const r = await fetch(t.replace('{z}', z).replace('{x}', x).replace('{y}', y)); if (r.ok) fs.writeFileSync(`bilder/${z}-${x}-${y}.pbf`, Buffer.from(await r.arrayBuffer())); }));
console.log(jobs.length);
