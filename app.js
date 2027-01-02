// Web-Testversion der Navigations-App: echte Karte, GPS, Suche, Route und Ansagen.
import { store, packen, auspacken } from './sicherung.js';
import * as N from './nav.js';
import { icon, turn, ORT } from './icons.js';
import * as SP from './spotify.js';
import { ebenen, zeichen, meter } from './stadt.js';
import { befehl, ORTSNAME } from './sprache.js';

const $ = id => document.getElementById(id), B = document.body;
const ROUTER = 'https://valhalla1.openstreetmap.de', SEARCH = 'https://photon.komoot.io/api/', OVERPASS = 'https://overpass-api.de/api/interpreter';
const S = { sat: 0, look: 'night', d3: 1, auto: 1, rot: 0, bau: 0, leben: 1, poi: 1, spd: 1, musik: 1, voice: 1, toll: 0, bab: 0, stecker: 1 }, MUSTER = { ...S }; Object.assign(S, store.get('set', {}));
if (!store.get('schraeg')) { S.d3 = 1; store.set('schraeg', 1); } // schräger Blick ist seit dem Umbau der Karte der Standard
delete S.car; delete S.pfeil; // früher gab es ein Auto als Symbol, jetzt nur noch den Pfeil
const save = () => store.set('set', S);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const STIL = await (await fetch('stil.json')).json();

// ---------- Zustand ----------
let me = null;            // letzte Messung {c, course, v, acc, t}
let route = null, track = null, prog = null, road = [], dest = null, options = null, sel = 0, sim = null, signals = [], signalsTo = 0, stops = [], back = null, pin = false;
let heading = new N.Heading(), voice = new N.Voice(), cam = 550, fixed = store.get('zoom', 900), dark = true, asked = 0, last = null;
let free = 0;             // bis wann die Karte von Hand verschoben bleibt
const nav = () => !!route;

