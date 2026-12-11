// Etapa 15: respaldo en Google Drive (API REST simulada) y restauración por colección.
const test = require("node:test");
const assert = require("node:assert/strict");
const B = require("../src/backup.js");

// Drive simulado: archivos en memoria, registra cada llamada.
function fakeDrive(opts = {}) {
  const files = opts.files || {}, calls = [];
  let n = 1;
  const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
  const fetch = async (url, init = {}) => {
    const m = init.method || "GET"; calls.push({ m, url, init });
    if (opts.offline) throw new TypeError("Failed to fetch");
    if (opts.fail && opts.fail(m, url)) return opts.fail(m, url);
    const u = new URL(url);
    if (u.pathname === "/upload/drive/v3/files" && m === "POST") {
      const meta = JSON.parse(init.body.split("\r\n\r\n")[1].split("\r\n--")[0]);
      const id = "f" + n++; files[id] = { id, name: meta.name, parents: meta.parents, mimeType: meta.mimeType, trashed: false, createdTime: new Date(Date.now() + n * 1000).toISOString(), size: String(init.body.length) };
      return res(200, { id, name: meta.name, size: files[id].size, createdTime: files[id].createdTime });
    }
    if (u.pathname === "/drive/v3/files" && m === "POST") {
      const b = JSON.parse(init.body), id = "d" + n++; files[id] = { id, name: b.name, mimeType: b.mimeType, trashed: false };
      return res(200, { id });
    }
    if (u.pathname === "/drive/v3/files" && m === "GET") {
      const q = u.searchParams.get("q");
      let list = Object.values(files).filter((f) => !f.trashed);
      const name = /name='([^']+)'/.exec(q), parent = /'([^']+)' in parents/.exec(q), contains = /name contains '([^']+)'/.exec(q);
      if (/mimeType='application\/vnd.google-apps.folder'/.test(q)) list = list.filter((f) => f.mimeType === "application/vnd.google-apps.folder");
      if (name) list = list.filter((f) => f.name === name[1]);
      if (parent) list = list.filter((f) => (f.parents || []).includes(parent[1]));
      if (contains) list = list.filter((f) => f.name.includes(contains[1]));
      list.sort((a, b) => (b.createdTime || "").localeCompare(a.createdTime || ""));
      return res(200, { files: list.map((f) => ({ id: f.id, name: f.name, createdTime: f.createdTime })) });
    }
    const one = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (one) {
      const f = files[decodeURIComponent(one[1])];
      if (!f) return res(404, { error: { code: 404, message: "File not found" } });
      if (m === "PATCH") { Object.assign(f, JSON.parse(init.body)); return res(200, { id: f.id }); }
      return res(200, { id: f.id, trashed: f.trashed, mimeType: f.mimeType });
    }
    return res(400, { error: { message: "no simulado" } });
  };
  return { fetch, files, calls };
}

test("Nombre del archivo y de la carpeta", () => {
  assert.equal(B.fileName(new Date(2026, 11, 11, 9, 5)), "cartera-jm_respaldo_2026-12-11_0905.json");
  assert.equal(B.folderName(), "Cartera JM respaldos");
});

test("Primer respaldo: crea la carpeta, sube el archivo en una llamada multipart y no borra nada", async () => {
  const d = fakeDrive();
  const r = await B.toDrive(d.fetch, "tok", { content: { a: 1 }, fileName: "cartera-jm_respaldo_2026-12-11_0905.json", folderName: "Cartera JM respaldos", keep: 10, prefix: "cartera-jm_respaldo_" });
  assert.equal(r.folderCreated, true); assert.equal(r.trashed, 0); assert.equal(r.name, "cartera-jm_respaldo_2026-12-11_0905.json");
  const up = d.calls.find((c) => c.url.includes("/upload/"));
  assert.ok(up.url.includes("uploadType=multipart"));
  assert.match(up.init.headers["Content-Type"], /^multipart\/related; boundary=/);
  assert.equal(up.init.headers.Authorization, "Bearer tok");
  assert.ok(up.init.body.includes('"parents":["' + r.folderId + '"]'));
  assert.ok(up.init.body.includes('{"a":1}'));
});

