// Web-Testversion der Navigations-App: echte Karte, GPS, Suche, Route und Ansagen.
import * as N from './nav.js';
import { icon, turn, ORT } from './icons.js';

const $ = id => document.getElementById(id), B = document.body;
const ROUTER = 'https://valhalla1.openstreetmap.de', SEARCH = 'https://photon.komoot.io/api/', OVERPASS = 'https://overpass-api.de/api/interpreter';
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('nav-' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('nav-' + k, JSON.stringify(v)); } catch { /* privater Modus */ } } };
const S = { sat: 0, look: 'night', d3: 1, auto: 1, car: 0, rot: 0, leben: 1, poi: 1, spd: 1, voice: 1, toll: 0, bab: 0, ...store.get('set', {}) };
if (!store.get('schraeg')) { S.d3 = 1; store.set('schraeg', 1); } // schräger Blick ist seit dem Umbau der Karte der Standard
if (!store.get('pfeil')) { S.car = 0; store.set('pfeil', 1); } // der Pfeil im Ring ersetzt das Auto auf der Karte
const save = () => store.set('set', S);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const STIL = await (await fetch('stil.json')).json();

// ---------- Zustand ----------
let me = null;            // letzte Messung {c, course, v, acc, t}
let route = null, track = null, prog = null, road = [], dest = null, options = null, sel = 0, sim = null, signals = [], signalsTo = 0;
let heading = new N.Heading(), voice = new N.Voice(), cam = 550, fixed = store.get('zoom', 900), dark = true, asked = 0, last = null;
let free = 0;             // bis wann die Karte von Hand verschoben bleibt
const nav = () => !!route;

// ---------- Karte ----------
const empty = { type: 'FeatureCollection', features: [] }, feat = (geometry, properties = {}) => ({ type: 'Feature', geometry, properties });
const lineOf = p => p.length > 1 ? feat({ type: 'LineString', coordinates: p }) : empty, dots = p => ({ type: 'FeatureCollection', features: p.map(c => feat({ type: 'Point', coordinates: c })) });
const night = () => S.sat || S.look === 'night' || S.look === 'auto' && dark;
function style() {
  const sources = { map: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } };
  for (const k of ['route', 'route-fern', 'route-alternatives', 'target', 'ampeln', 'manoever']) sources[k] = { type: 'geojson', data: empty };
  let layers = structuredClone(STIL[night() ? 'night' : 'day']).filter(l => (S.poi || l.id !== 'poi') && (S.leben || !l.id.startsWith('baum')) && !(S.sat && (l.type === 'background' || l.source === 'map' && l.type !== 'symbol')));
  if (S.sat) {
    // Luftbilder sind im Browser nur von einem anderen Anbieter als Apple möglich.
    sources.bild = { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 18, attribution: 'Luftbild: Esri, Maxar, Earthstar Geographics' };
    layers.unshift({ id: 'grund', type: 'background', paint: { 'background-color': '#1d2620' } }, { id: 'bild', type: 'raster', source: 'bild' });
  }
  // Der ferne Teil der Route liegt in einer eigenen Quelle, damit unterwegs nur das nahe Stück neu gezeichnet wird.
  // Mercedes-Rot färbt Route und Abbiegepfeil passend zum Fahrer-Pfeil.
  if (S.rot) for (const l of layers) { const f = { route: night() ? '#e3303c' : '#c8101c', 'route-casing': '#5e0a12', 'route-schein': '#ff3b47', 'pfeil-rand': '#5e0a12' }[l.id]; if (f) l.paint['line-color'] = f; }
  const at = layers.findIndex(l => l.id === 'route-casing');
  layers.splice(at, 0, ...layers.filter(l => l.source === 'route').map(l => ({ ...structuredClone(l), id: l.id + '-fern', source: 'route-fern' })));
  // Weiches Licht von schräg hinten, damit runde Wände sanft verlaufen
  return { version: 8, sources, layers, light: { anchor: 'viewport', position: [1.5, 205, 50], color: '#ffffff', intensity: night() ? .28 : .2 } };
}
// Kacheln werden im Hintergrund geglättet. Klappt das nicht, erscheint die ungeglättete Karte.
const weich = await maplibregl.importScriptInWorkers(new URL('weich.js', location.href).href).then(() => true, () => false);
const map = new maplibregl.Map({ transformRequest: (url, type) => weich && type === 'Tile' && url.includes('tiles.openfreemap.org') ? { url: url.replace('https:', 'weich:') } : undefined, container: 'map', style: style(), center: me?.c ?? store.get('ort', [10.2, 51.2]), zoom: store.get('ort') ? 15 : 5.2, maxZoom: 19, maxPitch: 70, attributionControl: false, fadeDuration: 120, pitchWithRotate: false });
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
map.on('styleimagemissing', ({ id }) => {
  if (map.hasImage(id)) return;
  if (SIGN[id]) return SIGN[id](id);
  const o = ORT[id.replace('poi-', '')]; if (!o) return;
  sign(id, 32, 32, knopf(o[0], o[1]), { k: 2.5 });
});
let ready = false, shownSigns = '', farFrom = -1;
const put = (id, d) => map.getSource(id)?.setData(d);
map.on('style.load', () => { ready = true; shownSigns = ''; farFrom = -1; drawRoute(); drawSigns(); });
const restyle = () => { ready = false; map.setStyle(style(), { diff: false }); B.classList.toggle('day', !night() ); };
// Kartenschrift: erst laden, dann einmal neu beschriften
Promise.all(['Medium', 'Bold'].map(w => document.fonts.load(`16px "Inter ${w}"`, 'Aäß'))).then(restyle, () => {});

