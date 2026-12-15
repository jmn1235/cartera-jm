/* Capa de datos de Cartera JM.
 * Único lugar que conoce la base del artefacto. Para migrar a otra plataforma (GitHub + otra base)
 * se reemplaza este archivo manteniendo la misma interfaz.
 *
 * Colecciones:
 *   settings/main            { brokers:[], ... }
 *   assets/<id>              activo del catálogo
 *   ops/<id>                 una operación
 *   prices/<assetId>         { series: { "YYYY-MM-DD": { p, src, at } } }
 *   fx/y<YYYY>               { series: { "YYYY-MM-DD": { mep, ccl, src, at } } }
 *   audit/<YYYY-MM>          { entries: [ { at, action, kind, id, before, after } ] }
 *   reports/<id>             informe de noticias y macro del Analista { kind, scope, assetId?, createdAt, period, highlight, assets[], sections[], sources[] }
 *   theses/<id>              tesis del Diario { assetId, status: borrador|vigente|cerrada|reemplazada, date, price, lynch, eje2, story, needs, risks, review, pros[], cons[], valuation, scores, synthesis, sources[], checks[] }
 *   reviews/<id>             revisión post-venta { assetId, closedDate, thesisId?, result, fulfilled, missed, lesson }
 *   summaries/<periodo>      resumen del período generado con IA { period, from, to, createdAt, text }
 *   config/worker            ids de las tareas y programación { triggerId, analystTriggerId, schedTriggerId, schedule:{mode,time,dow,cron,nextRunAt,updatedAt} }
 *   config/autoJob           plantilla del pedido programado { items:[{id,ticker,type,priceCurrency,ratio?,underlying?}], updatedAt }
 */
