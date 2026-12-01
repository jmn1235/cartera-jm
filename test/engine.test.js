// Tests del motor de cálculo. Casos calculados a mano (ver comentarios).
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../src/engine.js");

const close = (a, b, tol = 1e-6, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || "") + ` esperado ${b}, obtenido ${a}`);

const assets = {
  NVDA: { id: "NVDA", ticker: "NVDA", type: "cedear", priceCurrency: "ARS", ratio: 24 },
  GD35D: { id: "GD35D", ticker: "GD35D", type: "bono", priceCurrency: "USD_MEP" },
  X: { id: "X", ticker: "X", type: "accion_usa", priceCurrency: "USD_MEP" },
};

let seq = 0;
const op = (o) => Object.assign({ id: "op" + (++seq), seq: seq, broker: "IOL", fees: 0 }, o);

test("CEDEAR en pesos: PPP en USD MEP, venta parcial, resultado realizado y no realizado", () => {
  // Compra 1: 10 × 15.000 + 150 comisión = 150.150 ARS / MEP 1.500 = 100,10 USD
  // Compra 2: 10 × 16.000 + 160 = 160.160 ARS / MEP 1.600 = 100,10 USD -> 20 u, costo 200,20, PPP 10,01
  // Venta: 5 × 17.000 − 85 = 84.915 ARS / 1.700 = 49,95 USD; costo que sale 200,20 × 5/20 = 50,05 -> realizado −0,10
  // Quedan 15 u, costo 150,15. Precio 18.000 ARS, MEP 1.800 -> valor 150,00 -> no realizado −0,15
  const ops = [
    op({ date: "2026-01-10", type: "buy", assetId: "NVDA", qty: 10, price: 15000, fees: 150, currency: "ARS", fxMep: 1500 }),
    op({ date: "2026-02-10", type: "buy", assetId: "NVDA", qty: 10, price: 16000, fees: 160, currency: "ARS", fxMep: 1600 }),
    op({ date: "2026-03-10", type: "sell", assetId: "NVDA", qty: 5, price: 17000, fees: 85, currency: "ARS", fxMep: 1700 }),
  ];
  const r = E.compute({ assets, ops, prices: { NVDA: { "2026-03-20": { p: 18000 } } }, fx: { "2026-03-20": { mep: 1800 } } }, { asOf: "2026-03-31" });
  assert.equal(r.errors.length, 0);
  const s = r.byAsset.NVDA;
  close(s.qty, 15);
  close(s.costUSD, 150.15, 1e-9);
  close(s.ppcUSD, 10.01, 1e-9);
  close(s.realizedUSD, -0.10, 1e-9);
  close(s.valueUSD, 150, 1e-9);
  close(s.unrealizedUSD, -0.15, 1e-9);
  close(s.ppcARS, 15515.5, 1e-6); // (150.150 + 160.160) × 3/4 / 15
  close(r.totals.totalUSD, 150 + r.cash.usd, 1e-9);
  assert.equal(r.positions.length, 1);
});

test("Bono por cada 100 VN original: cupón y amortización (los nominales no cambian)", () => {
  // 1.000 VN a 70 (por 100 VNO) = 700 USD. Cupón 20 USD. Amortiza 10% del capital: 100 de capital, cobra 100 USD.
  // Costo que sale 700 × 100/1000 = 70 -> realizado +30. Siguen 1.000 nominales, capital residual 900, costo 630.
  // El precio sigue siendo por 100 VNO: 67,5 -> valor 1.000 × 0,675 = 675 -> no realizado +45.
  const ops = [
    op({ date: "2026-01-05", type: "buy", assetId: "GD35D", qty: 1000, price: 70, currency: "USD_MEP" }),
    op({ date: "2026-01-09", type: "coupon", assetId: "GD35D", amount: 20, currency: "USD_MEP" }),
    op({ date: "2026-01-09", type: "amortization", assetId: "GD35D", qty: 100, amount: 100, currency: "USD_MEP" }),
  ];
  const r = E.compute({ assets, ops, prices: { GD35D: { "2026-02-01": { p: 67.5 } } }, fx: { "2026-02-01": { mep: 1500 } } }, { asOf: "2026-02-01" });
  const s = r.byAsset.GD35D;
  close(s.qty, 1000); close(s.brokers[0].prin, 900); close(s.costUSD, 630, 1e-9); close(s.realizedUSD, 30, 1e-9);
  close(s.incomeUSD, 20, 1e-9); close(s.valueUSD, 675, 1e-9); close(s.unrealizedUSD, 45, 1e-9);
  close(s.totalUSD, 95, 1e-9); // 30 + 20 + 45
});

