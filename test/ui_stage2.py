"""Etapa 2: Variaciones, Evolución, Actualizador y colores, con datos reales del Actualizador.
Los valores esperados se calculan acá en Python, en forma independiente del motor JS."""
import json, pathlib, sys, datetime
from playwright.sync_api import sync_playwright, expect

R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SHOTS = R / "test" / "shots2"; SHOTS.mkdir(exist_ok=True)
SEED = json.load(open(R / "test" / "fixtures" / "seed_etapa2.json"))
fails = []
def check(cond, msg):
    print(("  OK  " if cond else "  FALLA ") + msg)
    if not cond: fails.append(msg)

def series(t): return SEED[f"prices/{t}"]["series"]
FX = {**SEED["fx/y2025"]["series"], **SEED["fx/y2026"]["series"]}
def d(s): return datetime.date.fromisoformat(s)
def price_le(ser, date, tol=None):
    ds = sorted(k for k in ser if k <= date)
    if not ds: return None
    k = ds[-1]
    if tol is not None and (d(date) - d(k)).days > tol: return None
    return k, ser[k]
def fx_le(date): k = sorted(x for x in FX if x <= date)[-1]; return k, FX[k]["mep"]
def in_mep(t, k_date, rec):
    cur = SEED[f"assets/{t}"]["priceCurrency"]
    v = rec["p"] / (rec.get("k") or 1)
    if cur == "ARS": v = v / fx_le(k_date)[1]
    return v
def variation(t, target, today):
    s = series(t); now = price_le(s, today); ref = price_le(s, target, 7)
    if not now or not ref: return None
    return in_mep(t, *now) / in_mep(t, *ref) - 1
def fpct(v, dec=1):
    r = abs(v * 100)
    if round(r, dec) == 0: return "0,0%"
    sgn = "+" if v > 0 else "−"
    return sgn + f"{r:.{dec}f}".replace(".", ",") + "%"
def add_months(s, n):
    y, m, dd = map(int, s.split("-")); m0 = m - 1 + n; y += m0 // 12; m0 %= 12
    import calendar; last = calendar.monthrange(y, m0 + 1)[1]
    return f"{y}-{m0+1:02d}-{min(dd,last):02d}"
def refs(today):
    t = d(today)
    return {"w1": (t - datetime.timedelta(days=7)).isoformat(), "m1": add_months(today, -1), "m3": add_months(today, -3), "ytd": f"{t.year-1}-12-31", "y1": add_months(today, -12)}