test("Carpeta guardada: se reusa; si la mandaron a la papelera o la borraron, se crea de nuevo", async () => {
  const d = fakeDrive({ files: { d9: { id: "d9", name: "Cartera JM respaldos", mimeType: "application/vnd.google-apps.folder", trashed: false } } });
  assert.deepEqual(await B.ensureFolder(d.fetch, "t", "Cartera JM respaldos", "d9"), { id: "d9", created: false });
  d.files.d9.trashed = true;
  const r = await B.ensureFolder(d.fetch, "t", "Cartera JM respaldos", "d9");
  assert.equal(r.created, true); assert.notEqual(r.id, "d9");
  const r2 = await B.ensureFolder(d.fetch, "t", "Cartera JM respaldos", "no-existe");
  assert.equal(r2.id, r.id); // la encuentra por nombre
});

test("Se conservan las últimas N copias; las más viejas van a la papelera (PATCH trashed:true)", async () => {
  const d = fakeDrive();
  for (let i = 0; i < 4; i++) await B.toDrive(d.fetch, "t", { content: "x" + i, fileName: "cartera-jm_respaldo_2026-12-0" + (i + 1) + "_1000.json", folderName: "F", keep: 3, prefix: "cartera-jm_respaldo_" });
  const live = Object.values(d.files).filter((f) => f.mimeType === "application/json" && !f.trashed).map((f) => f.name).sort();
  assert.deepEqual(live, ["cartera-jm_respaldo_2026-12-02_1000.json", "cartera-jm_respaldo_2026-12-03_1000.json", "cartera-jm_respaldo_2026-12-04_1000.json"]);
  const patches = d.calls.filter((c) => c.m === "PATCH");
  assert.equal(patches.length, 1); assert.equal(patches[0].init.body, '{"trashed":true}');
  assert.ok(!d.calls.some((c) => c.m === "DELETE"));
});

test("Si la limpieza falla, el respaldo igual cuenta como hecho", async () => {
  const d = fakeDrive({ fail: (m) => (m === "PATCH" ? { ok: false, status: 500, json: async () => ({}), text: async () => "{}" } : null) });
  for (let i = 0; i < 2; i++) await B.toDrive(d.fetch, "t", { content: "x", fileName: "cartera-jm_respaldo_" + i + ".json", folderName: "F", keep: 1, prefix: "cartera-jm_respaldo_" }).then((r) => { if (i === 1) { assert.ok(r.pruneError); assert.ok(r.file.id); } });
});

test("Errores de Drive en castellano", async () => {
  const resp = (status, body) => () => ({ ok: false, status, json: async () => body, text: async () => JSON.stringify(body) });
  const api = await B.toDrive(fakeDrive({ fail: resp(403, { error: { code: 403, message: "Google Drive API has not been used in project 123 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/drive.googleapis.com/overview?project=123 then retry.", errors: [{ reason: "accessNotConfigured" }] } }) }).fetch, "t", { content: "x", folderName: "F" }).catch((e) => e);
  assert.equal(api.code, "api_disabled"); assert.equal(api.link, "https://console.developers.google.com/apis/api/drive.googleapis.com/overview?project=123");
  const exp = await B.toDrive(fakeDrive({ fail: resp(401, { error: { code: 401, message: "Invalid Credentials" } }) }).fetch, "t", { content: "x", folderName: "F" }).catch((e) => e);
  assert.equal(exp.code, "expired"); assert.match(exp.message, /Volvé a tocar Respaldar/);
  const full = await B.toDrive(fakeDrive({ fail: (m, u) => (u.includes("/upload/") ? resp(403, { error: { errors: [{ reason: "storageQuotaExceeded" }], message: "The user's Drive storage quota has been exceeded." } })() : null) }).fetch, "t", { content: "x", folderName: "F" }).catch((e) => e);
  assert.equal(full.code, "no_space");
  const scope = await B.toDrive(fakeDrive({ fail: resp(403, { error: { errors: [{ reason: "insufficientPermissions" }], message: "Insufficient Permission" } }) }).fetch, "t", { content: "x", folderName: "F" }).catch((e) => e);
  assert.equal(scope.code, "not_granted");
  const off = await B.toDrive(fakeDrive({ offline: true }).fetch, "t", { content: "x", folderName: "F" }).catch((e) => e);
  assert.equal(off.code, "offline"); assert.match(off.message, /Sin conexión/);
});

