"""Etapa 9: unificar activos (sugerencias con un clic, editor, importación automática)."""
import json, pathlib
from playwright.sync_api import sync_playwright, expect

R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SHOTS = R / "test" / "shots9"; SHOTS.mkdir(exist_ok=True)
SEED = {
  "settings/main": {"brokers": ["IOL", "Balanz"], "schema": 1, "trackCash": False},
  "assets/KO": {"ticker": "KO", "name": "CEDEAR Coca-Cola", "type": "cedear", "priceCurrency": "ARS", "ratio": 5, "underlying": "KO"},
  "assets/KO.E": {"ticker": "KO.E", "name": "Coca-Cola (acción)", "type": "cedear", "priceCurrency": "USD_CABLE"},
  "assets/DIS": {"ticker": "DIS", "name": "CEDEAR Disney", "type": "cedear", "priceCurrency": "ARS", "ratio": 12, "underlying": "DIS"},
  "assets/DISN": {"ticker": "DISN", "name": "CEDEAR Disney", "type": "cedear", "priceCurrency": "USD_MEP", "ratio": 12, "underlying": "DIS"},
  "ops/a": {"seq": 1, "date": "2026-01-05", "type": "buy", "assetId": "KO", "broker": "Balanz", "qty": 50, "price": 12000, "currency": "ARS", "fxMep": 1000},
  "ops/b": {"seq": 2, "date": "2026-01-05", "type": "buy", "assetId": "KO.E", "broker": "IOL", "qty": 10, "price": 60, "currency": "USD_MEP"},
  "ops/c": {"seq": 3, "date": "2026-01-05", "type": "buy", "assetId": "DIS", "broker": "IOL", "qty": 2, "price": 100000, "currency": "ARS", "fxMep": 1000},
  "ops/d": {"seq": 4, "date": "2026-02-05", "type": "buy", "assetId": "DISN", "broker": "IOL", "qty": 3, "price": 100, "currency": "USD_MEP"},
  "fx/2026-02-05": {"mep": 1000, "ccl": 1000},
  "prices/KO/2026-02-05": {"p": 13000}, "prices/DIS/2026-02-05": {"p": 110000},
}
fails = []
def check(cond, msg):
    print(("  OK  " if cond else "  FALLA ") + msg)
    if not cond: fails.append(msg)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1360, "height": 1000}, locale="es-AR")
    ctx.add_init_script("window.__seed = " + json.dumps(SEED))
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL + "#activos"); expect(page.locator("h1")).to_have_text("Activos")
    panel = page.locator("#merge-panel")
    expect(panel).to_be_visible()
    t = panel.inner_text()
    check("KO.E" in t and "KO" in t and "1 de KO.E = 5 de KO" in t, "sugiere la acción de origen KO.E con su equivalencia 5")
    check("DISN" in t and "mismo subyacente" in t.lower(), "sugiere DISN → DIS")
    page.screenshot(path=str(SHOTS / "sugerencias.png"))
    # editor: al elegir destino propone la equivalencia
    panel.locator("button[data-act=open-asset-form][data-id='DISN']").click(); page.wait_for_timeout(300)
    sel = page.locator("#as-merge"); expect(sel).to_be_visible()
    check(sel.input_value() == "", "DISN todavía no está unificado en el editor")
    sel.select_option("DIS"); page.wait_for_timeout(200)
    check(page.locator("#as-mergek").input_value() in ("1", "1.0"), "al elegir el destino propone equivalencia 1 (mismo ratio)")
    page.locator("#as-merge").select_option(""); page.wait_for_timeout(200)
    check(page.locator("#as-mergek").count() == 0, "sin destino no pide equivalencia")
    page.screenshot(path=str(SHOTS / "editor.png"))
    page.locator("button[data-act=close-form]").click(); page.wait_for_timeout(200)
    panel.locator("button[data-act=merge-go][data-id='KO.E']").click()
    page.wait_for_timeout(400)
    check("se cuenta como KO" in page.locator("tr[data-id='KO.E']").inner_text(), "KO.E queda marcado 'se cuenta como KO ×5'")
    check("KO.E" not in page.locator("#merge-panel").inner_text() if page.locator("#merge-panel").count() else True, "la sugerencia desaparece")
    panel.locator("button[data-act=merge-go][data-id='DISN']").click() if page.locator("#merge-panel button[data-id='DISN']").count() else None
    page.wait_for_timeout(400)
    # cartera: una sola posición KO con 100 y DIS con 5
    page.goto(URL + "#cartera"); page.wait_for_timeout(500)
    body = page.locator("main").inner_text()
    check("KO.E" not in body, "en la cartera ya no aparece KO.E como posición")
    # ficha de KO muestra las operaciones de ambos
    page.goto(URL + "#activos"); page.locator("tr[data-id='KO']").click(); page.wait_for_timeout(400)
    ficha = page.locator("main").inner_text()
    check("KO.E" in ficha, "la ficha de KO lista también la operación comprada como KO.E")
    b.close()
print("ERRORES JS:", errors)
check(not errors, "sin errores de consola")
print("FALLAS:", len(fails))
raise SystemExit(1 if fails else 0)
