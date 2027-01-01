/* Macht die Kartenkacheln weicher, bevor MapLibre sie zeichnet: runde Hausecken, geschwungene Straßen und Flächen.
   Läuft in den Hintergrund-Workern der Karte. Geändert wird nur die Geometrie, alles andere bleibt Byte für Byte gleich. */
(g => {
  const TEXT = new TextDecoder(), ENC = new TextEncoder();
  // ---------- Protobuf ----------
  function varint(b, p) { let r = 0, m = 1, c; do { c = b[p.i++]; r += (c & 127) * m; m *= 128; } while (c >= 128); return r; }
  function* fields(b, from, to) {
    const p = { i: from };
    while (p.i < to) {
      const start = p.i, k = varint(b, p), w = k & 7, n = Math.floor(k / 8); let a = p.i, v = 0;
      if (w === 2) { const l = varint(b, p); a = p.i; p.i += l; } else if (w === 0) v = varint(b, p); else p.i += w === 1 ? 8 : 4;
      yield { n, start, a, end: p.i, v };
    }
  }
  class Out {
    constructor(n) { this.b = new Uint8Array(n); this.i = 0; }
    room(n) { if (this.i + n > this.b.length) { const c = new Uint8Array(Math.max(this.b.length * 2, this.i + n)); c.set(this.b.subarray(0, this.i)); this.b = c; } }
    int(v) { this.room(6); while (v >= 128) { this.b[this.i++] = v % 128 | 128; v = Math.floor(v / 128); } this.b[this.i++] = v; }
    raw(s) { this.room(s.length); this.b.set(s, this.i); this.i += s.length; }
    part(n, s) { this.int(n * 8 + 2); this.int(s.length); this.raw(s); }
    get done() { return this.b.subarray(0, this.i); }
  }
  // ---------- Geometrie ----------
  const SCALE = 2; // doppelt feines Raster, damit kleine Rundungen glatt bleiben
  function decode(b, a, end, closed) {
    const p = { i: a }, parts = []; let x = 0, y = 0, cur = null;
    while (p.i < end) {
      const c = varint(b, p), id = c & 7, n = c >> 3; if (id === 7) continue;
      for (let k = 0; k < n; k++) {
        const u = varint(b, p), v = varint(b, p); x += u >>> 1 ^ -(u & 1); y += v >>> 1 ^ -(v & 1);
        if (id === 1) parts.push(cur = []); const l = cur.at(-1), q = [x * SCALE, y * SCALE]; if (!l || l[0] !== q[0] || l[1] !== q[1]) cur.push(q);
      }
    }
    if (closed) for (const r of parts) { const f = r[0], l = r.at(-1); if (r.length > 1 && f[0] === l[0] && f[1] === l[1]) r.pop(); }
    return parts;
  }
  const zig = v => v < 0 ? -2 * v - 1 : 2 * v;
  function encode(parts, type) {
    const o = new Out(256); let x = 0, y = 0;
    const go = q => { const a = Math.round(q[0]), b = Math.round(q[1]); o.int(zig(a - x)); o.int(zig(b - y)); x = a; y = b; };
    if (type === 1) { const all = parts.flat(); o.int(all.length * 8 + 1); all.forEach(go); return o.done; }
    for (const r of parts) {
      const c = [], min = type === 3 ? 3 : 2; for (const q of r) { const e = [Math.round(q[0]), Math.round(q[1])], l = c.at(-1); if (!l || l[0] !== e[0] || l[1] !== e[1]) c.push(e); }
      if (c.length < min) continue;
      o.int(9); go(c[0]); o.int((c.length - 1) * 8 + 2); for (let i = 1; i < c.length; i++) go(c[i]); if (type === 3) o.int(15);
    }
    return o.done;
  }
  /** Ersetzt Ecken durch Bögen. reach = längster Anschnitt, dev(punkt) = größter Abstand des Bogens von der Ecke, von = kleinster Winkel. */
  function soft(r, closed, reach, dev, from = .07, fine = .3) {
    const n = r.length; if (n < 3) return r; const out = closed ? [] : [r[0]];
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
      const a = r[(i + n - 1) % n], v = r[i], b = r[(i + 1) % n], ax = a[0] - v[0], ay = a[1] - v[1], bx = b[0] - v[0], by = b[1] - v[1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      const turn = Math.PI - Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)))), d = turn > from ? dev(v) : 0;
      const c = d ? Math.min(reach, .45 * la, .45 * lb, 2 * d / Math.sin(turn / 2)) : 0; if (c < 1) { out.push(v); continue; }
      const p = [v[0] + ax / la * c, v[1] + ay / la * c], q = [v[0] + bx / lb * c, v[1] + by / lb * c], s = Math.max(2, Math.min(6, Math.round(turn / fine)));
      for (let k = 0; k <= s; k++) { const t = k / s, u = 1 - t; out.push([u * u * p[0] + 2 * u * t * v[0] + t * t * q[0], u * u * p[1] + 2 * u * t * v[1] + t * t * q[1]]); }
    }
    if (!closed) out.push(r[n - 1]); return out;
  }
  const area = r => { let s = 0; for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
  /** Zieht einen Ring nach innen (Löcher werden größer). */
  function inset(r, d) {
    const n = r.length; return r.map((v, i) => {
      const a = r[(i + n - 1) % n], b = r[(i + 1) % n], ux = v[0] - a[0], uy = v[1] - a[1], wx = b[0] - v[0], wy = b[1] - v[1], lu = Math.hypot(ux, uy) || 1, lw = Math.hypot(wx, wy) || 1;
      let nx = -uy / lu - wy / lw, ny = ux / lu + wx / lw; const l = Math.hypot(nx, ny); if (l < .2) return v; nx /= l; ny /= l;
      const m = d / Math.max(.6, l / 2); return [v[0] + nx * m, v[1] + ny * m];
    });
  }
  const key = (x, y) => (x + 65536) * 262144 + y + 65536;
  const mische = (a, b) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };
  const mitte = r => { let x = 0, y = 0; for (const v of r) x += v[0], y += v[1]; return [x / r.length, y / r.length]; };
  /** Gedrehtes Rechteck um ein Haus, ausgerichtet an seiner längsten Wand: Mitte, Richtung, halbe Länge und halbe Breite. */
  function rahmen(r) {
    let best = 0, ux = 1, uy = 0; for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n], x = b[0] - a[0], y = b[1] - a[1], l = x * x + y * y; if (l > best) { best = l; ux = x / Math.sqrt(l); uy = y / Math.sqrt(l); } }
    let p0 = 1e9, p1 = -1e9, q0 = 1e9, q1 = -1e9; for (const v of r) { const p = v[0] * ux + v[1] * uy, q = v[1] * ux - v[0] * uy; if (p < p0) p0 = p; if (p > p1) p1 = p; if (q < q0) q0 = q; if (q > q1) q1 = q; }
    let L = (p1 - p0) / 2, B = (q1 - q0) / 2; const p = (p0 + p1) / 2, q = (q0 + q1) / 2, c = [p * ux - q * uy, p * uy + q * ux]; if (B > L) { [L, B] = [B, L]; [ux, uy] = [-uy, ux]; } return { c, ux, uy, L, B };
  }
  const platte = (f, p0, p1, q0, q1) => [[p0, q0], [p1, q0], [p1, q1], [p0, q1]].map(([p, q]) => [f.c[0] + p * f.ux - q * f.uy, f.c[1] + p * f.uy + q * f.ux]);

  function layer(b, a, end, name, unit, out, wege, kantig, ort) { // unit = Rastereinheiten je Meter
    const list = [], rest = []; let version = null;
    for (const f of fields(b, a, end)) {
      if (f.n === 2) { const e = { tags: [], type: 0, geo: null }; for (const q of fields(b, f.a, f.end)) if (q.n === 3) e.type = q.v; else if (q.n === 4) e.geo = q; else e.tags.push(b.subarray(q.start, q.end)); if (e.geo) { e.parts = decode(b, e.geo.a, e.geo.end, e.type === 3); list.push(e); } }
      else if (f.n === 3 || f.n === 4 || f.n === 15) rest.push(b.subarray(f.start, f.end)); // Schlüssel, Werte, Version
    }
    const write = (title, shape, type) => {
      const o = new Out((end - a) * 2); o.part(1, ENC.encode(title)); for (const r of rest) o.raw(r); o.int(40); o.int(4096 * SCALE);
      for (const e of list) {
        const parts = shape(e); if (!parts?.length) continue; const geo = encode(parts, type ?? e.type); if (!geo.length) continue;
        const f = new Out(geo.length + 64); for (const t of e.tags) f.raw(t); f.int(24); f.int(type ?? e.type); f.part(4, geo); o.part(2, f.done);
      }
      out.part(3, o.done);
    };
    const tabelle = () => {
      const keys = [], values = [];
      for (const r of rest) { const p = { i: 0 }, n = Math.floor(varint(r, p) / 8); if (n === 15) continue; const l = varint(r, p); if (n === 3) keys.push(TEXT.decode(r.subarray(p.i, p.i + l))); else { let v = null; for (const q of fields(r, p.i, r.length)) { const d = new DataView(r.buffer, r.byteOffset); v = q.n === 1 ? TEXT.decode(r.subarray(q.a, q.end)) : q.n === 2 ? d.getFloat32(q.a, true) : q.n === 3 ? d.getFloat64(q.a, true) : q.n === 4 || q.n === 5 || q.n === 7 ? q.v : q.n === 6 ? (q.v % 2 ? -(q.v + 1) / 2 : q.v / 2) : null; } values.push(v); } }
      return { keys, values };
    };
    if (name === 'building') {
      // Kachel und Karte fassen viele Häuser zu einer Form zusammen. Hier wird jedes wieder einzeln behandelt: Außenringe laufen andersherum als Löcher.
      const E = 4096 * SCALE, m2 = unit * unit, { keys, values } = tabelle(); let houses = [];
      const hk = keys.indexOf('render_height');
      for (const e of list) {
        if (e.type !== 3 || !e.parts.length) continue; let tags = new Uint8Array(0), h = 6; for (const t of e.tags) for (const q of fields(t, 0, t.length)) if (q.n === 2) { tags = t.subarray(q.a, q.end); const p = { i: 0 }; while (p.i < tags.length) { const k = varint(tags, p), v = varint(tags, p); if (k === hk) h = values[v] ?? 6; } }
        const s = Math.sign(area(e.parts[0])) || 1; let cur = null;
        for (const r of e.parts) { const a = area(r) * s / m2; if (r.length < 3) continue; if (a > 0) houses.push(cur = { ring: r, holes: [], a, tags, h, s }); else if (cur) cur.holes.push(r); }
      }
      // Ecken, an denen ein Nachbarhaus anschließt, bleiben stehen. So bleiben Häuserzeilen geschlossen.
      const seen = new Map(); houses.forEach((e, i) => { for (const v of e.ring) { const k = key(v[0], v[1]), s = seen.get(k); seen.set(k, s === undefined || s === i ? i : -1); } });
      const fest = v => seen.get(key(v[0], v[1])) === -1, cell = 40 * unit, grid = new Map(), at = (x, y) => Math.floor(x / cell) * 4096 + Math.floor(y / cell);
      for (const e of houses) {
        e.c = mitte(e.ring); e.r = Math.sqrt(e.a) / 2; e.rand = e.ring.some(v => v[0] <= 0 || v[1] <= 0 || v[0] >= E || v[1] >= E); e.zeile = e.ring.some(fest);
        const k = at(e.c[0], e.c[1]), l = grid.get(k); if (l) l.push(e); else grid.set(k, [e]);
        // Jedes Haus bekommt feste Zufallszahlen aus seiner Lage. An Kachelrändern bleibt es neutral, damit beide Hälften zusammenpassen.
        const z = (n) => mische(Math.round(e.c[0] / 2) + n * 17, Math.round(e.c[1] / 2) - n * 31); e.ton = e.rand ? 0 : Math.floor(z(1) * 8); e.dh = e.rand ? 1 : Math.floor(z(2) * 4);
        const f = rahmen(e.ring), voll = e.a * m2 / (4 * f.L * f.B); e.f = f; e.dach = e.rand || e.holes.length ? '' : e.a < 420 && e.a > 34 && e.h < 15 && voll > .74 && !(e.zeile && e.a < 60) ? (z(3) < .62 ? 'giebel' : z(3) < .84 ? 'walm' : '') : e.a > 420 && voll > .7 ? (e.a > 1100 ? (z(3) < .6 ? 'hallen' : '') : z(3) < .55 ? 'aufbau' : '') : '';
        if (kantig) e.dach = e.dach === 'hallen' || e.dach === 'aufbau' ? 'aufbau' : '';
      }
      const bau = ort.bau = besonders(houses, ort, unit, wege, kantig); houses = houses.filter(e => !e.weg);
      // Platz bis zum nächsten Haus und bis zur nächsten Straße: So weit darf ein Haus beim Herauszoomen wachsen.
      for (const e of houses) {
        e.platz = 99; if (e.rand) { e.platz = .8; continue; }
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
          const k = at(e.c[0] + i * cell, e.c[1] + j * cell);
          for (const o of grid.get(k) ?? []) if (o !== e && o.a > 25) e.platz = Math.min(e.platz, Math.hypot(o.c[0] - e.c[0], o.c[1] - e.c[1]) / unit / 2 - (e.r + o.r) / 2 * 1.02);
          for (const q of wege.get(k) ?? []) { if (q[2]) continue; const x = q[0] - e.c[0], y = q[1] - e.c[1], l = Math.hypot(x, y) / unit || 1, p = Math.abs(x * e.f.ux + y * e.f.uy) / unit / l, t = Math.sqrt(1 - p * p); e.platz = Math.min(e.platz, l - Math.min(e.f.L / unit / Math.max(p, .01), e.f.B / unit / Math.max(t, .01)) - 4); }
        }
      }
      const schreibe = (title, groups, extra = []) => { // extra = zusätzliche Eigenschaften [Name, Werte]
        const o = new Out(Math.max(4096, end - a)); o.part(1, ENC.encode(title)); for (const r of rest) o.raw(r); let nv = values.length; const from = [];
        for (const [k, vs] of extra) { o.part(3, ENC.encode(k)); from.push(nv); nv += vs.length; for (const v of vs) { const b = new Uint8Array(9); b[0] = 25; new DataView(b.buffer).setFloat64(1, v, true); o.part(4, b); } }
        o.int(40); o.int(E);
        for (const g of groups.values()) { const geo = encode(g.rings, 3); if (!geo.length) continue; const t = new Out(g.tags.length + 16); t.raw(g.tags); g.set.forEach((v, i) => { t.int(keys.length + i); t.int(from[i] + v); }); const f = new Out(geo.length + 64); f.part(2, t.done); f.int(24); f.int(3); f.part(4, geo); o.part(2, f.done); }
        out.part(3, o.done);
      };
      const TON = ['ton', [0, 1, 2, 3, 4, 5, 6, 7]], DH = ['dh', [-.6, .3, 1.3, 2.4]], names = new Map(), nr = t => { const k = t.join(); let n = names.get(k); if (n === undefined) names.set(k, n = names.size); return n; };
      for (const e of houses) e.nr = nr(e.tags);
      const sammle = (ok, rings, set) => { const g = new Map(); for (const e of houses) { if (!ok(e)) continue; const s = set(e), k = e.nr + '|' + s.join(); let x = g.get(k); if (!x) g.set(k, x = { tags: e.tags, set: s, rings: [] }); for (const r of rings(e)) x.rings.push(r); } return g; };
      const haus = e => [e.ton, e.dh], eigen = [TON, DH];
      /** Dach aus schmalen Stufen, links und rechts vom First verschieden hell. Große Bauten tragen Aufbauten oder Oberlichter. */
      const dach = (title, n, size) => {
        const g = new Map(), add = (e, st, hell, ring, sh = 1) => { const k = e.nr + '|' + e.ton + '|' + e.dh + '|' + st + '|' + hell + sh; let x = g.get(k); if (!x) g.set(k, x = { tags: e.tags, set: [e.ton, e.dh, st, hell, sh], rings: [] }); x.rings.push(e.s * area(ring) < 0 ? ring.reverse() : ring); };
        for (const e of houses) {
          if (!e.dach || e.a < (n < 3 ? 60 : 0)) continue; const d = size(e) * unit, f = e.f, L = f.L + d, B = f.B + d, licht = f.ux * .55 - f.uy * .83 > 0 ? 1 : 0;
          if (e.dach === 'giebel' || e.dach === 'walm') for (let k = 0; k < n; k++) { const b = B * (1 - (k + .35) / (n + .1)), l = L - (e.dach === 'walm' ? .85 : .16) * (B - b) - .25 * unit, t = k; add(e, t, licht ? 1 : 0, platte(f, -l, l, -b, 0), 0); add(e, t, licht ? 0 : 1, platte(f, -l, l, 0, b), 0); }
          else if (e.dach === 'aufbau') add(e, 0, 1, platte(f, -L * (.15 + .1 * e.dh), L * .5, -B * .45, B * .4));
          else { const z = Math.max(2, Math.min(5, Math.round(L / unit / 14))); for (let k = 0; k < z; k++) { const p = L * ((k + .5) / z * 1.7 - .85); add(e, 0, 1, platte(f, p - 1.6 * unit, p + 1.6 * unit, -B * .72, B * .72)); } }
        }
        schreibe(title, g, [TON, DH, ['st', Array.from({ length: n }, (_, k) => k * 4 / n)], ['hell', [0, 1]], ['sh', [4 / n, 1.3]]]);
      };
      if (kantig) {
        // Klare Kanten: Häuser bleiben, wie sie in der Karte stehen. Große Bauten tragen einen Aufbau.
        for (const e of houses) e.rough = e.ring;
        schreibe('building', sammle(() => true, e => [e.ring, ...e.holes], haus), eigen); dach('first', 1, () => 0);
      }
      bau.stufe(0, houses, () => 0);
      const spitz = e => e.dach === 'giebel' || e.dach === 'walm', big = (e, h) => e.holes.filter(r => Math.abs(area(r)) > h * m2);
      if (!kantig) for (const e of houses) { const s = Math.min(1, e.r / 6); e.round = [e.ring, ...e.holes].map(r => soft(r, true, 5 * s * unit, v => fest(v) ? 0 : (spitz(e) ? .7 : 1.5) * unit, .25, .45)); e.rough = soft(e.ring, true, 4 * unit, () => 1.5 * unit, .5, 1); }
      if (!kantig) schreibe('building', sammle(() => true, e => e.round, haus), eigen);
      // Zwei schmalere Lagen oben lassen flache Dachkanten rund wirken.
      if (!kantig) for (const [n, d] of [['dach1', .45], ['dach2', 1.2]]) schreibe(n, sammle(e => !spitz(e) && e.a > 30, e => [e.round[0], ...e.round.slice(1).filter(r => Math.abs(area(r)) > 30 * m2)].map(r => inset(r, d * unit)), haus), eigen);
      if (!kantig) dach('first', 12, () => .35);
      // Beim Herauszoomen wachsen die Häuser in drei Stufen, kleine am stärksten, aber nie in die Straße oder in den Nachbarn hinein.
      const klein = e => Math.max(0, Math.min(1, (Math.log(1600) - Math.log(Math.max(e.a, 1))) / (Math.log(1600) - Math.log(200))));
      const wuchs = (k, g, eng) => e => Math.max(.5, Math.min(g + (k - g) * klein(e), e.platz * eng + .4));
      for (const [n, k, g, eng, min, rund, steps] of [['gross0', 4.2, .7, .9, 18, .9, 6], ['gross1', 8, 1.8, 1.05, 28, 1.3, 4], ['gross2', 11, 3.8, 1.3, 45, 2.4, 2]]) {
        const size = wuchs(k, g, eng), ring = e => [inset(e.rough, -size(e) * unit * e.s), ...big(e, 260).map(r => inset(r, -size(e) * unit * e.s))]; for (const e of houses) e.block = e.a > min ? ring(e) : null; bau.stufe(+n.at(-1) + 1, houses, size);
        schreibe(n, sammle(e => e.block, e => e.block, haus), eigen); if (kantig) continue; schreibe(n + 'd', sammle(e => e.block && !spitz(e), e => e.block.map(r => inset(r, rund * unit * e.s)), haus), eigen); dach(n + 'f', steps, size);
        if (n === 'gross1') schreibe('schattenb', sammle(e => e.block, e => [inset(e.block[0], -2 * unit * e.s)], () => []));
      }
      // Grundriss für den Schatten. Den weichen Rand zeichnet der Stil als verwischte Linie.
      if (!kantig) schreibe('schatten1', sammle(e => e.a > 12, e => [inset(e.rough, -.6 * unit * e.s)], () => []));
    } else if (name === 'transportation') {
      // An Kreuzungen darf die Kurve kaum wandern, sonst passen die Seitenstraßen nicht mehr.
      const ends = new Map(), add = v => { const k = key(v[0], v[1]); ends.set(k, (ends.get(k) ?? 0) + 1); }; for (const e of list) if (e.type === 2) for (const r of e.parts) { add(r[0]); add(r.at(-1)); }
      write(name, e => e.type === 2 ? e.parts.map(r => soft(r, false, 26 * unit, v => (ends.has(key(v[0], v[1])) ? 1 : 3) * unit)) : e.parts);
      if (kantig) bauwerke(list, tabelle(), unit, out);
    } else {
      if (name === 'landcover') felder(list, tabelle(), unit, out, ort);
      if (ort.z < 13) return;
      // Bäume halten Abstand zu Straßen und Wegen.
      const zelle = 40 * unit, weit = (kantig ? 11 : 9) * unit, frei = q => { const i = Math.floor(q[0] / zelle), j = Math.floor(q[1] / zelle); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const w of wege.get((i + a) * 4096 + j + b) ?? []) if (Math.abs(w[0] - q[0]) < weit && Math.abs(w[1] - q[1]) < weit) return false; return true; };
      if (name === 'landcover' || name === 'park') write(name === 'park' ? 'baum_park' : 'baum_wald', e => e.type === 3 ? [trees(e.parts, (name === 'park' ? kantig ? 19 : 30 : kantig ? 16 : 15) * unit, 2200).filter(frei)].filter(p => p.length) : null, 1);
      write(name, e => e.type === 3 ? e.parts.map(r => soft(r, true, 22 * unit, () => 5 * unit)) : e.type === 2 ? e.parts.map(r => soft(r, false, 26 * unit, () => 4 * unit)) : e.parts);
    }
  }
  // ---------- Tankstellen, Supermärkte und Ladesäulen ----------
  const PLATZ = 0, HELL = 1, WAND = 2, TANK = 3, MARKT = 4, STROM = 5, LICHT = 6, DUNKEL = 7, ZEICHEN = 8; // Farben stehen im Stil
  const innen = (r, x, y) => { let d = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if (a[1] > y !== b[1] > y && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) d = !d; } return d; };
  /** Nächste Stelle auf einem Ring: Punkt, Abstand und Richtung nach außen. */
  function wandbei(r, c) {
    let best = null; for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], ll = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / ll)), x = a[0] + dx * t, y = a[1] + dy * t, d = Math.hypot(c[0] - x, c[1] - y); if (!best || d < best.d) best = { x, y, d, nx: dy / Math.sqrt(ll), ny: -dx / Math.sqrt(ll) }; }
    if (area(r) < 0) { best.nx *= -1; best.ny *= -1; } return best;
  }
  /** Tankstellen werden als kleine Anlage gebaut: Dach auf Säulen, Zapfsäulen, Preismast und hinten, von der Straße abgewandt, der Shop. Supermärkte behalten ihren
      Grundriss und bekommen ein farbiges Band, einen hellen Eingang und einen Einkaufswagen auf dem Dach. Dazu kommen Ladesäulen mit Stellplatz. */
  function besonders(houses, { punkte = [], strom = [] }, unit, wege, kantig) {
    const E = 4096 * SCALE, teile = [[], [], [], []], m2 = unit * unit, drin = c => c[0] >= 0 && c[1] >= 0 && c[0] < E && c[1] < E;
    const nah = (e, c, w) => Math.abs(c[0] - e.f.c[0]) < (e.f.L + e.f.B) + w && Math.abs(c[1] - e.f.c[1]) < (e.f.L + e.f.B) + w;
    /** Achse des nächsten Hauses. So stehen die Anlagen parallel zur Umgebung, Zeichen zeigen eher nach Norden. */
    const achse = c => { let b = null, d = 60 * unit; for (const e of houses) { const l = Math.hypot(e.c[0] - c[0], e.c[1] - c[1]); if (l < d && e.a > 25) { d = l; b = e.f; } } let ux = b?.ux ?? 1, uy = b?.uy ?? 0; if (Math.abs(uy) > Math.abs(ux)) [ux, uy] = [uy, -ux]; if (ux < 0) { ux = -ux; uy = -uy; } return { ux, uy }; };
    const raus = (c, rand) => { let tief = null; for (const e of houses) { const w = rand(e); if (e.weg || !nah(e, c, w)) continue; const q = wandbei(e.ring, c), d = innen(e.ring, c[0], c[1]) ? -q.d : q.d; if (d < w && (!tief || d - w < tief.d)) tief = { d: d - w, c: d < 0 || q.d < 1 ? [q.x + q.nx * w, q.y + q.ny * w] : [q.x + (c[0] - q.x) / q.d * w, q.y + (c[1] - q.y) / q.d * w] }; } return tief?.c ?? c; };
    const strasse = c => { const cell = 40 * unit, i = Math.floor(c[0] / cell), j = Math.floor(c[1] / cell); let b = null, d = 1e9; for (let a = -3; a <= 3; a++) for (let k = -3; k <= 3; k++) for (const q of wege?.get((i + a) * 4096 + j + k) ?? []) { const l = Math.hypot(q[0] - c[0], q[1] - c[1]); if (!q[2] && l < d) { d = l; b = q; } } return b && { q: b, d }; };
    const maerkte = new Set(), tanken = [];
    for (const p of punkte) if (p.art === 'markt') {
      let b = null, d = 25 * unit; for (const e of houses) { if (e.a < 80 || !nah(e, p.c, d)) continue; if (innen(e.ring, p.c[0], p.c[1])) { b = e; break; } const q = wandbei(e.ring, p.c); if (e.a > 150 && q.d < d) { d = q.d; b = e; } }
      if (b) { maerkte.add(b); b.dach = ''; }
    }
    for (const p of punkte) if (p.art === 'tank') {
      const a = achse(p.c); for (const e of houses) if (!maerkte.has(e) && e.a < 900 && (Math.hypot(e.c[0] - p.c[0], e.c[1] - p.c[1]) < 24 * unit || innen(e.ring, p.c[0], p.c[1]))) e.weg = true;
      const c = raus(p.c, () => 17 * unit), s = strasse(c), v = s && (s.q[1] - c[1]) * a.ux - (s.q[0] - c[0]) * a.uy > 0 ? -1 : 1; if (drin(p.c)) tanken.push({ c, ux: a.ux * v, uy: a.uy * v, v, frei: s ? s.d / unit : 99 });
    }
    const saeulen = []; for (const p of strom) if (drin(p.c)) { const g = saeulen.find(q => Math.hypot(q.c[0] - p.c[0], q.c[1] - p.c[1]) < 12 * unit); if (g) g.k = g.k.map((v, i) => v | p.k[i]); else saeulen.push({ c: p.c, k: p.k, ...achse(p.c) }); }
    const stufe = (n, houses, size) => {
      const add = (r, b, h, f, k) => { if (area(r) < 0) r.reverse(); teile[n].push({ type: 3, parts: [r], p: { f, b, h, ...k && { k0: k[0], k1: k[1], k2: k[2], k3: k[3] } } }); };
      const bauer = (o, s, k, hoch = 1) => { const m = s * unit, f = { c: o.c, ux: o.ux, uy: o.uy }; return {
        box: (p0, p1, q0, q1, b, h, farbe, rund = 0) => { const r = platte(f, p0 * m, p1 * m, q0 * m, q1 * m); add(rund && !kantig ? soft(r, true, rund * m, () => rund * .5 * m, .3, .5) : r, b * hoch, h * hoch, farbe, k); },
        form: (pts, x, y, g, b, h, farbe) => add(pts.map(([p, q]) => [f.c[0] + ((x + p * g) * f.ux - (y + q * g) * f.uy) * m, f.c[1] + ((x + p * g) * f.uy + (y + q * g) * f.ux) * m]), b * hoch, h * hoch, farbe, k) }; };
      for (const t of tanken) {
        const s = Math.min([1.2, 1.5, 2.1, 2.8][n], Math.max([1.1, 1.3, 1.7, 2.3][n], (t.frei + 3) / 12)), { box, form } = bauer(t, s);
        for (const e of houses) if (!maerkte.has(e) && Math.hypot(e.c[0] - t.c[0], e.c[1] - t.c[1]) < 15 * s * unit) e.block = null;
        box(-15, 17, -10, 15, 0, .25, PLATZ, 3); box(-10, 10, 8, 14.5, 0, 4.2, WAND, 1); box(-9.3, 9.3, 8.7, 13.8, 4.2, 4.6, HELL, 1); box(-8, 8, 7.6, 8.2, .7, 3.3, LICHT);
        for (const p of [-8.5, 8.5]) for (const q of [-4, 4]) box(p - .45, p + .45, q - .45, q + .45, .25, 5.2, HELL);
        for (const p of [-4, 4]) for (const q of [-4.2, 4.2]) { box(p - 1.7, p + 1.7, q - .8, q + .8, .25, .5, HELL, .6); box(p - .95, p + .95, q - .5, q + .5, .5, 2.3, TANK); box(p - .95, p + .95, q - .5, q + .5, 2.3, 2.7, HELL); }
        box(-12, 12, -7, 6.6, 5.2, 6.6, TANK, 2); box(-10.9, 10.9, -5.9, 5.5, 6.6, 6.9, HELL, 1.5);
        const g = 1.35 * t.v, zapf = (p0, p1, q0, q1, b, h, f) => form([[p0, q0], [p1, q0], [p1, q1], [p0, q1]], 0, 0, g, b, h, f);
        zapf(-2.1, .9, -2.7, 2.2, 6.9, 7.1, ZEICHEN); zapf(-2.6, 1.4, 2.2, 2.9, 6.9, 7.1, ZEICHEN); zapf(-1.5, .3, -2, -.5, 7.1, 7.2, HELL); zapf(.9, 1.9, .2, .75, 6.9, 7.1, ZEICHEN); zapf(1.9, 2.45, -1.5, .75, 6.9, 7.1, ZEICHEN); zapf(1.1, 2.45, -2.1, -1.5, 6.9, 7.1, ZEICHEN);
        box(13.6, 16.4, -8.9, -8, 0, 9.5, TANK); box(13.9, 16.1, -9.05, -7.85, 3, 7, HELL);
      }
      for (const e of maerkte) {
        const H = e.h + [-.6, .3, 1.3, 2.4][e.dh], flach = H < 12, ring = n ? e.block?.[0] : e.round?.[0] ?? e.ring; if (!ring) continue; const s = [1, 1.5, 2.2, 3][n], top = flach ? H : 5.4, z = e.s * unit;
        add(inset(ring, -.5 * s * z), Math.max(.8, top - 1.7), top - .15, MARKT); if (!flach) continue;
        const dach = inset(ring, 1.4 * s * z); if (area(dach) * e.s > 0) add(dach.slice(), H, H + .25, HELL);
        let { ux, uy } = e.f; if (Math.abs(uy) > Math.abs(ux)) [ux, uy] = [uy, -ux]; if (ux < 0) { ux = -ux; uy = -uy; }
        const quer = Math.abs(ux * e.f.ux + uy * e.f.uy) < .5, W = ((quer ? e.f.B : e.f.L) / unit + size(e)) * .7, T = ((quer ? e.f.L : e.f.B) / unit + size(e)) * .7, g = Math.min(W / 3, T / 2.5, 3.2 * s), { form } = bauer({ c: innen(e.ring, e.f.c[0], e.f.c[1]) ? e.f.c : e.c, ux, uy }, 1);
        if (e.rand ? false : g > .6) {
          const rad = x => Array.from({ length: 8 }, (_, i) => [x + .5 * Math.cos(i * Math.PI / 4), 2.1 + .5 * Math.sin(i * Math.PI / 4)]);
          for (const f of [[[-1.7, -1.5], [2.7, -1.5], [2, .6], [-1.1, .6]], [[-3, -2.3], [-1.9, -2.3], [-.8, 1.3], [2, 1.3], [2, .95], [-.5, .95], [-1.5, -2.7], [-3, -2.7]], rad(-.5), rad(1.6)]) form(f, 0, 0, g, H + .25, H + .6, ZEICHEN);
        }
        // Eingang an der Wand, die zur nächsten Straße zeigt
        const q = strasse(e.c)?.q; let best = null, wert = 0; if (q) for (let i = 0, r = e.ring; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = dy / l * e.s, ny = -dx / l * e.s, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, d = Math.hypot(q[0] - mx, q[1] - my) || 1, w = l * Math.max(0, (nx * (q[0] - mx) + ny * (q[1] - my)) / d + .25); if (w > wert && drin([mx, my])) { wert = w; best = { c: [mx + nx * size(e) * unit, my + ny * size(e) * unit], ux: -ny, uy: nx, l: l / unit }; } }
        if (best && best.l > 7) { const b = Math.min(6, best.l / s * .32), { box } = bauer(best, s); box(-b, b, -1.8, .4, 0, 3.3, LICHT); box(-b - .6, b + .6, -2.6, .4, 3.3, 3.9, MARKT, .6); }
      }
      for (const t of saeulen) {
        const s = [1.7, 2.3, 3.2, 4.2][n], { box, form } = bauer({ ...t, c: raus(t.c, e => (size(e) + 1.3 * s) * unit) }, s, t.k, 1.5);
        box(-1.5, 1.5, .8, 5.4, 0, .15, STROM, .5); form([[.5, -2.2], [-1.3, .35], [-.15, .35], [-.5, 2.2], [1.3, -.45], [.15, -.45]], 0, 3.1, .8, .15, .28, HELL);
        box(-.65, .65, -.45, .45, 0, 3.1, HELL, .25); box(-.72, .72, -.52, .52, 1.7, 2.6, STROM); box(-.75, .75, -.55, .55, 3.1, 3.5, STROM, .25);
      }
    };
    return { stufe, teile };
  }
  /** Breite einer Fahrbahn in Metern, etwas großzügiger als in Wirklichkeit. Gleiche Werte wie in stadt.js. */
  const breite = p => p.class === 'motorway' ? (p.ramp ? 6.5 : 13.5) : p.class === 'trunk' ? (p.ramp ? 6.5 : p.oneway ? 10 : 12) : p.class === 'primary' ? (p.ramp ? 6.5 : p.oneway ? 8.5 : 11) : p.class === 'secondary' ? (p.ramp ? 6.5 : p.oneway ? 8 : 10) : { tertiary: 9, minor: 7.5, service: 4.5, track: 3.5, rail: 4.5, path: 2.6 }[p.class] ?? 0;
  const spuren = p => p.ramp ? 1 : p.class === 'motorway' ? 3 : /^(trunk|primary|secondary|tertiary)$/.test(p.class) ? 2 : 1;
  /** Eigene Kartenebene aus frei gebauten Formen: [{ type, parts, p: { Name: Wert } }] */
  function ebene(title, list, out) {
    const o = new Out(4096), keys = [], vals = new Map(); o.part(1, ENC.encode(title)); o.int(40); o.int(4096 * SCALE);
    for (const e of list) {
      const geo = encode(e.parts, e.type); if (!geo.length) continue; const t = new Out(32);
      for (const k in e.p) { let i = keys.indexOf(k); if (i < 0) i = keys.push(k) - 1; const v = e.p[k]; if (!vals.has(v)) vals.set(v, vals.size); t.int(i); t.int(vals.get(v)); }
      const f = new Out(geo.length + 64); f.part(2, t.done); f.int(24); f.int(e.type); f.part(4, geo); o.part(2, f.done);
    }
    for (const k of keys) o.part(3, ENC.encode(k));
    for (const v of vals.keys()) { const b = new Uint8Array(9); b[0] = 25; new DataView(b.buffer).setFloat64(1, v, true); o.part(4, b); }
    out.part(3, o.done);
  }
  /** Brücken als Platten mit Rampen, dazu Mittelstriche, die vor Kreuzungen aufhören. */
  function bauwerke(list, { keys, values }, unit, out) {
    const E = 4096 * SCALE, lines = [], bridges = [], marks = [];
    for (const e of list) {
      if (e.type !== 2) continue; const p = {}; for (const t of e.tags) for (const q of fields(t, 0, t.length)) if (q.n === 2) { const i = { i: q.a }; while (i.i < q.end) { const k = varint(t, i), v = varint(t, i); p[keys[k]] = values[v]; } }
      const w = breite(p); if (w) for (const r of e.parts) if (r.length > 1) lines.push({ p, w, r, b: p.brunnel === 'bridge' });
    }
    const ends = new Map(); for (const l of lines) if (l.b) for (const v of [l.r[0], l.r.at(-1)]) { const k = key(v[0], v[1]); ends.set(k, (ends.get(k) ?? 0) + 1); }
    const offen = v => v[0] > 0 && v[1] > 0 && v[0] < E && v[1] < E && ends.get(key(v[0], v[1])) === 1; // hier endet die Brücke wirklich
    for (const l of lines) {
      if (!l.b) continue; const r = soft(l.r, false, 26 * unit, v => (v === l.r[0] ? 0 : 1) * unit), c = [0]; for (let i = 1; i < r.length; i++) c.push(c[i - 1] + Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]) / unit);
      const L = c.at(-1); if (L < 1) continue; const a = offen(r[0]), z = offen(r.at(-1)), H = 4.6 + 3.4 * (Math.max(1, Math.min(4, +l.p.layer || 1)) - 1), steil = .12, hoch = d => Math.min(H, a ? .7 + d * steil : H, z ? .7 + (L - d) * steil : H);
      const at = d => { let i = 1; while (i < c.length - 1 && c[i] < d) i++; const t = (d - c[i - 1]) / (c[i] - c[i - 1] || 1), p = r[i - 1], q = r[i], n = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return { x: p[0] + (q[0] - p[0]) * t, y: p[1] + (q[1] - p[1]) * t, ux: (q[0] - p[0]) / n, uy: (q[1] - p[1]) / n }; };
      const cut = new Set([0, L]); for (const d of c) cut.add(d); const ramp = (H - .7) / steil; for (let d = .7, n = 1; d < L; d += .7, n++) if (a && d < ramp + 2 || z && L - d < ramp + 2 || n % 34 === 0) cut.add(d);
      const s = [...cut].sort((x, y) => x - y).filter((d, i, all) => !i || d - all[i - 1] > .3), pts = s.map((d, i) => { const q = at(Math.max(0, d - .05)), n = at(Math.min(L, d + .05)); let ux = q.ux + n.ux, uy = q.uy + n.uy; const m = Math.hypot(ux, uy) || 1; return { x: n.x, y: n.y, ux: ux / m, uy: uy / m }; });
      const quad = (p, q, o0, o1) => { const g = [[p.x - p.uy * o0 * unit, p.y + p.ux * o0 * unit], [q.x - q.uy * o0 * unit, q.y + q.ux * o0 * unit], [q.x - q.uy * o1 * unit, q.y + q.ux * o1 * unit], [p.x - p.uy * o1 * unit, p.y + p.ux * o1 * unit]]; return area(g) < 0 ? g.reverse() : g; };
      const k = l.p.class === 'motorway' || l.p.class === 'trunk' ? 0 : l.p.class === 'rail' ? 4 : l.p.class === 'path' ? 3 : l.p.class === 'minor' || l.p.class === 'service' || l.p.class === 'track' ? 2 : 1, rund = v => Math.round(v * 20) / 20;
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1], q = pts[i], h = rund(hoch((s[i - 1] + s[i]) / 2)), dx = q.x - p.x, dy = q.y - p.y;
        bridges.push({ type: 3, parts: [quad(p, q, -l.w / 2 - .9, l.w / 2 + .9)], p: { t: 0, k, h } });
        bridges.push({ type: 3, parts: [quad(p, q, -l.w / 2, l.w / 2)], p: { t: 1, k, h, r: Math.round(Math.atan2(dx, -dy) * 180 / Math.PI), l: rund(s[i] - s[i - 1]), w: l.w } });
      }
      const n = spuren(l.p); if (n > 1) for (const o of n === 3 ? [-l.w / 6, l.w / 6] : [0]) for (let d = 2; d + 3.5 < L; d += 9) bridges.push({ type: 3, parts: [quad(at(d), at(d + 3.5), o - .17, o + .17)], p: { t: 2, k, h: rund(Math.max(hoch(d), hoch(d + 3.5))) } });
    }
    ebene('bruecke', bridges, out);
    // Mittelstriche: an jeder Einmündung bleibt eine Lücke. Gesucht wird nach Enden anderer Straßen auf dieser Linie.
    const cell = 30 * unit, grid = new Map(); for (const l of lines) if (!/^(service|track|path|rail)$/.test(l.p.class) && !l.p.ramp) for (const v of [l.r[0], l.r.at(-1)]) { const k = Math.floor(v[0] / cell) * 4096 + Math.floor(v[1] / cell), g = grid.get(k), e = { v, l }; if (g) g.push(e); else grid.set(k, [e]); }
    for (const l of lines) {
      const n = spuren(l.p); if (n < 2 || l.p.brunnel) continue; const r = soft(l.r, false, 26 * unit, () => unit), p = { s: n, w: l.w };
      if (n === 3) { marks.push({ type: 2, parts: [r], p }); continue; }
      const c = [0], luecken = []; for (let i = 1; i < r.length; i++) c.push(c[i - 1] + Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]));
      for (let i = 1; i < r.length; i++) {
        const a = r[i - 1], b = r[i], dx = b[0] - a[0], dy = b[1] - a[1], ll = dx * dx + dy * dy || 1, seen = new Set(), m = Math.max(1, Math.ceil(Math.sqrt(ll) / cell));
        for (let t = 0; t <= m; t++) for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) seen.add((Math.floor((a[0] + dx * t / m) / cell) + u) * 4096 + Math.floor((a[1] + dy * t / m) / cell) + v);
        for (const k of seen) for (const e of grid.get(k) ?? []) {
          const t = Math.max(0, Math.min(1, ((e.v[0] - a[0]) * dx + (e.v[1] - a[1]) * dy) / ll)); if (e.l === l || Math.hypot(a[0] + dx * t - e.v[0], a[1] + dy * t - e.v[1]) > 1.6 * unit) continue;
          // Geht dieselbe Straße hier nur weiter, bleibt der Strich durchgehend.
          const f = e.v === e.l.r[0] ? e.l.r[1] : e.l.r.at(-2), fx = f[0] - e.v[0], fy = f[1] - e.v[1]; if (e.l.p.class === l.p.class && Math.abs(fx * dx + fy * dy) > .94 * Math.hypot(fx, fy) * Math.sqrt(ll)) continue;
          const d = c[i - 1] + t * Math.sqrt(ll), g = (e.l.w / 2 + 5) * unit; luecken.push([d - g, d + g]);
        }
      }
      luecken.sort((x, y) => x[0] - y[0]); let von = 0; const L = c.at(-1), stueck = (x, y) => { if (y - x < 7 * unit) return; const o = []; for (let i = 1; i < r.length; i++) { const u = (d) => { const t = (d - c[i - 1]) / (c[i] - c[i - 1] || 1); return [r[i - 1][0] + (r[i][0] - r[i - 1][0]) * t, r[i - 1][1] + (r[i][1] - r[i - 1][1]) * t]; }; if (c[i] <= x || c[i - 1] >= y) continue; if (!o.length) o.push(u(Math.max(x, c[i - 1]))); o.push(u(Math.min(y, c[i]))); } marks.push({ type: 2, parts: [o], p }); };
      for (const [x, y] of luecken) { stueck(von, x); von = Math.max(von, y); } stueck(von, L);
    }
    ebene('markierung', marks, out);
  }
  /** Felder und Wiesen: Jede Fläche bekommt einen eigenen ruhigen Farbton, Äcker dazu Furchen entlang ihrer längsten Seite. */
  function felder(list, { keys, values }, unit, out, { x, y, z }) {
    const E = 4096 * SCALE, groups = new Map(), furchen = [[], [], [], [], [], []], nah = z >= 13, abstand = (z >= 14 ? 15 : 30) * unit, ART = { orchard: 2, vineyard: 2, plant_nursery: 2, allotments: 2 };
    const welt = (px, py, m) => mische(Math.round((x + px / E) * E / unit / m), Math.round((y + py / E) * E / unit / m));
    for (const e of list) {
      if (e.type !== 3 || !e.parts.length) continue; const p = {}; for (const t of e.tags) for (const q of fields(t, 0, t.length)) if (q.n === 2) { const i = { i: q.a }; while (i.i < q.end) { const k = varint(t, i), v = varint(t, i); p[keys[k]] = values[v]; } }
      if (p.class !== 'farmland' && p.class !== 'grass') continue; const s = Math.sign(area(e.parts[0])) || 1, flaechen = [];
      for (const r of e.parts) { if (r.length < 3) continue; if (area(r) * s > 0) flaechen.push([r]); else flaechen.at(-1)?.push(r); }
      for (const f of flaechen) {
        // Liegt das Feld auf einer Kachelgrenze, zählt die gemeinsame Schnittstelle. So passen beide Hälften zusammen.
        const r = f[0], cut = []; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; for (const [k, v] of [[0, 0], [0, E], [1, 0], [1, E]]) if (a[k] < v !== b[k] < v) { const o = a[1 - k] + (b[1 - k] - a[1 - k]) * (v - a[k]) / (b[k] - a[k]); if (o >= 0 && o <= E) cut.push([k * 2 + (v ? 1 : 0), k ? [o, v] : [v, o]]); } }
        const seiten = new Set(cut.map(c => c[0])), c = seiten.size ? cut.reduce((u, v) => v[1][0] + v[1][1] < u[1][0] + u[1][1] ? v : u)[1] : mitte(r), ton = seiten.size > 1 ? 0 : Math.floor(welt(c[0], c[1], 60) * 6), art = ART[p.subclass] ?? (p.class === 'farmland' ? 0 : 1);
        const k = art * 8 + ton, g = groups.get(k) ?? { type: 3, parts: [], p: { art, ton } }; groups.set(k, g); for (const q of f) g.parts.push(nah ? soft(q, true, 14 * unit, () => 3 * unit) : q);
        if (!nah || art === 1 || Math.abs(area(r)) < 2500 * unit * unit) continue;
        // Furchen: parallele Linien im Abstand weniger Meter, an den Feldrändern abgeschnitten
        let best = 0, w = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > best && !(a[0] < 0 && b[0] < 0 || a[1] < 0 && b[1] < 0 || a[0] > E && b[0] > E || a[1] > E && b[1] > E)) { best = l; w = Math.atan2(b[1] - a[1], b[0] - a[0]); } }
        w = Math.round(w * 180 / Math.PI) * Math.PI / 180; const ux = Math.cos(w), uy = Math.sin(w), d = art === 2 ? abstand * .6 : abstand, rand = 5 * unit, null0 = ((-(x * E) * uy + y * E * ux) % d + d) % d;
        let lo = 1e9, hi = -1e9; for (const v of r) { const o = -v[0] * uy + v[1] * ux; lo = Math.min(lo, o); hi = Math.max(hi, o); }
        for (let o = Math.ceil((lo + rand + null0) / d) * d - null0; o < hi - rand; o += d) {
          const ts = []; for (const q of f) for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], oa = -a[0] * uy + a[1] * ux - o, ob = -b[0] * uy + b[1] * ux - o; if (oa < 0 !== ob < 0) { const t = oa / (oa - ob), px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t; ts.push(px * ux + py * uy); } }
          ts.sort((a, b) => a - b); for (let i = 0; i + 1 < ts.length; i += 2) { const a = ts[i] + rand, b = ts[i + 1] - rand; if (b - a > 12 * unit) furchen[ton].push([[a * ux - o * uy, a * uy + o * ux], [b * ux - o * uy, b * uy + o * ux]]); }
        }
      }
    }
    ebene('felder', [...groups.values()], out); if (nah) ebene('furchen', furchen.flatMap((parts, ton) => parts.length ? [{ type: 2, parts, p: { ton } }] : []), out);
  }
  /** Streut Bäume in eine Fläche: ein lockeres Raster, jeder Baum etwas versetzt und bei jedem Laden gleich. */
  function trees(rings, gap, limit) {
    // Große Wälder bekommen ein weiteres Raster, damit die Bäume für die ganze Fläche reichen.
    let ganz = 0; for (const r of rings) ganz += area(r); gap = Math.max(gap, Math.sqrt(Math.abs(ganz) * .78 / limit));
    const pts = [], E = 4096 * SCALE; let lo = E, hi = 0; for (const r of rings) for (const v of r) { lo = Math.min(lo, v[1]); hi = Math.max(hi, v[1]); }
    const hash = (a, b, c) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
    for (let j = Math.max(0, Math.floor(lo / gap)); j * gap < Math.min(E, hi) && pts.length < limit; j++) {
      const y = (j + .5) * gap, xs = []; if (y >= E) break;
      for (const r of rings) for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n]; if (a[1] > y !== b[1] > y) xs.push(a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.ceil(Math.max(0, xs[k] + gap * .25) / gap); i * gap < Math.min(E, xs[k + 1] - gap * .25) && pts.length < limit; i++) { if (hash(i, j, 3) < .18) continue; pts.push([Math.min(E - 1, Math.max(0, i * gap + (hash(i, j, 1) - .5) * gap * .6)), Math.min(E - 1, Math.max(0, y + (hash(i, j, 2) - .5) * gap * .6))]); }
    }
    return pts;
  }
  /** Punkte entlang der Straßen, nach Feldern von 40 Metern sortiert. Zufahrten und Feldwege sind markiert und zählen nur für Bäume. */
  function strassen(b, unit) {
    const grid = new Map(), cell = 40 * unit, step = 9 * unit;
    try {
      for (const f of fields(b, 0, b.length)) {
        if (f.n !== 3) continue; const all = [...fields(b, f.a, f.end)], n = all.find(q => q.n === 1); if (!n || TEXT.decode(b.subarray(n.a, n.end)) !== 'transportation') continue;
        const keys = all.filter(q => q.n === 3).map(q => TEXT.decode(b.subarray(q.a, q.end))), vals = all.filter(q => q.n === 4).map(q => { for (const x of fields(b, q.a, q.end)) if (x.n === 1) return TEXT.decode(b.subarray(x.a, x.end)); return null; }), ck = keys.indexOf('class');
        for (const e of all) {
          if (e.n !== 2) continue; let type = 0, geo = null, cls = ''; for (const q of fields(b, e.a, e.end)) if (q.n === 3) type = q.v; else if (q.n === 4) geo = q; else if (q.n === 2) { const p = { i: q.a }; while (p.i < q.end) { const k = varint(b, p), v = varint(b, p); if (k === ck) cls = vals[v]; } }
          if (type !== 2 || !geo || !/^(motorway|trunk|primary|secondary|tertiary|minor|service|track)$/.test(cls)) continue; const klein = /^(service|track)$/.test(cls);
          for (const r of decode(b, geo.a, geo.end, false)) for (let i = 1; i < r.length; i++) { const p = r[i - 1], q = r[i], l = Math.hypot(q[0] - p[0], q[1] - p[1]), m = Math.max(1, Math.ceil(l / step)); for (let t = 0; t <= m; t++) { const c = [p[0] + (q[0] - p[0]) * t / m, p[1] + (q[1] - p[1]) * t / m, klein], k = Math.floor(c[0] / cell) * 4096 + Math.floor(c[1] / cell), g = grid.get(k); if (g) g.push(c); else grid.set(k, [c]); } }
        }
      }
    } catch { /* ohne Straßen wachsen Häuser nur bis zum Nachbarn */ }
    return grid;
  }
  /** Tankstellen und Supermärkte einer Kachel */
  function orte(b) {
    const list = []; try {
      for (const f of fields(b, 0, b.length)) {
        if (f.n !== 3) continue; const all = [...fields(b, f.a, f.end)], n = all.find(q => q.n === 1); if (!n || TEXT.decode(b.subarray(n.a, n.end)) !== 'poi') continue;
        const keys = all.filter(q => q.n === 3).map(q => TEXT.decode(b.subarray(q.a, q.end))), vals = all.filter(q => q.n === 4).map(q => { for (const x of fields(b, q.a, q.end)) if (x.n === 1) return TEXT.decode(b.subarray(x.a, x.end)); return null; });
        for (const e of all) {
          if (e.n !== 2) continue; const t = {}; let geo = null; for (const q of fields(b, e.a, e.end)) if (q.n === 4) geo = q; else if (q.n === 2) { const p = { i: q.a }; while (p.i < q.end) { const k = varint(b, p), v = varint(b, p); t[keys[k]] = vals[v]; } }
          const art = t.subclass === 'supermarket' ? 'markt' : t.class === 'fuel' && t.subclass !== 'charging_station' ? 'tank' : ''; if (!art || !geo) continue; const c = decode(b, geo.a, geo.end, false)[0]?.[0]; if (c && !list.some(o => o.art === art && Math.hypot(o.c[0] - c[0], o.c[1] - c[1]) < 60)) list.push({ art, c });
        }
      }
    } catch { /* ohne Orte bleiben die Häuser, wie sie sind */ } return list;
  }
  const SOFT = new Set(['building', 'transportation', 'landcover', 'landuse', 'park', 'water', 'waterway']);
  function tile(buffer, z, y, kantig = false, x = 0, laden = []) {
    const b = new Uint8Array(buffer), out = new Out(b.length * 2), n = 2 ** z, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + .5) / n)));
    const unit = 4096 * SCALE / (40075016.7 * Math.cos(lat) / n);
    const wege = z < 13 ? null : strassen(b, unit), dran = z < 13 ? new Set(['landcover']) : SOFT, ort = { x, y, z };
    if (z >= 14) { ort.punkte = orte(b); ort.strom = laden.map(s => { const r = s[1] * Math.PI / 180; return { c: [((s[0] + 180) / 360 * n - x) * 4096 * SCALE, ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * n - y) * 4096 * SCALE], k: [0, 1, 2, 3].map(i => s[3 + 2 * i] > 0 ? 1 : 0) }; }); }
    for (const f of fields(b, 0, b.length)) {
      let name = '', extent = 4096; if (f.n === 3) for (const q of fields(b, f.a, f.end)) if (q.n === 1) name = TEXT.decode(b.subarray(q.a, q.end)); else if (q.n === 5) extent = q.v;
      if (dran.has(name) && extent === 4096) { const back = out.i; try { layer(b, f.a, f.end, name, unit, out, wege, kantig, ort); if (z >= 13) continue; } catch { out.i = back; } }
      out.raw(b.subarray(f.start, f.end));
    }
    if (z >= 14) { let bau = ort.bau; if (!bau) { bau = besonders([], ort, unit, wege, kantig); for (let i = 0; i < 4; i++) bau.stufe(i, [], () => 0); } bau.teile.forEach((t, i) => { if (t.length) ebene('ort' + i, t, out); }); }
    return out.b.slice(0, out.i).buffer;
  }
  // ---------- Anschluss an die Karte ----------
  const kept = new Map(); // beim Zoomen fragt die Karte dieselbe Kachel mehrmals an
  /** Ladesäulen im Gebiet einer Kachel, aus den Dateien im Ordner laden */
  const felderStrom = new Map();
  async function saeulen(z, x, y, base) {
    if (z < 14 || !base) return []; const n = 2 ** z, lon = i => i / n * 360 - 180, lat = j => Math.atan(Math.sinh(Math.PI * (1 - 2 * j / n))) * 180 / Math.PI, w = lon(x), e = lon(x + 1), s = lat(y + 1), o = lat(y); if (e < 5.7 || w > 15.2 || o < 47 || s > 55.2) return [];
    const keys = new Set(); for (const a of [w, e]) for (const b of [s, o]) keys.add(Math.floor(a / .3) + '-' + Math.floor(b / .2));
    const all = await Promise.all([...keys].map(k => { let p = felderStrom.get(k); if (!p) { p = fetch(base + 'laden/' + k + '.json').then(r => r.ok ? r.json() : r.status === 404 ? { s: [] } : Promise.reject()); p.catch(() => felderStrom.delete(k)); felderStrom.set(k, p); } return p; }));
    return all.flatMap(f => f.s).filter(q => q[0] >= w && q[0] < e && q[1] >= s && q[1] < o);
  }
  async function load({ url }, abort) {
    const kantig = url.startsWith('kantig:'), u = url.replace(/^\w+:/, 'https:'), had = kept.get(url); if (had) { kept.delete(url); kept.set(url, had); return { data: had.slice(0) }; }
    const [, tz, tx, ty] = /\/(\d+)\/(\d+)\/(\d+)\.pbf/.exec(u) ?? []; let ganz = true; const strom = Promise.race([saeulen(+tz, +tx, +ty, u.split('#')[1]), new Promise((_, no) => setTimeout(no, 4000))]).catch(() => { ganz = false; return []; });
    const r = await fetch(u.split('#')[0], { signal: abort.signal }); if (!r.ok && r.status !== 404) throw Error('Kachel ' + r.status);
    let data = r.ok && r.status !== 204 ? await r.arrayBuffer() : new ArrayBuffer(0); const [, z, x, y] = /\/(\d+)\/(\d+)\/(\d+)\.pbf/.exec(u) ?? [];
    if (z >= 10 && data.byteLength) { try { data = tile(data, +z, +y, kantig, +x, await strom); } catch { /* dann eben die ursprüngliche Kachel */ } if (ganz) kept.set(url, data.slice(0)); if (kept.size > 8) kept.delete(kept.keys().next().value); }
    return { data };
  }
  g.addProtocol?.('weich', load); g.addProtocol?.('kantig', load); // zwei Darstellungen: weich und mit klaren Kanten
  g.weich = { tile, fields, decode, area };
})(globalThis);
