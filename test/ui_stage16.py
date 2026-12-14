"""Etapa 16: "Actualizar precios" dispara la corrida de GitHub (GitHub simulado con rutas de Playwright).
Datos inventados. Capturas en test/shots16/."""
import json, sys, pathlib, urllib.parse
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
BUNDLE = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/cartera-datos/data/bundle.json"
SHOTS = R / "test" / "shots16"; SHOTS.mkdir(exist_ok=True)
B = json.load(open(BUNDLE)); mep = B["fx"]["mep"]
B["updatedAt"] = "2026-12-12T11:04:00Z"
B2 = dict(B); B2["updatedAt"] = "2026-12-14T15:58:00Z"
def near(ser, d): ks = sorted(k for k in ser if k <= d); return ser[ks[-1]]
seed = {
    "settings/main": {"brokers": ["IOL", "Balanz"]},
    "assets/BRKB": {"ticker": "BRKB", "name": "CEDEAR Berkshire Hathaway Inc.", "type": "cedear", "priceCurrency": "ARS", "underlying": "BRK.B", "lynch": "Estables", "block": "Acciones-Desarrolladas"},
    "config/backup": {"ultimo": "2099-01-01T00:00:00Z"},
}
for i, d, q in [("o1", "2026-04-20", 25), ("o2", "2026-10-05", 60)]:
    seed["ops/" + i] = {"seq": int(i[1:]), "date": d, "type": "buy", "assetId": "BRKB", "broker": "IOL", "qty": q, "price": near(B["hist"]["BRKB"], d), "currency": "ARS", "source": "manual", "fxMep": near(mep, d), "fees": 0}
TOKEN = "github_pat_" + "A1b2C3d4E5" * 4

class FakeGH:
    def __init__(self): self.reset()
    def reset(self, auth=200, conclusion="success"):
        self.auth, self.conclusion, self.dispatched, self.polls, self.calls = auth, conclusion, 0, 0, []
    def handle(self, route, req):
        u = urllib.parse.urlparse(req.url); m = req.method; self.calls.append((m, u.path))
        def ok(body, st=200): return route.fulfill(status=st, content_type="application/json", body=json.dumps(body), headers={"access-control-allow-origin": "*"})
        if req.headers.get("authorization") != "Bearer " + TOKEN or self.auth != 200: return ok({"message": "Bad credentials"}, self.auth if self.auth != 200 else 401)
        base = "/repos/jmn1235/cartera-datos"
        if u.path == base + "/actions/workflows/datos.yml": return ok({"id": 1, "path": ".github/workflows/datos.yml"})
        if u.path == base + "/commits/main": return ok({"sha": "abc123"})
        if u.path == base + "/actions/workflows/datos.yml/dispatches" and m == "POST":
            assert json.loads(req.post_data) == {"ref": "main"}
            self.dispatched += 1; self.polls = 0; return route.fulfill(status=204, body="", headers={"access-control-allow-origin": "*"})
        if u.path == base + "/actions/workflows/datos.yml/runs":
            if not self.dispatched: return ok({"workflow_runs": []})
            self.polls += 1
            st = "queued" if self.polls <= 2 else "in_progress" if self.polls <= 5 else "completed"
            import datetime
            return ok({"workflow_runs": [{"id": 9, "status": st, "conclusion": self.conclusion if st == "completed" else None, "created_at": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), "html_url": "https://github.com/x"}]})
        return ok({"message": "?"}, 404)

ok = True
def check(c, msg):
    global ok
    print(("OK  " if c else "MAL ") + msg); ok = ok and c
def init(): return "window.__seed=" + json.dumps(seed) + ";window.__bundle=" + json.dumps(B) + ";window.__bundleAfter=" + json.dumps(B2) + ";window.__ghPoll=250;"
def toast(pg): return pg.evaluate("[...document.querySelectorAll('.toast,[role=status],[role=alert]')].map(e=>e.innerText).join(' | ')")
def wait_txt(pg, t, ms=20000): pg.wait_for_function("t => document.body.innerText.includes(t)", arg=t, timeout=ms)

