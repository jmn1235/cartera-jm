// Tests del importador de extractos y del lector de flujos de fondos.
const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("../src/importer.js");
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `esperado ${b}, obtenido ${a}`);

test("Números en formato argentino y negativos entre paréntesis", () => {
  assert.equal(I.parseNum("1.234,56"), 1234.56); assert.equal(I.parseNum("(1.234,56)"), -1234.56);
  assert.equal(I.parseNum("-150.150,00"), -150150); assert.equal(I.parseNum("US$ 75,60"), 75.6);
  assert.equal(I.parseNum("1.500"), 1500); assert.equal(I.parseNum(42), 42); assert.equal(I.parseNum(""), null);
});

test("Fechas: día/mes, mes/día, ISO y número de serie de Excel", () => {
  assert.equal(I.parseDate("08/10/2026"), "2026-10-08");
  assert.equal(I.parseDate("10/08/2026", "mdy"), "2026-10-08");
  assert.equal(I.parseDate("2026-10-08 14:30"), "2026-10-08");
  assert.equal(I.parseDate("8/1/26"), "2026-01-08");
  assert.equal(I.parseDate(46303), "2026-10-08");
  assert.equal(I.parseDate("31/02/2026"), null);
  assert.equal(I.detectDateOrder(["13/01/2026", "02/03/2026"]), "dmy");
  assert.equal(I.detectDateOrder(["01/13/2026", "02/03/2026"]), "mdy");
});

test("CSV con punto y coma, comillas y encabezado en la tercera fila", () => {
  const txt = 'Movimientos de la cuenta;;\n;;\nFecha Concertación;Tipo de Operación;Símbolo;Cantidad;Precio;Importe;Comisión;Moneda\n' +
    '10/02/2026;Compra;NVDA;10;16.000,00;-160.160,00;160,00;Pesos\n"10/03/2026";"Venta";NVDA;5;17.000,00;84.915,00;85,00;Pesos\n';
  const { delimiter, rows } = I.splitCSV(txt);
  assert.equal(delimiter, ";");
  const h = I.findHeaderRow(rows);
  assert.equal(h, 1); // la fila vacía se descarta: queda en el índice 1
  const map = I.guessColumns(rows[h]);
  assert.deepEqual([map.date, map.type, map.ticker, map.qty, map.price, map.amount, map.fees, map.currency], [0, 1, 2, 3, 4, 5, 6, 7]);
});

test("Tipos y monedas reconocidos", () => {
  assert.equal(I.guessType("Compra"), "buy"); assert.equal(I.guessType("SUSCRIPCION FCI"), ""); // fondos: fuera de la cartera, como la liquidez
  assert.equal(I.guessType("Venta"), "sell"); assert.equal(I.guessType("Pago de Dividendos"), "dividend");
  assert.equal(I.guessType("Renta GD35"), "coupon"); assert.equal(I.guessType("Amortización"), "amortization");
  assert.equal(I.guessType("Compra Dólar MEP"), "exchange"); assert.equal(I.guessType("Depósito"), "deposit");
  assert.equal(I.guessType("Caución colocadora"), "");
  assert.equal(I.guessCurrency("US$"), "USD_MEP"); assert.equal(I.guessCurrency("Dólar Cable"), "USD_CABLE"); assert.equal(I.guessCurrency("$"), "ARS");
});

test("Armado de operaciones: MEP de la fecha, precio desde el importe, duplicados y filas ignoradas", () => {
  const rows = [
    ["10/02/2026", "Compra", "nvda", "10", "16.000,00", "-160.160,00", "160,00", "Pesos"],
    ["11/02/2026", "Compra", "GD35D", "1000", "", "-700,00", "0", "US$"],
    ["12/02/2026", "Caución", "", "", "", "100", "", "Pesos"],
    ["20/02/2026", "Compra", "KO", "1", "20.000,00", "", "", "Pesos"],
    ["10/03/2026", "Venta", "NVDA", "5", "17.000,00", "84.915,00", "85,00", "Pesos"],
  ];
  const map = { date: 0, type: 1, ticker: 2, qty: 3, price: 4, amount: 5, fees: 6, currency: 7 };
  const fx = { "2026-02-09": { mep: 1600 }, "2026-03-10": { mep: 1700 } };
  const existing = [{ date: "2026-03-10", type: "sell", assetId: "NVDA", broker: "IOL", qty: 5, price: 17000 }];
  const r = I.buildOps(rows, map, { broker: "IOL", fx, existingOps: existing, priceFactor: (t) => (t === "GD35" ? 0.01 : 1) });
  assert.equal(r[0].op.assetId, "NVDA"); close(r[0].op.fxMep, 1600); close(r[0].op.fees, 160); assert.equal(r[0].errors.length, 0);
  close(r[1].op.price, 70); assert.equal(r[1].op.assetId, "GD35"); assert.equal(r[1].op.currency, "USD_MEP"); assert.equal(r[1].op.fxMep, undefined);
  assert.equal(r[2].skip, true);
  assert.match(r[3].errors.join(), /Falta el dólar MEP del 20\/02\/2026/); // el MEP más cercano es de 11 días antes
  assert.equal(r[4].dup, true);
});

