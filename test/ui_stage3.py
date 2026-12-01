"""Etapa 3: Ficha de activo, Renta fija (flujo pegado, TIR, cobros faltantes), Importar extracto, Exportar y Restaurar."""
import json, pathlib, sys, datetime, base64
from playwright.sync_api import sync_playwright, expect

R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SHOTS = R / "test" / "shots3"; SHOTS.mkdir(exist_ok=True)
SEED = json.load(open(R / "test" / "fixtures" / "seed_etapa3.json"))
XLSX_FILE = str(R / "test" / "fixtures" / "extracto_iol.xlsx")
fails = []
def check(cond, msg):
    print(("  OK  " if cond else "  FALLA ") + msg)
    if not cond: fails.append(msg)
def fpct(v, dec=1):
    r = abs(v * 100)
    if round(r, dec) == 0: return "0," + "0" * dec + "%"
    return ("+" if v > 0 else "−") + f"{r:.{dec}f}".replace(".", ",") + "%"
def d(s): return datetime.date.fromisoformat(s)

# Flujo de prueba del bono: renta 2 por semestre, amortiza 10 en cada uno de los últimos 10 pagos (2031-2035).
FLOWS = []
res = 100.0
for y in range(2026, 2036):
    for m in (1, 7):
        dt = f"{y}-{m:02d}-09"
        amo = 10.0 if dt >= "2031-01-09" else 0.0
        FLOWS.append((dt, round(2.0 * res / 100, 4), amo)); res -= amo
FLOW_TXT = "Fecha\tRenta\tAmortización\tTotal\n" + "\n".join(f"{dt[8:10]}/{dt[5:7]}/{dt[0:4]}\t{str(i).replace('.', ',')}\t{str(a).replace('.', ',')}\t{str(i+a).replace('.', ',')}" for dt, i, a in FLOWS)