// ---------- Karte ----------
const empty = { type: 'FeatureCollection', features: [] }, feat = (geometry, properties = {}) => ({ type: 'Feature', geometry, properties });
const lineOf = p => p.length > 1 ? feat({ type: 'LineString', coordinates: p }) : empty, dots = p => ({ type: 'FeatureCollection', features: p.map(c => feat({ type: 'Point', coordinates: c })) });
const immersiv = () => !!S.bau && !S.sat; // zweite Darstellung, siehe stadt.js
const night = () => S.sat || S.look === 'night' || S.look === 'auto' && dark;
function style() {
  const sources = { map: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } };
  for (const k of ['route', 'route-fern', 'route-alternatives', 'target', 'etappen', 'ampeln', 'manoever', 'gefahren', 'zebra', 'route-bruecke', 'laden']) sources[k] = { type: 'geojson', data: empty };
  const basis = STIL[night() ? 'night' : 'day'], stadt = immersiv() && ebenen(basis, night(), !!S.d3);
  let layers = (stadt ? stadt.layers : structuredClone(basis)).filter(l => (S.poi || !/^(poi|laden)/.test(l.id)) && (S.leben || !l.id.startsWith('baum')) && !(S.sat && (l.type === 'background' || l.source === 'map' && l.type !== 'symbol')));
  if (S.sat) {
    // Luftbilder sind im Browser nur von einem anderen Anbieter als Apple möglich.
    sources.bild = { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 18, attribution: 'Luftbild: Esri, Maxar, Earthstar Geographics' };
    layers.unshift({ id: 'grund', type: 'background', paint: { 'background-color': '#1d2620' } }, { id: 'bild', type: 'raster', source: 'bild' });
  }
  // Der ferne Teil der Route liegt in einer eigenen Quelle, damit unterwegs nur das nahe Stück neu gezeichnet wird.
  // Mercedes-Rot färbt Route und Abbiegepfeil passend zum Fahrer-Pfeil.
  if (S.rot) for (const l of layers) { const f = { route: night() ? '#e3303c' : '#c8101c', 'route-casing': '#5e0a12', 'route-schein': '#ff3b47', 'pfeil-rand': '#5e0a12' }[l.id]; if (f) l.paint['line-color'] = f; if (l.id === 'route-bruecke') l.paint['fill-extrusion-color'][3] = night() ? '#e3303c' : '#c8101c'; }
  const at = layers.findIndex(l => l.id === 'route-casing');
  layers.splice(at, 0, ...layers.filter(l => l.source === 'route').map(l => ({ ...structuredClone(l), id: l.id + '-fern', source: 'route-fern' })));
  // Nummern für Zwischenstopps, Flagge für das Endziel
  layers.push({ id: 'etappen', type: 'symbol', source: 'etappen', layout: { 'icon-image': ['concat', 'etappe-', ['get', 'n']], 'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, .85, 16, 1, 19, 1.5] } });
  // Weiches Licht von schräg hinten, damit runde Wände sanft verlaufen
  return { version: 8, sources, layers, light: stadt ? stadt.licht : { anchor: 'viewport', position: [1.5, 205, 50], color: '#ffffff', intensity: night() ? .28 : .2 } };
}
// Kacheln werden im Hintergrund geglättet. Klappt das nicht, erscheint die ungeglättete Karte.
const weich = await maplibregl.importScriptInWorkers(new URL('weich.js', location.href).href).then(() => true, () => false);
const map = new maplibregl.Map({ transformRequest: (url, type) => weich && type === 'Tile' && url.includes('tiles.openfreemap.org') ? { url: url.replace('https:', immersiv() ? 'kantig:' : 'weich:') + '#' + new URL('.', location.href).href } : undefined, container: 'map', style: style(), center: me?.c ?? store.get('ort', [10.2, 51.2]), zoom: store.get('ort') ? 15 : 5.2, maxZoom: 19, maxPitch: 70, attributionControl: false, canvasContextAttributes: { antialias: !location.search.includes('grob') && !store.get('grob') }, fadeDuration: 120, maxTileCacheSize: 30, pitchWithRotate: false });
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
setTimeout(() => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'), 7000);
window.addEventListener('resize', () => { map.resize(); drawn = ''; });

const sign = (id, w, h, draw, { k = 1, ...o } = {}) => { const r = 3 * k, c = document.createElement('canvas'); c.width = w * r; c.height = h * r; const g = c.getContext('2d'); g.scale(r, r); draw(g, r); map.addImage(id, g.getImageData(0, 0, c.width, c.height), { pixelRatio: r, ...o }); };
const mix = (f, to, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(f.slice(i, i + 2), 16) * (1 - t) + to * t).toString(16).padStart(2, '0')).join('');
// Ortssymbol als flacher Knopf: sanfter Verlauf, Lichtkante oben, weicher Schatten. Feiner gezeichnet als gezeigt, damit es groß scharf bleibt.
const knopf = (f, path) => (g, r) => {
  const ring = (y, d) => { g.beginPath(); g.arc(16, y, d, 0, 7); }, fall = (c0, c1, c2) => { const v = g.createLinearGradient(0, 4, 0, 26); v.addColorStop(0, c0); v.addColorStop(.5, c1); v.addColorStop(1, c2); return v; };
  g.save(); g.shadowColor = '#000a'; g.shadowBlur = 3.6 * r; g.shadowOffsetY = 1.7 * r; ring(15, 11.5); g.fillStyle = mix(f, 0, .42); g.fill(); g.restore();
  ring(14.6, 11.2); g.fillStyle = fall(mix(f, 255, .28), f, mix(f, 0, .2)); g.fill();
  ring(14.6, 10.8); g.strokeStyle = fall('#ffffffb0', '#ffffff20', '#ffffff00'); g.lineWidth = .8; g.stroke();
  g.translate(9, 7.6); g.scale(14 / 24, 14 / 24); const p = new Path2D(path); g.save(); g.translate(0, 1.1); g.fillStyle = '#ffffff55'; g.fill(p, 'evenodd'); g.restore(); g.fillStyle = '#1b1d22'; g.fill(p, 'evenodd');
};
const rr = (g, i, r, f, w, h) => { g.fillStyle = f; g.beginPath(); g.roundRect(i, i, w - 2 * i, h - 2 * i, r); g.fill(); };
const tafel = (f, e) => id => sign(id, 24, 20, g => { rr(g, .75, 4.5, f, 24, 20); g.strokeStyle = e; g.stroke(); }, { k: 2, stretchX: [[36, 108]], stretchY: [[18, 102]], content: [36, 18, 108, 102] });
const SIGN = {
  ampel: id => sign(id, 21, 34, g => { rr(g, 0, 7, '#4a80e0', 21, 34); rr(g, 1, 6, '#e9e9ea', 21, 34); rr(g, 3.6, 3.6, '#2e2f34', 21, 34); ['#e4574f', '#dca03a', '#4c9f66'].forEach((c, k) => { g.fillStyle = c; g.beginPath(); g.arc(10.5, 9.5 + k * 7.5, 2.9, 0, 7); g.fill(); }); }, { k: 2 }),
  spitze: id => sign(id, 30, 30, g => { g.beginPath(); g.moveTo(15, 3); g.lineTo(27, 21); g.lineTo(3, 21); g.closePath(); g.lineJoin = 'round'; g.strokeStyle = S.rot ? '#5e0a12' : '#12406e'; g.lineWidth = 4; g.stroke(); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); }),
  'schild-b': tafel('#facf4d', '#7a6a34'), 'schild-a': tafel('#2c62c8', '#dfe8fa') };
Object.assign(SIGN, zeichen(sign));
const nadel = (id, n) => sign(id, 38, 48, (g, r) => {
  const f = n === 'ziel' ? ['#4cc3ff', '#1463b4'] : ['#ffc46b', '#e0812a'], v = g.createLinearGradient(0, 3, 0, 44); v.addColorStop(0, f[0]); v.addColorStop(1, f[1]);
  g.beginPath(); g.moveTo(19, 45); g.bezierCurveTo(15, 37, 4, 30, 4, 18); g.arc(19, 18, 15, Math.PI, 0); g.bezierCurveTo(34, 30, 23, 37, 19, 45); g.closePath();
  g.save(); g.shadowColor = '#000a'; g.shadowBlur = 3 * r; g.shadowOffsetY = 1 * r; g.fillStyle = v; g.fill(); g.restore(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); g.fillStyle = '#fff';
  if (n === 'ziel') { g.fillRect(12.5, 9, 2, 18); for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2 === 0) g.fillRect(14.5 + i * 3, 9 + j * 3.3, 3, 3.3); } else { g.font = '700 18px "Karte Bold",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, 19, 18.8); }
}, { k: 1.5 });
map.on('styleimagemissing', ({ id }) => {
  if (map.hasImage(id)) return; if (id.startsWith('etappe-')) return nadel(id, id.slice(7));
  if (SIGN[id]) return SIGN[id](id);
  const o = ORT[id.replace('poi-', '')]; if (!o) return;
  sign(id, 32, 32, knopf(o[0], o[1]), { k: 2.5 });
});
let ready = false, shownSigns = '', farFrom = -1, eigenName = '', grundFilter = null;
const put = (id, d) => map.getSource(id)?.setData(d);
map.on('style.load', () => { ready = true; eigenName = ''; grundFilter = null; shownSigns = ''; farFrom = -1; gefahrenBis = -1; brueckenBis = null; leer = false; drawRoute(); drawSigns(); zebra(true); laden(true); });
const restyle = () => { ready = false; map.setStyle(style(), { diff: false }); B.classList.toggle('day', !night() ); B.classList.toggle('immersiv', immersiv()); B.classList.toggle('flach', !S.d3); };
// Kartenschrift: erst laden, dann einmal neu beschriften
Promise.all(['Medium', 'Bold'].map(w => document.fonts.load(`16px "Karte ${w}"`, 'Aäß'))).then(restyle, () => {});

const NEAR = 15000, STEP = 5000;
function drawRoute() {
  if (!ready) return;
  if (options) {
    put('route', lineOf(options[sel].soft.line.p)); put('route-fern', empty);
    put('route-alternatives', { type: 'FeatureCollection', features: options.filter((_, i) => i !== sel).map(r => lineOf(r.soft.line.p)) });
    put('target', offered ? dots([offered.c]) : empty); pins(); farFrom = -1; return;
  }
  if (!nav()) { for (const k of ['route', 'route-fern', 'route-alternatives', 'gefahren', 'route-bruecke']) put(k, empty); gefahrenBis = -1; put('target', offered ? dots([offered.c]) : empty); pins(); farFrom = -1; return; }
  const d = place.along ?? 0, base = Math.floor(d / STEP) * STEP + NEAR;
  if (base !== farFrom) { farFrom = base; put('route-alternatives', empty); put('route-fern', lineOf(route.soft.slice(base, Infinity))); put('target', offered ? dots([offered.c]) : empty); pins(); }
  put('route', lineOf(route.soft.slice(d, base)));
  if (immersiv() && Math.abs(d - gefahrenBis) > 1) { gefahrenBis = d; put('gefahren', d > 2 ? lineOf(route.soft.slice(Math.max(0, d - 500), d)) : empty); brueckenRoute(d); }
}
// ---------- Räumliche Darstellung: Route auf Brücken und Zebrastreifen ----------
let gefahrenBis = -1, brueckenBis = null, bruecken = null, leer = false, kacheln = 0; map.on('sourcedata', e => { if (e.sourceId === 'map' && e.tile) kacheln++; });
/** Führt die Route über eine Brücke, liegt sie dort oben auf der Fahrbahn. Darunter bleibt sie am Boden. */
function brueckenRoute(d) {
  if (!S.d3 || map.getZoom() < 15.3) return; const key = Math.floor(d / 400) + '|' + kacheln, neu = key !== brueckenBis; if (neu) { brueckenBis = key; bruecken = { grid: new Map(), c0: route.soft.at(d) }; }
  const { grid, c0 } = bruecken, kx = 111320 * Math.cos(c0[1] * N.RAD), ky = 110574, cell = 20, out = [];
  if (neu) for (const f of map.querySourceFeatures('map', { sourceLayer: 'bruecke', filter: ['all', ['==', ['get', 't'], 1], ['<', ['get', 'k'], 3]] })) {
    const q = f.geometry.coordinates[0]; if (f.geometry.type !== 'Polygon') continue; let x = 0, y = 0; for (let i = 0; i < 4; i++) { x += q[i][0] / 4; y += q[i][1] / 4; }
    const b = { x: (x - c0[0]) * kx, y: (y - c0[1]) * ky, ...f.properties }; if (Math.hypot(b.x, b.y) > 2500) continue; const n = Math.ceil(b.l / 2 / cell);
    for (let i = -n; i <= n; i++) { const t = i / n * b.l / 2, k = Math.round((b.x + Math.sin(b.r * N.RAD) * t) / cell) * 4096 + Math.round((b.y + Math.cos(b.r * N.RAD) * t) / cell), g = grid.get(k); if (g) g.push(b); else grid.set(k, [b]); }
  }
  if (grid.size) for (let s = d % 2.5 + Math.max(0, Math.floor(d / 2.5) * 2.5 - 150), end = Math.min(route.line.length, d + 1800); s < end; s += 2.5) {
    const p = route.soft.at(s), q = route.soft.at(s + 2.6), x = (p[0] - c0[0]) * kx, y = (p[1] - c0[1]) * ky, dx = (q[0] - p[0]) * kx, dy = (q[1] - p[1]) * ky, l = Math.hypot(dx, dy); if (l < .5) continue;
    let h = -1; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of grid.get((Math.round(x / cell) + i) * 4096 + Math.round(y / cell) + j) ?? []) {
      const sx = Math.sin(b.r * N.RAD), sy = Math.cos(b.r * N.RAD), u = (x - b.x) * sx + (y - b.y) * sy, v = (x - b.x) * sy - (y - b.y) * sx; if (Math.abs(u) <= b.l / 2 + .6 && Math.abs(v) < b.w / 2 + 1 && Math.abs(dx * sx + dy * sy) > .85 * l) h = Math.max(h, b.h); }
    if (h < 0) continue; const nx = -dy / l * 2.1 / kx, ny = dx / l * 2.1 / ky; out.push(feat({ type: 'Polygon', coordinates: [[[p[0] - nx, p[1] - ny], [q[0] - nx, q[1] - ny], [q[0] + nx, q[1] + ny], [p[0] + nx, p[1] + ny], [p[0] - nx, p[1] - ny]]] }, { h, v: +(s < d - 1) }));
  }
  if (out.length || !leer) put('route-bruecke', { type: 'FeatureCollection', features: out }); leer = !out.length;
}
/** Zebrastreifen: Die Stellen kommen aus OpenStreetMap, die Richtung von der Straße, auf der sie liegen. */
let uebergang = new Map(), zebraOrt = null, zebraZeit = 0, zebraStand = '';
function zebra(neu) {
  if (!ready || !me || !immersiv() || !S.d3) return; const c = place.c ?? me.c;
  if (me.v < 24 && map.getZoom() > 15.2 && Date.now() - zebraZeit > 15e3 && (!zebraOrt || N.dist(zebraOrt, c) > 350)) {
    zebraZeit = Date.now(); const q = `[out:json][timeout:12];node(around:650,${c[1].toFixed(3)},${c[0].toFixed(3)})[highway=crossing][crossing!=unmarked];out skel 500;`;
    ask(OVERPASS, 'data=' + encodeURIComponent(q), 'application/x-www-form-urlencoded').then(x => { zebraOrt = c; const alt = uebergang; uebergang = new Map(x.elements.map(n => [n.id, alt.get(n.id) ?? { c: [n.lon, n.lat], f: null }])); zebra(true); }, () => {});
  }
  const key = kacheln + '|' + uebergang.size; if (!neu && key === zebraStand) return; zebraStand = key; const offen = [...uebergang.values()].filter(u => !u.f);
  if (offen.length) {
    const kx = 111320 * Math.cos(c[1] * N.RAD), ky = 110574; for (const u of offen) { u.x = (u.c[0] - c[0]) * kx; u.y = (u.c[1] - c[1]) * ky; u.d = 4; }
    for (const f of map.querySourceFeatures('map', { sourceLayer: 'transportation' })) {
      const w = meter(f.properties); if (!w || f.properties.brunnel) continue;
      for (const l of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : []) for (let i = 1; i < l.length; i++) {
        const ax = (l[i - 1][0] - c[0]) * kx, ay = (l[i - 1][1] - c[1]) * ky, dx = (l[i][0] - c[0]) * kx - ax, dy = (l[i][1] - c[1]) * ky - ay, ll = dx * dx + dy * dy; if (ll < .01 || Math.abs(ax) > 1200 || Math.abs(ay) > 1200) continue;
        for (const u of offen) { const t = Math.max(0, Math.min(1, ((u.x - ax) * dx + (u.y - ay) * dy) / ll)), m = Math.hypot(ax + dx * t - u.x, ay + dy * t - u.y); if (m < u.d) { const n = Math.sqrt(ll); u.d = m; u.an = { x: ax + dx * t, y: ay + dy * t, ux: dx / n, uy: dy / n, w }; } }
      }
    }
    for (const u of offen) if (u.an) { const { x, y, ux, uy, w } = u.an, s = []; for (let o = -w / 2 + .5; o < w / 2 - .2; o += 1.15) { const e = [[-1.7, o], [1.7, o], [1.7, o + .62], [-1.7, o + .62], [-1.7, o]].map(([a, b]) => [c[0] + (x + a * ux - b * uy) / kx, c[1] + (y + a * uy + b * ux) / ky]); s.push([e]); } u.f = feat({ type: 'MultiPolygon', coordinates: s }); }
  }
  put('zebra', { type: 'FeatureCollection', features: [...uebergang.values()].flatMap(u => u.f ?? []) });
}
// ---------- Ladesäulen ----------
// Quelle ist das Ladesäulenregister der Bundesnetzagentur, aufgeteilt in kleine Dateien je Gebiet. Gezeigt wird nur, was zum gewählten Stecker passt.
const STECKER = ['Typ 2 (AC)', 'CCS (DC)', 'CHAdeMO', 'Schuko'], kiloWatt = v => String(v).replace('.', ',') + ' kW', gebiete = new Map(); let ladenStand = '', inland = null;
const passt = s => STECKER.map((_, k) => k).filter(k => S.stecker >> k & 1 && s[3 + 2 * k] > 0);
function laden(neu) {
  if (!ready || !S.poi && !neu) return;
  if (neu) { ladenStand = ''; inland = null; const any = ['any', ...STECKER.flatMap((_, k) => S.stecker >> k & 1 ? [['==', ['get', 'k' + k], 1]] : []), ['!', ['has', 'k0']]]; for (const n of [0, 1, 2, 3]) for (const id of ['ort' + n, 'haus-ort' + n]) if (map.getLayer(id)) map.setFilter(id, any); }
  if (!map.getLayer('laden') || map.getZoom() < 12.4) return;
  const b = map.getBounds(), m = map.getCenter(), keys = []; for (let i = Math.floor(b.getWest() / .3); i <= Math.floor(b.getEast() / .3); i++) for (let j = Math.floor(b.getSouth() / .2); j <= Math.floor(b.getNorth() / .2); j++) if (i >= 19 && i <= 50 && j >= 235 && j <= 276 && Math.hypot((i + .5) * .3 - m.lng, (j + .5) * .2 - m.lat) < .6) keys.push(i + '-' + j);
  const key = keys.join(); if (key === ladenStand) return; ladenStand = key;
  Promise.all(keys.map(k => { let p = gebiete.get(k); if (!p) { p = fetch('laden/' + k + '.json').then(r => r.ok ? r.json() : r.status === 404 ? null : Promise.reject()); p.catch(() => gebiete.delete(k)); gebiete.set(k, p); } return p; })).then(all => {
    if (key !== ladenStand || !map.getLayer('laden')) return; const out = [], da = all.some(Boolean);
    for (const f of all) if (f) for (const s of f.s) { const k = passt(s); if (k.length) out.push(feat({ type: 'Point', coordinates: [s[0], s[1]] }, { t: kiloWatt(Math.max(...k.map(i => s[4 + 2 * i]))), n: k.reduce((a, i) => a + s[3 + 2 * i], 0), name: f.b[s[2]], strom: STECKER.flatMap((t, i) => s[3 + 2 * i] > 0 ? [`${s[3 + 2 * i]} × ${t}, ${kiloWatt(s[4 + 2 * i])}`] : []).join(' · ') })); }
    put('laden', { type: 'FeatureCollection', features: out });
    // In Deutschland ersetzt das Register die Ladestationen aus der Karte, dort fehlt die Angabe zum Stecker.
    if (da !== inland && map.getLayer('poi-wichtig')) { inland = da; map.setFilter('poi-wichtig', da ? ['any', ['all', ['==', ['get', 'class'], 'fuel'], ['!=', ['get', 'subclass'], 'charging_station']], ['==', ['get', 'subclass'], 'supermarket']] : STIL.night.find(l => l.id === 'poi-wichtig').filter); }
  }, () => { setTimeout(() => { if (ladenStand === key) ladenStand = ''; }, 8000); });
}
map.on('moveend', () => laden());
const pins = () => put('etappen', dest && (options || nav()) ? { type: 'FeatureCollection', features: [...stops.map((p, i) => feat({ type: 'Point', coordinates: p.c }, { n: String(i + 1) })), feat({ type: 'Point', coordinates: dest.c }, { n: 'ziel' })] } : empty);
const here = () => prog && N.sectionAt(road, prog.along), nextMan = () => route && prog && route.man[N.nextIndex(route, prog.along)];
const number = s => /^([AB]) ?(\d+)$/.exec(s ?? '');
const blase = m => m?.exit ? 'Ausfahrt ' + m.exit : m?.street || '';
function arrowAt(d) {
  const p = route.soft.slice(Math.max(0, d - 22), d + 24), end = Math.min(route.line.length, d + 24);
  return p.length < 2 ? empty : { type: 'FeatureCollection', features: [lineOf(p), feat({ type: 'Point', coordinates: p.at(-1) }, { h: N.bearing(route.soft.at(end - 5), p.at(-1)), t: immersiv() ? blase(nextMan()) : '' })] };
}

function drawSigns() {
  if (!ready) return;
  // Der eigene Straßenname steht schon unter dem Auto und wird auf der Karte nicht wiederholt.
  const eigen = immersiv() && S.d3 && nav() && here()?.name || ''; if (eigen !== eigenName && map.getLayer('street-minor') && immersiv() && S.d3) { eigenName = eigen; grundFilter ??= map.getFilter('street-minor'); map.setFilter('street-minor', eigen ? ['all', grundFilter, ['!=', ['get', 'name'], eigen]] : grundFilter); }
  const m = nextMan(), key = [nav(), S.d3, m?.along, signals.length].join('|');
  if (key === shownSigns) return; shownSigns = key;
  const show = (id, v) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
  for (const l of STIL.night) if (l.type === 'fill-extrusion' || l.id.startsWith('schatten')) show(l.id, S.d3); else if (/^haus/.test(l.id)) show(l.id, !S.d3);
  put('manoever', m && m.kind !== 'ziel' ? arrowAt(m.along) : empty);
  put('ampeln', nav() ? dots(signals) : empty);
}

