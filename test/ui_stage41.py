"""Etapa 4.1: historial del dólar (cobertura y completar), duplicados al importar y en el formulario, vista sin imágenes."""
import json, pathlib, sys
from playwright.sync_api import sync_playwright, expect

R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SHOTS = R / "test" / "shots41"; SHOTS.mkdir(exist_ok=True)
SEED = json.load(open(R / "test" / "fixtures" / "seed_etapa3.json"))
SEED["fx/y2026"]["series"].update({"2026-02-10": {"mep": 1439.1, "ccl": 1473.8, "src": "argentinadatos"}, "2026-02-12": {"mep": 1440.0, "ccl": 1475.0, "src": "argentinadatos"}})
SEED["fx/y2025"]["series"]["2025-09-01"] = {"mep": 1350, "ccl": 1380, "src": "argentinadatos"}
SEED["ops/o5"] = {"date": "2026-02-10", "type": "buy", "assetId": "SPY", "broker": "IOL", "qty": 2, "price": 17500, "currency": "ARS", "fxMep": 1439.1, "fees": 0, "seq": 5, "note": "Boleto 123"}
PNG = str(R / "test" / "fixtures" / "tenencias.png")
CSV = SHOTS / "extracto_dup.csv"
CSV.write_text("Fecha Concertación;Tipo de Operación;Símbolo;Cantidad;Precio;Importe;Comisión;Moneda\n"
               "01/09/2025;Compra;NVDA;5;11.000,00;;;Pesos\n"          # ya incluida en el saldo inicial del 01/09/2025
               "15/03/2024;Compra;KO;10;2.000,00;;;Pesos\n"            # boleto viejo: necesita el MEP de 2024
               "10/02/2026;Compra;SPY;2;17.500,00;;;Pesos\n"           # igual a la cargada
               "12/02/2026;Compra;SPY;2;;-35.035,00;35,00;Pesos\n"     # misma compra con fecha de liquidación
               "20/03/2024;Compra;KO;10;2.050,00;;;Pesos\n"
               "20/03/2024;Compra;KO;10;2.050,00;;;Pesos\n", encoding="utf-8")  # repetida en el archivo
