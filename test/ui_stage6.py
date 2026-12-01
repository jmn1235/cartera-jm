"""Etapa 6: pantalla IPS (techos, alertas, edición), simulador "qué pasa si" e Impuestos (reporte anual, dólar BNA, normas del Analista, Excel)."""
import json, pathlib, sys
from playwright.sync_api import sync_playwright, expect

R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SHOTS = R / "test" / "shots6"; SHOTS.mkdir(exist_ok=True)
SEED = json.load(open(R / "test" / "fixtures" / "seed_etapa3.json"))
SEED.setdefault("settings/main", {})["trackCash"] = True  # estos tests verifican el efectivo
SEED["config/worker"]["analystTriggerId"] = "trig_analista_test"
SEED["ops/s1"] = {"date": "2026-03-02", "type": "sell", "assetId": "NVDA", "broker": "IOL", "qty": 5, "price": 14000, "currency": "ARS", "fxMep": 1450, "fees": 70, "seq": 60}
SEED["ops/c1"] = {"date": "2026-07-09", "type": "coupon", "assetId": "GD35D", "broker": "Balanz", "amount": 40, "fees": 0, "currency": "USD_MEP", "seq": 61}
fails = []
def check(cond, msg):
    print(("  OK  " if cond else "  FALLA ") + msg)
    if not cond: fails.append(msg)
