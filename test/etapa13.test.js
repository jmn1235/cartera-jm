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

test("con activos unificados, el dólar y los precios que llegan después se usan (no quedan en caché)", () => {
  const assets = { KO: { id: "KO", type: "cedear", priceCurrency: "ARS" }, "KO.E": { id: "KO.E", type: "accion_usa", priceCurrency: "USD_CABLE", mergeInto: "KO", mergeK: 5 } };
  const ops = [{ id: "o1", date: "2026-01-05", type: "buy", assetId: "KO", broker: "B", qty: 10, price: 15000, currency: "ARS", fxMep: 1500 }];
  const vacio = E.compute({ assets, ops, prices: {}, fx: {} }, { asOf: "2026-02-01" });
  assert.strictEqual(vacio.totals.valueUSD, 0);
  const lleno = E.compute({ assets, ops, prices: { KO: { "2026-01-30": { p: 16000 } } }, fx: { "2026-01-05": { mep: 1500, ccl: 1550 }, "2026-01-30": { mep: 1600, ccl: 1650 } } }, { asOf: "2026-02-01" });
  assert.ok(lleno.fx && lleno.fx.mep === 1600, "toma el dólar nuevo");
  assert.ok(Math.abs(lleno.totals.valueUSD - 100) < 1e-6, "valúa con el precio nuevo: 10 × 16000 / 1600");
});
