// Startanimation. Läuft vor allem anderen an, und ein Tipp führt jederzeit in die App, auch wenn die Karte noch lädt.
(() => {
  const los = document.getElementById('los'), go = () => los.classList.add('an');
  if (navigator.standalone || matchMedia('(display-mode: standalone)').matches) document.getElementById('tip').remove();
  Promise.race([Promise.all([...los.querySelectorAll('img')].map(i => i.decode().catch(() => {}))), new Promise(r => setTimeout(r, 2500))]).then(go);
  los.addEventListener('click', () => {
    if (window.gestartet) return; window.gestartet = true;
    // Die Sprachausgabe ist auf dem iPhone erst nach einem Fingertipp erlaubt.
    if (window.speechSynthesis) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); }
    los.classList.add('weg'); setTimeout(() => los.remove(), 450); window.dispatchEvent(new Event('gestartet'));
  });
})();
