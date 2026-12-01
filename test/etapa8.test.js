// Etapa 8: importador (comisión en pesos sobre operaciones en dólares, ticker de origen, ids consistentes) y migración de ids largos.
const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("../src/importer.js");
const Store = require("../src/store.js");

const H = ["Fecha", "Operación", "Símbolo", "Cantidad", "Precio", "Importe", "Comisión", "Moneda"];
const map = I.guessColumns(H);
const fx = { "2026-03-10": { mep: 1400, ccl: 1450 } };

test("Comisión en pesos sobre una compra en dólares: se pasa a dólares con el MEP de la fecha", () => {
  const r = I.buildOps([["10/03/2026", "Compra", "AAPL", 10, 200, 2000, 14000, "USD"]], map, { fx });
  assert.equal(r[0].errors.length, 0);
  assert.equal(r[0].op.currency, "USD_MEP");
  assert.equal(r[0].op.fees, 10);           // 14000 / 1400
  assert.equal(r[0].op.feeArs, 14000); assert.equal(r[0].op.feeFx, 1400);
  assert.match(r[0].warnings.join(" "), /Comisión de \$ 14\.000 pasada a US\$ 10/);
});

test("Comisión en dólares ('misma moneda') no se convierte", () => {
  const r = I.buildOps([["10/03/2026", "Compra", "AAPL", 10, 200, 2000, 10, "USD"]], map, { fx, feeMode: "same" });
  assert.equal(r[0].op.fees, 10); assert.equal(r[0].op.feeArs, undefined);
});

test("Operaciones en pesos: la comisión queda en pesos", () => {
  const r = I.buildOps([["10/03/2026", "Compra", "AAPL", 10, 28000, 280000, 1400, "ARS"]], map, { fx });
  assert.equal(r[0].op.fees, 1400); assert.equal(r[0].op.feeArs, undefined);
});

test("Sin dólar de esa fecha, avisa con la frase que dispara la búsqueda del dólar", () => {
  const r = I.buildOps([["11/05/2026", "Compra", "AAPL", 10, 200, 2000, 14000, "USD"]], map, { fx });
  assert.match(r[0].errors.join(" "), /Falta el dólar MEP del 11\/05\/2026/);
});

test("Operación en dólar cable: la comisión se pasa con el CCL", () => {
  const r = I.buildOps([["10/03/2026", "Compra", "AAPL", 10, 200, 2000, 14500, "Cable"]], map, { fx });
  assert.equal(r[0].op.fees, 10); assert.equal(r[0].op.feeFx, 1450);
});

test("Precio calculado desde el importe usa la comisión ya convertida", () => {
  const r = I.buildOps([["10/03/2026", "Compra", "AAPL", 10, "", 2010, 14000, "USD"]], map, { fx });
  assert.equal(r[0].op.price, 200);
});

test("Ticker de origen: un ticker común se respeta; una descripción se resuelve", () => {
  assert.equal(I.suggestSymbol("AAPL").id, "AAPL");
  assert.equal(I.suggestSymbol("AL30D").id, "AL30D");
  const a = I.suggestSymbol("CEDEAR APPLE INC.");
  assert.equal(a.id, "AAPL"); assert.equal(a.name, "CEDEAR Apple Inc."); assert.ok(a.desc);
  const v = I.suggestSymbol("CEDEAR VISTA ENERGY S.A.B. DE C.V. (ADS)");
  assert.equal(v.id, "VIST");
  const g = I.suggestSymbol("CEDEARVANECKGOLDMINERSETF/USA");
  assert.equal(g.id, "GDX");
  const n = I.suggestSymbol("CEDEAR EMPRESA DESCONOCIDA S.A.");
  assert.equal(n.id, ""); assert.equal(n.name, "CEDEAR Empresa Desconocida S.A.");
});

test("Una fila cuyo ticker no se pudo deducir no se importa y lo dice", () => {
  const r = I.buildOps([["10/03/2026", "Compra", "CEDEAR EMPRESA DESCONOCIDA", 10, 200, 2000, 0, "USD"]], map,
    { fx, resolveSymbol: (raw) => { const g = I.suggestSymbol(raw); return { id: g.id, name: g.name, key: I.cleanId(raw) }; } });
  assert.match(r[0].errors.join(" "), /Falta el ticker de origen/);
  assert.equal(r[0].op.assetId, undefined);
});

