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

  function layer(b, a, end, name, unit, out) { // unit = Rastereinheiten je Meter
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
      // Ecken, an denen ein Nachbarhaus anschließt, bleiben stehen. So bleiben Häuserzeilen geschlossen.
      const seen = new Map(); list.forEach((e, i) => { for (const r of e.parts) for (const v of r) { const k = key(v[0], v[1]), s = seen.get(k); seen.set(k, s === undefined || s === i ? i : -1); } });
      for (const e of list) e.round = e.type === 3 ? e.parts.map(r => { const s = Math.min(1, Math.sqrt(Math.abs(area(r))) / unit / 12); return soft(r, true, 5 * s * unit, v => seen.get(key(v[0], v[1])) === -1 ? 0 : 1.5 * unit, .25, .45); }) : e.parts;
      write('building', e => e.round);
      // Zwei schmalere Lagen oben lassen die Dachkante rund wirken.
      const top = d => e => { if (e.type !== 3) return null; const big = e.round.filter(r => Math.abs(area(r)) > 30 * unit * unit); return big.length && area(e.round[0]) > 30 * unit * unit ? big.map(r => inset(r, d * unit)) : null; };
      write('dach1', top(.45)); write('dach2', top(1.2));
      // Drei wachsende Umrisse ergeben zusammen einen weichen Schatten am Boden.
      for (const e of list) if (e.type === 3) e.rough = e.parts.map(r => soft(r, true, 4 * unit, () => 1.5 * unit, .5, 1));
      for (const [n, d] of [['schatten1', .6], ['schatten2', 1.8], ['schatten3', 3.2]]) write(n, e => e.type === 3 && Math.abs(area(e.rough[0])) > 12 * unit * unit ? e.rough.map(r => inset(r, -d * unit)) : null);
      // Weiter weg stehen größere Blöcke: Winziges fällt weg, der Rest wächst und verschmilzt mit den Nachbarn.
      for (const e of list) e.size = e.type === 3 && e.rough[0] ? Math.abs(area(e.rough[0])) / unit / unit : 0;
      for (const [n, d, min, dach] of [['gross1', 2, 30, 1.6], ['gross2', 4.5, 55, 2.6]]) {
        write(n, e => e.size > min ? (e.block = e.rough.slice(0, 1).map(r => inset(r, -d * unit)).concat(e.size > 900 ? e.rough.slice(1).filter(r => Math.abs(area(r)) > 260 * unit * unit).map(r => inset(r, -d * unit)) : [])) : null);
        write(n + 'd', e => e.size > min ? e.block.map(r => inset(r, dach * unit)) : null);
      }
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
  const SOFT = new Set(['building', 'transportation', 'landcover', 'landuse', 'park', 'water', 'waterway']);
  function tile(buffer, z, y) {
    const b = new Uint8Array(buffer), out = new Out(b.length * 2), n = 2 ** z, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + .5) / n)));
    const unit = 4096 * SCALE / (40075016.7 * Math.cos(lat) / n);
    for (const f of fields(b, 0, b.length)) {
      let name = '', extent = 4096; if (f.n === 3) for (const q of fields(b, f.a, f.end)) if (q.n === 1) name = TEXT.decode(b.subarray(q.a, q.end)); else if (q.n === 5) extent = q.v;
      if (SOFT.has(name) && extent === 4096) { const back = out.i; try { layer(b, f.a, f.end, name, unit, out); continue; } catch { out.i = back; } }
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
