// Spotify: zeigt den laufenden Titel und steuert ihn. Anmeldung mit PKCE, also ohne Geheimnis. Die Schlüssel bleiben auf diesem Gerät.
import { store } from './sicherung.js';
const KENNUNG = '4f29da0d44fc4eb6a05889b7fc5c313a'; // Client-ID der eigenen Spotify-App, sie ist öffentlich und kein Passwort
const KONTO = 'https://accounts.spotify.com', API = 'https://api.spotify.com/v1/me/player', RECHTE = 'user-read-playback-state user-modify-playback-state user-read-currently-playing';
const lies = k => store.get('spotify-' + k, null), merke = (k, v) => store.set('spotify-' + k, v ?? null);
const kennung = () => KENNUNG || lies('kennung') || '', zurueck = () => location.origin + location.pathname.replace(/index\.html$/, '');
const b64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), zufall = n => b64(crypto.getRandomValues(new Uint8Array(n)));
export const moeglich = () => !!kennung(), verbunden = () => !!(kennung() && lies('schluessel')?.refresh);
/** Selbst getrennt: Dann erinnert nichts mehr daran. Geht die Anmeldung von allein verloren, bleibt `war` stehen und die App bietet an, sie zu erneuern. */
export const trennen = () => { merke('schluessel', null); merke('war', null); stand = null; };
export const verloren = () => !verbunden() && !!lies('war');

export async function anmelden() {
  const geheim = zufall(48), state = zufall(12); merke('anmeldung', { geheim, state });
  const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(geheim))));
  location.assign(KONTO + '/authorize?' + new URLSearchParams({ client_id: kennung(), response_type: 'code', redirect_uri: zurueck(), scope: RECHTE, state, code_challenge_method: 'S256', code_challenge: challenge }));
}
async function hole(felder) {
  const r = await fetch(KONTO + '/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: kennung(), ...felder }) });
  const x = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(Error(x.error ?? 'Spotify'), { status: r.status, grund: x.error });
  const s = { access: x.access_token, refresh: x.refresh_token ?? lies('schluessel')?.refresh, bis: Date.now() + (x.expires_in - 60) * 1000 }; merke('schluessel', s); merke('war', 1); return s;
}
/** Nach der Anmeldung kommt Spotify mit einem Code in der Adresse zurück. Liefert 'ok', 'nein' oder '' ohne Anmeldung. */
export async function rueckkehr() {
  const q = new URLSearchParams(location.search), code = q.get('code'), a = lies('anmeldung'); if (!q.has('state') || !code && !q.has('error')) return '';
  history.replaceState(null, '', location.pathname); merke('anmeldung', null); if (!code || a?.state !== q.get('state')) return 'nein';
  try { await hole({ grant_type: 'authorization_code', code, redirect_uri: zurueck(), code_verifier: a.geheim }); return 'ok'; } catch { return 'nein'; }
}
let laeuft = null; // gleichzeitige Anfragen teilen sich eine Erneuerung, denn jeder Schlüssel gilt dafür nur einmal
const allein = f => navigator.locks ? navigator.locks.request('spotify', f) : f();
/** Ein zweiter offener Tab kann schneller gewesen sein. Dann gilt sein neuer Schlüssel, und die Anmeldung bleibt. */
async function erneuern(s) {
  const neuer = () => { const n = lies('schluessel'); return n?.refresh && n.refresh !== s.refresh ? n : null; }; if (neuer()) return neuer();
  try { return await hole({ grant_type: 'refresh_token', refresh_token: s.refresh }); }
  catch (e) { if (neuer()) return neuer(); if (e.grund === 'invalid_grant') { merke('schluessel', null); stand = null; } throw e; }
}
async function schluessel(neu) {
  const s = lies('schluessel'); if (!s?.refresh) throw Error('getrennt'); if (!neu && s.bis > Date.now()) return s.access;
  laeuft ??= allein(() => erneuern(s)).finally(() => { laeuft = null; });
  return (await laeuft).access;
}
let pause = 0;
async function frage(pfad, method = 'GET', noch = true) {
  const r = await fetch(API + pfad, { method, headers: { Authorization: 'Bearer ' + await schluessel() } });
  if (r.status === 401 && noch) { await schluessel(true); return frage(pfad, method, false); }
  if (r.status === 429) pause = Date.now() + 1000 * (+r.headers.get('Retry-After') || 30);
  if (!r.ok) throw Object.assign(Error('Spotify'), { status: r.status }); return r.status === 200 && method === 'GET' ? r.json() : null;
}
let stand = null, zuletzt = 0, offen = false;
let stoerung = 0; // letzter Fehler, 403 heißt abgelehnt
export const jetzt = () => stand, fehler = () => stoerung;
/** Fragt höchstens alle fünf Sekunden nach, in der Pause seltener. */
export async function schauen(sofort) {
  if (offen || !verbunden() || Date.now() < pause || !sofort && Date.now() - zuletzt < (stand?.an ? 5000 : 12000)) return; offen = true; zuletzt = Date.now();
  try {
    const x = await frage('?additional_types=episode'), t = x?.item;
    stoerung = 0; stand = t ? { titel: t.name, von: t.artists?.map(a => a.name).join(', ') || t.show?.name || '', bild: (t.album?.images ?? t.images ?? []).at(-1)?.url ?? '', an: !!x.is_playing } : null;
  } catch (e) { stoerung = e.status ?? 1; /* beim nächsten Mal */ } finally { offen = false; }
}
/** was: 'zurueck', 'weiter' oder 'pause' (schaltet um). Liefert einen Hinweis, wenn es nicht klappt. */
export async function steuern(was) {
  try {
    if (was === 'pause') { const an = stand?.an; if (stand) stand = { ...stand, an: !an }; await frage(an ? '/pause' : '/play', 'PUT'); } else await frage(was === 'weiter' ? '/next' : '/previous', 'POST');
    setTimeout(() => schauen(true), 500); return '';
  } catch (e) { setTimeout(() => schauen(true), 500); return e.status === 404 ? 'Spotify ist gerade nicht aktiv. Öffne es kurz und starte ein Lied.' : e.status === 403 ? 'Spotify erlaubt das gerade nicht.' : 'Spotify antwortet gerade nicht.'; }
}
