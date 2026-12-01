"""Etapa 5: Informes (Analista), noticias en la Ficha, Diario de tesis (borrador del Analista, manual, seguimiento con IA, cierre),
revisión post-venta con IA, resumen del período en Inicio, herramientas del Asistente y celular."""
import json, pathlib, sys
from playwright.sync_api import sync_playwright, expect

R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SHOTS = R / "test" / "shots5"; SHOTS.mkdir(exist_ok=True)
SEED = json.load(open(R / "test" / "fixtures" / "seed_etapa3.json"))
SEED["config/worker"]["analystTriggerId"] = "trig_analista_test"
# posición cerrada (KO) con su tesis, para la revisión post-venta
SEED["assets/KO"] = {"ticker": "KO", "name": "Coca-Cola", "type": "cedear", "priceCurrency": "ARS", "ratio": 5}
SEED["fx/y2026"]["series"].update({"2026-03-02": {"mep": 1450, "src": "test"}, "2026-08-03": {"mep": 1300, "src": "test"}})
SEED["ops/k1"] = {"date": "2026-03-02", "type": "buy", "assetId": "KO", "broker": "IOL", "qty": 10, "price": 20000, "currency": "ARS", "fxMep": 1450, "fees": 0, "seq": 50}
SEED["ops/k2"] = {"date": "2026-08-03", "type": "sell", "assetId": "KO", "broker": "IOL", "qty": 10, "price": 23000, "currency": "ARS", "fxMep": 1300, "fees": 0, "seq": 51}
SEED["theses/tesis-ko-1"] = {"assetId": "KO", "status": "vigente", "origin": "manual", "date": "2026-03-02", "story": "Defensiva con dividendos crecientes.", "needs": "Que mantenga márgenes.", "risks": "Caída de volúmenes.", "review": ["Margen operativo debajo de 28%"],
                              "scores": {"buffett": {"s": 4, "why": "Marca"}, "graham": {"s": 3, "why": "PER alto"}, "lynch": {"s": 3, "why": "Estable"}}, "synthesis": "Calidad sin margen de seguridad."}
fails = []
def check(cond, msg):
    print(("  OK  " if cond else "  FALLA ") + msg)
    if not cond: fails.append(msg)
def last_job(page):
    calls = page.evaluate("window.__mcpCalls"); c = calls[-1]
    return c, page.evaluate(f"window.__db['{json.loads(c['input']['text'])['job']}']")