def xirr(flows):
    t0 = d(flows[0][0])
    def npv(r): return sum(v / (1 + r) ** ((d(dt) - t0).days / 365) for dt, v in flows)
    lo, hi = -0.99, 10.0
    for _ in range(300):
        mid = (lo + hi) / 2
        if npv(lo) * npv(mid) <= 0: hi = mid
        else: lo = mid
    return (lo + hi) / 2

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1360, "height": 900}, locale="es-AR", accept_downloads=True)
    ctx.add_init_script("window.__seed = " + json.dumps(SEED))
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    TODAY = page.evaluate("(()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()")
    expect(page.locator(".hero")).to_be_visible()

    # --- Ficha desde Cartera ---
    page.locator('.side [data-nav="cartera"]').click()
    page.locator('tr.row[data-id="NVDA"]').click()
    page.locator('tr.detail [data-act="open-asset"]').click()
    expect(page.locator("h1")).to_contain_text("NVDA")
    rib = page.locator(".ribbon").inner_text()
    check("Valor actual" in rib and "Resultado total" in rib and "rendimiento anual" in rib, "ficha: indicadores principales")
    n_pts = page.locator(".chartbox svg circle:has(title)").count()
    check(n_pts == 6, f"ficha: gráfico de precio con 6 cierres (hay {n_pts})")
    check(page.locator(".vc-chip").count() == 5, "ficha: 5 variaciones")
    check(page.locator("li.op").count() == 1, "ficha: lista sus operaciones")
    check("activo-NVDA" in page.url, "ficha: enlace directo (#activo-NVDA)")
    page.screenshot(path=str(SHOTS / "01_ficha_nvda.png"), full_page=True)
    page.locator('[data-act="back"]').click()
    expect(page.locator("h1")).to_have_text("Cartera")

    # --- Ficha de bono: cargar flujo pegado ---
    page.goto(URL + "#activo-GD35D"); page.wait_for_timeout(300)
    expect(page.get_by_text("Sin flujo de fondos cargado")).to_be_visible()
    page.locator('[data-act="flows"]').first.click()
    page.locator("#fl-text").fill(FLOW_TXT)
    prev = page.locator(".preview").inner_text()
    check("20 pagos" in prev and "100,00" in prev, "flujo pegado: 20 pagos y amortizaciones suman 100")
    page.screenshot(path=str(SHOTS / "02_flujo.png"))
    page.locator('[data-act="flows-save"]').click()
    expect(page.locator(".toast").last).to_contain_text("Flujo de fondos guardado")
    saved = page.evaluate("window.__db['assets/GD35D'].flows")
    check(len(saved) == 20 and saved[-1] == {"date": "2035-07-09", "int": 0.2, "amo": 10}, "flujo guardado en el activo")
    # TIR esperada: precio 75,6 del 2026-10-08 contra los pagos futuros
    last_price_date = max(SEED["prices/GD35D"]["series"])
    fut = [(dt, i + a) for dt, i, a in FLOWS if dt > last_price_date]
    y = xirr([(last_price_date, -75.6)] + fut)
    cmp = page.locator(".cmp").inner_text()
    check(fpct(y, 2) in cmp, f"TIR del bono {fpct(y, 2)} (cálculo independiente)")
    check("09/07/2035" in cmp, "vencimiento 09/07/2035")
    page.screenshot(path=str(SHOTS / "03_ficha_bono.png"), full_page=True)

    # --- Renta fija: cobros faltantes y calendario ---
    page.locator('.side [data-nav="rentafija"]').click()
    alerts = page.locator(".alerts .alert")
    lo = (d(TODAY) - datetime.timedelta(days=400)).isoformat()
    exp_missing = [dt for dt, i, a in FLOWS if lo < dt <= TODAY and dt > "2025-09-01"]
    check(alerts.count() == len(exp_missing), f"cobros sin registrar: {len(exp_missing)} ({', '.join(exp_missing)})")
    first_amt = 2000 * [i for dt, i, a in FLOWS if dt == exp_missing[0]][0] / 100
    alerts.first.locator('[data-act="reg-pay"]').first.click()
    expect(page.locator("#fo-title")).to_have_text("Nueva operación")
    check(page.locator('[data-act="fo-type"][data-v="coupon"]').get_attribute("aria-pressed") == "true", "registrar renta abre el formulario de renta")
    check(page.locator("#fo-amount").input_value().replace(",", ".") in (str(first_amt), str(int(first_amt))), f"monto prellenado {first_amt}")
    check(page.locator("#fo-broker").input_value() == "Balanz", "broker prellenado Balanz")
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Operación guardada")
    page.wait_for_timeout(150)
    check(page.locator(".alerts .alert").count() == len(exp_missing) - 1, "al registrarla, desaparece el aviso")
    cal = page.locator("table").last.inner_text()
    hi = (d(TODAY).replace(year=d(TODAY).year + 1)).isoformat()
    nxt = [(dt, i, a) for dt, i, a in FLOWS if TODAY < dt <= hi]
    tot = sum(2000 * (i + a) / 100 for dt, i, a in nxt)
    check(f"US$ {tot:.2f}".replace(".", ",") in cal, f"calendario 12 meses: {len(nxt)} pagos, total US$ {tot:.2f}")
    page.screenshot(path=str(SHOTS / "04_rentafija.png"), full_page=True)

    # --- Importar extracto Excel ---
    n_ops_before = page.evaluate("Object.keys(window.__db).filter(k=>k.startsWith('ops/')).length")
    page.locator('.side [data-nav="operaciones"]').click()
    page.get_by_role("button", name="Importar extracto").click()
    expect(page.locator("h1")).to_have_text("Importar")
    page.locator("#imp-file").set_input_files(XLSX_FILE)
    expect(page.get_by_text("2 · Columnas")).to_be_visible()
    check(page.locator("#imp-header").input_value() == "1" or page.locator("#imp-header").input_value() == "2", "detecta la fila de encabezados")
    for k, label in [("date", "Fecha Concertación"), ("type", "Tipo de Operación"), ("ticker", "Símbolo"), ("qty", "Cantidad"), ("price", "Precio"), ("amount", "Importe"), ("currency", "Moneda")]:
        sel = page.locator(f"#imp-col-{k} option:checked").inner_text()
        check(sel == label, f"columna {k} → {label} (detectada: {sel})")
    summ = page.locator("section.panel").nth(2).locator(".sec-title small").inner_text()
    print("   resumen:", summ)
    check(summ.startswith("3 listas · 2 con problemas") and "1 ignoradas" in summ, "3 listas, 2 con problemas, 1 ignorada")
    tbl = page.locator("section.panel").nth(2).locator("table").last.inner_text()
    check("Falta el dólar MEP del 20/09/2026" in tbl, "KO: falta el MEP de la fecha")
    check("tenías" in tbl or "había" in tbl, "venta de 500 NVDA: rechazada por tenencia insuficiente")
    check(page.locator('[data-sym-type="KO"]').count() == 1, "KO aparece como activo nuevo")
    page.screenshot(path=str(SHOTS / "05_importar.png"), full_page=True)
    page.locator('[data-act="imp-fx"]').click()
    calls = page.evaluate("window.__mcpCalls")
    jd = page.evaluate(f"window.__db['{json.loads(calls[-1]['input']['text'])['job']}']")
    check(jd["type"] == "fx" and jd["dates"] == ["2026-09-20"], "pide el dólar de la fecha faltante al Actualizador")
    page.wait_for_timeout(1300)
    summ = page.locator("section.panel").nth(2).locator(".sec-title small").inner_text()
    check(summ.startswith("4 listas · 1 con problemas"), f"al llegar el dólar, KO queda lista ({summ})")
    page.get_by_role("button", name="Importar 4 operaciones").click()
    expect(page.locator(".toast").last).to_contain_text("4 operaciones importadas", timeout=8000)
    n_ops_after = page.evaluate("Object.keys(window.__db).filter(k=>k.startsWith('ops/')).length")
    check(n_ops_after == n_ops_before + 4, f"se importaron 4 operaciones ({n_ops_before} → {n_ops_after})")
    check(page.evaluate("!!window.__db['assets/KO']"), "se creó el activo KO")
    prof = page.evaluate("window.__db['settings/main'].importProfiles")
    check(prof and "IOL" in prof and prof["IOL"]["cols"]["ticker"] == "simbolo", "se guardó el perfil de columnas de IOL")
    imported = page.evaluate("Object.entries(window.__db).filter(([k,v])=>k.startsWith('ops/') && v.source==='import').map(([k,v])=>v)")
    nv = [o for o in imported if o["assetId"] == "NVDA"][0]
    check(nv["fxMep"] == SEED["fx/y2026"]["series"]["2026-10-01"]["mep"] and nv["price"] == 15600, "NVDA importada con precio 15.600 y MEP del 01/10")
    # segunda vez: todo duplicado
    page.locator('.side [data-nav="operaciones"]').click()
    page.get_by_role("button", name="Importar extracto").click()
    page.locator("#imp-file").set_input_files(XLSX_FILE)
    expect(page.get_by_text("2 · Columnas")).to_be_visible()
    summ = page.locator("section.panel").nth(2).locator(".sec-title small").inner_text()
    check("4 ya cargadas" in summ, f"reimportar el mismo archivo: detecta 4 ya cargadas ({summ})")

    # --- Exportar y restaurar ---
    page.locator('.side [data-nav="ajustes"]').click()
    page.get_by_role("button", name="Exportar a Excel").click()
    expect(page.locator(".toast").last).to_contain_text("Excel descargado")
    info = page.evaluate("""(()=>{const d=window.__downloads[window.__downloads.length-1];const wb=XLSX.read(new Uint8Array(d.data),{type:'array'});
       const ops=XLSX.utils.sheet_to_json(wb.Sheets['Operaciones'],{header:1});return {name:d.filename,sheets:wb.SheetNames,ops:ops.length-1}})()""")
    check(info["name"].endswith(".xlsx") and info["sheets"] == ["Posiciones", "Cerradas", "Operaciones", "Precios", "Dólar"] and info["ops"] == n_ops_after, f"Excel con 5 hojas y {n_ops_after} operaciones")
    page.get_by_role("button", name="Operaciones en CSV").click()
    csvd = page.evaluate("window.__downloads[window.__downloads.length-1]")
    check(csvd["filename"].endswith(".csv") and csvd["data"].split("\r\n")[0].lstrip("﻿").startswith("fecha;tipo;activo"), "CSV de operaciones")
    page.get_by_role("button", name="Descargar respaldo (JSON)").click()
    backup = page.evaluate("window.__downloads[window.__downloads.length-1].data")
    bpath = R / "test" / "shots3" / "respaldo.json"; bpath.write_text(backup)

    c2 = b.new_context(viewport={"width": 1280, "height": 900}, locale="es-AR")
    p2 = c2.new_page(); p2.on("pageerror", lambda e: errors.append(str(e)))
    p2.goto(URL + "#ajustes"); p2.wait_for_timeout(300)
    p2.locator("#restore-file").set_input_files(str(bpath))
    expect(p2.get_by_role("button", name="Restaurar")).to_be_visible()
    p2.get_by_role("button", name="Restaurar").click()
    expect(p2.locator(".toast").last).to_contain_text("Respaldo restaurado", timeout=8000)
    n2 = p2.evaluate("Object.keys(window.__db).filter(k=>k.startsWith('ops/')).length")
    a2 = p2.evaluate("Object.keys(window.__db).filter(k=>k.startsWith('assets/')).length")
    check(n2 == n_ops_after and a2 == 5, f"restauración en una base vacía: {n2} operaciones y {a2} activos")
    flows2 = p2.evaluate("(window.__db['assets/GD35D']||{}).flows")
    check(flows2 and len(flows2) == 20, "la restauración conserva el flujo del bono")
    c2.close()

    # --- celular ---
    for name, view, scheme in [("06_cel_ficha", "activo-GD35D", "light"), ("07_cel_rentafija_oscuro", "rentafija", "dark"), ("08_cel_importar", "importar", "light")]:
        c3 = b.new_context(viewport={"width": 390, "height": 844}, color_scheme=scheme, locale="es-AR", device_scale_factor=2)
        c3.add_init_script("window.__seed = " + json.dumps(page.evaluate("window.__db")))
        p3 = c3.new_page(); p3.on("pageerror", lambda e: errors.append(str(e)))
        p3.goto(URL + "#" + view); p3.wait_for_timeout(400)
        if view == "importar":
            p3.locator("#imp-file").set_input_files(XLSX_FILE); p3.wait_for_timeout(300)
        sw = p3.evaluate("document.documentElement.scrollWidth"); cw = p3.evaluate("document.documentElement.clientWidth")
        check(sw <= cw + 1, f"{name}: sin scroll horizontal ({sw}/{cw})")
        p3.screenshot(path=str(SHOTS / (name + ".png")), full_page=True)
        c3.close()

    check(not errors, "sin errores de consola" + ("" if not errors else ": " + " | ".join(errors[:5])))
    b.close()

print("\nRESULTADO:", "TODO OK" if not fails else f"{len(fails)} FALLAS")
for f in fails: print(" -", f)
sys.exit(1 if fails else 0)