def num(t):  # "60,2%" / "US$ 1.512" → float
    t = t.replace("US$", "").replace("$", "").replace("%", "").replace("−", "-").replace("+", "").replace(".", "").replace(",", ".").replace(" ", "").replace("\u00a0", "").strip()
    return float(t)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1360, "height": 900}, locale="es-AR", accept_downloads=True)
    ctx.add_init_script("window.__seed = " + json.dumps(SEED))
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL); expect(page.locator(".hero")).to_be_visible()

    # --- Alerta en Inicio ---
    al = page.locator(".alert", has_text="Techo del IPS superado")
    check(al.count() == 1 and "Bonos" in al.inner_text() and "máx. 25%" in al.inner_text(), "Inicio avisa el techo superado (Bonos, máx. 25%)")

    # --- Pantalla IPS ---
    al.get_by_role("button", name="Ver IPS").click()
    expect(page.locator("h1")).to_have_text("IPS")
    rows = page.locator(".ipstable tbody tr.row")
    check(rows.count() == 13, f"13 techos del IPS confirmado ({rows.count()})")
    bon = page.locator('.ipstable tr.row[data-id="bonos"]').inner_text()
    total = num(page.locator(".ribbon .k").first.locator(".kv").inner_text())
    gd = 2000 * 75.6 * 0.01   # GD35D: 2000 VN a 75,6 por 100 en US$
    w_exp = gd / total
    w_shown = num(page.locator('.ipstable tr.row[data-id="bonos"] td.num').nth(0).inner_text()) / 100
    check(abs(w_shown - w_exp) < 0.002 and "Excedido" in bon, f"Bonos: {w_shown:.3f} vs {w_exp:.3f} esperado (cálculo independiente) y excedido")
    room = num(page.locator('.ipstable tr.row[data-id="bonos"] td.num').nth(2).inner_text())
    check(abs(room - (0.25 * total - gd)) < 2, f"margen negativo = 25% del total − bonos ({room})")
    check("Alto crecimiento · Desarrolladas" in page.locator(".ipstable").inner_text() and "Cíclicas · EM-Argentina" in page.locator(".ipstable").inner_text(), "etiquetas por categoría y bloque")
    page.locator('.ipstable tr.row[data-id="bonos"]').click()
    check("GD35D" in page.locator(".ipstable tr.detail").inner_text(), "al tocar la fila se ven sus activos")
    check(page.get_by_text("Composición vs. benchmark").count() == 1 and "55%" in page.locator("main").inner_text(), "composición contra el benchmark como referencia")
    page.screenshot(path=str(SHOTS / "01_ips.png"), full_page=True)
    # editar techos
    page.locator('[data-act="ips-edit"]').click()
    check("cambio permanente de circunstancias" in page.locator("#ips-form").inner_text(), "al editar recuerda la regla del IPS (Cap. 2.3)")
    page.locator("#ipsmax-bonos").fill("70")
    page.get_by_role("button", name="Guardar techos").click()
    expect(page.locator(".toast").last).to_contain_text("Techos guardados")
    page.wait_for_timeout(100)
    check(page.evaluate("window.__db['settings/main'].ipsMax.bonos") == 0.7 and "Dentro" in page.locator('.ipstable tr.row[data-id="bonos"]').inner_text() and "✎" in page.locator('.ipstable tr.row[data-id="bonos"]').inner_text(), "techo editado: se guarda, cambia el estado y se marca")
    aud = page.evaluate("Object.keys(window.__db).filter(k=>k.startsWith('audit/')).map(k=>window.__db[k].entries).flat().filter(e=>e.kind==='techos del IPS').length")
    check(aud >= 1, "el cambio queda en el historial")
    page.locator('[data-act="ips-edit"]').click(); page.locator('[data-act="ips-reset"]').click()
    expect(page.locator(".toast").last).to_contain_text("restaurados")
    try: expect(page.locator('.ipstable tr.row[data-id="bonos"]')).to_contain_text("Excedido", timeout=3000); ok = True
    except AssertionError: ok = False
    check(ok and "✎" not in page.locator('.ipstable tr.row[data-id="bonos"]').inner_text(), "volver a los techos del IPS confirmado")

    # --- Simulador ---
    page.locator("#sim-kind").select_option("sell"); page.locator("#sim-id").select_option("GD35D"); page.locator("#sim-usd").fill("1.000")
    page.get_by_role("button", name="Agregar").click()
    sim = page.locator(".sim").inner_text()
    cost = 2000 * 70 * 0.01
    exp_real = 1000 - cost * 1000 / gd
    real_shown = num(page.locator(".sim .ribbon .k").nth(2).locator(".kv").inner_text())
    check(abs(real_shown - exp_real) < 1, f"resultado realizado estimado con el PPP ({real_shown} vs {exp_real:.2f})")
    check("Bonos\t59" in sim and "Excedido → Dentro" in sim and "Cash" in sim and "Dentro → Excedido" in sim and "1 → 1" in sim, "vender US$ 1.000 de bonos: Bonos pasa a dentro y el efectivo supera su techo de 12% (se ve el efecto completo)")
    page.locator("#sim-kind").select_option("buy"); page.locator("#sim-id").select_option("__new")
    page.locator("#sim-new").fill("pg"); page.locator("#sim-lynch").select_option("Estables"); page.locator("#sim-block").select_option("Acciones-Desarrolladas")
    page.locator("#sim-fund").select_option("aporte"); page.locator("#sim-usd").fill("500")
    page.get_by_role("button", name="Agregar").click()
    tot_after = num(page.locator(".sim .ribbon .k").nth(0).locator(".kv").inner_text())
    check(abs(tot_after - (total + 500)) < 2, f"comprar un activo nuevo con un aporte suma capital ({tot_after})")
    check("Comprar US$ 500,00 de PG con un aporte nuevo (Estables · Acciones-Desarrolladas)" in page.locator(".simmoves").inner_text(), "el movimiento se describe en palabras")
    page.locator("#sim-kind").select_option("var"); page.locator("#sim-id").select_option("bloque:Acciones-Desarrolladas"); page.locator("#sim-pct").fill("-30")
    page.get_by_role("button", name="Agregar").click()
    check(page.locator(".simmoves li").count() == 3 and "todo el bloque Acciones-Desarrolladas: −30" in page.locator(".simmoves").inner_text().replace("-30", "−30"), "cambio de precio de todo un bloque")
    check("no cambia tu cartera ni es una recomendación" in page.locator("main").inner_text(), "aclara que es una simulación, no una recomendación")
    page.screenshot(path=str(SHOTS / "02_simulador.png"), full_page=True)
    page.locator('[data-act="sim-rm"]').first.click()
    check(page.locator(".simmoves li").count() == 2, "quitar un movimiento")
    page.locator("#sim-kind").select_option("buy"); page.locator("#sim-id").select_option("NVDA"); page.locator("#sim-usd").fill("")
    page.get_by_role("button", name="Agregar").click()
    expect(page.locator(".toast").last).to_contain_text("monto")
    page.locator('[data-act="sim-clear"]').click()
    check(page.locator(".simmoves").count() == 0, "limpiar la simulación")
    check(page.evaluate("Object.keys(window.__db).filter(k=>k.startsWith('ops/')).length") == len([k for k in SEED if k.startswith("ops/")]), "la simulación no cambió las operaciones")

    # --- Impuestos ---
    page.locator('.side [data-nav="impuestos"]').click()
    expect(page.locator("h1")).to_have_text("Impuestos")
    check(page.locator("#tax-year").input_value() == "2026", "año por defecto: el actual (después de junio)")
    check("todavía no terminó" in page.locator("main").inner_text(), "avisa que el año no terminó")
    main = page.locator("main").inner_text()
    check("Sin ventas" not in main and "NVDA" in page.locator("table").nth(2).inner_text(), "ventas del año en la tabla")
    v_ars = 5 * 14000 - 70; c_ars = 5 * 12000 * 1350 / 1350  # opening NVDA 20 a 12.000 ARS
    sales_tbl = page.locator(".sec-title", has_text="3 · Ventas").locator("xpath=following-sibling::div[1]").inner_text()
    check(f"{v_ars:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".") in sales_tbl and "60.000,00" in sales_tbl and "9.930,00" in sales_tbl, "venta: neto, costo PPP y resultado en pesos históricos")
    inc_tbl = page.locator(".sec-title", has_text="2 · Dividendos").locator("xpath=following-sibling::div[1]").inner_text()
    check("Renta" in inc_tbl and "61.264,00" in inc_tbl, "renta en dólares pasada a pesos con el MEP de su fecha (40 × 1.531,6)")
    page.locator("#tax-year").select_option("2025")
    main = page.locator("main").inner_text()
    hold = page.locator(".sec-title", has_text="1 · Tenencias").locator("xpath=following-sibling::div[contains(@class,'tw')][1]").inner_text()
    check("todavía no terminó" not in main and "NVDA" in hold and "GD35D" in hold and "SPY" not in hold, "2025: tenencias al 31/12 (SPY se compró en 2026)")
    page.locator("#tax-bna").fill("1.455,50"); page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Dólar BNA guardado")
    tf = page.evaluate("window.__db['settings/main'].taxFx")
    check(tf and tf["2025"]["bna"] == 1455.5 and tf["2025"]["src"] == "cargado por el usuario", "dólar BNA guardado como dato del usuario")
    page.screenshot(path=str(SHOTS / "03_impuestos.png"), full_page=True)
    # normas del Analista
    page.locator('[data-act="tax-rules"]').click()
    calls = page.evaluate("window.__mcpCalls"); jd = page.evaluate(f"window.__db['{json.loads(calls[-1]['input']['text'])['job']}']")
    check(calls[-1]["input"]["trigger_id"] == "trig_analista_test" and jd["type"] == "taxrules" and jd["year"] == 2025 and "bono" in jd["assetTypes"], "pide las normas del año al Analista con tus tipos de activo")
    expect(page.locator(".report")).to_be_visible(timeout=5000)
    check("Bienes Personales" in page.locator(".report").inner_text() and page.locator(".report a.cite").count() >= 2, "muestra el resumen de normas con fuentes")
    page.locator('.side [data-nav="informes"]').click()
    check(page.locator("#rep-sel option").count() == 0 or "2025" not in page.locator("#rep-sel").inner_text(), "las normas impositivas no se mezclan con los informes de noticias")
    page.locator('.side [data-nav="impuestos"]').click(); page.locator("#tax-year").select_option("2026")
    # Excel
    page.locator('[data-act="tax-xlsx"]').click()
    expect(page.locator(".toast").last).to_contain_text("Excel descargado")
    info = page.evaluate("""(()=>{const d=window.__downloads[window.__downloads.length-1];const wb=XLSX.read(new Uint8Array(d.data),{type:'array'});
       const v=XLSX.utils.sheet_to_json(wb.Sheets['Ventas y amortizaciones'],{header:1});return {name:d.filename,sheets:wb.SheetNames,ventas:v.length-1,res:v[1]&&v[1][11]}})()""")
    check(info["name"] == "cartera-jm-impuestos-2026.xlsx" and info["sheets"] == ["Resumen", "Tenencias 31-12", "Rentas", "Ventas y amortizaciones", "Gastos y fondos"] and info["ventas"] == 1 and info["res"] == 9930, f"Excel con 5 hojas y la venta con su resultado en pesos ({info})")

    # --- Asistente: herramienta ips ---
    page.locator('.side [data-nav="asistente"]').click()
    page.evaluate("window.__aiTools=[{name:'ips',input:{}}]; window.__aiReply=function(){return 'ok'}; null")
    page.locator("#chat-text").fill("¿Cómo estoy contra el IPS?"); page.locator("#chat-text").press("Enter")
    expect(page.locator(".msg.ai").last).to_contain_text("ok")
    res = page.evaluate("window.__aiToolResults")[0]["result"]
    bn = [f for f in res["filas"] if f["categoria"] == "Bonos"][0]
    check(bn["estado"] == "excedido" and bn["techo_pct"] == 25 and "GD35D" in bn["activos"] and "Paso 5" in res["fuente"], "herramienta 'ips' del Asistente con estado y fuente")

    # --- celular ---
    for name, view, scheme in [("04_cel_ips", "ips", "light"), ("05_cel_impuestos", "impuestos", "dark")]:
        c3 = b.new_context(viewport={"width": 390, "height": 844}, color_scheme=scheme, locale="es-AR", device_scale_factor=2)
        c3.add_init_script("window.__seed = " + json.dumps(page.evaluate("window.__db")))
        p3 = c3.new_page(); p3.on("pageerror", lambda e: errors.append(str(e)))
        p3.goto(URL + "#" + view); p3.wait_for_timeout(400)
        if view == "ips":
            p3.locator("#sim-kind").select_option("sell"); p3.locator("#sim-id").select_option("GD35D"); p3.locator("#sim-usd").fill("500"); p3.get_by_role("button", name="Agregar").click(); p3.wait_for_timeout(150)
        sw = p3.evaluate("document.documentElement.scrollWidth"); cw = p3.evaluate("document.documentElement.clientWidth")
        check(sw <= cw + 1, f"{name}: sin scroll horizontal ({sw}/{cw})")
        p3.screenshot(path=str(SHOTS / (name + ".png")), full_page=True)
        c3.close()

    check(not errors, "sin errores de consola" + ("" if not errors else ": " + " | ".join(errors[:5])))
    b.close()

print("\nRESULTADO:", "TODO OK" if not fails else f"{len(fails)} FALLAS")
for f in fails: print(" -", f)
sys.exit(1 if fails else 0)
