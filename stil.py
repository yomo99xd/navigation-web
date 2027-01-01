"""Erzeugt stil.json aus den Kartenstilen der iPhone-App (night.json, day.json aus den Kerntests, STYLE_OUT)."""
import json, sys
out = {}

def stops(*p): return ["interpolate", ["exponential", 1.6], ["zoom"], *p]
# Straßen wachsen nah heran fast wie echte Fahrbahnen, große deutlich breiter als kleine.
WIDTH = {
    "service": (14, .8, 15, 1.8, 16, 4.5, 17, 8, 18, 14, 20, 48),
    "minor": (12, .8, 13, 1.6, 14, 3, 15, 5.4, 16, 9, 17, 15, 18, 26, 20, 92),
    "medium": (9, .8, 12, 2, 13, 3, 14, 4.8, 15, 7.6, 16, 12, 17, 19, 18, 33, 20, 116),
    "primary": (7, .8, 10, 2, 12, 3, 13, 4.2, 14, 6, 15, 9, 16, 14, 17, 22, 18, 38, 20, 132),
    "major": (5, .8, 10, 2.6, 12, 3.8, 13, 5, 14, 7, 15, 10.5, 16, 16, 17, 25, 18, 42, 20, 146),
}
ROUTE = (8, 4, 13, 5.5, 14, 6.5, 15, 8.5, 16, 12, 17, 18, 18, 30, 20, 104)