test("El id de la operación es exactamente el que guarda la base (nunca 'no existe')", () => {
  const raw = "CEDEARVANECKGOLDMINERSETF/USA (ADS)";
  const idOp = I.cleanId(raw);
  const db = { sets: {}, doc(p) { return { set: (d) => { db.sets[p] = d; return Promise.resolve(); }, get: () => Promise.resolve({ exists: false }) }; } };
  const st = new Store(); st.db = db;
  return st.saveAsset({ id: idOp, type: "cedear" }).then((saved) => { assert.equal(saved, idOp); assert.ok(db.sets["assets/" + idOp]); });
});

// ---- migración ----
function fakeStore(seed) {
  const docs = JSON.parse(JSON.stringify(seed.docs));
  const db = { doc(p) { return {
    set: (d) => { docs[p] = JSON.parse(JSON.stringify(d)); return Promise.resolve(); },
    update: (d) => { docs[p] = Object.assign({}, docs[p], d); return Promise.resolve(); },
    delete: () => { delete docs[p]; return Promise.resolve(); },
    get: () => Promise.resolve({ exists: !!docs[p], data: () => docs[p] }) }; } };
  const st = new Store(); st.db = db; st.state = Object.assign(st.state, seed.state);
  return { st, docs };
}

test("Migración: renombra activo, operaciones, precios y tesis; fusiona si el ticker ya existe", async () => {
  const old = "CEDEARAPPLEINC.";
  const { st, docs } = fakeStore({
    docs: { ["assets/" + old]: { ticker: old, type: "cedear", priceCurrency: "ARS" }, "assets/AAPL": { ticker: "AAPL", type: "cedear", priceCurrency: "ARS", name: "" },
      "ops/o1": { assetId: old, type: "buy", qty: 1 }, "ops/o2": { assetId: "CEDEAR APPLE INC./X", type: "buy", qty: 2 },
      ["prices/" + old]: { series: { "2026-01-02": { p: 10 } } }, "prices/AAPL": { series: { "2026-01-03": { p: 11 } } },
      "theses/t1": { assetId: old } },
    state: { assets: { [old]: { ticker: old, type: "cedear", priceCurrency: "ARS" }, AAPL: { ticker: "AAPL", type: "cedear", priceCurrency: "ARS" } },
      ops: [{ id: "o1", assetId: old, type: "buy", qty: 1 }, { id: "o2", assetId: "CEDEAR APPLE INC./X", type: "buy", qty: 2 }],
      prices: { [old]: { "2026-01-02": { p: 10 } }, AAPL: { "2026-01-03": { p: 11 } } }, theses: { t1: { id: "t1", assetId: old } }, reviews: {} }
  });
  const ids = [old, "CEDEAR APPLE INC./X"];
  assert.deepEqual(st.renameImpact(ids), { ops: 2, prices: 1, theses: 1, reviews: 0 });
  await st.renameAsset(ids, "aapl", "CEDEAR Apple Inc.");
  assert.equal(docs["assets/AAPL"].name, "CEDEAR Apple Inc.");
  assert.equal(docs["assets/" + old], undefined);
  assert.equal(docs["ops/o1"].assetId, "AAPL"); assert.equal(docs["ops/o2"].assetId, "AAPL");
  assert.deepEqual(Object.keys(docs["prices/AAPL"].series).sort(), ["2026-01-02", "2026-01-03"]);
  assert.equal(docs["prices/" + old], undefined);
  assert.equal(docs["theses/t1"].assetId, "AAPL");
});

test("Migración: ticker igual al actual o vacío se rechaza", async () => {
  const { st } = fakeStore({ docs: {}, state: { assets: { AAPL: {} }, ops: [], prices: {}, theses: {}, reviews: {} } });
  await assert.rejects(st.renameAsset(["AAPL"], "AAPL", ""), (e) => /igual/.test(e.message));
  await assert.rejects(st.renameAsset(["X"], "", ""), (e) => /Falta/.test(e.message));
});

// ---- Ticker y Símbolo como dos columnas (Balanz) ----
const H2 = ["Fecha", "Operación", "Ticker", "Símbolo", "Cantidad", "Precio", "Importe", "Comisión", "Moneda"];
test("Con columnas Ticker y Símbolo: Ticker es el activo y Símbolo el nombre", () => {
  const m = I.guessColumns(H2);
  assert.equal(m.ticker, 2); assert.equal(m.desc, 3);
  const rows = [["31/07/2025", "Compra", "RIO", "CEDEAR RIO TINTO PLC", 58, 7.42, 430.36, 4105.17, "USD"]];
  const sy = {};
  const r = I.buildOps(rows, m, { fx: { "2025-07-31": { mep: 1500, ccl: 1520 } }, resolveSymbol: (raw, d) => { sy.raw = raw; sy.d = d; return { id: I.cleanId(raw), name: I.titleName(d), key: I.cleanId(raw) }; } });
  assert.equal(r[0].op.assetId, "RIO"); assert.equal(sy.d, "CEDEAR RIO TINTO PLC");
  assert.ok(Math.abs(r[0].op.fees - 4105.17 / 1500) < 1e-6, "la comisión en pesos pasa a ~US$ 2,74, no a US$ 4.105");
});

