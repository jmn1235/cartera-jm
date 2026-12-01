// Etapa 6: techos del IPS, simulador "qué pasa si" y reporte anual (casos calculados a mano).
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../src/engine.js");
const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `esperado ${b}, obtenido ${a}`);

const H = [
  { id: "NVDA", valueUSD: 45000, costUSD: 30000, lynch: "Alto crecimiento", block: "Acciones-Desarrolladas", type: "cedear" },
  { id: "KO", valueUSD: 10000, costUSD: 9000, lynch: "Estables", block: "Acciones-Desarrolladas", type: "cedear" },
  { id: "GGAL", valueUSD: 5000, costUSD: 6000, lynch: "Cíclicas", block: "Acciones-EM-Argentina", type: "accion_ar" },
  { id: "GD35D", valueUSD: 20000, costUSD: 18000, type: "bono" },                       // sin bloque: cuenta como Bonos por tipo
  { id: "GLD", valueUSD: 9000, costUSD: 8000, lynch: "", block: "Oro / activos reales", type: "cedear_etf" },
  { id: "YPFD", valueUSD: 1000, lynch: "Estables", block: "Acciones-EM-Argentina", type: "accion_ar" }, // sin techo en el IPS
  { id: "MELI", valueUSD: 0, lynch: "", block: "Acciones-Desarrolladas", type: "cedear" }, // sin categoría
  { id: "VIST", valueUSD: null, lynch: "Cíclicas", block: "Acciones-Desarrolladas", type: "cedear" } // sin precio
];
const row = (r, key) => r.rows.find((x) => x.key === key);

test("Techos del IPS: pesos sobre la cartera total, estados y clasificación", () => {
  const r = E.ipsCheck(H, 10000);
  close(r.totalUSD, 100000);
  close(row(r, "des-alto").weight, 0.45); assert.equal(row(r, "des-alto").status, "excedido"); close(row(r, "des-alto").roomUSD, -5000);
  close(row(r, "des-estables").weight, 0.10); assert.equal(row(r, "des-estables").status, "ok");
  close(row(r, "bonos").weight, 0.20); assert.equal(row(r, "bonos").status, "ok");
  close(row(r, "cash").weight, 0.10); assert.equal(row(r, "cash").status, "ok"); // 10% es el 83% del techo de 12%
  close(row(r, "oro").weight, 0.09); assert.equal(row(r, "oro").status, "excedido");
  close(row(r, "ar-ciclicas").weight, 0.05);
  assert.deepEqual(r.unclassified, ["MELI"]); assert.deepEqual(r.noCeiling.map((x) => x.id), ["YPFD"]); assert.deepEqual(r.unpriced, ["VIST"]);
  assert.deepEqual(r.exceeded.map((x) => x.key).sort(), ["des-alto", "oro"]);
  assert.equal(E.IPS_CEILINGS.length, 13);
});
test("Cerca del techo: desde el 90% del máximo", () => {
  const r = E.ipsCheck([{ id: "B", valueUSD: 23, type: "bono" }, { id: "X", valueUSD: 77, lynch: "Estables", block: "Acciones-EM-Argentina" }], 0);
  assert.equal(row(r, "bonos").status, "cerca"); assert.equal(r.near.length, 1);
});
test("Efectivo negativo cuenta como cero (igual que los pesos de Cartera)", () => {
  const r = E.ipsCheck([{ id: "A", valueUSD: 100, lynch: "Estables", block: "Acciones-Desarrolladas" }], -50);
  close(r.totalUSD, 100); close(row(r, "des-estables").weight, 1);
});
test("Simulador: vender con resultado estimado, comprar con el efectivo y con aporte, activo nuevo", () => {
  const s = E.simulateMoves(H, 10000, [
    { kind: "sell", id: "NVDA", usd: 9000 },                                   // costo proporcional 30000·9000/45000 = 6000 → +3000
    { kind: "buy", id: "KO", usd: 5000, funding: "cash" },
    { kind: "buy", id: "PG", usd: 4000, funding: "aporte", lynch: "Estables", block: "Acciones-Desarrolladas" }
  ]);
  close(s.realizedUSD, 3000); close(s.cashUSD, 10000 + 9000 - 5000);
  const r = E.ipsCheck(s.holdings, s.cashUSD);
  close(r.totalUSD, 104000);                                                    // el aporte suma capital
  close(row(r, "des-alto").weight, 36000 / 104000); assert.equal(row(r, "des-alto").status, "ok");
  close(row(r, "des-estables").weight, 19000 / 104000);
  assert.deepEqual(s.notes, []);
});
test("Simulador: variación de precio de un bloque y de un activo; venta mayor a la tenencia; efectivo negativo", () => {
  const s = E.simulateMoves(H, 1000, [{ kind: "var", id: "bloque:Acciones-Desarrolladas", pct: -0.3 }, { kind: "var", id: "GD35D", pct: 0.1 }, { kind: "sell", id: "GGAL", usd: 9000 }, { kind: "buy", id: "KO", usd: 20000 }]);
  const g = (id) => s.holdings.find((h) => h.id === id);
  close(g("NVDA").valueUSD, 31500); close(g("KO").valueUSD, 7000 + 20000); close(g("GD35D").valueUSD, 22000); assert.equal(g("GGAL"), undefined);
  close(s.realizedUSD, 5000 - 6000);
  assert.ok(s.notes.some((n) => /se vende el total/.test(n)) && s.notes.some((n) => /efectivo queda negativo/.test(n)));
});

