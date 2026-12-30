"""Erzeugt stil.json aus den Kartenstilen der iPhone-App (night.json, day.json aus den Kerntests, STYLE_OUT)."""
import json, sys
out = {}
for n in ("night", "day"):
    s = json.load(open(f"{sys.argv[1]}/{n}.json"))
    for l in s["layers"]:
        f = l.get("layout", {}).get("text-font")
        if f: l["layout"]["text-font"] = ["Inter Bold" if "SemiBold" in f[0] else "Inter Medium", "sans-serif"]
    out[n] = s["layers"]
json.dump(out, open("stil.json", "w"), ensure_ascii=False, separators=(",", ":"))
