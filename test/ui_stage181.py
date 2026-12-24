"""Etapa 18.1: Ajustes con subpestañas (Cuenta y claves, Precios y alertas, Respaldos e importación, Datos y brokers)."""
import pathlib, sys
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SHOTS = R / "test" / "shots18"; SHOTS.mkdir(exist_ok=True)
fails = []
def check(c, msg):
    print(("OK  " if c else "MAL ") + msg)
    if not c: fails.append(msg)
WANT = {
    "cuenta": (["Cuenta y claves", "Clave de Anthropic", "Clave de GitHub", "Analista"], ["Alertas de tesis", "Brokers", "Importar desde archivo", "Borrar todas las operaciones"]),
    "precios": (["Precios", "Alertas de tesis", "Cartera › Precios y dólar"], ["Clave de Anthropic", "Brokers", "Importar desde archivo"]),
    "respaldo": (["Respaldo en Google Drive", "Descargar respaldo", "Importar desde archivo", "respaldo (de tu carpeta de Drive o descargado) o un archivo con tesis nuevas"], ["Clave de Anthropic", "Alertas de tesis", "Brokers", "Restaurar desde respaldo"]),
    "datos": (["Brokers", "Borrar todas las operaciones"], ["Clave de Anthropic", "Alertas de tesis", "Importar desde archivo"]),
}
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, vp, dark in [("escritorio", {"width": 1360, "height": 900}, False), ("celular", {"width": 390, "height": 844}, True)]:
        mob = name == "celular"
        ctx = b.new_context(viewport=vp, locale="es-AR", is_mobile=mob, has_touch=mob, color_scheme="dark" if dark else "light")
        pg = ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URL + "#ajustes"); pg.wait_for_selector('[data-act="aj-tab"]', timeout=30000)
        tabs = pg.eval_on_selector_all('[data-act="aj-tab"]', "els => els.map(e => e.textContent)")
        check(tabs == ["Cuenta y claves", "Precios y alertas", "Respaldos e importación", "Datos y brokers"], f"{name}: cuatro subpestañas ({tabs})")
        check(pg.get_attribute('[data-act="aj-tab"][aria-current="page"]', "data-v") == "cuenta", f"{name}: abre en Cuenta y claves")
        for v, (yes, no) in WANT.items():
            pg.click(f'[data-act="aj-tab"][data-v="{v}"]'); pg.wait_for_timeout(250)
            m = pg.inner_text("main")
            miss = [x for x in yes if x not in m]; extra = [x for x in no if x in m]
            check(not miss and not extra, f"{name}: {v} muestra lo suyo y nada más (faltan {miss}, sobran {extra})")
            check(pg.get_attribute('[data-act="aj-tab"][aria-current="page"]', "data-v") == v, f"{name}: {v} queda marcada")
            ov = pg.evaluate("document.documentElement.scrollWidth - window.innerWidth"); check(ov <= 1, f"{name}: {v} sin desborde ({ov}px)")
            pg.screenshot(path=str(SHOTS / f"ajustes-{v}-{name}.png"), full_page=True)
        if not mob:
            # el borrado queda al final de Datos y brokers
            order = pg.evaluate("""() => [...document.querySelectorAll('main h2')].map(h => h.textContent)""")
            check(order and order[-1].startswith("Borrar todas"), f"Borrar todas las operaciones al final ({order})")
            # se recuerda la última subpestaña
            pg.click('[data-act="aj-tab"][data-v="respaldo"]'); pg.evaluate("location.hash='inicio'"); pg.wait_for_timeout(300)
            pg.reload(); pg.wait_for_selector(".brand", state="attached", timeout=30000); pg.evaluate("location.hash='ajustes'"); pg.wait_for_timeout(500)
            check(pg.get_attribute('[data-act="aj-tab"][aria-current="page"]', "data-v") == "respaldo", "recuerda la última subpestaña al volver a abrir")
            # enlace directo de Precios a Cuenta y claves
            pg.click('[data-act="aj-tab"][data-v="precios"]'); pg.wait_for_timeout(200)
            pg.click('main [data-act="aj-tab"][data-v="cuenta"]:not(.subtabs *)'); pg.wait_for_timeout(250)
            check("Clave de GitHub" in pg.inner_text("main"), "el enlace de Precios lleva a Cuenta y claves")
            # enlace con data-aj desde otra pantalla (Asistente sin clave → Cuenta y claves)
            pg.click('[data-act="aj-tab"][data-v="datos"]'); pg.evaluate("location.hash='asistente'"); pg.wait_for_timeout(400)
            link = pg.locator('[data-nav="ajustes"][data-aj="cuenta"]:visible')
            if link.count():
                link.first.click(); pg.wait_for_timeout(300)
                check(pg.get_attribute('[data-act="aj-tab"][aria-current="page"]', "data-v") == "cuenta", "«Ir a Ajustes» del Asistente abre Cuenta y claves")
            else:
                print("(el Asistente ya tiene clave en la base simulada: sin enlace que probar)")
        check(not errs, f"{name}: sin errores de JavaScript {errs[:1]}")
        ctx.close()
    b.close()
print("TODO OK" if not fails else "HAY FALLAS")
sys.exit(1 if fails else 0)