HOLD = {"NVDA": 20, "GD35D": 2000, "SPY": 30, "GGAL": 100}
BOUGHT = {"NVDA": "2025-09-01", "GD35D": "2025-09-01", "SPY": "2026-01-15", "GGAL": "2026-06-01"}
def value_at(date, tol=5):
    mep_date, mep = fx_le(date); total = 0
    for t, q in HOLD.items():
        if BOUGHT[t] > date: continue
        pr = price_le(series(t), date, tol)
        if not pr: return None
        rec = pr[1]; cur = SEED[f"assets/{t}"]["priceCurrency"]
        fac = 0.01 if t == "GD35D" else 1
        v = q * rec["p"] * fac
        total += v / mep if cur == "ARS" else v
    return total

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1360, "height": 900}, locale="es-AR")
    ctx.add_init_script("window.__seed = " + json.dumps(SEED))
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    TODAY = page.evaluate("(()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()")
    REFS = refs(TODAY)
    print("hoy (navegador):", TODAY, REFS)
    expect(page.locator(".hero")).to_be_visible()

    # --- Inicio: bloque de la semana ---
    check(page.get_by_text("Esta semana").is_visible(), "Inicio muestra el bloque 'Esta semana'")
    page.screenshot(path=str(SHOTS / "01_inicio.png"), full_page=True)

    # --- Variaciones ---
    page.locator('.side [data-nav="cartera"]').click(); page.locator('.subtabs [data-nav="variaciones"]').click()
    expect(page.locator("h1")).to_have_text("Variaciones")
    def cell(t, col):  # col index: 0 activo, 1 precio, 2..6 períodos
        return page.locator(f'tr.row[data-id="{t}"] td').nth(col).inner_text().strip()
    keys = ["w1", "m1", "m3", "ytd", "y1"]
    for t in ["NVDA", "SPY", "GGAL", "GD35D"]:
        for i, k in enumerate(keys):
            exp = variation(t, REFS[k], TODAY)
            got = cell(t, 2 + i)
            check(got == (fpct(exp) if exp is not None else "—"), f"{t} {k}: esperado {fpct(exp) if exp is not None else '—'}, pantalla {got}")
    spy_ytd = variation("SPY", REFS["ytd"], TODAY)
    check(spy_ytd > 0.10, f"SPY en el año positivo gracias al ajuste por ratio ({fpct(spy_ytd)}), no −61%")
    page.screenshot(path=str(SHOTS / "02_variaciones.png"), full_page=True)
    # detalle con ajuste por ratio
    page.locator('tr.row[data-id="SPY"]').click()
    det = page.locator("tr.detail").inner_text()
    check("ajustado por cambio de ratio" in det, "detalle de SPY muestra el ajuste por cambio de ratio")
    page.locator('tr.row[data-id="SPY"]').click()
    # período y top
    page.locator('[data-act="v-range"][data-v="y1"]').click()
    ups = page.locator(".mv").first.inner_text()
    exp_y1 = {t: variation(t, REFS["y1"], TODAY) for t in HOLD}
    best = max((v, t) for t, v in exp_y1.items() if v is not None)[1]
    check(best in ups.split("\n")[1], f"más subió en 1 año: {best}")
    page.locator("#v-mode").select_option("top"); page.locator("#v-n").select_option("3")
    check(page.locator("tbody tr.row").count() == 3, "modo 'los que más se movieron' con N=3 muestra 3")
    page.locator("#v-mode").select_option("thr")
    page.locator("#v-thr").fill("20")
    page.wait_for_timeout(100)
    exp_n = sum(1 for v in exp_y1.values() if v is not None and abs(v) >= 0.20)
    check(page.locator("tbody tr.row").count() == exp_n, f"umbral 20% en 1 año: {exp_n} activos")
    page.locator("#v-dir").select_option("down")
    exp_dn = sum(1 for v in exp_y1.values() if v is not None and v <= -0.20)
    check(page.locator("tbody tr.row").count() == exp_dn, f"umbral 20% solo bajas: {exp_dn}")
    page.locator("#v-mode").select_option("all")
    page.locator("#v-type").select_option("cedear")
    check(page.locator("tbody tr.row").count() == 1, "filtro por tipo CEDEAR: 1 (NVDA)")
    page.locator("#v-type").select_option("")
    # se recuerda el filtro tras recargar
    page.reload(); expect(page.locator("h1")).to_have_text("Variaciones")
    check(page.locator('[data-act="v-range"][data-v="y1"]').get_attribute("aria-pressed") == "true", "el período elegido se recuerda al recargar")

    # --- Evolución ---
    page.locator('.side [data-nav="evolucion"]').click()
    page.locator('[data-act="evo-range"][data-v="m3"]').click()
    cmp = page.locator(".cmp").inner_text()
    v0, v1 = value_at(REFS["m3"]), value_at(TODAY)
    exp_m3 = v1 / v0 - 1
    bs = SEED["bench/SPY"]["series"]
    def bret(tk):
        s = SEED[f"bench/{tk}"]["series"]; a = price_le(s, REFS["m3"], 7); z = price_le(s, TODAY, 5)
        return z[1]["p"] / a[1]["p"] - 1
    exp_spy = bret("SPY"); exp_ips = 0.55 * bret("ACWI") + 0.35 * bret("AGG") + 0.10 * bret("GLD")
    check(fpct(exp_m3) in cmp, f"rendimiento 3M de la cartera {fpct(exp_m3)} (V0 {v0:.2f} → V1 {v1:.2f})")
    check(fpct(exp_spy) in cmp, f"SPY 3M {fpct(exp_spy)}")
    check(fpct(exp_ips) in cmp, f"benchmark IPS 3M {fpct(exp_ips)}")
    n_pts = page.locator(".chartbox svg circle:has(title)").count()
    lo = min(BOUGHT.values())   # el gráfico arranca en la primera compra y suma un punto en cada fecha de operación
    dates = sorted({k for t in HOLD for k in series(t) if lo <= k <= TODAY} | {x for x in BOUGHT.values() if any(f <= x for f in FX)})
    exp_pts = sum(1 for dd in dates if value_at(dd, 4) is not None)
    check(n_pts == exp_pts, f"gráfico con {exp_pts} puntos completos (hay {n_pts})")
    check(page.locator(".cbar").count() == 4, "contribución por activo: 4 barras")
    page.screenshot(path=str(SHOTS / "03_evolucion.png"), full_page=True)

    # --- Precios: estado, ratio detectado, actualizar ---
    page.locator('.side [data-nav="cartera"]').click(); page.locator('.subtabs [data-nav="precios"]').click()
    tbl = page.locator("#prices-form").inner_text()
    check(tbl.count("Verificado") == 4, "los 4 precios figuran como verificados")
    page.locator('[data-act="set-ratio"][data-id="SPY"]').click()
    page.wait_for_timeout(150)
    check(page.evaluate("window.__db['assets/SPY'].ratio") == 60, "ratio detectado de SPY (60) guardado con un toque")
    page.screenshot(path=str(SHOTS / "04_precios.png"), full_page=True)
    page.locator('.side [data-act="update-prices"]').click()
    expect(page.locator(".upd.run")).to_be_visible()
    calls = page.evaluate("window.__mcpCalls")
    check(len(calls) == 1 and calls[0]["tool"] == "fire_trigger" and calls[0]["input"]["trigger_id"] == "trig_TEST", "dispara la tarea configurada")
    job = json.loads(calls[0]["input"]["text"])["job"]
    jd = page.evaluate(f"window.__db['{job}']")
    check(sorted(i["id"] for i in jd["items"]) == sorted(HOLD), "el pedido incluye las 4 posiciones")
    need_by = {i["id"]: i["need"] for i in jd["items"]}
    print("   need:", need_by, "bench:", jd["bench"])
    check(all("last" in v for v in need_by.values()), "siempre pide el último cierre")
    check(page.locator('.side [data-act="update-prices"]').is_disabled(), "el botón se desactiva mientras corre")
    expect(page.locator(".toast").last).to_contain_text("Precios actualizados", timeout=5000)
    expect(page.locator(".upd.ok")).to_be_visible()
    check(True, "al terminar avisa y muestra el resumen")
    # error de conector
    page.evaluate("window.__mcpFail='server_not_connected'")
    page.locator('.side [data-act="update-prices"]').click()
    expect(page.locator(".toast.err").last).to_contain_text("Claude Code Remote")
    check(True, "sin conector: mensaje con la solución")
    page.evaluate("window.__mcpFail=null")

    # --- celular y oscuro ---
    for name, scheme, view in [("05_cel_variaciones", "light", "variaciones"), ("06_cel_evolucion_oscuro", "dark", "evolucion"), ("07_cel_inicio_oscuro", "dark", "inicio")]:
        c2 = b.new_context(viewport={"width": 390, "height": 844}, color_scheme=scheme, locale="es-AR", device_scale_factor=2)
        c2.add_init_script("window.__seed = " + json.dumps(SEED))
        p2 = c2.new_page(); p2.on("pageerror", lambda e: errors.append(str(e)))
        p2.goto(URL + "#" + view); p2.wait_for_timeout(400)
        sw = p2.evaluate("document.documentElement.scrollWidth"); cw = p2.evaluate("document.documentElement.clientWidth")
        check(sw <= cw + 1, f"{name}: sin scroll horizontal ({sw}/{cw})")
        p2.screenshot(path=str(SHOTS / (name + ".png")), full_page=True)
        if view == "variaciones":
            chips = p2.locator('.vc-head[data-id="SPY"]').locator("xpath=..").locator(".vc-chip .heat").all_inner_texts()
            check(chips == [fpct(variation("SPY", REFS[k], TODAY)) for k in keys], f"celular: tarjeta SPY con las 5 variaciones visibles {chips}")
            p2.locator("#tab-mas").click(); p2.wait_for_timeout(150)
            check(p2.locator(".more-sheet").is_visible(), "celular: 'Más' abre el menú")
            p2.locator('.more-sheet [data-nav="operaciones"]').click(); p2.wait_for_timeout(150)
            check(p2.locator("h1").inner_text() == "Operaciones", "celular: desde 'Más' se llega a Operaciones")
            check(p2.locator("#tab-mas").get_attribute("aria-current") == "page", "celular: 'Más' queda marcado")
        c2.close()

    check(not errors, "sin errores de consola" + ("" if not errors else ": " + " | ".join(errors[:5])))
    b.close()

print("\nRESULTADO:", "TODO OK" if not fails else f"{len(fails)} FALLAS")
for f in fails: print(" -", f)
sys.exit(1 if fails else 0)
