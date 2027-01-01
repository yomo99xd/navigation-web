/* Zweite Darstellung der Karte: räumliche Stadt mit klaren Kanten, breiten Fahrbahnen mit Markierungen, Brücken, Zebrastreifen und Bäumen.
   Von oben (2D) wird daraus eine ruhige, flache Karte. Die Formen dazu baut weich.js in die Kacheln. */
const PALETTE = {
  nacht: {
    grund: '#2b3c59', wiese: '#235a66', wald: '#1d5460', park: '#22666d', wasser: '#21497a', platz: '#33466a', schule: '#35446a', weg: '#5d8f9c', gleis: '#50618a',
    klein: '#7886b0', mittel: '#8594c2', gross: '#8b9ac9', bahn: '#7088c6', rand: '#101a30', strich: '#e4ebff', zebra: '#eef2ff',
    wand: ['#585f92', '#506c84', '#64577a', '#565488', '#4c6292', '#5a7486', '#6c5d76', '#4b5183'], dach: '#6a72a4',
    decke: ['#7890cf', '#8d9ccb', '#8290ba', '#7c89b0', '#56668f'], kante: '#17223d',
    route: '#5cecec', routenrand: '#0f4760', schein: '#38e0ea', vorbei: '#b9b8bf', andere: '#6f9fb8', text: '#dfe7f8', hof: '#1b2740', gruentext: '#b3cfa6', licht: .42 },
  tag: {
    grund: '#e3e7f0', wiese: '#bfe3cf', wald: '#a5d6bf', park: '#aeddc6', wasser: '#9fcdf2', platz: '#dcdff0', schule: '#e6dff0', weg: '#f4faf7', gleis: '#a9b2c9',
    klein: '#c3cce2', mittel: '#b5c1de', gross: '#abb9dc', bahn: '#94a9da', rand: '#6f7fa6', strich: '#ffffff', zebra: '#ffffff',
    wand: ['#d3d6ec', '#cfdfe8', '#e2d6e4', '#d8d4ec', '#cddaf0', '#d6e3e4', '#e8dcdf', '#cdd2ea'], dach: '#eceefa',
    decke: ['#9db1e0', '#b3c0e2', '#c6cfe5', '#cdd5e8', '#b9c1d6'], kante: '#64749c',
    route: '#12b9cf', routenrand: '#0a6c86', schein: '#3fdcea', vorbei: '#9a9ca6', andere: '#7fb6c9', text: '#2c3550', hof: '#ffffff', gruentext: '#2d7a4c', licht: .3 } };
const FLACH = {
  nacht: { grund: '#1d283d', wiese: '#1d3b47', wald: '#1b3f48', park: '#1c484f', wasser: '#1b3a62', platz: '#212d45', schule: '#232e49', weg: '#35586a', gleis: '#34415a', klein: '#3d4c67', mittel: '#485872', gross: '#52627d', bahn: '#2f3642', rand: '#151d2d', route: '#4596f2', routenrand: '#1a4a8c', schein: '#3b86e6', vorbei: '#b9b8bf' },
  tag: { grund: '#eef0f4', wiese: '#d3ecdb', wald: '#c2e4cf', park: '#c9e8d6', klein: '#ffffff', mittel: '#ffffff', gross: '#f7f8fc', bahn: '#b8c5e4', rand: '#c4ccdc', route: '#1f78f0', routenrand: '#0f4aa8', schein: '#5aa2ff' } };