test("PPP por broker: la venta usa el PPP del broker donde se vende", () => {
  // IOL 10 × 10 = 100; Balanz 10 × 20 = 200. Venta 5 en Balanz a 25 -> realizado 5 × (25 − 20) = 25.
  // Quedan IOL 10 (costo 100) + Balanz 5 (costo 100) = 15 u, costo 200, PPP consolidado 13,333…
  const ops = [
    op({ date: "2026-01-01", type: "buy", assetId: "X", qty: 10, price: 10, currency: "USD_MEP", broker: "IOL" }),
    op({ date: "2026-01-02", type: "buy", assetId: "X", qty: 10, price: 20, currency: "USD_MEP", broker: "Balanz" }),
    op({ date: "2026-01-03", type: "sell", assetId: "X", qty: 5, price: 25, currency: "USD_MEP", broker: "Balanz" }),
  ];
  const r = E.compute({ assets, ops, prices: {}, fx: {} }, { asOf: "2026-01-31" });
  const s = r.byAsset.X;
  close(s.realizedUSD, 25, 1e-9); close(s.qty, 15); close(s.costUSD, 200, 1e-9); close(s.ppcUSD, 200 / 15, 1e-9);
  assert.equal(s.brokers.length, 2);
  assert.deepEqual(r.totals.missingPrice, ["X"]);
  assert.equal(s.valueUSD, null);
});

test("Venta mayor a la tenencia: se rechaza y no altera la posición", () => {
  const ops = [
    op({ date: "2026-01-01", type: "buy", assetId: "X", qty: 10, price: 10, currency: "USD_MEP" }),
    op({ date: "2026-01-02", type: "sell", assetId: "X", qty: 11, price: 12, currency: "USD_MEP" }),
  ];
  const r = E.compute({ assets, ops }, { asOf: "2026-01-31" });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0].message, /había 10/);
  close(r.byAsset.X.qty, 10); close(r.byAsset.X.realizedUSD, 0);
});

test("Venta en otro broker distinto al de la compra: se rechaza", () => {
  const ops = [
    op({ date: "2026-01-01", type: "buy", assetId: "X", qty: 10, price: 10, currency: "USD_MEP", broker: "IOL" }),
    op({ date: "2026-01-02", type: "sell", assetId: "X", qty: 1, price: 12, currency: "USD_MEP", broker: "Balanz" }),
  ];
  const r = E.compute({ assets, ops }, { asOf: "2026-01-31" });
  assert.equal(r.errors.length, 1);
});

test("Cambio de ratio: duplica cantidad, mantiene costo", () => {
  const ops = [
    op({ date: "2026-01-01", type: "buy", assetId: "NVDA", qty: 10, price: 15000, currency: "ARS", fxMep: 1500 }),
    op({ date: "2026-02-01", type: "split", assetId: "NVDA", factor: 2 }),
  ];
  const r = E.compute({ assets, ops }, { asOf: "2026-03-01" });
  close(r.byAsset.NVDA.qty, 20); close(r.byAsset.NVDA.costUSD, 100, 1e-9); close(r.byAsset.NVDA.ppcUSD, 5, 1e-9);
});

test("Conversión dólar cable a USD MEP", () => {
  close(E.toUSD(100, "USD_CABLE", { mep: 1500, ccl: 1600 }), 106.666666666, 1e-6);
  close(E.toUSD(1500, "ARS", { mep: 1500 }), 1, 1e-12);
  assert.equal(E.toUSD(1500, "ARS", null), null);
});

test("Efectivo por broker y moneda, compra de dólares MEP", () => {
  // Depósito 1.000.000 ARS; compra 10 × 15.000 + 150 = 150.150 -> quedan 849.850 ARS.
  // Compra de dólares: 150.000 ARS -> 100 USD MEP. Quedan 699.850 ARS + 100 USD.
  // Con MEP 1.500: 699.850/1.500 + 100 = 566,5666…
  const ops = [
    op({ date: "2026-01-01", type: "deposit", amount: 1000000, currency: "ARS", fxMep: 1500 }),
    op({ date: "2026-01-02", type: "buy", assetId: "NVDA", qty: 10, price: 15000, fees: 150, currency: "ARS", fxMep: 1500 }),
    op({ date: "2026-01-03", type: "exchange", fromCurrency: "ARS", fromAmount: 150000, toCurrency: "USD_MEP", toAmount: 100 }),
  ];
  const r = E.compute({ assets, ops, fx: { "2026-01-03": { mep: 1500 } } }, { asOf: "2026-01-31" });
  const ars = r.cash.rows.find((x) => x.currency === "ARS"), usd = r.cash.rows.find((x) => x.currency === "USD_MEP");
  close(ars.amount, 699850, 1e-6); close(usd.amount, 100, 1e-9);
  close(r.cash.usd, 699850 / 1500 + 100, 1e-9);
  assert.equal(r.cash.negative.length, 0);
});

