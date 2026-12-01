// Etapa 9: unificación de activos (acción de origen + CEDEAR, dos tickers del mismo CEDEAR, versión USD/ARS)
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../src/engine.js");

const fx = { "2026-01-05": { mep: 1000, ccl: 1000 }, "2026-02-05": { mep: 1000, ccl: 1000 } };
const base = () => ({
  assets: {
    KO: { id: "KO", type: "cedear", priceCurrency: "ARS", ratio: 5, underlying: "KO" },
    "KO.E": { id: "KO.E", type: "cedear", priceCurrency: "USD_CABLE" },
    DIS: { id: "DIS", type: "cedear", priceCurrency: "ARS", ratio: 12, underlying: "DIS" },
    DISN: { id: "DISN", type: "cedear", priceCurrency: "USD_MEP", ratio: 12, underlying: "DIS" },
  },
  ops: [
    { id: "a", seq: 1, date: "2026-01-05", type: "buy", assetId: "KO", broker: "Balanz", qty: 50, price: 12000, currency: "ARS", fxMep: 1000 },   // 50 CEDEARs a $12.000 = US$12 c/u = 600
    { id: "b", seq: 2, date: "2026-01-05", type: "buy", assetId: "KO.E", broker: "IOL", qty: 10, price: 60, currency: "USD_MEP" },               // 10 acciones a US$60 = 50 CEDEARs a US$12
    { id: "c", seq: 3, date: "2026-01-05", type: "buy", assetId: "DIS", broker: "IOL", qty: 2, price: 100000, currency: "ARS", fxMep: 1000 },
    { id: "d", seq: 4, date: "2026-02-05", type: "buy", assetId: "DISN", broker: "IOL", qty: 3, price: 100, currency: "USD_MEP" },
  ],
  prices: { KO: { "2026-02-05": { p: 13000 } }, DIS: { "2026-02-05": { p: 110000 } } },
  fx,
});

test("Sin unificar, el motor mantiene dos activos", () => {
  const r = E.compute(base(), { asOf: "2026-02-05" });
  assert.deepEqual(r.positions.map(p => p.assetId).sort(), ["DIS", "DISN", "KO", "KO.E"]);
});

test("Acción de origen + CEDEAR: una sola posición, cantidad en CEDEARs, un solo PPP", () => {
  const s = base(); s.assets["KO.E"].mergeInto = "KO"; s.assets["KO.E"].mergeK = 5;
  const r = E.compute(s, { asOf: "2026-02-05" });
  const ko = r.positions.find(p => p.assetId === "KO");
  assert.ok(!r.positions.find(p => p.assetId === "KO.E"));
  assert.equal(ko.qty, 100);
  assert.ok(Math.abs(ko.costUSD - 1200) < 1e-6);
  assert.ok(Math.abs(ko.ppcUSD - 12) < 1e-9);
  assert.equal(r.errors.length, 0);
});

test("Dos tickers del mismo CEDEAR (k=1): suman cantidades y costos", () => {
  const s = base(); s.assets.DISN.mergeInto = "DIS"; s.assets.DISN.mergeK = 1;
  const r = E.compute(s, { asOf: "2026-02-05" });
  const d = r.positions.find(p => p.assetId === "DIS");
  assert.equal(d.qty, 5);
  assert.ok(Math.abs(d.costUSD - (200 + 300)) < 1e-6);
});

test("Se puede vender en un ticker lo comprado en el otro", () => {
  const s = base(); s.assets["KO.E"].mergeInto = "KO"; s.assets["KO.E"].mergeK = 5;
  s.ops.push({ id: "e", seq: 9, date: "2026-02-05", type: "sell", assetId: "KO", broker: "IOL", qty: 50, price: 13000, currency: "ARS", fxMep: 1000 });
  const r = E.compute(s, { asOf: "2026-02-05" });
  assert.equal(r.errors.length, 0);
  assert.equal(r.positions.find(p => p.assetId === "KO").qty, 50);
});

test("Cadena y círculo: canonId no se cuelga", () => {
  const a = { A: { id: "A", mergeInto: "B" }, B: { id: "B", mergeInto: "A" }, C: { id: "C", mergeInto: "B", mergeK: 2 } };
  assert.ok(["A", "B"].includes(E.canonId(a, "A")));
  assert.equal(E.mergedGroup({ X: { id: "X" }, Y: { id: "Y", mergeInto: "X" }, Z: { id: "Z", mergeInto: "Y" } }, "X").sort().join(), "X,Y,Z");
});

test("Un destino que no existe en el catálogo no rompe nada", () => {
  const s = base(); s.assets.DISN.mergeInto = "NOEXISTE";
  const r = E.compute(s, { asOf: "2026-02-05" });
  assert.ok(r.positions.find(p => p.assetId === "DISN"));
});