const NEAR = 15000, STEP = 5000;
function drawRoute() {
  if (!ready) return;
  if (options) {
    put('route', lineOf(options[sel].soft.line.p)); put('route-fern', empty);
    put('route-alternatives', { type: 'FeatureCollection', features: options.filter((_, i) => i !== sel).map(r => lineOf(r.soft.line.p)) });
    put('target', dots([options[sel].line.p.at(-1)])); farFrom = -1; return;
  }
  if (!nav()) { for (const k of ['route', 'route-fern', 'route-alternatives']) put(k, empty); put('target', offered ? dots([offered.c]) : empty); farFrom = -1; return; }
  const d = place.along ?? 0, base = Math.floor(d / STEP) * STEP + NEAR;
  if (base !== farFrom) { farFrom = base; put('route-alternatives', empty); put('route-fern', lineOf(route.soft.slice(base, Infinity))); put('target', dots([route.line.p.at(-1), ...offered ? [offered.c] : []])); }
  put('route', lineOf(route.soft.slice(d, base)));
}
const here = () => prog && N.sectionAt(road, prog.along), nextMan = () => route && prog && route.man[N.nextIndex(route, prog.along)];
const number = s => /^([AB]) ?(\d+)$/.exec(s ?? '');
function arrowAt(d) {
  const p = route.soft.slice(Math.max(0, d - 22), d + 24), end = Math.min(route.line.length, d + 24);
  return p.length < 2 ? empty : { type: 'FeatureCollection', features: [lineOf(p), feat({ type: 'Point', coordinates: p.at(-1) }, { h: N.bearing(route.soft.at(end - 5), p.at(-1)) })] };
}
function drawSigns() {
  if (!ready) return;
  const m = nextMan(), key = [nav(), S.d3, m?.along, signals.length].join('|');
  if (key === shownSigns) return; shownSigns = key;
  const show = (id, v) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
  for (const l of ['haus-3d', 'dach1', 'dach2', 'schatten1', 'schatten2', 'schatten3']) show(l, S.d3); show('haus', !S.d3);
  put('manoever', m && m.kind !== 'ziel' ? arrowAt(m.along) : empty);
  put('ampeln', nav() ? dots(signals) : empty);
}

