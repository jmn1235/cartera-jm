"""Auditoría de accesibilidad con axe-core en todas las pantallas (escritorio claro, oscuro y celular)."""
import json, pathlib, sys
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
AXE = (R / "vendor" / "axe.min.js").read_text()
SEED = json.load(open(R / "test" / "fixtures" / "seed_etapa3.json"))
SEED["config/worker"]["schedTriggerId"] = "trig_sched_test"; SEED["config/worker"]["analystTriggerId"] = "trig_a"
VIEWS = ["inicio", "resumen", "cartera", "variaciones", "evolucion", "rentafija", "asistente", "operaciones", "importar", "activos", "precios", "ajustes", "activo-NVDA", "informes", "diario", "ips", "impuestos", "guia"]
only = sys.argv[1:] or None
found = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, vp, scheme in [("escritorio", {"width": 1360, "height": 900}, "light"), ("oscuro", {"width": 1360, "height": 900}, "dark"), ("celular", {"width": 390, "height": 844}, "light")]:
        ctx = b.new_context(viewport=vp, color_scheme=scheme, locale="es-AR")
        ctx.add_init_script("window.__seed = " + json.dumps(SEED))
        pg = ctx.new_page(); pg.goto(URL); pg.wait_for_selector(".hero")
        pg.add_script_tag(content=AXE)
        for v in (only or VIEWS):
            pg.evaluate("v => { location.hash = v; }", v); pg.wait_for_timeout(250)
            r = pg.evaluate("""() => axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21aa','best-practice']}}).then(r => r.violations.map(x => ({id: x.id, impact: x.impact, help: x.help, n: x.nodes.length, t: x.nodes.slice(0,3).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary||'').split('\\n').slice(1,2).join(''))})))""")
            for x in r:
                key = (x["id"], x["impact"], x["help"])
                found.setdefault(key, []).append((name, v, x["n"], x["t"]))
        # estados con formularios abiertos
        for label, nav, sel in [("ajustes-precios", "ajustes", '[data-act="aj-tab"][data-v="precios"]'), ("ajustes-respaldo", "ajustes", '[data-act="aj-tab"][data-v="respaldo"]'), ("ajustes-datos", "ajustes", '[data-act="aj-tab"][data-v="datos"]'), ("ajustes-cuenta", "ajustes", '[data-act="aj-tab"][data-v="cuenta"]'), ("form-operacion", "cartera", '[data-act="new-op"]'), ("ips-editar", "ips", '[data-act="ips-edit"]'), ("tesis-nueva", "diario", '[data-act="thesis-new"]'), ("simulador", "ips", None)]:
            pg.evaluate("v => { location.hash = v; }", nav); pg.wait_for_timeout(250)
            if sel and pg.locator(sel + ":visible").count(): pg.locator(sel + ":visible").first.click(); pg.wait_for_timeout(250)
            r = pg.evaluate("""() => axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21aa','best-practice']}}).then(r => r.violations.map(x => ({id: x.id, impact: x.impact, help: x.help, n: x.nodes.length, t: x.nodes.slice(0,3).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary||'').split('\\n').slice(1,2).join(''))})))""")
            for x in r: found.setdefault((x["id"], x["impact"], x["help"]), []).append((name, label, x["n"], x["t"]))
            pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
        ctx.close()
    b.close()
for (i, imp, h), occ in sorted(found.items(), key=lambda kv: kv[0][1] or ""):
    print(f"[{imp}] {i}: {h}")
    for o in occ[:6]: print("    ", o[0], o[1], o[2], o[3][:2])
print("TOTAL reglas:", len(found))