// Von Hand verschieben und zoomen. Unterwegs folgt die Karte nach zehn Sekunden wieder dem Auto.
const touched = e => { if (!e.originalEvent || !me) return; free = nav() && !pin ? performance.now() + 1e4 : Infinity; B.classList.add('hand'); };
for (const t of ['dragstart', 'drag', 'zoomstart', 'zoom', 'rotate', 'pitch']) map.on(t, touched);
// Beim Auf- und Zuziehen bleibt das Auto an seiner Stelle, solange die Karte nicht verschoben wurde.
let moved = false; map.on('dragstart', e => { if (e.originalEvent) moved = true; });
map.scrollZoom.enable({ around: 'center' });
map.getCanvasContainer().addEventListener('touchstart', e => {
  if (e.touches.length < 2 || !me) return; const round = !moved && !options;
  map.touchZoomRotate.enable(round ? { around: 'center' } : undefined); if (round) map.dragPan.disable();
}, { capture: true, passive: true });
window.addEventListener('touchend', e => { if (!e.touches.length) map.dragPan.enable(); }, { passive: true });
function follow() { free = 0; moved = false; drawn = ''; B.classList.remove('hand'); if (!S.auto) { fixed = Math.max(250, Math.min(20000, mpp() * innerHeight / .5359 / scale())); store.set('zoom', fixed); } }
const mpp = () => 40075016.7 * Math.cos(map.getCenter().lat * N.RAD) / (512 * 2 ** map.getZoom());
const scale = () => (S.d3 ? immersiv() ? .5 : .7 : 1) * Math.min(1, .6 + .4 * innerHeight / 800);
// Liegt ein Finger auf der Karte, hält das Folgen an. Sonst bricht jede Kamerabewegung die Geste ab.
let held = 0; const box = map.getCanvasContainer();
for (const t of ['touchstart', 'mousedown', 'wheel']) box.addEventListener(t, () => { held = performance.now() + (t === 'wheel' ? 300 : 6e4); }, { capture: true, passive: true });
for (const t of ['touchend', 'touchcancel', 'mouseup']) window.addEventListener(t, e => { if (!e.touches?.length) held = performance.now() + 60; }, { capture: true, passive: true });
// Zwei Sekunden halten fragt, ob es dorthin gehen soll. Ein Ring zeigt, wie lange noch. Leichtes Zittern des Fingers stört nicht.
let press = null, pressed = 0, fired = false, finger = 0; const ring = $('halt');
const unpress = () => { if (press) clearTimeout(press.t); press = null; ring.className = ''; };
map.on('touchstart', e => {
  unpress(); fired = false; finger = performance.now(); if (e.points.length !== 1 || options || pin || !me) return; const c = e.lngLat.toArray();
  ring.style.left = e.point.x + 'px'; ring.style.top = e.point.y + 'px'; ring.className = 'on';
  press = { at: e.point, t: setTimeout(() => { unpress(); fired = true; offer({ name: '', detail: '', c }); }, 2000) };
});
map.on('touchmove', e => { if (press && (e.points.length > 1 || e.point.dist(press.at) > 12)) unpress(); });
for (const t of ['touchend', 'touchcancel']) map.on(t, () => { unpress(); if (fired) pressed = performance.now(); });
box.addEventListener('contextmenu', e => { if (performance.now() - finger < 5000) e.preventDefault(); }, true); // Android: eigenes Menü beim Halten
map.on('contextmenu', e => { if (!options && performance.now() - finger > 5000) offer({ name: '', detail: '', c: e.lngLat.toArray() }); });
const ART = { park: 'Park', garden: 'Garten', school: 'Schule', college: 'Hochschule', museum: 'Museum', attraction: 'Sehenswürdigkeit', swimming: 'Schwimmbad', hospital: 'Krankenhaus', fuel: 'Tankstelle', charging_station: 'Ladestation', parking: 'Parkplatz', grocery: 'Einkaufen', restaurant: 'Restaurant', cafe: 'Café' };
map.on('click', e => {
  if (options && !pin || fired && performance.now() - pressed < 700) return; const { x, y } = e.point, R = 20;
  if (pin) free = Infinity; const near = f => { const q = map.project(f.geometry.coordinates); return Math.hypot(q.x - x, q.y - y); };
  const orte = ['poi', 'laden', 'poi-wichtig'].filter(l => map.getLayer(l)), f = orte.length ? map.queryRenderedFeatures([[x - R, y - R], [x + R, y + R]], { layers: orte }).filter(f => f.geometry.type === 'Point').sort((a, b) => near(a) - near(b))[0] : null;
  if (f) { const p = f.properties, art = p.strom || p.subclass === 'charging_station' ? 'Ladestation' : p.subclass === 'supermarket' ? 'Supermarkt' : ART[p.class] ?? 'Ort'; offer({ name: p['name:de'] ?? p.name ?? art, detail: '', strom: p.strom, c: f.geometry.coordinates }, art); } else if (pin) offer({ name: '', detail: '', c: e.lngLat.toArray() }); else if (offered) dismiss();
});

// ---------- Auto und Kamera, jedes Bild ----------
const place = { c: null, h: 0, along: null }; // gezeigte Stelle, läuft zwischen zwei Messungen weiter
let drawn = '', before = 0, tick = 0;
function drawCar(x, y, turnBy) {
  const el = $('car'), s = Math.min(1, Math.max(.5, 1 - .17 * Math.log2(mpp() / 1.3))) * Math.min(1, Math.max(.6, innerHeight / 620));
  el.hidden = false; if (immersiv()) $('strasse').style.transform = `translate(${x}px,${y + 44 * s * (nav() ? 1.18 : 1) + 6}px) translateX(-50%)`;
  // Pfeil im leuchtenden Ring, im schrägen Blick liegt er flach auf der Straße.
  const z = Math.max(.78, s) * (nav() ? 1.18 : 1); // in der Fahrt etwas größer
  el.className = 'pf'; el.style.cssText = `transform:translate(${x}px,${y}px) scale(${z},${S.d3 ? z * .76 : z}) rotate(${turnBy}deg)`;
}
let under = 90; // Höhe der beiden Leisten unten
// Lichtpunkte laufen auf der Route voraus und zeigen, wohin es geht.
const funken = [...document.querySelectorAll('.funke')], ruhig = matchMedia('(prefers-reduced-motion:reduce)');
function sparks(now) {
  const on = S.leben && !immersiv() && route && prog?.treu && !options && !ruhig.matches && place.along != null, L = Math.min(900, cam * .62);
  funken.forEach((e, i) => {
    const t = (now / 3200 + i / funken.length) % 1, d = place.along + 25 + t * L; if (!on || d > route.line.length) { e.style.opacity = 0; return; }
    const q = map.project(route.soft.at(d)); e.style.opacity = Math.sin(Math.PI * t) * .9; e.style.transform = `translate(${q.x}px,${q.y}px) scale(${1.25 - t * .6})`;
  });
}
/** Höhe des Fahrers auf dem Bildschirm. Tempo und Tempolimit stehen am rechten Rand auf gleicher Höhe. */
const fahrerY = () => Math.min(innerHeight * (S.d3 ? .71 : .67), innerHeight - under - 92);
// Ruckelt ein Gerät mit geglätteten Kanten, startet die Karte beim nächsten Mal ohne sie.
const takt = [];
function messen(dt) { if (dt > .2 || takt.length >= 400) return; takt.push(dt); if (takt.length === 400 && takt.sort((a, b) => a - b)[200] > 1 / 24) store.set('grob', 1); }
// Auto-Zoom: Auf der Route sagen Tempolimit und Straßenart, wie weit der Blick reichen soll, sonst die Karte an der Stelle des Fahrers.
let umZeit = 0, umAlt = '', um = { klasse: '', ort: null };
function umgebung(now) {
  if (!ready) return;
  if (now - umZeit < 1500) return; umZeit = now; const ids = ['ort', 'road-major', 'road-primary', 'road-medium', 'road-minor', 'strasse', 'strasse-bruecke'].filter(l => map.getLayer(l));
  if (!map.isSourceLoaded('map')) return; if (!ids.includes('ort')) { um = { klasse: '', ort: null }; return; }
  const w = Math.min(140, 90 / mpp()), q = map.project(place.c), f = map.queryRenderedFeatures([[q.x - 7, q.y - 7], [q.x + 7, q.y + 7]], { layers: ids.filter(l => l !== 'ort') }); if (q.x < 0 || q.y < 0 || q.x > innerWidth || q.y > innerHeight) return;
  const da = k => f.some(x => x.sourceLayer === 'transportation' && x.properties.class === k), neu = { klasse: da('motorway') ? 'motorway' : da('minor') && !f.some(x => /^(trunk|primary|secondary|tertiary)$/.test(x.properties.class)) ? 'minor' : '', ort: map.queryRenderedFeatures([[q.x - w, q.y - w], [q.x + w, q.y + w]], { layers: ['ort'] }).length > 0 }, key = neu.klasse + neu.ort;
  if (key === umAlt) um = neu; umAlt = key; // erst zwei gleiche Messungen zählen. Bebaut heißt: Ort im Umkreis von 90 Metern, breite Straßen liegen oft selbst nicht darin
}
window.fahrer = () => ({ c: place.c, h: place.h, treu: !!prog?.treu, auf: prog?.along });
window.kamera = () => Math.round(cam); // für die Tests
function strassenweite(now) {
  umgebung(now); if (!route || !prog?.near || place.along == null) return N.weite(null, um.klasse, um.ort);
  // Ein Blick voraus: Vor dem Ortsschild rückt die Karte schon etwas heran.
  const w = [0, me.v * 5].map(d => { const a = N.sectionAt(road, place.along + d); return a ? N.weite(a.limit, a.klasse, um.ort) : N.weite(null, um.klasse, um.ort); }).filter(x => x != null); return w.length ? Math.min(...w) : null;
}
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(.25, (now - before) / 1000); if (map.isMoving() || route) messen(dt); before = now; if (!me || document.hidden) return;
  const ahead = me.v > .8 ? me.v * Math.min(1.8, (now - me.t) / 1000) : 0, ease = 1 - Math.exp(-dt * 4);
  if (route && prog?.treu) {
    const want = Math.min(route.line.length, prog.along + ahead), jump = place.along == null || Math.abs(want - place.along) > 200;
    place.along = jump ? want : place.along + (want - place.along) * ease; const auf = route.soft.at(place.along);
    // Zurück auf der Route gleitet der Pfeil hinüber, statt zu springen.
    if (place.frei && place.c && N.dist(place.c, auf) < 120) place.rest = [0, 1].map(i => place.c[i] - auf[i]); place.frei = false; if (place.rest) place.rest = jump || Math.abs(place.rest[0]) + Math.abs(place.rest[1]) < 1e-6 ? null : place.rest.map(x => x * (1 - ease));
    place.c = place.rest ? auf.map((x, i) => x + place.rest[i]) : auf;
    const h = me.v > 1.5 && !prog.off ? N.bearing(route.soft.at(place.along - 4), route.soft.at(place.along + 9)) : heading.h ?? 0;
    place.h = jump ? h : N.norm(place.h + N.delta(place.h, h) * (1 - Math.exp(-dt * 3.2)));
  } else {
    place.frei = true; place.rest = null; const want = me.course != null && ahead ? N.offset(me.c, me.course, ahead) : me.c, jump = !place.c || N.dist(place.c, want) > 300;
    if (route) place.along = prog?.along ?? place.along; else place.along = null;
    place.c = jump ? want : [0, 1].map(i => place.c[i] + (want[i] - place.c[i]) * ease); place.h = jump ? heading.h ?? 0 : N.norm(place.h + N.delta(place.h, heading.h ?? 0) * (1 - Math.exp(-dt * 3.2)));
  }
  if (menueAn) { drawn = ''; if (now - tick > 330) { tick = now; hud(); menueZeigen(); musik(); } return; }
  const want = S.auto ? N.autoZoom(me.v, route && prog && place.along != null ? N.bisAbbiegung(route.man, place.along) : null, strassenweite(now)) : fixed;
  cam += (want - cam) * (1 - Math.exp(-dt * (S.auto && want > cam ? .5 : 1))); // zügig heran, gemächlich zurück
  if (free && now > free && now > held) follow();
  // Nur gezoomt: Die Karte folgt weiter dem Auto, aber mit dem gewählten Zoom.
  const own = free && !moved && !options;
  if (options || free && !own || now < held) { const q = map.project(place.c); drawCar(q.x, q.y, place.h - map.getBearing()); drawn = ''; }
  else {
    const W = innerWidth, H = innerHeight, wide = W > H && H <= 540, cy = fahrerY(), left = wide && nav() ? Math.min(.46 * W, 400) : 0;
    const z = own ? map.getZoom() : Math.log2(40075016.7 * Math.cos(place.c[1] * N.RAD) / (512 * cam * scale() * .5359 / H));
    const key = [place.c[0].toFixed(7), place.c[1].toFixed(7), place.h.toFixed(1), z.toFixed(3), S.d3, S.bau, W, H, left, cy].join();
    if (key !== drawn) { drawn = key; map.jumpTo({ center: place.c, zoom: z, bearing: place.h, pitch: S.d3 ? immersiv() ? 58 : 48 : 0, padding: { top: Math.max(0, 2 * cy - H), bottom: 0, left, right: 0 } }); drawCar((W + left) / 2, cy, 0); }
  }
  bubble(); sparks(now);
  if (now - tick > 330) { tick = now; if (route && !options) drawRoute(); hud(); musik(); drawSigns(); zebra(); laden(); }
}

