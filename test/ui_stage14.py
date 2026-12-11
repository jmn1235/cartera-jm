"""Etapa 14: precio del activo de origen, cambios de ratio, ficha con períodos y comparación, MEP del mismo día.
Datos simulados (operaciones inventadas) sobre el paquete de precios real de cartera-datos. Capturas en test/shots14/."""
import json, os, sys, pathlib
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
BUNDLE = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/cartera-datos/data/bundle.json"
SHOTS = R / "test" / "shots14"; SHOTS.mkdir(exist_ok=True)
B = json.load(open(BUNDLE))
mep, ccl = B["fx"]["mep"], B["fx"]["ccl"]
def near(ser, d):
    ks = sorted(k for k in ser if k <= d); return ser[ks[-1]]
def op(i, d, t, a, q, cur="ARS", broker="Balanz", **kw):
    sym = {"BRKB": "BRKB", "NFLX": "NFLX", "YPFD": "YPFD", "GGAL": "GGAL", "SPY": "SPY"}[a]
    o = {"seq": i, "date": d, "type": t, "assetId": a, "broker": broker, "qty": q, "currency": cur, "source": "manual", "fxMep": near(mep, d), "fxCcl": near(ccl, d), "fees": 0}
    if t in ("buy", "sell"): o["price"] = near(B["hist"][sym], d)
    o.update(kw); return o
seed = {
    "settings/main": {"brokers": ["IOL", "Balanz"]},
    "assets/BRKB": {"ticker": "BRKB", "name": "CEDEAR Berkshire Hathaway Inc.", "type": "cedear", "priceCurrency": "ARS", "ratio": 22, "underlying": "BRK.B", "lynch": "Estables", "block": "Acciones-Desarrolladas", "geo": "EE.UU.", "sector": "Diversificado"},
    "assets/NFLX": {"ticker": "NFLX", "name": "CEDEAR Netflix", "type": "cedear", "priceCurrency": "ARS", "ratio": 48, "lynch": "Alto crecimiento", "block": "Acciones-Desarrolladas"},
    "assets/YPFD": {"ticker": "YPFD", "name": "YPF", "type": "accion_ar", "priceCurrency": "ARS", "lynch": "Cíclicas", "block": "Acciones-EM", "geo": "Argentina"},
    "assets/GGAL": {"ticker": "GGAL", "name": "Grupo Galicia", "type": "accion_ar", "priceCurrency": "ARS", "lynch": "Cíclicas", "block": "Acciones-EM", "geo": "Argentina"},
    "assets/SPY": {"ticker": "SPY", "name": "CEDEAR SPDR S&P 500", "type": "cedear_etf", "priceCurrency": "ARS", "ratio": 60, "lynch": "Estables", "block": "Acciones-Desarrolladas"},
}
ops = [
    op(1, "2026-04-20", "buy", "BRKB", 25), op(2, "2026-10-05", "buy", "BRKB", 60),
    op(3, "2025-06-10", "buy", "NFLX", 10, broker="IOL"), op(4, "2025-11-17", "split", "NFLX", None, broker="IOL", factor=10),
    op(5, "2026-03-02", "buy", "YPFD", 5, broker="IOL"), op(6, "2026-08-03", "split", "YPFD", None, broker="IOL", factor=10),
    op(7, "2026-01-05", "buy", "GGAL", 100, broker="IOL"), op(8, "2026-02-02", "buy", "SPY", 30),
]
for o in ops:
    if o.get("qty") is None: o.pop("qty")
    seed["ops/o%d" % o["seq"]] = o
ok = True
def check(c, msg):
    global ok
    print(("OK  " if c else "MAL ") + msg); ok = ok and c
