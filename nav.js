// Rechenkern der Web-App, übertragen aus Navigation/Core. Ohne Browser testbar: node Web/test/nav.test.mjs
// Koordinaten sind [Länge, Breite] wie in GeoJSON.
export const RAD = Math.PI / 180, EARTH = 6371000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const norm = d => ((d % 360) + 360) % 360;
export const delta = (a, b) => { const d = norm(b - a); return d > 180 ? d - 360 : d; };
export function dist(a, b) {
  const p1 = a[1] * RAD, p2 = b[1] * RAD, h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((b[0] - a[0]) * RAD / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function bearing(a, b) {
  const p1 = a[1] * RAD, p2 = b[1] * RAD, dl = (b[0] - a[0]) * RAD;
  return norm(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / RAD);
}
export const offset = (c, brg, m) => [
  c[0] + m * Math.sin(brg * RAD) / (EARTH * Math.max(.01, Math.cos(c[1] * RAD))) / RAD, c[1] + m * Math.cos(brg * RAD) / EARTH / RAD];

export function decode(s, precision = 1e6) {
  const out = []; let i = 0, lat = 0, lon = 0;
  const next = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; if (!(b >= 0)) return NaN; r += (b & 31) * 2 ** sh; sh += 5; } while (b >= 32); return r % 2 ? -(r + 1) / 2 : r / 2; };
  while (i < s.length) { const a = next(), o = next(); if (isNaN(a) || isNaN(o)) break; lat += a; lon += o; out.push([lon / precision, lat / precision]); }
  return out;
}

/** Linienzug mit aufsummierten Entfernungen. */
export class Line {
  constructor(raw) {
    this.p = []; this.c = []; let t = 0;
    for (const q of raw) { const l = this.p.at(-1); if (l && l[0] === q[0] && l[1] === q[1]) continue; if (l) t += dist(l, q); this.p.push(q); this.c.push(t); }
    this.length = t;
  }
  index(d) { let lo = 0, hi = this.c.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.c[m] <= d) lo = m; else hi = m; } return lo; }
  at(d) {
    if (d <= 0) return this.p[0]; if (d >= this.length) return this.p.at(-1);
    const i = this.index(d), t = (d - this.c[i]) / Math.max(1e-4, this.c[i + 1] - this.c[i]), a = this.p[i], b = this.p[i + 1];
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }
  slice(from, to) {
    from = Math.max(0, from); to = Math.min(this.length, to); if (to <= from) return [];
    const o = [this.at(from)]; for (let i = this.index(from) + 1; i < this.c.length && this.c[i] < to; i++) if (this.c[i] > from) o.push(this.p[i]);
    return [...o, this.at(to)];
  }
  /** Nächster Punkt. Mit Fenster nur in der Nähe der letzten Stelle, damit Kreuzungen keinen Sprung auslösen.
      Führt die Route dieselbe Straße zurück, entscheiden Fahrtrichtung und Nähe zur letzten Stelle. */
  project(c, lo = -Infinity, hi = Infinity, course = null, last = null) {
    const k = Math.cos(c[1] * RAD), m = EARTH * RAD; let best = null, least = Infinity;
    for (let i = 1; i < this.p.length; i++) {
      if (this.c[i] < lo || this.c[i - 1] > hi) continue;
      const a = this.p[i - 1], b = this.p[i], ax = (a[0] - c[0]) * k * m, ay = (a[1] - c[1]) * m, dx = (b[0] - a[0]) * k * m, dy = (b[1] - a[1]) * m, l = dx * dx + dy * dy;
      if (!l) continue; const t = clamp(-(ax * dx + ay * dy) / l, 0, 1), d = Math.hypot(ax + t * dx, ay + t * dy);
      const along = this.c[i - 1] + t * (this.c[i] - this.c[i - 1]), cost = d + (course != null && Math.abs(delta(course, bearing(a, b))) > 110 ? 30 : 0) + (last == null ? 0 : Math.abs(along - last) * .02);
      if (cost < least) least = cost, best = { along, lateral: d, bearing: bearing(a, b), point: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])] };
    }
    return best;
  }
}

/** Geschwungene Fassung der Route zum Zeichnen. Gerechnet wird weiter mit der genauen Linie, `s` rechnet Strecken um.
    Jeder Punkt in einer Kurve ist das gewichtete Mittel seiner Nachbarschaft. So verschwinden auch kleine Zacken, etwa an Kreiseln. */
