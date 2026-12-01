"""Etapa 7: programación del Actualizador desde la app (y, más abajo, guía, accesibilidad y rendimiento)."""
import json, pathlib, sys, re
from playwright.sync_api import sync_playwright, expect

R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SHOTS = R / "test" / "shots7"; SHOTS.mkdir(exist_ok=True)
SEED = json.load(open(R / "test" / "fixtures" / "seed_etapa3.json"))
SEED["config/worker"]["schedTriggerId"] = "trig_sched_test"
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
    page.goto(URL + "#ajustes"); expect(page.locator("h1")).to_have_text("Ajustes")

    # --- Programación ---
    panel = page.locator("section", has=page.locator("#sch-h"))
    check("Ahora: Desactivada" in panel.inner_text() and page.locator("#sch-time").count() == 0, "arranca desactivada y sin hora")
    page.locator("#sch-mode").select_option("weekdays")
    expect(page.locator("#sch-time")).to_be_visible()
    check(page.locator("#sch-time").input_value() == "18:25", "hora sugerida 18:25")
    page.locator("#sch-time").fill("25:00"); page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("hora no es válida")
    check(not [c for c in page.evaluate("window.__mcpCalls") if c["tool"] == "update_trigger"], "hora inválida: no se llama a la tarea")
    page.locator("#sch-time").fill("18:40"); page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Programado: días hábiles")
    call = [c for c in page.evaluate("window.__mcpCalls") if c["tool"] == "update_trigger"][-1]
    check(call["input"] == {"trigger_id": "trig_sched_test", "cron_expression": "CRON_TZ=America/Argentina/Buenos_Aires 40 18 * * 1-5", "enabled": True}, f"programa la tarea con cron en hora de Buenos Aires ({call['input']})")
    page.wait_for_timeout(200)
    sc = page.evaluate("window.__db['config/worker'].schedule")
    check(sc["mode"] == "weekdays" and sc["time"] == "18:40" and sc.get("nextRunAt") == "2026-10-12T21:25:00Z", "guarda la programación con la próxima corrida")
    aj = page.evaluate("window.__db['config/autoJob']")
    check(aj and sorted(i["id"] for i in aj["items"]) == ["GD35D", "GGAL", "NVDA", "SPY"] and all("need" not in i for i in aj["items"]), "guarda la plantilla del pedido con las posiciones actuales")
    check("Ahora: Días hábiles (lunes a viernes) a las 18:40 · próxima corrida" in panel.inner_text(), "muestra la frecuencia y la próxima corrida")
    check(page.locator("#sch-mode").input_value() == "weekdays" and page.locator("#sch-time").input_value() == "18:40", "el formulario queda con lo guardado")
    page.screenshot(path=str(SHOTS / "01_programacion.png"), full_page=False)

    # semanal
    page.locator("#sch-mode").select_option("weekly")
    expect(page.locator("#sch-dow")).to_be_visible()
    page.locator("#sch-dow").select_option("7"); page.locator("#sch-time").fill("9:05")
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Programado: los domingos a las 09:05")
    call = [c for c in page.evaluate("window.__mcpCalls") if c["tool"] == "update_trigger"][-1]
    check(call["input"]["cron_expression"].endswith("5 9 * * 0"), "semanal el domingo: día 0 del cron")

    # la plantilla sigue a las posiciones
    page.evaluate("""claude.use('db').then(db=>{db.doc('assets/KO').set({ticker:'KO',type:'cedear',priceCurrency:'ARS',name:'Coca-Cola'});
      db.doc('ops/k1').set({date:'2026-10-01',type:'buy',assetId:'KO',broker:'IOL',qty:3,price:20000,currency:'ARS',fxMep:1500,fees:0,seq:999});}); null""")
    page.wait_for_timeout(500)
    check("KO" in [i["id"] for i in page.evaluate("window.__db['config/autoJob'].items")], "al comprar KO, la plantilla del pedido se actualiza sola")

    # Precios muestra la programación
    page.locator('.side [data-nav="cartera"]').click(); page.locator('.subtabs [data-nav="precios"]').click()
    check("Automática: los domingos a las 09:05" in page.locator("main").inner_text(), "Precios muestra la actualización automática")

    # corrida sin registro
    page.evaluate("claude.use('db').then(db=>db.doc('config/worker').update({schedule:{mode:'weekdays',time:'18:25',dow:1,cron:'x',updatedAt:'2026-01-01T00:00:00Z'}})); null")
    page.wait_for_timeout(300)
    page.locator('.side [data-nav="inicio"]').click()
    check(page.get_by_text("no dejó registro").count() == 1, "avisa si una corrida programada no dejó registro (límite de uso)")

    # desactivar
    page.locator('.side [data-nav="ajustes"]').click()
    page.locator("#sch-mode").select_option("off")
    check(page.locator("#sch-time").count() == 0, "desactivada: sin hora")
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("desactivada")
    call = [c for c in page.evaluate("window.__mcpCalls") if c["tool"] == "update_trigger"][-1]
    check(call["input"] == {"trigger_id": "trig_sched_test", "enabled": False}, "desactivar pausa la tarea programada (el botón sigue usando la otra)")
    page.locator('.side [data-nav="inicio"]').click()
    check(page.get_by_text("no dejó registro").count() == 0, "sin programación no hay aviso")

    # error de permiso
    page.evaluate("window.__mcpFail='not_in_manifest'; null")
    page.locator('.side [data-nav="ajustes"]').click()
    page.locator("#sch-mode").select_option("daily"); page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Falta el permiso para programar")
    page.evaluate("window.__mcpFail=null; null")

    # celular
    c2 = b.new_context(viewport={"width": 390, "height": 844}, locale="es-AR", device_scale_factor=2)
    c2.add_init_script("window.__seed = " + json.dumps(page.evaluate("window.__db")))
    p2 = c2.new_page(); p2.on("pageerror", lambda e: errors.append(str(e)))
    p2.goto(URL + "#ajustes"); p2.wait_for_timeout(400)
    p2.locator("#sch-mode").select_option("weekly"); p2.wait_for_timeout(100)
    sw = p2.evaluate("document.documentElement.scrollWidth"); cw = p2.evaluate("document.documentElement.clientWidth")
    check(sw <= cw + 1, f"celular: programación sin scroll horizontal ({sw}/{cw})")
    p2.screenshot(path=str(SHOTS / "02_cel_programacion.png"), full_page=False)
    p2.locator("#tab-mas").click(); check(p2.locator('.more-sheet [data-nav="guia"]').count() == 1, "celular: la guía está en Más")
    p2.locator('.more-sheet [data-nav="guia"]').click(); p2.wait_for_timeout(200)
    sw = p2.evaluate("document.documentElement.scrollWidth"); check(sw <= 391, f"celular: guía sin scroll horizontal ({sw})")
    p2.screenshot(path=str(SHOTS / "04_cel_guia.png"), full_page=True)
    c2.close()

    # --- Guía de uso ---
    page.locator('.side-foot [data-nav="guia"]').click()
    expect(page.locator("h1")).to_have_text("Guía de uso")
    steps = page.locator(".gsteps li")
    check(steps.count() == 6, f"6 primeros pasos ({steps.count()})")
    check("listo" in steps.nth(0).inner_text() and "Ir" not in steps.nth(0).inner_text(), "paso 1 (tenencias) marcado como listo")
    check("listo" not in steps.nth(5).inner_text(), "respaldo todavía no descargado")
    check(page.locator(".guide-acc details").count() == 15 + 5, "15 pantallas explicadas y 5 preguntas frecuentes")
    page.screenshot(path=str(SHOTS / "03_guia.png"), full_page=True)
    page.locator('.side [data-nav="ips"]').click()
    page.locator('[data-act="help"]').click()
    expect(page.locator("h1")).to_have_text("Guía de uso")
    check(page.locator("#g-ips").get_attribute("open") is not None and page.locator("#g-ips").is_visible(), "\"Cómo funciona\" en IPS abre la guía en esa pantalla")
    page.locator('#g-ips [data-nav="ips"]').click(); expect(page.locator("h1")).to_have_text("IPS")
    page.locator('.side [data-nav="ajustes"]').click(); page.get_by_role("button", name="Descargar respaldo (JSON)").click()
    expect(page.locator(".toast").last).to_contain_text("Respaldo descargado"); page.wait_for_timeout(200)
    page.locator('.side-foot [data-nav="guia"]').click()
    check("listo" in page.locator(".gsteps li").nth(5).inner_text(), "al descargar el respaldo, el paso queda listo")

    # --- Rendimiento con una cartera grande (40 activos, ~1.900 operaciones, 2 años de cierres) ---
    big = json.load(open(R / "test" / "fixtures" / "seed_big.json"))
    c3 = b.new_context(viewport={"width": 1360, "height": 900}, locale="es-AR")
    c3.add_init_script("window.__seed = " + json.dumps(big))
    p3 = c3.new_page(); p3.on("pageerror", lambda e: errors.append(str(e)))
    p3.goto(URL); p3.wait_for_selector(".hero", timeout=60000)
    slow = {}
    for v in ["cartera", "variaciones", "evolucion", "operaciones", "ips", "impuestos", "activo-CED05", "inicio"]:
        ms = p3.evaluate("""v => new Promise(r => { const t = performance.now(); location.hash = v; setTimeout(() => requestAnimationFrame(() => r(performance.now() - t)), 0); })""", v)
        p3.wait_for_timeout(30)
        if ms > 1500: slow[v] = round(ms)
    check(not slow, f"cada pantalla tarda menos de 1,5 s con la cartera grande ({slow or 'ok'})")
    p3.evaluate("location.hash='operaciones'; null"); p3.wait_for_timeout(200)
    n = p3.locator(".oplist li.op").count()
    check(n == 200 and p3.get_by_role("button", name="Mostrar 200 más").count() == 1, f"Operaciones muestra 200 y un botón para ver más ({n})")
    p3.get_by_role("button", name="Mostrar 200 más").click()
    check(p3.locator(".oplist li.op").count() == 400, "al tocar, muestra 200 más")
    c3.close()

    check(not errors, "sin errores de consola" + ("" if not errors else ": " + " | ".join(errors[:5])))
    b.close()

print("\nRESULTADO:", "TODO OK" if not fails else f"{len(fails)} FALLAS")
