"""Etapa 15: respaldo en Google Drive (Drive simulado con rutas de Playwright), aviso, Ajustes, restaurar por colección
y detalle de compras y ventas al pasar por el gráfico de la ficha. Datos inventados. Capturas en test/shots15/."""
import json, sys, pathlib, re, urllib.parse
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parent.parent
URL = (R / "dist" / "test.html").as_uri()
BUNDLE = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/cartera-datos/data/bundle.json"
SHOTS = R / "test" / "shots15"; SHOTS.mkdir(exist_ok=True)
B = json.load(open(BUNDLE)); mep = B["fx"]["mep"]
def near(ser, d): ks = sorted(k for k in ser if k <= d); return ser[ks[-1]]
seed = {
    "settings/main": {"brokers": ["IOL", "Balanz"]},
    "assets/BRKB": {"ticker": "BRKB", "name": "CEDEAR Berkshire Hathaway Inc.", "type": "cedear", "priceCurrency": "ARS", "underlying": "BRK.B", "lynch": "Estables", "block": "Acciones-Desarrolladas"},
    "assets/GGAL": {"ticker": "GGAL", "name": "Grupo Galicia", "type": "accion_ar", "priceCurrency": "ARS", "lynch": "Cíclicas", "block": "Acciones-EM"},
    "prices/GGAL": {"series": {"2026-01-02": {"p": 6000, "src": "manual"}}},
}
ops = [("o1", "2026-04-20", "buy", "BRKB", 25, "Balanz"), ("o2", "2026-10-05", "buy", "BRKB", 60, "IOL"), ("o3", "2026-03-02", "buy", "GGAL", 100, "IOL"), ("o4", "2026-11-03", "sell", "BRKB", 10, "Balanz")]
for i, d, t, a, q, br in ops:
    seed["ops/" + i] = {"seq": int(i[1:]), "date": d, "type": t, "assetId": a, "broker": br, "qty": q, "price": near(B["hist"][a], d), "currency": "ARS", "source": "manual", "fxMep": near(mep, d), "fees": 0}

class FakeDrive:
    def __init__(self): self.files, self.n, self.calls, self.fail = {}, 1, [], None
    def handle(self, route, req):
        u = urllib.parse.urlparse(req.url); qs = urllib.parse.parse_qs(u.query); m = req.method
        self.calls.append((m, u.path))
        if self.fail:
            st, body = self.fail; self.fail = None
            return route.fulfill(status=st, content_type="application/json", body=json.dumps(body))
        if u.path == "/upload/drive/v3/files" and m == "POST":
            body = req.post_data; meta = json.loads(body.split("\r\n\r\n")[1].split("\r\n--")[0]); content = body.split("\r\n\r\n")[2].rsplit("\r\n--", 1)[0]
            fid = "f%d" % self.n; self.n += 1
            self.files[fid] = {"id": fid, "name": meta["name"], "parents": meta["parents"], "mime": meta["mimeType"], "trashed": False, "t": "%05d" % self.n, "content": content}
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"id": fid, "name": meta["name"], "size": str(len(content))}))
        if u.path == "/drive/v3/files" and m == "POST":
            b = json.loads(req.post_data); fid = "d%d" % self.n; self.n += 1
            self.files[fid] = {"id": fid, "name": b["name"], "mime": b["mimeType"], "trashed": False, "t": "%05d" % self.n}
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"id": fid}))
        if u.path == "/drive/v3/files" and m == "GET":
            q = qs.get("q", [""])[0]; lst = [f for f in self.files.values() if not f["trashed"]]
            if "vnd.google-apps.folder" in q: lst = [f for f in lst if f["mime"] == "application/vnd.google-apps.folder"]
            mm = re.search(r"name='([^']+)'", q)
            if mm: lst = [f for f in lst if f["name"] == mm.group(1)]
            mm = re.search(r"'([^']+)' in parents", q)
            if mm: lst = [f for f in lst if mm.group(1) in f.get("parents", [])]
            lst.sort(key=lambda f: f["t"], reverse=True)
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"files": [{"id": f["id"], "name": f["name"]} for f in lst]}))
        mm = re.match(r"^/drive/v3/files/([^/]+)$", u.path)
        if mm:
            f = self.files.get(mm.group(1))
            if not f: return route.fulfill(status=404, content_type="application/json", body='{"error":{"code":404}}')
            if m == "PATCH": f.update(json.loads(req.post_data)); return route.fulfill(status=200, content_type="application/json", body=json.dumps({"id": f["id"]}))
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"id": f["id"], "trashed": f["trashed"], "mimeType": f["mime"]}))
        return route.fulfill(status=400, body="{}")
    def backups(self, live=True): return [f for f in self.files.values() if f["mime"] == "application/json" and (not live or not f["trashed"])]