test("holdingAt y periodFlows ven la unificación", () => {
  const s = base(); s.assets["KO.E"].mergeInto = "KO"; s.assets["KO.E"].mergeK = 5;
  assert.equal(E.holdingAt(s, "KO.E", "IOL", "2026-02-05").qty, 50);
  const f = E.periodFlows(s, "2026-01-01", "2026-03-01");
  assert.equal(f.buy.n, 4); assert.equal(f.buy.missing, 0); assert.ok(Math.abs(f.buy.usd - (600 + 600 + 200 + 300)) < 1e-6);
});

test("Sugerencias: .E, D/C y mismo subyacente", () => {
  const sug = E.suggestMerges(base().assets, { DIS: 3, DISN: 1 });
  const by = Object.fromEntries(sug.map(x => [x.from, x]));
  assert.equal(by["KO.E"].to, "KO"); assert.equal(by["KO.E"].k, 5); assert.equal(by["KO.E"].needRatio, false);
  assert.equal(by.DISN.to, "DIS"); assert.equal(by.DISN.k, 1);
  const a2 = { AAPL: { id: "AAPL", type: "cedear", ratio: 20 }, AAPLD: { id: "AAPLD", type: "cedear", ratio: 20 } };
  assert.equal(E.suggestMerges(a2)[0].from, "AAPLD");
});

test("Sugerencia sin ratio del CEDEAR pide revisar la equivalencia y ya unificados no se vuelven a sugerir", () => {
  const a = { KO: { id: "KO", type: "cedear" }, "KO.E": { id: "KO.E", type: "cedear" } };
  assert.equal(E.suggestMerges(a)[0].needRatio, true);
  a["KO.E"].mergeInto = "KO";
  assert.equal(E.suggestMerges(a).length, 0);
});

/* ---- historial desde la primera compra ---- */
test("weekFriday: viernes de la semana (sábado y domingo cuentan para el viernes anterior)", () => {
  assert.equal(E.weekFriday("2026-01-05"), "2026-01-09");   // lunes
  assert.equal(E.weekFriday("2026-01-09"), "2026-01-09");   // viernes
  assert.equal(E.weekFriday("2026-01-10"), "2026-01-09");   // sábado
  assert.equal(E.weekFriday("2026-01-11"), "2026-01-09");   // domingo
});

test("historyPlan: viernes desde la primera compra + fechas de operaciones, sin lo que ya hay", () => {
  const s = base();
  s.assets["KO.E"].mergeInto = "KO"; s.assets["KO.E"].mergeK = 5;
  s.prices.KO = { "2026-01-09": { p: 12100 }, "2026-02-05": { p: 13000 } };
  const pl = E.historyPlan(s, "2026-02-13");
  const ko = pl.items.find(i => i.id === "KO");
  assert.ok(!pl.items.find(i => i.id === "KO.E"), "el unificado no se pide aparte");
  assert.equal(ko.from, "2026-01-05");
  // viernes: 9, 16, 23, 30 de enero, 6 y 13 de febrero. El 9/1 ya está; el 6/2 está cubierto por el 5/2 (martes a viernes de esa semana)
  assert.deepEqual(ko.targets, ["2026-01-05", "2026-01-16", "2026-01-23", "2026-01-30", "2026-02-13"]);
  assert.equal(ko.nOps, 1); assert.equal(ko.nWeekly, 4);
  assert.equal(pl.fxFrom, "2026-01-05");
});

test("historyPlan: activo vendido entero pide solo hasta la venta; sin operaciones no hay pedido", () => {
  const s = { assets: { AAA: { id: "AAA", type: "cedear" } }, prices: {}, fx: {}, ops: [
    { id: "1", seq: 1, date: "2026-01-05", type: "buy", assetId: "AAA", broker: "IOL", qty: 1, price: 10, currency: "USD_MEP" },
    { id: "2", seq: 2, date: "2026-01-20", type: "sell", assetId: "AAA", broker: "IOL", qty: 1, price: 12, currency: "USD_MEP" }] };
  const it = E.historyPlan(s, "2026-06-01").items[0];
  assert.equal(it.to, "2026-01-20");
  assert.ok(it.targets.every(d => d <= "2026-01-20"));
  assert.ok(it.targets.includes("2026-01-20") && it.targets.includes("2026-01-05"));
  assert.equal(E.historyPlan({ assets: {}, prices: {}, ops: [] }, "2026-06-01").items.length, 0);
});