const art = ['get', 'class'], hat = (...k) => ['match', art, k, true, false], ja = k => ['==', ['coalesce', ['get', k], 0], 1];
// Breite der Fahrbahnen in Metern, gleiche Werte wie in weich.js.
const METER = ['match', art, 'motorway', ['case', ja('ramp'), 6.5, 13.5], 'trunk', ['case', ja('ramp'), 6.5, ja('oneway'), 10, 12], 'primary', ['case', ja('ramp'), 6.5, ja('oneway'), 8.5, 11], 'secondary', ['case', ja('ramp'), 6.5, ja('oneway'), 8, 10], 'tertiary', 9, 'minor', 7.5, 'service', 4.5, 'track', 3.5, 3];
export const meter = p => p.class === 'motorway' ? (p.ramp ? 6.5 : 13.5) : p.class === 'trunk' ? (p.ramp ? 6.5 : p.oneway ? 10 : 12) : p.class === 'primary' ? (p.ramp ? 6.5 : p.oneway ? 8.5 : 11) : p.class === 'secondary' ? (p.ramp ? 6.5 : p.oneway ? 8 : 10) : { tertiary: 9, minor: 7.5 }[p.class] ?? 0;
const px = z => 1.302 * 2 ** (z - 16); // Bildpunkte je Meter bei 51 Grad Nord
const stufe = (b, ...v) => ['interpolate', ['exponential', b], ['zoom'], ...v];
const klassen = (...v) => ['match', art, 'motorway', v[0], 'trunk', v[1], 'primary', v[2], 'secondary', v[3], 'tertiary', v[4], 'minor', v[5], 'service', v[6], 'track', v[6], 0];
/** Linienbreite: weit weg feste Mindestbreiten, ab Zoom 16 die echte Breite auf dem Boden. */
const breit = (plusPx, plusM, k = 1) => stufe(2, 5, klassen(1.1 + plusPx, .8 + plusPx, 0, 0, 0, 0, 0), 9, klassen(2.2 + plusPx, 1.8 + plusPx, 1 + plusPx, .6, 0, 0, 0), 12, klassen(3.8 + plusPx, 3.2 + plusPx, 2.6 + plusPx, 2 + plusPx, 1.5 + plusPx, .7, 0), 14, klassen(6 + plusPx, 5.4 + plusPx, 5 + plusPx, 4.4 + plusPx, 3.8 + plusPx, 2.6 + plusPx, 1), 15, ['+', plusPx * 1.3, ['*', k, px(15) * 1.25, METER]], 16, ['*', k, px(16), ['+', plusM, METER]], 21, ['*', k, px(21), ['+', plusM, METER]]);
const rund = { 'line-cap': 'round', 'line-join': 'round' };
const ROUTE = [8, 4, 13, 5, 15, 7, 16, 9.5, 17, 14, 18, 25, 20, 100], plus = (k, d) => ROUTE.map((x, i) => i % 2 ? x * k + d : x);
const BRUECKE = 15.3; // ab hier stehen Brücken räumlich über der Straße