// ---------- Startmenü ----------
// Die Auswahl wandert wie im Auto: die Symbole folgen dem Finger, das gewählte rückt groß in die Mitte, und die Reihe läuft im Kreis.
let menueAn = true, wahl = 1, warte = 0, wo = null, woZeit = 0; const ziele = [...document.querySelectorAll('.ziel')];
let pos = 1, lauf = 0; // pos ist die gezeigte Stelle der Reihe, auch zwischen zwei Symbolen
function reihe() {
  const step = Math.min(innerWidth * (innerWidth > innerHeight ? .33 : .35), 330);
  ziele.forEach((e, k) => { let d = ((k - pos) % 3 + 4.5) % 3 - 1.5; const n = Math.abs(d); e.style.transform = `translate(-50%,-50%) translateX(${(d * step).toFixed(1)}px) scale(${(k === 1 ? 1.06 - .36 * n : 1.3 - .52 * n).toFixed(3)})`; e.style.opacity = (n > 1 ? Math.max(0, .6 - (n - 1) * 1.4) : 1 - .4 * n).toFixed(2); e.style.zIndex = n < .5 ? 2 : 1; });
}
function gleite(ziel) {
  cancelAnimationFrame(lauf); let last = performance.now(); const von = () => ziel - pos;
  const s = t => { const dt = Math.min(.05, (t - last) / 1000); last = t; pos += von() * (1 - Math.exp(-dt * 11)); if (Math.abs(von()) < .002) pos = ((ziel % 3) + 3) % 3; else lauf = requestAnimationFrame(s); reihe(); }; lauf = requestAnimationFrame(s);
}
function waehle(i) { // i darf über den Rand laufen, 3 ist wieder WhatsApp
  wahl = ((i % 3) + 3) % 3; clearTimeout(warte); ziele.forEach((e, k) => e.classList.toggle('an', k === wahl)); ziele[0].classList.remove('zaehlt'); gleite(i);
  if (wahl === 0 && menueAn) { void ziele[0].offsetWidth; ziele[0].classList.add('zaehlt'); warte = setTimeout(() => ziele[0].click(), 3000); }
}
window.addEventListener('resize', reihe);
function menue(on) { menueAn = on; $('menue').classList.toggle('zu', !on); B.classList.toggle('menueauf', on); if (on) { close(); unmark(); setPin(false); menueZeigen(); } else { drawn = ''; window.wecken?.(); } waehle(Math.round((pos - 1) / 3) * 3 + 1); }
function menueZeigen() {
  const l = nav() ? null : letzte(); $('letzte').hidden = !l; if (l) { $('letzte').classList.toggle('lief', l.lief); set('letzte', `${icon('uhr')}<span><small>${l.lief ? 'Route fortsetzen' : 'Letzte Route'}${l.stopps.length ? `, ${l.stopps.length} ${l.stopps.length === 1 ? 'Stopp' : 'Stopps'}` : ''}</small><b>${esc(l.ziel.name)}</b></span>`); }
  set('uhr', clock(new Date())); const name = nav() && here()?.name; if (name) set('wo', plate(name)); else if (wo) set('wo', esc(wo.name)); if (!window.gestartet || name || !me || Date.now() - woZeit < 12000 || wo && N.dist(wo.c, me.c) < 80) return;
  woZeit = Date.now(); const c = me.c;
  ask(SEARCH.replace('api/', 'reverse') + '?' + new URLSearchParams({ lat: c[1].toFixed(4), lon: c[0].toFixed(4), lang: 'de' })).then(r => { const p = r.features?.[0]?.properties, n = p && (p.street ?? (p.osm_key === 'highway' ? p.name : null) ?? p.district ?? p.city ?? p.name); if (n) { wo = { name: n, c }; set('wo', esc(n)); } }, () => {});
}
{ let a = null, zieht = false, p0 = 0, v = 0, lx = 0, lt = 0; const e = $('menue'), breit = () => Math.min(innerWidth * (innerWidth > innerHeight ? .33 : .35), 330);
  e.addEventListener('touchstart', t => { a = t.touches.length === 1 ? [t.touches[0].clientX, t.touches[0].clientY] : null; zieht = false; p0 = pos; v = 0; }, { passive: true });
  e.addEventListener('touchmove', t => {
    if (!a) return; const x = t.touches[0].clientX, dx = x - a[0], now = performance.now();
    if (!zieht) { if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(t.touches[0].clientY - a[1])) return; zieht = true; a[0] = x; lx = x; lt = now; cancelAnimationFrame(lauf); clearTimeout(warte); ziele[0].classList.remove('zaehlt'); return; }
    if (now > lt) v = .6 * v + .4 * (x - lx) / (now - lt); lx = x; lt = now; pos = p0 - (x - a[0]) / breit(); reihe();
  }, { passive: true });
  for (const n of ['touchend', 'touchcancel']) e.addEventListener(n, t => { if (a && zieht) { if (t.cancelable) t.preventDefault(); const s = p0 - Math.sign(lx - a[0] || 1), weit = Math.abs(pos - p0) > .32 || Math.abs(v) > .25 && v * (lx - a[0]) > 0; waehle(Math.round(weit ? (Math.abs(pos - p0) > 1.3 ? pos : s) : p0)); } a = null; zieht = false; }); }
{
  // Nach dem Öffnen einer anderen App steht die Auswahl wieder auf der Navigation.
  for (const z of [ziele[0], $('zuspotify')]) z.addEventListener('click', () => { clearTimeout(warte); ziele[0].classList.remove('zaehlt'); setTimeout(() => waehle(1), 900); }); }

// Spotify: Titel und Tasten stehen im Startmenü und beim Fahren über der Fahrtleiste.
const taste = (a, i, l) => `<button data-a="${a}" aria-label="${l}">${icon(i)}</button>`;
function musik() {
  if (document.hidden) return; if (menueAn || S.musik) SP.schauen(); const x = SP.jetzt(), t = x && taste('lzurueck', 'lied1', 'Vorheriger Titel') + taste('lpause', x.an ? 'halt2' : 'spiel', x.an ? 'Pause' : 'Abspielen') + taste('lweiter', 'lied2', 'Nächster Titel');
  const weg = SP.verloren();
  set('lied', esc(x?.titel ?? (SP.verbunden() ? SP.fehler() === 403 ? 'Kein Zugriff' : SP.fehler() ? 'Keine Antwort' : 'Nichts läuft' : weg ? 'Getrennt' : 'Musik'))); set('tasten', t ?? (SP.moeglich() && !SP.verbunden() ? `<button class="verbinden" data-a="spotify">${weg ? 'Neu verbinden' : 'Verbinden'}</button>` : '')); $('musik').hidden = !(S.musik && (x || weg && !nav()));
  if (!x && weg) set('musik', `<i class="bild">${icon('note')}</i><span><b>Spotify ist getrennt</b><small>Einmal neu verbinden</small></span><button class="verbinden" data-a="spotify">Verbinden</button>`);
  if (x) set('musik', `${/^https:\/\//.test(x.bild) ? `<img src="${esc(x.bild)}" alt="">` : `<i class="bild">${icon('note')}</i>`}<span><b>${esc(x.titel)}</b><small>${esc(x.von)}</small></span>${t}`);
}
const lied = was => async () => { const p = SP.steuern(was); musik(); const t = await p; if (t) toast(t); };

// ---------- Standort ----------
// ---------- Tempolimit ohne Route ----------
// Die letzten paar hundert Meter werden einer Straße zugeordnet, höchstens alle vier Sekunden und nur in Bewegung.
let spur = [], frei = null, freiZeit = 0, freiLauf = false;
function freieFahrt(f) {
  if (f.acc > 40 || f.v < 2 || f.course == null) return; const s = spur.at(-1), weit = s ? N.dist(s.c, f.c) : 0;
  if (s && (weit > 250 || f.t - s.t > 2e4)) { spur = []; frei = null; } else if (s && weit < 8) return; spur.push({ c: f.c, t: f.t }); if (spur.length > 14) spur.shift();
  // Abgebogen: Das alte Schild gilt nicht mehr, die neue Straße wird sofort gesucht.
  if (frei && Math.abs(N.delta(frei.h, f.course)) > 50 && N.dist(frei.c, f.c) > 15) { frei = null; spur = spur.slice(-3); freiZeit = Math.min(freiZeit, f.t - 2500); }
  if (frei && N.dist(frei.c, f.c) > 600) frei = null;
  if (!S.spd || menueAn || document.hidden || freiLauf || spur.length < 3 || f.t - freiZeit < (frei?.klasse === 'motorway' ? 7000 : 4000)) return; freiLauf = true; freiZeit = f.t;
  ask(ROUTER + '/trace_attributes', JSON.stringify({ shape: spur.map(p => ({ lat: p.c[1], lon: p.c[0] })), costing: 'auto', shape_match: 'map_snap', trace_options: { gps_accuracy: Math.max(5, Math.min(30, f.acc || 10)), search_radius: 30 }, filters: { attributes: ['edge.names', 'edge.speed_limit', 'edge.road_class', 'edge.end_heading'], action: 'include' } }), 'text/plain')
    .then(r => { const x = N.tempoAus(r, f.course); if (x && me && N.dist(me.c, f.c) < 400) frei = { ...x, c: f.c, h: f.course }; }, () => {}).finally(() => { freiLauf = false; });
}
let standortDa; const standort = new Promise(ja => { standortDa = ja; });
function onFix(f) {
  const first = !me; me = f; if (first) standortDa(); dark = N.isDark(f.c, Date.now());
  if (first) { store.set('ort', f.c.map(x => +x.toFixed(2))); map.jumpTo({ center: f.c }); }
  let rb = null; if (!route && !sim) freieFahrt(f);
  if (track) {
    const p = track.update(f.c, f.acc, f.v > 3 ? f.course : null);
    if (p) {
      prog = p; signalsNear(p.along); const halt = route.etappen[0];
      if (halt && (p.near && p.along > halt.along - 30 || f.v < 1.5 && N.dist(f.c, halt.p.c) < 60)) {
        route.etappen.shift(); stops = stops.filter(s => s !== halt.p); erreicht.push(halt.p); merkeRoute(!sim); track.next(halt.along, route.etappen[0]?.along); pins(); say(`Zwischenstopp erreicht: ${halt.p.name}.`);
      }
      if (p.arrived) return arrive();
      if (p.off) reroute(); else if (p.treu) {
        rb = p.bearing; const i = N.nextIndex(route, p.along), t = voice.prompt(i, route.man[i], route.man[i].along - p.along, f.v); if (t) say(t, route.man[i].ab);
      }
    }
  }
  heading.update(f.course, rb, f.v);
}
const locate = {
  id: null,
  start() {
    if (!navigator.geolocation) return toast('Dieser Browser gibt keinen Standort frei. Öffne die Seite in Safari.', 9e3);
    if (this.id != null) navigator.geolocation.clearWatch(this.id);
    this.id = navigator.geolocation.watchPosition(p => {
      if (sim) return; const { longitude: x, latitude: y, accuracy: acc, speed, heading: h } = p.coords, c = [x, y];
      if (acc > 1000 && !this.hint) { this.hint = 1; toast('Dein Standort ist sehr ungenau. Schalte in den iPhone-Einstellungen für Safari „Genauer Standort“ ein.', 9e3); }
      if (acc > 200 && me) return;
      // Fehlen Tempo oder Richtung, werden sie aus zwei Messungen berechnet.
      const s = last ? (p.timestamp - last.t) / 1000 : 0, d = last ? N.dist(last.c, c) : 0, moved = s > .3 && s < 10 && d > Math.max(4, acc / 3);
      const v = speed >= 0 && speed != null ? speed : moved ? d / s : 0, course = h != null && !isNaN(h) && h >= 0 ? h : moved ? N.bearing(last.c, c) : null;
      if (!last || moved || s >= 10) last = { c, t: p.timestamp };
      onFix({ c, v, course, acc, t: performance.now() });
    }, e => { if (e.code === 1) toast('Der Standort ist gesperrt. Erlaube ihn in den iPhone-Einstellungen unter Datenschutz, Ortungsdienste, Safari-Websites. Klappt es vom Home-Bildschirm nicht, öffne die Seite direkt in Safari.', 15e3); else if (!me) toast('Dein Standort wird noch gesucht.'); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 2e4 });
  } };
