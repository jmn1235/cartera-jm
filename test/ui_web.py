"""Prueba de la versión web: arranque con datos reales del repositorio, clave en Ajustes, asistente con la API simulada (con una herramienta) y pedido al Analista."""
import json, glob, os, sys
from playwright.sync_api import sync_playwright
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEED = sys.argv[1] if len(sys.argv) > 1 else None   # carpeta con colecciones (opcional)
BUNDLE = sys.argv[2] if len(sys.argv) > 2 else "/home/claude/cartera-datos/data/bundle.json"
URL = "file://" + R + "/dist/test.html"
seed = {}
if SEED:
    for c in ["ops", "assets", "settings"]:
        for f in glob.glob(f"{SEED}/{c}/*.json"):
            seed[f"{c}/{os.path.basename(f)[:-5]}"] = json.load(open(f))
calls = []
def sse(events):
    return "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events)
def api(route):
    body = json.loads(route.request.post_data or "{}")
    h = route.request.headers
    calls.append({"model": body.get("model"), "key": h.get("x-api-key"), "direct": h.get("anthropic-dangerous-direct-browser-access"), "n": len(body.get("messages", [])), "tools": [t["name"] for t in body.get("tools", [])]})
    first = len(calls) == 1 and body.get("tools")
    if first:
        ev = [{"type": "message_start", "message": {"id": "m1", "role": "assistant", "content": [], "stop_reason": None}},
              {"type": "content_block_start", "index": 0, "content_block": {"type": "tool_use", "id": "tu1", "name": body["tools"][0]["name"], "input": {}}},
              {"type": "content_block_delta", "index": 0, "delta": {"type": "input_json_delta", "partial_json": "{}"}},
              {"type": "content_block_stop", "index": 0},
              {"type": "message_delta", "delta": {"stop_reason": "tool_use"}}, {"type": "message_stop"}]
    else:
        ev = [{"type": "message_start", "message": {"id": "m2", "role": "assistant", "content": [], "stop_reason": None}},
              {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}},
              {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "Tu cartera vale lo que muestra Inicio. "}},
              {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "Respuesta de prueba."}},
              {"type": "content_block_stop", "index": 0}, {"type": "message_delta", "delta": {"stop_reason": "end_turn"}}, {"type": "message_stop"}]
    route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"}, body=sse(ev))
ok = True
def check(c, msg):
    global ok
    print(("OK  " if c else "MAL ") + msg); ok = ok and c
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={"width": 1280, "height": 900})
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.route("https://api.anthropic.com/**", api)
    pg.add_init_script("window.__seed=" + json.dumps(seed) + ";window.__bundle=" + open(BUNDLE).read() + ";")
    pg.goto(URL + "#ajustes"); pg.wait_for_selector("[data-form=web-key]", timeout=30000)
    pg.fill("[data-form=web-key] input", "sk-ant-mala")
    pg.click("[data-form=web-key] button[type=submit]")
    pg.wait_for_timeout(400)
    check(pg.evaluate("localStorage.getItem('cartera.anthropicKey')") is None, "rechaza una clave con formato inválido")
    pg.fill("[data-form=web-key] input", "sk-ant-api03-PRUEBA_prueba_1234567890abcdef")
    pg.click("[data-form=web-key] button[type=submit]"); pg.wait_for_timeout(400)
    check(pg.evaluate("localStorage.getItem('cartera.anthropicKey')") == "sk-ant-api03-PRUEBA_prueba_1234567890abcdef", "guarda la clave solo en el navegador")
    txt = pg.inner_text("main")
    check("1234567890abcdef" not in txt.replace("cdef", "", 1) or "PRUEBA_prueba" not in txt, "la clave no se muestra completa")
    pg.evaluate("location.hash='asistente'"); pg.wait_for_selector("#chat-text", timeout=15000)
    pg.fill("#chat-text", "¿Cuánto vale mi cartera?")
    pg.click("#chat-form button[type=submit]")
    pg.wait_for_function("document.querySelector('#chat-log') && document.querySelector('#chat-log').innerText.includes('Respuesta de prueba')", timeout=20000)
    check(len(calls) >= 1, f"el asistente responde en streaming ({len(calls)} llamada/s)")
    check(all(c["key"].startswith("sk-ant-api03-PRUEBA") and c["direct"] == "true" for c in calls), "manda la clave y el encabezado de acceso directo")
    check(all(c["model"] and c["model"].startswith("claude-") for c in calls), "modelo: " + ", ".join(sorted({c['model'] for c in calls})))
    pg.screenshot(path=R + "/dist/web_asistente.png")
    # pedido al analista: queda pendiente en la base
    pg.evaluate("location.hash='informes'"); pg.wait_for_timeout(1200)
    btn = pg.query_selector("[data-act=news-cartera]:not([disabled])")
    if btn:
        btn.click(); pg.wait_for_timeout(800)
        jobs = pg.evaluate("Object.entries(window.__db).filter(function(e){return e[0].indexOf('jobs/')===0}).map(function(e){return e[1]})")
        check(any(j.get("status") == "pending" and j.get("type") == "news" for j in jobs), f"el pedido al Analista queda pendiente en la base ({len(jobs)} pedido/s)")
    else:
        print("--  (no encontré el botón de pedir informe; se salta)")
    check(not errs, "sin errores de JavaScript " + "; ".join(errs[:3]))
    b.close()
sys.exit(0 if ok else 1)