// Von Hand verschieben und zoomen. Unterwegs folgt die Karte nach zehn Sekunden wieder dem Auto.
const touched = e => { if (!e.originalEvent || !me) return; free = nav() ? performance.now() + 1e4 : Infinity; B.classList.add('hand'); };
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
const scale = () => (S.d3 ? .7 : 1) * Math.min(1, .6 + .4 * innerHeight / 800);
// Liegt ein Finger auf der Karte, hält das Folgen an. Sonst bricht jede Kamerabewegung die Geste ab.
let held = 0; const box = map.getCanvasContainer();
for (const t of ['touchstart', 'mousedown', 'wheel']) box.addEventListener(t, () => { held = performance.now() + (t === 'wheel' ? 300 : 6e4); }, { capture: true, passive: true });
for (const t of ['touchend', 'touchcancel', 'mouseup']) window.addEventListener(t, e => { if (!e.touches?.length) held = performance.now() + 60; }, { capture: true, passive: true });
// Zwei Sekunden halten fragt, ob es dorthin gehen soll. Ein Ring zeigt, wie lange noch. Leichtes Zittern des Fingers stört nicht.
let press = null, pressed = 0, fired = false, finger = 0; const ring = $('halt');
const unpress = () => { if (press) clearTimeout(press.t); press = null; ring.className = ''; };
map.on('touchstart', e => {
  unpress(); fired = false; finger = performance.now(); if (e.points.length !== 1 || options || !me) return; const c = e.lngLat.toArray();
  ring.style.left = e.point.x + 'px'; ring.style.top = e.point.y + 'px'; ring.className = 'on';
  press = { at: e.point, t: setTimeout(() => { unpress(); fired = true; offer({ name: '', detail: '', c }); }, 2000) };
});
map.on('touchmove', e => { if (press && (e.points.length > 1 || e.point.dist(press.at) > 12)) unpress(); });
for (const t of ['touchend', 'touchcancel']) map.on(t, () => { unpress(); if (fired) pressed = performance.now(); });
box.addEventListener('contextmenu', e => { if (performance.now() - finger < 5000) e.preventDefault(); }, true); // Android: eigenes Menü beim Halten
map.on('contextmenu', e => { if (!options && performance.now() - finger > 5000) offer({ name: '', detail: '', c: e.lngLat.toArray() }); });
const ART = { park: 'Park', garden: 'Garten', school: 'Schule', college: 'Hochschule', museum: 'Museum', attraction: 'Sehenswürdigkeit', swimming: 'Schwimmbad', hospital: 'Krankenhaus', fuel: 'Tankstelle', charging_station: 'Ladestation', parking: 'Parkplatz', grocery: 'Einkaufen', restaurant: 'Restaurant', cafe: 'Café' };
map.on('click', e => {
  if (options || fired && performance.now() - pressed < 700) return; const { x, y } = e.point, R = 20;
  const near = f => { const q = map.project(f.geometry.coordinates); return Math.hypot(q.x - x, q.y - y); };
  const f = map.getLayer('poi') ? map.queryRenderedFeatures([[x - R, y - R], [x + R, y + R]], { layers: ['poi'] }).filter(f => f.geometry.type === 'Point').sort((a, b) => near(a) - near(b))[0] : null;
  if (f) { const p = f.properties, art = ART[p.class] ?? 'Ort'; offer({ name: p['name:de'] ?? p.name ?? art, detail: '', c: f.geometry.coordinates }, art); } else if (offered) dismiss();
});

