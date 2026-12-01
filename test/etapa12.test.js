// Etapa 12: ticker de origen al importar y extracto de IOL
const test = require("node:test");
const assert = require("node:assert");
const I = require("../src/importer.js");

test("ticker de origen: sin sufijo de moneda", () => {
  const c = [
    ["METAD", "Cedear Facebook, Inc.", "USD_MEP", "META"], ["NUD", "Cedear Nu Holdings", "USD_MEP", "NU"],
    ["GOGLD", "Cedear Google Inc.", "USD_MEP", "GOOGL"], ["YPFDD", "Ypf", "USD_MEP", "YPFD"],
    ["YPFD", "YPF", "USD_CABLE", "YPFD"], ["YPFD", "YPF", "ARS", "YPFD"],
    ["TLCPD", "On Telecom Argentina", "USD_MEP", "TLCPO"], ["CS48D", "", "USD_MEP", "CS48O"],
    ["BPC7D", "BOPREAL Serie 1C", "USD_MEP", "BPOC7"], ["GD35D", "", "USD_MEP", "GD35"],
    ["KO.E", "The Coca Cola", "USD_CABLE", "KO.E"], ["SPYC", "Cedear SPDR", "USD_CABLE", "SPY"],
    ["BAC", "Cedear Bank of America", "USD_CABLE", "BAC"], ["GOLD", "Barrick", "USD_MEP", "GOLD"]
  ];
  for (const [t, d, cur, want] of c) assert.strictEqual(I.originTicker(t, d, cur), want, t + " " + cur);
});

test("IOL: columnas, tipos ignorados y códigos numéricos", () => {
  const h = ["Fecha Transacción", "Fecha Liquidación", "Boleto", "Mercado", "Tipo Transacción", "Numero de Cuenta", "Descripción", "Especie", "Simbolo", "Cantidad", "Moneda", "Precio Ponderado", "Monto", "Comisión y Derecho de Mercado", "Iva Impuesto", "Total"];
  const m = I.guessColumns(h);
  assert.strictEqual(h[m.type], "Tipo Transacción");
  assert.strictEqual(h[m.desc], "Descripción");
  assert.strictEqual(h[m.ticker], "Simbolo");
  assert.strictEqual(h[m.tax], "Iva Impuesto");
  assert.strictEqual(h[m.note], "Boleto");
  assert.strictEqual(I.guessType("Caución"), "");
  assert.strictEqual(I.guessType("Suscripción FCI"), "");
  assert.strictEqual(I.guessType("Suscripcion Primaria"), "buy");
  assert.strictEqual(I.isPlainTicker("66790"), false);
  const rows = [["22/4/2026 10:50:51", "22/4/2026", "1", "BCBA", "Compra", "1", "Cedear Nu Holdings Ltd/Cayman", "8596", "NUD", "63,0000", "US$", "7,83", "493,29", "350,23", "73,55", "493,29"]];
  const out = I.buildOps(rows, m, { broker: "IOL", dateOrder: "dmy", fx: { "2026-04-22": { mep: 1400 } } });
  assert.strictEqual(out[0].op.assetId, "NU");
  assert.strictEqual(out[0].op.currency, "USD_MEP");
  assert.strictEqual(out[0].op.qty, 63);
  assert.ok(Math.abs(out[0].op.feeArs - 423.78) < 0.01, "comisión + IVA");
});