fails = []
def check(cond, msg):
    print(("  OK  " if cond else "  FALLA ") + msg)
    if not cond: fails.append(msg)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1360, "height": 900}, locale="es-AR")
    ctx.add_init_script("window.__seed = " + json.dumps(SEED))
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL); expect(page.locator(".hero")).to_be_visible()

    # --- Importar: MEP viejo y duplicados ---
    page.locator('.side [data-nav="operaciones"]').click()
    page.get_by_role("button", name="Importar extracto").click()
    page.locator("#imp-file").set_input_files(str(CSV))
    expect(page.get_by_text("2 · Columnas")).to_be_visible()
    summ = lambda: page.locator("section.panel").nth(2).locator(".sec-title small").inner_text()
    s0 = summ(); print("   antes del dólar:", s0)
    check("2 posibles duplicadas" in s0 and "3 con problemas" in s0 and "1 ya cargadas" in s0, "antes de buscar el dólar: 2 posibles duplicadas, 3 sin MEP de 2024, 1 ya cargada")
    tbl = page.locator("section.panel").nth(2).locator("table").last.inner_text()
    check("Falta el dólar MEP del 15/03/2024" in tbl, "boleto de 2024: pide el MEP de esa fecha")
    check("saldo inicial de NVDA en IOL al 01/09/2025" in tbl, "compra ya incluida en un saldo inicial: avisa")
    check("Parece la misma operación que la del 10/02/2026" in tbl and "2 día" in tbl, "misma compra con fecha de liquidación: avisa")
    check("Ya está cargada" in tbl, "igual a una cargada: 'Ya está cargada'")
    page.locator('[data-act="imp-fx"]').click()
    calls = page.evaluate("window.__mcpCalls"); jd = page.evaluate(f"window.__db['{json.loads(calls[-1]['input']['text'])['job']}']")
    check(jd["type"] == "fx" and jd["dates"] == ["2024-03-15", "2024-03-20"], f"pide al Actualizador el dólar de 2024 ({jd['dates']})")
    page.wait_for_timeout(1300)
    s1 = summ(); print("   después:", s1)
    check(s1.startswith("2 listas · 3 posibles duplicadas · 0 con problemas · 1 ya cargadas"), "con el dólar: 2 listas y 3 posibles duplicadas (incluida la repetida en el archivo)")
    tbl = page.locator("section.panel").nth(2).locator("table").last.inner_text()
    check("Igual o casi igual a la fila 6 de este mismo archivo" in tbl, "repetida en el mismo archivo: avisa con el número de fila")
    check(page.locator(".pill.warn", has_text="¿Duplicada?").count() == 3 and page.locator(".alert.warn", has_text="parecen ya cargadas").count() == 1, "pastillas '¿Duplicada?' y aviso arriba")
    boxes = page.locator("section.panel").nth(2).locator("input[data-imp-row]")
    states = [(boxes.nth(i).is_checked(), boxes.nth(i).is_enabled()) for i in range(boxes.count())]
    check(states == [(False, True), (True, True), (False, False), (False, True), (True, True), (False, True)], f"posibles duplicadas sin tildar pero tildables ({states})")
    page.screenshot(path=str(SHOTS / "01_importar_duplicados.png"), full_page=True)
    boxes.nth(3).check(); expect(page.get_by_role("button", name="Importar 3 operaciones")).to_be_visible()
    page.locator("section.panel").nth(2).locator("input[data-imp-row]").nth(3).uncheck()
    page.get_by_role("button", name="Importar 2 operaciones").click()
    expect(page.locator(".toast").last).to_contain_text("2 operaciones importadas", timeout=8000)
    ko = page.evaluate("Object.values(window.__db).filter(v=>v && v.assetId==='KO' && v.type==='buy').map(v=>[v.date,v.fxMep])")
    check(sorted(ko) == [["2024-03-15", 1500], ["2024-03-20", 1500]], f"compras de 2024 guardadas con el MEP de su fecha ({ko})")
    # reimportar: todo detectado
    page.locator('.side [data-nav="operaciones"]').click(); page.get_by_role("button", name="Importar extracto").click()
    page.locator("#imp-file").set_input_files(str(CSV)); expect(page.get_by_text("2 · Columnas")).to_be_visible()
    s2 = summ(); print("   reimportar:", s2)
    check(s2.startswith("0 listas · 2 posibles duplicadas") and "4 ya cargadas" in s2, "reimportar el mismo archivo no deja nada para importar")

    # --- Formulario: aviso de casi duplicado ---
    page.locator('.side [data-nav="operaciones"]').click(); page.locator('main [data-act="new-op"]').first.click()
    page.locator("#fo-asset").fill("SPY"); page.locator("#fo-date").fill("2026-02-11")
    page.locator("#fo-qty").fill("2"); page.locator("#fo-price").fill("17.520"); page.locator("#fo-mep").fill("1439")
    page.wait_for_timeout(150)
    check("Parece la misma operación que la del 10/02/2026" in page.locator(".qcbox").inner_text(), "formulario: avisa que parece la del 10/02 (Boleto 123)")
    page.keyboard.press("Escape")

    # --- Precios: historial del dólar ---
    page.locator('.side [data-nav="cartera"]').click(); page.locator('.subtabs [data-nav="precios"]').click()
    cov = page.locator(".fxcov").inner_text(); print("   cobertura:", cov.replace("\n", " | "))
    check("faltan" in cov and "01/01/2024" in cov, "muestra cuántos días hábiles faltan desde el 01/01/2024")
    page.screenshot(path=str(SHOTS / "02_precios_historial.png"), full_page=True)
    page.locator("#fx-from").fill("2026-09-01"); page.locator("#fx-from").dispatch_event("change"); page.wait_for_timeout(100)
    n_missing = int(page.locator(".fxcov b.dn").inner_text().split()[1])
    page.locator('[data-act="fx-fill"]').click()
    calls = page.evaluate("window.__mcpCalls"); jd = page.evaluate(f"window.__db['{json.loads(calls[-1]['input']['text'])['job']}']")
    check(jd["type"] == "fx" and len(jd["dates"]) == n_missing and jd["dates"][0] >= "2026-09-01" and all(d not in SEED["fx/y2026"]["series"] for d in jd["dates"]), f"pide solo los {n_missing} días hábiles que faltan desde el 01/09")
    page.wait_for_timeout(1300)
    check("completo" in page.locator(".fxcov").inner_text(), "al llegar el dólar queda 'completo'")

    # --- vista sin imágenes ---
    c2 = b.new_context(viewport={"width": 1280, "height": 900}, locale="es-AR")
    c2.add_init_script("window.__noImages = true; window.__seed = " + json.dumps(SEED))
    p2 = c2.new_page(); p2.on("pageerror", lambda e: errors.append(str(e)))
    p2.goto(URL + "#importar"); p2.wait_for_timeout(400)
    p2.locator('[data-act="imp-mode"][data-v="ai"]').click()
    check("no permite enviar imágenes" in p2.locator(".dropzone").inner_text(), "vista sin imágenes: lo explica y sugiere qué hacer")
    p2.locator("#ai-file").set_input_files(PNG); p2.wait_for_timeout(150)
    check("Recargá la página" in p2.locator(".toast").last.inner_text(), "al subir una captura: mensaje claro (no es por créditos)")
    c2.close()

    # --- celular ---
    c3 = b.new_context(viewport={"width": 390, "height": 844}, locale="es-AR", device_scale_factor=2)
    c3.add_init_script("window.__seed = " + json.dumps(page.evaluate("window.__db")))
    p3 = c3.new_page(); p3.on("pageerror", lambda e: errors.append(str(e)))
    p3.goto(URL + "#precios"); p3.wait_for_timeout(400)
    sw = p3.evaluate("document.documentElement.scrollWidth"); cw = p3.evaluate("document.documentElement.clientWidth")
    check(sw <= cw + 1, f"celular, Precios: sin scroll horizontal ({sw}/{cw})")
    p3.screenshot(path=str(SHOTS / "03_cel_precios.png"), full_page=True)
    p3.goto(URL + "#importar"); p3.wait_for_timeout(300); p3.locator("#imp-file").set_input_files(str(CSV)); p3.wait_for_timeout(300)
    sw = p3.evaluate("document.documentElement.scrollWidth"); cw = p3.evaluate("document.documentElement.clientWidth")
    check(sw <= cw + 1, f"celular, Importar con duplicados: sin scroll horizontal ({sw}/{cw})")
    p3.screenshot(path=str(SHOTS / "04_cel_importar.png"), full_page=True)
    c3.close()

    check(not errors, "sin errores de consola" + ("" if not errors else ": " + " | ".join(errors[:5])))
    b.close()

print("\nRESULTADO:", "TODO OK" if not fails else f"{len(fails)} FALLAS")
for f in fails: print(" -", f)
sys.exit(1 if fails else 0)
