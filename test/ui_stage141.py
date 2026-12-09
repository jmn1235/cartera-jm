"""Etapa 14.1: conciliar e importar desde una página guardada (.mhtml / .html) y columna "Anual simple" en Posiciones.
Datos inventados. Opcional: python3 test/ui_stage141.py <bundle.json> <tenencia_real.mhtml> lee además un archivo real (no se guarda nada)."""
import json, sys, pathlib, quopri
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
BUNDLE = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/cartera-datos/data/bundle.json"
REAL = sys.argv[2] if len(sys.argv) > 2 else None
SHOTS = R / "test" / "shots14"; SHOTS.mkdir(exist_ok=True)
B = json.load(open(BUNDLE)); mep = B["fx"]["mep"]
def near(ser, d): ks = sorted(k for k in ser if k <= d); return ser[ks[-1]]
seed = {
    "settings/main": {"brokers": ["IOL", "Balanz"]},
    "assets/GGAL": {"ticker": "GGAL", "name": "Grupo Galicia", "type": "accion_ar", "priceCurrency": "ARS", "lynch": "Cíclicas", "block": "Acciones-EM"},
    "assets/GD35": {"ticker": "GD35", "name": "Bonar 2035", "type": "bono", "priceCurrency": "ARS", "block": "Bonos"},
    "assets/AAPL": {"ticker": "AAPL", "name": "CEDEAR Apple", "type": "cedear", "priceCurrency": "ARS", "ratio": 20, "lynch": "Estables", "block": "Acciones-Desarrolladas"},
}
def op(i, d, a, q, p, broker="Balanz", cur="ARS"):
    return {"seq": i, "date": d, "type": "buy", "assetId": a, "broker": broker, "qty": q, "price": p, "currency": cur, "source": "manual", "fxMep": near(mep, d), "fees": 0}
for o in [op(1, "2026-03-02", "GGAL", 150, near(B["hist"]["GGAL"], "2026-03-02")), op(2, "2026-06-01", "GD35", 1000, near(B["hist"]["GD35"], "2026-06-01")),
          op(3, "2026-02-02", "AAPL", 30, near(B["hist"]["AAPL"], "2026-02-02")), op(4, "2026-09-01", "AAPL", 10, near(B["hist"]["AAPL"], "2026-09-01"))]:
    seed["ops/o%d" % o["seq"]] = o
PAGE = """<!DOCTYPE html><html><head><meta charset="utf-8"><title>Mi cartera</title></head><body><div>Menú</div>
<table><tr><th>Ticker</th><th>Descripción</th><th>Nominales</th><th>Garantías</th><th>Precio</th><th>Fecha</th><th>% de T.</th><th>PPC</th><th>V. Actual</th><th>V. Inicial</th></tr>
<tr><td colspan="10">Pesos</td></tr>
<tr><td>GGAL</td><td>GRUPO FINANCIERO GALICIA</td><td>150</td><td>-</td><td>u$s 3</td><td>07/12/2026</td><td>1%</td><td>3</td><td>u$s 450</td><td>u$s 400</td></tr>
<tr><td>GD35</td><td>BONOS REP. ARG.</td><td>900</td><td>-</td><td>u$s 0,67</td><td>07/12/2026</td><td>1%</td><td>0,8</td><td>u$s 603</td><td>u$s 720</td></tr>
<tr><td>AAPL</td><td>CEDEAR APPLE INC.</td><td>40</td><td>-</td><td>u$s 18,3</td><td>07/12/2026</td><td>1%</td><td>16</td><td>u$s 733</td><td>u$s 640</td></tr>
<tr><td>FFF</td><td>Fondo Renta Mixta</td><td>88.38</td><td>-</td><td>u$s 0,45</td><td>04/12/2026</td><td>0,1%</td><td>0,25</td><td>u$s 40</td><td>u$s 22</td></tr></table></body></html>"""
BND = "----MultipartBoundary--prueba----"
MHT = ("From: <Saved by Blink>\r\nSubject: Balanz\r\nMIME-Version: 1.0\r\nContent-Type: multipart/related;\r\n\ttype=\"text/html\";\r\n\tboundary=\"%s\"\r\n\r\n\r\n--%s\r\nContent-Type: text/html\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n" % (BND, BND)).encode() + quopri.encodestring(PAGE.encode("utf-8")) + ("\r\n--%s--\r\n" % BND).encode()
OPS_PAGE = """<html><body><table><tr><td>Inicio</td></tr></table><table><tr><th>Fecha</th><th>Tipo de operación</th><th>Ticker</th><th>Cantidad</th><th>Precio</th><th>Importe</th><th>Moneda</th></tr>
<tr><td>02/12/2026</td><td>Compra</td><td>AAPL</td><td>5</td><td>18.000,00</td><td>90.000,00</td><td>Pesos</td></tr></table></body></html>"""
ok = True
def check(c, msg):
    global ok
    print(("OK  " if c else "MAL ") + msg); ok = ok and c