let lock = null; // Bildschirm anlassen
const awake = async () => { try { if (!document.hidden && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen'); } catch { /* z. B. Stromsparmodus */ } };
document.addEventListener('visibilitychange', () => { if (document.hidden || !window.gestartet) return; awake(); if (!sim) locate.start(); });

// ---------- Sprache ----------
let german = null; const speech = window.speechSynthesis;
const pick = () => { const v = speech?.getVoices().filter(v => v.lang.replace('_', '-').startsWith('de')) ?? []; german = v.find(x => /siri|premium|enhanced|erweitert/i.test(x.name + x.voiceURI)) ?? v.find(x => /anna/i.test(x.name)) ?? v[0] ?? null; }; pick(); speech?.addEventListener?.('voiceschanged', pick);
/** `still` spricht nur. Vor Autobahnabfahrten steht alles Wichtige im Abfahrtsfeld. */
function say(t, still) { if (!still) toast('🔊 ' + t); if (!S.voice || !speech || ohr) return; if (speech.speaking) speech.cancel(); const u = new SpeechSynthesisUtterance(t.replace(/\b([ABLK]) (\d)/g, '$1$2')); u.lang = 'de-DE'; if (german) u.voice = german; speech.speak(u); }

// ---------- Dienste ----------
async function ask(url, body, type) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 2e4);
  try { const r = await fetch(url, { signal: c.signal, referrerPolicy: 'origin', ...body && { method: 'POST', body, headers: { 'Content-Type': type } } }); if (!r.ok) throw Object.assign(Error('Dienst'), { status: r.status }); return await r.json(); } finally { clearTimeout(t); }
}
const course = () => me.v > 3 ? me.course : null;
const routes = async n => { const via = [...stops], r = N.parseRoutes(await ask(ROUTER + '/route?json=' + encodeURIComponent(JSON.stringify(N.routeRequest(me.c, course(), dest.c, S, n, via.map(p => p.c)))))); for (const x of r) { x.etappen = x.halts.map((along, i) => ({ along, p: via[i] })); x.man.filter(m => m.kind === 'halt').forEach((m, i) => { m.name = via[i]?.name; }); } return r; };
const merken = p => { if (p.name !== 'Punkt auf der Karte') store.set('recent', [p, ...store.get('recent', []).filter(q => q.name + q.detail !== p.name + p.detail)].slice(0, 12)); };
const klage = e => toast(e.status === 400 ? 'Zu diesem Ziel wurde keine Route gefunden.' : navigator.onLine === false ? 'Keine Internetverbindung.' : 'Der Routendienst antwortet gerade nicht. Versuch es gleich noch einmal.', 6e3);
let job = 0;
async function goTo(p, keep = false) {
  if (!me) return toast('Dein Standort wird noch gesucht. Versuch es gleich noch einmal.');
  const was = back ?? { dest, stops }, id = ++job; if (nav()) back = was; dest = p; if (!keep) stops = []; close(); toast('Route wird berechnet …', 2e4); merken(p);
  try { const r = await routes(2); if (id !== job) return; if (!r.length) throw { status: 400 }; options = r; sel = 0; quiet(); drawRoute(); choose(); }
  catch (e) { if (id !== job) return; options = null; ({ dest, stops } = nav() ? was : { dest: null, stops: [] }); back = null; klage(e); }
}
/** Zwischenstopps geändert: Unterwegs geht es sofort auf der neuen Route weiter, vorher erscheint wieder die Auswahl. */
async function replan(old, text) {
  const id = ++job; merkeEntwurf(); toast('Route wird neu berechnet …', 2e4);
  try {
    const r = await routes(2); if (id !== job) return; if (!r.length) throw { status: 400 };
    if (nav() && !options) { const offen = $('sheet').classList.contains('on'); begin(r[0], !!sim); toast(text); if (offen) plan(); } else { options = r; sel = 0; quiet(); drawRoute(); choose(); }
  } catch (e) { if (id !== job) return; stops = old; pins(); klage(e); if (options) choose(); else if ($('sheet').classList.contains('on')) plan(); }
}
function addStop(p, vorn = false) { // vorn = noch vor den anderen Zwischenstopps
  setPin(false); unmark(); close(); if (!dest) return goTo(p); if (stops.length >= 8) return toast('Mehr als acht Zwischenstopps gehen nicht.');
  const old = stops; stops = vorn ? [p, ...stops] : [...stops, p]; merken(p); replan(old, 'Zwischenstopp hinzugefügt. Dein Ziel bleibt am Ende.');
}
function setPin(on) { if (pin === on) return; pin = on; B.classList.toggle('setzen', on); if (on) { close(); quiet(); free = Infinity; moved = true; } else if (!options) follow0(); }
function overview() {
  const b = new maplibregl.LngLatBounds(); for (const r of options) for (const p of r.line.p) b.extend(p); for (const p of stops) b.extend(p.c);
  const h = $('sheet').offsetHeight, unten = Math.min(h + 24, innerHeight - 160); map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); // sonst zählt der Rand der Fahransicht doppelt
  map.fitBounds(b, { padding: { top: Math.max(20, Math.min(nav() && innerWidth < innerHeight ? $('turn').offsetTop + $('turn').offsetHeight + 64 : 64, innerHeight - unten - 50)), left: 84, right: 84, bottom: unten }, bearing: 0, pitch: 0, maxZoom: 16.5, duration: 600 });
}
function begin(r, simulate) {
  options = null; back = null; job++; route = r; track = new N.Tracker(r); prog = track.update(me.c, me.acc, null); voice = new N.Voice(); road = []; signals = []; signalsTo = 0; farFrom = -1; place.along = null; shownSigns = '';
  begun = r.line.length; clearInterval(sim); sim = simulate ? drive(r) : null; merkeRoute(!sim); B.classList.remove('idle'); bar(); follow0(); drawRoute();
  if (r.line.length < 190000 && r.line.p.length < 15000) // Tempolimits sind eine Zugabe, fehlen sie, gibt es kein Schild
    nochmal(() => ask(ROUTER + '/trace_attributes', JSON.stringify({ shape: r.line.p.map(([lon, lat]) => ({ lat, lon })), costing: 'auto', shape_match: 'walk_or_snap', filters: { attributes: ['edge.names', 'edge.speed_limit', 'edge.road_class', 'edge.begin_shape_index', 'edge.end_shape_index', 'shape'], action: 'include' } }), 'text/plain')).then(x => { if (route === r) road = N.parseRoad(x, r.line.length); }, () => {});
}
/** Der Dienst ist manchmal kurz überlastet. Ohne zweiten Versuch fehlte das Tempolimit die ganze Fahrt. */
const nochmal = async (f, n = 3) => { for (let i = 1; ; i++) try { return await f(); } catch (e) { if (i >= n) throw e; await new Promise(r => setTimeout(r, 4000 * i)); } };
const follow0 = () => { free = 0; moved = false; drawn = ''; B.classList.remove('hand'); };
function signalsNear(d) {
  const r = route; if (signalsTo >= r.line.length || d < signalsTo - 3000) return; const from = signalsTo; signalsTo = Math.min(r.line.length, from + N.CHUNK);
  ask(OVERPASS, 'data=' + encodeURIComponent(N.signalQuery(r.line, from)), 'application/x-www-form-urlencoded').then(x => { if (route === r) signals = [...signals, ...N.mergeSignals(x.elements, r.line, from)].slice(-200); }, () => {});
}
async function reroute() {
  if (options || pin || Date.now() - asked < 6000) return; asked = Date.now(); const r = route, id = job; toast('Neue Route wird berechnet …');
  try { const [n] = await routes(0); if (n && route === r && id === job) begin(n, !!sim); } catch { /* nächster Versuch folgt von selbst */ }
}
// ---------- Letzte Route ----------
// Ziel, Zwischenstopps und ihre Reihenfolge werden laufend gemerkt, schon beim Planen. `lief` heißt, dass die App mitten in der Fahrt zugegangen ist.
let erreicht = [];
const ortNur = p => ({ name: p.name, detail: p.detail ?? '', c: p.c });
function merkeRoute(lief) { if (dest) store.set('route', { ziel: ortNur(dest), stopps: (lief ? stops : [...erreicht, ...stops]).map(ortNur), alle: [...erreicht, ...stops].map(ortNur), lief, t: Date.now() }); store.set('entwurf', null); }
function merkeEntwurf() { if (dest && !nav()) store.set('entwurf', { ziel: ortNur(dest), stopps: stops.map(ortNur), alle: stops.map(ortNur), lief: false, t: Date.now() }); }
const letzte = () => { const l = store.get('entwurf') ?? store.get('route'); return l?.ziel ? { ...l, lief: l.lief && Date.now() - l.t < 432e5 } : null; };
const ueber = n => n ? `über ${n} ${n === 1 ? 'Zwischenstopp' : 'Zwischenstopps'}` : 'ohne Zwischenstopp';
/** Beim Start wird gefragt. Nach „Nein“ kommt dieselbe Route nicht noch einmal, sie bleibt aber im Startmenü. */
function fragen() {
  const l = letzte(); if (!l || nav() || l.t === store.get('nein')) return;
  $('nochmal').innerHTML = `<div><b>Möchtest du die letzte Route öffnen?</b><p>${esc(l.ziel.name)}<small>${ueber(l.stopps.length)}</small></p><span><button data-a="nein">Nein</button><button data-a="letzte" class="ja">Ja</button></span></div>`; $('nochmal').classList.add('on');
}
const fragezu = () => $('nochmal').classList.remove('on');
async function letzteRoute() {
  fragezu(); const l = letzte(); if (!l) return toast('Es gibt noch keine letzte Route.'); menue(false); if (nav()) return;
  let id = job; if (!me) { toast('Dein Standort wird noch gesucht, dann öffnet sich deine Route.', 2e4); await standort; if (id !== job || nav() || options) return; }
  stops = l.stopps; erreicht = l.lief ? l.alle.slice(0, l.alle.length - stops.length) : []; if (!l.lief) return goTo(l.ziel, true);
  id = ++job; dest = l.ziel; toast('Deine Route wird fortgesetzt …', 2e4);
  try { const [x] = await routes(0); if (id !== job) return; if (!x) throw { status: 400 }; begin(x, false); toast(`Weiter nach ${l.ziel.name}.`); }
  catch (e) { if (id !== job) return; dest = null; stops = []; klage(e); }
}
function stop() { if (route) merkeRoute(false); erreicht = []; close(); clearInterval(sim); sim = null; route = track = prog = options = back = null; dest = null; stops = []; setPin(false); road = []; signals = []; job++; shownSigns = ''; B.classList.add('idle'); B.classList.remove('abfahren'); bar(); follow0(); drawRoute(); drawSigns(); }
function arrive() { const s = !!sim; stop(); say('Du hast dein Ziel erreicht.'); if (s) last = null; }

/** Probefahrt: fährt die Route ab, ohne dass sich das Handy bewegt. */
function drive(r) {
  let d = 0, v = 0; const step = () => { const m = r.man.find(m => m.along > d + 3), lim = (N.sectionAt(road, d)?.limit ?? 60) / 3.6; v += Math.max(-5, Math.min(3, Math.min(lim, Math.max(6, (m ? m.along - d : 0) / 6)) - v)); d = Math.min(r.line.length, d + v); onFix({ c: r.line.at(d), v, course: d < r.line.length ? N.bearing(r.line.at(d), r.line.at(d + 8)) : null, acc: 5, t: performance.now() }); };
  return setInterval(step, 1000);
}

