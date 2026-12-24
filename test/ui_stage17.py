"""Etapa 17: Tesis de activos (antes Diario) con niveles de compra y venta, alertas en Inicio y en el menú,
clasificación compartida con el IPS y sin Eje 2. Datos inventados sobre el paquete de precios real. Capturas en test/shots17/."""
import json, sys, pathlib
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
BUNDLE = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/cartera-datos/data/bundle.json"
SHOTS = R / "test" / "shots17"; SHOTS.mkdir(exist_ok=True)
B = json.load(open(BUNDLE)); mep = B["fx"]["mep"]
def last(ser): k = sorted(ser)[-1]; v = ser[k]; return v["p"] if isinstance(v, dict) else v
def near(ser, d): ks = sorted(k for k in ser if k <= d); v = ser[ks[-1]]; return v["p"] if isinstance(v, dict) else v
brk = last(B["px"]["BRK-B"]); nvda = last(B["px"]["NVDA"])
REFD = "2026-09-01"; spy0 = near(B["px"]["SPY"], REFD); brk0 = near(B["px"]["BRK-B"], REFD); spyN = last(B["px"]["SPY"])
import datetime as _dt
_yrs = (_dt.date.fromisoformat(sorted(B["px"]["BRK-B"])[-1]) - _dt.date.fromisoformat(REFD)).days / 365.25
RATE = 10
TRIG = brk0 * (spyN / spy0) * max((1 + RATE / 100) ** _yrs, 1.05)   # lo que la app tiene que mostrar como «Hoy salta en»
TRIG15 = brk0 * (spyN / spy0) * max((1 + RATE / 100) ** _yrs, 1.15)  # con mínimo propio de 15 %
seed = {
    "settings/main": {"brokers": ["IOL", "Balanz"]},
    "config/backup": {"ultimo": "2099-01-01T00:00:00Z"},
    "assets/BRKB": {"ticker": "BRKB", "name": "CEDEAR Berkshire Hathaway Inc.", "type": "cedear", "priceCurrency": "ARS", "underlying": "BRK.B", "lynch": "Estables", "block": "Acciones-Desarrolladas"},
    "assets/NVDA": {"ticker": "NVDA", "name": "CEDEAR NVIDIA", "type": "cedear", "priceCurrency": "ARS", "lynch": "Alto crecimiento", "block": "Acciones-Desarrolladas"},
    "assets/GGAL": {"ticker": "GGAL", "name": "Grupo Galicia", "type": "accion_ar", "priceCurrency": "ARS", "lynch": "Cíclicas", "block": "Acciones-EM", "geo": "Argentina"},
    "assets/GLD": {"ticker": "GLD", "name": "CEDEAR SPDR Gold", "type": "cedear_etf", "priceCurrency": "ARS", "block": "Oro / activos reales"},
    # BRKB: venta a 5 % arriba del precio (alerta "cerca"); NVDA: compra por encima del precio (en zona); GGAL sin tesis
    "theses/tesis-brkb-1": {"assetId": "BRKB", "status": "vigente", "date": "2026-09-01", "summary": "Holding con el balance más sólido de la cartera; el riesgo es la sucesión.", "why": "Barato contra su historia.", "horizon": "1 año",
                            "reaffirm": ["Recompras bajo Abel"], "invalidate": ["Mala asignación de capital bajo Abel"], "levels": {"buy": [{"p": round(brk * 0.8, 2), "horizon": "1 año"}], "sell": [{"p": round(brk * 1.05, 2), "kind": "venta", "horizon": "1 año"}, {"mode": "rel", "rate": RATE, "kind": "parcial", "ref": {"date": REFD, "p": brk0, "m": spy0, "sym": "SPY"}}]},
                            "scores": {"buffett": {"s": 5}, "graham": {"s": 3}, "lynch": {"s": 4}}, "synthesis": "Prueba.", "eje2": "convicción", "lynch": "Estables"},
    "theses/tesis-nvda-1": {"assetId": "NVDA", "status": "borrador", "date": "2026-09-01", "summary": "Infraestructura de IA.", "levels": {"buy": [{"p": round(nvda * f, 2)} for f in (1.02, 1.03, 1.04, 1.05, 1.06)], "sell": [{"p": round(nvda * 1.6, 2)}]}},
}
for i, (d, a, q) in enumerate([("2026-04-20", "BRKB", 25), ("2026-10-05", "NVDA", 20), ("2026-03-02", "GGAL", 100), ("2026-05-02", "GLD", 10)]):
    seed["ops/o%d" % i] = {"seq": i + 1, "date": d, "type": "buy", "assetId": a, "broker": "IOL", "qty": q, "price": near(B["hist"][a], d), "currency": "ARS", "source": "manual", "fxMep": near(mep, d), "fees": 0}