// ---------- Auto und Kamera, jedes Bild ----------
const place = { c: null, h: 0, along: null }; // gezeigte Stelle, läuft zwischen zwei Messungen weiter
let drawn = '', before = 0, tick = 0;
new Image().src = 'car3d-rundum.webp';
function drawCar(x, y, turnBy) {
  const el = $('car'), s = Math.min(1, Math.max(.5, 1 - .17 * Math.log2(mpp() / 1.3))) * Math.min(1, Math.max(.6, innerHeight / 620));
  el.hidden = false;
  // Weißer Pfeil im leuchtenden Ring, im schrägen Blick liegt er flach auf der Straße.
  if (!S.car) { const z = Math.max(.78, s); el.className = 'pf'; el.style.cssText = `transform:translate(${x}px,${y}px) scale(${z},${S.d3 ? z * .76 : z}) rotate(${turnBy}deg)`; return; }
  el.className = ''; const kind = S.d3 ? '3d' : '2d', H = { '3d': 156, '2d': 126 }[kind] * s, W = { '3d': H, '2d': H * 180 / 390 }[kind];
  el.style.width = W + 'px'; el.style.height = H + 'px';
  if (kind === '3d') {
    const i = Math.round(N.norm(turnBy) / 10) % 36;
    el.style.backgroundImage = i ? 'url(car3d-rundum.webp)' : 'url(car3d.png)'; el.style.backgroundSize = i ? '600% 600%' : '100% 100%'; el.style.backgroundPosition = i ? `${i % 6 * 20}% ${Math.floor(i / 6) * 20}%` : '0 0';
  } else { el.style.backgroundImage = 'url(top.png)'; el.style.backgroundSize = '100% 100%'; el.style.backgroundPosition = '0 0'; }
  el.style.transform = `translate(${x - W / 2}px,${y - H / 2}px) rotate(${kind === '3d' ? 0 : turnBy}deg)`;
}
let under = 90; // Höhe der beiden Leisten unten
// Lichtpunkte laufen auf der Route voraus und zeigen, wohin es geht.
const funken = [...document.querySelectorAll('.funke')], ruhig = matchMedia('(prefers-reduced-motion:reduce)');
function sparks(now) {
  const on = S.leben && route && prog?.near && !options && !ruhig.matches && place.along != null, L = Math.min(900, cam * .62);
  funken.forEach((e, i) => {
    const t = (now / 3200 + i / funken.length) % 1, d = place.along + 25 + t * L; if (!on || d > route.line.length) { e.style.opacity = 0; return; }
    const q = map.project(route.soft.at(d)); e.style.opacity = Math.sin(Math.PI * t) * .9; e.style.transform = `translate(${q.x}px,${q.y}px) scale(${1.25 - t * .6})`;
  });
}
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(.25, (now - before) / 1000); before = now; if (!me || document.hidden) return;
  const ahead = me.v > .8 ? me.v * Math.min(1.8, (now - me.t) / 1000) : 0, ease = 1 - Math.exp(-dt * 4);
  if (route && prog?.near) {
    const want = Math.min(route.line.length, prog.along + ahead), jump = place.along == null || Math.abs(want - place.along) > 200;
    place.along = jump ? want : place.along + (want - place.along) * ease; place.c = route.soft.at(place.along);
    const h = me.v > 1.5 && !prog.off ? N.bearing(route.soft.at(place.along - 4), route.soft.at(place.along + 9)) : heading.h ?? 0;
    place.h = jump ? h : N.norm(place.h + N.delta(place.h, h) * (1 - Math.exp(-dt * 3.2)));
  } else {
    const want = me.course != null && ahead ? N.offset(me.c, me.course, ahead) : me.c, jump = !place.c || N.dist(place.c, want) > 300;
    if (route) place.along = prog?.along ?? place.along; else place.along = null;
    place.c = jump ? want : [0, 1].map(i => place.c[i] + (want[i] - place.c[i]) * ease); place.h = jump ? heading.h ?? 0 : N.norm(place.h + N.delta(place.h, heading.h ?? 0) * (1 - Math.exp(-dt * 3.2)));
  }
  const want = S.auto ? N.autoZoom(me.v, route && prog ? Math.max(0, (nextMan()?.along ?? Infinity) - place.along) : null) : fixed; cam += (want - cam) * (1 - Math.exp(-dt * 1.3));
  if (free && now > free && now > held) follow();
  // Nur gezoomt: Die Karte folgt weiter dem Auto, aber mit dem gewählten Zoom.
  const own = free && !moved && !options;
  if (options || free && !own || now < held) { const q = map.project(place.c); drawCar(q.x, q.y, place.h - map.getBearing()); drawn = ''; }
  else {
    const W = innerWidth, H = innerHeight, wide = W > H && H <= 540, cy = Math.min(H * (S.d3 ? .71 : .67), H - under - (S.car ? 130 : 92)), left = wide && nav() ? Math.min(.46 * W, 400) : 0;
    const z = own ? map.getZoom() : Math.log2(40075016.7 * Math.cos(place.c[1] * N.RAD) / (512 * cam * scale() * .5359 / H));
    const key = [place.c[0].toFixed(7), place.c[1].toFixed(7), place.h.toFixed(1), z.toFixed(3), S.d3, S.car, W, H, left, cy].join();
    if (key !== drawn) { drawn = key; map.jumpTo({ center: place.c, zoom: z, bearing: place.h, pitch: S.d3 ? 48 : 0, padding: { top: Math.max(0, 2 * cy - H), bottom: 0, left, right: 0 } }); drawCar((W + left) / 2, cy, 0); }
  }
  bubble(); sparks(now);
  if (now - tick > 330) { tick = now; if (route && !options) drawRoute(); hud(); drawSigns(); }
}