// ---------- Anzeige ----------
const set = (id, h) => { const e = $(id); if (e._h !== h) { e._h = h; e.innerHTML = h; } };
const plate = s => { const m = number(s); return m ? `<i class="sch ${m[1] === 'A' ? 'a' : ''}">${m[2]}</i>` : esc(s); };
const title = m => m.kind === 'ziel' ? esc(dest?.name ?? 'Ziel') : m.kind === 'halt' ? esc(m.name ?? 'Zwischenstopp') : [m.exit && `Ausfahrt ${esc(m.exit)}`, m.kind === 'kreisel' && m.round ? `${m.round}. Ausfahrt` : '', m.street && plate(m.street)].filter(Boolean).join(' ') || esc(m.toward || m.text);
const clock = t => t.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
let list = false, begun = 1;
/** Kleines Feld vor Autobahnabfahrten. Der rote Satz kommt erst, wenn vorher nachweislich keine andere Abfahrt mehr liegt. */
function abfahrt(m, d) {
  if (m.ab && d < 6000 && !m.gefragt) {
    m.gefragt = true; const von = Math.max(0, m.along - 3000), stueck = route.line.slice(von, Math.min(route.line.length, m.along + 60)), lang = new N.Line(stueck).length;
    nochmal(() => ask(ROUTER + '/trace_attributes', JSON.stringify({ shape: stueck.map(([lon, lat]) => ({ lat, lon })), costing: 'auto', shape_match: 'walk_or_snap', filters: { attributes: ['edge.end_shape_index', 'shape', 'node.type', 'node.intersecting_edge.use', 'node.intersecting_edge.driveability'], action: 'include' } }), 'text/plain')).then(x => { m.davor = N.andereAbfahrten(x, lang, m.along - von)?.map(s => von + s); }, () => {});
  }
  const an = m.ab && d <= 2000 && d > 5 && !list && !options && !pin && !!prog?.treu; B.classList.toggle('abfahren', an); if (!an) return;
  const jetzt = m.along - d, satz = !m.davor ? '' : m.davor.some(s => s > jetzt + 5) ? '<em>Noch nicht abfahren</em>' : '<strong>Bitte nehmen Sie<br>die nächste Abfahrt</strong>';
  set('abfahrt', `<p><b>${N.km(d).join(' ')}</b>${m.exit ? `<i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 21V4M8 15 17 6M11 5.500h6.500V12"/></svg>${esc(m.exit)}</i>` : ''}</p>${satz || `<em>Abfahrt${m.toward ? ' ' + esc(m.toward.split(', ')[0]) : ''}</em>`}`);
}
function hud() {
  const k = Math.round(me.v * 3.6), auf = route ? here() : frei, lim = auf?.limit, m = nextMan();
  $('tempo').hidden = !S.spd; set('spd', `<b>${k}</b>km/h`); $('spd').className = lim && k > lim + 3 ? 'x' : ''; $('lim').className = lim ? '' : auf?.offen ? 'offen' : 'fehlt'; $('lim').textContent = lim || (auf?.offen ? '' : '?'); $('lim').setAttribute('aria-label', lim ? `Tempolimit ${lim}` : auf?.offen ? 'Kein Tempolimit' : 'Tempolimit unbekannt');
  if (route && prog && m) {
    const d = Math.max(0, m.along - (place.along ?? prog.along)), rest = Math.max(0, route.line.length - prog.along), sec = route.time * rest / route.line.length, i = route.man.indexOf(m);
    set('turn', turn(m.kind) + `<div><b>${N.km(d).join(' ')}</b><span class="ti">${title(m)}</span>${m.kind === 'halt' ? '<small>Zwischenstopp</small>' : m.toward ? `<small>Richtung ${esc(m.toward)}</small>` : ''}</div>` + (list ? `<div class="li">${route.man.slice(i + 1, i + (innerHeight < 760 ? 4 : 5)).map((x, j) => `<p>${turn(x.kind)}<span class="ti">${title(x)}</span><em>${N.km(x.along - route.man[i + j].along).join(' ')}</em></p>`).join('') || '<p>Danach kommt nichts mehr, das ist dein Ziel.</p>'}</div>` : ''));
const [km, unit] = N.km(rest);
    set('eta', `<span><b>${clock(new Date(Date.now() + sec * 1000))}</b> Ankunft</span><span class="dauer"><b>${N.minutes(sec)}</b></span><span><b>${km}</b> ${unit}</span>`);
    $('weg').style.transform = `scaleX(${Math.min(1, Math.max(.02, 1 - rest / begun)).toFixed(3)})`;
    abfahrt(m, d);
    set('str', plate(here()?.name ?? '')); set('strasse', plate(here()?.name ?? ''));
  }
  under = innerHeight - $('foot').offsetTop; B.style.setProperty('--u', under + 'px'); B.style.setProperty('--f', Math.round(fahrerY()) + 'px');
  const wide = innerWidth > innerHeight && innerHeight <= 540; B.style.setProperty('--y', nav() && !wide ? $('turn').offsetTop + $('turn').offsetHeight + 10 + 'px' : 'calc(16px + var(--t))');
  const b = N.norm(map.getBearing());
  set('komp', `<svg viewBox="-29 -29 58 58"><g transform="rotate(${-Math.round(b)})">${Array.from({ length: 16 }, (_, i) => `<rect x="-1" y="-26" width="2" height="5" rx="1" fill="currentColor" opacity="${i % 4 ? .35 : .95}" transform="rotate(${i * 22.5})"/>`).join('')}<path d="M0-28 5-20H-5z" fill="#ff453a"/></g></svg>` + ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8]);
  if (S.look === 'auto' && !S.sat && B.classList.contains('day') === night()) restyle();
}
let tt; function toast(s, ms = 5000) { $('toast').textContent = s; $('toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(quiet, ms); } const quiet = () => $('toast').classList.remove('on');
const sheet = h => { const e = $('sheet'); e.innerHTML = '<i class="griff"></i>' + h; e.style.transform = ''; e.classList.add('on'); B.classList.add('offen'); }, close = () => { $('sheet').classList.remove('on'); $('sheet').style.transform = ''; B.classList.remove('offen'); document.activeElement?.blur(); };
const kopf = (t, unter = '', zu = 'zu', von = '') => `<header>${von ? `<button class="rund" data-a="${von}" aria-label="Zurück">${icon('zurueck')}</button>` : ''}<div><h2>${t}</h2>${unter ? `<small>${unter}</small>` : ''}</div><button class="rund" data-a="${zu}" aria-label="Schließen">${icon('x')}</button></header>`;
function bar() { $('bar').innerHTML = [['such', 'such', 'Suchen'], ['ende', 'ende', 'Route beenden', !nav()], ['ton', S.voice ? 'laut' : 'stumm', 'Sprachführung'], ['alt', 'alt', 'Andere Route', !nav()], ['zahn', 'zahn', 'Einstellungen']].map(([a, i, l, x]) => `<button data-a="${a}" aria-label="${l}" class="${i}" ${x ? 'disabled' : ''}>${icon(i)}</button>`).join(''); }

let hits = [], saving = '', typing, ausgang = '';
const row = (p, i, bild = 'pin') => `<button class="row" data-p="${i}"><i class="bild ${bild}">${icon(bild)}</i><span>${esc(p.name)}<small>${esc(p.detail)}</small></span><em>${me ? N.km(N.dist(me.c, p.c)).join(' ') : ''}</em></button>`;
const fest = () => saving && saving !== 'stopp';
function search(slot = '') {
  saving = slot; sheet(kopf(slot === 'stopp' ? 'Zwischenstopp' : slot ? esc(slot) + ' festlegen' : 'Wohin geht es?', slot === 'stopp' ? 'Dein Ziel bleibt am Ende.' : fest() ? 'Bleibt nur auf diesem Gerät gespeichert.' : '', 'zu', slot === 'stopp' ? 'plan' : slot ? 'fertig' : dest ? 'plan' : '') + `<label class="feld">${icon('such')}<input id="q" type="search" enterkeyhint="search" placeholder="Stadt, Straße oder Ort" autocomplete="off" autocorrect="off" aria-label="Ziel">${slot ? '' : `<button data-a="mikro" aria-label="Ziel sprechen">${icon('mikro')}</button>`}</label><div id="hits"></div>`);
  favourites(); $('q').focus();
}
function favourites() {
  const fav = store.get('fav', {}), rec = fest() ? [] : store.get('recent', []); hits = [];
  const f = fest() ? '' : ['Zuhause', 'Arbeit'].map(n => { const b = n === 'Arbeit' ? 'koffer' : 'haus'; return fav[n] ? row({ ...fav[n], name: n, detail: [fav[n].name, fav[n].detail].filter(Boolean).join(', ') }, hits.push({ ...fav[n] }) - 1, b) : saving ? '' : `<button class="row" data-f="${n}"><i class="bild ${b}">${icon(b)}</i><span>${n}<small>Adresse festlegen</small></span><em>${icon('plus')}</em></button>`; }).join('');
  $('hits').innerHTML = (f && `<div class="karte">${f}</div>`) + (rec.length ? `<h3>Letzte Ziele</h3><div class="karte">${rec.map(p => row(p, hits.push(p) - 1, 'uhr')).join('')}</div>` : '');
}
// Deine Route: Zwischenstopps in der Mitte, das Endziel immer ganz unten.
let mehr = false;
function plan() {
  saving = ''; const punkt = (b, name, unter, knopf = '', n = '') => `<div class="halt ${b}"><i class="bild ${b}">${n || icon(b)}</i><span>${esc(name)}<small>${esc(unter)}</small></span>${knopf}</div>`;
  sheet(kopf('Deine Route', stops.length ? stops.length + (stops.length > 1 ? ' Zwischenstopps' : ' Zwischenstopp') : 'Ohne Zwischenstopp', 'planzu') + `<div class="karte reise">${punkt('start', 'Dein Standort', 'Start')}${stops.map((p, i) => punkt('stopp', p.name, p.detail || 'Zwischenstopp', (i ? `<button class="rund" data-h="${i}" aria-label="Nach oben">${icon('hoch')}</button>` : '') + `<button class="rund" data-w="${i}" aria-label="Zwischenstopp entfernen">${icon('x')}</button>`, i + 1)).join('')}
<button class="halt dazu" data-a="mehr" aria-expanded="${mehr}"><i class="bild">${icon('plus')}</i><span>Zwischenstopp hinzufügen</span></button>${mehr ? `<div class="wahl"><button data-a="adresse">${icon('such')}Adresse eingeben</button><button data-a="setzen">${icon('pin')}Position festlegen</button></div>` : ''}${punkt('flagge', dest.name, 'Endziel' + (dest.detail ? ' · ' + dest.detail : ''))}</div><button class="breit" data-a="neu">${icon('such')}Neues Ziel suchen</button>`);
}
async function find(q) {
  if (q.trim().length < 3) return favourites();
  try {
    // Zwei Nachkommastellen reichen, um Treffer in der Nähe zu bevorzugen.
    const r = N.parsePlaces(await ask(SEARCH + '?' + new URLSearchParams({ q, limit: 12, lang: 'de', ...me && { lat: me.c[1].toFixed(2), lon: me.c[0].toFixed(2) } }))); if ($('q')?.value !== q) return;
    hits = r; $('hits').innerHTML = r.length ? `<div class="karte">${r.map((p, i) => row(p, i)).join('')}</div>` : '<p class="note">Dazu wurde nichts gefunden.</p>';
  } catch { if ($('hits')) $('hits').innerHTML = '<p class="note">Die Suche antwortet gerade nicht. Prüfe deine Internetverbindung.</p>'; }
}
// Angetippter Ort oder gehaltene Stelle: erst fragen, dann Routen suchen. Die Adresse kommt nach, sobald der Suchdienst antwortet.
let offered = null, offers = 0;
const unmark = () => { if (!offered) return; offered = null; offers++; farFrom = -1; $('frage').className = ''; drawRoute(); }, dismiss = () => { close(); unmark(); };
async function offer(p, art = '') {
  const id = ++offers; offered = p; farFrom = -1; drawRoute(); quiet(); close();
  const show = () => {
    const far = me && N.km(N.dist(me.c, p.c)).join(' '), teile = p.address?.split(', ') ?? [], name = p.name || teile[0] || 'Position auf der Karte', where = p.name ? p.detail : teile.slice(1).join(', '), stopp = pin || dest && nav();
    $('frage').innerHTML = `<button class="x" data-a="weg" aria-label="Schließen">${icon('x')}</button><b>${esc(name)}</b><small>${[art, far].filter(Boolean).map(esc).join(' · ')}</small>${p.strom ? `<small class="strom">${esc(p.strom)}</small>` : ''}${where ? `<small>${esc(where)}</small>` : ''}${pin ? `<button class="hin" data-a="stopp">${icon('haken')}Bestätigen</button>` : `<button class="hin" data-a="hin">${icon('mitte')}Dorthin</button>${stopp ? `<button class="hin zwei" data-a="stopp">${icon('plus')}Zwischenstopp</button>` : ''}`}`; $('frage').className = 'on'; bubble();
  };
  show();
  try {
    const [q] = N.parsePlaces(await ask(SEARCH.replace('api/', 'reverse') + '?' + new URLSearchParams({ lat: p.c[1].toFixed(5), lon: p.c[0].toFixed(5), lang: 'de' })));
    if (!q || id !== offers || offered !== p || N.dist(q.c, p.c) > 250) return;
    if (p.name) p.detail = /\d/.test(q.name) || !q.detail.includes(',') ? [q.name === p.name ? '' : q.name, q.detail].filter(Boolean).join(', ') : q.detail; else p.address = [q.name, q.detail].filter(Boolean).join(', ');
    show();
  } catch { /* ohne Adresse geht es auch */ }
}
// Das kleine Feld hängt an der angetippten Stelle und wandert mit der Karte.
function bubble() {
  if (!offered) return; const e = $('frage'), q = map.project(offered.c), w = e.offsetWidth, h = e.offsetHeight, top = nav() ? $('turn').offsetTop + $('turn').offsetHeight + 8 : 12;
  const below = q.y - h - 26 < top, x = Math.max(10, Math.min(innerWidth - w - 10, q.x - w / 2)), y = Math.max(top, Math.min(innerHeight - under - h - 8, below ? q.y + 26 : q.y - h - 26));
  e.style.transform = `translate(${x}px,${y}px)`; e.style.setProperty('--z', Math.max(20, Math.min(w - 20, q.x - x)) + 'px'); e.classList.toggle('unten', below);
  e.classList.toggle('los', Math.abs((below ? y - 26 : y + h + 26) - q.y) > 3 || q.x < 6 || q.x > innerWidth - 6);
}
function choose() {
  merkeEntwurf();
  sheet(kopf(esc(dest.name), stops.length ? 'über ' + stops.map(p => esc(p.name)).join(', ') : esc(dest.detail ?? ''), 'abbruch') + `<div class="karte wege">${options.map((r, i) => `<button class="row" data-r="${i}" aria-pressed="${i === sel}"><span><b>${N.minutes(r.time)}</b><small>${[r.via && 'über ' + esc(r.via), r.toll && 'Maut'].filter(Boolean).join(' · ')}</small></span>${options.length > 1 && r.time === Math.min(...options.map(o => o.time)) ? '<u>Schnellste</u>' : ''}<em>${N.km(r.line.length).join(' ')}</em></button>`).join('')}</div><button class="breit" data-a="plan">${icon('plus')}${stops.length ? 'Zwischenstopps bearbeiten' : 'Zwischenstopp hinzufügen'}</button><div class="go"><button class="alt sprich" data-a="mikro" aria-label="Sprechen">${icon('mikro')}</button><button class="alt" data-a="probe">Probefahrt</button><button data-a="los">${icon('mitte')}Los</button></div><p class="note">Die Fahrzeit berücksichtigt keinen aktuellen Verkehr.</p>`); overview();
}
// ---------- Route per Sprache ----------
const Hoeren = window.SpeechRecognition ?? window.webkitSpeechRecognition, mikro = $('mikro'), BEISPIELE = ['Navigiere nach Köln', 'Bring mich nach Hause', 'Nächste Tankstelle', 'Ladesäule am Ziel'];
let ohr = null, gehoert = '', stille = 0;
const ohrZu = () => { clearTimeout(stille); const o = ohr; ohr = null; try { o?.abort(); } catch { /* schon beendet */ } $('hoeren').className = ''; mikro.classList.remove('an'); };
const ohrZeigen = (kopf, text, feld = false) => { $('hoeren').innerHTML = `<button class="x" data-a="ohrzu" aria-label="Schließen">${icon('x')}</button><i class="wellen"><i></i><i></i><i></i><i></i><i></i></i><b>${esc(kopf)}</b>${feld ? '<input id="diktat" type="text" enterkeyhint="go" placeholder="Ziel sprechen oder tippen" autocomplete="off" autocorrect="off" aria-label="Ziel">' : ''}<small>${esc(text)}</small>`; $('hoeren').className = 'on' + (feld ? ' tippen' : ''); };
/** Ohne Spracherkennung, etwa vom Home-Bildschirm gestartet, hilft das Mikrofon der Tastatur. */
function diktat(grund) { ohrZu(); ohrZeigen('Wohin möchtest du?', grund, true); $('diktat').focus(); }
function zuhoeren() {
  if (ohr) return fertigGehoert(); if ($('hoeren').className) return ohrZu(); speech?.cancel(); unmark(); setPin(false); quiet(); gehoert = '';
  if (!Hoeren || navigator.standalone) return diktat('Tippe auf das Mikrofon deiner Tastatur und sprich dein Ziel. In Safari geöffnet hört die App direkt zu.');
  const o = ohr = new Hoeren(); o.lang = 'de-DE'; o.interimResults = true; o.continuous = false; o.maxAlternatives = 1;
  ohrZeigen('Wohin möchtest du?', 'Zum Beispiel: „' + BEISPIELE[Math.floor(Math.random() * BEISPIELE.length)] + '“'); mikro.classList.add('an');
  const warten = ms => { clearTimeout(stille); stille = setTimeout(() => { if (ohr === o) fertigGehoert(); }, ms); }; warten(9000);
  o.onresult = e => { if (ohr !== o) return; gehoert = [...e.results].map(r => r[0].transcript).join(' ').trim(); if (!gehoert) return; $('hoeren').querySelector('b').textContent = gehoert; $('hoeren').classList.add('text'); warten([...e.results].every(r => r.isFinal) ? 500 : 1700); };
  o.onerror = e => { if (ohr !== o || e.error === 'aborted') return; if (/not-allowed|service/.test(e.error)) diktat('Safari darf nicht zuhören. Erlaube das Mikrofon und schalte in den iPhone-Einstellungen Siri oder die Diktierfunktion ein. Bis dahin geht das Mikrofon der Tastatur.'); else if (e.error === 'network') diktat('Die Spracherkennung ist gerade nicht erreichbar.'); else fertigGehoert(); };
  o.onend = () => { if (ohr === o) fertigGehoert(); };
  try { o.start(); } catch { diktat('Die Spracherkennung startet gerade nicht.'); }
}
function fertigGehoert() { const t = gehoert; ohrZu(); if (t) ausfuehren(t); else toast('Ich habe nichts gehört. Tippe noch einmal auf das Mikrofon.'); }
const OSM = { tank: 'amenity:fuel', markt: 'shop:supermarket', parken: 'amenity:parking' }, KURZ = { tank: 'Tankstelle', markt: 'Supermarkt', parken: 'Parkplatz' };
/** Passende Orte rund um eine Stelle. Ladesäulen kommen aus dem eigenen Register und passen zum gewählten Stecker. */
async function orteBei(typ, c) {
  if (typ === 'laden') {
    const keys = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) keys.push((Math.floor(c[0] / .3) + i) + '-' + (Math.floor(c[1] / .2) + j));
    const all = await Promise.all(keys.map(k => fetch('laden/' + k + '.json').then(r => r.ok ? r.json() : null, () => null)));
    return all.flatMap(f => f ? f.s.filter(s => passt(s).length).map(s => ({ name: f.b[s[2]], detail: 'Ladestation, ' + kiloWatt(Math.max(...passt(s).map(i => s[4 + 2 * i]))), c: [s[0], s[1]] })) : []);
  }
  // Unterwegs wird auch weiter vorn auf der Route gesucht.
  const um = [c], v = nav() && prog && c !== dest?.c ? prog.along : null; if (v != null) for (const d of [6000, 15000, 30000]) if (v + d < route.line.length) um.push(route.line.at(v + d));
  const bei = async (r, n) => (await Promise.all(um.map(q => ask(SEARCH.replace('api/', 'reverse') + '?' + new URLSearchParams({ lat: q[1].toFixed(3), lon: q[0].toFixed(3), radius: r, limit: n, lang: 'de', osm_tag: OSM[typ] })).then(N.parsePlaces)))).flat().map(p => ({ ...p, detail: [KURZ[typ], p.detail].filter(Boolean).join(', ') }));
  const l = await bei(8, 30); return l.length ? l : bei(40, 10);
}
const suchen = async (q, c) => N.parsePlaces(await ask(SEARCH + '?' + new URLSearchParams({ q, limit: 12, lang: 'de', ...c && { lat: c[1].toFixed(2), lon: c[0].toFixed(2) } })));
/** Der günstigste Ort: auf der Route voraus und nah an der Strecke, sonst der nächste. Hinter dem Auto zählt weniger. */
function bester(l, c, amZiel) {
  const wert = p => { const d = N.dist(c, p.c); if (amZiel) return d; if (nav() && prog) { const q = route.line.project(p.c, prog.along, prog.along + 40000); return q && q.lateral < 1500 && q.along > prog.along + 250 ? q.along - prog.along + 4 * q.lateral : 20000 + d * 3; } return me.v > 6 && me.course != null && Math.abs(N.delta(me.course, N.bearing(c, p.c))) > 100 ? d * 2 : d; };
  return l.map(p => [wert(p), p]).sort((a, b) => a[0] - b[0])[0]?.[1];
}
async function ausfuehren(text) {
  const b = befehl(text); if (!b) return toast('Das habe ich nicht verstanden. Sag zum Beispiel: Navigiere nach Köln.'); if (b.art === 'nichts') return;
  if (b.art === 'los') return options ? act.los() : toast('Sag zuerst, wohin es gehen soll.'); if (b.art === 'ende') return options ? act.abbruch() : nav() ? act.ende() : toast('Es läuft gerade keine Route.'); if (b.art === 'letzte') return letzteRoute(); if (b.art === 'andere') return dest ? act.alt() : toast('Es läuft gerade keine Route.');
  if (menueAn) menue(false); if (!me) return toast('Dein Standort wird noch gesucht. Versuch es gleich noch einmal.'); if (options && nav()) act.abbruch();
  const hin = (p, vorn) => { if (nav() && (b.stopp || vorn)) addStop(p, true); else goTo(p); };
  if (b.art === 'daheim') { const p = store.get('fav', {})[b.name]; if (p) return hin({ ...p }); toast(`Lege zuerst die Adresse für ${b.name} fest.`); return search(b.name); }
  const id = ++job, was = b.art === 'nah' ? ORTSNAME[b.typ] : b.ziel; toast(`„${was}“ wird gesucht …`, 2e4);
  try {
    const amZiel = b.amZiel && dest, c = amZiel ? dest.c : place.c ?? me.c, l = b.art === 'nah' ? await orteBei(b.typ, c) : await suchen(b.ziel, c); if (id !== job) return;
    let p = b.art === 'nah' || b.nah ? bester(l, c, amZiel) : l[0]; if (b.art === 'nah' && p && N.dist(c, p.c) > 60000) p = null;
    if (!p) { quiet(); search(); $('q').value = was; $('hits').innerHTML = '<p class="note">Dazu wurde nichts gefunden. Du kannst das Ziel hier anpassen.</p>'; return; }
    // Unterwegs wird eine Tankstelle oder Ladesäule zum Zwischenstopp, das eigentliche Ziel bleibt. Am Ziel selbst ist sie das neue Ende.
    hin(p, b.art === 'nah' && !amZiel);
  } catch { if (id === job) toast('Die Suche antwortet gerade nicht. Versuch es gleich noch einmal.'); }
}
const seg = (k, o) => `<div class="seg">${o.map(([v, t]) => `<button data-k="${k}" data-v="${v}" aria-pressed="${String(S[k]) === String(v)}">${t}</button>`).join('')}</div>`, line = (t, h, b) => `<div class="set"><i class="bild ${b}">${icon(b)}</i><span>${t}</span>${h}</div>`, tog = (k, t, b) => line(t, `<button class="tog" role="switch" data-t="${k}" aria-checked="${!!S[k]}" aria-label="${t}"><i></i></button>`, b);
function settings() {
  const y = $('sheet').scrollTop;
  const gruppe = (t, ...z) => `<h3>${t}</h3><div class="karte">${z.join('')}</div>`;
  sheet(kopf('Einstellungen') + gruppe('Karte', line('Kartentyp', seg('sat', [[0, 'Karte'], [1, 'Satellit']]), 'karte'), line('Darstellung', seg('bau', [[0, 'Weich'], [1, 'Immersiv']]), 'stadt'), line('Design', seg('look', [['night', 'Nacht'], ['day', 'Tag'], ['auto', 'Auto']]), 'mond'), line('Ansicht', seg('d3', [[0, '2D'], [1, '3D']]), 'wuerfel'), tog('poi', 'Orte auf der Karte', 'pin'), tog('leben', 'Lebendige Karte', 'funkeln'))
    + (SP.moeglich() ? gruppe('Spotify', `<button class="set" data-a="spotify"><i class="bild start">${icon('note')}</i><span>${SP.verbunden() ? 'Verbunden' : SP.verloren() ? 'Neu verbinden' : 'Mit Spotify verbinden'}<small>${SP.verbunden() ? 'Tippen zum Trennen' : SP.verloren() ? 'Die Anmeldung ist abgelaufen' : 'Zeigt den laufenden Titel'}</small></span>${icon('vor')}</button>`, ...SP.verbunden() ? [tog('musik', 'Titel beim Fahren', 'mitte')] : []) : '')
    + gruppe('Ladesäulen', `<div class="set hoch"><i class="bild blitz">${icon('blitz')}</i><span>Stecker<small>Die Karte zeigt nur passende Ladesäulen.</small></span><div class="seg viele">${['Typ 2', 'CCS', 'CHAdeMO', 'Schuko'].map((t, i) => `<button data-s="${i}" aria-pressed="${!!(S.stecker >> i & 1)}">${t}</button>`).join('')}</div></div>`)
    + gruppe('Adressen', ...['Zuhause', 'Arbeit'].map(n => { const p = store.get('fav', {})[n], b = n === 'Arbeit' ? 'koffer' : 'haus'; return `<button class="set" data-f="${n}" data-von="zahn"><i class="bild ${b}">${icon(b)}</i><span>${n}<small>${p ? esc([p.name, p.detail].filter(Boolean).join(', ')) : 'Adresse festlegen'}</small></span>${icon('vor')}</button>`; }))
    + gruppe('Sicherung', `<button class="set" data-a="sichern"><i class="bild haken">${icon('sichern')}</i><span>Sicherung speichern<small>Als Datei, zum Beispiel in iCloud Drive</small></span>${icon('vor')}</button>`, `<button class="set" data-a="laden"><i class="bild haken">${icon('holen')}</i><span>Sicherung laden<small>Adressen, letzte Ziele und Einstellungen</small></span>${icon('vor')}</button>`)
    + gruppe('Pfeil', line('Farbe', `<div class="seg farben">${[[0, 'Blau'], [1, 'Mercedes-Rot']].map(([v, t]) => `<button data-k="rot" data-v="${v}" aria-pressed="${S.rot === v}"><i class="f${v}"></i>${t}</button>`).join('')}</div>`, 'farbe'))
    + gruppe('Fahrt', tog('auto', 'Auto-Zoom', 'such'), tog('spd', 'Tempo und Tempolimit', 'tacho'), tog('voice', 'Sprachführung', 'laut')) + gruppe('Route', tog('toll', 'Maut vermeiden', 'maut'), tog('bab', 'Autobahnen vermeiden', 'bahn'))
    + '<p class="note">Karte: OpenFreeMap, OpenMapTiles. Daten: OpenStreetMap. Ladesäulen: Bundesnetzagentur.de, Ladesäulenregister (CC BY 4.0), Stand 08.12.2026, bearbeitet, ohne Angabe, ob gerade frei. Für Route, Suche, Ampeln und das Tempolimit gehen dein Standort, deine Ziele und angetippte Stellen an Valhalla (FOSSGIS), Photon (komoot) und Overpass. Sprichst du ein Ziel, wandelt Apple oder dein Browser die Sprache in Text um, danach geht nur das Ziel an die Suche. Mit Spotify spricht die App nur, wenn du sie verbindest. Adressen, letzte Ziele und die letzte Route bleiben auf diesem Gerät, dort doppelt gespeichert. In der Sicherungsdatei stehen deine Adressen, gib sie deshalb nicht weiter.</p>');
  $('sheet').scrollTop = y;
}
const ort = p => p.name ? p : { name: p.address?.split(', ')[0] || 'Punkt auf der Karte', detail: p.address?.split(', ').slice(1).join(', ') ?? '', c: p.c };
/** Die Datei überlebt alles auf dem Gerät und bringt die Adressen auch von Safari zum Home-Bildschirm oder auf ein neues iPhone. */
async function dateiSichern() {
  const f = new File([packen()], 'Navigation-Sicherung.json', { type: 'application/json' });
  if (navigator.canShare?.({ files: [f] })) try { await navigator.share({ files: [f] }); return toast('Sicherung übergeben.'); } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); toast('Die Sicherung liegt bei deinen Downloads.');
}
$('datei').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const r = f.size < 1e6 ? auspacken(await f.text(), { fav: store.get('fav', {}), recent: store.get('recent', []), set: S, route: store.get('route', null) }, MUSTER) : null;
  if (!r) return toast('Das ist keine Sicherung dieser App.', 6e3);
  for (const k of ['fav', 'recent', 'route']) if (r[k]) store.set(k, r[k]); Object.assign(S, r.set); save(); B.classList.toggle('rot', !!S.rot); B.classList.toggle('leben', !!S.leben); drawn = ''; restyle(); bar(); settings();
  toast(`Sicherung geladen: ${r.adressen} ${r.adressen === 1 ? 'Adresse' : 'Adressen'}, ${r.ziele} letzte ${r.ziele === 1 ? 'Ziel' : 'Ziele'} und deine Einstellungen.`, 7e3);
});
const act = {
  mikro: zuhoeren, ohrzu: ohrZu,
  lzurueck: lied('zurueck'), lpause: lied('pause'), lweiter: lied('weiter'), spotify() { if (SP.verbunden()) { SP.trennen(); settings(); } else if (nav()) toast('Verbinde Spotify am besten vor der Fahrt. Beende dafür zuerst die Route.'); else SP.anmelden(); },
  menue: () => menue(true), navi: () => menue(false), menuesuche() { menue(false); act.such(); },
  heimweg() { const p = store.get('fav', {}).Zuhause; if (p && !me) return toast('Dein Standort wird noch gesucht. Versuch es gleich noch einmal.'); menue(false); if (p) goTo({ ...p }); else { ausgang = 'menue'; search('Zuhause'); } },
  fertig() { const a = ausgang; ausgang = ''; if (a === 'menue') menue(true); else if (a === 'zahn') settings(); else search(); },
  such: () => { unmark(); setPin(false); if (dest) { mehr = false; plan(); } else search(); }, zu() { if (options) choose(); else dismiss(); }, weg: unmark, neu: () => search(), plan() { if (options) mehr = !stops.length; plan(); }, planzu() { if (options) choose(); else close(); },
  mehr() { mehr = !mehr; plan(); }, adresse: () => search('stopp'), setzen: () => setPin(true), setzenweg() { unmark(); setPin(false); plan(); }, stopp() { const p = offered; if (p) addStop(ort(p)); }, hin() { const p = offered; unmark(); if (p) goTo(ort(p)); }, zahn: () => { unmark(); setPin(false); settings(); }, mitte: follow, liste() { list = !list; hud(); },
  ende() { stop(); toast('Route beendet.'); }, ton() { S.voice = +!S.voice; save(); if (!S.voice) speech?.cancel(); bar(); toast(S.voice ? 'Sprachführung ein' : 'Sprachführung stumm'); },
  alt: () => dest && goTo(dest, true), d3() { S.d3 = +!S.d3; save(); follow0(); if (immersiv()) restyle(); else drawSigns(); },
  abbruch() { options = null; job++; if (!nav()) { dest = null; stops = []; store.set('entwurf', null); } else if (back) ({ dest, stops } = back); back = null; close(); farFrom = -1; follow0(); drawRoute(); },
  letzte: letzteRoute, nein() { store.set('nein', letzte()?.t); fragezu(); }, sichern: dateiSichern, laden: () => $('datei').click(),
  los() { const r = options[sel]; if (!nav()) erreicht = []; close(); if (sim) { clearInterval(sim); sim = null; } begin(r, false); }, probe() { const r = options[sel]; if (!nav()) erreicht = []; close(); begin(r, true); toast('Probefahrt: Die Route wird von selbst abgefahren.'); } };
