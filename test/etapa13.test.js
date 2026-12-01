// Etapa 13.1: bloque emergente único (Acciones-EM) con sub-bloques Argentina / EM global
const test = require("node:test");
const assert = require("node:assert");
const E = require("../src/engine.js");

test("el bloque viejo Acciones-EM-Argentina se lee como Acciones-EM", () => {
  assert.strictEqual(E.normBlock("Acciones-EM-Argentina"), "Acciones-EM");
  assert.strictEqual(E.ipsBlockOf({ block: "Acciones-EM-Argentina" }), "Acciones-EM");
  assert.strictEqual(E.ipsBlockOf({ type: "on" }), "Bonos");
});

test("sub-bloque según la región: Argentina o EM global", () => {
  assert.strictEqual(E.emSubOf({ geo: "Argentina" }), E.EM_SUB_AR);
  assert.strictEqual(E.emSubOf({ geo: "Brasil" }), E.EM_SUB_GL);
  assert.strictEqual(E.emSubOf({}), E.EM_SUB_GL);
});

test("los techos EM se miden sobre todo EM y muestran la apertura", () => {
  const H = [
    { id: "YPFD", valueUSD: 60, lynch: "Recuperables", block: "Acciones-EM", geo: "Argentina" },
    { id: "BABA", valueUSD: 20, lynch: "Recuperables", block: "Acciones-EM-Argentina", geo: "China" },
    { id: "KO", valueUSD: 100, lynch: "Estables", block: "Acciones-Desarrolladas", geo: "EE.UU." },
    { id: "GD35", valueUSD: 20, type: "bono" }
  ];
  const r = E.ipsCheck(H, 0);
  const rec = r.rows.find((x) => x.key === "ar-recup");
  assert.strictEqual(rec.block, "Acciones-EM");
  assert.ok(Math.abs(rec.weight - 0.4) < 1e-9);
  assert.ok(Math.abs(rec.sub[E.EM_SUB_AR] - 0.3) < 1e-9);
  assert.ok(Math.abs(rec.sub[E.EM_SUB_GL] - 0.1) < 1e-9);
  assert.strictEqual(rec.status, "excedido");
  assert.strictEqual(rec.label, "Recuperables · EM");
  assert.strictEqual(r.rows.find((x) => x.key === "des-estables").sub, null);
  assert.deepStrictEqual(r.unclassified, []);
});