ok = True
def check(c, msg):
    global ok
    print(("OK  " if c else "MAL ") + msg); ok = ok and c
def base_init(extra=""): return "window.__seed=" + json.dumps(seed) + ";window.__bundle=" + json.dumps(B) + ";" + extra
with sync_playwright() as p:
    b = p.chromium.launch()
    # ---------- escritorio ----------
    drive = FakeDrive()
    ctx = b.new_context(viewport={"width": 1360, "height": 1000}, locale="es-AR"); ctx.add_init_script(base_init("window.__driveToken='tok-prueba';"))
    ctx.route("https://www.googleapis.com/**", drive.handle)
    pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL + "#inicio"); pg.wait_for_selector(".bk-banner", timeout=30000)
    check("Sin respaldo en Drive" in pg.inner_text(".bk-banner"), "aviso arriba: sin respaldo en Drive")
    pg.screenshot(path=str(SHOTS / "aviso-escritorio.png"))
    pg.click('.bk-banner [data-act="bk-run"]')
    pg.wait_for_function("document.body.innerText.includes('Respaldo guardado en Drive')", timeout=15000)
    bk = pg.evaluate("window.__db['config/backup']")
    check(bk and bk.get("ultimo") and re.match(r"cartera-jm_respaldo_\d{4}-\d\d-\d\d_\d{4}\.json$", bk.get("archivo", "")) and bk.get("carpetaId") and bk.get("tam", 0) > 0, f"config/backup guardado ({bk and bk.get('archivo')})")
    check(pg.locator(".bk-banner").count() == 0, "el aviso desaparece después de respaldar")
    folders = [f for f in drive.files.values() if f["mime"] == "application/vnd.google-apps.folder"]
    check(len(folders) == 1 and folders[0]["name"] == "Cartera JM respaldos", "carpeta 'Cartera JM respaldos' creada")
    up = json.loads(drive.backups()[0]["content"])
    check(up["schema"] == 2 and len(up["collections"]["ops"]) == 4 and "GGAL" in up["collections"]["prices"] and "BRKB" not in up["collections"]["prices"], "el archivo trae lo de la base (4 operaciones, solo el precio manual, sin el repositorio)")
    # Ajustes
    pg.evaluate("location.hash='ajustes'"); pg.wait_for_timeout(500); pg.click('[data-act="aj-tab"][data-v="respaldo"]'); pg.wait_for_timeout(300)
    t = pg.inner_text(".bk-panel")
    check("Último: hoy" in t and bk["archivo"] in t, "Ajustes: estado y último archivo")
    check(pg.get_attribute('.bk-panel a[href*="drive.google.com/drive/folders/"]', "href").endswith(bk["carpetaId"]), "Ajustes: enlace Abrir carpeta")
    pg.fill("#bk-keep", "2"); pg.dispatch_event("#bk-keep", "change"); pg.wait_for_timeout(300)
    check(pg.evaluate("window.__db['config/backup'].keep") == 2, "copias a conservar guardadas en config/backup")
    for _ in range(2):
        pg.click('.bk-panel [data-act="bk-run"]'); pg.wait_for_function("!document.querySelector('.bk-panel .spin')", timeout=15000); pg.wait_for_timeout(300)
    check(len(drive.backups()) == 2 and len(drive.backups(False)) == 3, f"quedan 2 copias y la más vieja va a la papelera ({len(drive.backups())} vivas de {len(drive.backups(False))})")
    check(not any(m == "DELETE" for m, _ in drive.calls), "nunca se borra del todo")
    pg.fill("#bk-freq", "0"); pg.dispatch_event("#bk-freq", "change"); pg.wait_for_timeout(300)
    check(pg.evaluate("window.__db['config/backup'].freq") == 0, "frecuencia 0 = sin aviso")
    # error: API de Drive sin activar
    drive.fail = (403, {"error": {"code": 403, "message": "Google Drive API has not been used in project 123 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/drive.googleapis.com/overview?project=123 then retry.", "errors": [{"reason": "accessNotConfigured"}]}})
    pg.click('.bk-panel [data-act="bk-run"]'); pg.wait_for_selector(".bk-panel .bk-err", timeout=10000)
    check("no está activada" in pg.inner_text(".bk-panel .bk-err") and pg.locator('.bk-panel .bk-err a[href*="drive.googleapis.com"]').count() == 1, "error de API sin activar con enlace para activarla")
    pg.screenshot(path=str(SHOTS / "ajustes-escritorio.png"), full_page=True)
    # restaurar: se borra una operación y se restaura desde el archivo de Drive
    content = drive.backups()[-1]["content"]
    pg.evaluate("window.__mockDb.doc('ops/o2').delete()"); pg.wait_for_timeout(300)
    pg.set_input_files("#restore-file", files=[{"name": "cartera-jm_respaldo.json", "mimeType": "application/json", "buffer": content.encode()}])
    pg.wait_for_selector(".rtable", timeout=10000)
    rows = pg.evaluate("[...document.querySelectorAll('.rtable tbody tr')].map(r => [...r.cells].map(c => c.textContent))")
    opsrow = [r for r in rows if r[0] == "Operaciones"]
    check(opsrow and opsrow[0][1:] == ["4", "3", "1"], f"restaurar: Operaciones 4 en el archivo, 3 hoy, falta 1 ({opsrow})")
    pg.screenshot(path=str(SHOTS / "restaurar-escritorio.png"), full_page=True)
    pg.click('[data-act="restore-go"]'); pg.wait_for_function("document.body.innerText.includes('Importación lista')", timeout=10000)
    check(pg.evaluate("!!window.__db['ops/o2'] && window.__db['ops/o2'].qty === 60"), "la operación faltante vuelve, sin pisar las demás")
    # detalle de compras y ventas en el gráfico de la ficha
    pg.evaluate("location.hash='activo-BRKB'"); pg.wait_for_selector(".chartbox svg", timeout=10000); pg.wait_for_timeout(300)
    pg.click('[data-act="asset-range"][data-v="y1"]'); pg.wait_for_timeout(300)
    circ = pg.locator('.chartbox svg circle[fill="var(--up)"]').first; bb = circ.bounding_box()
    pg.mouse.move(bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2); pg.wait_for_timeout(200)
    tip = pg.inner_text(".chartbox .tc-tip")
    check("Compra" in tip and "CEDEARs" in tip and "total" in tip and "c/u" in tip and "Precio ese día" in tip, "al pasar por la marca: cantidad, precio, total y precio de la curva (" + tip.replace("\n", " | ")[:160] + ")")
    sell = pg.locator('.chartbox svg circle[fill="var(--dn)"]').first; sb = sell.bounding_box()
    pg.mouse.move(sb["x"] + sb["width"] / 2, sb["y"] + sb["height"] / 2); pg.wait_for_timeout(200)
    check("Venta" in pg.inner_text(".chartbox .tc-tip") and "10 CEDEARs" in pg.inner_text(".chartbox .tc-tip"), "al pasar por la venta: Venta y 10 CEDEARs")
    pg.screenshot(path=str(SHOTS / "ficha-marca-escritorio.png"))
    check(not errs, f"escritorio sin errores de página {errs[:2]}")
    ctx.close()
    # ---------- permiso no aceptado ----------
    ctx = b.new_context(viewport={"width": 1360, "height": 900}, locale="es-AR"); ctx.add_init_script(base_init("window.__driveAuthError='auth/popup-closed-by-user';"))
    pg = ctx.new_page(); pg.goto(URL + "#inicio"); pg.wait_for_selector(".bk-banner", timeout=30000)
    pg.click('.bk-banner [data-act="bk-run"]'); pg.wait_for_selector(".bk-banner .bk-err", timeout=10000)
    check("No se dio el permiso" in pg.inner_text(".bk-banner"), "permiso no aceptado: mensaje claro en el aviso")
    pg.click('[data-act="bk-dismiss"]'); pg.wait_for_timeout(200)
    check(pg.locator(".bk-banner").count() == 0, "la ✕ posterga el aviso")
    ctx.close()
    # ---------- celular ----------
    for name, scheme in [("celular", "light"), ("celular-oscuro", "dark")]:
        drive = FakeDrive()
        ctx = b.new_context(viewport={"width": 390, "height": 844}, color_scheme=scheme, locale="es-AR"); ctx.add_init_script(base_init("window.__driveToken='tok';"))
        ctx.route("https://www.googleapis.com/**", drive.handle)
        pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URL + "#inicio"); pg.wait_for_selector(".bk-banner", timeout=30000)
        sw = pg.evaluate("document.documentElement.scrollWidth"); check(sw <= 391, f"{name}: aviso sin desborde ({sw}px)")
        pg.screenshot(path=str(SHOTS / f"aviso-{name}.png"))
        pg.evaluate("location.hash='ajustes'"); pg.wait_for_timeout(500); pg.click('[data-act="aj-tab"][data-v="respaldo"]'); pg.wait_for_timeout(300)
        sw = pg.evaluate("document.documentElement.scrollWidth"); check(sw <= 391, f"{name}: Ajustes sin desborde ({sw}px)")
        pg.locator(".bk-panel").screenshot(path=str(SHOTS / f"ajustes-{name}.png"))
        check(not errs, f"{name}: sin errores de página {errs[:2]}")
        ctx.close()
    b.close()
print("TODO OK" if ok else "HAY FALLAS"); sys.exit(0 if ok else 1)
