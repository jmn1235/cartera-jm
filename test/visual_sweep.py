"""Recorre todas las pantallas en escritorio, oscuro y celular: desbordes, errores de consola y capturas."""
import json, pathlib
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
OUT = R / "test" / "shots_sweep"; OUT.mkdir(exist_ok=True)
SEED = json.load(open(R / "test" / "fixtures" / "seed_etapa3.json"))
SEED["config/worker"].update({"schedTriggerId": "t3", "analystTriggerId": "t2", "schedule": {"mode": "weekdays", "time": "18:25", "dow": 1, "updatedAt": "2099-01-01T00:00:00Z"}})
VIEWS = ["inicio", "cartera", "variaciones", "evolucion", "rentafija", "asistente", "operaciones", "importar", "activos", "precios", "ajustes", "activo-NVDA", "informes", "diario", "ips", "impuestos", "guia"]
probs = []
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, vp, scheme in [("desk", {"width": 1360, "height": 900}, "light"), ("dark", {"width": 1360, "height": 900}, "dark"), ("cel", {"width": 390, "height": 844}, "light"), ("celdark", {"width": 360, "height": 780}, "dark")]:
        ctx = b.new_context(viewport=vp, color_scheme=scheme, locale="es-AR", device_scale_factor=1)
        ctx.add_init_script("window.__seed = " + json.dumps(SEED))
        pg = ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load" not in m.text else None)
        pg.goto(URL); pg.wait_for_selector(".hero")
        for v in VIEWS:
            pg.evaluate("v => { location.hash = v; }", v); pg.wait_for_timeout(250)
            sw = pg.evaluate("document.documentElement.scrollWidth"); cw = pg.evaluate("document.documentElement.clientWidth")
            if sw > cw + 1: probs.append((name, v, f"scroll horizontal {sw}/{cw}"))
            wide = pg.evaluate("""() => [...document.querySelectorAll('main *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > document.documentElement.clientWidth + 1 && !e.closest('.tw, .chartbox, pre'); }).slice(0,3).map(e => e.tagName + '.' + e.className)""")
            if wide: probs.append((name, v, "fuera de pantalla: " + ", ".join(wide)))
            if name in ("cel", "dark"): pg.screenshot(path=str(OUT / f"{name}_{v}.png"), full_page=True)
        if errs: probs.append((name, "*", "errores: " + " | ".join(errs[:3])))
        ctx.close()
    b.close()
print("\n".join(map(str, probs)) or "sin problemas")
