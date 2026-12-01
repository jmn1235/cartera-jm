"""Etapa 8: importar con descripciones largas (ticker de origen + nombre), comisión en pesos sobre operaciones en dólares, migración de ids largos."""
import json, pathlib
from playwright.sync_api import sync_playwright, expect

R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SHOTS = R / "test" / "shots8"; SHOTS.mkdir(exist_ok=True)
SEED = json.load(open(R / "test" / "fixtures" / "seed_etapa3.json"))
# activo y operaciones cargadas antes con la descripción como ticker (una con id sin limpiar, que "no existía")
SEED["assets/CEDEARMICROSOFTCORP."] = {"ticker": "CEDEARMICROSOFTCORP.", "type": "cedear", "priceCurrency": "ARS"}
SEED["ops/m1"] = {"seq": 10, "date": "2026-09-01", "type": "buy", "assetId": "CEDEAR MICROSOFT CORP.", "broker": "IOL", "qty": 2, "price": 400, "currency": "USD_MEP", "source": "import"}
SEED["ops/m2"] = {"seq": 11, "date": "2026-09-02", "type": "buy", "assetId": "CEDEARMICROSOFTCORP.", "broker": "IOL", "qty": 1, "price": 410, "currency": "USD_MEP", "source": "import"}
fails = []
def check(cond, msg):
    print(("  OK  " if cond else "  FALLA ") + msg)
    if not cond: fails.append(msg)