def web(layers, night):
    """Kartenaufbau der Web-App: Farben wie bisher, Straßen, Namen und Häuser wie in der Zielführung mit schrägem Blick."""
    res = []
    for l in layers:
        i, p, o = l["id"], l.get("paint", {}), l.get("layout", {})
        if i in ("blasen", "blase-naechste", "einbahn"): continue
        for kind, w in WIDTH.items():
            if i == "road-" + kind: p["line-width"] = stops(*w)
            if i == "rand-" + kind: p["line-width"] = stops(*(x if k % 2 == 0 else round(x + 2, 1) for k, x in enumerate(w)))
        if night:
            # Dunkle Apple-Farben, in jeder Nähe helle Straßen auf dunklem Grund und zurückhaltende Häuser
            if i == "land": p["background-color"] = "#2e3b50"
            if i == "haus": p["fill-color"] = "#3d4d67"
            if i == "haus-3d": p["fill-extrusion-color"] = ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 6], 4, "#445571", 30, "#51648a"]
            if i.startswith("rand-"): p["line-color"] = "#253145"
            if i in ("road-service", "path"): p["line-color"] = "#4c5e76"
            if i in ("road-minor", "road-medium"): p["line-color"] = "#64788f"
            if i in ("road-primary", "road-major"): p["line-color"] = "#7288a1"
        if i == "path": p["line-width"] = stops(14.5, .6, 17, 2, 20, 8)
        if i in ("route", "route-alternatives"): p["line-width"] = stops(*ROUTE)
        # Symbole wachsen beim Heranzoomen mit.
        grow = lambda *v: ["interpolate", ["linear"], ["zoom"], *v]
        if i == "poi":
            o.update({"icon-size": grow(14, .85, 15, .95, 16, 1.1, 17, 1.45, 18, 1.9, 19, 2.4), "icon-padding": 4, "text-size": grow(14, 12, 16, 13.5, 17, 15, 18, 17, 19, 19),
                      "text-radial-offset": grow(14, 1.15, 16, 1.28, 17, 1.46, 18, 1.7, 19, 1.85)})
        if i == "ampeln": o["icon-size"] = grow(14, .72, 16, 1, 17, 1.2, 18, 1.5, 19, 1.85)
        if i in ("schild-a", "schild-b"): o["text-size"] = grow(14, 12, 16, 13, 17, 15, 18, 18, 19, 21)
        if i == "route": p["line-color"] = "#5ad1f4" if night else "#1fa8e0"
        if i == "route-casing":
            # Leuchtspur unter der Route
            res.append({"id": "route-schein", "type": "line", "source": "route", "layout": {"line-cap": "round", "line-join": "round"},
                        "paint": {"line-color": "#4fc8ff", "line-opacity": .42 if night else .25, "line-width": stops(*(x if k % 2 == 0 else x * 2.4 + 6 for k, x in enumerate(ROUTE))), "line-blur": stops(*(x if k % 2 == 0 else x * 1.5 + 4 for k, x in enumerate(ROUTE)))}})
            p["line-width"] = stops(*(x if k % 2 == 0 else x + 2.5 for k, x in enumerate(ROUTE)))
            p["line-color"] = "#1c5f96" if night else "#1272a6"
        if i in ("street-minor", "street-major"):
            big = i == "street-major"
            o.pop("text-letter-spacing", None)
            o.update({"text-field": ["coalesce", ["get", "name:de"], ["get", "name"]], "text-font": ["Karte Medium", "sans-serif"],
                      "text-rotation-alignment": "map", "text-pitch-alignment": "viewport", "text-max-angle": 45, "symbol-spacing": 220, "text-padding": 2,
                      "text-size": ["interpolate", ["linear"], ["zoom"], 12, 11, 14, 12.5, 15, 14.5 if big else 13.5, 16, 16 if big else 15, 18, 18]})
            p.update({"text-color": "#e6ebf3" if night else "#3c4048", "text-halo-color": "#1b222d" if night else "#ffffff", "text-halo-width": 2})
        if i == "haus-3d":
            # Bäume in Wald und Park: Schatten am Boden, darüber versetzt Krone und Licht
            m = lambda v: ["interpolate", ["exponential", 2], ["zoom"], 15, round(v * .68, 2), 19, round(v * 10.9, 2)]
            off = lambda x, y: ["interpolate", ["exponential", 2], ["zoom"], 15, ["literal", [round(x * .68, 2), round(y * .68, 2)]], 19, ["literal", [round(x * 10.9, 2), round(y * 10.9, 2)]]]
            for lay, cls in (("baum_wald", "wood"), ("baum_park", "public_park")):
                for n, rad, col, op, dx, dy, blur in (("schatten", 3.6, "#0a1a18" if night else "#6f7f62", .4, 1.4, 1, .5), ("stamm", 3.1, "#2c5a49" if night else "#8fc08a", 1, 0, -1.2, .1), ("krone", 2.9, "#3f7a61" if night else "#a5d39e", 1, 0, -2.6, .15), ("licht", 1.5, "#5c9b7d" if night else "#c6e8bd", .75, -.7, -3.7, .8)):
                    res.append({"id": f"baum-{cls}-{n}", "type": "circle", "source": "map", "source-layer": lay, "minzoom": 15.2, "filter": ["==", ["get", "class"], cls],
                                "paint": {"circle-radius": m(rad), "circle-color": col, "circle-blur": blur, "circle-opacity": ["interpolate", ["linear"], ["zoom"], 15.2, 0, 15.8, op], "circle-translate": off(dx, dy), "circle-translate-anchor": "viewport", "circle-pitch-alignment": "viewport"}})
            # Weicher Schatten am Boden, darüber das Haus in drei Lagen: Die oberen sind schmaler und heller, das ergibt eine runde Dachkante.
            for n in (3, 2, 1):
                res.append({"id": f"schatten{n}", "type": "fill", "source": "map", "source-layer": f"schatten{n}", "minzoom": 15,
                            "paint": {"fill-color": "#0a111c" if night else "#7d7768", "fill-antialias": False, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 15, 0, 15.6, .2 if night else .13],
                                      "fill-translate": ["interpolate", ["exponential", 2], ["zoom"], 15, ["literal", [1, .7]], 19, ["literal", [16, 11]]], "fill-translate-anchor": "viewport"}})
            h = ["coalesce", ["get", "render_height"], 6]; cut = ["min", 1.5, ["*", .25, h]]
            low = ["coalesce", ["get", "render_min_height"], 0]
            # Beim Herauszoomen werden Häuser höher gezeichnet, niedrige am stärksten, damit sie nicht zu Krümeln schrumpfen.
            tall = lambda v, k: ["+", v, ["*", k - 1, ["min", v, 24]]]
            grow = lambda v: ["interpolate", ["linear"], ["zoom"], 13.5, 0, 14, tall(v, 3), 15, tall(v, 2.3), 16, tall(v, 1.5), 17, v]
            col = (("#44546f", "#50638a"), ("#4a5b78", "#566a92"), ("#50627f", "#5c719a")) if night else (("#dcd8cf", "#cfcbc1"), ("#e4e0d8", "#d8d4cb"), ("#ebe8e1", "#e0dcd4"))
            base = l
            for n, (t0, t1), (c0, c1), lay, (z0, z1) in (("haus-3d", (1, None), col[0], "building", (16.1, 24)), ("dach1", (1, .4), col[1], "dach1", (16.1, 24)), ("dach2", (.4, 0), col[2], "dach2", (16.1, 24)),
                                               ("gross1", (1, None), col[0], "gross1", (15, 16.1)), ("gross1d", (1, 0), col[2], "gross1d", (15, 16.1)), ("gross2", (1, None), col[0], "gross2", (13.5, 15)), ("gross2d", (1, 0), col[2], "gross2d", (13.5, 15))):
                d = json.loads(json.dumps(base)); d["id"] = n; d["source-layer"] = lay; d["minzoom"] = z0; d["maxzoom"] = z1; q = d["paint"]
                at = lambda f: ["-", h, ["*", f, cut]]
                q["fill-extrusion-base"] = grow(low if t1 is None else at(t0)); q["fill-extrusion-height"] = grow(at(t0) if t1 is None else at(t1))
                q["fill-extrusion-color"] = ["interpolate", ["linear"], h, 4, c0, 30, c1]; q["fill-extrusion-opacity"] = 1; q["fill-extrusion-vertical-gradient"] = t1 is None
                res.append(d)
            continue
        if i.startswith("rand-"): p["line-blur"] = 1.2
        if i == "haus":
            for n, z0, z1 in (("haus-gross2", 13.5, 15), ("haus-gross1", 15, 16.1)):
                d = json.loads(json.dumps(l)); d.update({"id": n, "source-layer": n[5:], "minzoom": z0, "maxzoom": z1}); d["paint"]["fill-opacity"] = ["interpolate", ["linear"], ["zoom"], 13.5, 0, 14, 1]; res.append(d)
            l["minzoom"] = 16.1
        res.append(l)
        if i in ("field", "wood", "park", "cemetery", "water"):
            # Ränder von Grün und Wasser laufen weich aus.
            res.append({"id": i + "-rand", "type": "line", "source": "map", "source-layer": l["source-layer"], "minzoom": 14, **({"filter": l["filter"]} if "filter" in l else {}), "layout": {"line-join": "round"},
                        "paint": {"line-color": p["fill-color"], "line-width": stops(14, 2, 16, 7, 18, 16), "line-blur": stops(14, 2, 16, 7, 18, 16), "line-opacity": .8}})
        if i == "route":
            line = {"line-cap": "round", "line-join": "round"}
            # Weißer Pfeil auf der Fahrbahn an der nächsten Abbiegung
            res += [{"id": "pfeil-rand", "type": "line", "source": "manoever", "minzoom": 14.5, "filter": ["==", ["geometry-type"], "LineString"], "layout": line,
                     "paint": {"line-color": "#12406e", "line-width": stops(14.5, 6, 16, 10, 17, 15, 18, 24, 20, 80)}},
                    {"id": "pfeil", "type": "line", "source": "manoever", "minzoom": 14.5, "filter": ["==", ["geometry-type"], "LineString"], "layout": line,
                     "paint": {"line-color": "#ffffff", "line-width": stops(14.5, 4, 16, 7.5, 17, 12, 18, 20, 20, 70)}},
                    {"id": "pfeil-spitze", "type": "symbol", "source": "manoever", "minzoom": 14.5, "filter": ["==", ["geometry-type"], "Point"],
                     "layout": {"icon-image": "spitze", "icon-rotate": ["get", "h"], "icon-rotation-alignment": "map", "icon-pitch-alignment": "map", "icon-allow-overlap": True, "icon-ignore-placement": True,
                                "icon-size": stops(14.5, .4, 16, .72, 17, 1.1, 18, 1.8, 20, 6)}}]
    return res
for n in ("night", "day"):
    s = json.load(open(f"{sys.argv[1]}/{n}.json"))
    for l in s["layers"]:
        f = l.get("layout", {}).get("text-font")
        if f: l["layout"]["text-font"] = ["Karte Bold" if "SemiBold" in f[0] else "Karte Medium", "sans-serif"]
    out[n] = web(s["layers"], n == "night")
json.dump(out, open("stil.json", "w"), ensure_ascii=False, separators=(",", ":"))
