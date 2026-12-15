/* Plataforma web de Cartera JM (GitHub Pages + Firebase).
 * Reemplaza las capacidades del artefacto de Claude con la misma interfaz (window.claude.use):
 *   db        → Firestore (colección raíz CONFIG.root, solo tu usuario), con "prices", "fx" y "bench"
 *               virtuales: se arman con los datos del repositorio cartera-datos más tus cargas manuales.
 *   sample    → API de Anthropic con la clave guardada SOLO en este navegador (localStorage).
 *   downloads → descarga de archivos del navegador.
 *   mcp       → no existe en la web (el Analista toma los pedidos desde la base en su horario).
 * El motor, el importador y las pantallas no cambian. */
(function () {
  "use strict";
  var CFG = window.CARTERA_CONFIG || {};
  var MOCK = window.__platformMock || null;            // solo en los tests
  var KEY_STORE = "cartera.anthropicKey";
  var MODELS = { quick: "claude-haiku-5-5", "default": "claude-sonnet-5-5", complex: "claude-opus-5-5" };

  var W = window.CarteraWeb = { user: null, market: null, marketErr: null, aiKey: null, models: MODELS };

  /* ---------------- clave de Anthropic (solo en este navegador) ---------------- */
  function readKey() { try { return localStorage.getItem(KEY_STORE) || null; } catch (e) { return null; } }
  W.aiKey = readKey();
  W.setKey = function (k) {
    k = String(k || "").trim();
    try { if (k) localStorage.setItem(KEY_STORE, k); else localStorage.removeItem(KEY_STORE); } catch (e) { /* */ }
    W.aiKey = k || null;
    caps.sample = W.aiKey ? sample : null;
    return !!W.aiKey;
  };
  W.keyHint = function () { var k = W.aiKey; return k ? k.slice(0, 7) + "…" + k.slice(-4) : null; };

  /* ---------------- datos de mercado (repositorio cartera-datos) ---------------- */
  var marketSubs = [];
  function onMarket(cb) { marketSubs.push(cb); if (W.market) cb(); return function () { marketSubs = marketSubs.filter(function (x) { return x !== cb; }); }; }
  // sha: lee el archivo de un commit puntual (recién bajado), sin esperar la caché de 5 minutos de raw.githubusercontent
  W.loadMarket = function (force, sha) {
    if (MOCK) { if (sha && MOCK.bundleAfter) MOCK.bundle = MOCK.bundleAfter; W.market = MOCK.bundle || null; W.marketAt = new Date().toISOString(); marketSubs.forEach(function (f) { f(); }); return Promise.resolve(W.market); }
    var base = CFG.dataRepo || "";
    if (sha && /\/main\/data\/$/.test(base)) base = base.replace(/\/main\/data\/$/, "/" + sha + "/data/");
    var url = base + "bundle.json" + (force && !sha ? "?t=" + Date.now() : "");
    W.marketLoading = true;
    return fetch(url, { cache: force ? "no-store" : "default" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (b) {
      W.market = b; W.marketErr = null; W.marketAt = new Date().toISOString(); W.marketLoading = false;
      marketSubs.forEach(function (f) { try { f(); } catch (e) { console.error(e); } });
      return b;
    }).catch(function (e) {
      W.marketErr = String(e && e.message || e); W.marketLoading = false;
      marketSubs.forEach(function (f) { try { f(); } catch (x) { /* */ } });
      throw e;
    });
  };

  /* ---------------- actualizar precios en el momento: GitHub Actions (clave solo en este navegador) ---------------- */
  var GH_STORE = "cartera.githubToken";
  var GH_REPO = CFG.dataRepoName || ((CFG.dataRepo || "").match(/githubusercontent\.com\/([^\/]+\/[^\/]+)\//) || [])[1] || "jmn1235/cartera-datos";
  var GH_WF = CFG.dataWorkflow || "datos.yml";
  function readGh() { try { return localStorage.getItem(GH_STORE) || null; } catch (e) { return null; } }
  W.ghToken = readGh();
  W.ghRepo = GH_REPO;
  W.setGhToken = function (k) {
    k = String(k || "").trim();
    try { if (k) localStorage.setItem(GH_STORE, k); else localStorage.removeItem(GH_STORE); } catch (e) { /* */ }
    W.ghToken = k || null;
    return !!W.ghToken;
  };
  W.ghHint = function () { var k = W.ghToken; return k ? k.slice(0, 11) + "…" + k.slice(-4) : null; };
  function ghErr(code, message, extra) { var e = new Error(message); e.code = code; if (extra) Object.assign(e, extra); return e; }
  function ghStatusErr(st) {
    if (st === 401) return ghErr("gh_auth", "La clave de GitHub no sirve o venció. Cargá una nueva en Ajustes.");
    if (st === 403 || st === 404) return ghErr("gh_perm", "La clave de GitHub no tiene permiso sobre " + GH_REPO.split("/")[1] + ": necesita Actions (lectura y escritura) y Contents (solo lectura) en ese repositorio.");
    if (st === 422) return ghErr("gh_wf", "La tarea de precios de GitHub no acepta corridas a pedido.");
    return ghErr("gh_other", "GitHub respondió con un error (" + st + "). Probá de nuevo en un rato.");
  }
  function gh(path, opts) {
    opts = opts || {};
    var h = { Accept: "application/vnd.github+json", Authorization: "Bearer " + W.ghToken, "X-GitHub-Api-Version": "2022-11-28" };
    if (opts.body) h["content-type"] = "application/json";
    return fetch("https://api.github.com" + path, { method: opts.method || "GET", headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw ghStatusErr(r.status);
        return r.status === 204 ? null : r.json();
      }, function () { throw ghErr("offline", "Sin conexión: no se pudo hablar con GitHub."); });
  }
  var REPO_PATH = "/repos/" + GH_REPO, WF_PATH = REPO_PATH + "/actions/workflows/" + GH_WF;
  // Prueba la clave: ver la tarea (Actions) y leer el último commit (Contents)
  W.ghCheck = function () {
    if (!W.ghToken) return Promise.reject(ghErr("gh_none", "Falta la clave de GitHub."));
    return gh(WF_PATH).then(function () { return gh(REPO_PATH + "/commits/main"); }).then(function () { return true; });
  };
  W.priceRun = null;
  // Pide a GitHub que baje los precios ya, espera a que termine y lee el archivo nuevo.
  // onStatus(run) avisa cada cambio de fase: start → queued → running → reading.
  W.refreshPrices = function (onStatus) {
    if (!W.ghToken) return Promise.reject(ghErr("gh_none", "Falta la clave de GitHub: cargala en Ajustes."));
    if (W.priceRun) return W.priceRun.promise;
    var POLL = (MOCK && MOCK.ghPoll) || 8000, MAXWAIT = 12 * 60000, t0 = Date.now();
    var run = W.priceRun = { phase: "start", at: new Date().toISOString() };
    function set(ph, extra) { run.phase = ph; if (extra) Object.assign(run, extra); if (onStatus) { try { onStatus(run); } catch (e) { /* */ } } }
    function wait(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
    function runs() { return gh(WF_PATH + "/runs?event=workflow_dispatch&per_page=5").then(function (x) { return (x && x.workflow_runs) || []; }); }
    function poll() {
      if (Date.now() - t0 > MAXWAIT) return Promise.reject(ghErr("gh_slow", "GitHub está tardando más de lo normal. Siguen los precios anteriores; probá de nuevo en un rato."));
      return wait(POLL).then(runs).then(function (rs) {
        var r = rs.filter(function (x) { return Date.parse(x.created_at) >= t0 - 90e3; })[0];
        if (!r) { set("queued"); return poll(); }
        if (r.status !== "completed") { set(r.status === "in_progress" ? "running" : "queued", { url: r.html_url }); return poll(); }
        if (r.conclusion !== "success") throw ghErr("gh_failed", "La actualización falló en GitHub. Siguen los precios anteriores; probá de nuevo en un rato.", { url: r.html_url });
        set("reading");
        return gh(REPO_PATH + "/commits/main").then(function (c) { return W.loadMarket(true, c && c.sha); });
      });
    }
    set("start");
    // si ya hay una corrida a pedido en marcha (por ejemplo, desde otro dispositivo), se espera esa
    var p = runs().then(function (rs) {
      var live = rs.filter(function (x) { return x.status !== "completed" && Date.now() - Date.parse(x.created_at) < 15 * 60000; })[0];
      if (live) { t0 = Date.parse(live.created_at); set("running", { url: live.html_url }); return poll(); }
      return gh(WF_PATH + "/dispatches", { method: "POST", body: { ref: "main" } }).then(function () { set("queued"); return poll(); });
    }).then(function (b) { W.priceRun = null; return b; }, function (e) { W.priceRun = null; throw e; });
    run.promise = p;
    return p;
  };

  function weekday(d) { var x = new Date(d + "T12:00:00Z").getUTCDay(); return x > 0 && x < 6; }
  function todayAR() { return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5); }

  // Serie de precios de un activo según su tipo y moneda (misma regla que scripts/sync.py)
  function assetSeries(id, a, b) {
    var typ = a.type || "otro", ccy = a.priceCurrency || "ARS", series = {}, sym, src, live = null;
    var isUS = typ === "accion_usa" || /\.E$/.test(id);
    if (isUS) {
      sym = a.underlying || (/\.E$/.test(id) ? id.slice(0, -2) : id);
      series = b.us && b.us[sym] ? b.us[sym] : {};
      src = "Yahoo Finance";
    } else {
      var cands = [];
      if (ccy === "USD_MEP" && !/D$/.test(id)) cands.push(id + "D");
      else if (ccy === "USD_CABLE" && !/C$/.test(id)) cands.push(id + "C");
      cands.push(id);
      sym = cands.filter(function (c) { return b.live && b.live[c]; })[0] || cands[0];
      series = (b.hist && b.hist[sym]) || {};
      live = b.live ? b.live[sym] : null;
      src = "data912";
    }
    var scale = Number(a.priceScale) || 1, out = {};
    Object.keys(series).forEach(function (d) { var p = Number(series[d]); if (p > 0) out[d] = { p: Math.round(p * scale * 1e6) / 1e6, src: src }; });
    var t = todayAR(), lt = liveDate(b);
    if (live && live[0] > 0 && lt && !out[lt]) out[lt] = { p: Math.round(live[0] * scale * 1e6) / 1e6, src: src + " (en vivo)" };
    // datos malos de un día fuera y factor de cambio de ratio en los cierres anteriores (cartera-datos: adj)
    var adj = !isUS && b.adj ? b.adj[sym] : null, dropped = [];
    if (window.Engine && window.Engine.cleanSeries) { var cl = window.Engine.cleanSeries(out, adj); out = cl.series; dropped = cl.dropped; }
    var ds = Object.keys(out).sort(), last = ds[ds.length - 1];
    if (!last) return null;
    var st = daysBetween(last, t) > 5 ? "single" : "ok";
    if (ds.length >= 2) { var p1 = out[last].p, p0 = out[ds[ds.length - 2]].p; if (p0 && Math.abs(p1 / p0 - 1) > 0.25) st = "discrepancy"; }
    out[last] = Object.assign({}, out[last], { st: st, chk: src + " · " + sym + " · cierre " + last });
    // activo de origen (precio de EE.UU. en US$) para mostrar los precios de los CEDEARs
    var osym = !isUS && b.origen ? (b.origen[sym] || b.origen[id]) : null, oser = osym && b.px ? b.px[osym] : null, origin = null;
    if (oser && (typ === "cedear" || typ === "cedear_etf")) { origin = { sym: osym, series: {} }; Object.keys(oser).forEach(function (d) { var v = Number(oser[d]); if (v > 0) origin.series[d] = v; }); }
    return { series: out, origin: origin, adj: adj || null, meta: { src: src, sym: sym, lastRun: b.updatedAt || null, lastStatus: st, chk: src + " · " + sym, dropped: dropped.length ? dropped : null, adj: adj || null } };
  }
  // Fecha que corresponde al precio "en vivo" del paquete: la publica cartera-datos (de 11 a 17 es la rueda de hoy; antes,
  // el cierre de la rueda anterior). Paquetes viejos sin ese dato: hoy, si es día hábil.
  function liveDate(b) { if (b && b.liveDate) return b.liveDate; var t = todayAR(); return weekday(t) ? t : null; }

  /* ---------------- Firestore con colecciones virtuales ---------------- */
  function snapDoc(id, data) { return { id: id, exists: data != null, data: function () { return data == null ? undefined : data; }, metadata: { fromCache: false, hasPendingWrites: false } }; }
  function snapQuery(list) { return { docs: list, size: list.length, empty: !list.length, docChanges: function () { return []; }, metadata: { fromCache: false, hasPendingWrites: false } }; }

  function makeDb(fs, root) {
    var FV = window.firebase && window.firebase.firestore ? window.firebase.firestore.FieldValue : null;
    function full(p) { return root ? root + "/" + p : p; }
    function fix(d) { // "__delete__" del artefacto → borrar campo en Firestore
      if (!d || typeof d !== "object" || Array.isArray(d)) return d;
      var o = {};
      Object.keys(d).forEach(function (k) {
        var v = d[k];
        if (v && typeof v === "object" && v.__delete__ === true && FV) o[k] = FV.delete();
        else if (v && typeof v === "object" && !Array.isArray(v)) o[k] = fix(v);
        else if (v !== undefined) o[k] = v;
      });
      return o;
    }
    function wrapDoc(ref) {
      return {
        id: ref.id, path: ref.path.slice(root.length + 1),
        get: function () { return ref.get(); },
        set: function (d) { return ref.set(fix(d)); },
        update: function (d) { return ref.get().then(function (s) { if (!s.exists) throw { code: "not_found", message: "no existe" }; return ref.set(fix(d), { merge: true }); }); },
        delete: function () { return ref.delete(); },
        onSnapshot: function (cb, err) { return ref.onSnapshot(cb, err); },
        collection: function (p) { return wrapQuery(ref.collection(p)); }
      };
    }
    function wrapQuery(q) {
      var o = {
        where: function (f, op, v) { return wrapQuery(q.where(f, op, v)); },
        orderBy: function (f, d) { return wrapQuery(q.orderBy(f, d || "asc")); },
        limit: function (n) { return wrapQuery(q.limit(n)); },
        get: function () { return q.get(); },
        onSnapshot: function (cb, err) { return q.onSnapshot(cb, err); }
      };
      if (q.doc) { o.doc = function (id) { return wrapDoc(id ? q.doc(id) : q.doc()); }; o.add = function (d) { var r = q.doc(); return r.set(fix(d)).then(function () { return wrapDoc(r); }); }; o.path = q.path; }
      return o;
    }

    // ---- precios: repositorio + cargas manuales (Firestore "prices", solo lo manual) ----
    function virtualPrices(cb, err) {
      var assets = null, manual = null;
      function emit() {
        if (assets === null || manual === null) return;
        var b = W.market || {}, list = [];
        var ids = {};
        Object.keys(assets).forEach(function (id) { ids[id] = 1; });
        Object.keys(manual).forEach(function (id) { ids[id] = 1; });
        Object.keys(ids).sort().forEach(function (id) {
          var a = assets[id] || {}, r = W.market ? assetSeries(id, a, b) : null, man = manual[id];
          if (!r && !man) return;
          var series = Object.assign({}, r ? r.series : {}), meta = r ? r.meta : { src: "manual" };
          if (man && man.series) Object.keys(man.series).forEach(function (d) { series[d] = man.series[d]; });
          list.push(snapDoc(id, { series: series, meta: meta, origin: r ? r.origin : null, adj: r ? r.adj : null }));
        });
        cb(snapQuery(list));
      }
      var u1 = fs.collection(full("assets")).onSnapshot(function (q) { assets = {}; q.docs.forEach(function (d) { assets[d.id] = d.data(); }); emit(); }, err);
      var u2 = fs.collection(full("prices")).onSnapshot(function (q) { manual = {}; q.docs.forEach(function (d) { manual[d.id] = d.data(); }); emit(); }, err);
      var u3 = onMarket(emit);
      return function () { u1(); u2(); u3(); };
    }
    function virtualFx(cb, err) {
      var manual = null;
      function emit() {
        if (manual === null) return;
        var years = {}, fx = (W.market && W.market.fx) || { mep: {}, ccl: {} };
        ["mep", "ccl"].forEach(function (k) {
          Object.keys(fx[k] || {}).forEach(function (d) {
            var y = "y" + d.slice(0, 4); years[y] = years[y] || {};
            var e = years[y][d] = years[y][d] || { src: "argentinadatos" }; e[k] = fx[k][d];
          });
        });
        // Dólar del día del precio en vivo, si argentinadatos todavía no lo publicó: implícito en el AL30 (pesos ÷ dólares) del
        // mismo panel en vivo. Así el precio de hoy no se divide por el MEP de ayer.
        var lb = W.market || {}, lt = liveDate(lb), lv = lb.live || {}, px = function (k) { return lv[k] && lv[k][0] > 0 ? lv[k][0] : null; };
        if (lt && px("AL30")) {
          var y0 = "y" + lt.slice(0, 4), e0 = (years[y0] = years[y0] || {})[lt] || {}, add = {};
          if (!(e0.mep > 0) && px("AL30D")) add.mep = Math.round(px("AL30") / px("AL30D") * 100) / 100;
          if (!(e0.ccl > 0) && px("AL30C")) add.ccl = Math.round(px("AL30") / px("AL30C") * 100) / 100;
          if (add.mep || add.ccl) years[y0][lt] = Object.assign({}, e0, add, { src: (e0.src ? e0.src + " + " : "") + "implícito AL30 en vivo (data912)", implied: true });
        }
        Object.keys(manual).forEach(function (y) { var s = (manual[y] && manual[y].series) || {}; years[y] = years[y] || {}; Object.keys(s).forEach(function (d) { years[y][d] = Object.assign({}, years[y][d] || {}, s[d]); }); });
        cb(snapQuery(Object.keys(years).sort().map(function (y) { return snapDoc(y, { series: years[y] }); })));
      }
      var u1 = fs.collection(full("fx")).onSnapshot(function (q) { manual = {}; q.docs.forEach(function (d) { manual[d.id] = d.data(); }); emit(); }, err);
      var u2 = onMarket(emit);
      return function () { u1(); u2(); };
    }
    function virtualBench(cb, err) {
      var manual = {};
      function emit() {
        var us = (W.market && W.market.us) || {}, ids = {};
        ["SPY", "ACWI", "AGG", "GLD"].forEach(function (s) { if (us[s]) ids[s] = 1; });
        Object.keys(manual).forEach(function (s) { ids[s] = 1; });
        cb(snapQuery(Object.keys(ids).sort().map(function (s) {
          var ser = {}; Object.keys(us[s] || {}).forEach(function (d) { ser[d] = { p: us[s][d], src: "Yahoo Finance" }; });
          var m = (manual[s] && manual[s].series) || {}; Object.keys(m).forEach(function (d) { ser[d] = m[d]; });
          return snapDoc(s, { series: ser });
        })));
      }
      var u1 = fs.collection(full("bench")).onSnapshot(function (q) { manual = {}; q.docs.forEach(function (d) { manual[d.id] = d.data(); }); emit(); }, err);
      var u2 = onMarket(emit);
      return function () { u1(); u2(); };
    }
    // Precios de origen (Yahoo, sin dividendos) de cualquier símbolo del repositorio: índice de referencia de las tesis (SPY, SMH…)
    function virtualPx(cb) {
      var cache = null, at = null;
      function emit() {
        var px = (W.market && W.market.px) || {};
        if (cache && at === px) return cb(cache);
        at = px;
        cache = snapQuery(Object.keys(px).sort().map(function (sym) {
          var ser = {}, raw = px[sym] || {}; Object.keys(raw).forEach(function (d) { var v = raw[d]; ser[d] = { p: v && typeof v === "object" ? v.p : v }; });
          return snapDoc(sym, { series: ser });
        }));
        cb(cache);
      }
      return onMarket(emit);
    }
    var VIRTUAL = { prices: virtualPrices, fx: virtualFx, bench: virtualBench, px: virtualPx };

    return {
      // Todo lo que hay en Firestore de esas colecciones (sin los precios del repositorio): { colección: { id: datos } }
      dump: function (colls) {
        return Promise.all(colls.map(function (c) {
          return fs.collection(full(c)).get().then(function (q) { var m = {}; q.docs.forEach(function (d) { m[d.id] = d.data(); }); return [c, m]; });
        })).then(function (pairs) { var o = {}; pairs.forEach(function (x) { o[x[0]] = x[1]; }); return o; });
      },
      doc: function (p) { return wrapDoc(fs.doc(full(p))); },
      collection: function (p) {
        var w = wrapQuery(fs.collection(full(p)));
        if (VIRTUAL[p]) w.onSnapshot = function (cb, err) { return VIRTUAL[p](cb, err || function () { /* */ }); };
        return w;
      }
    };
  }

  /* ---------------- IA: API de Anthropic con la clave del navegador ---------------- */
  function blobToB64(blob) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { var s = String(fr.result); res({ type: blob.type || "image/png", data: s.slice(s.indexOf(",") + 1) }); };
      fr.onerror = function () { rej(fr.error); };
      fr.readAsDataURL(blob);
    });
  }
  function aiError(code, message, extra) { var e = new Error(message); e.code = code; if (extra) Object.assign(e, extra); return e; }
  function callApi(body, signal, onDelta) {
    if (!W.aiKey) return Promise.reject(aiError("not_granted", "Falta la clave de Anthropic: cargala en Ajustes."));
    var stream = !!onDelta;
    if (stream) body = Object.assign({}, body, { stream: true });
    return fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: signal,
      headers: { "content-type": "application/json", "x-api-key": W.aiKey, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
      body: JSON.stringify(body)
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) {
        var msg = t; try { msg = JSON.parse(t).error.message; } catch (e) { /* */ }
        var code = r.status === 401 || r.status === 403 ? "not_granted" : r.status === 429 ? "rate_limited" : r.status === 529 ? "overloaded" : r.status === 400 ? "invalid_request" : "upstream_error";
        throw aiError(code, msg);
      });
      if (!stream) return r.json();
      // lectura del stream (server-sent events) armando el mensaje completo
      var reader = r.body.getReader(), dec = new TextDecoder(), buf = "", msg = { content: [], stop_reason: null }, cur = null;
      function handle(ev) {
        if (ev.type === "message_start") { msg = Object.assign({}, ev.message, { content: [], usage: Object.assign({}, ev.message.usage || {}) }); }
        else if (ev.type === "content_block_start") { cur = Object.assign({}, ev.content_block); if (cur.type === "text") cur.text = ""; if (cur.type === "tool_use") cur._json = ""; if (cur.type === "thinking") { cur.thinking = cur.thinking || ""; cur.signature = cur.signature || ""; } msg.content[ev.index] = cur; }
        else if (ev.type === "content_block_delta") {
          var c = msg.content[ev.index];
          if (ev.delta.type === "text_delta") { c.text += ev.delta.text; onDelta(ev.delta.text); }
          else if (ev.delta.type === "input_json_delta") c._json += ev.delta.partial_json;
          // Razonamiento del modelo: hay que guardarlo entero (texto y firma) para reenviarlo tal cual en la vuelta de herramientas
          else if (ev.delta.type === "thinking_delta") c.thinking = (c.thinking || "") + ev.delta.thinking;
          else if (ev.delta.type === "signature_delta") c.signature = (c.signature || "") + ev.delta.signature;
        } else if (ev.type === "content_block_stop") { var b = msg.content[ev.index]; if (b && b.type === "tool_use") { try { b.input = b._json ? JSON.parse(b._json) : {}; } catch (e) { b.input = {}; } delete b._json; } }
        else if (ev.type === "message_delta") { msg.stop_reason = ev.delta.stop_reason; if (ev.usage) Object.assign(msg.usage = msg.usage || {}, ev.usage); }
        else if (ev.type === "error") throw aiError("upstream_error", ev.error && ev.error.message || "error");
      }
      function pump() {
        return reader.read().then(function (x) {
          if (x.done) return msg;
          buf += dec.decode(x.value, { stream: true });
          var parts = buf.split("\n\n"); buf = parts.pop();
          parts.forEach(function (p) { var line = p.split("\n").filter(function (l) { return l.indexOf("data:") === 0; }).map(function (l) { return l.slice(5).trim(); }).join(""); if (line) handle(JSON.parse(line)); });
          return pump();
        });
      }
      return pump();
    });
  }
  /* ---------------- uso de la clave (solo en este navegador) ---------------- */
  var USAGE_KEY = "cartera.aiUsage";
  function usageAll() { try { return JSON.parse(localStorage.getItem(USAGE_KEY) || "{}") || {}; } catch (e) { return {}; } }
  function recordUsage(model, u) {
    if (!u) return;
    try {
      var all = usageAll(), m = new Date().toISOString().slice(0, 7);
      var row = ((all[m] = all[m] || {})[model] = all[m][model] || { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
      row.calls++; row.input += u.input_tokens || 0; row.output += u.output_tokens || 0;
      row.cacheRead += u.cache_read_input_tokens || 0; row.cacheWrite += u.cache_creation_input_tokens || 0;
      var ks = Object.keys(all).sort(); while (ks.length > 13) delete all[ks.shift()];
      localStorage.setItem(USAGE_KEY, JSON.stringify(all));
    } catch (e) { /* sin almacenamiento: no se cuenta */ }
  }
  W.usage = function () { return usageAll(); };
  W.clearUsage = function () { try { localStorage.removeItem(USAGE_KEY); } catch (e) { /* */ } };
  // Caché de prompt: marca el final de las herramientas, el primer mensaje (contexto de la cartera) y el último,
  // así cada vuelta de herramientas y cada pregunta siguiente del chat releen lo anterior a menor costo.
  function withCache(msgs, multi) {
    if (!multi) return msgs;
    var out = msgs.map(function (m) { return { role: m.role, content: m.content }; });
    function mark(i) {
      var m = out[i]; if (!m) return;
      var c = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content.map(function (b) { return Object.assign({}, b); });
      if (!c.length) return;
      c[c.length - 1] = Object.assign({}, c[c.length - 1], { cache_control: { type: "ephemeral" } });
      out[i] = { role: m.role, content: c };
    }
    mark(0); if (out.length > 1) mark(out.length - 1);
    return out;
  }
  function textOf(msg) { return (msg.content || []).filter(function (c) { return c.type === "text"; }).map(function (c) { return c.text; }).join(""); }

  function sample(input, opts) {
    opts = opts || {};
    var msgs = typeof input === "string" ? [{ role: "user", content: input }] : input.map(function (m) { return { role: m.role, content: m.content }; });
    var model = opts.model || MODELS[opts.modelTier || "default"] || MODELS["default"];
    var tools = (opts.tools || []).map(function (t) { return { name: t.name, description: t.description || "", input_schema: t.inputSchema || { type: "object", properties: {} } }; });
    var byName = {}; (opts.tools || []).forEach(function (t) { byName[t.name] = t; });
    var imgs = opts.images && opts.images.length ? Promise.all(opts.images.map(blobToB64)) : Promise.resolve([]);
    var full = "";
    return imgs.then(function (b64) {
      if (b64.length) {
        var last = msgs[msgs.length - 1];
        last.content = b64.map(function (i) { return { type: "image", source: { type: "base64", media_type: i.type, data: i.data } }; }).concat([{ type: "text", text: String(last.content) }]);
      }
      var turns = 0;
      function step() {
        var multi = tools.length > 0 || msgs.length > 1;
        var body = { model: model, max_tokens: opts.maxTokens || 8000, messages: withCache(msgs, multi) };
        if (tools.length) body.tools = tools.map(function (t, i) { return i === tools.length - 1 ? Object.assign({}, t, { cache_control: { type: "ephemeral" } }) : t; });
        var before = full;
        return callApi(body, opts.signal, opts.onText ? function (d) { full += d; opts.onText({ text: full, delta: d }); } : null).then(function (msg) {
          recordUsage(model, msg.usage);
          if (!opts.onText) full = before + textOf(msg);
          if (msg.stop_reason === "tool_use" && turns++ < 12) {
            var uses = msg.content.filter(function (c) { return c.type === "tool_use"; });
            msgs.push({ role: "assistant", content: msg.content.filter(function (c) { return c && !(c.type === "thinking" && !(c.thinking && c.signature)); }) });
            return Promise.all(uses.map(function (u) {
              var t = byName[u.name];
              return Promise.resolve().then(function () { return t ? t.execute(u.input || {}) : { error: "herramienta desconocida" }; })
                .then(function (r) { return { type: "tool_result", tool_use_id: u.id, content: JSON.stringify(r === undefined ? null : r) }; },
                  function (e) { return { type: "tool_result", tool_use_id: u.id, content: String(e && e.message || e), is_error: true }; });
            })).then(function (results) { msgs.push({ role: "user", content: results }); if (full && !/\n$/.test(full)) full += "\n\n"; return step(); });
          }
          return { text: full, truncated: msg.stop_reason === "max_tokens", modelApplied: model };
        });
      }
      return step();
    }).catch(function (e) {
      if (e && e.name === "AbortError") throw aiError("aborted", "Cancelado", { text: full });
      if (e && !e.code) throw aiError("network", String(e.message || e), { text: full });
      e.text = full; throw e;
    });
  }
  sample.json = function (input, opts) {
    return sample(input, opts).then(function (r) {
      var t = r.text.trim(), m = t.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (m) t = m[1];
      var i = t.search(/[\[{]/), j = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
      if (i < 0 || j < i) throw aiError("bad_json", "La respuesta no trajo JSON");
      return JSON.parse(t.slice(i, j + 1));
    });
  };
  sample.limits = function () { return Promise.resolve({ images: { maxCount: 20, maxBytes: 5 * 1024 * 1024 }, tools: true }); };

  /* ---------------- descargas ---------------- */
  var downloads = {
    save: function (o) {
      var data = o.data, blob = data instanceof Blob ? data : new Blob([data], { type: o.mimeType || "application/octet-stream" });
      var url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = o.filename || "archivo"; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
      return Promise.resolve({ saved: true });
    }
  };

  /* ---------------- entrada con Google ---------------- */
  var caps = { db: null, sample: W.aiKey ? sample : null, downloads: downloads, mcp: null };
  var resolveReady, ready = new Promise(function (r) { resolveReady = r; });

  function gate(html) {
    var g = document.getElementById("auth-gate");
    if (!g) { g = document.createElement("div"); g.id = "auth-gate"; document.body.appendChild(g); }
    g.innerHTML = html; g.hidden = !html;
  }
  function loginScreen(msg) {
    gate('<div class="ag-box"><div class="ag-logo" aria-hidden="true"><svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v12a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/></svg></div><h1>Cartera JM</h1><p>Entrá con tu cuenta de Google para ver tu cartera.</p>' +
      (msg ? '<p class="ag-err" role="alert">' + msg + "</p>" : "") + '<button type="button" class="btn" id="ag-login">Entrar con Google</button></div>');
    document.getElementById("ag-login").onclick = function () {
      var prov = new window.firebase.auth.GoogleAuthProvider();
      window.firebase.auth().signInWithPopup(prov).catch(function (e) {
        if (e && e.code === "auth/popup-blocked") return window.firebase.auth().signInWithRedirect(prov);
        loginScreen("No se pudo entrar: " + (e && e.message || e));
      });
    };
  }
  /* ---------------- permiso de Google Drive (respaldo) ----------------
     Scope drive.file: la app solo ve los archivos que ella misma crea. Se pide reautenticando al usuario ya logueado
     (ventana emergente; si el celular la bloquea, redirección y se sigue al volver). El token se guarda en memoria ~50 min. */
  var DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file", DRIVE_FLAG = "cartera.driveAuth", driveTok = null;
  function driveAuthError(e) {
    var c = e && e.code || "";
    var err = function (code, msg) { var x = new Error(msg); x.code = code; return x; };
    if (/popup-closed-by-user|cancelled-popup-request|user-cancelled|access-denied/.test(c)) return err("not_granted", "No se dio el permiso para Google Drive (se cerró la ventana de Google). Tocá Respaldar y aceptá el acceso a Drive.");
    if (/network-request-failed/.test(c)) return err("offline", "Sin conexión: no se pudo pedir el permiso a Google. Revisá internet y volvé a intentar.");
    if (/user-mismatch/.test(c)) return err("mismatch", "En la ventana de Google elegí la misma cuenta con la que entraste a la app (" + ((W.user && W.user.email) || "") + ").");
    return err("auth", "Google no dio el permiso para Drive: " + (e && e.message || c || "error desconocido"));
  }
  function driveProvider() {
    var prov = new window.firebase.auth.GoogleAuthProvider();
    prov.addScope(DRIVE_SCOPE);
    if (W.user && W.user.email) prov.setCustomParameters({ login_hint: W.user.email });
    return prov;
  }
  W.driveToken = function (opts) {
    opts = opts || {};
    if (MOCK) return MOCK.driveAuthError ? Promise.reject(driveAuthError({ code: MOCK.driveAuthError })) : MOCK.driveToken ? Promise.resolve(MOCK.driveToken) : Promise.reject(driveAuthError({ code: "auth/internal-error", message: "sin token de prueba" }));
    if (!opts.force && driveTok && Date.now() < driveTok.exp) return Promise.resolve(driveTok.token);
    var u = window.firebase.auth().currentUser;
    if (!u) return Promise.reject(driveAuthError({ code: "auth/no-current-user", message: "No hay sesión iniciada" }));
    var prov = driveProvider();
    return u.reauthenticateWithPopup(prov).then(function (res) {
      var t = res && res.credential && res.credential.accessToken;
      if (!t) throw driveAuthError({ code: "auth/no-token", message: "Google no devolvió el permiso" });
      driveTok = { token: t, exp: Date.now() + 50 * 60 * 1000 };
      return t;
    }, function (e) {
      if (e && /popup-blocked|operation-not-supported/.test(e.code || "")) {
        try { sessionStorage.setItem(DRIVE_FLAG, "1"); } catch (x) { /* */ }
        return u.reauthenticateWithRedirect(prov).then(function () { return new Promise(function () { /* la página se va a Google */ }); });
      }
      throw driveAuthError(e);
    });
  };
  W.driveForget = function () { driveTok = null; };
  W.driveFetch = function (url, init) { return window.fetch(url, init); };
  // Al volver de la redirección de Google: tomar el permiso y avisar a la app que siga solo con el respaldo.
  function driveRedirectResume() {
    var flag = null; try { flag = sessionStorage.getItem(DRIVE_FLAG); } catch (x) { /* */ }
    if (!flag) return;
    try { sessionStorage.removeItem(DRIVE_FLAG); } catch (x) { /* */ }
    window.firebase.auth().getRedirectResult().then(function (res) {
      var t = res && res.credential && res.credential.accessToken;
      if (!t) return;
      driveTok = { token: t, exp: Date.now() + 50 * 60 * 1000 };
      W.driveResume = true;
      try { window.dispatchEvent(new Event("cartera-drive-resume")); } catch (x) { /* */ }
    }).catch(function (e) { W.driveResumeError = driveAuthError(e); try { window.dispatchEvent(new Event("cartera-drive-resume")); } catch (x) { /* */ } });
  }
  W.signOut = function () { if (window.firebase && window.firebase.auth) window.firebase.auth().signOut().then(function () { location.reload(); }); };

  function start() {
    if (MOCK) {
      W.user = MOCK.user || { uid: "test", email: "test@example.com", displayName: "Prueba" };
      caps.db = makeDb(MOCK.firestore, MOCK.root != null ? MOCK.root : (CFG.root || "carteras/jm"));
      W.loadMarket().catch(function () { /* */ });
      resolveReady();
      return;
    }
    if (!window.firebase || !CFG.firebase || !CFG.firebase.apiKey) { gate('<div class="ag-box"><h1>Cartera JM</h1><p class="ag-err">Falta la configuración de Firebase (config.js).</p></div>'); return; }
    window.firebase.initializeApp(CFG.firebase);
    var fs = window.firebase.firestore();
    try { fs.settings({ ignoreUndefinedProperties: true, merge: true }); } catch (e) { /* */ }
    try { fs.enablePersistence({ synchronizeTabs: true }).catch(function () { /* sin caché offline */ }); } catch (e) { /* */ }
    window.firebase.auth().onAuthStateChanged(function (u) {
      if (!u) { W.user = null; loginScreen(); return; }
      if (CFG.ownerEmail && String(u.email).toLowerCase() !== String(CFG.ownerEmail).toLowerCase()) {
        loginScreen("La cuenta " + u.email + " no tiene acceso a esta cartera."); window.firebase.auth().signOut(); return;
      }
      W.user = u; gate("");
      if (caps.db) return;
      caps.db = makeDb(fs, CFG.root || "carteras/jm");
      W.loadMarket().catch(function () { /* la app muestra el error */ });
      driveRedirectResume();
      resolveReady();
    });
  }

  window.claude = { use: function (name) { return ready.then(function () { return caps[name] || null; }); } };
  W.caps = caps;
  // recarga de precios cada 15 minutos mientras la página está abierta (el repositorio se actualiza 3 veces por día hábil)
  setInterval(function () { if (W.user && document.visibilityState === "visible") W.loadMarket(true).catch(function () { /* */ }); }, 15 * 60 * 1000);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