test("Si el nombre de la columna engaña (Ticker con descripciones, Símbolo con tickers), mira los datos y las intercambia", () => {
  const m = { ticker: 2, desc: 3 };
  const data = [["x", "y", "CEDEAR RIO TINTO PLC", "RIO"], ["x", "y", "CEDEAR APPLE INC.", "AAPL"], ["x", "y", "CEDEAR SONY", "SONY"]];
  const p = I.pickTickerColumns(data, m);
  assert.equal(p.ticker, 3); assert.equal(p.desc, 2);
  assert.deepEqual(I.pickTickerColumns([["x", "y", "RIO", "CEDEAR RIO TINTO PLC"]], m), m);
});

test("Fila con la descripción en la columna ticker y el ticker en la otra: se usa el ticker de verdad", () => {
  const m = I.guessColumns(H2);
  const r = I.buildOps([["31/07/2025", "Compra", "CEDEAR RIO TINTO PLC", "RIO", 58, 7.42, 430.36, 0, "USD"]], m, { fx: {} });
  assert.equal(r[0].op.assetId, "RIO");
});

// ---- borrar todas las operaciones ----
test("Borrar todas las operaciones: borra solo operaciones; con la opción, también activos con nombre largo y sus precios", async () => {
  const { st, docs } = fakeStore({
    docs: { "ops/a": { assetId: "AAPL" }, "ops/b": { assetId: "CEDEARRIOTINTOPLC" }, "assets/AAPL": { ticker: "AAPL" }, "assets/CEDEARRIOTINTOPLC": { ticker: "CEDEARRIOTINTOPLC" },
      "prices/CEDEARRIOTINTOPLC": { series: {} }, "prices/AAPL": { series: {} } },
    state: { assets: { AAPL: {}, CEDEARRIOTINTOPLC: {} }, ops: [{ id: "a", assetId: "AAPL" }, { id: "b", assetId: "CEDEARRIOTINTOPLC" }], prices: { AAPL: {}, CEDEARRIOTINTOPLC: {} }, theses: {}, reviews: {} }
  });
  const prog = [];
  const r = await st.deleteAllOps((n, t) => prog.push(n + "/" + t), false);
  assert.deepEqual(r, { ops: 2, assets: 0 });
  assert.ok(!docs["ops/a"] && !docs["ops/b"] && docs["assets/AAPL"] && docs["assets/CEDEARRIOTINTOPLC"]);
  assert.deepEqual(prog, ["2/2"]);
  docs["ops/c"] = {}; st.state.ops = [{ id: "c" }];
  const r2 = await st.deleteAllOps(null, true);
  assert.deepEqual(r2, { ops: 1, assets: 1 });
  assert.ok(docs["assets/AAPL"] && !docs["assets/CEDEARRIOTINTOPLC"] && !docs["prices/CEDEARRIOTINTOPLC"] && docs["prices/AAPL"]);
});

// ---- bono cotizado por 1 nominal (GD35 de Balanz) y efectivo ----
const E = require("../src/engine.js");
test("GD35: el extracto cotiza por 1 nominal; el total tiene que dar el importe del extracto", () => {
  const H3 = ["Fecha", "Operación", "Ticker", "Cantidad", "Precio", "Importe", "Comisión", "Moneda"];
  const m = I.guessColumns(H3);
  const fx3 = { "2026-07-23": { mep: 1519.12, ccl: 1585.84 } };
  const rows = [["23/07/2026", "Compra", "GD35", 1669, 1250.5, 2097572.42, 10435.42, "ARS"]];
  const r = I.buildOps(rows, m, { fx: fx3, priceFactor: () => 0.01 });
  assert.equal(r[0].errors.length, 0);
  assert.equal(r[0].op.price, 125050);
  assert.match(r[0].warnings.join(" "), /por 1 nominal/);
  const calc = E.compute({ assets: { GD35: { type: "bono", priceCurrency: "ARS" } }, ops: [Object.assign({ id: "x", seq: 1 }, r[0].op, { broker: "Balanz" })], prices: {}, fx: fx3, settings: { trackCash: false } }, { asOf: "2026-07-23" });
  const cost = (calc.byAsset.GD35 || calc.positions[0]).costUSD * 1519.12;
  assert.ok(Math.abs(cost - 2097572.42) < 100, "costo ≈ total real " + cost);
});

