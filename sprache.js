// Versteht gesprochene Ziele und Routenbefehle auf Deutsch. Läuft ganz auf dem Gerät, ohne KI-Dienst.
const ARTEN = [['tank', /\b(tankstellen?|tanken)\b/], ['laden', /\b(lade\s?säulen?|ladestation(en)?|ladepunkte?|(auf)?laden|strom)\b/], ['markt', /\b(supermarkt|supermärkte|einkaufen)\b/], ['parken', /\b(parkplatz|parkplätze|parkhaus|parken)\b/]];
export const ORTSNAME = { tank: 'Tankstelle', laden: 'Ladesäule', markt: 'Supermarkt', parken: 'Parkplatz' };
const FAHR = /^(?:ich (?:möchte|will|muss)|wir (?:möchten|wollen|müssen)|lass uns|starte|start|beginne|plane|suche?|zeige?|finde|navigiere?n?|navigation|fahre?n?|bringe?|führe?|route|berechne)\b/;
/** Macht aus gesprochenem Text einen Befehl: { art, ziel?, typ?, stopp?, amZiel? } oder null, wenn nichts zu verstehen war. */
export function befehl(text) {
  const roh = text.normalize('NFC').replace(/[.,!?;:]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim(); let t = roh.toLowerCase().replace(/^(?:(?:hey|hallo|ok|okay|hi|so|ja|äh|ähm|claude|navi)\s+)+(?=\S)/, '').replace(/\b(bitte|mal|eben|kurz|schnell|einfach|jetzt)\b/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(?:kannst|könntest|würdest) du (?:mich |mir |uns )?/, '').trim(); if (!t) return null;
  if (/^(abbrechen|abbruch|stopp|stop|nichts|egal|vergiss es)$/.test(t)) return { art: 'nichts' };
  if (/\b(route|navigation|zielführung|fahrt)\b.*\b(beenden?|stoppen?|abbrechen|löschen|aus)\b|\b(beende|stoppe?|lösche)\b.*\b(route|navigation|zielführung|ziel)\b/.test(t)) return { art: 'ende' };
  if (/\b(andere|alternative|neue) (route|strecke|weg)\b|\banderen weg\b|\balternativen?\b/.test(t)) return { art: 'andere' };
  if (/^(los|los geht'?s|losfahren|fahr los|starten?|route starten|navigation starten|starte (?:die )?(?:route|navigation))$/.test(t)) return { art: 'los' };
  if (/^(?:(?:bitte )?(?:öffne|starte|lade|nimm) )?(?:(?:die |meine )?letzte route|(?:die |meine )?route)(?: (?:wieder )?(?:öffnen|starten|laden|fortsetzen|weiterfahren))?$/.test(t) && /letzte|fortsetzen|weiterfahren/.test(t)) return { art: 'letzte' };
  const stopp = /\b(zwischenstopp|zwischenziel|zwischenhalt)\b/.test(t) || /^(halte?|stoppe?)\b.*\b(an|am|bei|beim|in)\b/.test(t), amZiel = /\b(am|beim|vom|nahe dem) ziel\b|\bam zielort\b/.test(t);
  if (/^(?:.*\b(?:fahr\w*|navigier\w*|bring\w*|führ\w*|route|möchte|will|muss|geh\w*|weg)\b.*\s)?(?:nach hause|zuhause|zu hause|nachhause|heim|heimwärts)$/.test(t)) return { art: 'daheim', name: 'Zuhause', stopp };
  if (/^(?:.*\b(?:fahr\w*|navigier\w*|bring\w*|führ\w*|route|möchte|will|muss|geh\w*|weg)\b.*\s)?(?:zur arbeit|auf arbeit|auf die arbeit|arbeit|ins büro|zum büro)$/.test(t)) return { art: 'daheim', name: 'Arbeit', stopp };
  // „Nächste Tankstelle“, „Ich muss tanken“, „Ladesäule am Ziel“. Straßennamen wie „Ladestraße“ gehören nicht dazu.
  const rest = t.replace(/\b(am|beim|vom|nahe dem) ziel(ort)?\b|\bin (?:der|meiner) nähe\b|\bhier\b|\bunterwegs\b|\bauf (?:der|dem) (?:route|strecke|weg)\b|\b(als|einen?) (zwischenstopp|zwischenziel|zwischenhalt)\b|\bhinzufügen\b|^füge\b|\bein$/g, ' ').replace(/\s+/g, ' ').trim();
  const kern = rest.replace(FAHR, '').replace(/^(?:\s*(?:mir|mich|uns|zu|zum|zur|nach|an|am|bei|beim|in|ins|die|der|den|das|dem|eine?[rmns]?|nächst\w*|nahe\w*|nähest\w*|gelegene\w*|wo|ist|sind|gibt|es|etwas|was)\b)+/, '').replace(/\b(fahren|finden|suchen|zeigen|gehen)$/, '').trim();
  for (const [typ, r] of ARTEN) if (r.test(kern) && kern.replace(r, '').trim() === '') return { art: 'nah', typ, stopp, amZiel };
  const nah = /\bnächst\w*\b|\bin (?:der|meiner) nähe\b/.test(t);
  // Der Rest ist ein Ziel. Die Schreibweise kommt aus dem ursprünglichen Text, damit Namen erhalten bleiben.
  let z = rest.replace(/\b(fahren|navigieren|gehen|bringen|suchen|finden|führen)$/, '').trim().replace(FAHR, '').trim().replace(/^(?:mir|mich|uns|die route|eine route|die navigation|halte?|stoppe?|an|nach|zu|zum|zur|zu der|zu dem|in die|in den|ins|in|bei|beim|am|auf|der|die|das|den|dem|eine?[rmn]?|nächst\w*)\s+/, '');
  for (let i = 0; i < 4; i++) z = z.replace(/^(?:mir|mich|uns|nach|an|zu|zum|zur|der|die|das|den|dem|in die|in den|ins|bei|beim|am|eine?[rmn]?|nächst\w*)\s+(?=\S)/, ''); z = z.trim(); if (z.length < 2) return null;
  const k = roh.toLowerCase().indexOf(z); return { art: 'ziel', ziel: k >= 0 ? roh.slice(k, k + z.length) : z, nah, stopp, klar: z !== t || stopp };
}
