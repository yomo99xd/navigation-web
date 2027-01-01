// Startanimation. Läuft vor allem anderen an und geht am Ende von selbst ins Startmenü, ein Tipp überspringt sie jederzeit.
(() => {
  const los = document.getElementById('los');
  const weiter = () => { if (window.gestartet) return; window.gestartet = true; los.classList.add('weg'); setTimeout(() => los.remove(), 450); window.dispatchEvent(new Event('gestartet')); };
  const go = () => { los.classList.add('an'); setTimeout(weiter, matchMedia('(prefers-reduced-motion:reduce)').matches ? 4000 : 10000); };
  if (navigator.standalone || matchMedia('(display-mode: standalone)').matches) document.getElementById('tip').remove();
  if (/[?&]state=/.test(location.search)) return weiter(); // zurück von der Spotify-Anmeldung
  Promise.race([Promise.all([...los.querySelectorAll('img')].map(i => i.decode().catch(() => {}))), new Promise(r => setTimeout(r, 2500))]).then(go);
  los.addEventListener('click', weiter);
  // Die Sprachausgabe ist auf dem iPhone erst nach einem Fingertipp erlaubt, deshalb schaltet der erste Tipp irgendwo sie frei.
  document.addEventListener('click', () => { if (window.speechSynthesis) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } window.dispatchEvent(new Event('getippt')); }, { once: true, capture: true });
})();
