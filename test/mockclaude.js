/* Simulación de window.claude para probar la interfaz fuera de Claude.
 * Base de datos en memoria con get/set/update/delete/onSnapshot, where/orderBy/limit,
 * y capacidad downloads que guarda lo "descargado" en window.__downloads. */
(function () {
  var docs = window.__seed ? JSON.parse(JSON.stringify(window.__seed)) : {};  // path -> body
  var subs = [];             // {kind, path, query, cb}
  window.__db = docs;
  window.__downloads = [];
  window.__dbWrites = 0;

  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function snap(path) {
    var exists = Object.prototype.hasOwnProperty.call(docs, path);
    var body = exists ? Object.freeze(clone(docs[path])) : undefined;
    return { id: path.split("/").pop(), exists: exists, data: function () { return body; }, metadata: { fromCache: false, hasPendingWrites: false } };
  }
  function collOf(path) { var p = path.split("/"); p.pop(); return p.join("/"); }
  function runQuery(q) {
    var out = Object.keys(docs).filter(function (p) { return collOf(p) === q.coll; }).map(snap);
    (q.where || []).forEach(function (w) {
      out = out.filter(function (s) {
        var v = s.data()[w[0]];
        switch (w[1]) { case "==": return v === w[2]; case "!=": return v !== w[2]; case "<": return v < w[2]; case "<=": return v <= w[2]; case ">": return v > w[2]; case ">=": return v >= w[2]; default: return true; }
      });
    });
    if (q.order) {
      var f = q.order[0], dir = q.order[1] === "desc" ? -1 : 1;
      out.sort(function (a, b) { var x = a.data()[f], y = b.data()[f]; return x === y ? 0 : (x < y ? -1 : 1) * dir; });
    } else out.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    if (q.lim) out = out.slice(0, q.lim);
    return { docs: out, size: out.length, empty: out.length === 0, docChanges: function () { return []; }, metadata: { fromCache: false, hasPendingWrites: false } };
  }
  function notify() {
    subs.forEach(function (s) {
      setTimeout(function () { if (!s.dead) s.cb(s.kind === "doc" ? snap(s.path) : runQuery(s.q)); }, 5);
    });
  }
  function deepMerge(a, b) {
    var o = clone(a) || {};
    Object.keys(b).forEach(function (k) {
      var v = b[k];
      if (v && typeof v === "object" && !Array.isArray(v) && o[k] && typeof o[k] === "object" && !Array.isArray(o[k])) o[k] = deepMerge(o[k], v);
      else o[k] = clone(v);
    });
    return o;
  }
  function docRef(path) {
    return {
      id: path.split("/").pop(), path: path,
      get: function () { return Promise.resolve(snap(path)); },
      set: function (d, o) { docs[path] = o && o.merge && docs[path] ? deepMerge(docs[path], d) : clone(d); window.__dbWrites++; notify(); return Promise.resolve(); },
      update: function (d) {
        if (!docs[path]) return Promise.reject({ code: "invalid_argument", message: "no existe" });
        docs[path] = deepMerge(docs[path], d); window.__dbWrites++; notify(); return Promise.resolve();
      },
      delete: function () { delete docs[path]; window.__dbWrites++; notify(); return Promise.resolve(); },
      onSnapshot: function (cb) { var s = { kind: "doc", path: path, cb: cb }; subs.push(s); setTimeout(function () { cb(snap(path)); }, 5); return function () { s.dead = true; }; },
      collection: function (p) { return collRef(path + "/" + p); }
    };
  }
  function query(q) {
    return {
      where: function (f, op, v) { return query(Object.assign({}, q, { where: (q.where || []).concat([[f, op, v]]) })); },
      orderBy: function (f, d) { return query(Object.assign({}, q, { order: [f, d] })); },
      limit: function (n) { return query(Object.assign({}, q, { lim: n })); },
      get: function () { return Promise.resolve(runQuery(q)); },
      onSnapshot: function (cb) { var s = { kind: "q", q: q, cb: cb }; subs.push(s); setTimeout(function () { cb(runQuery(q)); }, 5); return function () { s.dead = true; }; }
    };
  }
  function collRef(path) {
    var q = query({ coll: path });
    q.path = path;
    q.doc = function (id) { return docRef(path + "/" + (id || ("auto" + Math.random().toString(36).slice(2, 10)))); };
    q.add = function (d) { var r = q.doc(); return r.set(d).then(function () { return r; }); };
    return q;
  }
  var db = { doc: docRef, collection: collRef };
  window.__mockDb = db;
  var downloads = { save: function (o) { window.__downloads.push(o); return Promise.resolve({ saved: true }); } };
  // Actualizador simulado: marca el pedido en curso y luego terminado.
  window.__mcpCalls = [];
  var mcp = {
    callTool: function (server, tool, input) {
      window.__mcpCalls.push({ server: server, tool: tool, input: input });
      if (window.__mcpFail) return Promise.reject({ code: window.__mcpFail, message: "simulado" });
      if (tool === "update_trigger") {
        var nx = input.enabled === false ? null : "2026-10-12T21:25:00Z";
        return new Promise(function (res) { setTimeout(function () { res({ content: [], payload: { trigger: { id: input.trigger_id, cron_expression: input.cron_expression || "", enabled: input.enabled !== false, next_run_at: nx } } }); }, 150); });
      }
      var job = JSON.parse(input.text).job;
      setTimeout(function () { db.doc(job).update({ status: "running", startedAt: new Date().toISOString() }); }, 300);
      setTimeout(function () {
        var d = docs[job];
        if (d.type === "news") {  // Analista simulado: informe con fuentes
          var rid = "rep-sim-" + Date.now();
          var items = (d.items || []).map(function (it, i) { return i % 2 ? { id: it.id, text: "Sin news relevante.", src: [] } : { id: it.id, text: it.id + " presentó resultados mejores a lo esperado [s1]. El mercado reaccionó con subas [s2].", src: ["s1", "s2"] }; });
          docs["reports/" + rid] = { kind: "news", scope: d.scope, assetId: d.assetId, createdAt: new Date().toISOString(), jobId: job.split("/")[1], period: d.period, highlight: "La Fed mantuvo la tasa [s3] y el riesgo país bajó [s4].", assets: items,
            sections: d.macro ? [{ key: "macro", title: "Contexto macro", blocks: [{ title: "Estados Unidos / Fed", text: "La Fed mantuvo la tasa en su última reunión [s3].", src: ["s3"] }, { title: "Argentina — inflación", text: "El IPC de septiembre fue 2,1% [s5].", src: ["s5"] }] }, { key: "rentafija", title: "Renta fija", blocks: [{ title: "Riesgo país", text: "Bajó a 590 puntos [s4].", src: ["s4"] }] }] : [],
            sources: [{ id: "s1", name: "Reuters", url: "https://www.reuters.com/a", date: "2026-10-08" }, { id: "s2", name: "CNBC", url: "https://www.cnbc.com/b", date: "2026-10-08" }, { id: "s3", name: "Federal Reserve", url: "https://www.federalreserve.gov/c", date: "2026-10-01" }, { id: "s4", name: "Ámbito", url: "https://www.ambito.com/d", date: "2026-10-07" }, { id: "s5", name: "INDEC", url: "https://www.indec.gob.ar/e", date: "2026-10-09" }] };
          db.doc(job).update({ status: "done", finishedAt: new Date().toISOString(), reportId: rid, notes: "Simulado." });
          return;
        }
        if (d.type === "taxrules") {  // Analista simulado: normas impositivas
          var xid = "tax-" + d.year + "-sim";
          docs["reports/" + xid] = { kind: "tax", year: d.year, createdAt: new Date().toISOString(), jobId: job.split("/")[1], highlight: "Los CEDEAR tributan Bienes Personales [s1].", assets: [],
            sections: [{ key: "bp", title: "Bienes Personales", blocks: [{ title: "Mínimo no imponible", text: "Se actualiza cada año [s1].", src: ["s1"] }] }, { key: "gan", title: "Ganancias", blocks: [{ title: "CEDEAR", text: "El resultado por venta está alcanzado [s2].", src: ["s2"] }] }],
            sources: [{ id: "s1", name: "ARCA", url: "https://www.arca.gob.ar/a", date: "2026-01-10" }, { id: "s2", name: "Ámbito", url: "https://www.ambito.com/b", date: "2026-03-01" }] };
          db.doc(job).update({ status: "done", finishedAt: new Date().toISOString(), reportId: xid, notes: "Simulado." });
          return;
        }
        if (d.type === "thesis") {  // Analista simulado: borrador de tesis
          var tid = "tesis-" + String(d.assetId).toLowerCase() + "-sim";
          docs["theses/" + tid] = { assetId: d.assetId, status: "borrador", origin: "analista", jobId: job.split("/")[1], date: "2026-10-09", createdAt: new Date().toISOString(),
            price: { p: 185.2, ccy: "USD", date: "2026-10-08", src: "stockanalysis" }, facts: [{ label: "P/E TTM", value: "52,3x", date: "2026-10-08", src: "stockanalysis" }, { label: "Beta", value: "1,7", date: "2026-10-08", src: "Yahoo Finance" }],
            lynch: "Alto crecimiento", lynchWhy: "Ventas +60% interanual [s1].", eje2: "convicción", eje2Why: "Franquicia dominante en aceleradores.",
            pros: ["Margen bruto de 75% [s1]."], cons: ["P/E 52x, por encima de comparables [s2]."],
            valuation: { graham: { verdict: "inexistente", text: "Earnings yield 1,9% vs. AAA 5,3% [s2]." }, buffett: { verdict: "sobrevaluado", text: "Margen −35% con 10% de crecimiento." }, abct: "Con tasas más altas, el múltiplo se comprime." },
            peers: "Premium vs. AMD y AVGO.", expected: "EPS +25% · múltiplo −10% · dividendo 0%.",
            scores: { graham: { s: 1, why: "Cumple 2 de 7 criterios." }, buffett: { s: 4, why: "Franquicia clara, ROE alto." }, lynch: { s: 3, why: "PEG 1,6 dentro de alto crecimiento." } },
            synthesis: "Graham bajo es esperable en un alto crecimiento; Buffett alto por franquicia.", story: "Domina la infraestructura de IA.", needs: "Que la demanda de data centers siga.", risks: "Caída del capex de los hiperescaladores.",
            review: ["Margen bruto del próximo trimestre por debajo de 70%", "Resultados del 19/11"], technical: "Cerca del máximo de 52 semanas.", holders: "",
            sources: [{ id: "s1", name: "NVIDIA IR", url: "https://investor.nvidia.com/a", date: "2026-08-27" }, { id: "s2", name: "stockanalysis", url: "https://stockanalysis.com/b", date: "2026-10-08" }], missing: ["Capex de mantenimiento separado"] };
          db.doc(job).update({ status: "done", finishedAt: new Date().toISOString(), thesisId: tid, notes: "Simulado." });
          return;
        }
        if (d.type === "fx") {
          var byYear = {};
          (d.dates || []).forEach(function (dt) { (byYear[dt.slice(0, 4)] = byYear[dt.slice(0, 4)] || {})[dt] = { mep: 1500, ccl: 1550, src: "simulado" }; });
          Object.keys(byYear).forEach(function (y) { var path = "fx/y" + y; docs[path] = deepMerge(docs[path] || {}, { series: byYear[y] }); });
          db.doc(job).update({ status: "done", finishedAt: new Date().toISOString(), found: d.dates, missing: [] });
          return;
        }
        db.doc(job).update({ status: "done", finishedAt: new Date().toISOString(), summary: { ok: (d.items || []).length, discrepancy: 0, single: 0, error: 0 },
          results: (d.items || []).map(function (i) { return { id: i.id, st: "ok" }; }), notes: "Prueba simulada." });
      }, 900);
      return Promise.resolve({ content: [{ type: "text", text: "{}" }], payload: {} });
    }
  };
  // IA simulada: window.__aiReply(input, opts) devuelve texto u objeto; window.__aiTools = [{name, input}] se ejecutan antes.
  window.__aiCalls = [];
  function sample(input, opts) {
    opts = opts || {};
    window.__aiCalls.push({ input: input, hasImages: !!(opts.images && opts.images.length), nImages: opts.images ? opts.images.length : 0, tools: (opts.tools || []).map(function (t) { return t.name; }) });
    var p = Promise.resolve();
    var results = [];
    (window.__aiTools || []).forEach(function (tc) {
      var tool = (opts.tools || []).filter(function (t) { return t.name === tc.name; })[0];
      if (tool) p = p.then(function () { return Promise.resolve(tool.execute(tc.input, {})).then(function (r) { results.push({ name: tc.name, result: r }); }); });
    });
    window.__aiToolResults = results;
    return p.then(function () {
      return new Promise(function (res, rej) {
        setTimeout(function () {
          if (window.__aiFail) return rej({ code: window.__aiFail, message: "simulado" });
          var r = window.__aiReply ? window.__aiReply(input, opts, results) : "Respuesta simulada.";
          var text = typeof r === "string" ? r : JSON.stringify(r);
          if (opts.onText) opts.onText({ text: text, delta: text });
          res({ text: text, truncated: false, modelTierApplied: "default" });
        }, 60);
      });
    });
  }
  sample.json = function (input, opts) { return sample(input, opts).then(function (r) { return JSON.parse(r.text); }); };
  sample.limits = function () { var l = { maxPromptBytes: 65536, tools: { maxCount: 8 } }; if (!window.__noImages) l.images = { maxCount: 5, maxInputBytes: 5e6, mediaTypes: ["image/png", "image/jpeg", "image/webp"] }; return Promise.resolve(l); };  // __noImages: vista sin imágenes
  var caps = { db: db, downloads: downloads, mcp: mcp, sample: sample };
  window.claude = { use: function (name) { return new Promise(function (r) { setTimeout(function () { r(caps[name] || null); }, 20); }); } };
})();