(function (root) {
  "use strict";

  var DEFAULT_SETTINGS = { brokers: ["IOL", "Balanz"], schema: 1, trackCash: false };

  function Store() {
    this.db = null;
    this.state = { assets: {}, ops: [], prices: {}, priceMeta: {}, fx: {}, bench: {}, px: {}, jobs: [], worker: null, backup: {}, settings: DEFAULT_SETTINGS, audit: [], reports: [], theses: {}, reviews: {}, summaries: {} };
    this.ready = { assets: false, ops: false, prices: false, fx: false, settings: false };
    this.listeners = [];
    this.error = null;
    this._fxDocs = {};
    this._auditDocs = {};
    this._timer = null;
  }

  Store.prototype.onChange = function (cb) { this.listeners.push(cb); };
  Store.prototype._emit = function () {
    var self = this;
    clearTimeout(this._timer);
    this._timer = setTimeout(function () { self.listeners.forEach(function (cb) { try { cb(self.state); } catch (e) { console.error(e); } }); }, 0);
  };
  Store.prototype.isReady = function () { var r = this.ready; return r.assets && r.ops && r.prices && r.fx && r.settings; };

  Store.prototype.init = function (db) {
    var self = this;
    this.db = db;
    function onErr(name) { return function (e) { self.error = { where: name, code: e && e.code, message: e && e.message }; self._emit(); }; }

    db.doc("settings/main").onSnapshot(function (s) {
      var d = s.exists ? s.data() : {};
      self.state.settings = Object.assign({}, DEFAULT_SETTINGS, d);
      self.ready.settings = true; self._emit();
    }, onErr("settings"));

    db.collection("assets").onSnapshot(function (q) {
      var m = {};
      q.docs.forEach(function (d) { var a = Object.assign({}, d.data()); a.id = d.id; m[d.id] = a; });
      self.state.assets = m; self.ready.assets = true; self._emit();
    }, onErr("assets"));

    db.collection("ops").onSnapshot(function (q) {
      self.state.ops = q.docs.map(function (d) { var o = Object.assign({}, d.data()); o.id = d.id; return o; });
      self.ready.ops = true; self._emit();
    }, onErr("ops"));

    db.collection("prices").onSnapshot(function (q) {
      var m = {}, meta = {}, org = {}, adj = {};
      q.docs.forEach(function (d) { var x = d.data(); m[d.id] = (x && x.series) || {}; meta[d.id] = (x && x.meta) || null; if (x && x.origin) org[d.id] = x.origin; if (x && x.adj) adj[d.id] = x.adj; });
      self.state.prices = m; self.state.priceMeta = meta; self.state.origin = org; self.state.adj = adj; self.ready.prices = true; self._emit();
    }, onErr("prices"));

    db.collection("px").onSnapshot(function (q) {
      var m = {};
      q.docs.forEach(function (d) { var x = d.data(); m[d.id] = (x && x.series) || {}; });
      self.state.px = m; self._emit();
    }, function () { /* sin precios de índices */ });
    db.collection("bench").onSnapshot(function (q) {
      var m = {};
      q.docs.forEach(function (d) { var x = d.data(); m[d.id] = (x && x.series) || {}; });
      self.state.bench = m; self._emit();
    }, function () { /* sin benchmarks todavía */ });

    db.collection("jobs").orderBy("requestedAt", "desc").limit(15).onSnapshot(function (q) {
      self.state.jobs = q.docs.map(function (d) { var j = Object.assign({}, d.data()); j.id = d.id; return j; });
      self._emit();
    }, function () { /* */ });

    // Etapa 5: informes, diario de tesis, revisiones y resúmenes
    db.collection("reports").orderBy("createdAt", "desc").limit(30).onSnapshot(function (q) {
      self.state.reports = q.docs.map(function (d) { var r = Object.assign({}, d.data()); r.id = d.id; return r; });
      self._emit();
    }, function () { /* sin informes todavía */ });
    ["theses", "reviews", "summaries"].forEach(function (c) {
      db.collection(c).onSnapshot(function (q) {
        var m = {};
        q.docs.forEach(function (d) { var x = Object.assign({}, d.data()); x.id = d.id; m[d.id] = x; });
        self.state[c] = m; self._emit();
      }, function () { /* colección opcional */ });
    });

    // estado del respaldo en Google Drive (todos los dispositivos ven el mismo aviso)
    db.doc("config/backup").onSnapshot(function (s) { self.state.backup = s.exists ? s.data() : {}; self._emit(); }, function () { /* */ });
    db.doc("config/worker").onSnapshot(function (s) { self.state.worker = s.exists ? s.data() : null; self._emit(); }, function () { /* */ });
    db.doc("config/autoJob").onSnapshot(function (s) { self.state.autoJob = s.exists ? s.data() : null; self.state.autoJobLoaded = true; self._emit(); }, function () { self.state.autoJobLoaded = true; });

    db.collection("fx").onSnapshot(function (q) {
      var m = {};
      self._fxDocs = {};
      q.docs.forEach(function (d) { self._fxDocs[d.id] = true; var s = (d.data() && d.data().series) || {}; for (var k in s) m[k] = s[k]; });
      self.state.fx = m; self.ready.fx = true; self._emit();
    }, onErr("fx"));

    db.collection("audit").orderBy("month", "desc").limit(6).onSnapshot(function (q) {
      var all = [];
      q.docs.forEach(function (d) { self._auditDocs[d.id] = true; ((d.data() && d.data().entries) || []).forEach(function (e) { all.push(e); }); });
      all.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
      self.state.audit = all; self._emit();
    }, function () { /* el historial es secundario */ });
  };

  function newId(prefix) {
    return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  }
  Store.prototype.newOpId = function () { return newId("op"); };

  function clean(obj) {
    var o = {};
    Object.keys(obj).forEach(function (k) {
      var v = obj[k];
      if (k === "id" || v === undefined || v === "" || (typeof v === "number" && !isFinite(v))) return;
      o[k] = v;
    });
    return o;
  }

  // Merge-write: update si existe, set si no.
  Store.prototype._merge = function (path, data) {
    var ref = this.db.doc(path);
    return ref.get().then(function (s) { return s.exists ? ref.update(data) : ref.set(data); });
  };

  Store.prototype._audit = function (action, kind, id, before, after) {
    var now = new Date(), month = now.toISOString().slice(0, 7);
    var ref = this.db.doc("audit/" + month);
    var entry = { at: now.toISOString(), action: action, kind: kind, id: id, before: before || null, after: after || null };
    return ref.get().then(function (s) {
      var entries = s.exists ? (s.data().entries || []).slice() : [];
      entries.push(entry);
      if (entries.length > 400) entries = entries.slice(-400);
      return ref.set({ month: month, entries: entries });
    }).catch(function (e) { console.warn("No se pudo registrar el cambio", e); });
  };

  /* ---------- Operaciones ---------- */
  Store.prototype.saveOp = function (op) {
    var self = this, isNew = !op.id;
    var id = op.id || newId("op");
    var before = isNew ? null : this.state.ops.filter(function (o) { return o.id === id; })[0] || null;
    var data = clean(op);
    if (!data.seq) data.seq = Date.now();
    data.updatedAt = new Date().toISOString();
    if (isNew) data.createdAt = data.updatedAt;
    return this.db.doc("ops/" + id).set(data).then(function () {
      self._audit(isNew ? "alta" : "edición", "operación", id, before ? clean(before) : null, data);
      return id;
    });
  };
  Store.prototype.deleteOp = function (id) {
    var self = this;
    var before = this.state.ops.filter(function (o) { return o.id === id; })[0] || null;
    return this.db.doc("ops/" + id).delete().then(function () { self._audit("baja", "operación", id, before ? clean(before) : null, null); });
  };

  /* ---------- Activos ---------- */
  Store.prototype.saveAsset = function (a) {
    var self = this;
    var id = String(a.id || a.ticker || "").trim().toUpperCase().replace(/[^A-Z0-9_.\-]/g, "");
    if (!id) return Promise.reject({ code: "invalid", message: "Falta el ticker." });
    var before = this.state.assets[id] || null;
    var data = clean(Object.assign({}, a, { ticker: id }));
    data.updatedAt = new Date().toISOString();
    return this.db.doc("assets/" + id).set(data).then(function () {
      self._audit(before ? "edición" : "alta", "activo", id, before, data);
      return id;
    });
  };
  Store.prototype.deleteAsset = function (id) {
    var self = this;
    var used = this.state.ops.some(function (o) { return o.assetId === id; });
    if (used) return Promise.reject({ code: "in_use", message: "No se puede borrar: tiene operaciones cargadas." });
    var before = this.state.assets[id] || null;
    return this.db.doc("assets/" + id).delete().then(function () { self._audit("baja", "activo", id, before, null); });
  };

  // Cuenta lo que hay que mover para pasar un activo (uno o varios ids viejos) a otro id: vista previa de la migración.
  Store.prototype.renameImpact = function (oldIds) {
    var st = this.state, ids = [].concat(oldIds), has = function (x) { return ids.indexOf(x) >= 0; };
    return {
      ops: st.ops.filter(function (o) { return has(o.assetId); }).length,
      prices: ids.reduce(function (n, id) { return n + Object.keys(st.prices[id] || {}).length; }, 0),
      theses: Object.keys(st.theses || {}).filter(function (k) { return has(st.theses[k].assetId); }).length,
      reviews: Object.keys(st.reviews || {}).filter(function (k) { return has(st.reviews[k].assetId); }).length
    };
  };
  // Cambia el id de un activo (o de varios ids viejos que son el mismo) en todo lo que lo usa: catálogo, operaciones, precios,
  // tesis y revisiones. Si el id nuevo ya existe en el catálogo se fusiona con él (se conserva lo que ya tiene).
  // Los ids viejos se borran al final: si se corta a la mitad se puede volver a correr.
  Store.prototype.renameAsset = function (oldIds, newIdRaw, name) {
    var self = this, st = this.state, db = this.db, ids = [].concat(oldIds);
    var nid = String(newIdRaw || "").trim().toUpperCase().replace(/[^A-Z0-9_.\-]/g, "");
    if (!nid) return Promise.reject({ code: "invalid", message: "Falta el ticker nuevo." });
    ids = ids.filter(function (x) { return x !== nid; });
    if (!ids.length) return Promise.reject({ code: "invalid", message: "El ticker nuevo es igual al actual." });
    var src = null; ids.forEach(function (x) { if (!src && st.assets[x]) src = st.assets[x]; });
    var cur = st.assets[nid] || null;
    var merged = Object.assign({}, src || {}, cur || {}, { ticker: nid });
    delete merged.id;
    if (name && !(cur && cur.name)) merged.name = name; else if (!merged.name && src && src.name) merged.name = src.name;
    var p = self.saveAsset(Object.assign({ id: nid }, merged));
    var series = {}, hasPrices = false;
    ids.forEach(function (x) { var pr = st.prices[x]; if (pr && Object.keys(pr).length) { hasPrices = true; Object.assign(series, pr); } });
    if (hasPrices) p = p.then(function () {
      return db.doc("prices/" + nid).set({ series: Object.assign({}, series, st.prices[nid] || {}) });
    }).then(function () { return Promise.all(ids.filter(function (x) { return st.prices[x]; }).map(function (x) { return db.doc("prices/" + x).delete(); })); });
    st.ops.filter(function (o) { return ids.indexOf(o.assetId) >= 0; }).forEach(function (o) {
      p = p.then(function () { return self.saveOp(Object.assign({}, o, { assetId: nid })); });
    });
    ["theses", "reviews"].forEach(function (c) {
      Object.keys(st[c] || {}).forEach(function (k) {
        if (ids.indexOf(st[c][k].assetId) < 0) return;
        p = p.then(function () { return db.doc(c + "/" + k).update({ assetId: nid }); });
      });
    });
    p = p.then(function () { return Promise.all(ids.filter(function (x) { return st.assets[x]; }).map(function (x) { return db.doc("assets/" + x).delete(); })); })
      .then(function () { self._audit("edición", "activo", ids[0], { ids: ids }, { id: nid, name: merged.name || null }); return nid; });
    return p;
  };

  // Borra todas las operaciones (para volver a importar desde cero). Con alsoAssets también borra los activos con nombre largo
  // (descripción del broker usada como ticker) que quedan sin operaciones, junto con su historial de precios.
  // Deja un solo renglón en el historial de cambios; para recuperar lo borrado sirve el respaldo.
  Store.prototype.deleteAllOps = function (onProgress, alsoAssets) {
    var self = this, db = this.db, ops = this.state.ops.slice(), n = 0, i = 0;
    var longIds = alsoAssets ? Object.keys(this.state.assets).filter(function (id) { return id.length > 9 || /^CEDEAR/.test(id); }) : [];
    function next() {
      if (i >= ops.length) return Promise.resolve();
      var chunk = ops.slice(i, i + 10); i += 10;
      return Promise.all(chunk.map(function (o) { return db.doc("ops/" + o.id).delete(); })).then(function () { n += chunk.length; if (onProgress) onProgress(n, ops.length); return next(); });
    }
    return next().then(function () {
      return Promise.all(longIds.map(function (id) { return db.doc("assets/" + id).delete().then(function () { return self.state.prices[id] ? db.doc("prices/" + id).delete() : null; }); }));
    }).then(function () {
      self._audit("baja", "operaciones", "todas", { cantidad: n, activos: longIds.length }, null);
      return { ops: n, assets: longIds.length };
    });
  };

  /* ---------- Precios y tipo de cambio ---------- */
  Store.prototype.setPrice = function (assetId, date, p, src) {
    var self = this, upd = { series: {} };
    upd.series[date] = { p: p, src: src || "manual", at: new Date().toISOString() };
    return this._merge("prices/" + assetId, upd).then(function () { self._audit("precio", "precio", assetId + " " + date, null, { p: p }); });
  };
  Store.prototype.deletePrice = function (assetId, date) {
    // El store del artefacto no soporta borrar campos anidados con update: se reescribe el documento.
    var ref = this.db.doc("prices/" + assetId);
    return ref.get().then(function (s) {
      if (!s.exists) return;
      var series = Object.assign({}, s.data().series || {}); delete series[date];
      return ref.set({ series: series });
    });
  };
  Store.prototype.setFx = function (date, mep, ccl, src) {
    var self = this, year = date.slice(0, 4), upd = { series: {} };
    var rec = { src: src || "manual", at: new Date().toISOString() };
    if (mep != null) rec.mep = mep;
    if (ccl != null) rec.ccl = ccl;
    upd.series[date] = rec;
    return this._merge("fx/y" + year, upd).then(function () { self._audit("dólar", "tipo de cambio", date, null, rec); });
  };

  /* ---------- Pedidos al Actualizador ---------- */
  Store.prototype.createJob = function (job) {
    var id = "job-" + Date.now();
    var ref = this.db.doc("jobs/" + id);
    return ref.set(job).then(function () { return ref; });
  };
  Store.prototype.markJob = function (id, patch) { return this.db.doc("jobs/" + id).update(patch); };

  /* ---------- Diario, revisiones, resúmenes e informes (Etapa 5) ---------- */
  Store.prototype._saveIn = function (coll, prefix, obj, kind) {
    var self = this, id = obj.id || newId(prefix), isNew = !this.state[coll][id];
    var data = clean(obj);
    data.updatedAt = new Date().toISOString();
    if (isNew && !data.createdAt) data.createdAt = data.updatedAt;
    return this.db.doc(coll + "/" + id).set(data).then(function () { if (kind) self._audit(isNew ? "alta" : "edición", kind, id, null, null); return id; });
  };
  Store.prototype.saveThesis = function (t) { return this._saveIn("theses", "tesis-" + String(t.assetId || "x").toLowerCase(), t, "tesis"); };
  Store.prototype.deleteThesis = function (id) { var self = this; return this.db.doc("theses/" + id).delete().then(function () { self._audit("baja", "tesis", id, null, null); }); };
  Store.prototype.saveReview = function (r) { return this._saveIn("reviews", "rev-" + String(r.assetId || "x").toLowerCase(), r, "revisión post-venta"); };
  Store.prototype.deleteReview = function (id) { var self = this; return this.db.doc("reviews/" + id).delete().then(function () { self._audit("baja", "revisión post-venta", id, null, null); }); };
  Store.prototype.saveSummary = function (period, data) { var d = clean(data); d.period = period; d.createdAt = new Date().toISOString(); return this.db.doc("summaries/" + period).set(d); };
  Store.prototype.deleteReport = function (id) { return this.db.doc("reports/" + id).delete(); };

  /* ---------- Configuración ---------- */
  // Etapa 7: programación del Actualizador y plantilla del pedido programado
  Store.prototype.saveSchedule = function (sched) { return this._merge("config/worker", { schedule: sched }); };
  Store.prototype.saveBackupCfg = function (patch) { return this._merge("config/backup", patch); };
  Store.prototype.saveAutoJob = function (items) { return this.db.doc("config/autoJob").set({ items: items, updatedAt: new Date().toISOString() }); };
  Store.prototype.saveSettings = function (patch) {
    return this._merge("settings/main", patch);
  };

  /* ---------- Respaldo ---------- */
  Store.prototype.exportAll = function () {
    var s = this.state;
    return {
      app: "Cartera JM", schema: 1, exportedAt: new Date().toISOString(),
      settings: s.settings, assets: s.assets, ops: s.ops, prices: s.prices, fx: s.fx, bench: s.bench,
      theses: s.theses, reviews: s.reviews, summaries: s.summaries,
      reports: (s.reports || []).reduce(function (m, r) { m[r.id] = r; return m; }, {})
    };
  };

  if (typeof module !== "undefined" && module.exports) module.exports = Store;
  else root.Store = Store;
})(typeof window !== "undefined" ? window : this);