test("Un precio normal (por 100 nominales) con importe coherente no se toca", () => {
  const m = I.guessColumns(["Fecha", "Operación", "Ticker", "Cantidad", "Precio", "Importe", "Comisión", "Moneda"]);
  const r = I.buildOps([["23/07/2026", "Compra", "GD35", 1000, 12500, 125000, 0, "ARS"]], m, { fx: { "2026-07-23": { mep: 1500, ccl: 1550 } }, priceFactor: () => 0.01 });
  assert.equal(r[0].op.price, 12500); assert.equal(r[0].warnings.length, 0);
});

test("El total siempre tiene que coincidir con la planilla: si el precio no lo da, se recalcula desde el total", () => {
  const m = I.guessColumns(["Fecha", "Operación", "Ticker", "Cantidad", "Precio", "Importe", "Comisión", "Moneda"]);
  const r = I.buildOps([["23/07/2026", "Compra", "AAPL", 10, 100, 1700, 0, "ARS"]], m, { fx: { "2026-07-23": { mep: 1500, ccl: 1550 } } });
  assert.equal(r[0].op.price, 170); assert.match(r[0].warnings.join(" "), /se recalculó el precio a 170/);
  const ok = I.buildOps([["23/07/2026", "Compra", "AAPL", 10, 100, 1000, 0, "ARS"]], m, { fx: { "2026-07-23": { mep: 1500, ccl: 1550 } } });
  assert.equal(ok[0].op.price, 100); assert.equal(ok[0].warnings.length, 0);
  const con = I.buildOps([["23/07/2026", "Compra", "AAPL", 10, 100, 1005, 5, "ARS"]], m, { fx: { "2026-07-23": { mep: 1500, ccl: 1550 } } });
  assert.equal(con[0].op.price, 100); assert.equal(con[0].warnings.length, 0);
});

test("Importe en otra moneda que la operación (pesos vs dólares): la fila queda para revisar", () => {
  const m = I.guessColumns(["Fecha", "Operación", "Ticker", "Cantidad", "Precio", "Importe", "Comisión", "Moneda"]);
  const r = I.buildOps([["23/07/2026", "Compra", "AAPL", 10, 100, 1500000, 0, "USD"]], m, { fx: { "2026-07-23": { mep: 1500, ccl: 1550 } } });
  assert.match(r[0].errors.join(" "), /no coincide/);
});

test("Sin efectivo: depósitos, retiros y compra/venta de dólares se ignoran al importar", () => {
  const m = I.guessColumns(["Fecha", "Operación", "Ticker", "Cantidad", "Precio", "Importe", "Comisión", "Moneda"]);
  const rows = [["23/07/2026", "Depósito", "", "", "", 1000, 0, "ARS"], ["23/07/2026", "Retiro", "", "", "", 500, 0, "ARS"]];
  const r = I.buildOps(rows, m, { fx: {}, skipCashOps: true });
  assert.ok(r.every((x) => x.skip && /efectivo/.test(x.warnings.join(" "))));
  assert.equal(I.buildOps(rows, m, { fx: { "2026-07-23": { mep: 1500 } } })[0].skip, false);
});

test("Sin efectivo: comprar sin haber depositado no deja la cuenta en negativo", () => {
  const st = { assets: { AAPL: { type: "cedear", priceCurrency: "USD_MEP" } }, prices: {}, fx: {}, ops: [{ id: "1", type: "buy", date: "2026-01-02", broker: "B", assetId: "AAPL", qty: 10, price: 100, currency: "USD_MEP", seq: 1 }] };
  const sin = E.compute(Object.assign({ settings: { trackCash: false } }, st), { asOf: "2026-02-01" });
  assert.equal(sin.cash.rows.length, 0); assert.equal(sin.cash.negative.length, 0); assert.equal(sin.totals.cashUSD, 0);
  const con = E.compute(st, { asOf: "2026-02-01" });
  assert.equal(con.cash.negative.length, 1);
});

test("Simulador sin efectivo: la compra 'con efectivo' no genera efectivo negativo", () => {
  const r = E.simulateMoves([{ id: "A", valueUSD: 100, costUSD: 80 }], 0, [{ kind: "buy", id: "A", usd: 50, funding: "cash" }], { noCash: true });
  assert.equal(r.cashUSD, 0); assert.equal(r.notes.length, 0);
});