test("Resumen de cuenta por broker: valor inicial + compras − ventas − cobros + tenencia = valor final", () => {
  const E = require("../src/engine.js");
  const st = {
    assets: { AAA: { id: "AAA", type: "cedear", priceCurrency: "USD_MEP" }, BBB: { id: "BBB", type: "cedear", priceCurrency: "USD_MEP" } },
    prices: { AAA: { "2026-01-01": { p: 10 }, "2026-02-01": { p: 12 }, "2026-03-01": { p: 15 } }, BBB: { "2026-01-01": { p: 5 }, "2026-03-01": { p: 4 } } },
    fx: { "2026-01-01": { mep: 1000 }, "2026-02-01": { mep: 1000 }, "2026-03-01": { mep: 1000 } },
    ops: [
      { id: "1", type: "buy", date: "2026-01-01", broker: "A", assetId: "AAA", qty: 10, price: 10, currency: "USD_MEP", fees: 1 },
      { id: "2", type: "buy", date: "2026-02-01", broker: "A", assetId: "AAA", qty: 5, price: 12, currency: "USD_MEP", fees: 0.5 },
      { id: "3", type: "sell", date: "2026-03-01", broker: "A", assetId: "AAA", qty: 3, price: 15, currency: "USD_MEP", fees: 0.3 },
      { id: "4", type: "dividend", date: "2026-02-15", broker: "A", assetId: "AAA", amount: 2, fees: 0.2, currency: "USD_MEP" },
      { id: "5", type: "buy", date: "2026-01-01", broker: "B", assetId: "BBB", qty: 20, price: 5, currency: "USD_MEP", fees: 0 }
    ]
  };
  const r = E.periodSummary(st, "2026-01-15", "2026-03-01");
  const A = r.brokers.find((x) => x.broker === "A"), B = r.brokers.find((x) => x.broker === "B");
  assert.strictEqual(A.v0, 100); assert.strictEqual(A.v1, 180);   // 10 × 10 al inicio; 12 × 15 al final
  assert.strictEqual(A.buys, 60); assert.strictEqual(A.sells, 45);
  assert.ok(Math.abs(A.holding - (180 - 100 - 60 + 45)) < 1e-9);  // 65
  assert.ok(Math.abs(A.div - 1.8) < 1e-9); assert.ok(Math.abs(A.fees - 0.8) < 1e-9);
  assert.ok(Math.abs(A.result - (65 + 1.8 - 0.8)) < 1e-9);
  assert.strictEqual(B.holding, -20);
  assert.ok(Math.abs(r.total.result - (A.result + B.result)) < 1e-9);
});