test("evolution: arranca en la primera compra y agrega un punto en cada fecha de operación", () => {
  const s = base();
  s.assets["KO.E"].mergeInto = "KO"; s.assets["KO.E"].mergeK = 5;
  s.prices.KO = { "2026-01-05": { p: 12000 }, "2026-01-09": { p: 12100 }, "2026-02-05": { p: 13000 } };
  s.prices.DIS = { "2026-01-05": { p: 100000 }, "2026-01-09": { p: 101000 }, "2026-02-05": { p: 110000 } };
  s.assets.DISN.mergeInto = "DIS"; s.assets.DISN.mergeK = 1;
  const ev = E.evolution(s, "2026-01-01", "2026-02-10");
  assert.deepEqual(ev.map(p => p.date), ["2026-01-05", "2026-01-09", "2026-02-05"]);
  assert.ok(ev.find(p => p.date === "2026-02-05").isOp);
  assert.ok(ev[0].valueUSD > 0 && ev[0].netInvestedUSD > 0);
});

test("evolution: las fechas sin precio de alguna posición quedan listadas como omitidas", () => {
  const s = base();
  s.prices.KO = { "2026-01-05": { p: 12000 }, "2026-02-05": { p: 13000 } };
  s.prices.DIS = { "2026-02-05": { p: 110000 } };       // DIS sin precio el 5/1
  const ev = E.evolution(s, "2026-01-01", "2026-02-10");
  assert.ok(ev.skipped.some(x => x.date === "2026-01-05" && x.missing.includes("DIS")));
});

/* ---- Etapa 11: evolución diaria con benchmarks a igual flujo ---- */
test("evolutionDaily: valor diario, plata puesta y S&P 500 con la misma plata", () => {
  const s = {
    assets: { X: { id: "X", type: "accion_usa", priceCurrency: "USD_MEP" } },
    ops: [
      { id: "a", seq: 1, date: "2026-01-05", type: "buy", assetId: "X", broker: "IOL", qty: 10, price: 10, currency: "USD_MEP" },
      { id: "b", seq: 2, date: "2026-01-07", type: "buy", assetId: "X", broker: "IOL", qty: 10, price: 12, currency: "USD_MEP" },
    ],
    prices: { X: { "2026-01-05": { p: 10 }, "2026-01-06": { p: 11 }, "2026-01-07": { p: 12 }, "2026-01-08": { p: 13 } } },
    fx: { "2026-01-05": { mep: 1000 } },
    bench: { SPY: { "2026-01-05": { p: 100 }, "2026-01-06": { p: 100 }, "2026-01-07": { p: 110 }, "2026-01-08": { p: 110 } },
      ACWI: { "2026-01-05": { p: 50 } }, AGG: { "2026-01-05": { p: 100 } }, GLD: { "2026-01-05": { p: 200 } } },
  };
  const ev = E.evolutionDaily(s, "2026-01-08");
  assert.deepEqual(ev.points.map(p => p.date), ["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08"]);
  const last = ev.points[3];
  assert.equal(last.valueUSD, 260);                  // 20 × 13
  assert.equal(last.investedUSD, 220);               // 100 + 120
  // SPY: 100/100 = 1 unidad; 120/110 = 1,0909 unidades → 2,0909 × 110 = 230
  assert.ok(Math.abs(last.spyUSD - 230) < 1e-9);
  // TWR: 10→11 (+10%), día 3: (240−120)/110 = 1,0909, día 4: 260/240 → índice 1,1 × 1,0909 × 1,0833 = 1,3
  assert.ok(Math.abs(last.twr - 1.3) < 1e-9);
  const st = E.evolutionStats(ev.points, s.bench, "2026-01-05", "2026-01-08");
  assert.ok(Math.abs(st.twr - 0.3) < 1e-9);
  assert.ok(Math.abs(st.gainUSD - (260 - 100 - 120)) < 1e-9);
});

test("evolutionDaily: un activo sin cierre no borra el día: usa el último precio o el costo y lo informa", () => {
  const s = {
    assets: { X: { id: "X", type: "accion_usa", priceCurrency: "USD_MEP" }, Y: { id: "Y", type: "accion_usa", priceCurrency: "USD_MEP" } },
    ops: [
      { id: "a", seq: 1, date: "2026-01-05", type: "buy", assetId: "X", broker: "IOL", qty: 1, price: 10, currency: "USD_MEP" },
      { id: "b", seq: 2, date: "2026-01-05", type: "buy", assetId: "Y", broker: "IOL", qty: 1, price: 50, currency: "USD_MEP" },
    ],
    prices: { X: { "2026-01-05": { p: 10 }, "2026-01-30": { p: 12 } } },
    fx: { "2026-01-05": { mep: 1000 }, "2026-01-30": { mep: 1000 } }, bench: {},
  };
  const ev = E.evolutionDaily(s, "2026-01-30");
  const last = ev.points[ev.points.length - 1];
  assert.equal(last.valueUSD, 12 + 50);             // Y al costo
  assert.ok(ev.skipped.some(x => x.missing.includes("Y")));
  assert.equal(last.spyUSD, null);
});
