// Etapa 14: precio del activo de origen, cambios de ratio, datos malos de un día y rendimiento "como Balanz".
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../src/engine.js");
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `esperado ${b}, obtenido ${a}`);
const ser = (o) => { const r = {}; Object.keys(o).forEach((d) => { r[d] = { p: o[d] }; }); return r; };

test("Datos malos: un día que se va y vuelve se descarta; dos días seguidos también", () => {
  // 3-ago-2023 en data912: GGAL 898,8 → 497,25 → 943,45
  assert.deepEqual(E.spikeDates(ser({ "2023-08-02": 898.8, "2023-08-03": 497.25, "2023-08-04": 943.45, "2023-08-07": 950 })), ["2023-08-03"]);
  // NFLX 27/28/29/30-nov-2023: 8480 → 24865 → 24341 → 8182
  assert.deepEqual(E.spikeDates(ser({ "2023-11-27": 8480.33, "2023-11-28": 24865, "2023-11-29": 24341, "2023-11-30": 8182.33, "2023-12-01": 8200 })), ["2023-11-28", "2023-11-29"]);
});
test("Datos malos: un cambio de ratio o una caída real que no vuelve no se descartan", () => {
  assert.deepEqual(E.spikeDates(ser({ "2025-11-13": 35100, "2025-11-14": 35060, "2025-11-17": 3400, "2025-11-18": 3420, "2025-11-19": 3390 })), []);
  assert.deepEqual(E.spikeDates(ser({ "2024-01-01": 100, "2024-01-02": 75, "2024-01-03": 74, "2024-01-04": 76 })), []);
  // sube 25 % y vuelve a medias (no coincide con el vecino anterior ±10 %): se queda
  assert.deepEqual(E.spikeDates(ser({ "2024-01-01": 100, "2024-01-02": 125, "2024-01-03": 115 })), []);
});

test("Cambio de ratio: los cierres anteriores llevan k y la variación compara precios equivalentes", () => {
  const raw = ser({ "2024-11-15": 30000, "2025-11-14": 35060, "2025-11-17": 3400, "2025-11-24": 3500 });
  raw["2025-11-14"].manual = false;
  const c = E.cleanSeries(raw, [["2025-11-17", 10]]);
  assert.equal(c.series["2025-11-14"].k, 10); assert.equal(c.series["2024-11-15"].k, 10);
  assert.equal(c.series["2025-11-17"].k, undefined);
  const st = { assets: { NFLX: { id: "NFLX", type: "cedear", priceCurrency: "ARS" } }, prices: { NFLX: c.series }, fx: { "2024-11-15": { mep: 1000, ccl: 1050 }, "2025-11-14": { mep: 1400, ccl: 1450 }, "2025-11-24": { mep: 1400, ccl: 1450 } } };
  const v = E.variation(st.prices.NFLX, st.assets.NFLX, st.fx, "2025-11-14", "2025-11-24");
  close(v.pct, (3500 / 1400) / (35060 / 10 / 1400) - 1); // −0,17 %, no −90 %
  // un precio cargado a mano con su propio k no se pisa
  const m = E.cleanSeries({ "2025-01-02": { p: 10, k: 3 }, "2025-12-01": { p: 1 } }, [["2025-11-17", 10]]);
  assert.equal(m.series["2025-01-02"].k, 3);
  close(E.ratioFactorAt([["2024-01-24", 3], ["2025-11-17", 10]], "2023-12-01"), 30);
  close(E.ratioFactorAt([["2024-01-24", 3], ["2025-11-17", 10]], "2024-06-01"), 10);
  close(E.ratioFactorAt([["2024-01-24", 3]], "2024-01-24"), 1);
});

const base = () => ({
  assets: {
    BRKB: { id: "BRKB", type: "cedear", priceCurrency: "ARS", ratio: 22, underlying: "BRK-B" },
    AAPL: { id: "AAPL", type: "cedear", priceCurrency: "ARS", ratio: 20 },
    NOR: { id: "NOR", type: "cedear", priceCurrency: "ARS" },
    GGAL: { id: "GGAL", type: "accion_ar", priceCurrency: "ARS" },
    "KO.E": { id: "KO.E", type: "accion_usa", priceCurrency: "USD_CABLE" }
  },
  prices: {
    BRKB: ser({ "2026-11-26": 44000, "2026-12-03": 45640 }),
    AAPL: ser({ "2026-11-26": 18000, "2026-12-03": 18900 }),
    NOR: ser({ "2026-11-26": 1000, "2026-12-03": 1100 }),
    GGAL: ser({ "2026-11-26": 6000, "2026-12-03": 6300 }),
    "KO.E": ser({ "2026-11-26": 70, "2026-12-03": 71.4 })
  },
  origin: { BRKB: { sym: "BRK-B", series: { "2026-11-26": 500, "2026-12-03": 510 } } },
  fx: { "2026-11-26": { mep: 1600, ccl: 1700 }, "2026-12-03": { mep: 1662.3, ccl: 1750.6 } },
  ops: []
});

