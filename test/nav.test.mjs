import assert from 'node:assert/strict';
import * as N from '../nav.js';
const enc = p => { let o = '', a = 0, b = 0; const w = v => { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 32) { o += String.fromCharCode((v & 31 | 32) + 63); v >>= 5; } o += String.fromCharCode(v + 63); }; for (const [x, y] of p) { const la = Math.round(y * 1e6), lo = Math.round(x * 1e6); w(la - a); w(lo - b); a = la; b = lo; } return o; };
const pts = [[7, 51.5]]; for (let i = 1; i <= 20; i++) pts.push(N.offset(pts[0], 90, i * 100)); const corner = pts.at(-1); for (let i = 1; i <= 20; i++) pts.push(N.offset(corner, 0, i * 100));
const dec = N.decode(enc(pts)); assert.equal(dec.length, 41); assert.ok(N.dist(dec[40], pts[40]) < .2);
const [r] = N.parseRoutes({ trip: { summary: { time: 300 }, legs: [{ shape: enc(pts), maneuvers: [{ type: 1, instruction: 'Los', length: 2, begin_shape_index: 0, street_names: ['A-Weg'] }, { type: 15, instruction: 'Links abbiegen', length: 2, begin_shape_index: 20, street_names: ['B 70'], verbal_pre_transition_instruction: 'Links auf die B 70.' }, { type: 4, instruction: 'Ziel', length: 0, begin_shape_index: 40 }] }] } });
assert.equal(r.man.length, 2); assert.equal(r.man[0].kind, 'links'); assert.ok(Math.abs(r.man[0].along - 2000) < 1); assert.ok(Math.abs(r.line.length - 4000) < 2);
const t = new N.Tracker(r); let u = t.update(N.offset(pts[5], 0, 8), 5, 90); assert.ok(Math.abs(u.along - 500) < 2 && !u.off); assert.equal(N.nextIndex(r, u.along), 0); assert.equal(N.nextIndex(r, 2100), 1);
for (let i = 0; i < 3; i++) u = t.update(N.offset(pts[8], 180, 200), 5, 180); assert.ok(u.off);
assert.ok(new N.Tracker(r).update(pts[40], 5, 0).arrived);
// Umgedreht: Wer die Route entgegen fährt, darf nicht auf ihr festkleben. Abbiegen in eine Seitenstraße löst den Pfeil, bevor sie weit weg ist. Im Stand passiert nichts.
{ const k = new N.Tracker(r); let u; for (let d = 300; d <= 900; d += 15) { u = k.update(r.line.at(d), 5, 90); assert.ok(u.treu && !u.off); } for (let i = 1; i <= 3; i++) { u = k.update(r.line.at(900 - i * 12), 5, 270); assert.ok(!u.treu); } assert.ok(u.off);
  const q = new N.Tracker(r); q.update(pts[8], 5, 90); u = q.update(N.offset(pts[8], 180, 16), 5, 180); assert.ok(!u.treu && !u.off); q.update(N.offset(pts[8], 180, 30), 5, 180); assert.ok(q.update(N.offset(pts[8], 180, 44), 5, 180).off);
  const e = new N.Tracker(r); for (let d = 1800; d < 2200; d += 10) { u = e.update(r.line.at(d), 5, d < 2020 ? 90 : 0); assert.ok(u.treu, 'Kurve bei ' + d); } const st = new N.Tracker(r); st.update(pts[3], 5, 90); for (let i = 0; i < 9; i++) u = st.update(N.offset(pts[3], 180, 60), 5, null); assert.ok(!u.off && !u.treu); }
// Tempolimit ohne Route: nur wenn die Straße zur Fahrtrichtung passt
{ const e = (o) => ({ edges: [{ speed_limit: 30 }, { names: ['B 1'], road_class: 'primary', end_heading: 90, ...o }] }); assert.deepEqual(N.tempoAus(e({ speed_limit: 70 }), 100), { limit: 70, offen: false, name: 'B 1', klasse: 'primary' }); assert.equal(N.tempoAus(e({ speed_limit: 70 }), 200), null); assert.equal(N.tempoAus(e({ speed_limit: 'unlimited' }), 90).offen, true); assert.equal(N.tempoAus(e({}), 90).offen, false); assert.equal(N.tempoAus({}, 1), null); }
// Abfahrten davor: Auffahrten zählen nicht, Abfahrten und Rastplätze schon
{ const ed = (i, x, type = 'street_intersection') => ({ end_shape_index: i, end_node: { type, intersecting_edges: [x] } }), R = { shape: enc(pts.slice(0, 21)), edges: [ed(3, { use: 'ramp', driveability: 'backward' }), ed(6, { use: 'ramp', driveability: 'forward' }, 'motor_way_junction'), ed(9, { use: 'service_road', driveability: 'forward' }, 'motor_way_junction'), ed(12, { use: 'track', driveability: 'both' }), ed(20, { use: 'road', driveability: 'forward' }, 'motor_way_junction')] };
  assert.deepEqual(N.andereAbfahrten(R, 2000, 2000).map(Math.round), [600, 900]); assert.equal(N.andereAbfahrten(R, 2600, 2600), null); assert.equal(N.andereAbfahrten({}, 1, 1), null); }
// Wenden auf derselben Straße: Die Stelle darf nicht auf den falschen Ast springen.
{ const o = [7, 51.5], w = new N.Line([o, N.offset(o, 90, 250), N.offset(o, 90, 300), N.offset(o, 90, 250), o]), k = new N.Tracker({ line: w });
  for (let d = 0; d < 570; d += 6) assert.ok(Math.abs(k.update(w.at(d), 5, N.bearing(w.at(d), w.at(d + 8))).along - d) < 9, 'Wenden bei ' + d); }