CSV = """Fecha;Operación;Símbolo;Cantidad;Precio;Importe;Comisión;Moneda
01/10/2026;Compra;CEDEAR APPLE INC.;10;200;2000;15487;USD
01/10/2026;Compra;CEDEARVANECKGOLDMINERSETF/USA;5;50;250;7743,5;USD
01/10/2026;Compra;CEDEAR EMPRESA RARA S.A.;1;10;10;154,87;USD
"""

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1360, "height": 1000}, locale="es-AR")
    ctx.add_init_script("window.__seed = " + json.dumps(SEED))
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL + "#importar"); expect(page.locator("h1")).to_have_text("Importar")
    page.locator("summary", has_text="pegá").first.click()
    page.locator("#imp-paste").fill(CSV)
    page.get_by_role("button", name="Leer lo pegado").click()
    expect(page.get_by_text("3 · Revisar e importar")).to_be_visible()
    check(page.locator("#imp-fee").input_value() == "ars", "comisión en dólares: por defecto viene en pesos")
    tbl = page.locator("section.panel").nth(2).inner_text()
    check("Comisión de $ 15.487 pasada a US$ 10" in tbl, "avisa la conversión de la comisión con el MEP de la fecha")
    check("recorte" not in tbl and "no existe" not in tbl and "catálogo" not in page.locator(".newasset .err").all_inner_texts().__str__(), "sin errores de catálogo")
    check(page.locator('[data-sym-id="CEDEARAPPLEINC."]').input_value() == "AAPL", "Apple: ticker de origen AAPL")
    check(page.locator('[data-sym-name="CEDEARAPPLEINC."]').input_value() == "CEDEAR Apple Inc.", "Apple: nombre completo en la descripción")
    check(page.locator('[data-sym-id="CEDEARVANECKGOLDMINERSETFUSA"]').input_value() == "GDX", "ETF con '/' en el nombre: ticker GDX")
    check("Falta el ticker de origen" in tbl, "el que no se pudo deducir pide ticker")
    summ = page.locator("section.panel").nth(2).locator(".sec-title small").inner_text()
    check(summ.startswith("2 listas · 1 con problemas"), f"2 listas y 1 sin ticker ({summ})")
    page.screenshot(path=str(SHOTS / "01_importar.png"), full_page=True)
    page.locator('[data-sym-id="CEDEAREMPRESARARAS.A."]').fill("rara")
    page.locator('[data-sym-name="CEDEAREMPRESARARAS.A."]').focus()
    page.wait_for_timeout(150)
    summ = page.locator("section.panel").nth(2).locator(".sec-title small").inner_text()
    check(summ.startswith("3 listas"), f"al completar el ticker queda lista ({summ})")
    page.get_by_role("button", name="Importar 3 operaciones").click()
    expect(page.locator(".toast").last).to_contain_text("3 operaciones importadas", timeout=8000)
    db = lambda: page.evaluate("window.__db")
    d = db()
    check(d["assets/AAPL"]["name"] == "CEDEAR Apple Inc." and d["assets/AAPL"]["type"] == "cedear", "se crea AAPL con su nombre")
    check("assets/GDX" in d and "assets/RARA" in d, "se crean GDX y RARA")
    ops = [v for k, v in d.items() if k.startswith("ops/") and v.get("note", "").startswith("Importado de")]
    apple = [o for o in ops if o["assetId"] == "AAPL"][0]
    check(abs(apple["fees"] - 10) < 1e-6 and apple["feeArs"] == 15487, f"comisión de Apple: US$ {apple['fees']} (de $ {apple['feeArs']})")
    check(all(o["assetId"] in {k[7:] for k in d if k.startswith("assets/")} for o in ops), "ninguna operación apunta a un activo inexistente")
    sm = d["settings/main"]["symbolMap"]
    check(sm["CEDEARAPPLEINC."]["id"] == "AAPL", "se recuerda descripción → ticker")
    # segunda importación de la misma descripción: ya sabe el ticker
    page.goto(URL + "#importar")
    page.locator("summary", has_text="pegá").first.click()
    page.locator("#imp-paste").fill(CSV.replace("01/10/2026;Compra;CEDEARVANECK", "01/10/2026;Venta;CEDEARVANECK").replace("5;50;250;7743,5", "1;50;50;100"))
    page.get_by_role("button", name="Leer lo pegado").click()
    expect(page.get_by_text("3 · Revisar e importar")).to_be_visible()
    check(page.locator('[data-sym-id="CEDEAREMPRESARARAS.A."]').input_value() == "RARA", "recuerda el ticker corregido la vez anterior")

    # --- migración de ids largos ---
    page.goto(URL + "#ajustes"); expect(page.locator("h1")).to_have_text("Ajustes")
    panel = page.locator("section", has=page.get_by_role("heading", name="Ordenar activos con nombre largo"))
    check(panel.count() >= 1, "Ajustes ofrece ordenar los activos con nombre largo")
    check(panel.locator('[data-mig-id]').count() >= 1, "lista los activos a migrar")
    inp = panel.locator('[data-mig-id="CEDEARMICROSOFTCORP."]')
    check(inp.input_value() == "MSFT", "propone MSFT")
    check("2 operaciones" in panel.inner_text(), "la vista previa dice cuántas operaciones se mueven (incluida la del id sin limpiar)")
    page.screenshot(path=str(SHOTS / "02_migracion.png"), full_page=True)
    panel.get_by_role("button", name="Aplicar").click()
    expect(page.locator(".toast").last).to_contain_text("ordenado", timeout=8000)
    d = db()
    check(d.get("assets/MSFT", {}).get("name") == "CEDEAR Microsoft Corp." and "assets/CEDEARMICROSOFTCORP." not in d, "MSFT creado con nombre; el viejo se borra")
    check(d["ops/m1"]["assetId"] == "MSFT" and d["ops/m2"]["assetId"] == "MSFT", "las dos operaciones pasan a MSFT")
    check(panel.count() == 0 or page.locator('[data-mig-id="CEDEARMICROSOFTCORP."]').count() == 0, "el panel ya no lista el activo")

    # --- Balanz: columnas Ticker y Símbolo + comisión en pesos ---
    CSV2 = """Fecha;Tipo de Operación;Ticker;Símbolo;Cantidad;Precio;Importe;Comisión;Moneda
01/10/2026;Compra;RIO;CEDEAR RIO TINTO PLC;58;7,42;430,36;4105,17;USD
01/10/2026;Compra;SONY;CEDEAR SONY;3;20;60;154,87;USD
"""
    page.goto(URL + "#importar")
    page.locator("summary", has_text="pegá").first.click(); page.locator("#imp-paste").fill(CSV2)
    page.get_by_role("button", name="Leer lo pegado").click()
    expect(page.get_by_text("3 · Revisar e importar")).to_be_visible()
    check(page.locator("#imp-col-ticker option:checked").inner_text() == "Ticker" and page.locator("#imp-col-desc option:checked").inner_text() == "Símbolo", "Ticker como activo y Símbolo como nombre")
    check(page.locator('[data-sym-id="RIO"]').input_value() == "RIO" and page.locator('[data-sym-name="RIO"]').input_value() == "CEDEAR Rio Tinto PLC", "RIO: ticker del archivo y nombre de la descripción")
    t2 = page.locator("section.panel").nth(2).inner_text()
    check("Comisión de $ 4.105,17 pasada a US$ 2,6" in t2.replace("\xa0", " "), "comisión de Rio Tinto: pesos pasados a dólares (no US$ 4.105)")
    page.get_by_role("button", name="Importar 2 operaciones").click()
    expect(page.locator(".toast").last).to_contain_text("2 operaciones importadas", timeout=8000)
    d = page.evaluate("window.__db")
    rio = [v for k, v in d.items() if k.startswith("ops/") and v.get("assetId") == "RIO"][0]
    check(rio["fees"] < 3 and "assets/RIO" in d and d["assets/RIO"]["name"] == "CEDEAR Rio Tinto PLC", f"RIO guardada con comisión US$ {rio['fees']:.2f} y nombre")

    # --- borrar todas las operaciones: dos confirmaciones ---
    page.goto(URL + "#ajustes"); expect(page.locator("h1")).to_have_text("Ajustes")
    n0 = len([k for k in page.evaluate("window.__db") if k.startswith("ops/")])
    page.get_by_role("button", name=f"Borrar las {n0} operaciones…").click()
    expect(page.get_by_text("Primera confirmación")).to_be_visible()
    check(len([k for k in page.evaluate("window.__db") if k.startswith("ops/")]) == n0, "tras el primer clic no se borró nada")
    page.get_by_role("button", name="Cancelar").click()
    check(page.get_by_text("Primera confirmación").count() == 0, "cancelar vuelve atrás")
    page.get_by_role("button", name=f"Borrar las {n0} operaciones…").click()
    page.get_by_role("button", name="Sí, seguir").click()
    expect(page.get_by_text("Última confirmación")).to_be_visible()
    check(len([k for k in page.evaluate("window.__db") if k.startswith("ops/")]) == n0, "tras la primera confirmación tampoco se borró nada")
    page.get_by_role("button", name="Borrar definitivamente").click()
    expect(page.locator(".toast").last).to_contain_text("operaciones borradas", timeout=8000)
    d = page.evaluate("window.__db")
    check(not [k for k in d if k.startswith("ops/")], "después de la segunda confirmación no quedan operaciones")
    check("assets/AAPL" in d, "los activos se conservan")

    # --- sin efectivo ---
    ctx2 = b.new_context(viewport={"width": 1360, "height": 900}, locale="es-AR")
    ctx2.add_init_script("window.__seed = " + json.dumps(SEED))
    page = ctx2.new_page()
    page.goto(URL + "#inicio"); expect(page.locator(".hero")).to_be_visible()
    check("Efectivo" not in page.locator(".hero").inner_text(), "Inicio: no muestra efectivo")
    page.goto(URL + "#cartera"); page.wait_for_timeout(300)
    check(page.locator("tr.cashrow").count() == 0 and page.locator(".alerts").get_by_text("Efectivo negativo").count() == 0, "Cartera: sin fila ni alerta de efectivo")
    page.locator('.side [data-nav="operaciones"]').click(); page.locator('main [data-act="new-op"]').first.click()
    expect(page.locator("#fo-title")).to_be_visible()
    check(page.locator('[data-act="fo-type"][data-v="deposit"]').count() == 0 and page.locator('[data-act="fo-type"][data-v="buy"]').count() == 1, "formulario: sin depósito ni retiro")
    page.keyboard.press("Escape")
    check(not errors, f"sin errores de consola {errors[:3]}")
    b.close()
print("\nFALLAS:" if fails else "\nTODO OK", len(fails)); raise SystemExit(1 if fails else 0)
