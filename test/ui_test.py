"""Prueba de interfaz de punta a punta con la base simulada.
Recorre el flujo real de carga y verifica los números contra los casos del motor."""
import json, pathlib, sys, datetime
from playwright.sync_api import sync_playwright, expect

R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SHOTS = R / "test" / "shots"; SHOTS.mkdir(exist_ok=True)
TODAY = datetime.date.today().isoformat()
fails = []
def check(cond, msg):
    print(("  OK  " if cond else "  FALLA ") + msg)
    if not cond: fails.append(msg)

def fill_op(page, **kw):
    for k, v in kw.items():
        el = page.locator("#" + k)
        if el.evaluate("e => e.tagName") == "SELECT": el.select_option(v)
        else: el.fill(v)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1360, "height": 900}, locale="es-AR")
    ctx.add_init_script("window.__seed = {'settings/main': {'brokers': ['IOL', 'Balanz'], 'trackCash': true}}")  # estos tests verifican el efectivo
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "ERR_TUNNEL" not in m.text and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    TODAY = page.evaluate("(()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()")
    expect(page.get_by_text("Empecemos a cargar tu cartera")).to_be_visible()
    page.screenshot(path=str(SHOTS / "01_inicio_vacio.png"))
    print("1. Estado vacío visible")

    # --- saldo inicial con activo nuevo ---
    page.get_by_role("button", name="Cargar saldo inicial").first.click()
    expect(page.locator("#fo-title")).to_have_text("Nueva operación")
    check(page.locator('[data-act="fo-type"][data-v="opening"]').get_attribute("aria-pressed") == "true", "abre con 'Saldo inicial' elegido")
    page.locator("#fo-asset").fill("nvda")
    expect(page.locator(".newasset")).to_be_visible()
    page.locator("#na-ratio").fill("24")
    page.locator("#na-name").fill("NVIDIA")
    fill_op(page, **{"fo-date": "2026-01-10", "fo-qty": "10", "fo-price": "15015", "fo-mep": "1.500"})
    page.screenshot(path=str(SHOTS / "02_form_saldo_inicial.png"))
    prev = page.locator(".preview").inner_text()
    check("150.150" in prev and "100,10" in prev, "vista previa: $150.150 ≈ US$100,10 → " + prev.replace("\n", " | "))
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Operación guardada")
    db = page.evaluate("window.__db")
    check("assets/NVDA" in db and db["assets/NVDA"]["ratio"] == 24, "activo NVDA creado con ratio 24")
    check(any(k.startswith("fx/") for k in db), "MEP del día guardado en el registro de dólar")

    # --- compra con 'guardar y cargar otra' y luego venta ---
    page.locator('.side [data-nav="operaciones"]').click(); page.locator('main [data-act="new-op"]').first.click()
    fill_op(page, **{"fo-asset": "NVDA", "fo-date": "2026-02-10"})
    fill_op(page, **{"fo-qty": "10", "fo-price": "16000", "fo-fees": "160", "fo-mep": "1600"})
    check(page.locator("#fo-ccy").input_value() == "ARS", "la moneda se toma del activo (ARS)")
    page.get_by_role("button", name="Guardar y cargar otra").click()
    expect(page.locator(".toast").last).to_contain_text("Operación guardada")
    page.locator('[data-act="fo-type"][data-v="sell"]').click()
    fill_op(page, **{"fo-asset": "NVDA", "fo-broker": "IOL", "fo-date": "2026-03-10", "fo-qty": "500", "fo-price": "17000", "fo-fees": "85", "fo-mep": "1700"})
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".formerr")).to_contain_text("tenías 20")
    check(True, "venta mayor a la tenencia bloqueada con mensaje claro")
    page.locator("#fo-qty").fill("5")
    prev = page.locator(".preview").inner_text()
    check("Tenías en IOL: 20" in prev and "−US$ 0,10" in prev, "venta: muestra tenencia 20 y resultado −US$ 0,10 → " + prev.replace("\n", " | "))
    page.screenshot(path=str(SHOTS / "03_form_venta.png"))
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Operación guardada")
    expect(page.locator(".scrim")).to_have_count(0)

    # --- precios y dólar ---
    page.locator('.side [data-nav="cartera"]').click(); page.locator('.subtabs [data-nav="precios"]').click()
    page.locator("#fx-date").fill(TODAY); page.locator("#fx-mep").fill("1800")
    page.get_by_role("button", name="Guardar dólar").click()
    expect(page.locator(".toast").last).to_contain_text("Dólar guardado")
    page.locator('input[data-price-draft="NVDA"]').fill("18000")
    page.get_by_role("button", name="Guardar precios").click()
    expect(page.locator(".toast").last).to_contain_text("Precio guardado")
    page.screenshot(path=str(SHOTS / "04_precios.png"), full_page=True)

    # --- cartera ---
    page.locator('.side [data-nav="cartera"]').click()
    row = page.locator('tr.row[data-id="NVDA"]')
    txt = row.inner_text()
    check("15" in txt and "US$ 150,00" in txt and "−US$ 0,15" in txt and "−0,1%" in txt, "cartera NVDA: 15 u, valor US$150,00, resultado −US$0,15 → " + txt.replace("\n", " | ").replace("\t", " "))
    check("US$ 10,01" in txt, "PPP US$ 10,01")
    row.click()
    det = page.locator("tr.detail").inner_text()
    check("−US$ 0,10" in det and "15.515,50" in det, "detalle: realizado −US$0,10 y PPP en pesos $15.515,50")
    page.screenshot(path=str(SHOTS / "05_cartera.png"), full_page=True)

    # --- bono en dólares, cupón, depósito y compra de dólares ---
    page.locator('.side [data-nav="operaciones"]').click(); page.locator('main [data-act="new-op"]').first.click()
    page.locator('[data-act="fo-type"][data-v="opening"]').click()
    page.locator("#fo-asset").fill("GD35D")
    page.locator("#na-type").select_option("bono"); page.locator("#na-ccy").select_option("USD_MEP")
    fill_op(page, **{"fo-broker": "Balanz", "fo-date": "2026-01-05", "fo-qty": "1000", "fo-price": "70"})
    check(page.locator("#fo-mep").count() == 0, "operación en USD MEP no pide MEP")
    check("700,00" in page.locator(".preview").inner_text(), "bono: 1.000 VN a 70 = US$ 700")
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Operación guardada")
    page.locator('.side [data-nav="operaciones"]').click(); page.locator('main [data-act="new-op"]').first.click()
    page.locator('[data-act="fo-type"][data-v="coupon"]').click()
    fill_op(page, **{"fo-asset": "GD35D", "fo-broker": "Balanz", "fo-date": "2026-01-09", "fo-amount": "20", "fo-ccy": "USD_MEP"})
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Operación guardada")
    page.locator('.side [data-nav="operaciones"]').click(); page.locator('main [data-act="new-op"]').first.click()
    page.locator('[data-act="fo-type"][data-v="deposit"]').click()
    fill_op(page, **{"fo-broker": "IOL", "fo-date": "2026-01-02", "fo-amount": "1.000.000", "fo-ccy": "ARS"})
    page.locator("#fo-mep").fill("1500")
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Operación guardada")
    page.locator('.side [data-nav="operaciones"]').click(); page.locator('main [data-act="new-op"]').first.click()
    page.locator('[data-act="fo-type"][data-v="exchange"]').click()
    fill_op(page, **{"fo-broker": "IOL", "fo-date": "2026-03-11", "fo-fromamt": "180000", "fo-toamt": "100"})
    check("1.800,00" in page.locator(".preview").inner_text(), "compra de dólares: muestra tipo de cambio 1.800")
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Operación guardada")

    # --- inicio con datos ---
    page.locator('.side [data-nav="inicio"]').click()
    hero = page.locator(".hero").inner_text()
    # Efectivo IOL: 1.000.000 −150.150 −160.320 (compra 2 con comisión) +84.915 −180.000 = 594.445 ARS + 100 USD
    # (el saldo inicial no mueve efectivo). Balanz: −700 + 20 = −680 USD (negativo: falta depósito).
    page.screenshot(path=str(SHOTS / "06_inicio_datos.png"), full_page=True)
    alerts = page.locator(".alerts").inner_text()
    rib = page.locator(".ribbon").inner_text()
    check("−0,1% sobre el costo" in rib, "% no realizado calculado solo sobre lo que tiene precio (−0,1%)")
    # IOL: 1.000.000 − 160.160 + 84.915 − 180.000 = 744.755 ARS y +100 USD; Balanz: +20 USD (cupón). MEP hoy 1.800.
    exp_cash = 744755/1800 + 100 + 20
    cash_txt = page.evaluate("document.querySelector('.hero .s').innerText")
    check(("US$ " + f"{exp_cash:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")) in cash_txt, f"efectivo total US$ {exp_cash:.2f} → " + cash_txt)
    check("Efectivo negativo" not in alerts, "sin alerta de efectivo negativo (no corresponde)")
    check("1 sin precio" in page.locator("#side-upd").inner_text(), "el estado de precios avisa el activo sin precio")
    print("   hero:", hero.replace("\n", " | "))

    # --- operaciones: edición, borrado, historial ---
    page.locator('.side [data-nav="operaciones"]').click()
    expect(page.locator(".oplist").first).to_be_visible()
    n_ops = page.locator("li.op").count()
    check(n_ops == 7, f"libro con 7 operaciones (hay {n_ops})")
    page.screenshot(path=str(SHOTS / "07_operaciones.png"), full_page=True)
    # venta total posterior y luego editar el saldo inicial para que esa venta deje de cerrar: debe bloquear
    page.locator('.side [data-nav="operaciones"]').click(); page.locator('main [data-act="new-op"]').first.click()
    page.locator('[data-act="fo-type"][data-v="sell"]').click()
    fill_op(page, **{"fo-asset": "NVDA", "fo-broker": "IOL", "fo-date": "2026-03-15", "fo-qty": "15", "fo-price": "17500", "fo-fees": "0", "fo-mep": "1750"})
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Operación guardada")
    first = page.locator("li.op", has_text="NVDA · 10 × $ 15.015")
    first.locator('[data-act="edit-op"]').click()
    expect(page.locator("#fo-title")).to_have_text("Editar operación")
    check(page.locator("#fo-mep").input_value() == "1500", "al editar se precarga el MEP de la operación (1500)")
    page.locator("#fo-qty").fill("9")
    page.get_by_role("button", name="Guardar cambios").click()
    expect(page.locator(".formerr")).to_contain_text("una operación posterior deja de cerrar")
    check(True, "editar una compra que financia una venta posterior se bloquea")
    page.keyboard.press("Escape")
    # borrar esa venta total
    tot = page.locator("li.op", has_text="NVDA · 15 × $ 17.500")
    tot.locator('[data-act="ask-del-op"]').click()
    expect(page.locator(".confirm")).to_be_visible()
    page.locator('[data-act="del-op"]').click()
    expect(page.locator(".toast").last).to_contain_text("Operación borrada")
    page.wait_for_timeout(100)
    check(page.locator("li.op").count() == 7, "operación borrada (quedan 7)")
    page.locator('[data-act="ops-tab"][data-v="audit"]').click()
    audit = page.locator("table").inner_text()
    check("baja de operación" in audit and "alta de operación" in audit, "historial registra altas y bajas")

    # --- activos ---
    page.locator('.side [data-nav="cartera"]').click(); page.locator('.subtabs [data-nav="activos"]').click()
    page.locator('tr.row[data-id="NVDA"]').click()
    expect(page.locator("h1")).to_contain_text("NVDA")
    page.locator('.ph [data-act="edit-asset"]').click()
    page.locator("#as-lynch").select_option("Alto crecimiento")
    page.locator("#as-block").select_option("Acciones-Desarrolladas")
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Activo guardado")
    check(page.evaluate("window.__db['assets/NVDA'].lynch") == "Alto crecimiento", "categoría Lynch guardada")
    page.screenshot(path=str(SHOTS / "08_activos.png"))

    # --- respaldo ---
    page.locator('.side [data-nav="ajustes"]').click()
    page.get_by_role("button", name="Descargar respaldo").click()
    expect(page.locator(".toast").last).to_contain_text("Respaldo descargado")
    dl = page.evaluate("window.__downloads")
    d = json.loads(dl[0]["data"])
    check(dl[0]["filename"].endswith(".json") and len(d["ops"]) == 7 and "NVDA" in d["assets"], "respaldo JSON con 7 operaciones y activos")

    # --- celular y tema oscuro ---
    for name, vp, scheme in [("09_cel_inicio", {"width": 390, "height": 844}, "light"), ("10_cel_cartera_oscuro", {"width": 390, "height": 844}, "dark")]:
        c2 = b.new_context(viewport=vp, color_scheme=scheme, locale="es-AR", device_scale_factor=2)
        p2 = c2.new_page(); p2.on("pageerror", lambda e: errors.append(str(e)))
        # copiar la base al nuevo contexto
        p2.add_init_script("window.__seed=" + json.dumps(page.evaluate("window.__db")))
        p2.goto(URL)
        p2.evaluate("Object.assign(window.__db, window.__seed)")
        p2.evaluate("document.querySelector('[data-nav=cartera]') && 0")
        # forzar re-notificación escribiendo un doc de settings
        p2.evaluate("window.claude.use('db').then(db=>db.doc('settings/main').set({brokers:['IOL','Balanz']}))")
        p2.wait_for_timeout(300)
        if "cartera" in name:
            p2.locator('.tabbar [data-nav="cartera"]').click(); p2.wait_for_timeout(200)
            card = p2.locator('.pc-head[data-id="NVDA"]')
            check(card.is_visible() and "US$ 150,00" in card.inner_text() and "−US$ 0,15" in card.inner_text(), "celular: tarjeta NVDA con valor y resultado visibles")
            check(not p2.locator(".ptable").is_visible(), "celular: la tabla ancha se oculta")
            card.click(); p2.wait_for_timeout(150)
            check(p2.locator(".pc-det").is_visible(), "celular: tocar la tarjeta muestra el detalle")
        sw = p2.evaluate("document.documentElement.scrollWidth"); cw = p2.evaluate("document.documentElement.clientWidth")
        check(sw <= cw + 1, f"{name}: sin scroll horizontal ({sw} vs {cw})")
        p2.screenshot(path=str(SHOTS / (name + ".png")), full_page=True)
        if name == "09_cel_inicio":
            p2.locator("#tab-mas").click(); p2.wait_for_timeout(150); p2.locator('.more-sheet [data-nav="operaciones"]').click(); p2.wait_for_timeout(150); p2.locator('main [data-act="new-op"]').first.click(); p2.wait_for_timeout(150)
            p2.screenshot(path=str(SHOTS / "11_cel_form.png"))
            sw = p2.evaluate("document.documentElement.scrollWidth")
            check(sw <= cw + 1, "formulario en celular sin scroll horizontal")
        c2.close()

    check(not errors, "sin errores de consola" + ("" if not errors else ": " + " | ".join(errors[:5])))
    b.close()

print("\nRESULTADO:", "TODO OK" if not fails else f"{len(fails)} FALLAS")
for f in fails: print(" -", f)
sys.exit(1 if fails else 0)
