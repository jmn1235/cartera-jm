#!/usr/bin/env python3
"""Arma la versión web de Cartera JM.
dist/            → lo que se publica en GitHub Pages (index.html, app.js, styles.css, config.js, íconos, manifest)
dist/test.html   → página de prueba con Firestore y datos simulados (no se publica)"""
import pathlib, shutil, hashlib, json
R = pathlib.Path(__file__).parent
src, web, dist = R / "src", R / "web", R / "dist"
if dist.exists(): shutil.rmtree(dist)
dist.mkdir()
order = ["engine.js", "importer.js", "backup.js", "store.js", "platform.js", "app.js"]
bundle = "\n;\n".join((src / f).read_text() for f in order)
css = (src / "styles.css").read_text()
ver = hashlib.sha1((bundle + css).encode()).hexdigest()[:10]
(dist / "app.js").write_text(bundle)
(dist / "styles.css").write_text(css)
for f in web.iterdir():
    if f.name == "index.html":
        (dist / f.name).write_text(f.read_text().replace("__V__", ver))
    else:
        shutil.copy(f, dist / f.name)
(dist / ".nojekyll").write_text("")
# --- página de prueba: todo en línea, Firestore simulado, sin red ---
mock = (R / "test" / "mockclaude.js").read_text()
vend = lambda f: (R / "vendor" / f).read_text()
test = ("<!doctype html><html lang=es><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1,viewport-fit=cover'>"
        "<title>Cartera JM</title><style>" + css + "</style>"
        "<script>" + mock + "</script>"
        "<script>window.CARTERA_CONFIG={root:'',dataRepo:'',analystSchedule:'8:30 y 18:30 de los días hábiles',analystTask:'Cartera JM · Analista'};"
        "window.__platformMock={firestore:window.__mockDb,root:'',bundle:window.__bundle||null,user:{uid:'u1',email:'jm@example.com'},driveToken:window.__driveToken||null,driveAuthError:window.__driveAuthError||null,ghPoll:window.__ghPoll||null,bundleAfter:window.__bundleAfter||null};"
        "if(window.__testKey){try{localStorage.setItem('cartera.anthropicKey',window.__testKey)}catch(e){}}</script>"
        "</head><body><div id=\"root\"></div>"
        "<script>" + vend("xlsx.full.min.js") + "</script><script>" + vend("pdf.worker.min.js") + "</script><script>" + vend("pdf.min.js") + "</script>"
        "<script>" + bundle + "</script></body></html>")
(dist / "test.html").write_text(test)
print("ok", ver, len(bundle), "bytes")
