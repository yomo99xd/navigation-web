"""Erzeugt stil.json aus den Kartenstilen der iPhone-App (night.json, day.json aus den Kerntests, STYLE_OUT)."""
import json, sys
out = {}

def stops(*p): return ["interpolate", ["exponential", 1.6], ["zoom"], *p]
# Tankstelle, Supermarkt, Ladesäule: Farben je Bauteil in der Reihenfolge aus weich.js (Platz, Hell, Wand, Tankstelle, Markt, Strom, Licht, Dunkel, Zeichen)
ORTE = {True: ("#52627d", "#d3ddee", "#8494b4", "#5b8df0", "#f2c464", "#4fd6a0", "#ffdc94", "#2a3546", "#24324c"),
        False: ("#d5d3cd", "#ffffff", "#e6e0d5", "#4a82ea", "#f0b942", "#35b98a", "#ffe3a3", "#59616f", "#2c3a55")}
STUFE_ORT = ((0, 17.2, 24), (1, 16.1, 17.2), (2, 15, 16.1), (3, 14, 15))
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
            if i == "wood": p["fill-color"] = "#24493f"
            if i == "haus": p["fill-color"] = "#3d4d67"
            if i == "haus-3d": p["fill-extrusion-color"] = ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 6], 4, "#445571", 30, "#51648a"]
            if i.startswith("rand-"): p["line-color"] = "#253145"
            if i in ("road-service", "path"): p["line-color"] = "#4c5e76"
            if i in ("road-minor", "road-medium"): p["line-color"] = "#64788f"
            if i in ("road-primary", "road-major"): p["line-color"] = "#7288a1"
        teil = ["match", ["get", "f"], *(y for n, x in enumerate(ORTE[night][1:], 1) for y in (n, x)), ORTE[night][0]]
        if i == "path": p["line-width"] = stops(14.5, .6, 17, 2, 20, 8)
        if i in ("route", "route-alternatives"): p["line-width"] = stops(*ROUTE)
        # Symbole wachsen beim Heranzoomen mit.
        grow = lambda *v: ["interpolate", ["linear"], ["zoom"], *v]
        if i == "poi":
            o.update({"icon-size": grow(14, .85, 15, .95, 16, 1.1, 17, 1.45, 18, 1.9, 19, 2.4), "icon-padding": 4, "text-size": grow(14, 12, 16, 13.5, 17, 15, 18, 17, 19, 19),
                      "text-radial-offset": grow(14, 1.15, 16, 1.28, 17, 1.46, 18, 1.7, 19, 1.85)})
            # Supermärkte, Tankstellen und Ladesäulen sind beim Fahren am wichtigsten: weit weg deutlich größer als alle anderen, nah gleich groß.
            # Ab Zoom 15 schweben ihre Symbole über dem Gebäude, damit man es sieht.
            strom = ["any", ["==", ["get", "class"], "charging_station"], ["==", ["get", "subclass"], "charging_station"]]
            tank = ["all", ["==", ["get", "class"], "fuel"], ["!", strom]]; markt = ["==", ["get", "subclass"], "supermarket"]
            w = json.loads(json.dumps(l)); w["id"] = "poi-wichtig"; w["filter"] = ["any", strom, tank, markt]; q = w["layout"]
            groesse = (14, 1.3, 15, 1.45, 16, 1.6, 17, 1.72, 18, 2, 19, 2.4); schrift = (14, 13, 16, 14.5, 17, 15.5, 18, 17, 19, 19); hoch = {14: 6, 15: 26, 16: 42, 17: 62, 18: 92, 19: 130}
            bei = lambda v, z: next(v[k + 1] + (v[k + 3] - v[k + 1]) * (z - v[k]) / (v[k + 2] - v[k]) for k in range(0, len(v) - 2, 2) if v[k] <= z <= v[k + 2])
            q["icon-size"] = grow(*groesse); q["text-size"] = grow(*schrift); q["icon-padding"] = 2; q.pop("text-radial-offset"); q.pop("text-variable-anchor")
            q["icon-offset"] = ["step", ["zoom"], ["literal", [0, round(-hoch[14] / 1.3, 1)]], *(x for z in range(15, 20) for x in (z, ["literal", [0, round(-hoch[z] / bei(groesse, z), 1)]]))]
            neben = lambda z: ["literal", [v for a, k in (("left", 1), ("right", -1)) for v in (a, [round(k * (14 * bei(groesse, z) + 4) / bei(schrift, z), 2), round(-hoch[z] / bei(schrift, z), 2)])]]
            q["text-variable-anchor-offset"] = ["step", ["zoom"], neben(14), *(x for z in range(15, 20) for x in (z, neben(z)))]
            q["icon-image"] = ["case", strom, "poi-charging_station", ["concat", "poi-", ["get", "class"]]]
            laden = json.loads(json.dumps(w)); laden.update({"id": "laden", "source": "laden", "minzoom": 12.6}); laden.pop("source-layer"); laden.pop("filter")
            laden["layout"].update({"icon-image": "poi-charging_station", "text-field": ["get", "t"], "symbol-sort-key": ["-", 0, ["get", "n"]], "icon-size": grow(12.6, .95, *groesse)}); laden["paint"]["text-color"] = "#7fd1ae" if night else "#1f8a62"
            l["filter"] = ["all", l["filter"], ["!", ["any", strom, tank, markt]]]; res += [l, laden, w]; continue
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
            for n, z0, z1 in (("schatten1", 16.1, 24), ("schattenb", 15, 16.1)):
                b = n == "schattenb"
                res.append({"id": n, "type": "fill", "source": "map", "source-layer": n, "minzoom": z0, "maxzoom": z1,
                            "paint": {"fill-color": "#0a111c" if night else "#7d7768", "fill-antialias": b, "fill-opacity": (.42 if night else .26) if b else (.5 if night else .28),
                                      "fill-translate": ["interpolate", ["exponential", 2], ["zoom"], 15, ["literal", [1, .7]], 19, ["literal", [16, 11]]], "fill-translate-anchor": "viewport"}})
            schieben = ["interpolate", ["exponential", 2], ["zoom"], 15, ["literal", [1, .7]], 19, ["literal", [16, 11]]]
            res.append({"id": "schatten-saum", "type": "line", "source": "map", "source-layer": "schatten1", "minzoom": 16.1, "layout": {"line-join": "round"},
                        "paint": {"line-color": "#0a111c" if night else "#7d7768", "line-opacity": .62 if night else .34, "line-width": ["interpolate", ["exponential", 2], ["zoom"], 16, 9, 20, 144], "line-blur": ["interpolate", ["exponential", 2], ["zoom"], 16, 6, 20, 96], "line-translate": schieben, "line-translate-anchor": "viewport"}})
            h = ["+", ["coalesce", ["get", "render_height"], 6], ["coalesce", ["get", "dh"], 0]]; cut = ["min", 1.5, ["*", .25, h]]
            low = ["coalesce", ["get", "render_min_height"], 0]
            # Beim Herauszoomen werden Häuser höher gezeichnet, niedrige am stärksten, damit sie nicht zu Krümeln schrumpfen.
            tall = lambda v, k: ["+", v, ["*", k - 1, ["min", v, 24]]]
            STUFEN = ((13.5, 0), (14, 3.4), (15, 2.7), (16, 2.1), (17, 1.35), (18, 1))
            grow = lambda v, plus=None: ["interpolate", ["linear"], ["zoom"], *(y for z, k in STUFEN for y in (z, 0 if not k else tall(v, k) if plus is None else ["+", tall(v, k), ["*", plus, .85 * k]]))]
            # Acht leise Farbtöne für Wände und Dächer. Hohe Häuser sind etwas heller.
            ton = lambda c: ["match", ["coalesce", ["get", "ton"], 0], *(y for n, x in enumerate(c[1:], 1) for y in (n, x)), c[0]]
            wand = ("#44546f", "#4a5672", "#4d5470", "#425770", "#52617c", "#3d4c66", "#494f6c", "#465b73") if night else ("#dcd8cf", "#e0d6ca", "#ded2c8", "#d3d5d2", "#e6e2da", "#cfcac0", "#dbd3cd", "#d5d8d0")
            hoch = ("#50638a", "#586589", "#5b6288", "#4e6789", "#62739a", "#495b7f", "#575d85", "#526b8c") if night else ("#cfcbc1", "#d3c9bd", "#d1c5bb", "#c6c8c5", "#d9d5cd", "#c2bdb3", "#cec6c0", "#c8cbc3")
            flach = ("#50627f", "#576580", "#5b627f", "#4d6680", "#61718c", "#485975", "#565c7b", "#516982") if night else ("#ebe8e1", "#ece4da", "#eae0d8", "#e2e4e2", "#f1eee8", "#dedad1", "#e8e1dc", "#e3e6df")
            dunkel = ("#4a5c7c", "#5d5a74", "#665a6c", "#486374", "#5a6a86", "#414f6b", "#57547a", "#4d6a78") if night else ("#cbc4b8", "#cfae9c", "#c9a18d", "#b9bfc0", "#d6cfc4", "#b5aea3", "#ccb5aa", "#bcc4b8")
            hell = ("#64789c", "#7a7490", "#857487", "#618093", "#7888a6", "#586a8a", "#726e98", "#678896") if night else ("#e0dacf", "#e6c8b7", "#e1bba8", "#d2d8d9", "#ebe5db", "#ccc5ba", "#e3cec4", "#d5ddd1")
            # Nur ein Hauch Farbe: alle Töne rücken zum Grundton.
            leise = lambda c, k: tuple("#" + "".join(f"{round(int(x[i:i+2], 16) * k + int(c[0][i:i+2], 16) * (1 - k)):02x}" for i in (1, 3, 5)) for x in c)
            wand, hoch, flach = (leise(c, .7) for c in (wand, hoch, flach)); dunkel, hell = (leise(c, .58) for c in (dunkel, hell))
            base = l; seite = ["interpolate", ["linear"], h, 4, ton(wand), 30, ton(hoch)]; st = ["get", "st"]
            first = ["case", ["==", ["get", "hell"], 1], ton(hell), ton(dunkel)]
            for (name, rund, spitze), (z0, z1) in ((("building", ("dach1", "dach2"), "first"), (17.2, 24)), (("gross0", ("gross0d",), "gross0f"), (16.1, 17.2)), (("gross1", ("gross1d",), "gross1f"), (15, 16.1)), (("gross2", ("gross2d",), "gross2f"), (13.5, 15))):
                lagen = [("haus-3d" if name == "building" else name, name, seite, 1, None)] + ([(rund[0], rund[0], ton(flach), 1, .4), (rund[1], rund[1], ton(flach), .4, 0)] if len(rund) == 2 else [(rund[0], rund[0], ton(flach), 1, 0)]) + [(spitze, spitze, first, None, None)]
                for n, lay, farbe, t0, t1 in lagen:
                    d = json.loads(json.dumps(base)); d.update({"id": n, "source-layer": lay, "minzoom": z0, "maxzoom": z1}); q = d["paint"]; at = lambda f: ["-", h, ["*", f, cut]]
                    if t0 is None: q["fill-extrusion-base"] = grow(at(1), st); q["fill-extrusion-height"] = grow(at(1), ["+", st, ["get", "sh"]])
                    else: q["fill-extrusion-base"] = grow(low if t1 is None else at(t0)); q["fill-extrusion-height"] = grow(at(t0) if t1 is None else at(t1))
                    q["fill-extrusion-color"] = farbe; q["fill-extrusion-opacity"] = 1; q["fill-extrusion-vertical-gradient"] = t1 is None and t0 is not None
                    res.append(d)
            for n, z0, z1 in STUFE_ORT:
                d = json.loads(json.dumps(base)); d.pop("filter", None); d.update({"id": f"ort{n}", "source-layer": f"ort{n}", "minzoom": z0, "maxzoom": z1})
                d["paint"].update({"fill-extrusion-base": grow(["get", "b"]), "fill-extrusion-height": grow(["get", "h"]), "fill-extrusion-color": teil, "fill-extrusion-opacity": 1, "fill-extrusion-vertical-gradient": False}); res.append(d)
            continue
        if i.startswith("rand-"): p["line-blur"] = 1.2
        if i == "haus":
            c = ("#3d4d67", "#435069", "#464e67", "#3b5068", "#485771", "#384760", "#424965", "#3f5369") if night else ("#dcd8cf", "#e0d6ca", "#ded2c8", "#d3d5d2", "#e6e2da", "#cfcac0", "#dbd3cd", "#d5d8d0")
            p["fill-color"] = ["match", ["coalesce", ["get", "ton"], 0], *(y for n, x in enumerate(c[1:], 1) for y in (n, x)), c[0]]
            for n, z0, z1 in (("haus-gross2", 13.5, 15), ("haus-gross1", 15, 16.1), ("haus-gross0", 16.1, 17.2)):
                d = json.loads(json.dumps(l)); d.update({"id": n, "source-layer": n[5:], "minzoom": z0, "maxzoom": z1}); d["paint"]["fill-opacity"] = ["interpolate", ["linear"], ["zoom"], 13.5, 0, 14, 1]; res.append(d)
            l["minzoom"] = 17.2; res.append(l)
            for n, z0, z1 in STUFE_ORT: res.append({"id": f"haus-ort{n}", "type": "fill", "source": "map", "source-layer": f"ort{n}", "minzoom": z0, "maxzoom": z1, "layout": {"fill-sort-key": ["get", "h"]}, "paint": {"fill-color": teil}})
            continue
        if i == "land":
            # Offenes Land ist ein Hauch grüner als die Stadt. So liegen Höfe zwischen Feldern weich im Bild, Orte heben sich ab.
            p["background-color"] = ["interpolate", ["linear"], ["zoom"], 14.4, "#31504b", 15.6, "#2e3b50"] if night else ["interpolate", ["linear"], ["zoom"], 14.4, "#eceadb", 15.6, "#f2f0ea"]; res.append(l)
            res.append({"id": "ort", "type": "fill", "source": "map", "source-layer": "landuse", "filter": ["match", ["get", "class"], ["residential", "industrial", "railway", "commercial", "retail"], True, False], "paint": {"fill-color": "#2e3b50" if night else "#f1eee8"}})
            continue
        res.append(l)
        if i in ("park", "cemetery", "water"):
            # Ränder von Grün und Wasser laufen weich aus.
            res.append({"id": i + "-rand", "type": "line", "source": "map", "source-layer": l["source-layer"], "minzoom": 14, **({"filter": l["filter"]} if "filter" in l else {}), "layout": {"line-join": "round"},
                        "paint": {"line-color": p["fill-color"], "line-width": stops(14, 2, 16, 7, 18, 16), "line-blur": stops(14, 2, 16, 7, 18, 16), "line-opacity": .8}})
        if i == "field":
            # Felder: sechs ruhige Töne von Grün bis Erdbraun, Wiesen bleiben grün. Darüber Furchen und ein feiner Rand.
            acker = ("#3c6150", "#46634c", "#525f48", "#5a5a47", "#39594f", "#4b5444") if night else ("#dfe9c4", "#e8e9bd", "#eee2b8", "#ead9b4", "#d6e6c3", "#e3dcbb")
            wiese = ("#3a6552", "#3f6b54", "#365f4f", "#3c6858", "#41674f", "#38624c") if night else ("#d3e9c3", "#cbe5bb", "#d9ecc9", "#cfe7c6", "#dcebc4", "#c8e2b8")
            je = lambda c: ["match", ["get", "ton"], *(y for n, x in enumerate(c[1:], 1) for y in (n, x)), c[0]]
            res += [{"id": "felder", "type": "fill", "source": "map", "source-layer": "felder", "paint": {"fill-color": ["match", ["get", "art"], 1, je(wiese), je(acker)]}},
                    {"id": "furchen", "type": "line", "source": "map", "source-layer": "furchen", "minzoom": 13, "paint": {"line-color": ["match", ["get", "ton"], [2, 3, 5], "#1d2a25" if night else "#b79f6a", "#a9d3a8" if night else "#9db878"], "line-opacity": ["interpolate", ["linear"], ["zoom"], 13, 0, 13.6, .13 if night else .3, 17, .1 if night else .22], "line-width": stops(13, .8, 14, 1.1, 16, 4, 18, 18, 20, 70)}},
                    {"id": "felder-rand", "type": "line", "source": "map", "source-layer": "felder", "minzoom": 11.5, "layout": {"line-join": "round"}, "paint": {"line-color": "#223a38" if night else "#b9c79a", "line-opacity": ["interpolate", ["linear"], ["zoom"], 11.5, 0, 12.5, .5], "line-width": stops(11.5, .5, 14, 1.2, 17, 3, 20, 9)}}]
        if i == "wood":
            # Wald: Schatten am Rand hebt ihn ab, darauf ein Dach aus runden Kronen. Nah heran übernehmen die einzelnen Bäume.
            k = res.index(l); wald = {"source": "map", "source-layer": l["source-layer"], "filter": l["filter"]}
            res.insert(k, {"id": "wald-schatten", "type": "line", **wald, "minzoom": 11, "layout": {"line-join": "round"}, "paint": {"line-color": "#101d24" if night else "#7f9a72", "line-opacity": .55 if night else .4, "line-width": stops(11, 1.5, 14, 6, 17, 18), "line-blur": stops(11, 1, 14, 4, 17, 12), "line-translate": [1.5, 2.5], "line-translate-anchor": "viewport"}})
            res.append({"id": "wald-kronen", "type": "fill", **wald, "minzoom": 11, "paint": {"fill-pattern": "kronen-nacht" if night else "kronen-tag", "fill-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0, 12, .85, 15.4, .85, 16.4, .4]}})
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
    # Die Pfeilspitze liegt über den Straßennamen. So bekommt sie zuerst Platz und Namen weichen aus.
    k = next(x for x in res if x["id"] == "pfeil-spitze"); res.remove(k); k["layout"]["icon-ignore-placement"] = False; res.append(k)
    return res
for n in ("night", "day"):
    s = json.load(open(f"{sys.argv[1]}/{n}.json"))
    for l in s["layers"]:
        f = l.get("layout", {}).get("text-font")
        if f: l["layout"]["text-font"] = ["Karte Bold" if "SemiBold" in f[0] else "Karte Medium", "sans-serif"]
    out[n] = web(s["layers"], n == "night")
json.dump(out, open("stil.json", "w"), ensure_ascii=False, separators=(",", ":"))
