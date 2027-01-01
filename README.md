# Navigation im Browser

Testversion einer Navigations-App für das iPhone: Karte in Fahrtrichtung, 2D und 3D, Zielsuche, Routen, Ansagen, Tempolimit und Ampeln. Läuft in Safari und lässt sich über „Zum Home-Bildschirm“ im Vollbild öffnen.

Adresse: https://yomo99xd.github.io/navigation-web/

Reine statische Seite ohne Bauschritt. Der Standort bleibt im Browser. Nur für Route, Suche, Kartenausschnitt und Ampeln gehen Koordinaten an diese Dienste:

- Karte: OpenFreeMap (OpenMapTiles, OpenStreetMap), Luftbild: Esri World Imagery
- Route und Tempolimit: Valhalla (FOSSGIS), Suche: Photon (komoot), Ampeln: Overpass

Das sind Gemeinschaftsserver für geringe Nutzung. Für viele Nutzer gehören eigene oder bezahlte Server in `app.js`.

- `nav.js` Rechenkern, geprüft mit `node test/nav.test.mjs`
- `weich.js` rundet Häuser, Straßen und Flächen, bevor die Karte sie zeichnet
- `start.js` und `werkzeug/start.cjs`: Startanimation und ihre selbst gezeichnete Szene
- `stil.json` Kartenstil, erzeugt mit `stil.py`
- `test/fahrt.mjs` Probefahrt in Safaris Browserkern mit den echten Diensten

Kartendaten © OpenStreetMap-Mitwirkende. MapLibre GL JS und die Schrift Google Sans (SIL Open Font License) liegen mit ihren Lizenzen in `lib`.