// Ruhe: Nach zehn Sekunden ohne Benutzung wird die Bedienleiste kleiner, Kompass und Menüknopf werden durchsichtig.
// Der erste Tipp holt sie zurück, erst der nächste wählt aus.
const ruhe = {}, RUHE = 1e4;
function wecken(g) { for (const k of g ? [g] : ['unten', 'oben']) { clearTimeout(ruhe[k]); B.classList.remove('ruhe-' + k); ruhe[k] = setTimeout(() => B.classList.add('ruhe-' + k), RUHE); } }
window.wecken = wecken;
B.addEventListener('click', e => {
  const g = e.target.closest('#bar') ? 'unten' : e.target.closest('#komp,#heim') ? 'oben' : ''; if (!g) return;
  const schlief = B.classList.contains('ruhe-' + g); wecken(g); if (schlief && e.detail) { e.stopPropagation(); e.preventDefault(); } // e.detail ist 0 bei Tastatur und VoiceOver
}, true);
B.addEventListener('click', e => {
  const b = e.target.closest('button'), q = b?.dataset; if (!b) return;
  if (q.a) act[q.a]();
  else if (q.p) { const p = hits[q.p]; if (fest()) { store.set('fav', { ...store.get('fav', {}), [saving]: p }); toast(saving + ' gespeichert.'); act.fertig(); } else if (saving) addStop(p); else goTo(p); }
  else if (q.w || q.h) { const old = stops, i = +(q.w ?? q.h); stops = [...stops]; if (q.w) stops.splice(i, 1); else stops.splice(i - 1, 0, ...stops.splice(i, 1)); plan(); replan(old, q.w ? 'Zwischenstopp entfernt.' : 'Reihenfolge geändert.'); }
  else if (q.f) { ausgang = q.von ?? ''; search(q.f); } else if (q.r) { sel = +q.r; drawRoute(); choose(); }
  else if (q.s) { const neu = S.stecker ^ 1 << +q.s; if (!neu) return toast('Mindestens ein Stecker bleibt ausgewählt.'); S.stecker = neu; save(); laden(true); settings(); }
  else if (q.k) { S[q.k] = q.k === 'look' ? q.v : +q.v; if (q.k === 'bau' && S.bau) S.d3 = 1; save(); if (q.k === 'rot') B.classList.toggle('rot', !!S.rot); if (q.k === 'look' || q.k === 'sat' || q.k === 'rot' || q.k === 'bau' || q.k === 'd3' && immersiv()) { drawn = ''; restyle(); } else { drawn = ''; drawSigns(); } settings(); }
  else if (q.t) { S[q.t] = +!S[q.t]; save(); if (q.t === 'auto') { fixed = cam; store.set('zoom', fixed); } if (q.t === 'poi' || q.t === 'leben') restyle(); B.classList.toggle('leben', !!S.leben); bar(); settings(); }
});
B.addEventListener('input', e => { if (e.target.id === 'q') { clearTimeout(typing); typing = setTimeout(() => find(e.target.value), 350); } });
B.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'diktat') { const t = e.target.value; ohrZu(); if (t.trim()) ausfuehren(t); } if (e.key === 'Enter' && e.target.id === 'q') { clearTimeout(typing); find(e.target.value); e.target.blur(); } });
document.addEventListener('gesturestart', e => e.preventDefault());