test("Vista de precio: CEDEAR con origen usa el precio de EE.UU.; sin origen, CEDEAR × ratio ÷ CCL", () => {
  const st = base();
  const b = E.viewSeries(st, "BRKB");
  assert.equal(b.kind, "origen"); assert.equal(b.sym, "BRK-B"); assert.equal(b.series["2026-12-03"].p, 510);
  const a = E.viewSeries(st, "AAPL");
  assert.equal(a.kind, "calc"); close(a.series["2026-12-03"].p, 18900 * 20 / 1750.6);
  assert.equal(E.viewSeries(st, "NOR").kind, "mep"); // sin ratio: dólar MEP
  const g = E.viewSeries(st, "GGAL"); assert.equal(g.kind, "mep"); close(g.series["2026-12-03"].p, 6300 / 1662.3);
  const k = E.viewSeries(st, "KO.E"); assert.equal(k.kind, "usd"); assert.equal(k.series["2026-12-03"].p, 71.4);
});
test("Variaciones con la vista: % del activo de origen; el precio propio sigue en `now`", () => {
  const st = base();
  const v = E.variationView(st, "BRKB", "2026-11-26", "2026-12-03");
  close(v.pct, 510 / 500 - 1); assert.equal(v.kind, "origen");
  const a = E.variationView(st, "AAPL", "2026-11-26", "2026-12-03");
  close(a.pct, (18900 / 1750.6) / (18000 / 1700) - 1);
  const rows = E.variations(st, ["BRKB", "GGAL"], "2026-12-03").rows;
  assert.equal(rows[0].kind, "origen"); assert.equal(rows[0].now.p, 45640); assert.equal(rows[0].viewNow.p, 510);
  close(rows[1].v.w1.pct, (6300 / 1662.3) / (6000 / 1600) - 1);
  const ch = E.viewChangeSince(st, "BRKB", "2026-11-26", "2026-12-08");
  close(ch.pct, 0.02); assert.equal(ch.from.date, "2026-11-26");
  // la variación en MEP del CEDEAR (para "cuánto ganaste") sigue disponible
  close(E.priceChangeSince(st, "BRKB", "2026-11-26", "2026-12-08").pct, (45640 / 1662.3) / (44000 / 1600) - 1);
});
test("Compras en el gráfico del activo: el precio de la operación pasado a la vista", () => {
  const st = base();
  // relativa al cierre del CEDEAR ese día (45.640) y llevada al precio de BRK-B (510)
  close(E.opViewPrice(st, { assetId: "BRKB", date: "2026-12-03", type: "buy", qty: 10, price: 45000, currency: "ARS", fxMep: 1660, fxCcl: 1750 }), 45000 / 45640 * 510);
  close(E.opViewPrice(st, { assetId: "BRKB", date: "2026-12-03", type: "buy", qty: 10, price: 27.3, currency: "USD_MEP", fxMep: 1660, fxCcl: 1750 }), 27.3 / (45640 / 1662.3) * 510);
  // sin ratio cargado igual se marca (BABA, GLD): el ratio no hace falta con este método
  delete st.assets.BRKB.ratio;
  close(E.opViewPrice(st, { assetId: "BRKB", date: "2026-11-26", type: "buy", qty: 10, price: 44500, currency: "ARS", fxMep: 1600 }), 44500 / 44000 * 500);
  st.assets.BRKB.ratio = 22;
  // antes de un cambio de ratio, la operación se convierte con el ratio de ese momento
  st.adj = { BRKB: [["2026-06-01", 2]] };
  close(E.opViewPrice(st, { assetId: "BRKB", date: "2026-05-02", type: "buy", qty: 1, price: 45000, currency: "ARS", fxMep: 1660, fxCcl: 1750 }), 45000 * 11 / 1750);
  close(E.opViewPrice(st, { assetId: "GGAL", date: "2026-12-03", type: "buy", qty: 1, price: 6300, currency: "ARS", fxMep: 1662.3 }), 6300 / 1662.3);
});

