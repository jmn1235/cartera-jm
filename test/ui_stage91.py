"""Etapa 11: Evolución diaria con S&P 500 y benchmark del IPS a igual flujo, rangos, tooltip; navegación con subpestañas."""
import json, pathlib
from playwright.sync_api import sync_playwright, expect

R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SHOTS = R / "test" / "shots9"; SHOTS.mkdir(exist_ok=True)
SEED = json.load(open(R / "test" / "fixtures" / "seed_etapa3.json"))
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
    page.goto(URL + "#evolucion"); expect(page.locator("h1")).to_have_text("Evolución")
    expect(page.locator(".evo-svg")).to_be_visible()
    leg = page.locator(".evo-box .legend").inner_text()
    check("Tu cartera" in leg and "Plata puesta" in leg, "leyenda con cartera y plata puesta (benchmarks si hay datos desde la primera compra)")
    check(page.locator(".evo-svg path").count() >= 5, "líneas dibujadas")
    for k in ["m1", "m3", "ytd", "y1", "all"]:
        page.locator(f'[data-act="evo-range"][data-v="{k}"]').click(); page.wait_for_timeout(150)
        check(page.locator(".evo-svg").count() == 1, f"rango {k} dibuja el gráfico")
    bx = page.locator(".evo-svg").bounding_box(); page.mouse.move(bx["x"] + bx["width"] * 0.7, bx["y"] + bx["height"] * 0.5); page.wait_for_timeout(200)
    check(page.locator("#evo-tip").is_visible() and "Tu cartera" in page.locator("#evo-tip").inner_text(), "tooltip al pasar el mouse")
    page.screenshot(path=str(SHOTS / "evolucion11.png"), full_page=True)
    # navegación: Cartera con subpestañas, un solo botón de actualizar, sin botón grande de operación
    page.locator('.side [data-nav="cartera"]').click()
    tabs = page.locator(".subtabs").inner_text()
    check("Posiciones" in tabs and "Variaciones" in tabs and "Activos" in tabs and "Precios" in tabs, "Cartera tiene subpestañas Posiciones, Variaciones, Activos y Precios")
    page.locator('.subtabs [data-nav="variaciones"]').click()
    check(page.locator('.side [data-nav="cartera"]').get_attribute("aria-current") == "page", "el menú marca Cartera dentro de la subpestaña")
    check(page.locator('main [data-act="update-prices"]').count() == 0 and page.locator('.side [data-act="update-prices"]').count() == 1, "un solo botón de actualizar (en la barra lateral)")
    check(page.locator(".btn-new, .fab").count() == 0, "sin botón grande de nueva operación")
    page.locator('.side [data-nav="operaciones"]').click()
    check("Importar extracto" in page.locator(".subtabs").inner_text() and page.locator('main [data-act="new-op"]').count() >= 1, "Operaciones: libro + importar, y nueva operación ahí")
    b.close()
print("ERRORES JS:", errors)
check(not errors, "sin errores de consola")
print("FALLAS:", len(fails)); raise SystemExit(1 if fails else 0)
