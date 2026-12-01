"""Mide el tiempo de cada pantalla con una base grande."""
import json, pathlib, sys, time
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SEED = json.load(open(R / "test" / "fixtures" / "seed_big.json"))
VIEWS = ["inicio", "cartera", "variaciones", "evolucion", "rentafija", "operaciones", "activos", "precios", "ips", "impuestos", "informes", "diario", "ajustes", "activo-CED05"]
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 1360, "height": 900}, locale="es-AR")
    ctx.add_init_script("window.__seed = " + json.dumps(SEED))
    pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    t0 = time.time(); pg.goto(URL); pg.wait_for_selector(".hero", timeout=60000); res["carga+inicio"] = time.time() - t0
    for v in VIEWS:
        ms = pg.evaluate("""v => new Promise(r => { const t = performance.now(); location.hash = v; setTimeout(() => requestAnimationFrame(() => r(performance.now() - t)), 0); })""", v)
        pg.wait_for_timeout(50)
        res[v] = ms / 1000
    # recompute puro
    ms = pg.evaluate("""() => { const t = performance.now(); for (let i = 0; i < 3; i++) window.__recomputeForTest && window.__recomputeForTest(); return (performance.now() - t) / 3; }""")
    res["recompute"] = ms / 1000
    print("errores:", errs[:3])
    b.close()
for k, v in res.items(): print(f"{k:16s} {v*1000:8.0f} ms")