ok = True
def check(c, msg):
    global ok
    print(("OK  " if c else "MAL ") + msg); ok = ok and c
def wait_txt(pg, t, ms=15000): pg.wait_for_function("t => document.body.innerText.includes(t)", arg=t, timeout=ms)
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, vp, dark in [("escritorio", {"width": 1360, "height": 1000}, False), ("celular", {"width": 390, "height": 844}, True)]:
        ctx = b.new_context(viewport=vp, locale="es-AR", is_mobile=name == "celular", has_touch=name == "celular", color_scheme="dark" if dark else "light")
        ctx.add_init_script("window.__seed=" + json.dumps(seed) + ";window.__bundle=" + json.dumps(B) + ";")
        pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URL + "#inicio"); pg.wait_for_selector(".talert", timeout=30000)
        txt = pg.inner_text(".talert")
        check("BRKB" in txt and "Pasó tu nivel de venta parcial" in txt and "por año · mínimo" in txt and "contra el S&P 500" in txt, f"{name}: Inicio avisa que BRKB pasó su venta parcial relativa al mercado")
        check("NVDA" in txt and "En tu zona de compra" in txt and "tesis en borrador" in txt, f"{name}: Inicio avisa que NVDA está en zona de compra (borrador)")
        check("no una recomendación" in txt, f"{name}: la alerta aclara que no es una recomendación")
        check(pg.locator(".talert .tal").count() == 6 and "Ver todas (" in txt, f"{name}: Inicio muestra 6 alertas como máximo y «Ver todas» ({pg.locator('.talert .tal').count()})")
        pg.screenshot(path=str(SHOTS / f"inicio-{name}.png"), full_page=False)
        if name == "escritorio":
            bd = pg.locator('[data-badge="diario"]')
            nal = int(bd.inner_text() or 0)
            check(bd.is_visible() and nal >= 7, f"{name}: el menú «Tesis de activos» muestra el número de alertas ({nal})")
            check("Tesis de activos" in pg.inner_text("nav") and "Diario" not in pg.inner_text("nav"), f"{name}: el menú dice «Tesis de activos»")
        # detalle de la tesis
        pg.click('.talert .tal >> nth=0' if False else '.talert .tal:has-text("BRKB")')
        wait_txt(pg, "Niveles de precio")
        main = pg.inner_text("main")
        check("Holding con el balance" in main and "Plazo estimado: 1 año" in main and "Recompras bajo Abel" in main and "Mala asignación" in main, f"{name}: el detalle muestra tesis, plazo, qué la reafirma y qué la invalida")
        check("Categoría Lynch: Estables" in main and "Acciones-Desarrolladas" in main and "IPS" in main, f"{name}: la clasificación sale del activo (la misma del IPS)")
        check("Eje 2" not in main and "tratamiento" not in main.lower() and "convicción" not in main.lower(), f"{name}: no aparece el Eje 2")
        check("BRK-B" in main and "Precio actual" in main, f"{name}: los niveles se comparan con el precio de origen (BRK-B)")
        want = ("%.2f" % TRIG).replace(".", ",")
        check("+10% por año · mínimo 5% (general) · contra el S&P 500" in main and want in main, f"{name}: venta relativa con su meta, el mínimo general y «Hoy salta en» US$ {want}")
        check("contra el mercado" in main and "Empezar de nuevo desde hoy" in main, f"{name}: muestra el movimiento contra el mercado y el botón para reiniciar")
        if name == "escritorio":
            pg.click('[data-act="thesis-edit"]'); pg.wait_for_selector("#th-ls-x-1")
            check(pg.get_attribute("#th-ls-x-1", "placeholder") == "5 (general)" and not pg.is_disabled("#th-ls-x-1") and pg.is_disabled("#th-ls-x-0"), "el mínimo muestra el general como ayuda y solo se habilita en la venta relativa")
            pg.fill("#th-ls-x-1", "150"); pg.click("#thesis-form button[type=submit]"); pg.wait_for_timeout(300)
            check("va de 0 a 100" in pg.inner_text("#thesis-form"), "rechaza un mínimo fuera de 0 a 100")
            pg.fill("#th-ls-x-1", "15"); pg.click("#thesis-form button[type=submit]"); wait_txt(pg, "Tesis guardada")
            lv = pg.evaluate("window.__db['theses/tesis-brkb-1'].levels.sell[1]") or {}
            check(lv.get("min") == 15 and lv.get("rate") == RATE, f"guarda el mínimo propio del nivel ({lv})")
            check((lv.get("ref") or {}).get("date") == REFD and abs((lv.get("ref") or {}).get("p", 0) - brk0) < 1e-6, f"cambiar solo el mínimo no reinicia el punto de partida ({lv.get('ref')})")
            pg.wait_for_selector(".lvtable")
            try: pg.wait_for_function("document.querySelector('main').innerText.includes('mínimo 15%')", timeout=5000)
            except Exception: pass
            main = pg.inner_text("main")
            want15 = ("%.2f" % TRIG15).replace(".", ",")
            check("+10% por año · mínimo 15% · contra el S&P 500" in main and want15 in main, f"el detalle lee «mínimo 15%» y «Hoy salta en» US$ {want15}")
            pg.click('[data-act="thesis-edit"]'); pg.wait_for_selector("#th-ls-x-1")
            check(pg.input_value("#th-ls-x-1") == "15", "al volver a editar, el mínimo se conserva")
            pg.click("#thesis-form button[type=submit]"); wait_txt(pg, "Tesis guardada")
            check(pg.evaluate("window.__db['theses/tesis-brkb-1'].levels.sell[1].min") == 15, "guardar sin cambios conserva el mínimo")
            pg.wait_for_selector(".lvtable")
        pg.screenshot(path=str(SHOTS / f"detalle-{name}.png"), full_page=True)
        ov = pg.evaluate("document.documentElement.scrollWidth - window.innerWidth"); check(ov <= 1, f"{name}: detalle sin desborde ({ov}px)")
        pg.click('[data-act="thesis-back"]'); pg.wait_for_timeout(200)
        if not pg.query_selector(".sglist"): pg.click('[data-act="diario-tab"][data-v="seguimiento"]')
        pg.wait_for_selector(".sglist")
        sg = pg.inner_text(".sglist")
        check("BRKB" in sg and "NVDA" in sg and pg.locator(".sgbar .mk").count() >= 2, f"{name}: «Seguimiento de activos» muestra una barra por activo")
        check("contra el mercado" in sg, f"{name}: cada fila muestra el movimiento contra el mercado")
        pg.click('[data-act="seg-filter"][data-v="compra"]'); pg.wait_for_timeout(200)
        sgc = pg.inner_text("main")
        check("NVDA" in sgc and "BRKB" not in pg.inner_text(".sglist"), f"{name}: el filtro «Cerca de compra» deja solo NVDA")
        pg.click('[data-act="seg-filter"][data-v="todos"]'); pg.wait_for_timeout(150)
        pg.screenshot(path=str(SHOTS / f"seguimiento-{name}.png"), full_page=True)
        ov = pg.evaluate("document.documentElement.scrollWidth - window.innerWidth"); check(ov <= 1, f"{name}: seguimiento sin desborde ({ov}px)")
        # buscador y filtros (Etapa 17.3)
        tks = lambda sel: pg.locator(sel + " .tk").all_inner_texts()
        pg.fill("#tf-q", "berk"); pg.wait_for_timeout(150)
        check(tks(".sglist") == ["BRKB"] and pg.evaluate("document.activeElement.id") == "tf-q", f"{name}: el buscador filtra por nombre y conserva el foco")
        pg.fill("#tf-q", "zzz"); pg.wait_for_timeout(150)
        check("Ningún activo coincide" in pg.inner_text("main"), f"{name}: avisa cuando no hay resultados")
        pg.click('.thtools [data-act="th-clear"]'); pg.wait_for_timeout(150)
        check(len(tks(".sglist")) == 2, f"{name}: «Limpiar» vuelve a mostrar todos")
        pg.select_option("#tf-lynch", "Estables"); pg.wait_for_timeout(150)
        check(tks(".sglist") == ["BRKB"], f"{name}: filtra por categoría")
        pg.select_option("#tf-lynch", "")
        pg.click('[data-act="diario-tab"][data-v="tesis"]'); pg.wait_for_selector(".tlist")
        pg.select_option("#tf-status", "borrador"); pg.wait_for_timeout(150)
        check(tks(".tlist") == ["NVDA"], f"{name}: en Tesis filtra por estado")
        pg.select_option("#tf-status", ""); pg.fill("#tf-q", "nvda"); pg.press("#tf-q", "Enter"); pg.wait_for_selector(".lvtable")
        check("Tesis de NVDA" in pg.inner_text("main"), f"{name}: Enter abre el primer resultado")
        pg.click('[data-act="thesis-back"]'); pg.wait_for_selector("#tf-q"); pg.fill("#tf-q", ""); pg.wait_for_selector(".tlist")
        pg.click('.tlist [data-act="thesis-open"]:has-text("BRKB")'); pg.wait_for_selector(".lvtable")
        if name == "escritorio":
            # nueva tesis de GGAL: clasificación compartida, niveles y validaciones
            pg.click('[data-act="thesis-back"]'); pg.wait_for_selector('[data-act="thesis-new"]'); pg.click('[data-act="thesis-new"]')
            pg.wait_for_selector("#th-assetId"); pg.select_option("#th-assetId", "GGAL"); pg.wait_for_timeout(200)
            check(pg.input_value("#th-alynch") == "Cíclicas" and pg.input_value("#th-ablock") == "Acciones-EM", "al elegir el activo trae su categoría y bloque")
            check("dólar MEP" in pg.inner_text("#thesis-form") and "Precio actual" in pg.inner_text("#thesis-form"), "los niveles indican la unidad (pesos ÷ MEP) y el precio actual")
            pg.select_option("#th-alynch", "Recuperables"); pg.select_option("#th-status", "vigente")
            pg.fill("#th-summary", "Banco argentino líder; la tesis es la normalización del crédito.")
            pg.select_option("#th-lb-m-0", "precio"); pg.select_option("#th-ls-m-0", "precio"); pg.select_option("#th-ls-m-1", "precio")
            pg.fill("#th-lb-p-0", "3,5"); pg.fill("#th-ls-p-0", "3,2")
            pg.click("#thesis-form button[type=submit]"); pg.wait_for_timeout(300)
            check("quedaría por encima de uno de venta" in pg.inner_text("#thesis-form"), "rechaza un nivel de compra por encima del de venta")
            check("tres scores" in pg.inner_text("#thesis-form"), "una tesis vigente de empresa pide los tres scores")
            pg.fill("#th-lb-p-0", "2,4"); pg.fill("#th-ls-p-0", "4,5"); pg.select_option("#th-ls-k-0", "parcial"); pg.fill("#th-ls-p-1", "6"); pg.select_option("#th-status", "borrador")
            pg.fill("#th-reaffirm", "Crece la cartera de préstamos\nBaja la mora"); pg.fill("#th-invalidate", "Corte del dividendo"); pg.fill("#th-horizon", "2 años")
            pg.click("#thesis-form button[type=submit]"); pg.wait_for_timeout(600)
            wait_txt(pg, "Tesis guardada")
            th = [v for k, v in pg.evaluate("window.__db").items() if k.startswith("theses/") and v.get("assetId") == "GGAL"]
            g = th[0] if th else {}
            check(g.get("levels") == {"buy": [{"p": 2.4, "note": ""}], "sell": [{"p": 4.5, "kind": "parcial", "note": ""}, {"p": 6, "kind": "venta", "note": ""}]}, f"guarda los niveles en número ({g.get('levels')})")
            check(g.get("reaffirm") == ["Crece la cartera de préstamos", "Baja la mora"] and g.get("invalidate") == ["Corte del dividendo"] and g.get("horizon") == "2 años", "guarda qué la reafirma, qué la invalida y el plazo")
            check("eje2" not in g and "_lynch" not in g and "_block" not in g, "la tesis no guarda Eje 2 ni campos temporales")
            check(pg.evaluate("window.__db['assets/GGAL'].lynch") == "Recuperables", "cambiar la categoría en la tesis cambia el activo (lo que usa el IPS)")
            # ETF: vigente sin scores
            pg.click('[data-act="thesis-back"]'); pg.wait_for_selector('[data-act="thesis-new"]'); pg.click('[data-act="thesis-new"]')
            pg.wait_for_selector("#th-assetId"); pg.select_option("#th-assetId", "GLD"); pg.wait_for_timeout(200)
            check(pg.input_value("#th-etf") == "1", "un CEDEAR ETF se propone como «ETF o fondo»")
            pg.select_option("#th-bench", "GLD" if "GLD" in B["px"] else "QQQ"); pg.wait_for_timeout(200)
            pg.fill("#th-summary", "Cobertura en oro."); pg.fill("#th-lb-p-0", "15"); pg.fill("#th-ls-p-0", "12")
            pg.click("#thesis-form button[type=submit]"); wait_txt(pg, "Tesis guardada")
            gl = [v for k, v in pg.evaluate("window.__db").items() if k.startswith("theses/") and v.get("assetId") == "GLD"]
            check(gl and gl[0].get("status") == "vigente" and gl[0].get("etf") is True, "un ETF queda vigente sin los scores de empresa")
            glv = gl[0].get("levels", {}) if gl else {}
            bsym = "GLD" if "GLD" in B["px"] else "QQQ"
            b0 = (glv.get("buy") or [{}])[0]; s0 = (glv.get("sell") or [{}])[0]
            check(b0.get("mode") == "rel" and b0.get("pct") == -15 and (b0.get("ref") or {}).get("sym") == bsym and (b0.get("ref") or {}).get("p") > 0, f"compra relativa: «15» se guarda como −15% con su punto de partida ({b0})")
            check(s0.get("mode") == "rel" and s0.get("rate") == 12 and s0.get("ref") == b0.get("ref"), "venta relativa: 12% por año con el mismo punto de partida")
            check(pg.evaluate("window.__db['assets/GLD'].benchmark") == bsym, "el índice de referencia queda guardado en el activo")
            pg.screenshot(path=str(SHOTS / "lista-escritorio.png"), full_page=True)
            # margen en Ajustes: con 0 % solo cuentan los niveles alcanzados
            pg.evaluate("location.hash='ajustes'"); pg.click('[data-act="aj-tab"][data-v="precios"]'); pg.wait_for_timeout(300); pg.wait_for_selector("#tal-pct")
            pg.fill("#tal-pct", "0"); pg.dispatch_event("#tal-pct", "change"); wait_txt(pg, "Margen de las alertas de tesis")
            check(pg.evaluate("window.__db['settings/main'].thesisAlertPct") == 0, "el margen se guarda en los ajustes")
            pg.fill("#tal-min", "20"); pg.dispatch_event("#tal-min", "change"); wait_txt(pg, "Mínimo contra el mercado para vender: 20")
            check(pg.evaluate("window.__db['settings/main'].thesisMinRelPct") == 20, "el mínimo contra el mercado se guarda en los ajustes")
            pg.evaluate("location.hash='inicio'"); pg.wait_for_selector(".hero")
            t2 = pg.inner_text(".talert") if pg.locator(".talert").count() else ""
            check("NVDA" in t2 and "Cerca de" not in t2, "con margen 0 % quedan solo los niveles ya alcanzados")
            # ficha del activo
            pg.evaluate("location.hash='activo-BRKB'"); wait_txt(pg, "Precio actual")
            check("Venta" in pg.inner_text("main") and "tiene que subir" in pg.inner_text("main"), "la ficha muestra los niveles de la tesis y cuánto falta")
            lg = pg.inner_text(".legend")
            check("Compra (tesis)" in lg and "Venta parcial (tesis)" in lg and pg.locator('.tc-svg path[stroke-dasharray="6 5"]').count() >= 3, f"el gráfico de la ficha dibuja los niveles en línea punteada ({lg[:160]})")
            pg.screenshot(path=str(SHOTS / "ficha-escritorio.png"), full_page=False)
            # restaurar desde respaldo una tesis con mínimo propio
            rf = SHOTS / "restaurar_min.json"
            rf.write_text(json.dumps({"app": "Cartera JM", "schema": 2, "kind": "firestore", "exportedAt": "2026-12-23T12:00:00Z", "collections": {"theses": {"tesis-nvda-min": {"assetId": "NVDA", "status": "vigente", "etf": False, "date": REFD, "summary": "Prueba de restaurar.", "scores": {"buffett": {"s": 4}, "graham": {"s": 3}, "lynch": {"s": 3}}, "synthesis": "x", "levels": {"buy": [], "sell": [{"mode": "rel", "rate": 20, "kind": "venta", "min": 12}]}}}}}))
            pg.evaluate("location.hash='ajustes'"); pg.click('[data-act="aj-tab"][data-v="respaldo"]'); pg.wait_for_timeout(300); pg.wait_for_selector("#restore-file")
            pg.set_input_files("#restore-file", str(rf)); pg.wait_for_selector('[data-act="restore-go"]'); pg.click('[data-act="restore-go"]'); pg.wait_for_timeout(1500)
            check(pg.evaluate("(window.__db['theses/tesis-nvda-min'] || {}).levels.sell[0].min") == 12, "restaurar desde respaldo acepta el mínimo de los niveles")
            pg.evaluate("location.hash='activo-NVDA'"); wait_txt(pg, "Precio actual")
            check("mínimo 12%" in pg.inner_text("main"), "la ficha muestra el mínimo restaurado")
        else:
            pg.click('[data-act="thesis-back"]'); pg.wait_for_selector('[data-act="diario-tab"][data-v="tesis"]'); pg.click('[data-act="diario-tab"][data-v="tesis"]'); pg.wait_for_selector(".tlist")
            pg.screenshot(path=str(SHOTS / "lista-celular.png"), full_page=True)
            ov = pg.evaluate("document.documentElement.scrollWidth - window.innerWidth"); check(ov <= 1, f"{name}: lista sin desborde ({ov}px)")
            pg.click('[data-act="thesis-new"]'); pg.wait_for_selector("#th-assetId"); pg.select_option("#th-assetId", "BRKB"); pg.wait_for_timeout(200)
            pg.locator(".lvgrid").scroll_into_view_if_needed(); pg.screenshot(path=str(SHOTS / "form-celular.png"))
            ovf = pg.evaluate("(() => { const d = document.querySelector('.drawer'); return d.scrollWidth - d.clientWidth; })()"); check(ovf <= 1, f"{name}: formulario sin desborde ({ovf}px)")
        check(not errs, f"{name}: sin errores de JavaScript {errs[:2]}")
        ctx.close()
    b.close()
print("TODO OK" if ok else "HAY FALLAS"); sys.exit(0 if ok else 1)