// Reporte anual
const st = {
  assets: { NVDA: { id: "NVDA", type: "cedear", priceCurrency: "ARS" }, GD35D: { id: "GD35D", type: "bono", priceCurrency: "USD_MEP" } },
  prices: { NVDA: { "2025-12-30": { p: 16000 } }, GD35D: { "2025-12-30": { p: 70 } } },
  fx: { "2025-03-01": { mep: 1200 }, "2025-06-02": { mep: 1250 }, "2025-07-09": { mep: 1300 }, "2025-12-30": { mep: 1500, ccl: 1520 } },
  ops: [
    { id: "b1", date: "2025-03-01", type: "buy", assetId: "NVDA", broker: "IOL", qty: 20, price: 12000, currency: "ARS", fxMep: 1200, fees: 0 },
    { id: "b2", date: "2025-03-01", type: "buy", assetId: "GD35D", broker: "Balanz", qty: 1000, price: 60, currency: "USD_MEP", fees: 0 },
    { id: "s1", date: "2025-06-02", type: "sell", assetId: "NVDA", broker: "IOL", qty: 5, price: 15000, currency: "ARS", fxMep: 1250, fees: 75 },
    { id: "c1", date: "2025-07-09", type: "coupon", assetId: "GD35D", broker: "Balanz", amount: 20, fees: 0, currency: "USD_MEP" },
    { id: "f1", date: "2025-08-01", type: "fee", broker: "IOL", amount: 500, currency: "ARS", fxMep: 1300 },
    { id: "x1", date: "2026-01-05", type: "sell", assetId: "NVDA", broker: "IOL", qty: 1, price: 17000, currency: "ARS", fxMep: 1500 }
  ]
};
test("Reporte anual: tenencias al 31/12 con precio y valor, por broker", () => {
  const r = E.annualReport(st, 2025);
  const nv = r.holdings.find((h) => h.assetId === "NVDA"), gd = r.holdings.find((h) => h.assetId === "GD35D");
  assert.equal(nv.qty, 15); close(nv.valueNative, 15 * 16000); close(nv.valueARS, 240000); close(nv.valueUSD, 240000 / 1500);
  assert.equal(gd.broker, "Balanz"); close(gd.valueNative, 1000 * 70 * 0.01); assert.equal(gd.valueARS, null); close(gd.valueUSD, 700);
  assert.equal(r.mep31.mep, 1500);
});
test("Reporte anual: venta con costo por PPP en USD y en pesos históricos; la venta de 2026 no entra", () => {
  const r = E.annualReport(st, 2025);
  assert.equal(r.realizations.length, 1);
  const v = r.realizations[0];
  close(v.proceedsARS, 5 * 15000 - 75); close(v.costARS, 5 * 12000); close(v.resultARS, 74925 - 60000);
  close(v.proceedsUSD, 74925 / 1250); close(v.costUSD, 60000 / 1200); close(v.resultUSD, 74925 / 1250 - 50);
});
test("Reporte anual: renta en dólares pasada a pesos con el MEP de su fecha; gastos del año", () => {
  const r = E.annualReport(st, 2025);
  assert.equal(r.income.length, 1); close(r.income[0].netUSD, 20); close(r.income[0].netARS, 20 * 1300); assert.equal(r.totals.incomeARSincomplete, false);
  close(r.fees.ARS, 575); close(r.fees.usd, 75 / 1250 + 500 / 1300);
});
