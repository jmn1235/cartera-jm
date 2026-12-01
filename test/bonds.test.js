// Tests de renta fija (Etapa 3). Flujos por cada 100 de valor nominal original.
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../src/engine.js");
const close = (a, b, tol = 1e-9, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || "") + ` esperado ${b}, obtenido ${a}`);

// Bono ficticio: renta 2 cada semestre, amortiza 25 en cada uno de los últimos 4 pagos.
const flows = [
  { date: "2026-01-09", int: 2, amo: 0 }, { date: "2026-07-09", int: 2, amo: 0 },
  { date: "2027-01-09", int: 2, amo: 25 }, { date: "2027-07-09", int: 1.5, amo: 25 },
  { date: "2028-01-09", int: 1, amo: 25 }, { date: "2028-07-09", int: 0.5, amo: 25 },
];
const assets = { B: { id: "B", type: "bono", priceCurrency: "USD_MEP", flows } };
let seq = 0;
const op = (o) => Object.assign({ id: "b" + (++seq), seq, broker: "IOL", fees: 0, currency: "USD_MEP" }, o);

test("Capital residual según el flujo", () => {
  close(E.residualFactor(assets.B, "2027-01-09"), 1);      // el pago de ese día todavía no se descontó
  close(E.residualFactor(assets.B, "2027-01-10"), 0.75);
  close(E.residualFactor(assets.B, "2028-07-10"), 0);
  assert.equal(E.maturity(assets.B), "2028-07-09");
});

test("Compra después de una amortización: el capital comprado es el residual", () => {
  const ops = [op({ date: "2027-03-01", type: "buy", assetId: "B", qty: 1000, price: 60 })];
  const r = E.compute({ assets, ops }, { asOf: "2027-03-02" });
  close(r.byAsset.B.brokers[0].prin, 750);
  // Amortización de 250 de capital (25 por 100 VNO sobre 1.000 VNO): sale 250/750 del costo (600 × 1/3 = 200)
  const ops2 = ops.concat([op({ date: "2027-07-09", type: "amortization", assetId: "B", qty: 250, amount: 250 })]);
  const r2 = E.compute({ assets, ops: ops2 }, { asOf: "2027-07-10" });
  close(r2.byAsset.B.qty, 1000); close(r2.byAsset.B.brokers[0].prin, 500); close(r2.byAsset.B.costUSD, 400); close(r2.byAsset.B.realizedUSD, 50);
});

test("Amortizar más capital del que queda: se rechaza", () => {
  const ops = [op({ date: "2027-03-01", type: "buy", assetId: "B", qty: 100, price: 60 }), op({ date: "2027-07-09", type: "amortization", assetId: "B", qty: 80, amount: 80 })];
  const r = E.compute({ assets, ops }, { asOf: "2027-08-01" });
  assert.equal(r.errors.length, 1); assert.match(r.errors[0].message, /capital residual/);
});

test("Última amortización cierra la posición", () => {
  const ops = [op({ date: "2028-03-01", type: "buy", assetId: "B", qty: 100, price: 26 }), op({ date: "2028-07-09", type: "amortization", assetId: "B", qty: 25, amount: 25 })];
  const r = E.compute({ assets, ops }, { asOf: "2028-08-01" });
  assert.equal(r.positions.length, 0); assert.equal(r.closed.length, 1);
});

test("TIR por precio: precio igual al valor presente de los flujos a 10% da 10%", () => {
  const date = "2026-07-10";
  const fut = flows.filter((f) => f.date > date);
  const pv = fut.reduce((s, f) => s + (f.int + f.amo) / Math.pow(1.10, E.daysBetween(date, f.date) / 365), 0);
  close(E.bondYield(assets.B, pv, date), 0.10, 1e-7);
  assert.equal(E.bondYield(assets.B, 50, "2029-01-01"), null);
});

test("Pagos esperados por broker y cobros faltantes", () => {
  const ops = [
    op({ date: "2025-12-01", type: "buy", assetId: "B", qty: 1000, price: 90, broker: "IOL" }),
    op({ date: "2025-12-01", type: "buy", assetId: "B", qty: 500, price: 90, broker: "Balanz" }),
    op({ date: "2026-01-10", type: "coupon", assetId: "B", amount: 20, broker: "IOL" }), // cobro cargado en IOL
  ];
  const st = { assets, ops };
  const exp = E.expectedPayments(st, "2026-01-01", "2026-12-31");
  assert.equal(exp.length, 4); // 2 fechas × 2 brokers
  const iol = exp.find((e) => e.date === "2026-07-09" && e.broker === "IOL");
  close(iol.int, 20); close(iol.amo, 0); close(iol.total, 20);
  const miss = E.missingCollections(st, "2026-02-01");
  assert.equal(miss.length, 1); assert.equal(miss[0].broker, "Balanz"); close(miss[0].total, 10);
});