export class Soft {
  constructor(line, weit = 13) {
    const L = line.length, at = [0], add = d => { if (d > at.at(-1) + .8 && d < L - .4) at.push(d); }, m = EARTH * RAD; let bis = 0;
    for (let i = 1; i < line.p.length - 1; i++) {
      const v = line.p[i], k = Math.cos(v[1] * RAD), A = [(v[0] - line.p[i - 1][0]) * k * m, (v[1] - line.p[i - 1][1]) * m], C = [(line.p[i + 1][0] - v[0]) * k * m, (line.p[i + 1][1] - v[1]) * m];
      const turn = Math.acos(clamp((A[0] * C[0] + A[1] * C[1]) / Math.max(1e-9, Math.hypot(...A) * Math.hypot(...C)), -1, 1)), c = line.c[i];
      if (turn > .05) { for (let d = Math.max(bis, c - weit - 2); d <= c + weit + 2; d += 2) add(d); bis = c + weit + 2; } else add(c);
    }
    const out = at.map(d => {
      const r = Math.min(weit, d, L - d); if (r < .5) return line.at(d); let x = 0, y = 0, n = 0;
      for (let j = -5; j <= 5; j++) { const w = Math.exp(-((j / 2.4) ** 2)), q = line.at(d + j / 5 * r); x += w * q[0]; y += w * q[1]; n += w; }
      return [x / n, y / n];
    });
    at.push(L); out.push(line.p.at(-1)); const sum = [0]; for (let i = 1; i < out.length; i++) sum.push(sum[i - 1] + dist(out[i - 1], out[i]));
    this.line = new Line(out); this.from = at; this.to = sum;
  }
  s(d) {
    const f = this.from, t = this.to; if (d <= 0) return 0; if (d >= f.at(-1)) return this.line.length;
    let lo = 0, hi = f.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (f[m] <= d) lo = m; else hi = m; }
    return t[lo] + (d - f[lo]) / Math.max(1e-6, f[hi] - f[lo]) * (t[hi] - t[lo]);
  }
  at(d) { return this.line.at(this.s(d)); }
  slice(a, b) { return this.line.slice(this.s(a), this.s(b)); }
}

const KIND = { 4: 'ziel', 5: 'ziel', 6: 'ziel', 9: 'halbrechts', 10: 'rechts', 11: 'scharfrechts', 12: 'wenden', 13: 'wenden', 14: 'scharflinks', 15: 'links', 16: 'halblinks', 18: 'halbrechts', 19: 'halblinks', 20: 'halbrechts', 21: 'halblinks', 23: 'halbrechts', 24: 'halblinks', 25: 'einfaedeln', 37: 'einfaedeln', 38: 'einfaedeln', 26: 'kreisel', 27: 'kreisel' };

export function routeRequest(from, course, to, o, alternates, stops = []) {
  const start = { lat: from[1], lon: from[0] };
  if (course != null) { start.heading = Math.round(course) % 360; start.heading_tolerance = 60; }
  return { locations: [start, ...[...stops, to].map(c => ({ lat: c[1], lon: c[0] }))], costing: 'auto', costing_options: { auto: { use_tolls: o.toll ? 0 : .5, use_highways: o.bab ? 0 : 1 } }, alternates: stops.length ? 0 : alternates, language: 'de-DE', units: 'kilometers' };
}