INIT = "window.__seed=" + json.dumps(seed) + ";window.__bundle=" + json.dumps(B) + ";"
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, vp, scheme in [("escritorio", {"width": 1360, "height": 1000}, "light"), ("celular", {"width": 390, "height": 844}, "dark")]:
        ctx = b.new_context(viewport=vp, color_scheme=scheme, locale="es-AR"); ctx.add_init_script(INIT)
        pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URL + "#cartera"); pg.wait_for_timeout(1500)
        if name == "escritorio":
            pg.wait_for_timeout(300)
            check("Anual\nsimple" in pg.inner_text("main") or "Anual simple" in pg.inner_text("main"), "Posiciones: columna Anual simple")
            pg.click('th[data-k="tna"]'); pg.wait_for_timeout(200)
            check(pg.get_attribute('th[data-k="tna"]', "aria-sort") in ("ascending", "descending"), "se ordena por Anual simple")
            pg.screenshot(path=str(SHOTS / "posiciones-escritorio.png"), full_page=True)
        else:
            pg.wait_for_timeout(300)
            check("anual simple" in pg.inner_text("main"), "celular: anual simple en la tarjeta")
            pg.screenshot(path=str(SHOTS / "posiciones-celular.png"), full_page=True)
        pg.evaluate("location.hash='conciliar'"); pg.wait_for_timeout(600)
        pg.set_input_files('[data-rec-file="Balanz"]', files=[{"name": "Balanz.mhtml", "mimeType": "multipart/related", "buffer": MHT}])
        pg.wait_for_function("document.querySelector('main').innerText.includes('Leído: Balanz.mhtml')", timeout=15000)
        t = pg.inner_text("main")
        check("activos comparados" in t, "Conciliar: compara la tenencia leída del .mhtml")
        check("Diferencia 100" in t, "Conciliar: marca la diferencia de GD35 (1.000 en la app, 900 en el broker)")
        check("FFF" in t, "Conciliar: el fondo queda aparte (no está en el catálogo)")
        v = pg.input_value('[data-rec-usd="Balanz"]')
        check(v.replace(".", "").startswith("1786"), f"Conciliar: valor del broker sumado sin el fondo ({v})")
        pg.screenshot(path=str(SHOTS / f"conciliar-{name}.png"), full_page=True)
        if name == "escritorio":
            pg.evaluate("location.hash='importar'"); pg.wait_for_timeout(600)
            pg.set_input_files("#imp-file", files=[{"name": "operaciones.html", "mimeType": "text/html", "buffer": OPS_PAGE.encode("utf-8")}])
            pg.wait_for_timeout(1200)
            t2 = pg.inner_text("main")
            check("AAPL" in t2 and ("02/12/2026" in t2 or "2026-12-02" in t2), "Importar: lee una página de operaciones guardada")
            pg.screenshot(path=str(SHOTS / "importar-html.png"), full_page=True)
            if REAL:  # archivo real del usuario, solo para leer (no se guarda nada)
                pg.evaluate("location.hash='conciliar'"); pg.wait_for_timeout(600)
                pg.set_input_files('[data-rec-file="Balanz"]', REAL); pg.wait_for_timeout(2500)
                print("   archivo real:", pg.evaluate("document.querySelectorAll('.tw table tbody tr').length"), "filas comparadas")
        check(not errs, f"{name}: sin errores de página {errs[:2]}")
        ctx.close()
    b.close()
print("TODO OK" if ok else "HAY FALLAS"); sys.exit(0 if ok else 1)
