/* Respaldo de Cartera JM: armado del archivo, plan de restauración y Google Drive (API REST v3, sin gapi).
 * Sin dependencias del navegador: fetch se pasa como parámetro, así se prueba con Node. Exporta module.exports / window.Backup. */
(function (root) {
  "use strict";
  var APP = "Cartera JM";
  // Todo lo que vive en Firestore bajo la raíz de la cartera. Los precios y el dólar del repositorio público no van:
  // al restaurar vuelven solos; sí van las cargas manuales y la historia migrada (documentos de prices, fx y bench).
  var COLLECTIONS = ["settings", "assets", "ops", "prices", "fx", "bench", "reports", "theses", "reviews", "summaries", "jobs", "audit", "chat", "config"];
  var COLL_LABEL = { settings: "Ajustes", assets: "Activos", ops: "Operaciones", prices: "Precios cargados o migrados", fx: "Dólar cargado o migrado", bench: "Benchmarks cargados", reports: "Informes", theses: "Tesis", reviews: "Revisiones post-venta", summaries: "Resúmenes", jobs: "Pedidos al Analista", audit: "Historial de cambios", chat: "Asistente", config: "Configuración" };
  var DEFAULTS = { freq: 7, keep: 10 };
  var FOLDER_MIME = "application/vnd.google-apps.folder";
  var DRIVE = "https://www.googleapis.com/drive/v3/files", UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  // Nombre del archivo con la hora local: cartera-jm_respaldo_AAAA-MM-DD_HHMM.json
  function fileName(d, slug) {
    d = d || new Date();
    return (slug || "cartera-jm") + "_respaldo_" + d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "_" + pad(d.getHours()) + pad(d.getMinutes()) + ".json";
  }
  function folderName(app) { return (app || APP) + " respaldos"; }

  // dump: { colección: { id: documento } } tal como está en Firestore.
  function build(dump, extra) {
    var out = { app: APP, schema: 2, kind: "firestore", exportedAt: new Date().toISOString(), collections: {} };
    COLLECTIONS.forEach(function (c) { out.collections[c] = (dump && dump[c]) || {}; });
    if (extra) Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
    return out;
  }
  function counts(data) {
    var o = {};
    Object.keys((data && data.collections) || {}).forEach(function (c) { o[c] = Object.keys(data.collections[c] || {}).length; });
    return o;
  }

  // Respaldo viejo ("Descargar respaldo", schema 1) → colecciones. De precios y dólar se toman solo las cargas manuales
  // (o toda la historia si es el respaldo de migración), igual que la restauración anterior.
  function fromLegacy(d) {
    var c = { settings: {}, assets: {}, ops: {}, prices: {}, fx: {}, reports: {}, theses: {}, reviews: {}, summaries: {} };
    if (d.settings) { var sx = JSON.parse(JSON.stringify(d.settings)); delete sx.autoUpdate; delete sx.lastBackupAt; c.settings.main = sx; }
    Object.keys(d.assets || {}).forEach(function (id) { var a = JSON.parse(JSON.stringify(d.assets[id])); delete a.id; c.assets[id] = a; });
    (d.ops || []).forEach(function (o) { if (!o || !o.id) return; var x = JSON.parse(JSON.stringify(o)); delete x.id; c.ops[o.id] = x; });
    var isMan = function (e) { return e && (d.migration === true || e.src === "manual"); };
    Object.keys(d.prices || {}).forEach(function (id) {
      var ser = {}; Object.keys(d.prices[id] || {}).forEach(function (dt) { if (isMan(d.prices[id][dt])) ser[dt] = d.prices[id][dt]; });
      if (Object.keys(ser).length) c.prices[id] = { series: ser };
    });
    Object.keys(d.fx || {}).forEach(function (dt) { if (isMan(d.fx[dt])) { var y = "y" + dt.slice(0, 4); (c.fx[y] = c.fx[y] || { series: {} }).series[dt] = d.fx[dt]; } });
    ["reports", "theses", "reviews", "summaries"].forEach(function (k) { var src = d[k] || {}; Object.keys(src).forEach(function (id) { var x = JSON.parse(JSON.stringify(src[id])); delete x.id; c[k][id] = x; }); });
    return c;
  }
  function parse(text) {
    var d = JSON.parse(text);
    if (!d || d.app !== APP) throw new Error("No es un respaldo de " + APP + ".");
    return { exportedAt: d.exportedAt || null, legacy: !d.collections, collections: d.collections || fromLegacy(d) };
  }
  // Plan: por colección, cuántos trae el archivo, cuántos hay ahora y cuáles faltan (por id). Nada se pisa.
  // Excepciones: settings/main solo si la base todavía no tiene ajustes; config/backup nunca (es el estado de este respaldo).
  function plan(file, now) {
    var rows = [], total = 0;
    COLLECTIONS.forEach(function (c) {
      var f = (file.collections || {})[c] || {}, n = (now && now[c]) || {};
      var ids = Object.keys(f), missing = ids.filter(function (id) {
        if (Object.prototype.hasOwnProperty.call(n, id)) return false;
        if (c === "config" && id === "backup") return false;
        if (c === "settings" && Object.keys(n).length) return false;
        return true;
      });
      if (!ids.length && !Object.keys(n).length) return;
      rows.push({ coll: c, label: COLL_LABEL[c] || c, file: ids.length, now: Object.keys(n).length, missing: missing });
      total += missing.length;
    });
    return { rows: rows, total: total };
  }

  /* ---------------- Google Drive ---------------- */
  function DriveError(code, message, extra) { var e = new Error(message); e.code = code; if (extra) Object.keys(extra).forEach(function (k) { e[k] = extra[k]; }); return e; }
  // Traduce la respuesta de error de Drive a un mensaje en castellano con un código estable.
  function driveError(status, body) {
    var err = (body && body.error) || {}, reasons = (err.errors || []).map(function (x) { return x.reason; }).concat((err.details || []).map(function (x) { return x.reason; })), msg = String(err.message || "");
    var has = function (r) { return reasons.indexOf(r) >= 0; };
    if (status === 401) return DriveError("expired", "Tu permiso para Google Drive venció. Volvé a tocar Respaldar.");
    if (status === 403 && (has("accessNotConfigured") || has("SERVICE_DISABLED") || /has not been used|is disabled/i.test(msg))) {
      var m = msg.match(/https:\/\/console\.(?:developers|cloud)\.google\.com\/[^\s"]+/);
      return DriveError("api_disabled", "La API de Google Drive no está activada en el proyecto de Google Cloud de la app.", { link: m ? m[0] : null });
    }
    if (status === 403 && (has("storageQuotaExceeded") || /storage quota/i.test(msg))) return DriveError("no_space", "Tu Google Drive no tiene espacio. Liberá lugar y volvé a intentar.");
    if (status === 403 && (has("insufficientPermissions") || has("ACCESS_TOKEN_SCOPE_INSUFFICIENT") || /insufficient/i.test(msg))) return DriveError("not_granted", "No se aceptó el permiso para guardar en Google Drive. Tocá Respaldar y aceptá el acceso a Drive.");
    if (status === 429 || has("rateLimitExceeded") || has("userRateLimitExceeded")) return DriveError("rate", "Google Drive pidió esperar un momento. Probá de nuevo en un minuto.");
    return DriveError("drive", "Google Drive respondió con un error (" + status + (msg ? ": " + msg : "") + ").");
  }
  function call(fetchFn, token, url, opts) {
    opts = opts || {};
    var headers = Object.assign({ Authorization: "Bearer " + token }, opts.headers || {});
    return Promise.resolve().then(function () { return fetchFn(url, { method: opts.method || "GET", headers: headers, body: opts.body }); })
      .catch(function () { throw DriveError("offline", "Sin conexión: no se pudo llegar a Google Drive. Revisá internet y volvé a intentar."); })
      .then(function (r) {
        if (r.status === 404 && opts.allow404) return null;
        if (!r.ok) return r.text().then(function (t) { var b = null; try { b = JSON.parse(t); } catch (e) { /* */ } throw driveError(r.status, b); });
        return r.status === 204 ? {} : r.json();
      });
  }
  function q(s) { return "'" + String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'"; }
  // Carpeta de respaldos: la guardada si sigue existiendo y no está en la papelera; si no, la busca por nombre; si no, la crea.
  function ensureFolder(fetchFn, token, name, knownId) {
    var p = knownId ? call(fetchFn, token, DRIVE + "/" + encodeURIComponent(knownId) + "?fields=id,trashed,mimeType", { allow404: true }) : Promise.resolve(null);
    return p.then(function (f) {
      if (f && f.id && !f.trashed && f.mimeType === FOLDER_MIME) return { id: f.id, created: false };
      var query = "mimeType=" + q(FOLDER_MIME) + " and name=" + q(name) + " and trashed=false";
      return call(fetchFn, token, DRIVE + "?q=" + encodeURIComponent(query) + "&fields=" + encodeURIComponent("files(id,name)") + "&spaces=drive&pageSize=10").then(function (r) {
        var got = (r && r.files) || [];
        if (got.length) return { id: got[0].id, created: false };
        return call(fetchFn, token, DRIVE + "?fields=id", { method: "POST", headers: { "Content-Type": "application/json; charset=UTF-8" }, body: JSON.stringify({ name: name, mimeType: FOLDER_MIME }) })
          .then(function (c) { return { id: c.id, created: true }; });
      });
    });
  }
  // Subida en una sola llamada (uploadType=multipart): metadatos JSON + contenido.
  function multipartBody(meta, content, boundary) {
    return "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) + "\r\n--" + boundary +
      "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + content + "\r\n--" + boundary + "--";
  }
  function upload(fetchFn, token, folderId, name, content) {
    var b = "cjm" + Math.random().toString(36).slice(2) + Date.now().toString(36);
    return call(fetchFn, token, UPLOAD + "?uploadType=multipart&fields=" + encodeURIComponent("id,name,size,createdTime"), {
      method: "POST", headers: { "Content-Type": "multipart/related; boundary=" + b },
      body: multipartBody({ name: name, parents: [folderId], mimeType: "application/json" }, content, b)
    });
  }
  // Deja las últimas `keep` copias; las más viejas van a la papelera de Drive (PATCH trashed:true), no se borran del todo.
  function prune(fetchFn, token, folderId, keep, prefix) {
    keep = Math.max(1, parseInt(keep, 10) || DEFAULTS.keep);
    var query = q(folderId) + " in parents and trashed=false and name contains " + q(prefix || "_respaldo_");
    return call(fetchFn, token, DRIVE + "?q=" + encodeURIComponent(query) + "&orderBy=" + encodeURIComponent("createdTime desc") + "&fields=" + encodeURIComponent("files(id,name,createdTime)") + "&pageSize=200").then(function (r) {
      var old = ((r && r.files) || []).slice(keep), p = Promise.resolve();
      old.forEach(function (f) { p = p.then(function () { return call(fetchFn, token, DRIVE + "/" + encodeURIComponent(f.id) + "?fields=id", { method: "PATCH", headers: { "Content-Type": "application/json; charset=UTF-8" }, body: JSON.stringify({ trashed: true }) }); }); });
      return p.then(function () { return old.length; });
    });
  }
  // Respaldo completo. La limpieza de copias viejas no hace fallar el respaldo: si falla, se informa en pruneError.
  function toDrive(fetchFn, token, opts) {
    var name = opts.fileName || fileName(), content = typeof opts.content === "string" ? opts.content : JSON.stringify(opts.content);
    return ensureFolder(fetchFn, token, opts.folderName || folderName(), opts.folderId).then(function (folder) {
      return upload(fetchFn, token, folder.id, name, content).then(function (f) {
        var res = { folderId: folder.id, folderCreated: folder.created, file: f, name: f.name || name, size: Number(f.size) || content.length, trashed: 0, pruneError: null };
        return prune(fetchFn, token, folder.id, opts.keep, opts.prefix || "_respaldo_")
          .then(function (n) { res.trashed = n; return res; }, function (e) { res.pruneError = e; return res; });
      });
    });
  }
  // Días desde el último respaldo (null si nunca) y si hay que avisar.
  function status(cfg, now) {
    cfg = cfg || {};
    var freq = cfg.freq == null || cfg.freq === "" ? DEFAULTS.freq : Math.max(0, parseInt(cfg.freq, 10) || 0);
    var last = cfg.ultimo ? new Date(cfg.ultimo) : null, days = last && !isNaN(last) ? Math.floor(((now || new Date()) - last) / 864e5) : null;
    return { freq: freq, keep: cfg.keep == null || cfg.keep === "" ? DEFAULTS.keep : Math.max(1, parseInt(cfg.keep, 10) || DEFAULTS.keep), days: days, due: freq > 0 && (days == null || days >= freq) };
  }

  var api = { APP: APP, COLLECTIONS: COLLECTIONS, COLL_LABEL: COLL_LABEL, DEFAULTS: DEFAULTS, fileName: fileName, folderName: folderName, build: build, counts: counts, parse: parse, plan: plan, fromLegacy: fromLegacy,
    driveError: driveError, ensureFolder: ensureFolder, upload: upload, prune: prune, toDrive: toDrive, multipartBody: multipartBody, status: status };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.Backup = api;
})(typeof window !== "undefined" ? window : this);