/** Alle Kartenebenen. basis liefert Ortssymbole, Schilder und Ziel aus dem bisherigen Stil. */
export function ebenen(basis, nacht, raum) {
  const c = { ...PALETTE[nacht ? 'nacht' : 'tag'], ...raum ? {} : FLACH[nacht ? 'nacht' : 'tag'] }, L = [], nimm = id => structuredClone(basis.find(l => l.id === id));
  const karte = (id, type, lay, paint, o = {}) => L.push({ id, type, source: 'map', 'source-layer': lay, paint, ...o });
  L.push({ id: 'land', type: 'background', paint: { 'background-color': c.grund } });
  karte('field', 'fill', 'landcover', { 'fill-color': c.wiese, 'fill-opacity': .75 }, { filter: hat('grass', 'farmland') });
  karte('commercial', 'fill', 'landuse', { 'fill-color': c.platz }, { filter: hat('commercial', 'retail', 'industrial') });
  karte('school', 'fill', 'landuse', { 'fill-color': c.schule }, { filter: hat('school', 'university', 'college', 'hospital') });
  karte('wood', 'fill', 'landcover', { 'fill-color': c.wald }, { filter: hat('wood') });
  karte('park', 'fill', 'park', { 'fill-color': c.park }, { filter: hat('public_park') });
  karte('cemetery', 'fill', 'landuse', { 'fill-color': c.park, 'fill-opacity': .8 }, { filter: hat('cemetery', 'pitch', 'playground') });
  karte('water', 'fill', 'water', { 'fill-color': c.wasser });
  karte('river', 'line', 'waterway', { 'line-color': c.wasser, 'line-width': stufe(2, 11, .8, 15, 3, 20, 60) }, { minzoom: 11, layout: rund });
  L.push(nimm('border'));
  const boden = ['!', ['match', ['get', 'brunnel'], ['bridge', 'tunnel'], true, false]], ist = b => ['==', ['get', 'brunnel'], b], STR = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'track'];
  karte('path', 'line', 'transportation', { 'line-color': c.weg, 'line-opacity': .75, 'line-width': stufe(2, 15, .8, 16, 1.6, 20, 26) }, { minzoom: 15, layout: rund, filter: ['all', hat('path'), boden] });
  karte('rail', 'line', 'transportation', { 'line-color': c.gleis, 'line-width': stufe(2, 12, .7, 16, 2.4, 20, 34) }, { minzoom: 12, filter: ['all', hat('rail'), boden] });
  karte('schwellen', 'line', 'transportation', { 'line-color': c.rand, 'line-dasharray': [.18, .32], 'line-width': stufe(2, 15.5, .8, 16, 1.6, 20, 22) }, { minzoom: 15.5, filter: ['all', hat('rail'), boden] });
  const farbe = klassen(c.bahn, c.bahn, c.gross, c.gross, c.mittel, c.klein, c.klein); farbe[farbe.length - 1] = c.klein;
  const rang = { 'line-sort-key': klassen(7, 6, 5, 4, 3, 2, 1) };
  // Tunnel nur als Andeutung, Brücken weit weg flach obenauf, nah als eigene Körper.
  karte('tunnel', 'line', 'transportation', { 'line-color': farbe, 'line-opacity': .28, 'line-width': breit(0, 0) }, { filter: ['all', hat(...STR), ist('tunnel')], layout: { 'line-join': 'round' } });
  for (const [n, f, o] of [['', boden, {}], ['-bruecke', ist('bridge'), raum ? { maxzoom: BRUECKE } : {}]]) {
    karte('rand' + n, 'line', 'transportation', { 'line-color': c.rand, 'line-width': breit(raum ? 2 : 1.6, raum ? 2.6 : 1.4) }, { filter: ['all', hat(...STR), f], layout: n ? { 'line-join': 'round' } : rund, ...o });
    karte('strasse' + n, 'line', 'transportation', { 'line-color': farbe, 'line-width': breit(0, 0) }, { filter: ['all', hat(...STR), f], layout: { ...rund, ...rang }, ...o });
  }
  const meterlinie = m => stufe(2, 15, Math.max(.5, px(15) * m), 16, Math.max(.7, px(16) * m), 21, px(21) * m);
  if (raum) {
    const spalt = k => stufe(2, 15, ['*', px(15) * k, ['get', 'w']], 21, ['*', px(21) * k, ['get', 'w']]), sicht = a => ['interpolate', ['linear'], ['zoom'], 15.4, 0, 16, a];
    karte('striche', 'line', 'markierung', { 'line-color': c.strich, 'line-opacity': sicht(.8), 'line-width': meterlinie(.34), 'line-dasharray': [9, 14] }, { minzoom: 15.4, filter: ['==', ['get', 's'], 2] });
    karte('spuren', 'line', 'markierung', { 'line-color': c.strich, 'line-opacity': sicht(.85), 'line-width': meterlinie(.34), 'line-gap-width': spalt(1 / 3), 'line-dasharray': [9, 14] }, { minzoom: 15.4, filter: ['==', ['get', 's'], 3] });
    karte('seiten', 'line', 'markierung', { 'line-color': c.strich, 'line-opacity': sicht(.5), 'line-width': meterlinie(.28), 'line-gap-width': spalt(.9) }, { minzoom: 15.4, filter: ['==', ['get', 's'], 3], layout: { 'line-join': 'round' } });
    L.push({ id: 'zebra', type: 'fill', source: 'zebra', minzoom: 15.6, paint: { 'fill-color': c.zebra, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 15.6, 0, 16.2, .92] } });
  }
  // Route: leuchtendes Band, dahinter bleibt der gefahrene Weg grau liegen.
  const linie = (id, source, paint) => L.push({ id, type: 'line', source, layout: rund, paint });
  linie('gefahren', 'gefahren', { 'line-color': c.vorbei, 'line-opacity': .85, 'line-width': stufe(1.9, ...ROUTE) });
  linie('route-alternatives', 'route-alternatives', { 'line-color': c.andere, 'line-width': stufe(1.9, ...ROUTE) });
  linie('route-schein', 'route', { 'line-color': c.schein, 'line-opacity': nacht ? .4 : .25, 'line-width': stufe(1.9, ...plus(2, 5)), 'line-blur': stufe(1.9, ...plus(1.2, 4)) });
  linie('route-casing', 'route', { 'line-color': c.routenrand, 'line-width': stufe(1.9, ...plus(1.16, 2)) });
  linie('route', 'route', { 'line-color': c.route, 'line-width': stufe(1.9, ...ROUTE) });
  for (const id of ['pfeil-rand', 'pfeil', 'pfeil-spitze', 'target-ring', 'target']) { const l = nimm(id); if (id === 'pfeil-rand') l.paint['line-color'] = '#0c2444'; L.push(l); }
  if (raum) {
    for (const lay of ['baum_wald', 'baum_park']) L.push({ id: 'baum-' + lay, type: 'symbol', source: 'map', 'source-layer': lay, minzoom: 15.4, filter: hat('wood', 'public_park'), layout: { 'icon-image': nacht ? 'laub-nacht' : 'laub-tag', 'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': stufe(2, 15.4, .3, 16, .42, 17, .78, 20, 6.2) }, paint: { 'icon-opacity': ['interpolate', ['linear'], ['zoom'], 15.4, 0, 15.9, 1] } });
    const koerper = (id, source, lay, farbe, von, bis, o = {}) => L.push({ id, type: 'fill-extrusion', source, ...lay && { 'source-layer': lay }, ...o, paint: { 'fill-extrusion-color': farbe, 'fill-extrusion-base': von, 'fill-extrusion-height': bis, 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': o.verlauf ?? false } }), h = ['get', 'h'];
    // Brücke: dunkle Platte, Fahrbahn, Striche und gegebenenfalls die Route obenauf.
    koerper('bruecke-platte', 'map', 'bruecke', c.kante, ['max', 0, ['-', h, 1.7]], h, { minzoom: BRUECKE, filter: ['==', ['get', 't'], 0] });
    koerper('bruecke-bahn', 'map', 'bruecke', ['match', ['get', 'k'], 0, c.decke[0], 1, c.decke[1], 2, c.decke[2], 3, c.decke[3], c.decke[4]], ['-', h, 1], ['+', h, .3], { minzoom: BRUECKE, filter: ['==', ['get', 't'], 1] });
    koerper('bruecke-strich', 'map', 'bruecke', c.strich, ['+', h, .3], ['+', h, .42], { minzoom: 16, filter: ['==', ['get', 't'], 2] });
    koerper('route-bruecke', 'route-bruecke', null, ['case', ['==', ['get', 'v'], 1], c.vorbei, c.route], ['-', h, .2], ['+', h, .55], { minzoom: BRUECKE });
    const hoehe = ['+', ['coalesce', ['get', 'render_height'], 6], ['coalesce', ['get', 'dh'], 0]], unten = ['coalesce', ['get', 'render_min_height'], 0], STUFEN = [[13.5, 0], [14, 2.8], [15, 2.2], [16, 1.7], [17, 1.2], [18, 1]];
    const wuchs = (v, p = 0) => ['interpolate', ['linear'], ['zoom'], ...STUFEN.flatMap(([z, k]) => [z, k ? ['+', p * k, v, ['*', k - 1, ['min', v, 24]]] : 0])], ton = ['match', ['coalesce', ['get', 'ton'], 0], ...c.wand.slice(1).flatMap((x, i) => [i + 1, x]), c.wand[0]];
    for (const [id, z0, z1] of [['building', 17.2, 24], ['gross0', 16.1, 17.2], ['gross1', 15, 16.1], ['gross2', 13.5, 15]]) koerper('bau-' + id, 'map', id, ton, wuchs(unten), wuchs(hoehe), { minzoom: z0, maxzoom: z1 });
    koerper('bau-aufsatz', 'map', 'first', ton, wuchs(hoehe), wuchs(hoehe, 2.6), { minzoom: 17.2 });
  }
  // Straßennamen als kleine Schilder, die immer lesbar zum Fahrer stehen.
  const name = ['coalesce', ['get', 'name:de'], ['get', 'name']];
  if (raum) karte('street-minor', 'symbol', 'transportation_name', { 'text-color': nacht ? '#dbe3f5' : '#33405e' }, { minzoom: 15, filter: hat('primary', 'secondary', 'tertiary', 'minor', 'trunk'), layout: { 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': name, 'text-font': ['Karte Medium', 'sans-serif'], 'text-size': ['interpolate', ['linear'], ['zoom'], 15, 11, 17, 13, 19, 15], 'text-rotation-alignment': 'viewport', 'text-pitch-alignment': 'viewport', 'icon-rotation-alignment': 'viewport', 'icon-pitch-alignment': 'viewport', 'icon-image': nacht ? 'namensschild-nacht' : 'namensschild-tag', 'icon-text-fit': 'both', 'text-max-width': 30, 'symbol-sort-key': klassen(0, 1, 2, 3, 4, 5, 6), 'text-padding': 14 } });
  else for (const id of ['street-minor', 'street-major']) { const l = nimm(id); l.paint['text-color'] = nacht ? '#a9b8d2' : '#4a566e'; l.paint['text-halo-color'] = c.grund; l.paint['text-halo-width'] = 1.6; L.push(l); }
  for (const id of ['place', 'stadtteil', 'poi', 'schild-b', 'schild-a']) { const l = nimm(id); if (l.paint['text-halo-color']) l.paint['text-halo-color'] = c.hof; if (id === 'poi') { const f = l.paint['text-color']; for (const a of ['park', 'garden']) { const i = f.indexOf(a); if (i > 0) f[i + 1] = c.gruentext; } } L.push(l); }
  { const l = nimm('ampeln'); if (raum) l.layout['icon-image'] = 'ampel-rund'; L.push(l); }
  // Sprechblase an der nächsten Abbiegung mit Straße oder Ausfahrt
  L.push({ id: 'blase', type: 'symbol', source: 'manoever', minzoom: 13, filter: ['all', ['==', ['geometry-type'], 'Point'], ['!=', ['coalesce', ['get', 't'], ''], '']], layout: { 'text-field': ['get', 't'], 'text-font': ['Karte Bold', 'sans-serif'], 'text-size': 15, 'text-anchor': 'bottom-left', 'text-offset': [1.3, -1.5], 'text-max-width': 30, 'icon-image': 'blase', 'icon-text-fit': 'both', 'text-allow-overlap': true, 'icon-allow-overlap': true, 'text-ignore-placement': true, 'icon-ignore-placement': true }, paint: { 'text-color': '#16344f' } });
  return { layers: L.filter(Boolean), licht: { anchor: 'viewport', position: [1.4, 300, 42], color: '#ffffff', intensity: c.licht } };
}

/** Gezeichnete Symbole dieser Darstellung. sign(id, Breite, Höhe, Zeichner, Optionen) legt sie in der Karte an. */
export const zeichen = sign => {
  const laub = (id, hell, mitte, dunkel, stamm) => sign(id, 36, 48, g => {
    g.fillStyle = '#0006'; g.beginPath(); g.ellipse(19, 45, 9, 2.6, 0, 0, 7); g.fill(); g.fillStyle = stamm; g.fillRect(16.6, 32, 2.8, 13);
    const krone = (x, y, r, f = 1) => { const v = g.createRadialGradient(x - r * .35, y - r * .4, r * .1, x, y, r * 1.05); v.addColorStop(0, hell); v.addColorStop(.45, mitte); v.addColorStop(1, dunkel); g.fillStyle = v; g.beginPath(); g.ellipse(x, y, r, r * f, 0, 0, 7); g.fill(); };
    krone(18, 21, 13.5, 1.12); krone(23, 15, 8); krone(13, 17, 8.5);
  }, { k: 3 });
  const tafel = (id, f, e, t = 1.2, r = 5) => sign(id, 24, 20, g => { g.fillStyle = f; g.beginPath(); g.roundRect(1, 1, 22, 18, r); g.fill(); g.strokeStyle = e; g.lineWidth = t; g.stroke(); }, { k: 2, stretchX: [[42, 102]], stretchY: [[42, 78]], content: [36, 18, 108, 102] });
  return {
    'laub-nacht': id => laub(id, '#3d9a92', '#23716f', '#154c50', '#8a5f48'), 'laub-tag': id => laub(id, '#8fdcb4', '#5cba90', '#3b9275', '#a67c5d'),
    'namensschild-nacht': id => tafel(id, '#37456bf0', '#8fa0c8'), 'namensschild-tag': id => tafel(id, '#fffffff2', '#a7b3cd'),
    'ampel-rund': id => sign(id, 22, 38, g => { const r = (i, f) => { g.fillStyle = f; g.beginPath(); g.roundRect(i, i, 22 - 2 * i, 38 - 2 * i, 11 - i); g.fill(); }; r(.5, '#fff'); r(2.8, '#1c2130'); ['#f2685c', '#f4c04e', '#46c08a'].forEach((f, k) => { g.fillStyle = f; g.beginPath(); g.arc(11, 9.6 + k * 9.4, 3.7, 0, 7); g.fill(); }); }, { k: 2 }),
    blase: id => sign(id, 44, 38, g => { g.beginPath(); g.roundRect(6, 3, 34, 24, 7); g.moveTo(6, 17); g.lineTo(3, 35); g.lineTo(18, 27); g.closePath(); g.lineJoin = 'round'; g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke(); g.fillStyle = '#9edcf2'; g.fill(); g.beginPath(); g.roundRect(6, 3, 34, 24, 7); g.fill(); }, { k: 2, stretchX: [[132, 210]], stretchY: [[60, 90]], content: [84, 36, 216, 144] }),
  };
};