// Zwischenstopp: zwei Etappen werden eine Route, das Ziel bleibt am Ende. Hin und zurück darf nicht sofort als angekommen gelten.
{ const A = [7, 51.5], M = N.offset(A, 90, 1000), leg = (a, b) => ({ shape: enc([a, N.offset(a, N.bearing(a, b), 500), b]), maneuvers: [{ type: 1, instruction: 'Los', length: .5, begin_shape_index: 0 }, { type: 10, instruction: 'Rechts', length: .5, begin_shape_index: 1 }, { type: 4, instruction: 'Ziel', length: 0, begin_shape_index: 2 }] });
  const [z] = N.parseRoutes({ trip: { summary: { time: 200 }, legs: [leg(A, M), leg(M, A)] } });
  assert.deepEqual(z.man.map(m => m.kind), ['rechts', 'halt', 'rechts', 'ziel']); assert.ok(Math.abs(z.halts[0] - 1000) < 1 && Math.abs(z.man[2].along - 1500) < 1 && Math.abs(z.line.length - 2000) < 1);
  const k = new N.Tracker(z); assert.ok(!k.update(A, 5, null).arrived); k.update(N.offset(A, 0, 300), 5, null); assert.ok(!k.update(A, 5, null).arrived);
  for (let d = 0; d < 990; d += 10) k.update(z.line.at(d), 5, 90); k.next(z.halts[0]); for (let d = 1000; d < 1970; d += 10) assert.ok(Math.abs(k.update(z.line.at(d), 5, 270).along - d) < 9); assert.ok(k.update(A, 5, 270).arrived);
  const q = N.routeRequest(A, null, A, {}, 2, [M]); assert.equal(q.locations.length, 3); assert.equal(q.alternates, 0); assert.equal(q.locations[1].lon, M[0]);
  assert.equal(new N.Voice().prompt(0, z.man[1], 500, 10), 'In 500 Metern erreichst du deinen Zwischenstopp.'); }
const v = new N.Voice(), m = r.man[0]; assert.equal(v.prompt(0, m, 1900, 30), 'In 2 Kilometern: Links auf die B 70.'); assert.equal(v.prompt(0, m, 1800, 30), ''); assert.equal(v.prompt(0, m, 990, 30), 'In einem Kilometer: Links auf die B 70.'); assert.equal(v.prompt(0, m, 400, 30), 'In 400 Metern: Links auf die B 70.'); assert.equal(v.prompt(0, m, 100, 30), 'Links auf die B 70.');
assert.equal(new N.Voice().prompt(0, m, 1900, 10), '');
const road = N.parseRoad({ shape: enc(pts), edges: [{ begin_shape_index: 0, end_shape_index: 20, speed_limit: 50, names: ['A-Weg'] }, { begin_shape_index: 20, end_shape_index: 40, speed_limit: 'unlimited' }] }, r.line.length);
assert.equal(N.sectionAt(road, 500).limit, 50); assert.equal(N.sectionAt(road, 2500).limit, null); assert.deepEqual(N.parseRoad({ shape: enc(pts.slice(0, 9)), edges: [] }, 4000), []);
assert.deepEqual([N.km(8), N.km(280), N.km(990), N.km(1540), N.km(23400)].map(x => x.join(' ')), ['10 m', '275 m', '1 km', '1,5 km', '23 km']); assert.deepEqual([20, 2580, 3570, 3600, 4320].map(N.minutes), ['1 min', '43 min', '1 h', '1 h', '1 h 12 min']);
const h = new N.Heading(); h.update(90, null, 10); assert.equal(h.update(200, null, .5), 90);
// Auto-Zoom: Stadt nah, Landstraße weiter, Autobahn am weitesten, an der roten Ampel ruhig, vor der Abbiegung nah
{ const z = (kmh, d, ...w) => N.autoZoom(kmh / 3.6, d, N.weite(...w)); assert.ok(z(50, null, 50) < 900 && z(100, null, 100) > 1900 && z(130, null, null, 'motorway') > 2900); assert.ok(z(0, null, 50) > 550 && z(60, null, 80, 'motorway') > 1800);
  assert.ok(z(50, 100, 50) < 440 && z(50, 400, 50) > 800 && z(100, 150, 100) < 620 && z(100, 700, 100) > 1900 && z(100, 300, 130, 'motorway') < 1200); assert.equal(N.weite(null, '', null), null); assert.equal(N.weite(null, 'minor', true), 600); assert.equal(N.weite(null, '', false), 2100);
  const M = [{ along: 100, kind: 'rechts' }, { along: 300, kind: 'gerade' }, { along: 900, kind: 'links' }]; assert.deepEqual([50, 120, 200, 1000].map(d => N.bisAbbiegung(M, d)), [50, 0, 700, null]); }
assert.ok(N.autoZoom(36, 5000) > N.autoZoom(14, 5000)); assert.ok(N.autoZoom(14, 30) < N.autoZoom(14, 5000));
const nodes = [pts[5], N.offset(pts[5], 90, 20), pts[12], N.offset(pts[9], 0, 60)].map(([lon, lat]) => ({ lon, lat })); assert.equal(N.mergeSignals(nodes, r.line, 0).length, 2);
assert.ok(N.isDark([7, 51.5], new Date('2026-12-30T20:00Z'))); assert.ok(!N.isDark([7, 51.5], new Date('2026-06-30T11:00Z')));
assert.ok(Math.abs(new N.Line(r.line.slice(500, 1500)).length - 1000) < 1);
assert.equal(N.parsePlaces({ features: [{ geometry: { coordinates: [7, 51] }, properties: { street: 'Ring', housenumber: '3', city: 'Münster', postcode: '48143' } }] })[0].detail, '48143 Münster');
console.log('Rechenkern: alle Prüfungen bestanden');
