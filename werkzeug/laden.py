"""Macht aus dem Ladesäulenregister der Bundesnetzagentur (CSV, CC BY 4.0) kleine Dateien je Kartenfeld.
Aufruf: python3 werkzeug/laden.py register.csv laden
Feld: 0,3 Grad Länge x 0,2 Grad Breite. Datei: {"b": [Betreiber], "s": [[Länge, Breite, Betreiber, dann je Stecker Anzahl und kW]]}
Stecker der Reihe nach: Typ 2, CCS, CHAdeMO, Schuko."""
import csv, json, math, os, re, sys, collections
ART = (("Typ 2", "AC"), ("CCS", ""), ("CHAdeMO", ""), ("Schuko", ""))
def zahl(t):
    try: return float(t.strip().replace(",", "."))
    except ValueError: return 0
def kurz(t):
    t = re.sub(r"\s+", " ", t).strip(" ,-"); return re.sub(r"[ ,]+(GmbH( ?& ?Co\.? ?KG(aA)?)?|AG( ?& ?Co\.? ?KG)?|mbH|eG|e\. ?V\.|SE|KG|B\.V\.)\.?$", "", t)[:44]
orte, stand = {}, ""
with open(sys.argv[1], encoding="utf-8-sig", newline="") as f:
    r = csv.reader(f, delimiter=";")
    for z in r:
        if z and z[0].startswith("Letzte Aktualisierung"): stand = z[0].split(":")[1].strip()
        if z and z[0] == "Ladeeinrichtungs-ID": break
    for z in r:
        if len(z) < 47 or z[3] != "In Betrieb": continue
        y, x = zahl(z[15]), zahl(z[16])
        if not (47 < y < 55.2 and 5.7 < x < 15.2): continue
        name = kurz(z[2]) or kurz(z[1]); o = orte.setdefault((round(x, 4), round(y, 4), name), [0] * 8)
        for i in range(6):
            typen, kw = [t.strip() for t in z[23 + 4 * i].split(";") if t.strip()], [zahl(t) for t in z[24 + 4 * i].split(";") if t.strip()]
            gesehen = set()
            for n, t in enumerate(typen):
                for k, (wort, strom) in enumerate(ART):
                    if wort not in t or not t.startswith(strom): continue
                    p = kw[n] if n < len(kw) else kw[0] if kw else zahl(z[6])
                    if k not in gesehen: o[2 * k] += 1; gesehen.add(k)
                    o[2 * k + 1] = max(o[2 * k + 1], p)
felder = collections.defaultdict(lambda: ([], {}))
for (x, y, name), o in sorted(orte.items()):
    if not any(o[::2]): continue
    s, b = felder[(math.floor(x / .3 + 1e-9), math.floor(y / .2 + 1e-9))]
    while o[-1] == 0 and o[-2] == 0: o = o[:-2]
    s.append([x, y, b.setdefault(name, len(b))] + [int(v) if v == int(v) else v for v in o])
os.makedirs(sys.argv[2], exist_ok=True)
for alt in os.listdir(sys.argv[2]): os.remove(os.path.join(sys.argv[2], alt))
for (i, j), (s, b) in felder.items():
    with open(f"{sys.argv[2]}/{i}-{j}.json", "w") as f: json.dump({"b": list(b), "s": s}, f, ensure_ascii=False, separators=(",", ":"))
with open(f"{sys.argv[2]}/stand.json", "w") as f: json.dump({"stand": stand, "orte": len(orte), "felder": sorted(f"{i}-{j}" for i, j in felder)}, f, separators=(",", ":"))
print(stand, len(orte), "Orte,", len(felder), "Felder")