export function parseRoutes(r) {
  return [r.trip, ...(r.alternates ?? []).map(a => a.trip)].map(parseTrip).filter(Boolean);
}
function parseTrip(trip) {
  if (!trip?.legs?.length) return null;
  // Jeder Zwischenstopp beginnt eine eigene Etappe. Hier werden sie zu einer durchgehenden Route, `halts` merkt sich die Stellen.
  const raw = [], first = []; for (const l of trip.legs) { first.push(raw.length); for (const q of decode(l.shape)) raw.push(q); }
  const along = [0]; for (let i = 1; i < raw.length; i++) along.push(along[i - 1] + dist(raw[i - 1], raw[i]));
  const line = new Line(raw); if (line.p.length < 2) return null; const halts = first.slice(1).map(i => along[i - 1]);
  const man = [], share = {};
  trip.legs.forEach((leg, k) => { for (const s of leg.maneuvers) {
    const via = s.street_names?.at(-1); if (via) share[via] = (share[via] ?? 0) + s.length;
    if (s.type >= 1 && s.type <= 3 || along[first[k] + s.begin_shape_index] == null) continue; // Losfahren
    if (s.type >= 4 && s.type <= 6 && k < halts.length) { man.push({ along: halts[k], text: 'Zwischenstopp', kind: 'halt', street: '', exit: '', toward: '', spoken: '' }); continue; }
    const names = s.begin_street_names ?? s.street_names ?? [], last = man.at(-1);
    // Die Ausfahrt gehört zum Kreisverkehr und ist keine eigene Anweisung.
    if (s.type === 27 && last?.kind === 'kreisel') { last.street ||= names[0] ?? ''; continue; }
    const g = s.sign ?? {}, toward = (g.exit_toward_elements ?? []).slice(0, 2).map(e => e.text).join(', ');
    man.push({ along: along[first[k] + s.begin_shape_index], text: s.instruction, kind: KIND[s.type] ?? 'gerade', street: g.exit_branch_elements?.[0]?.text ?? names[0] ?? '', exit: g.exit_number_elements?.[0]?.text ?? '', ab: s.type === 20 || s.type === 21, round: s.roundabout_exit_count, toward, spoken: s.verbal_pre_transition_instruction ?? s.instruction });
  } });
  if (man.at(-1)?.kind !== 'ziel') man.push({ along: line.length, text: 'Du hast dein Ziel erreicht.', kind: 'ziel', street: '', exit: '', toward: '', spoken: '' });
  return { line, soft: new Soft(line), man, halts, time: trip.summary.time, toll: !!trip.summary.has_toll, via: Object.entries(share).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '' };
}

/** Tempolimit und Straßenname je Abschnitt. Passt die Strecke nicht zur Route, lieber kein Schild als ein falsches. */
export function parseRoad(r, length) {
  const p = decode(r.shape), c = [0]; for (let i = 1; i < p.length; i++) c.push(c[i - 1] + dist(p[i - 1], p[i]));
  if (Math.abs(c.at(-1) - length) >= Math.max(50, length * .01)) return [];
  return r.edges.filter(e => c[e.end_shape_index] > c[e.begin_shape_index]).map(e => ({ from: c[e.begin_shape_index], to: c[e.end_shape_index], limit: e.speed_limit >= 5 && e.speed_limit <= 130 ? e.speed_limit : null, offen: e.speed_limit === 'unlimited', name: e.names?.[0] ?? '', klasse: e.road_class ?? '' }));
}
export const sectionAt = (s, d) => { let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi) >> 1; if (s[m].to <= d) lo = m + 1; else hi = m; } return s[lo]?.from <= d ? s[lo] : null; };

/** Tempolimit der Straße, auf der man ohne Route gerade fährt: letzter Abschnitt der zugeordneten Spur. null, wenn die Richtung nicht passt. */
export function tempoAus(r, course) {
  const e = r?.edges?.at(-1); if (!e || course != null && e.end_heading != null && Math.abs(delta(course, e.end_heading)) > 45) return null;
  return { limit: e.speed_limit >= 5 && e.speed_limit <= 130 ? e.speed_limit : null, offen: e.speed_limit === 'unlimited', name: e.names?.[0] ?? '', klasse: e.road_class ?? '' };
}

/** Andere Abfahrten vor einer Autobahnabfahrt, als Strecke ab dem Anfang des Stücks. Gezählt wird alles, wo man abfahren könnte, auch Rastplätze. null = unbekannt. */
export function andereAbfahrten(r, length, ziel) {
  const p = decode(r.shape ?? ''), c = [0]; for (let i = 1; i < p.length; i++) c.push(c[i - 1] + dist(p[i - 1], p[i]));
  if (!r.edges?.length || Math.abs(c.at(-1) - length) > 40) return null;
  return r.edges.filter(e => (e.end_node?.intersecting_edges ?? []).some(x => x.driveability !== 'backward' && (x.use === 'ramp' || e.end_node.type === 'motor_way_junction'))).map(e => c[e.end_shape_index]).filter(d => d < ziel - 30);
}