with sync_playwright() as p:
    b = p.chromium.launch()
    for name, vp in [("escritorio", {"width": 1360, "height": 1000}), ("celular", {"width": 390, "height": 844})]:
        gh = FakeGH()
        ctx = b.new_context(viewport=vp, locale="es-AR", is_mobile=name == "celular", has_touch=name == "celular", color_scheme="dark" if name == "celular" else "light")
        ctx.add_init_script(init()); ctx.route("https://api.github.com/**", gh.handle)
        pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URL + "#precios"); pg.wait_for_selector(".upd", timeout=30000)
        # 1) sin clave: relee el repositorio y avisa que no hay nada nuevo
        check("cargá la clave de GitHub en Ajustes" in pg.inner_text(".upd"), f"{name}: el cartel explica cómo bajar precios en el momento")
        pg.click('[data-act="update-prices"]:visible >> nth=0' if name == "escritorio" else "#top-upd")
        wait_txt(pg, "Todavía no hay precios nuevos")
        check(not gh.calls, f"{name}: sin clave no se llama a GitHub")
        # 2) Ajustes: clave mal escrita, clave rechazada, clave buena
        pg.goto(URL + "#ajustes"); pg.wait_for_selector("#web-gh")
        pg.fill("#web-gh", "hola"); pg.click('[data-form="web-gh"] button[type=submit]'); wait_txt(pg, "no parece una clave de GitHub")
        gh.reset(auth=401); pg.fill("#web-gh", TOKEN); pg.click('[data-form="web-gh"] button[type=submit]'); wait_txt(pg, "no sirve o venció")
        check(pg.evaluate("localStorage.getItem('cartera.githubToken')") is None and pg.locator("#web-gh").count() == 1, f"{name}: clave rechazada no se guarda")
        gh.reset(auth=403); pg.fill("#web-gh", TOKEN); pg.click('[data-form="web-gh"] button[type=submit]'); wait_txt(pg, "Actions (lectura y escritura)")
        gh.reset(); pg.fill("#web-gh", TOKEN); pg.click('[data-form="web-gh"] button[type=submit]'); wait_txt(pg, "guardada y probada")
        check(pg.evaluate("localStorage.getItem('cartera.githubToken')") == TOKEN, f"{name}: clave guardada solo en localStorage")
        check("github_pat_…" in pg.inner_text("main") or "github_pat_" in pg.inner_text("main"), f"{name}: se muestra la clave abreviada")
        check(TOKEN not in pg.inner_text("body"), f"{name}: la clave completa no aparece en pantalla")
        check(not any("cartera.githubToken" in json.dumps(v) or TOKEN in json.dumps(v) for v in pg.evaluate("Object.values(window.__db||{})")), f"{name}: la clave no va a la base")
        el = pg.locator("text=Clave de GitHub").first; el.scroll_into_view_if_needed(); pg.wait_for_timeout(200)
        pg.screenshot(path=str(SHOTS / f"ajustes-{name}.png"))
        ov = pg.evaluate("document.documentElement.scrollWidth - window.innerWidth"); check(ov <= 1, f"{name}: Ajustes sin desborde horizontal ({ov}px)")
        pg.click('[data-act="web-gh-test"]'); wait_txt(pg, "La clave de GitHub funciona")
        # 3) con clave: dispara la corrida, muestra el avance y lee el archivo nuevo
        pg.goto(URL + "#precios"); pg.wait_for_selector(".upd")
        pg.click('[data-act="update-prices"]:visible >> nth=0' if name == "escritorio" else "#top-upd")
        pg.wait_for_selector("#px-run", timeout=5000)
        check(pg.locator('[data-act="update-prices"]:visible').first.is_disabled(), f"{name}: el botón queda deshabilitado mientras baja")
        pg.wait_for_function("document.getElementById('px-run') && /bajando los precios/.test(document.getElementById('px-run').innerText)", timeout=10000)
        pg.screenshot(path=str(SHOTS / f"bajando-{name}.png"))
        wait_txt(pg, "Precios actualizados")
        check(gh.dispatched == 1, f"{name}: se pidió una sola corrida a GitHub")
        check(pg.evaluate("window.CarteraWeb.market.updatedAt") == B2["updatedAt"], f"{name}: se leyó el archivo nuevo (del commit)")
        check(pg.locator("#px-run").count() == 0 and not pg.locator('[data-act="update-prices"]:visible').first.is_disabled(), f"{name}: al terminar se va el cartel y se habilita el botón")
        pg.screenshot(path=str(SHOTS / f"listo-{name}.png"))
        # 4) la corrida falla en GitHub
        gh.reset(conclusion="failure")
        pg.click('[data-act="update-prices"]:visible >> nth=0' if name == "escritorio" else "#top-upd")
        wait_txt(pg, "falló en GitHub")
        check(pg.locator("#px-run").count() == 0, f"{name}: con falla se va el cartel")
        # 5) se borra la clave
        pg.goto(URL + "#ajustes"); pg.wait_for_selector('[data-act="web-gh-del"]'); pg.click('[data-act="web-gh-del"]')
        check(pg.evaluate("localStorage.getItem('cartera.githubToken')") is None, f"{name}: borrar la quita del navegador")
        check(not errs, f"{name}: sin errores de JavaScript {errs[:2]}")
        ctx.close()
    b.close()
print("TODO OK" if ok else "HAY FALLAS"); sys.exit(0 if ok else 1)
