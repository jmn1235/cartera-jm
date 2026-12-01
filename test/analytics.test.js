// Tests de la Etapa 2: fechas de referencia, variaciones en MEP, rendimiento Dietz, benchmark y evolución.
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../src/engine.js");
const close = (a, b, tol = 1e-9, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || "") + ` esperado ${b}, obtenido ${a}`);

test("Fechas de referencia (1S, 1M, 3M, año, 1A) y fin de mes", () => {
  assert.deepEqual(E.refDates("2026-10-08"), { w1: "2026-10-01", m1: "2026-09-08", m3: "2026-07-08", ytd: "2025-12-31", y1: "2025-10-08" });
  assert.equal(E.addMonths("2026-03-31", -1), "2026-02-28");
  assert.equal(E.addMonths("2024-03-31", -1), "2024-02-29");
  assert.equal(E.addDays("2026-03-01", -1), "2026-02-28");
});

test("Variación de un CEDEAR en pesos medida en MEP", () => {
  // (15.530 / 1.542,7) / (15.670 / 1.548,7) − 1
  const asset = { priceCurrency: "ARS" };
  const series = { "2026-10-01": { p: 15670 }, "2026-10-08": { p: 15530 } };
  const fx = { "2026-10-01": { mep: 1548.7 }, "2026-10-08": { mep: 1542.7 } };
  const r = E.variation(series, asset, fx, "2026-10-01", "2026-10-08");
  close(r.pct, (15530 / 1542.7) / (15670 / 1548.7) - 1, 1e-12);
  assert.equal(r.from.date, "2026-10-01"); assert.equal(r.to.mep, 1542.7);
});

test("Variación con cambio de ratio (k): no muestra una caída falsa", () => {
  // SPY CEDEAR: 52.300 antes del cambio de ratio (k = 2,5), 20.830 ahora; MEP igual -> 20.830 / (52.300/2,5) − 1 = −0,43%
  const asset = { priceCurrency: "ARS" };
  const series = { "2025-12-30": { p: 52300, k: 2.5 }, "2026-10-08": { p: 20830 } };
  const fx = { "2025-12-30": { mep: 1500 }, "2026-10-08": { mep: 1500 } };
  const r = E.variation(series, asset, fx, "2025-12-31", "2026-10-08");
  close(r.pct, 20830 / 20920 - 1, 1e-12);
});

test("Variación sin cierre cercano o sin MEP de la fecha: queda vacía con motivo", () => {
  const asset = { priceCurrency: "ARS" };
  const series = { "2026-09-01": { p: 100 }, "2026-10-08": { p: 110 } };
  const r1 = E.variation(series, asset, { "2026-10-08": { mep: 1500 } }, "2026-10-01", "2026-10-08");
  assert.equal(r1.pct, null); assert.match(r1.reason, /cierre de referencia/);
  const r2 = E.variation({ "2026-10-01": { p: 100 }, "2026-10-08": { p: 110 } }, asset, { "2026-10-08": { mep: 1500 } }, "2026-10-01", "2026-10-08");
  assert.equal(r2.pct, null); assert.match(r2.reason, /dólar MEP/);
});

test("Variación de un activo en dólares MEP no necesita tipo de cambio", () => {
  const r = E.variation({ "2026-10-01": { p: 70 }, "2026-10-08": { p: 75.6 } }, { priceCurrency: "USD_MEP" }, {}, "2026-10-01", "2026-10-08");
  close(r.pct, 0.08, 1e-12);
});

const assets = { X: { id: "X", type: "accion_usa", priceCurrency: "USD_MEP" } };
const fxAll = { "2026-01-01": { mep: 1500 }, "2026-02-01": { mep: 1500 } };

test("Rendimiento Dietz con una compra a mitad de período y contribución por activo", () => {
  // V0 = 10 × 10 = 100; compra 10 × 12 el 16/01 (+120, peso 16/31); V1 = 20 × 12 = 240.
  // Ganancia = 240 − 100 − 120 = 20; base = 100 + 120 × 16/31; R = 20 / base.
  const ops = [
    { id: "a", seq: 1, date: "2026-01-01", type: "buy", assetId: "X", qty: 10, price: 10, currency: "USD_MEP", broker: "IOL" },
    { id: "b", seq: 2, date: "2026-01-16", type: "buy", assetId: "X", qty: 10, price: 12, currency: "USD_MEP", broker: "IOL" },
  ];
  const prices = { X: { "2026-01-01": { p: 10 }, "2026-02-01": { p: 12 } } };
  const r = E.periodReturn({ assets, ops, prices, fx: fxAll }, "2026-01-01", "2026-02-01");
  assert.equal(r.complete, true);
  close(r.gainUSD, 20); close(r.pct, 20 / (100 + 120 * 16 / 31), 1e-12);
  assert.equal(r.contrib[0].id, "X"); close(r.contrib[0].gainUSD, 20);
});