// ---------- Standort ----------
function onFix(f) {
  const first = !me; me = f; dark = N.isDark(f.c, Date.now());
  if (first) { store.set('ort', f.c.map(x => +x.toFixed(2))); map.jumpTo({ center: f.c }); }
  let rb = null;
  if (track) {
    const p = track.update(f.c, f.acc, f.v > 3 ? f.course : null);
    if (p) {
      prog = p; signalsNear(p.along);
      if (p.arrived) return arrive();
      if (p.off) reroute(); else {
        rb = p.bearing; const i = N.nextIndex(route, p.along), t = voice.prompt(i, route.man[i], route.man[i].along - p.along, f.v); if (t) say(t);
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
function say(t) { toast('🔊 ' + t); if (!S.voice || !speech) return; if (speech.speaking) speech.cancel(); const u = new SpeechSynthesisUtterance(t.replace(/\b([ABLK]) (\d)/g, '$1$2')); u.lang = 'de-DE'; if (german) u.voice = german; speech.speak(u); }

// ---------- Dienste ----------
async function ask(url, body, type) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 2e4);
  try { const r = await fetch(url, { signal: c.signal, referrerPolicy: 'origin', ...body && { method: 'POST', body, headers: { 'Content-Type': type } } }); if (!r.ok) throw Object.assign(Error('Dienst'), { status: r.status }); return await r.json(); } finally { clearTimeout(t); }
}
const course = () => me.v > 3 ? me.course : null;
const routes = async n => N.parseRoutes(await ask(ROUTER + '/route?json=' + encodeURIComponent(JSON.stringify(N.routeRequest(me.c, course(), dest.c, S, n)))));
let job = 0;
async function goTo(p) {
  if (!me) return toast('Dein Standort wird noch gesucht. Versuch es gleich noch einmal.');
  const old = dest, id = ++job; dest = p; close(); toast('Route wird berechnet …', 2e4);
  if (p.name !== 'Punkt auf der Karte') store.set('recent', [p, ...store.get('recent', []).filter(q => q.name + q.detail !== p.name + p.detail)].slice(0, 12));
  try { const r = await routes(2); if (id !== job) return; if (!r.length) throw { status: 400 }; options = r; sel = 0; quiet(); drawRoute(); choose(); }
  catch (e) { if (id !== job) return; dest = nav() ? old : null; toast(e.status === 400 ? 'Zu diesem Ziel wurde keine Route gefunden.' : navigator.onLine === false ? 'Keine Internetverbindung.' : 'Der Routendienst antwortet gerade nicht. Versuch es gleich noch einmal.', 6e3); }
}
function overview() {
  const b = new maplibregl.LngLatBounds(); for (const r of options) for (const p of r.line.p) b.extend(p);
  const h = $('sheet').offsetHeight; map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); // sonst zählt der Rand der Fahransicht doppelt
  map.fitBounds(b, { padding: { top: 30, left: 84, right: 84, bottom: Math.min(h + 24, innerHeight - 160) }, bearing: 0, pitch: 0, maxZoom: 16.5, duration: 600 });
}
function begin(r, simulate) {
  options = null; job++; route = r; track = new N.Tracker(r); prog = track.update(me.c, me.acc, null); voice = new N.Voice(); road = []; signals = []; signalsTo = 0; farFrom = -1; place.along = null; shownSigns = '';
  begun = r.line.length; clearInterval(sim); sim = simulate ? drive(r) : null; B.classList.remove('idle'); bar(); follow0(); drawRoute();
  if (r.line.length < 190000 && r.line.p.length < 15000) // Tempolimits sind eine Zugabe, fehlen sie, gibt es kein Schild
    ask(ROUTER + '/trace_attributes', JSON.stringify({ shape: r.line.p.map(([lon, lat]) => ({ lat, lon })), costing: 'auto', shape_match: 'walk_or_snap', filters: { attributes: ['edge.names', 'edge.speed_limit', 'edge.begin_shape_index', 'edge.end_shape_index', 'shape'], action: 'include' } }), 'text/plain').then(x => { if (route === r) road = N.parseRoad(x, r.line.length); }, () => {});
}
const follow0 = () => { free = 0; moved = false; drawn = ''; B.classList.remove('hand'); };
function signalsNear(d) {
  const r = route; if (signalsTo >= r.line.length || d < signalsTo - 3000) return; const from = signalsTo; signalsTo = Math.min(r.line.length, from + N.CHUNK);
  ask(OVERPASS, 'data=' + encodeURIComponent(N.signalQuery(r.line, from)), 'application/x-www-form-urlencoded').then(x => { if (route === r) signals = [...signals, ...N.mergeSignals(x.elements, r.line, from)].slice(-200); }, () => {});
}
async function reroute() {
  if (options || Date.now() - asked < 8000) return; asked = Date.now(); const r = route, id = job; toast('Neue Route wird berechnet …');
  try { const [n] = await routes(0); if (n && route === r && id === job) begin(n, !!sim); } catch { /* nächster Versuch folgt von selbst */ }
}
function stop() { clearInterval(sim); sim = null; route = track = prog = options = null; dest = null; road = []; signals = []; job++; shownSigns = ''; B.classList.add('idle'); bar(); follow0(); drawRoute(); drawSigns(); }
function arrive() { const s = !!sim; stop(); say('Du hast dein Ziel erreicht.'); if (s) last = null; }

/** Probefahrt: fährt die Route ab, ohne dass sich das Handy bewegt. */
function drive(r) {
  let d = 0, v = 0; const step = () => { const m = r.man.find(m => m.along > d + 3), lim = (N.sectionAt(road, d)?.limit ?? 60) / 3.6; v += Math.max(-5, Math.min(3, Math.min(lim, Math.max(6, (m ? m.along - d : 0) / 6)) - v)); d = Math.min(r.line.length, d + v); onFix({ c: r.line.at(d), v, course: d < r.line.length ? N.bearing(r.line.at(d), r.line.at(d + 8)) : null, acc: 5, t: performance.now() }); };
  return setInterval(step, 1000);
}

// ---------- Anzeige ----------
const set = (id, h) => { const e = $(id); if (e._h !== h) { e._h = h; e.innerHTML = h; } };
const plate = s => { const m = number(s); return m ? `<i class="sch ${m[1] === 'A' ? 'a' : ''}">${m[2]}</i>` : esc(s); };
const title = m => m.kind === 'ziel' ? esc(dest?.name ?? 'Ziel') : [m.exit && `Ausfahrt ${esc(m.exit)}`, m.kind === 'kreisel' && m.round ? `${m.round}. Ausfahrt` : '', m.street && plate(m.street)].filter(Boolean).join(' ') || esc(m.toward || m.text);
const clock = t => t.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
let list = false, begun = 1;
function hud() {
  const k = Math.round(me.v * 3.6), lim = here()?.limit, m = nextMan();
  $('tempo').hidden = !S.spd; set('spd', `<b>${k}</b>km/h`); $('spd').className = lim && k > lim + 3 ? 'x' : ''; $('lim').hidden = !lim; if (lim) $('lim').textContent = lim;
  if (route && prog && m) {
    const d = Math.max(0, m.along - (place.along ?? prog.along)), rest = Math.max(0, route.line.length - prog.along), sec = route.time * rest / route.line.length, i = route.man.indexOf(m);
    set('turn', turn(m.kind) + `<div><b>${N.km(d).join(' ')}</b><span class="ti">${title(m)}</span>${m.toward ? `<small>Richtung ${esc(m.toward)}</small>` : ''}</div>` + (list ? `<div class="li">${route.man.slice(i + 1, i + (innerHeight < 760 ? 4 : 5)).map((x, j) => `<p>${turn(x.kind)}<span class="ti">${title(x)}</span><em>${N.km(x.along - route.man[i + j].along).join(' ')}</em></p>`).join('') || '<p>Danach kommt nichts mehr, das ist dein Ziel.</p>'}</div>` : ''));
const [km, unit] = N.km(rest);
    set('eta', `<span><b>${clock(new Date(Date.now() + sec * 1000))}</b> Ankunft</span><span class="dauer"><b>${N.minutes(sec)}</b></span><span><b>${km}</b> ${unit}</span>`);
    $('weg').style.transform = `scaleX(${Math.min(1, Math.max(.02, 1 - rest / begun)).toFixed(3)})`;
    set('str', plate(here()?.name ?? ''));
  }
  under = innerHeight - $('foot').offsetTop; B.style.setProperty('--u', under + 'px');
  const wide = innerWidth > innerHeight && innerHeight <= 540; B.style.setProperty('--y', nav() && !wide ? $('turn').offsetTop + $('turn').offsetHeight + 10 + 'px' : 'calc(16px + var(--t))');
  const b = N.norm(map.getBearing());
  set('komp', `<svg viewBox="-29 -29 58 58"><g transform="rotate(${-Math.round(b)})">${Array.from({ length: 16 }, (_, i) => `<rect x="-1" y="-26" width="2" height="5" rx="1" fill="currentColor" opacity="${i % 4 ? .35 : .95}" transform="rotate(${i * 22.5})"/>`).join('')}<path d="M0-28 5-20H-5z" fill="#ff453a"/></g></svg>` + ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8]);
  if (S.look === 'auto' && !S.sat && B.classList.contains('day') === night()) restyle();
}
let tt; function toast(s, ms = 5000) { $('toast').textContent = s; $('toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(quiet, ms); } const quiet = () => $('toast').classList.remove('on');
const sheet = h => { $('sheet').innerHTML = h; $('sheet').classList.add('on'); }, close = () => { $('sheet').classList.remove('on'); document.activeElement?.blur(); };
function bar() { $('bar').innerHTML = [['such', 'such', 'Suchen'], ['ende', 'ende', 'Route beenden', !nav()], ['ton', S.voice ? 'laut' : 'stumm', 'Sprachführung'], ['alt', 'alt', 'Andere Route', !nav()], ['zahn', 'zahn', 'Einstellungen']].map(([a, i, l, x]) => `<button data-a="${a}" aria-label="${l}" class="${i}" ${x ? 'disabled' : ''}>${icon(i)}</button>`).join(''); }

let hits = [], saving = '', typing;
const row = (p, i, extra = '') => `<button class="row" data-p="${i}"><span>${esc(p.name)}<small>${esc(p.detail)}</small></span><span>${extra || (me ? N.km(N.dist(me.c, p.c)).join(' ') : '')}</span></button>`;
function search(slot = '') {
  saving = slot; sheet(`<header><h2>${slot ? esc(slot) + ' festlegen' : 'Ziel suchen'}</h2><button data-a="zu">Schließen</button></header><input id="q" type="search" enterkeyhint="search" placeholder="Stadt, Straße oder Ort" autocomplete="off" autocorrect="off" aria-label="Ziel"><div id="hits"></div>`);
  favourites(); $('q').focus();
}
function favourites() {
  const fav = store.get('fav', {}), rec = saving ? [] : store.get('recent', []); hits = [];
  const f = saving ? '' : ['Zuhause', 'Arbeit'].map(n => fav[n] ? row({ ...fav[n], name: n, detail: [fav[n].name, fav[n].detail].filter(Boolean).join(', ') }, hits.push(fav[n]) - 1) : `<button class="row" data-f="${n}"><span>${n}<small>Adresse festlegen</small></span></button>`).join('');
  $('hits').innerHTML = f + rec.map(p => row(p, hits.push(p) - 1)).join('');
}
async function find(q) {
  if (q.trim().length < 3) return favourites();
  try {
    // Zwei Nachkommastellen reichen, um Treffer in der Nähe zu bevorzugen.
    const r = N.parsePlaces(await ask(SEARCH + '?' + new URLSearchParams({ q, limit: 12, lang: 'de', ...me && { lat: me.c[1].toFixed(2), lon: me.c[0].toFixed(2) } }))); if ($('q')?.value !== q) return;
    hits = r; $('hits').innerHTML = r.map((p, i) => row(p, i)).join('') || '<p class="note">Dazu wurde nichts gefunden.</p>';
  } catch { if ($('hits')) $('hits').innerHTML = '<p class="note">Die Suche antwortet gerade nicht. Prüfe deine Internetverbindung.</p>'; }
}
// Angetippter Ort oder gehaltene Stelle: erst fragen, dann Routen suchen. Die Adresse kommt nach, sobald der Suchdienst antwortet.
let offered = null, offers = 0;
const unmark = () => { if (!offered) return; offered = null; offers++; farFrom = -1; $('frage').className = ''; drawRoute(); }, dismiss = () => { close(); unmark(); };
async function offer(p, art = '') {
  const id = ++offers; offered = p; farFrom = -1; drawRoute(); quiet(); close();
  const show = () => { const far = me && N.km(N.dist(me.c, p.c)).join(' '), where = p.name ? p.detail : p.address ?? ''; $('frage').innerHTML = `<button class="x" data-a="zu" aria-label="Schließen">×</button><b>${esc(p.name || 'Hierhin navigieren?')}</b><small>${[art, far].filter(Boolean).map(esc).join(' · ')}</small>${where ? `<small>${esc(where)}</small>` : ''}<button class="hin" data-a="hin">${icon('mitte')}${p.name ? 'Dorthin' : 'Ja, los'}</button>`; $('frage').className = 'on'; bubble(); };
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
  sheet(`<header><h2>${esc(dest.name)}</h2><button data-a="abbruch">Abbrechen</button></header>` + options.map((r, i) => `<button class="row" data-r="${i}" aria-pressed="${i === sel}"><span><b>${N.minutes(r.time)}</b><small>${r.via ? 'über ' + esc(r.via) : ''}${r.toll ? ' · Maut' : ''}</small></span><span>${N.km(r.line.length).join(' ')}</span></button>`).join('') + '<div class="go"><button class="alt" data-a="probe">Probefahrt</button><button data-a="los">Los</button></div><p class="note">Die Fahrzeit berücksichtigt keinen aktuellen Verkehr.</p>'); overview();
}
const seg = (k, o) => `<div class="seg">${o.map(([v, t]) => `<button data-k="${k}" data-v="${v}" aria-pressed="${String(S[k]) === String(v)}">${t}</button>`).join('')}</div>`, line = (t, h) => `<div class="set"><span>${t}</span>${h}</div>`, tog = (k, t) => line(t, `<button class="tog" role="switch" data-t="${k}" aria-checked="${!!S[k]}" aria-label="${t}"><i></i></button>`);
function settings() {
  const y = $('sheet').scrollTop;
  sheet('<header><h2>Einstellungen</h2><button data-a="zu">Fertig</button></header>' + line('Kartentyp', seg('sat', [[0, 'Karte'], [1, 'Satellit']])) + line('Design', seg('look', [['night', 'Nacht'], ['day', 'Tag'], ['auto', 'Auto']])) + line('Ansicht', seg('d3', [[0, '2D von oben'], [1, '3D']])) + line('Fahrzeug', seg('car', [[0, 'Pfeil'], [1, 'Mein Auto']])) + line('Farbe von Pfeil und Route', `<div class="seg farben">${[[0, 'Blau'], [1, 'Mercedes-Rot']].map(([v, t]) => `<button data-k="rot" data-v="${v}" aria-pressed="${S.rot === v}"><i class="f${v}"></i>${t}</button>`).join('')}</div>`) + tog('auto', 'Auto-Zoom') + tog('poi', 'Orte auf der Karte') + tog('leben', 'Lebendige Karte') + tog('spd', 'Tempo und Tempolimit') + tog('voice', 'Sprachführung') + tog('toll', 'Maut vermeiden') + tog('bab', 'Autobahnen vermeiden')
    + '<p class="note">Karte: OpenFreeMap, OpenMapTiles. Daten: OpenStreetMap. Für Route, Suche und Ampeln gehen dein Standort, dein Ziel und angetippte Stellen an Valhalla (FOSSGIS), Photon (komoot) und Overpass. Favoriten und letzte Ziele bleiben auf diesem Gerät.</p>');
  $('sheet').scrollTop = y;
}
const act = {
  such: () => { unmark(); search(); }, zu: dismiss, hin() { const p = offered; unmark(); if (p) goTo(p.name ? p : { name: p.address?.split(', ')[0] || 'Punkt auf der Karte', detail: p.address?.split(', ').slice(1).join(', ') ?? '', c: p.c }); }, zahn: () => { unmark(); settings(); }, mitte: follow, liste() { list = !list; hud(); },
  ende() { stop(); toast('Route beendet.'); }, ton() { S.voice = +!S.voice; save(); if (!S.voice) speech?.cancel(); bar(); toast(S.voice ? 'Sprachführung ein' : 'Sprachführung stumm'); },
  alt: () => dest && goTo(dest), d3() { S.d3 = +!S.d3; save(); follow0(); drawSigns(); },
  abbruch() { options = null; job++; if (!nav()) dest = null; close(); farFrom = -1; follow0(); drawRoute(); },
  los() { const r = options[sel]; close(); if (sim) { clearInterval(sim); sim = null; } begin(r, false); }, probe() { const r = options[sel]; close(); begin(r, true); toast('Probefahrt: Das Auto fährt die Route von selbst ab.'); } };
B.addEventListener('click', e => {
  const b = e.target.closest('button'), q = b?.dataset; if (!b) return;
  if (q.a) act[q.a]();
  else if (q.p) { const p = hits[q.p]; if (saving) { store.set('fav', { ...store.get('fav', {}), [saving]: p }); toast(saving + ' gespeichert.'); search(); } else goTo(p); }
  else if (q.f) search(q.f); else if (q.r) { sel = +q.r; drawRoute(); choose(); }
  else if (q.k) { S[q.k] = q.k === 'look' ? q.v : +q.v; save(); if (q.k === 'rot') B.classList.toggle('rot', !!S.rot); if (q.k === 'look' || q.k === 'sat' || q.k === 'rot') restyle(); else { drawn = ''; drawSigns(); } settings(); }
  else if (q.t) { S[q.t] = +!S[q.t]; save(); if (q.t === 'auto') { fixed = cam; store.set('zoom', fixed); } if (q.t === 'poi' || q.t === 'leben') restyle(); B.classList.toggle('leben', !!S.leben); bar(); settings(); }
});
B.addEventListener('input', e => { if (e.target.id === 'q') { clearTimeout(typing); typing = setTimeout(() => find(e.target.value), 350); } });
B.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'q') { clearTimeout(typing); find(e.target.value); e.target.blur(); } });
document.addEventListener('gesturestart', e => e.preventDefault());

$('mitte').innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 2 20 21 12 17 4 21Z"/></svg>Neu zentrieren'; bar(); B.classList.toggle('rot', !!S.rot); B.classList.toggle('day', !night()); B.classList.toggle('leben', !!S.leben);
// Der Tipp auf die Startanimation (start.js) gibt Standort, Sprache und wachen Bildschirm frei.
const begonnen = () => { locate.start(); awake(); };
if (window.gestartet) begonnen(); else window.addEventListener('gestartet', begonnen, { once: true });
requestAnimationFrame(frame);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