// Blätter lassen sich am oberen Rand nach unten wegziehen.
{ const e = $('sheet'); let y = null, d = 0;
  e.addEventListener('touchstart', t => { y = t.touches.length === 1 && t.target.closest('.griff,header') ? t.touches[0].clientY : null; d = 0; }, { passive: true });
  e.addEventListener('touchmove', t => { if (y == null) return; d = Math.max(0, t.touches[0].clientY - y); e.style.transition = 'none'; e.style.transform = `translateY(${d}px)`; }, { passive: true });
  for (const n of ['touchend', 'touchcancel']) e.addEventListener(n, () => { if (y == null) return; y = null; e.style.transition = ''; e.style.transform = ''; if (d > 90) e.querySelector('header .rund:last-child')?.click(); }); }
$('mitte').innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 2 20 21 12 17 4 21Z"/></svg>Neu zentrieren'; bar(); B.classList.toggle('rot', !!S.rot); B.classList.toggle('day', !night()); B.classList.toggle('immersiv', immersiv()); B.classList.toggle('flach', !S.d3); B.classList.toggle('leben', !!S.leben);
// Der Tipp auf die Startanimation (start.js) gibt Standort, Sprache und wachen Bildschirm frei.
const begonnen = () => { locate.start(); awake(); if (!nav() && !options && !/[?&]state=/.test(location.search)) fragen(); }; window.addEventListener('getippt', awake);
$('heim').innerHTML = icon('raster'); mikro.innerHTML = icon('mikro'); menue(true);
SP.rueckkehr().then(r => { if (r) toast(r === 'ok' ? 'Spotify ist verbunden.' : 'Die Anmeldung bei Spotify hat nicht geklappt. Versuch es noch einmal.', 7e3); if (r) fragen(); });
if (window.gestartet) begonnen(); else window.addEventListener('gestartet', begonnen, { once: true });
requestAnimationFrame(frame);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
// Dunkelmodus-Erweiterungen färben die Bedienung um, obwohl sie schon dunkel ist. Die Seite bittet sie, das zu lassen. Klappt es nicht, erfährt man, woran es liegt.
setTimeout(() => {
  const e = document.createElement('i'); e.style.cssText = 'position:absolute;width:0;height:0;color:#fff;background-color:#fff'; e.className = 'probe'; B.append(e); setTimeout(() => {
    const c = getComputedStyle(e), fremd = c.backgroundColor !== 'rgb(255, 255, 255)' || c.color !== 'rgb(255, 255, 255)' || c.filter !== 'none' || getComputedStyle(document.documentElement).filter !== 'none'; e.remove();
    if (fremd) toast('Eine Dunkelmodus-Erweiterung in Safari verfälscht die Farben. Tippe links in der Adressleiste auf das Puzzle-Symbol und schalte sie für diese Seite aus.', 15e3);
  }, 1500);
}, 12e3);
