// Merkt sich Adressen, letzte Ziele, Einstellungen und die letzte Route, alles nur auf dem Gerät.
// Jeder Wert liegt an zwei Stellen: localStorage für den schnellen Zugriff, IndexedDB als Sicherung. Fehlt beim Start die eine, füllt die andere sie auf.
const VOR = 'nav-', FEST = ['fav', 'recent', 'set', 'route', 'entwurf', 'nein', 'zoom', 'ort', 'schraeg', 'spotify-schluessel', 'spotify-war']; // die Spotify-Anmeldung kommt nie in die Sicherungsdatei
const lies = k => { try { return JSON.parse(localStorage.getItem(VOR + k)); } catch { return null; } };
const leg = (k, v) => { try { localStorage.setItem(VOR + k, JSON.stringify(v)); } catch { /* privater Modus */ } };
const frist = (p, ms) => Promise.race([p, new Promise((_, nein) => setTimeout(() => nein(new Error('zu langsam')), ms))]);

const db = new Promise((ja, nein) => { const r = indexedDB.open('navigation', 1); r.onupgradeneeded = () => r.result.createObjectStore('werte'); r.onsuccess = () => ja(r.result); r.onerror = () => nein(r.error); });
db.catch(() => {});
const sichern = (k, v) => db.then(d => { d.transaction('werte', 'readwrite').objectStore('werte').put(v, k); }).catch(() => {});
const holen = async k => { const d = await db; return new Promise((ja, nein) => { const r = d.transaction('werte').objectStore('werte').get(k); r.onsuccess = () => ja(r.result); r.onerror = () => nein(r.error); }); };

// Beim Start abgleichen. Klemmt die Datenbank, geht es nach kurzer Zeit ohne sie weiter.
try { await frist(Promise.all(FEST.map(async k => { const a = lies(k); if (a != null) return sichern(k, a); const b = await holen(k); if (b != null && lies(k) == null) leg(k, b); })), 1500); } catch { /* ohne Sicherung weiter */ }
navigator.storage?.persist?.().catch(() => {});

export const store = { get: (k, d) => lies(k) ?? d, set(k, v) { leg(k, v); if (FEST.includes(k)) sichern(k, v); } };

// ---------- Sicherungsdatei ----------
const zahl = (x, max) => typeof x === 'number' && Math.abs(x) <= max;
/** Nur was wirklich ein Ort ist, kommt aus einer Datei in die App. */
export const ortAus = p => p && typeof p.name === 'string' && Array.isArray(p.c) && zahl(p.c[0], 180) && zahl(p.c[1], 90) ? { name: p.name.slice(0, 200), detail: typeof p.detail === 'string' ? p.detail.slice(0, 300) : '', c: [p.c[0], p.c[1]] } : null;
const orte = l => (Array.isArray(l) ? l : []).map(ortAus).filter(Boolean);
export const packen = () => JSON.stringify({ app: 'navigation-web', version: 1, am: new Date().toISOString(), fav: store.get('fav', {}), recent: store.get('recent', []), set: store.get('set', {}), route: store.get('entwurf') ?? store.get('route', null) }, null, 1);
/** Prüft eine Sicherungsdatei und führt sie mit dem Vorhandenen zusammen. Gibt null zurück, wenn es keine ist. */
export function auspacken(text, da, muster) {
  let d; try { d = JSON.parse(text); } catch { return null; } if (d?.app !== 'navigation-web') return null;
  const fav = { ...da.fav }, set = { ...da.set }, neu = orte(d.recent); let n = 0;
  for (const k of ['Zuhause', 'Arbeit']) { const p = ortAus(d.fav?.[k]); if (p) { fav[k] = p; n++; } }
  for (const k in muster) if (typeof d.set?.[k] === typeof muster[k] && (k !== 'look' || ['night', 'day', 'auto'].includes(d.set[k]))) set[k] = d.set[k];
  const recent = [...neu, ...da.recent].filter((p, i, l) => l.findIndex(q => q.name + q.detail === p.name + p.detail) === i).slice(0, 12), ziel = ortAus(d.route?.ziel);
  return { fav, recent, set, route: da.route ?? (ziel && { ziel, stopps: orte(d.route.alle), alle: orte(d.route.alle), lief: false, t: 0 }), adressen: n, ziele: neu.length };
}