test("Movimientos de IOL y Balanz: cobros netos, amortizaciones y comisiones en dólares", () => {
  const iol = [
    ["Nro. de Movimiento", "Nro. de Boleto", "Tipo de Cuenta", "Tipo de Movimiento", "Fecha de Concertación", "Fecha de Liquidación", "Cantidad", "Moneda", "Precio", "Comisión Neta", "IVA Comisión", "Otros Impuestos", "Monto", "Estado"],
    [1, 0, "CI AR$", "Pago de amortización YM37O", "2026-11-11 11:52:02", "2026-11-11", -3235, "AR$", 0, 0, 0, 0, 0, "Terminada"],
    [2, 0, "CI US$", "Pago de amortización YM37O", "2026-11-11 11:48:29", "2026-11-11", 0, "US$", 0, 0, 0, 0, 3235, "Terminada"],
    [3, 0, "CI AR$", "Pago de renta YM37O", "2026-11-11 11:49:27", "2026-11-11", 0, "AR$", 0, 420.72, 0, 1.78, -422.5, "Terminada"],
    [4, 0, "CI US$", "Pago de renta YM37O", "2026-11-11 11:49:27", "2026-11-11", 0, "US$", 0, 0, 0, 0, 59.55, "Terminada"],
    [5, 0, "CI US$", "Compra de BKNGD", "2026-09-24 10:44:27", "2026-09-25", 2066, "US$", 0, 2.48, 0, 0, -498.84, "Terminada"],
    [6, 0, "CI AR$", "Compra de BKNGD", "2026-09-24 10:44:27", "2026-09-25", 2066, "AR$", 0, 0, 0, 460.48, -460.48, "Terminada"],
    [7, 0, "CI US$", "Depósito", "2026-09-24 10:07:00", "2026-09-24", 0, "US$", 0, 0, 0, 0, 3000, "Terminada"],
    [8, 0, "CI AR$", "Pago de dividendos YPFD", "2026-08-04 10:05:13", "2026-08-04", 648, "AR$", 0, 0, 0, 0, 0, "Terminada"]
  ];
  const r = I.movementRows(iol);
  assert.strictEqual(r.format, "iol");
  const amort = r.rows.find((x) => x[1] === "amortizacion"), renta = r.rows.find((x) => x[1] === "renta");
  assert.deepStrictEqual([amort[2], amort[3], amort[5], amort[7]], ["YM37O", 3235, 3235, "USD_MEP"]);
  assert.deepStrictEqual([renta[5], renta[6], renta[7]], [59.55, 422.5, "USD_MEP"]); // retención en pesos como comisión
  assert.strictEqual(r.trades.length, 1);
  assert.deepStrictEqual([r.trades[0].side, r.trades[0].qty, r.trades[0].usd, r.trades[0].ars], ["buy", 2066, 498.84, 460.48]);
  assert.ok(r.review.some((w) => /Dividendo en acciones de YPFD/.test(w)));
  assert.strictEqual(r.ignored["Depósito"], 1);
  const bz = [
    ["Descripcion", "Ticker", "Tipo de Instrumento", "Concertacion", "Cantidad", "Precio", "Liquidacion", "Moneda", "Importe"],
    ["Dividendo en efectivo / AAPL", "AAPL", "Cedears", "2026-11-17", 0, -1, "2026-11-17", "Dólares C.V. 7000", 0.34],
    ["Dividendo en efectivo / AAPL", "AAPL", "Cedears", "2026-11-17", 0, -1, "2026-11-17", "Pesos", -2.26],
    ["Dividendo en efectivo / GGAL", "GGAL", "Acciones", "2026-09-10", 0, -1, "2026-09-10", "Pesos", 1738.96],
    ["Movimiento Manual / N/D Ret IIGG y BBPP - GGAL", "", "", "2026-09-10", 0, -1, "2026-09-10", "Pesos", -122.02],
    ["Movimiento Manual / Pago de dividendos - KO.E", "", "", "2026-10-01", 0, -1, "2026-10-01", "US Dollar (Cable)", 3.71],
    ["Movimiento Manual / Retención de impuestos -KO.E", "", "", "2026-10-01", 0, -1, "2026-10-01", "US Dollar (Cable)", -1.11],
    ["Renta y Amortización / TX24", "TX24", "Bonos", "2024-03-25", -16299, -1, "2024-03-25", "Pesos", 235602.01],
    ["Boleto / 1 / COMPRA / 1 / AMZN / $", "AMZN", "Cedears", "2026-10-01", 252, 2777.5, "2026-10-02", "Pesos", -704588.04],
    ["Recibo de Cobro / 2699376", "", "", "2026-10-01", 0, -1, "2026-10-01", "Pesos", 3000000]
  ];
  const b = I.movementRows(bz);
  assert.strictEqual(b.format, "balanz");
  const g = (t, tk) => b.rows.find((x) => x[1] === t && x[2] === tk);
  assert.deepStrictEqual([g("dividendo", "AAPL")[5], g("dividendo", "AAPL")[6], g("dividendo", "AAPL")[7]], [0.34, 2.26, "USD_MEP"]);
  assert.deepStrictEqual([g("dividendo", "GGAL")[5], g("dividendo", "GGAL")[6], g("dividendo", "GGAL")[7]], [1738.96, 122.02, "ARS"]);
  assert.deepStrictEqual([g("dividendo", "KO.E")[5], g("dividendo", "KO.E")[7]], [2.6, "USD_CABLE"]); // neto de la retención en EE.UU.
  assert.deepStrictEqual([g("amortizacion", "TX24")[3], g("amortizacion", "TX24")[5]], [16299, 235602.01]);
  assert.strictEqual(b.rows.length, 5);
  assert.strictEqual(I.movementRows([["Fecha", "Tipo", "Ticker", "Cantidad"]]), null);
});