/** Verfolgt die Position auf der Route. Drei Messungen daneben oder in falscher Richtung gelten als abgewichen. `treu` heißt, dass der Pfeil auf der Route liegen darf. */
export class Tracker {
  constructor(route) { this.r = route; this.last = null; this.strikes = 0; this.from = 0; this.to = route.halts?.[0] ?? Infinity; }
  /** Nach einem Zwischenstopp zählt nur noch die nächste Etappe. Vorher kann die Position nicht an ihm vorbei springen. */
  next(from, to = Infinity) { this.from = Math.max(0, from - 60); this.to = to; }
  update(pos, accuracy, course) {
    const L = this.r.line, limit = 25 + .8 * clamp(accuracy || 0, 0, 60);
    let p = this.last == null ? null : L.project(pos, Math.max(0, this.last - 60), this.last + 400, course, this.last);
    if (!p || p.lateral > limit) p = L.project(pos, this.from, this.to, course) ?? p;
    if (!p) return null;
    // Fährt das Auto in eine andere Richtung als die Route rund um diese Stelle, ist es nicht mehr auf ihr, auch wenn sie noch nah ist.
    const near = p.lateral <= limit, quer = course == null ? 0 : Math.min(...[-50, -25, 0, 25].map(d => { const a = clamp(p.along + d, 0, Math.max(0, L.length - 6)); return Math.abs(delta(course, bearing(L.at(a), L.at(a + 6)))); }));
    const weg = !near || quer > 120 || quer > 50 && p.lateral > 12;
    if (!weg) this.strikes = 0; else if (course != null) this.strikes++; // im Stand, etwa auf einem Parkplatz, zählt nichts
    if (p.lateral <= limit) this.last = p.along;
    return { ...p, off: this.strikes >= 3, near, treu: !weg, arrived: this.to === Infinity && L.length - p.along < 25 && p.lateral <= limit };
  }
}
export const nextIndex = (r, along) => { const i = r.man.findIndex(m => m.along > along + 3); return i < 0 ? r.man.length - 1 : i; };

const round = v => { const s = v < 100 ? 10 : v < 300 ? 25 : 50; return Math.round(v / s) * s; };
export function km(m) {
  m = Math.max(0, m); if (m < 975) return [String(round(m)), 'm']; const v = m / 1000;
  return [v >= 9.95 ? String(Math.round(v)) : v.toFixed(1).replace('.', ',').replace(',0', ''), 'km'];
}
export const spokenKm = m => { const [v, u] = km(m); return u === 'm' ? v + ' Metern' : v === '1' ? 'einem Kilometer' : v + ' Kilometern'; };
/** Dauer: bis 59 Minuten „43 min“, darüber „1 h 12 min“. */
export const minutes = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : ''); };

/** Ansagen: auf schnellen Straßen 2 km vorher, überall 1 km vorher, kurz davor und beim Abbiegen. */
export class Voice {
  constructor() { this.i = -1; this.s = -1; }
  prompt(i, m, d, v) {
    if (i !== this.i) { this.i = i; this.s = -1; }
    const w = Math.max(v, 4), s = d <= Math.max(35, w * 5) ? 3 : d <= Math.max(200, w * 15) ? 2 : d <= 1000 ? 1 : d <= 2000 && v > 19 ? 0 : -1;
    if (s <= this.s) return ''; this.s = s;
    if (s === 3) return m.kind === 'ziel' || m.kind === 'halt' ? '' : m.spoken;
    const t = spokenKm(s === 1 && d > 900 ? 1000 : s === 0 && d > 1850 ? 2000 : d);
    return m.kind === 'halt' ? `In ${t} erreichst du deinen Zwischenstopp.` : m.kind === 'ziel' ? `In ${t} erreichst du dein Ziel.` : `In ${t}: ${m.spoken}`;
  }
}

/** Fahrtrichtung. Hält im Stand die letzte Richtung, damit die Karte an der Ampel nicht kreiselt. */
export class Heading {
  constructor() { this.h = null; }
  update(course, route, v) {
    const t = v < 1.5 ? (this.h == null ? route ?? course : null) : course != null && route != null && Math.abs(delta(course, route)) < 35 ? route : course ?? route;
    if (t == null) return this.h ?? 0;
    if (this.h == null) this.h = t; else { const d = delta(this.h, t); this.h = norm(this.h + d * (Math.abs(d) > 45 ? .85 : .6)); }
    return this.h;
  }
}