test("Efectivo negativo se informa (faltan depósitos)", () => {
  const ops = [op({ date: "2026-01-02", type: "buy", assetId: "X", qty: 1, price: 10, currency: "USD_MEP" })];
  const r = E.compute({ assets, ops }, { asOf: "2026-01-31" });
  assert.equal(r.cash.negative.length, 1);
});

test("Saldo inicial no mueve el efectivo y fija el costo", () => {
  const ops = [op({ date: "2025-06-01", type: "opening", assetId: "X", qty: 4, price: 50, currency: "USD_MEP" })];
  const r = E.compute({ assets, ops, prices: { X: { "2026-01-01": { p: 60 } } }, fx: { "2026-01-01": { mep: 1500 } } }, { asOf: "2026-01-31" });
  assert.equal(r.cash.rows.length, 0);
  close(r.byAsset.X.costUSD, 200); close(r.byAsset.X.unrealizedUSD, 40);
});

test("Operación en pesos sin MEP: se rechaza con mensaje claro", () => {
  const ops = [op({ date: "2026-01-01", type: "buy", assetId: "NVDA", qty: 1, price: 15000, currency: "ARS" })];
  const r = E.compute({ assets, ops }, { asOf: "2026-01-31" });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0].message, /MEP/);
});

test("Posición cerrada: pasa a cerrados con fecha, días y resultado", () => {
  const ops = [
    op({ date: "2026-01-01", type: "buy", assetId: "X", qty: 10, price: 10, currency: "USD_MEP" }),
    op({ date: "2026-03-02", type: "sell", assetId: "X", qty: 10, price: 12, currency: "USD_MEP" }),
  ];
  const r = E.compute({ assets, ops }, { asOf: "2026-06-01" });
  assert.equal(r.positions.length, 0); assert.equal(r.closed.length, 1);
  const c = r.closed[0];
  assert.equal(c.closedDate, "2026-03-02"); assert.equal(c.daysHeld, 60); close(c.realizedUSD, 20); close(c.totalUSD, 20);
  close(c.returnPct, 0.2, 1e-12);
});

test("Operaciones con fecha futura respecto de asOf se ignoran", () => {
  const ops = [op({ date: "2026-05-01", type: "buy", assetId: "X", qty: 1, price: 10, currency: "USD_MEP" })];
  const r = E.compute({ assets, ops }, { asOf: "2026-04-01" });
  assert.equal(r.positions.length, 0);
});

test("TIR: −100 y +110 a un año = 10%", () => {
  close(E.xirr([{ date: "2025-01-01", usd: -100 }, { date: "2026-01-01", usd: 110 }]), 0.10, 1e-6);
  assert.equal(E.xirr([{ date: "2025-01-01", usd: -100 }]), null);
});

test("Último precio y tipo de cambio con fecha anterior o igual", () => {
  const fx = { "2026-01-01": { mep: 1000 }, "2026-02-01": { mep: 1100 } };
  assert.equal(E.fxAt(fx, "2026-01-15").mep, 1000);
  assert.equal(E.fxAt(fx, "2026-02-01").mep, 1100);
  assert.equal(E.fxAt(fx, "2025-12-31"), null);
});

test("Mismo día: compra y venta respetan el orden de carga", () => {
  const ops = [
    op({ date: "2026-01-01", type: "buy", assetId: "X", qty: 5, price: 10, currency: "USD_MEP" }),
    op({ date: "2026-01-01", type: "sell", assetId: "X", qty: 5, price: 11, currency: "USD_MEP" }),
  ];
  const r = E.compute({ assets, ops }, { asOf: "2026-01-01" });
  assert.equal(r.errors.length, 0); close(r.byAsset.X.realizedUSD, 5);
});

test("Tenencia disponible para una venta (formulario)", () => {
  const ops = [
    op({ date: "2026-01-01", type: "buy", assetId: "X", qty: 8, price: 10, currency: "USD_MEP", broker: "IOL" }),
    op({ date: "2026-01-05", type: "sell", assetId: "X", qty: 3, price: 10, currency: "USD_MEP", broker: "IOL" }),
  ];
  const h = E.holdingAt({ assets, ops }, "X", "IOL", "2026-01-10");
  close(h.qty, 5); close(h.ppcUSD, 10);
  const h2 = E.holdingAt({ assets, ops }, "X", "IOL", "2026-01-10", ops[1].id); // editando la venta
  close(h2.qty, 8);
});