test("Días promedio de tenencia: cada compra pesa por su monto; vender no cambia el promedio; reabrir arranca de cero", () => {
  const st = {
    assets: { X: { id: "X", type: "cedear", priceCurrency: "USD_MEP" } }, prices: {}, fx: {},
    ops: [
      { id: "1", date: "2026-05-13", type: "buy", assetId: "X", qty: 10, price: 20, currency: "USD_MEP", fees: 0 },
      { id: "2", date: "2026-09-10", type: "buy", assetId: "X", qty: 30, price: 25, currency: "USD_MEP", fees: 0 },
      { id: "3", date: "2026-10-01", type: "sell", assetId: "X", qty: 5, price: 26, currency: "USD_MEP", fees: 0 }
    ]
  };
  const h = E.holdingDays(st, "X", "2026-12-03");
  // 200 US$ hace 204 días y 750 US$ hace 84 días
  close(h.days, (200 * 204 + 750 * 84) / 950); assert.equal(h.first, "2026-05-13");
  st.ops.push({ id: "4", date: "2026-11-01", type: "sell", assetId: "X", qty: 35, price: 26, currency: "USD_MEP" }, { id: "5", date: "2026-11-20", type: "buy", assetId: "X", qty: 4, price: 27, currency: "USD_MEP" });
  const h2 = E.holdingDays(st, "X", "2026-12-03"); close(h2.days, 13); assert.equal(h2.lots, 1);
  assert.equal(E.holdingDays({ assets: st.assets, ops: [] }, "X", "2026-12-03"), null);
});
test("Rendimiento simple anualizado (como Balanz): 10 % en 100 días promedio = 36,5 % anual", () => {
  const r = E.simpleAnnual(1100, 1000, 100);
  close(r.ret, 0.1); close(r.tna, 0.365);
  assert.equal(E.simpleAnnual(100, 0, 10), null);
});
test("Cambio de ratio cargado como operación (YPFD 9:1): la vista ajusta los cierres anteriores", () => {
  const st = {
    assets: { YPFD: { id: "YPFD", type: "accion_ar", priceCurrency: "ARS" } },
    prices: { YPFD: ser({ "2026-07-31": 83000, "2026-08-03": 8105, "2026-08-10": 8300 }) },
    fx: { "2026-07-31": { mep: 1300 }, "2026-08-03": { mep: 1300 }, "2026-08-10": { mep: 1300 } },
    ops: [{ id: "s", date: "2026-08-03", type: "split", assetId: "YPFD", factor: 10, broker: "IOL" }]
  };
  const v = E.variationView(st, "YPFD", "2026-07-31", "2026-08-10");
  close(v.pct, 8300 / 8300 - 1); // 83000 ÷ 10 = 8300 → 0 %, no −90 %
  // si el paquete de precios ya trae el ajuste, no se aplica dos veces
  st.adj = { YPFD: [["2026-08-03", 10]] }; st.prices = { YPFD: E.cleanSeries(st.prices.YPFD, st.adj.YPFD).series };
  close(E.variationView(st, "YPFD", "2026-07-31", "2026-08-10").pct, 0);
});

test("Compras en el gráfico con cambio de ratio cargado (YPFD 9:1): la marca queda sobre la curva ajustada", () => {
  const st = {
    assets: { YPFD: { id: "YPFD", type: "accion_ar", priceCurrency: "ARS" } },
    prices: { YPFD: ser({ "2025-06-11": 35000, "2026-07-31": 83000, "2026-08-03": 8105, "2026-08-10": 8300 }) },
    fx: { "2025-06-11": { mep: 1200 }, "2026-07-31": { mep: 1300 }, "2026-08-03": { mep: 1300 }, "2026-08-10": { mep: 1300 } },
    ops: [{ id: "s", date: "2026-08-03", type: "split", assetId: "YPFD", factor: 10, broker: "IOL" }]
  };
  const m = E.opViewPrice(st, { assetId: "YPFD", date: "2025-06-11", type: "buy", qty: 10, price: 35500, currency: "ARS", fxMep: 1200 });
  close(m, 35500 / 35000 * (35000 / 10 / 1200)); // ≈ US$ 2,96, no US$ 29,6
  close(E.viewSeries(st, "YPFD").series["2025-06-11"].p, 35000 / 10 / 1200);
});