AI_REPLY = r"""window.__aiReply = function(input, opts, results){
  var t = typeof input === 'string' ? input : JSON.stringify(input);
  if (t.indexOf('seguimiento del diario') >= 0) return {resumen:'El precio subió desde la tesis; no hay datos de márgenes.', condiciones:[{texto:'Margen bruto del próximo trimestre por debajo de 70%', estado:'sin datos', nota:'La app no tiene márgenes.'},{texto:'Que la demanda de data centers siga', estado:'cumplida', nota:'El informe menciona resultados mejores.'}], alertas:['Resultados del 19/11']};
  if (t.indexOf('revisión post-venta') >= 0) return {cumplido:'Mantuvo márgenes durante la tenencia.', no_cumplido:'El dólar MEP bajó y licuó la ganancia en pesos.', leccion:'Mirar el efecto del tipo de cambio en CEDEARs antes de vender.'};
  if (t.indexOf('Escribí el resumen') >= 0) return '- La cartera rindió **+2,7%** contra SPY +1,3%.\n- GD35D explicó la mayor parte.';
  return 'Respuesta simulada.';
}; null"""

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1360, "height": 900}, locale="es-AR")
    ctx.add_init_script("window.__seed = " + json.dumps(SEED))
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL); expect(page.locator(".hero")).to_be_visible()
    page.evaluate(AI_REPLY)
    TODAY = page.evaluate("(()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()")

    # --- Navegación ---
    check(page.locator('.side [data-nav="informes"]').count() == 1 and page.locator('.side [data-nav="diario"]').count() == 1, "Informes y Diario en el menú")

    # --- Resumen del período (Inicio) ---
    expect(page.locator(".sumcard")).to_contain_text("Resumen de la semana")
    page.locator('[data-act="sum-gen"]').click()
    expect(page.locator(".sumtext")).to_contain_text("GD35D explicó", timeout=5000)
    call = page.evaluate("window.__aiCalls[window.__aiCalls.length-1]")
    data = json.loads(call["input"].split("DATOS:\n")[1])
    check(data["periodo"]["hasta"] == TODAY and "spy_pct" in data and "contribucion_usd" in data and "Nada binario" not in call["input"] and "nada binario" in call["input"], "el resumen se arma con los números del motor y las reglas del marco")
    s = page.evaluate("window.__db['summaries/w1']")
    check(s and s["text"].startswith("- La cartera") and s["from"] == data["periodo"]["desde"], "resumen guardado con su período")
    check(page.locator(".sumtext b").count() == 1 and page.locator(".sumtext li").count() == 2, "resumen con formato (negrita y viñetas)")
    page.locator('[data-act="sum-range"][data-v="m1"]').click()
    check("Generar resumen" in page.locator('[data-act="sum-gen"]').inner_text(), "otro período: todavía sin resumen")
    page.screenshot(path=str(SHOTS / "01_inicio_resumen.png"), full_page=False)

    # --- Informes ---
    page.locator('.side [data-nav="informes"]').click()
    expect(page.locator("h1")).to_have_text("Informes")
    check(page.get_by_text("Todavía no hay informes").count() == 1, "estado vacío explicado")
    page.locator('[data-act="news-range"][data-v="m1"]').click()
    page.locator('[data-act="news-cartera"]').click()
    c, j = last_job(page)
    held = sorted(page.evaluate("Object.keys(window.__db).filter(k=>k.startsWith('assets/')).map(k=>k.slice(7))"))
    check(c["input"]["trigger_id"] == "trig_analista_test" and j["type"] == "news" and j["scope"] == "cartera" and j["macro"] is True, "dispara al Analista (no al Actualizador) con un pedido de noticias y macro")
    check(sorted(i["id"] for i in j["items"]) == ["GD35D", "GGAL", "NVDA", "SPY"] and all("type" in i for i in j["items"]), f"pide las posiciones abiertas, sin la cerrada (KO) ({[i['id'] for i in j['items']]})")
    import datetime as _dt
    span = (_dt.date.fromisoformat(j["period"]["to"]) - _dt.date.fromisoformat(j["period"]["from"])).days
    check(j["period"]["to"] == TODAY and 28 <= span <= 31, f"período del último mes ({j['period']})")
    expect(page.locator(".report")).to_be_visible(timeout=5000)
    rep = page.locator(".report").inner_text()
    check("Lo más importante" in rep and "La Fed mantuvo la tasa" in rep, "muestra lo más importante")
    check(page.locator(".report a.cite").count() >= 8, f"citas numeradas enlazadas a la fuente ({page.locator('.report a.cite').count()})")
    check(page.locator('.report a.cite[href="https://www.reuters.com/a"]').first.inner_text() == "1", "la cita [s1] apunta a la fuente 1")
    check("El resto de tus activos" in rep and "sin noticias relevantes" in rep and "Contexto macro" in rep and "Renta fija" in rep and "Riesgo país" in rep, "activos sin novedades agrupados y secciones de macro y renta fija")
    page.locator(".srcs summary").click()
    check(page.locator(".srcs li").count() == 5, "lista de 5 fuentes con fecha")
    check("No es una recomendación" in rep, "aclaración: no es recomendación")
    page.screenshot(path=str(SHOTS / "02_informe.png"), full_page=True)

    # --- Ficha: noticias del activo ---
    page.locator(".report").get_by_role("button", name="NVDA", exact=True).first.click()
    expect(page.locator("h1")).to_contain_text("NVDA")
    check("presentó resultados" in page.locator("main").inner_text(), "la Ficha muestra la última noticia del activo con su fecha")
    page.locator('[data-act="news-asset"]').click()
    c, j = last_job(page)
    check(j["type"] == "news" and j["scope"] == "activo" and j["assetId"] == "NVDA" and j["macro"] is False and len(j["items"]) == 1, "Buscar noticias de un activo: pedido acotado al activo, sin macro")
    page.wait_for_timeout(1300)
    nrep = page.evaluate("Object.keys(window.__db).filter(k=>k.startsWith('reports/')).length")
    check(nrep == 2, "segundo informe guardado")
    page.locator('[data-act="rep-open"]').click()
    expect(page.locator("h1")).to_have_text("Informes")
    check("Noticias de NVDA" in page.locator(".report").inner_text(), "'ver informe' abre el informe del activo")

    # --- Diario: borrador del Analista ---
    page.locator('.side [data-nav="diario"]').click()
    expect(page.locator("h1")).to_have_text("Diario")
    check(page.get_by_text("Tu diario está vacío").count() == 0, "con la tesis de KO ya no está vacío")
    page.locator('[data-act="thesis-ask"]').click()
    page.locator("#ta-asset").select_option("NVDA")
    page.locator("#ta-notes").fill("Me interesa por data centers")
    page.locator('[data-act="thesis-ask-go"]').click()
    c, j = last_job(page)
    check(c["input"]["trigger_id"] == "trig_analista_test" and j["type"] == "thesis" and j["assetId"] == "NVDA" and j["assetType"] == "cedear" and j["userNotes"] == "Me interesa por data centers", "pide el borrador al Analista con el activo y tus ideas")
    expect(page.locator(".tcard", has_text="Del Analista")).to_be_visible(timeout=5000)
    card = page.locator(".tcard", has_text="Del Analista")
    check(card.locator(".stars").count() == 3 and "Borrador" in card.inner_text(), "tarjeta del borrador con los tres scores por separado")
    page.screenshot(path=str(SHOTS / "03_diario.png"), full_page=True)
    card.click()
    det = page.locator("main").inner_text()
    check("Borrador del Analista" in det and "Graham — margen de seguridad: inexistente" in det and "Buffett — DCF de owner earnings: sobrevaluado" in det, "detalle con valuación dual por separado")
    check("Datos que el Analista no pudo verificar" in det and "Capex de mantenimiento" in det, "muestra lo que no se pudo verificar")
    check(page.locator(".tsec .stars").count() == 3 and page.locator(".tsec .stars .on").nth(1).inner_text() == "★", "Graham 1★, sin promedio")
    page.screenshot(path=str(SHOTS / "04_tesis_borrador.png"), full_page=True)
    page.locator('[data-act="thesis-confirm"]').click()
    expect(page.locator(".pill.ok", has_text="Vigente").first).to_be_visible()
    check(page.evaluate("window.__db['theses/tesis-nvda-sim'].status") == "vigente", "confirmado como vigente")
    # seguimiento con IA
    page.locator('[data-act="thesis-check"]').click()
    expect(page.locator(".check")).to_be_visible(timeout=5000)
    call = page.evaluate("window.__aiCalls[window.__aiCalls.length-1]")
    check("Margen bruto del próximo trimestre" in call["input"] and '"sin datos"' in call["input"] and "comprar, vender ni mantener" in call["input"], "el seguimiento manda la tesis y la regla de no recomendar")
    check(page.locator(".conds li").count() == 2 and page.locator(".conds .pill.ok").count() == 1, "condiciones con su estado")
    check(len(page.evaluate("window.__db['theses/tesis-nvda-sim'].checks")) == 1, "seguimiento guardado en la tesis")
    page.locator('[data-act="thesis-back"]').click()

    # --- Tesis manual: validaciones y reemplazo ---
    page.locator('[data-act="thesis-new"]').click()
    page.locator("#th-assetId").select_option("NVDA")
    page.locator("#th-story").fill("Mi propia tesis de NVDA.")
    page.locator("#th-s-buffett").select_option("4")
    page.get_by_role("button", name="Guardar", exact=True).click()
    errtxt = page.locator("#overlay").inner_text()
    check("van los tres scores" in errtxt and "Graham, Lynch" in errtxt and "síntesis" in errtxt, "vigente exige los tres scores y la síntesis")
    page.locator("#th-s-graham").select_option("2"); page.locator("#th-s-lynch").select_option("3")
    page.locator("#th-synthesis").fill("Calidad alta, precio exigente.")
    page.locator("#th-review").fill("PER forward > 40\nResultados del 19/11")
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Tesis guardada")
    th = page.evaluate("Object.values(window.__db).filter(v=>v && v.assetId==='NVDA' && v.origin==='manual')[0]")
    check(th and th["status"] == "vigente" and th["scores"]["graham"]["s"] == 2 and th["review"] == ["PER forward > 40", "Resultados del 19/11"] and th["price"]["p"] > 0, "tesis manual guardada con scores, condiciones y precio del día")
    check(page.evaluate("window.__db['theses/tesis-nvda-sim'].status") == "reemplazada", "la vigente anterior de NVDA pasa a reemplazada")
    # cerrar con nota
    page.locator('[data-act="thesis-close"]').click()
    page.locator("#th-closenote").fill("Cambió el escenario")
    page.locator('[data-act="thesis-close-go"]').click()
    page.wait_for_timeout(150)
    th2 = page.evaluate("Object.values(window.__db).filter(v=>v && v.assetId==='NVDA' && v.origin==='manual')[0]")
    check(th2["status"] == "cerrada" and th2["closeNote"] == "Cambió el escenario", "cerrar la tesis con nota")

    # --- Revisión post-venta ---
    page.locator('.side [data-nav="cartera"]').click()
    btn = page.locator('[data-act="review-open"][data-id="KO"]')
    check(btn.inner_text() == "Escribir revisión", "Cartera: la posición cerrada ofrece escribir la revisión")
    btn.click()
    prev = page.locator("#overlay .preview").inner_text()
    check("02/03/2026 → 03/08/2026" in prev and "SPY" in prev and "Tesis del 02/03/2026" in prev, "la revisión muestra el período, el resultado, SPY y la tesis")
    page.locator('[data-act="review-ai"]').click()
    expect(page.locator("#rv-lesson")).to_have_value("Mirar el efecto del tipo de cambio en CEDEARs antes de vender.", timeout=5000)
    call = page.evaluate("window.__aiCalls[window.__aiCalls.length-1]")
    d = json.loads(call["input"].split("DATOS:\n")[1])
    check(d["activo"] == "KO" and len(d["operaciones"]) == 2 and d["tesis"]["historia"].startswith("Defensiva") and "nada de juzgar" in call["input"], "borrador con IA usa operaciones, tesis y la regla de no juzgar")
    check(page.locator("#rv-close").is_checked(), "ofrece cerrar la tesis vigente")
    page.screenshot(path=str(SHOTS / "05_revision.png"), full_page=False)
    page.get_by_role("button", name="Guardar revisión").click()
    expect(page.locator(".toast").last).to_contain_text("Revisión guardada")
    rv = page.evaluate("window.__db['reviews/rev-ko-20260803']")
    check(rv and rv["lesson"].startswith("Mirar") and rv["aiDraft"] is True and rv["thesisId"] == "tesis-ko-1" and isinstance(rv["resultUSD"], (int, float)), "revisión guardada con resultado y tesis vinculada")
    check(page.evaluate("window.__db['theses/tesis-ko-1'].status") == "cerrada", "la tesis de KO quedó cerrada")
    check(page.locator('[data-act="review-open"][data-id="KO"]').inner_text() == "Ver revisión", "Cartera: ahora dice 'Ver revisión'")
    page.locator('.side [data-nav="diario"]').click()
    page.locator('[data-act="diario-tab"][data-v="revisiones"]').click()
    check("Revisada" in page.locator(".tlist").inner_text() and "Lección:" in page.locator(".tlist").inner_text(), "Diario › Revisiones muestra la lección")

    # --- Asistente: herramientas nuevas ---
    page.locator('.side [data-nav="asistente"]').click()
    page.evaluate("window.__aiTools=[{name:'noticias',input:{activo:'NVDA'}},{name:'tesis',input:{}}]; window.__aiReply=function(){return 'ok'}; null")
    page.locator("#chat-text").fill("¿Qué novedades hubo?"); page.locator("#chat-text").press("Enter")
    expect(page.locator(".msg.ai").last).to_contain_text("ok")
    res = page.evaluate("window.__aiToolResults")
    nw = [x for x in res if x["name"] == "noticias"][0]["result"]; ts = [x for x in res if x["name"] == "tesis"][0]["result"]
    check(nw["activos"][0]["activo"] == "NVDA" and "[s" not in nw["activos"][0]["texto"] and nw["activos"][0]["fuentes"] == ["Reuters", "CNBC"], "herramienta 'noticias': texto limpio con nombres de fuentes")
    check("error" in ts or all(t["estado"] in ("vigente", "borrador") for t in ts["tesis"]), "herramienta 'tesis': vigentes y borradores")
    page.evaluate(AI_REPLY); page.evaluate("window.__aiTools=[]")

    # --- celular ---
    shots = [("06_cel_informe", "informes", "light", None), ("07_cel_diario", "diario", "dark", None), ("08_cel_tesis", "diario", "light", "tesis-nvda-sim"), ("09_cel_ficha", "activo-NVDA", "light", None)]
    for name, view, scheme, tid in shots:
        c3 = b.new_context(viewport={"width": 390, "height": 844}, color_scheme=scheme, locale="es-AR", device_scale_factor=2)
        c3.add_init_script("window.__seed = " + json.dumps(page.evaluate("window.__db")))
        p3 = c3.new_page(); p3.on("pageerror", lambda e: errors.append(str(e)))
        p3.goto(URL + "#" + view); p3.wait_for_timeout(400)
        if tid: p3.locator(f'[data-act="thesis-open"][data-id="{tid}"]').click(); p3.wait_for_timeout(200)
        sw = p3.evaluate("document.documentElement.scrollWidth"); cw = p3.evaluate("document.documentElement.clientWidth")
        check(sw <= cw + 1, f"{name}: sin scroll horizontal ({sw}/{cw})")
        p3.screenshot(path=str(SHOTS / (name + ".png")), full_page=True)
        c3.close()

    check(not errors, "sin errores de consola" + ("" if not errors else ": " + " | ".join(errors[:5])))
    b.close()

print("\nRESULTADO:", "TODO OK" if not fails else f"{len(fails)} FALLAS")
for f in fails: print(" -", f)
sys.exit(1 if fails else 0)