const zwischen = (S, x) => { for (let i = 1; i < S.length; i++) if (x <= S[i][0]) return S[i - 1][1] + (S[i][1] - S[i - 1][1]) * Math.max(0, x - S[i - 1][0]) / (S[i][0] - S[i - 1][0]); return S.at(-1)[1]; };
/** Angenehmer Kameraabstand für eine Straße: im Ort nah, auf der Landstraße weiter, auf der Autobahn am weitesten. null = unbekannt.
    ort sagt, ob die Stelle laut Karte bebaut ist. */
export function weite(limit, klasse, ort = null) {
  const w = limit && zwischen([[30, 600], [50, 800], [70, 1300], [100, 2100], [130, 3400]], limit);
  if (klasse === 'motorway') return Math.max(2500, w ?? 3400); if (w) return w;
  if (/^(residential|service|service_other|living_street)$/.test(klasse ?? '') || klasse === 'minor' && ort) return 600;
  return ort == null ? null : ort ? 800 : 2100;
}
/** Kameraabstand in Metern. Das Tempo verschiebt ihn nur wenig, damit das Bild an Ampeln und im Stau ruhig bleibt.
    Zur nächsten Abbiegung rückt die Karte so heran, dass die Stelle immer gut im Bild liegt und groß genug ist. */
export function autoZoom(v, toTurn, basis = null) {
  const s = zwischen([[0, 550], [30, 700], [50, 950], [80, 1600], [130, 3000], [200, 4200]], v * 3.6), c = basis == null ? s : Math.max(basis * .75, Math.min(basis * 1.1, s));
  return toTurn == null ? c : Math.min(c, Math.max(330 + c * .12, toTurn * 3.6));
}
/** Entfernung bis zur nächsten Stelle, an der genaues Hinsehen hilft. Geradeaus und Einfädeln zählen nicht. Kurz nach dem Abbiegen bleibt die Karte noch nah. */
export function bisAbbiegung(man, along) {
  const m = man.find(m => m.along > along - 30 && m.kind !== 'gerade' && m.kind !== 'einfaedeln'); return m ? Math.max(0, m.along - along) : null;
}

/** Ampeln: Abfrage für einen Abschnitt und eine Ampel je Kreuzung. */
export const CHUNK = 12000;
export function signalQuery(L, from) {
  const end = Math.min(L.length, from + CHUNK), p = []; for (let d = from; d < end; d += 80) p.push(L.at(d)); p.push(L.at(end));
  return `[out:json][timeout:15];node(around:25,${p.map(q => q[1].toFixed(5) + ',' + q[0].toFixed(5)).join(',')})[highway=traffic_signals];out skel;`;
}
export function mergeSignals(nodes, L, from) {
  const a = nodes.map(n => L.project([n.lon, n.lat], from, from + CHUNK)).filter(p => p && p.lateral < 28).map(p => p.along).sort((x, y) => x - y), g = [];
  for (const d of a) if (g.length && d - g.at(-1)[0] < 55) g.at(-1).push(d); else g.push([d]);
  return g.map(s => L.at((s[0] + s.at(-1)) / 2));
}

export function parsePlaces(r) {
  const seen = new Set();
  return r.features.flatMap(f => {
    const p = f.properties, c = f.geometry.coordinates, street = [p.street, p.housenumber].filter(Boolean).join(' '), name = p.name ?? street; if (!name) return [];
    const town = [p.postcode, p.city].filter(Boolean).join(' '), detail = [name === street ? '' : street, town === name ? '' : town, town ? '' : p.state].filter(Boolean).join(', ') || p.country || '';
    if (seen.has(name + detail)) return []; seen.add(name + detail); return [{ name, detail, c }];
  });
}

/** Sonnenstand unter -2 Grad gilt als Nacht. */
export function isDark(c, date) {
  const n = date / 864e5 - 10957.5, l = norm(280.46 + .9856474 * n), g = norm(357.528 + .9856003 * n) * RAD, la = (l + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * RAD, e = 23.439 * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(la), Math.cos(la)) / RAD, de = Math.asin(Math.sin(e) * Math.sin(la)), h = delta(ra, norm(280.46061837 + 360.98564736629 * n) + c[0]) * RAD, b = c[1] * RAD;
  return Math.asin(Math.sin(b) * Math.sin(de) + Math.cos(b) * Math.cos(de) * Math.cos(h)) / RAD < -2;
}