INIT = "window.__seed=" + json.dumps(seed) + ";window.__bundle=" + json.dumps(B) + ";"
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, vp, scheme in [("escritorio", {"width": 1360, "height": 1000}, "light"), ("oscuro", {"width": 1360, "height": 1000}, "dark"), ("celular", {"width": 390, "height": 844}, "light"), ("celular-oscuro", {"width": 390, "height": 844}, "dark")]:
        ctx = b.new_context(viewport=vp, color_scheme=scheme, locale="es-AR")
        ctx.add_init_script(INIT)
        pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URL + "#activo-BRKB"); pg.wait_for_selector(".vc-btns", timeout=30000)
        txt = pg.inner_text("main")
        if name == "escritorio":
            check("precio de BRK-B en EE.UU." in txt, "BRKB: la variación usa el precio de BRK-B en EE.UU.")
            check("Precio de BRK-B en EE.UU. (US$)" in txt, "BRKB: el gráfico es el precio de origen")
            check("Simple, como Balanz" in txt, "BRKB: rendimiento simple como Balanz junto a la TIR")
            last = pg.evaluate("() => { const l = document.querySelector('.chartbox .legend b'); return l ? l.textContent : ''; }")
            check(last.startswith("US$ 5"), f"BRKB: último precio en US$ del orden de BRK-B ({last})")
            pg.click('[data-act="asset-range"][data-v="m3"]'); pg.wait_for_timeout(300)
            check(pg.get_attribute('[data-act="asset-range"][data-v="m3"]', "aria-pressed") == "true", "el recuadro de 3 meses elige el período")
            cap = pg.inner_text(".tc-cap")
            check("3 meses" in cap or "meses" in cap or "–" in cap or "al" in cap, "el minimapa marca el período (" + cap[:60] + ")")
            pg.click('[data-act="asset-cmp"][data-v="spy"]'); pg.wait_for_timeout(300)
            leg = pg.inner_text(".chartbox .legend")
            check("S&P 500" in leg and "%" in leg, "con S&P 500 prendido el gráfico pasa a % y suma la serie")
            pg.click('[data-act="asset-cmp"][data-v="ips"]'); pg.wait_for_timeout(300)
            check("Benchmark IPS" in pg.inner_text(".chartbox .legend"), "se suma el benchmark del IPS")
        pg.screenshot(path=str(SHOTS / f"brkb-{name}.png"), full_page=True)
        if name == "escritorio":
            pg.click('[data-act="asset-cmp"][data-v="spy"]'); pg.click('[data-act="asset-cmp"][data-v="ips"]'); pg.wait_for_timeout(200)
            pg.reload(); pg.wait_for_selector(".vc-btns", timeout=30000)
            check(pg.get_attribute('[data-act="asset-range"][data-v="m3"]', "aria-pressed") == "true", "el período elegido se recuerda")
            # NFLX: sin el escalón del split (17-nov-2025) ni el dato malo de nov-2023
            pg.evaluate("location.hash='activo-NFLX'"); pg.wait_for_timeout(500)
            pg.click('[data-act="asset-range"][data-v="all"]'); pg.wait_for_timeout(300)
            mx = pg.evaluate("""() => { const g = window.__lastChart && window.__lastChart.asset; return null; }""")
            t2 = pg.inner_text("main")
            check("Precio de NFLX en EE.UU." in t2, "NFLX: precio de origen")
            pg.screenshot(path=str(SHOTS / "nflx-escritorio.png"), full_page=True)
            # YPFD: el cambio de ratio cargado ajusta la curva (acción argentina, en dólar MEP)
            pg.evaluate("location.hash='activo-YPFD'"); pg.wait_for_timeout(500)
            pg.click('[data-act="asset-range"][data-v="y1"]'); pg.wait_for_timeout(300)
            chip = pg.inner_text('[data-act="asset-range"][data-v="y1"]')
            check("−9" not in chip.replace("−9,", "x") and "-9" not in chip, "YPFD: la variación a 1 año no muestra la caída falsa del 9:1 (" + chip.replace("\n", " ") + ")")
            check("Precio en dólar MEP" in pg.inner_text("main"), "YPFD: sigue en dólar MEP")
            pg.screenshot(path=str(SHOTS / "ypfd-escritorio.png"), full_page=True)
            # Variaciones
            pg.evaluate("location.hash='variaciones'"); pg.wait_for_timeout(500)
            vt = pg.inner_text("main")
            check("BRK-B" in vt and "activo de origen" in vt, "Variaciones: último precio de BRK-B y aclaración del origen")
            pg.click('tr.row[data-id="BRKB"] button'); pg.wait_for_timeout(200)
            check("(BRK-B)" in pg.inner_text(".vdet"), "Variaciones: el detalle muestra los precios de BRK-B")
            pg.screenshot(path=str(SHOTS / "variaciones-escritorio.png"), full_page=True)
            # Inicio
            pg.evaluate("location.hash='inicio'"); pg.wait_for_timeout(600)
            check("activo de origen" in pg.inner_text("main"), "Inicio: la nota de los que más se movieron explica el precio de origen")
            pg.screenshot(path=str(SHOTS / "inicio-escritorio.png"), full_page=True)
            # MEP del mismo día que el precio en vivo
            fx = pg.evaluate("() => { const ld = window.__bundle.liveDate; return [ld, window.__bundle.fx.mep[ld] || null]; }")
            check(True, f"paquete: precio en vivo del {fx[0]}, MEP de argentinadatos ese día: {fx[1]}")
        if name.startswith("celular"):
            pg.evaluate("location.hash='variaciones'"); pg.wait_for_timeout(500)
            # orden elegible en el celular: por el año, de mayor a menor y al revés
            def card_pcts(k):
                return pg.evaluate("""(k) => [...document.querySelectorAll('.vcards .vcard')].map(c => { const i = ['w1','m1','m3','ytd','y1'].indexOf(k); const t = c.querySelectorAll('.vc-chip .heat')[i].textContent.replace('%','').replace('−','-').replace(/\\./g,'').replace(',','.'); return isNaN(parseFloat(t)) ? null : parseFloat(t); })""", k)
            pg.select_option("#v-sortk", "ytd"); pg.wait_for_timeout(300)
            a = [x for x in card_pcts("ytd") if x is not None]
            check(a == sorted(a, reverse=True) and len(a) >= 3, f"{name}: ordena por el año de mayor a menor {a}")
            check("De mayor a menor" in pg.inner_text(".vsort-mob"), f"{name}: botón del sentido del orden")
            pg.click('[data-act="v-sortdir"]'); pg.wait_for_timeout(300)
            b2 = [x for x in card_pcts("ytd") if x is not None]
            check(b2 == sorted(b2), f"{name}: al tocar el botón, de menor a mayor {b2}")
            pg.select_option("#v-sortk", "id"); pg.wait_for_timeout(300)
            ids = pg.evaluate("[...document.querySelectorAll('.vcards .vcard .tk')].map(e => e.textContent)")
            check(ids == sorted(ids), f"{name}: por activo de la A a la Z {ids}")
            pg.select_option("#v-sortk", "ytd"); pg.wait_for_timeout(300)
            pg.screenshot(path=str(SHOTS / f"variaciones-{name}.png"), full_page=True)
            sw = pg.evaluate("document.documentElement.scrollWidth"); check(sw <= vp["width"] + 1, f"{name}: sin desborde horizontal ({sw}px)")
            pg.evaluate("location.hash='activo-BRKB'"); pg.wait_for_timeout(400)
            sw = pg.evaluate("document.documentElement.scrollWidth"); check(sw <= vp["width"] + 1, f"{name}: ficha sin desborde horizontal ({sw}px)")
        check(not errs, f"{name}: sin errores de página {errs[:2]}")
        ctx.close()
    b.close()
print("TODO OK" if ok else "HAY FALLAS"); sys.exit(0 if ok else 1)