test("Flujo de fondos pegado con encabezado y montos por cada 100", () => {
  const txt = "Fecha\tRenta\tAmortización\tTotal\n09/01/2027\t2,00\t0,00\t2,00\n09/07/2027\t2,00\t25,00\t27,00\n09/01/2028\t1,50\t75,00\t76,50";
  const r = I.parseFlows(txt);
  assert.equal(r.flows.length, 3); assert.deepEqual(r.flows[1], { date: "2027-07-09", int: 2, amo: 25 }); assert.equal(r.sumAmo, 100); assert.equal(r.warnings.length, 0);
});

test("Flujo de fondos por cada 1 VN se escala a 100, y columnas invertidas por encabezado", () => {
  const r = I.parseFlows("Fecha;Amortización;Renta\n09/07/2027;0,5;0,02\n09/01/2028;0,5;0,01");
  assert.equal(r.scaled, true); assert.deepEqual(r.flows[0], { date: "2027-07-09", int: 2, amo: 50 });
});

test("Filas de la IA: compra, saldo inicial de tenencias y venta de dólares", () => {
  const ai = { filas: [
    { fecha: "2026-10-01", tipo: "compra", activo: "nvda", cantidad: 5, precio: 15600, importe: 78000, comision: 0, moneda: "ARS" },
    { fecha: "", tipo: "saldo_inicial", activo: "GD35D", cantidad: 1000, precio: 70.5, moneda: "USD" },
    { fecha: "2026-10-02", tipo: "venta_dolar", cantidad: 100, importe: 154000, moneda: "ARS" },
  ] };
  const rows = I.aiRows(ai, { fecha: "2026-10-08" });
  const r = I.buildOps(rows.slice(1), I.AI_MAP, { broker: "IOL", typeMap: I.AI_TYPES, fx: { "2026-10-01": { mep: 1548.7 }, "2026-10-08": { mep: 1539 } } });
  assert.equal(r[0].op.type, "buy"); assert.equal(r[0].op.assetId, "NVDA"); assert.equal(r[0].op.fxMep, 1548.7);
  assert.equal(r[1].op.type, "opening"); assert.equal(r[1].op.date, "2026-10-08"); assert.equal(r[1].op.currency, "USD_MEP"); assert.equal(r[1].op.fees, undefined); assert.equal(r[1].errors.length, 0);
  assert.equal(r[2].op.type, "exchange"); assert.equal(r[2].op.fromCurrency, "USD_MEP"); assert.equal(r[2].op.toAmount, 154000);
});

test("Importar con el motor: exacta se excluye, casi igual y repetida en el archivo quedan como posible duplicado", () => {
  const E = require("../src/engine.js");
  const rows = [
    ["10/02/2026", "Compra", "NVDA", "10", "16.000,00", "", "", "Pesos"],   // igual a la cargada
    ["12/02/2026", "Compra", "NVDA", "10", "", "-160.320,00", "160,00", "Pesos"], // liquidación +2 días, precio desde el importe
    ["20/02/2026", "Compra", "KO", "3", "20.000,00", "", "", "Pesos"],
    ["20/02/2026", "Compra", "KO", "3", "20.000,00", "", "", "Pesos"],   // repetida en el mismo archivo
    ["21/02/2026", "Venta", "KO", "1", "21.000,00", "", "", "Pesos"],
  ];
  const map = { date: 0, type: 1, ticker: 2, qty: 3, price: 4, amount: 5, fees: 6, currency: 7 };
  const fx = { "2026-02-09": { mep: 1600 }, "2026-02-20": { mep: 1610 } };
  const existing = [{ id: "e1", date: "2026-02-10", type: "buy", assetId: "NVDA", broker: "IOL", qty: 10, price: 16000, currency: "ARS", fxMep: 1600, fees: 0 }];
  const r = I.buildOps(rows, map, { broker: "IOL", fx, existingOps: existing, findDup: E.findDuplicate, rowOffset: 2 });
  assert.equal(r[0].dup, true); assert.equal(r[0].maybeDup, undefined);
  assert.equal(r[1].dup, false); assert.match(r[1].maybeDup, /Parece la misma operación/);
  assert.equal(r[2].maybeDup, undefined);
  assert.match(r[3].maybeDup, /fila 5 de este mismo archivo/);  // fila 3 de datos + 2 de encabezado
  assert.equal(r[4].maybeDup, undefined);
  assert.equal(r[0].op._row, 1); assert.equal(JSON.stringify(r[0].op).indexOf("_row"), -1); // no se guarda
});
