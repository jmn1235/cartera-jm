// Etapa 5: variación desde la tesis y movimientos del período.
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../src/engine.js");
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `esperado ${b}, obtenido ${a}`);
const st = {
  assets: { NVDA: { id: "NVDA", type: "cedear", priceCurrency: "ARS" }, GD35D: { id: "GD35D", type: "bono", priceCurrency: "USD_MEP" } },
  prices: { NVDA: { "2026-06-01": { p: 12000 }, "2026-10-08": { p: 15500 } }, GD35D: { "2026-06-03": { p: 70 }, "2026-10-08": { p: 75.6 } } },
  fx: { "2026-06-01": { mep: 1500 }, "2026-10-08": { mep: 1550 } },
  ops: [
    { id: "a", date: "2026-09-01", type: "buy", assetId: "NVDA", qty: 10, price: 15000, currency: "ARS", fxMep: 1500 },
    { id: "b", date: "2026-09-15", type: "coupon", assetId: "GD35D", amount: 40, currency: "USD_MEP" },
    { id: "c", date: "2026-10-01", type: "sell", assetId: "NVDA", qty: 2, price: 16000, currency: "ARS", fxMep: 1600 },
    { id: "d", date: "2026-08-31", type: "buy", assetId: "NVDA", qty: 1, price: 15000, currency: "ARS", fxMep: 1500 },
    { id: "e", date: "2026-09-20", type: "buy", assetId: "NVDA", qty: 1, price: 15000, currency: "ARS" }
  ]
};
test("Variación en MEP desde la fecha de la tesis", () => {
  const r = E.priceChangeSince(st, "NVDA", "2026-06-05", "2026-10-09");
  assert.equal(r.from.date, "2026-06-01"); assert.equal(r.to.date, "2026-10-08");
  close(r.pct, (15500 / 1550) / (12000 / 1500) - 1);
});
test("Si no hay cierre antes, usa el primero de los 7 días siguientes; si no hay, null", () => {
  const r = E.priceChangeSince(st, "GD35D", "2026-06-01", "2026-10-09");
  assert.equal(r.from.date, "2026-06-03"); close(r.pct, 75.6 / 70 - 1);
  assert.equal(E.priceChangeSince(st, "GD35D", "2026-05-01", "2026-10-09"), null);
  assert.equal(E.priceChangeSince(st, "KO", "2026-06-01", "2026-10-09"), null);
});
test("Movimientos del período por tipo, en US$ MEP (from exclusivo)", () => {
  const f = E.periodFlows(st, "2026-08-31", "2026-10-08");
  assert.equal(f.buy.n, 2); close(f.buy.usd, 100); assert.equal(f.buy.missing, 1); // la de sin MEP no suma
  assert.equal(f.sell.n, 1); close(f.sell.usd, 20);
  assert.equal(f.coupon.n, 1); close(f.coupon.usd, 40);
});
test("Sin cierres posteriores a la fecha de la tesis: no hay variación (null, no 0%)", () => {
  assert.equal(E.priceChangeSince(st, "NVDA", "2026-10-09", "2026-10-09"), null);
});