test("Rendimiento con venta y dividendo en el período", () => {
  // V0 = 100 (10 × 10). Venta 5 × 11 el 11/01 (−55, peso 21/31). Dividendo 2 el 21/01 (−2, peso 11/31). V1 = 5 × 12 = 60.
  // Ganancia = 60 − 100 − (−57) = 17.
  const ops = [
    { id: "a", seq: 1, date: "2025-12-15", type: "buy", assetId: "X", qty: 10, price: 9, currency: "USD_MEP", broker: "IOL" },
    { id: "b", seq: 2, date: "2026-01-11", type: "sell", assetId: "X", qty: 5, price: 11, currency: "USD_MEP", broker: "IOL" },
    { id: "c", seq: 3, date: "2026-01-21", type: "dividend", assetId: "X", amount: 2, currency: "USD_MEP", broker: "IOL" },
  ];
  const prices = { X: { "2026-01-01": { p: 10 }, "2026-02-01": { p: 12 } } };
  const r = E.periodReturn({ assets, ops, prices, fx: fxAll }, "2026-01-01", "2026-02-01");
  close(r.gainUSD, 17);
  close(r.pct, 17 / (100 - 55 * 21 / 31 - 2 * 11 / 31), 1e-12);
});

test("Rendimiento incompleto si falta un precio al inicio", () => {
  const ops = [{ id: "a", seq: 1, date: "2025-12-01", type: "buy", assetId: "X", qty: 1, price: 10, currency: "USD_MEP", broker: "IOL" }];
  const r = E.periodReturn({ assets, ops, prices: { X: { "2026-02-01": { p: 12 } } }, fx: fxAll }, "2026-01-01", "2026-02-01");
  assert.equal(r.complete, false); assert.deepEqual(r.missing, ["X"]);
});

test("Benchmark: SPY y compuesto IPS 55/35/10", () => {
  const s = (a, b) => ({ "2026-01-01": { p: a }, "2026-02-01": { p: b } });
  const bench = { SPY: s(100, 110), ACWI: s(100, 105), AGG: s(100, 99), GLD: s(100, 120) };
  const r = E.benchReturns(bench, "2026-01-01", "2026-02-01");
  close(r.spy, 0.10, 1e-12); close(r.ips, 0.55 * 0.05 + 0.35 * -0.01 + 0.10 * 0.20, 1e-12);
  const r2 = E.benchReturns({ SPY: s(100, 110) }, "2026-01-01", "2026-02-01");
  assert.equal(r2.ips, null);
});

test("Evolución: un punto por fecha con datos completos y aportado neto", () => {
  const ops = [
    { id: "a", seq: 1, date: "2026-01-01", type: "buy", assetId: "X", qty: 10, price: 10, currency: "USD_MEP", broker: "IOL" },
    { id: "b", seq: 2, date: "2026-01-16", type: "buy", assetId: "X", qty: 10, price: 12, currency: "USD_MEP", broker: "IOL" },
  ];
  const prices = { X: { "2026-01-01": { p: 10 }, "2026-02-01": { p: 12 } } };
  const ev = E.evolution({ assets, ops, prices, fx: fxAll }, "2025-12-01", "2026-02-28");
  assert.equal(ev.length, 2);
  close(ev[0].valueUSD, 100); close(ev[1].valueUSD, 240); close(ev[1].netInvestedUSD, 220);
});

test("Valuación con precio demasiado viejo para la fecha: se considera faltante", () => {
  const ops = [{ id: "a", seq: 1, date: "2026-01-01", type: "buy", assetId: "X", qty: 1, price: 10, currency: "USD_MEP", broker: "IOL" }];
  const v = E.valueAt({ assets, ops, prices: { X: { "2026-01-01": { p: 10 } } }, fx: fxAll }, "2026-01-20", 5);
  assert.deepEqual(v.missing, ["X"]);
});
