"""Etapa 4: control de calidad, importar con IA (PDF y captura) y Asistente, con IA simulada."""
import json, pathlib, sys
from playwright.sync_api import sync_playwright, expect

R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SHOTS = R / "test" / "shots4"; SHOTS.mkdir(exist_ok=True)
SEED = json.load(open(R / "test" / "fixtures" / "seed_etapa3.json"))
PDF = str(R / "test" / "fixtures" / "boleto.pdf"); PNG = str(R / "test" / "fixtures" / "tenencias.png")
fails = []
def check(cond, msg):
    print(("  OK  " if cond else "  FALLA ") + msg)
    if not cond: fails.append(msg)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1360, "height": 900}, locale="es-AR")
    ctx.add_init_script("window.__seed = sessionStorage.__keep ? JSON.parse(sessionStorage.__keep) : " + json.dumps(SEED))
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    expect(page.locator(".hero")).to_be_visible()

    # --- Control de calidad en el formulario ---
    page.locator('.side [data-nav="operaciones"]').click(); page.locator('main [data-act="new-op"]').first.click()
    page.locator("#fo-asset").fill("NVDA")
    page.locator("#fo-date").fill("2026-10-08")
    page.locator("#fo-qty").fill("1"); page.locator("#fo-price").fill("1553"); page.locator("#fo-mep").fill("1539")
    qc = page.locator(".qcbox").inner_text()
    check("Revisá antes de guardar" in qc and "cierre del 08/10/2026" in qc, "formulario: avisa precio con decimales corridos (1.553 vs 15.530)")
    page.locator("#fo-price").fill("15.500")
    check(page.locator(".qcbox").count() == 0, "formulario: precio correcto, sin aviso")
    page.locator("#fo-mep").fill("1700")
    check("dólar MEP cargado" in page.locator(".qcbox").inner_text(), "formulario: avisa MEP distinto del registrado")
    page.locator("#fo-price").fill("1553"); page.locator("#fo-mep").fill("1539")
    page.get_by_role("button", name="Guardar", exact=True).click()
    expect(page.locator(".toast").last).to_contain_text("Operación guardada")
    check(True, "los avisos no bloquean el guardado")
    page.screenshot(path=str(SHOTS / "00_qc_form.png"))
    page.locator('.side [data-nav="operaciones"]').click()
    check("1 operación para revisar" in page.locator(".alert").first.inner_text(), "Operaciones: aviso de 1 operación para revisar")
    page.get_by_role("button", name="Ver solo esas").click()
    check(page.locator("li.op").count() == 1, "filtro 'para revisar' muestra 1")
    page.locator('[data-act="qc-ok"]').click()
    expect(page.locator(".toast").last).to_contain_text("Marcada como revisada")
    page.wait_for_timeout(150)
    check(page.get_by_text("operación para revisar").count() == 0, "marcada como revisada: desaparece el aviso")

    # --- Importar con IA: PDF con texto ---
    page.get_by_role("button", name="Importar extracto").click()
    page.locator('[data-act="imp-mode"][data-v="ai"]').click()
    page.evaluate("""window.__aiReply = function(input, opts){ return {filas:[{fecha:'2026-10-01',tipo:'compra',activo:'NVDA',cantidad:5,precio:15600,importe:78429,comision:429,moneda:'ARS',nota:'Boleto IOL'}], advertencias:[]}; }; null""")
    page.locator("#ai-file").set_input_files(PDF)
    check(page.locator(".thumb .pdfico").count() == 1, "PDF agregado a la lista")
    page.get_by_role("button", name="Leer con IA").click()
    expect(page.get_by_text("2 · Lo que leyó la IA")).to_be_visible(timeout=15000)
    call = page.evaluate("window.__aiCalls[window.__aiCalls.length-1]")
    prompt = call["input"] if isinstance(call["input"], str) else ""
    check("TEXTO DEL DOCUMENTO" in prompt and "15.600,00" in prompt and "NVDA" in prompt and not call["hasImages"], "el texto del PDF se extrae y se envía como texto (sin imágenes)")
    summ = page.locator("section.panel").last.locator(".sec-title small").inner_text()
    check(summ.startswith("1 listas"), f"la fila leída queda lista para importar ({summ})")
    page.screenshot(path=str(SHOTS / "01_ia_pdf.png"), full_page=True)
    page.get_by_role("button", name="Importar 1 operación").click()
    expect(page.locator(".toast").last).to_contain_text("1 operaciones importadas")
    op = page.evaluate("Object.values(window.__db).filter(v=>v && v.source==='ia')[0]")
    check(op and op["assetId"] == "NVDA" and op["price"] == 15600 and op["fees"] == 429 and op["note"] == "Boleto IOL", "operación guardada con origen IA, precio, comisión y nota")

    # --- Importar con IA: captura de tenencias -> saldos iniciales ---
    page.locator('.side [data-nav="operaciones"]').click()
    page.get_by_role("button", name="Importar extracto").click()
    page.locator('[data-act="imp-mode"][data-v="ai"]').click()
    page.locator("#ai-kind").select_option("holdings")
    page.locator("#ai-date").fill("2026-10-08")
    page.evaluate("""window.__aiReply = function(input, opts){ return {filas:[{tipo:'saldo_inicial',activo:'AAPL',cantidad:20,precio:9.1,moneda:'USD'},{tipo:'saldo_inicial',activo:'KO',cantidad:10,precio:null,moneda:'ARS'}], advertencias:['KO: no figura el PPC.']}; }; null""")
    page.locator("#ai-file").set_input_files(PNG)
    check(page.locator(".thumb img").count() == 1, "captura agregada con miniatura")
    page.get_by_role("button", name="Leer con IA").click()
    expect(page.get_by_text("2 · Lo que leyó la IA")).to_be_visible(timeout=15000)
    call = page.evaluate("window.__aiCalls[window.__aiCalls.length-1]")
    check(call["hasImages"] and "TENENCIAS" in call["input"] and "PRECIO PROMEDIO DE COMPRA" in call["input"], "captura enviada como imagen con instrucción de tenencias (PPC)")
    check("KO: no figura el PPC." in page.locator(".qcbox").inner_text(), "muestra los avisos de la IA")
    summ = page.locator("section.panel").last.locator(".sec-title small").inner_text()
    check(summ.startswith("1 listas · 1 con problemas"), f"AAPL lista, KO sin PPC con problema ({summ})")
    check(page.locator('[data-sym-type="AAPL"]').count() == 1, "AAPL aparece como activo nuevo")
    page.screenshot(path=str(SHOTS / "02_ia_tenencias.png"), full_page=True)
    page.get_by_role("button", name="Importar 1 operación").click()
    expect(page.locator(".toast").last).to_contain_text("1 operaciones importadas")
    op = page.evaluate("Object.values(window.__db).filter(v=>v && v.type==='opening' && v.assetId==='AAPL')[0]")
    check(op and op["date"] == "2026-10-08" and op["currency"] == "USD_MEP" and op["qty"] == 20, "saldo inicial de AAPL con la fecha elegida y en USD")
    # pegar una captura con Ctrl+V
    page.locator('.side [data-nav="operaciones"]').click(); page.get_by_role("button", name="Importar extracto").click()
    page.locator('[data-act="imp-mode"][data-v="ai"]').click()
    page.evaluate("""(async()=>{const r=await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');const b=await r.blob();const f=new File([b],'p.png',{type:'image/png'});const dt=new DataTransfer();dt.items.add(f);document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true}));})()""")
    page.wait_for_timeout(200)
    check(page.locator(".thumb img").count() == 1, "pegar una captura con Ctrl+V la agrega")
    # error de la IA
    page.evaluate("window.__aiFail='image_rejected'")
    page.get_by_role("button", name="Leer con IA").click()
    expect(page.locator(".toast.err").last).to_contain_text("imagen no se pudo usar")
    check(True, "error de la IA con mensaje claro")
    page.evaluate("window.__aiFail=null")

    # --- Asistente ---
    page.locator('.side [data-nav="asistente"]').click()
    expect(page.locator("h1")).to_have_text("Asistente")
    check(page.locator('[data-act="chat-chip"]').count() == 5, "preguntas sugeridas")
    page.evaluate("""window.__aiTools=[{name:'rendimiento',input:{periodo:'m3'}},{name:'buscar_operaciones',input:{activo:'NVDA'}}];
      window.__aiReply=function(input,opts,results){ const r=results.find(x=>x.name==='rendimiento').result; return '**Resultado 3 meses**: tu cartera ' + r.cartera_pct + '% vs SPY ' + r.spy_pct + '%.\\n- Operaciones de NVDA: ' + results.find(x=>x.name==='buscar_operaciones').result.total; }; null""")
    page.locator('[data-act="chat-chip"]').nth(3).click()
    expect(page.locator(".msg.ai")).to_be_visible(timeout=8000)
    page.wait_for_timeout(200)
    call = page.evaluate("window.__aiCalls[window.__aiCalls.length-1]")
    first = call["input"][0]["content"]
    check(isinstance(call["input"], list) and "FOTO DE LA CARTERA" in first and "Nada binario" in first and '"activo":"NVDA"' in first, "el contexto lleva reglas del marco y la foto de la cartera")
    check(sorted(call["tools"]) == ["buscar_operaciones", "ficha_activo", "ips", "noticias", "rendimiento", "renta_fija", "tesis"], "herramientas disponibles para la IA")
    res = page.evaluate("window.__aiToolResults")
    rend = [x for x in res if x["name"] == "rendimiento"][0]["result"]
    check(rend["desde"] and rend["completo"] in (True, False) and "contribucion" in rend, "la herramienta 'rendimiento' devuelve datos del motor")
    ai_txt = page.locator(".msg.ai").last.inner_text()
    check(f"tu cartera {rend['cartera_pct']}%" in ai_txt and "Operaciones de NVDA: 3" in ai_txt, "la respuesta usa los números de las herramientas")
    check(page.locator(".msg.ai b").count() >= 1 and page.locator(".msg.ai li").count() == 1, "formato: negrita y lista")
    page.wait_for_timeout(200)
    hist = page.evaluate("window.__db['chat/main'] && window.__db['chat/main'].turns.length")
    check(hist == 2, "historial guardado (pregunta y respuesta)")
    # Enter envía, y la imagen se adjunta
    page.evaluate("window.__aiTools=[]; window.__aiReply=function(){return 'Veo la imagen.'}; null")
    page.locator("#chat-img").set_input_files(PNG)
    page.locator("#chat-text").fill("¿Qué ves?")
    page.locator("#chat-text").press("Enter")
    expect(page.locator(".msg.ai").last).to_contain_text("Veo la imagen.")
    call = page.evaluate("window.__aiCalls[window.__aiCalls.length-1]")
    check(call["nImages"] == 1, "la imagen adjunta se envía a la IA")
    page.screenshot(path=str(SHOTS / "03_asistente.png"), full_page=True)
    # recarga: historial persiste
    page.evaluate("sessionStorage.__keep = JSON.stringify(window.__db)")
    page.reload(); expect(page.locator("h1")).to_have_text("Asistente"); page.wait_for_timeout(300)
    try: expect(page.locator(".msg")).to_have_count(4, timeout=5000); ok = True
    except AssertionError: ok = False
    check(ok, "el historial persiste al recargar")
    page.get_by_role("button", name="Borrar conversación").click()
    check(page.locator(".msg").count() == 0, "borrar conversación")
    page.evaluate("window.__aiFail='rate_limited'")
    page.locator('[data-act="chat-chip"]').first.click()
    expect(page.locator(".msg.err")).to_contain_text("límite de uso")
    check(True, "límite de uso: mensaje claro")
    page.evaluate("window.__aiFail=null")

    # --- celular ---
    for name, view, scheme in [("04_cel_asistente", "asistente", "dark"), ("05_cel_importar_ia", "importar", "light")]:
        c3 = b.new_context(viewport={"width": 390, "height": 844}, color_scheme=scheme, locale="es-AR", device_scale_factor=2)
        c3.add_init_script("window.__seed = " + json.dumps(page.evaluate("window.__db")))
        p3 = c3.new_page(); p3.on("pageerror", lambda e: errors.append(str(e)))
        p3.goto(URL + "#" + view); p3.wait_for_timeout(400)
        if view == "importar":
            p3.locator('[data-act="imp-mode"][data-v="ai"]').click(); p3.locator("#ai-file").set_input_files(PNG); p3.wait_for_timeout(200)
        else:
            p3.evaluate("window.__aiReply=function(){return 'Tu mayor posición es **GD35D** con 60,3% del total.\\n- Concentración alta en un bono.'}; null")
            p3.locator("#chat-text").fill("¿Qué pesa más?"); p3.locator("#chat-text").press("Enter"); p3.wait_for_timeout(500)
        sw = p3.evaluate("document.documentElement.scrollWidth"); cw = p3.evaluate("document.documentElement.clientWidth")
        check(sw <= cw + 1, f"{name}: sin scroll horizontal ({sw}/{cw})")
        p3.screenshot(path=str(SHOTS / (name + ".png")), full_page=True)
        c3.close()

    check(not errors, "sin errores de consola" + ("" if not errors else ": " + " | ".join(errors[:5])))
    b.close()

print("\nRESULTADO:", "TODO OK" if not fails else f"{len(fails)} FALLAS")
for f in fails: print(" -", f)
sys.exit(1 if fails else 0)
