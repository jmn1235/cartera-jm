// Control de calidad de carga (Etapa 4).
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../src/engine.js");
const assets = { NVDA: { id: "NVDA", type: "cedear", priceCurrency: "ARS" }, GD35D: { id: "GD35D", type: "bono", priceCurrency: "USD_MEP" } };
const prices = { NVDA: { "2026-10-08": { p: 15530 } }, GD35D: { "2026-10-08": { p: 75.6 } } };
const fx = { "2026-10-08": { mep: 1539 }, "2026-10-07": { mep: 1544.4 } };
const st = (ops) => ({ assets, prices, fx, ops: ops || [] });
const base = { id: "x", date: "2026-10-08", type: "buy", assetId: "NVDA", broker: "IOL", qty: 10, price: 15500, currency: "ARS", fxMep: 1539, fees: 0 };
const codes = (w) => w.map((x) => x.code).sort();

test("Operación normal: sin avisos", () => { assert.deepEqual(E.qualityCheck(st(), base, { today: "2026-10-09" }), []); });
test("Precio cargado en dólares por error (moneda equivocada)", () => {
  const w = E.qualityCheck(st(), Object.assign({}, base, { price: 15500, currency: "USD_MEP" }), { today: "2026-10-09" });
  assert.deepEqual(codes(w), ["price"]);
});
test("Precio con decimales corridos", () => { assert.deepEqual(codes(E.qualityCheck(st(), Object.assign({}, base, { price: 1553 }), { today: "2026-10-09" })), ["price"]); });
test("Bono en USD: precio coherente no avisa", () => {
  assert.deepEqual(E.qualityCheck(st(), { id: "y", date: "2026-10-08", type: "buy", assetId: "GD35D", broker: "IOL", qty: 100, price: 75, currency: "USD_MEP" }, { today: "2026-10-09" }), []);
});
test("MEP distinto del registrado", () => { assert.deepEqual(codes(E.qualityCheck(st(), Object.assign({}, base, { fxMep: 1600 }), { today: "2026-10-09" })), ["fx"]); });
test("Comisión alta", () => { assert.deepEqual(codes(E.qualityCheck(st(), Object.assign({}, base, { fees: 9000 }), { today: "2026-10-09" })), ["fees"]); });
test("Posible duplicado y la propia operación no cuenta", () => {
  const other = Object.assign({}, base, { id: "z", price: 15510 });
  assert.deepEqual(codes(E.qualityCheck(st([other]), base, { today: "2026-10-09" })), ["dup"]);
  assert.deepEqual(E.qualityCheck(st([base]), base, { today: "2026-10-09" }), []);
});
test("Fecha futura", () => { assert.deepEqual(codes(E.qualityCheck(st(), Object.assign({}, base, { date: "2026-12-01" }), { today: "2026-10-09" })), ["date"]); });
test("Revisión general excluye las marcadas como revisadas", () => {
  const bad = Object.assign({}, base, { id: "b1", price: 1553 }), ok = Object.assign({}, base, { id: "b2", price: 1553, qcOk: true, date: "2026-10-07" });
  const r = E.qualityAll(st([bad, ok]), { today: "2026-10-09" });
  assert.deepEqual(Object.keys(r), ["b1"]);
});

// Etapa 4.1: duplicados más amplios
const D = (o) => Object.assign({}, base, o);
test("Duplicado exacto", () => {
  const d = E.findDuplicate(base, [D({ id: "z" })]);
  assert.equal(d.level, "exact");
});
test("Casi igual: fecha de liquidación (+2 días) y precio calculado con comisión", () => {
  const d = E.findDuplicate(D({ id: "n", date: "2026-10-10", price: 15580 }), [base]);
  assert.equal(d.level, "near"); assert.match(d.msg, /2 día/);
});
test("Casi igual en otro broker y en otra moneda (mismo valor en dólares)", () => {
  // 10 NVDA a 15.500 ARS con MEP 1.539 = 10,07 US$ c/u; la misma compra cargada en dólares
  const d = E.findDuplicate(D({ id: "u", broker: "Balanz", currency: "USD_MEP", price: 10.1, fxMep: undefined }), [base]);
  assert.equal(d.level, "near"); assert.match(d.msg, /otro broker/);
});
test("No es duplicado: otra cantidad, otro activo, precio muy distinto o más de 3 días", () => {
  assert.equal(E.findDuplicate(D({ id: "a", qty: 11 }), [base]), null);
  assert.equal(E.findDuplicate(D({ id: "b", assetId: "KO" }), [base]), null);
  assert.equal(E.findDuplicate(D({ id: "c", price: 16500 }), [base]), null);
  assert.equal(E.findDuplicate(D({ id: "d", date: "2026-10-13" }), [base]), null);
  assert.equal(E.findDuplicate(D({ id: "e", type: "sell" }), [base]), null);
});
test("Compra anterior a un saldo inicial del mismo broker: ya está incluida", () => {
  const opening = { id: "o1", type: "opening", date: "2026-10-08", assetId: "NVDA", broker: "IOL", qty: 50, price: 15000, currency: "ARS", fxMep: 1539 };
  const d = E.findDuplicate(D({ id: "p", date: "2026-03-02", qty: 7, price: 12000 }), [opening]);
  assert.equal(d.level, "opening"); assert.match(d.msg, /saldo inicial/);
  assert.equal(E.findDuplicate(D({ id: "q", date: "2026-10-09", qty: 7, price: 12000 }), [opening]), null); // posterior: es nueva
  assert.equal(E.findDuplicate(D({ id: "r", date: "2026-03-02", qty: 7, price: 12000, broker: "Balanz" }), [opening]), null); // otro broker
});
test("Cobros: mismo monto a pocos días es posible duplicado", () => {
  const c = { id: "c1", type: "coupon", date: "2026-07-09", assetId: "GD35D", broker: "IOL", amount: 40, currency: "USD_MEP" };
  assert.equal(E.findDuplicate(Object.assign({}, c, { id: "c2", date: "2026-07-10" }), [c]).level, "near");
  assert.equal(E.findDuplicate(Object.assign({}, c, { id: "c3", date: "2027-01-09" }), [c]), null);
});
