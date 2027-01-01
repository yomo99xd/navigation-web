import assert from 'node:assert';
const halb = {}; globalThis.localStorage = { getItem: k => halb[k] ?? null, setItem: (k, v) => { halb[k] = v; } }; globalThis.indexedDB = { open() { const r = {}; setTimeout(() => r.onerror?.()); return r; } };
const { auspacken, packen, store } = await import('../sicherung.js');
const a = { name: 'A', detail: 'x', c: [7, 51] }, b = { name: 'B', detail: '', c: [8, 52] }, leer = { fav: {}, recent: [], set: {}, route: null }, muster = { look: 'night', d3: 1 };
store.set('fav', { Zuhause: a }); store.set('recent', [a, b]); store.set('set', { look: 'day', d3: 0 }); store.set('route', { ziel: b, stopps: [], alle: [a], lief: true, t: 5 });
const r = auspacken(packen(), leer, muster);
assert.deepEqual(r.fav, { Zuhause: a }); assert.deepEqual(r.recent, [a, b]); assert.deepEqual(r.set, { look: 'day', d3: 0 }); assert.deepEqual(r.route.stopps, [a]); assert.equal(r.route.lief, false);
// Vorhandenes bleibt, Doppeltes nur einmal
const m = auspacken(packen(), { ...leer, fav: { Arbeit: b }, recent: [b] }, muster); assert.deepEqual(m.fav, { Arbeit: b, Zuhause: a }); assert.equal(m.recent.length, 2);
assert.equal(auspacken('kaputt', leer, muster), null); assert.equal(auspacken('{"app":"x"}', leer, muster), null); assert.equal(auspacken('null', leer, muster), null);
const s = auspacken(JSON.stringify({ app: 'navigation-web', fav: { Zuhause: { name: 'Z', c: ['1', 2] } }, recent: [null, 3, { name: 'C', c: [1, 200] }], set: { look: '"><img>', d3: 'x', fremd: 1 } }), leer, muster); assert.deepEqual([s.fav, s.recent, s.set, s.route], [{}, [], {}, null]);
console.log('Sicherung ok');
