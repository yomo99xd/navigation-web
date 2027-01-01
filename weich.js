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

  function layer(b, a, end, name, unit, out, wege) { // unit = Rastereinheiten je Meter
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
    if (name === 'building') {
      // Kachel und Karte fassen viele Häuser zu einer Form zusammen. Hier wird jedes wieder einzeln behandelt: Außenringe laufen andersherum als Löcher.
      const E = 4096 * SCALE, m2 = unit * unit, keys = [], values = [], houses = [];
      for (const r of rest) { const p = { i: 0 }, n = Math.floor(varint(r, p) / 8); if (n === 15) continue; const l = varint(r, p); if (n === 3) keys.push(TEXT.decode(r.subarray(p.i, p.i + l))); else { let v = null; for (const q of fields(r, p.i, r.length)) { const d = new DataView(r.buffer, r.byteOffset); v = q.n === 2 ? d.getFloat32(q.a, true) : q.n === 3 ? d.getFloat64(q.a, true) : q.n === 4 || q.n === 5 ? q.v : q.n === 6 ? (q.v % 2 ? -(q.v + 1) / 2 : q.v / 2) : null; } values.push(v); } }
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
      }
      // Platz bis zum nächsten Haus und bis zur nächsten Straße: So weit darf ein Haus beim Herauszoomen wachsen.
      for (const e of houses) {
        e.platz = 99; if (e.rand) { e.platz = .8; continue; }
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
          const k = at(e.c[0] + i * cell, e.c[1] + j * cell);
          for (const o of grid.get(k) ?? []) if (o !== e && o.a > 25) e.platz = Math.min(e.platz, Math.hypot(o.c[0] - e.c[0], o.c[1] - e.c[1]) / unit / 2 - (e.r + o.r) / 2 * 1.02);
          for (const q of wege.get(k) ?? []) { const x = q[0] - e.c[0], y = q[1] - e.c[1], l = Math.hypot(x, y) / unit || 1, p = Math.abs(x * e.f.ux + y * e.f.uy) / unit / l, t = Math.sqrt(1 - p * p); e.platz = Math.min(e.platz, l - Math.min(e.f.L / unit / Math.max(p, .01), e.f.B / unit / Math.max(t, .01)) - 4); }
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
      const spitz = e => e.dach === 'giebel' || e.dach === 'walm', big = (e, h) => e.holes.filter(r => Math.abs(area(r)) > h * m2);
      for (const e of houses) { const s = Math.min(1, e.r / 6); e.round = [e.ring, ...e.holes].map(r => soft(r, true, 5 * s * unit, v => fest(v) ? 0 : (spitz(e) ? .7 : 1.5) * unit, .25, .45)); e.rough = soft(e.ring, true, 4 * unit, () => 1.5 * unit, .5, 1); }
      schreibe('building', sammle(() => true, e => e.round, haus), eigen);
      // Zwei schmalere Lagen oben lassen flache Dachkanten rund wirken.
      for (const [n, d] of [['dach1', .45], ['dach2', 1.2]]) schreibe(n, sammle(e => !spitz(e) && e.a > 30, e => [e.round[0], ...e.round.slice(1).filter(r => Math.abs(area(r)) > 30 * m2)].map(r => inset(r, d * unit)), haus), eigen);
      dach('first', 8, () => .35);
      // Beim Herauszoomen wachsen die Häuser in drei Stufen, kleine am stärksten, aber nie in die Straße oder in den Nachbarn hinein.
      const klein = e => Math.max(0, Math.min(1, (Math.log(1600) - Math.log(Math.max(e.a, 1))) / (Math.log(1600) - Math.log(200))));
      const wuchs = (k, g, eng) => e => Math.max(.5, Math.min(g + (k - g) * klein(e), e.platz * eng + .4));
      for (const [n, k, g, eng, min, rund, steps] of [['gross0', 4.2, .7, .9, 18, .9, 6], ['gross1', 8, 1.8, 1.05, 28, 1.3, 4], ['gross2', 11, 3.8, 1.3, 45, 2.4, 2]]) {
        const size = wuchs(k, g, eng), ring = e => [inset(e.rough, -size(e) * unit * e.s), ...big(e, 260).map(r => inset(r, -size(e) * unit * e.s))]; for (const e of houses) e.block = e.a > min ? ring(e) : null;
        schreibe(n, sammle(e => e.block, e => e.block, haus), eigen); schreibe(n + 'd', sammle(e => e.block && !spitz(e), e => e.block.map(r => inset(r, rund * unit * e.s)), haus), eigen); dach(n + 'f', steps, size);
        if (n === 'gross1') schreibe('schattenb', sammle(e => e.block, e => [inset(e.block[0], -2 * unit * e.s)], () => []));
      }
      // Drei wachsende Umrisse ergeben zusammen einen weichen Schatten am Boden.
      for (const [n, d] of [['schatten1', 1], ['schatten2', 2.4], ['schatten3', 4]]) schreibe(n, sammle(e => e.a > 12, e => [inset(e.rough, -d * unit * e.s)], () => []));
    } else if (name === 'transportation') {
      // An Kreuzungen darf die Kurve kaum wandern, sonst passen die Seitenstraßen nicht mehr.
      const ends = new Map(), add = v => { const k = key(v[0], v[1]); ends.set(k, (ends.get(k) ?? 0) + 1); }; for (const e of list) if (e.type === 2) for (const r of e.parts) { add(r[0]); add(r.at(-1)); }
      write(name, e => e.type === 2 ? e.parts.map(r => soft(r, false, 26 * unit, v => (ends.has(key(v[0], v[1])) ? 1 : 3) * unit)) : e.parts);
    } else {
      if (name === 'landcover' || name === 'park') write(name === 'park' ? 'baum_park' : 'baum_wald', e => e.type === 3 ? [trees(e.parts, (name === 'park' ? 30 : 15) * unit, 1800)].filter(p => p.length) : null, 1);
      write(name, e => e.type === 3 ? e.parts.map(r => soft(r, true, 22 * unit, () => 5 * unit)) : e.type === 2 ? e.parts.map(r => soft(r, false, 26 * unit, () => 4 * unit)) : e.parts);
    }
  }
  /** Streut Bäume in eine Fläche: ein lockeres Raster, jeder Baum etwas versetzt und bei jedem Laden gleich. */
  function trees(rings, gap, limit) {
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
  /** Punkte entlang der Straßen, nach Feldern von 40 Metern sortiert. Wege, Zufahrten und Gleise zählen nicht. */
  function strassen(b, unit) {
    const grid = new Map(), cell = 40 * unit, step = 9 * unit;
    try {
      for (const f of fields(b, 0, b.length)) {
        if (f.n !== 3) continue; const all = [...fields(b, f.a, f.end)], n = all.find(q => q.n === 1); if (!n || TEXT.decode(b.subarray(n.a, n.end)) !== 'transportation') continue;
        const keys = all.filter(q => q.n === 3).map(q => TEXT.decode(b.subarray(q.a, q.end))), vals = all.filter(q => q.n === 4).map(q => { for (const x of fields(b, q.a, q.end)) if (x.n === 1) return TEXT.decode(b.subarray(x.a, x.end)); return null; }), ck = keys.indexOf('class');
        for (const e of all) {
          if (e.n !== 2) continue; let type = 0, geo = null, cls = ''; for (const q of fields(b, e.a, e.end)) if (q.n === 3) type = q.v; else if (q.n === 4) geo = q; else if (q.n === 2) { const p = { i: q.a }; while (p.i < q.end) { const k = varint(b, p), v = varint(b, p); if (k === ck) cls = vals[v]; } }
          if (type !== 2 || !geo || !/^(motorway|trunk|primary|secondary|tertiary|minor)$/.test(cls)) continue;
          for (const r of decode(b, geo.a, geo.end, false)) for (let i = 1; i < r.length; i++) { const p = r[i - 1], q = r[i], l = Math.hypot(q[0] - p[0], q[1] - p[1]), m = Math.max(1, Math.ceil(l / step)); for (let t = 0; t <= m; t++) { const c = [p[0] + (q[0] - p[0]) * t / m, p[1] + (q[1] - p[1]) * t / m], k = Math.floor(c[0] / cell) * 4096 + Math.floor(c[1] / cell), g = grid.get(k); if (g) g.push(c); else grid.set(k, [c]); } }
        }
      }
    } catch { /* ohne Straßen wachsen Häuser nur bis zum Nachbarn */ }
    return grid;
  }
  const SOFT = new Set(['building', 'transportation', 'landcover', 'landuse', 'park', 'water', 'waterway']);
  function tile(buffer, z, y) {
    const b = new Uint8Array(buffer), out = new Out(b.length * 2), n = 2 ** z, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + .5) / n)));
    const unit = 4096 * SCALE / (40075016.7 * Math.cos(lat) / n);
    const wege = strassen(b, unit);
    for (const f of fields(b, 0, b.length)) {
      let name = '', extent = 4096; if (f.n === 3) for (const q of fields(b, f.a, f.end)) if (q.n === 1) name = TEXT.decode(b.subarray(q.a, q.end)); else if (q.n === 5) extent = q.v;
      if (SOFT.has(name) && extent === 4096) { const back = out.i; try { layer(b, f.a, f.end, name, unit, out, wege); continue; } catch { out.i = back; } }
      out.raw(b.subarray(f.start, f.end));
    }
    return out.b.slice(0, out.i).buffer;
  }
  // ---------- Anschluss an die Karte ----------
  const kept = new Map(); // beim Zoomen fragt die Karte dieselbe Kachel mehrmals an
  async function load({ url }, abort) {
    const u = url.replace('weich:', 'https:'), had = kept.get(u); if (had) { kept.delete(u); kept.set(u, had); return { data: had.slice(0) }; }
    const r = await fetch(u, { signal: abort.signal }); if (!r.ok && r.status !== 404) throw Error('Kachel ' + r.status);
    let data = r.ok && r.status !== 204 ? await r.arrayBuffer() : new ArrayBuffer(0); const [, z, y] = /\/(\d+)\/\d+\/(\d+)\.pbf/.exec(u) ?? [];
    if (z >= 13 && data.byteLength) { try { data = tile(data, +z, +y); } catch { /* dann eben die ursprüngliche Kachel */ } kept.set(u, data.slice(0)); if (kept.size > 8) kept.delete(kept.keys().next().value); }
    return { data };
  }
  g.addProtocol?.('weich', load);
  g.weich = { tile, fields, decode, area };
})(globalThis);