test("Aviso: nunca, al día, vencido, desactivado", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  assert.deepEqual(B.status({}, now), { freq: 7, keep: 10, days: null, due: true });
  assert.equal(B.status({ ultimo: "2026-12-08T12:00:00Z" }, now).due, false);
  assert.equal(B.status({ ultimo: "2026-12-04T11:00:00Z" }, now).days, 7);
  assert.equal(B.status({ ultimo: "2026-12-04T11:00:00Z" }, now).due, true);
  assert.equal(B.status({ freq: 0 }, now).due, false);
  assert.equal(B.status({ keep: 3 }, now).keep, 3);
});

test("Restaurar: por colección cuántos trae, cuántos hay y cuáles faltan; nada se pisa", () => {
  const file = B.parse(JSON.stringify(B.build({ assets: { AAPL: { name: "A" }, KO: { name: "K" } }, ops: { o1: { qty: 1 }, o2: { qty: 2 } }, settings: { main: { brokers: ["IOL"] } }, config: { backup: { ultimo: "x" }, worker: { a: 1 } } })));
  const p = B.plan(file, { assets: { AAPL: { name: "otro" } }, ops: { o1: {} }, settings: { main: {} }, config: {} });
  const row = (c) => p.rows.find((r) => r.coll === c);
  assert.deepEqual(row("assets").missing, ["KO"]); assert.equal(row("assets").file, 2); assert.equal(row("assets").now, 1);
  assert.deepEqual(row("ops").missing, ["o2"]);
  assert.deepEqual(row("settings").missing, []); // ya hay ajustes: no se traen
  assert.deepEqual(row("config").missing, ["worker"]); // config/backup nunca
  assert.equal(p.total, 3);
});

test("Restaurar un respaldo del formato anterior (Descargar respaldo)", () => {
  const legacy = { app: "Cartera JM", schema: 1, exportedAt: "2026-12-11T22:46:24.366Z", settings: { brokers: ["IOL"], lastBackupAt: "x" }, assets: { KO: { id: "KO", name: "Coca" } },
    ops: [{ id: "op-1", date: "2026-01-02", type: "buy" }], prices: { KO: { "2026-01-02": { p: 1, src: "data912" }, "2026-01-03": { p: 2, src: "manual" } } }, fx: { "2025-12-30": { mep: 1, src: "manual" }, "2025-12-31": { mep: 2, src: "argentinadatos" } }, reports: { r1: { id: "r1", kind: "news" } } };
  const f = B.parse(JSON.stringify(legacy));
  assert.equal(f.legacy, true);
  assert.deepEqual(f.collections.assets.KO, { name: "Coca" });
  assert.deepEqual(f.collections.ops["op-1"], { date: "2026-01-02", type: "buy" });
  assert.deepEqual(Object.keys(f.collections.prices.KO.series), ["2026-01-03"]); // solo lo manual
  assert.deepEqual(Object.keys(f.collections.fx.y2025.series), ["2025-12-30"]);
  assert.equal(f.collections.settings.main.lastBackupAt, undefined);
  assert.throws(() => B.parse(JSON.stringify({ app: "Otra" })), /No es un respaldo/);
});
