"""Etapa 18: nombre Weitblick y logo (barra lateral, barra del celular, título, manifiesto, ícono)."""
import json, pathlib, sys
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
SHOTS = R / "test" / "shots18"; SHOTS.mkdir(exist_ok=True)
fails = []
def check(c, msg):
    print(("OK  " if c else "MAL ") + msg)
    if not c: fails.append(msg)
man = json.loads((R / "dist" / "manifest.webmanifest").read_text())
check(man["name"] == "Weitblick" and man["short_name"] == "Weitblick", "manifiesto con el nombre nuevo")
check("<title>Weitblick</title>" in (R / "dist" / "index.html").read_text(), "título de la página publicada")
check("M10 22 L20 44" in (R / "dist" / "icon.svg").read_text(), "ícono con la W")
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, vp, dark in [("escritorio-claro", {"width": 1360, "height": 900}, False), ("escritorio-oscuro", {"width": 1360, "height": 900}, True),
                           ("celular-claro", {"width": 390, "height": 844}, False), ("celular-oscuro", {"width": 390, "height": 844}, True)]:
        mob = name.startswith("celular")
        ctx = b.new_context(viewport=vp, locale="es-AR", is_mobile=mob, has_touch=mob, color_scheme="dark" if dark else "light")
        pg = ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URL + "#inicio"); pg.wait_for_selector(".brand", state="attached", timeout=30000); pg.wait_for_timeout(800)
        body = pg.inner_text("body")
        check("Weitblick" in body and "Cartera JM" not in body and "Medida en dólar MEP" not in body, f"{name}: dice Weitblick, sin el nombre viejo ni el subtítulo")
        sel = ".topbar .brand .mark svg" if mob else ".side .brand .mark svg, nav .brand .mark svg, aside .brand .mark svg"
        vis = [e for e in pg.query_selector_all(".brand .mark svg") if e.is_visible()]
        check(len(vis) >= 1 and vis[0].bounding_box()["width"] >= 30, f"{name}: logo visible ({len(vis)})")
        check(pg.title() == "Weitblick", f"{name}: título de la pestaña")
        ov = pg.evaluate("document.documentElement.scrollWidth - window.innerWidth"); check(ov <= 1, f"{name}: sin desborde ({ov}px)")
        check(not errs, f"{name}: sin errores de JavaScript {errs[:1]}")
        pg.screenshot(path=str(SHOTS / f"{name}.png"), clip={"x": 0, "y": 0, "width": vp["width"], "height": 220 if mob else 420})
        ctx.close()
    b.close()
print("TODO OK" if not fails else "HAY FALLAS")
sys.exit(1 if fails else 0)
