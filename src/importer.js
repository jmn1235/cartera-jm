/* Importador de Cartera JM: lee extractos de brokers (CSV o filas de Excel) y flujos de fondos pegados.
 * Funciones puras: no tocan la base. Funciona en el navegador (window.Importer) y en Node (tests). */
(function (root) {
  "use strict";

  function norm(s) { return String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim(); }
  function isNum(x) { return typeof x === "number" && isFinite(x); }

  /* ---------- números y fechas en formato argentino ---------- */
  function parseNum(v) {
    if (v == null || v === "") return null;
    if (typeof v === "number") return isFinite(v) ? v : null;
    var s = String(v).trim(), neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    s = s.replace(/\s|\$|US\$|USD|ARS|U\$S|u\$s/gi, "");
    if (/^-/.test(s)) { neg = !neg; s = s.slice(1); }
    if (!s) return null;
    if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", ".");
    else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, "");
    else if (/^[1-9]\d{0,2}\.\d{3}$/.test(s)) s = s.replace(".", "");
    var n = Number(s);
    if (!isFinite(n)) return null;
    return neg ? -n : n;
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function validYMD(y, m, d) { if (m < 1 || m > 12 || d < 1 || d > 31) return null; var dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCMonth() === m - 1 ? y + "-" + pad(m) + "-" + pad(d) : null; }
  // order: "dmy" (por defecto) o "mdy"
  function parseDate(v, order) {
    if (v == null || v === "") return null;
    if (v instanceof Date && !isNaN(v)) return v.getFullYear() + "-" + pad(v.getMonth() + 1) + "-" + pad(v.getDate());
    if (typeof v === "number") { // número de serie de Excel
      if (v > 20000 && v < 80000) { var dt = new Date(Math.round((v - 25569) * 86400000)); return dt.getUTCFullYear() + "-" + pad(dt.getUTCMonth() + 1) + "-" + pad(dt.getUTCDate()); }
      return null;
    }
    var s = String(v).trim().split(/[ T]/)[0], m;
    if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/))) return validYMD(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2}|\d{4})$/))) {
      var y = +m[3]; if (y < 100) y += 2000;
      return order === "mdy" ? validYMD(y, +m[1], +m[2]) : validYMD(y, +m[2], +m[1]);
    }
    return null;
  }
  // Decide el orden de las fechas mirando una muestra: si algún primer número > 12 es día-mes; si algún segundo > 12, mes-día.
  function detectDateOrder(values) {
    var dmy = 0, mdy = 0;
    values.forEach(function (v) {
      var m = String(v == null ? "" : v).trim().match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.]\d{2,4}/);
      if (!m) return;
      if (+m[1] > 12) dmy++;
      if (+m[2] > 12) mdy++;
    });
    return mdy > dmy ? "mdy" : "dmy";
  }

  /* ---------- CSV ---------- */
  function splitCSV(text) {
    text = String(text || "").replace(/^﻿/, "");
    var first = text.split(/\r?\n/).find(function (l) { return l.trim(); }) || "";
    var counts = { ";": (first.match(/;/g) || []).length, "\t": (first.match(/\t/g) || []).length, ",": (first.match(/,/g) || []).length };
    var del = counts[";"] >= counts[","] && counts[";"] >= counts["\t"] && counts[";"] > 0 ? ";" : (counts["\t"] > counts[","] ? "\t" : ",");
    var rows = [], row = [], cur = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === del) { row.push(cur); cur = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cur); cur = "";
        if (row.some(function (x) { return String(x).trim() !== ""; })) rows.push(row);
        row = [];
      } else cur += c;
    }
    row.push(cur);
    if (row.some(function (x) { return String(x).trim() !== ""; })) rows.push(row);
    return { delimiter: del, rows: rows };
  }

  // Busca la fila de encabezados: la primera fila con al menos 3 celdas de texto que coinciden con nombres conocidos.
  var COLS = {
    date: ["fecha concertacion", "fecha de concertacion", "fecha operacion", "fecha", "date", "concertacion"],
    settle: ["fecha liquidacion", "liquidacion"],
    type: ["tipo transaccion", "tipo de transaccion", "tipo de operacion", "tipo operacion", "operacion", "tipo", "descripcion", "concepto", "movimiento", "detalle"],
    ticker: ["ticker", "simbolo", "especie", "instrumento", "activo", "codigo", "titulo"],
    desc: ["denominacion", "nombre", "descripcion especie", "descripcion", "simbolo", "especie", "instrumento"],
    qty: ["cantidad", "nominales", "cant", "valor nominal", "vn", "cuotapartes"],
    price: ["precio", "cotizacion", "precio unitario", "px"],
    amount: ["importe neto", "importe", "monto", "total", "neto", "monto neto", "importe total"],
    fees: ["comision", "comisiones", "arancel", "gastos", "derechos"],
    tax: ["iva impuesto", "costos mercado", "derechos de mercado", "gastos de mercado", "iva", "impuestos", "impuesto"],
    currency: ["moneda", "currency", "divisa"],
    note: ["boleto", "observaciones", "nota", "referencia", "comprobante", "nro boleto"]
  };
  function guessColumns(headers) {
    var H = headers.map(norm), used = {}, map = {};
    Object.keys(COLS).forEach(function (k) {
      var best = -1, score = 0;
      H.forEach(function (h, i) {
        if (used[i] || !h) return;
        COLS[k].forEach(function (kw, rank) {
          var sc = h === kw ? 100 - rank : (h.indexOf(kw) >= 0 ? 50 - rank : 0);
          if (sc > score) { score = sc; best = i; }
        });
      });
      if (best >= 0) { map[k] = best; used[best] = true; }
    });
    return map;
  }
  function findHeaderRow(rows) {
    for (var i = 0; i < Math.min(rows.length, 15); i++) {
      var m = guessColumns(rows[i].map(String));
      if (Object.keys(m).length >= 3 && m.date != null) return i;
    }
    return 0;
  }

  /* ---------- tipo de operación y moneda ---------- */
  var TYPE_RULES = [
    [/caucion|pase pasivo|pase activo|suscripcion (de )?fci|rescate (de )?fci/, ""],
    [/suscripcion|compra|buy|^cpra/, "buy"], [/rescate|venta|sell|^vta/, "sell"],
    [/dividendo|dividend/, "dividend"], [/renta|cupon|interes|coupon/, "coupon"], [/amortiz/, "amortization"],
    [/deposito|ingreso de fondos|ingreso|transferencia recibida|acreditacion/, "deposit"],
    [/extraccion|retiro|egreso|transferencia enviada|debito de fondos/, "withdrawal"],
    [/compra.*(mep|dolar)|venta.*(mep|dolar)|dolar mep|mep/, "exchange"],
    [/comision|gasto|impuesto|derecho|arancel|iva|sellado/, "fee"]
  ];
  function guessType(v) {
    var s = norm(v);
    if (!s) return "";
    if (/(compra|venta).*(mep|dolar)/.test(s)) return "exchange";
    for (var i = 0; i < TYPE_RULES.length; i++) if (TYPE_RULES[i][0].test(s)) return TYPE_RULES[i][1];
    return "";
  }
  function guessCurrency(v, fallback) {
    var s = norm(v);
    if (!s) return fallback || "ARS";
    if (/cable|ccl|usd ?c|u\$s ?c|exterior/.test(s)) return "USD_CABLE";
    if (/us|dolar|usd|u\$s|mep/.test(s)) return "USD_MEP";
    if (/peso|ars|\$/.test(s)) return "ARS";
    return fallback || "ARS";
  }

  /* ---------- identificación del activo: ticker de origen + descripción ----------
   * Los extractos suelen traer en "Símbolo" una descripción larga ("CEDEAR APPLE INC.") en vez del ticker.
   * El id del activo es siempre el ticker de origen (AAPL); la descripción va en el nombre. */
  // Misma limpieza que usa la base al guardar un activo: el id de la operación y el del activo no pueden diferir.
  function cleanId(s) { return String(s == null ? "" : s).trim().toUpperCase().replace(/\s+/g, "").replace(/[^A-Z0-9_.\-]/g, ""); }
  function squash(s) { return String(s == null ? "" : s).toUpperCase().replace(/[^A-Z0-9]/g, ""); }
  // [fragmentos de la descripción sin espacios ni signos, ticker de origen, nombre]
  var KNOWN = [
    [["APPLEINC", "APPLE"], "AAPL", "Apple Inc."], [["MICROSOFT"], "MSFT", "Microsoft Corp."], [["ALPHABET", "GOOGLE"], "GOOGL", "Alphabet Inc."],
    [["AMAZON"], "AMZN", "Amazon.com Inc."], [["TESLA"], "TSLA", "Tesla Inc."], [["NVIDIA"], "NVDA", "NVIDIA Corp."], [["METAPLATFORMS", "FACEBOOK"], "META", "Meta Platforms Inc."],
    [["NETFLIX"], "NFLX", "Netflix Inc."], [["COCACOLA"], "KO", "Coca-Cola Co."], [["MCDONALD"], "MCD", "McDonald's Corp."], [["WALMART"], "WMT", "Walmart Inc."],
    [["WALTDISNEY", "DISNEY"], "DIS", "Walt Disney Co."], [["MERCADOLIBRE"], "MELI", "MercadoLibre Inc."], [["VISTAENERGY"], "VIST", "Vista Energy S.A.B. de C.V. (ADS)"],
    [["VANECKJUNIORGOLD", "GOLDMINERSJUNIOR"], "GDXJ", "VanEck Junior Gold Miners ETF"], [["VANECKGOLDMINERS", "GOLDMINERSETF"], "GDX", "VanEck Gold Miners ETF"],
    [["SPDRSP500", "SP500ETF"], "SPY", "SPDR S&P 500 ETF"], [["INVESCOQQQ", "NASDAQ100"], "QQQ", "Invesco QQQ Trust"], [["MSCIBRAZIL"], "EWZ", "iShares MSCI Brazil ETF"],
    [["MSCIEMERGING"], "EEM", "iShares MSCI Emerging Markets ETF"], [["RUSSELL2000"], "IWM", "iShares Russell 2000 ETF"], [["DOWJONESINDUSTRIAL", "SPDRDOW"], "DIA", "SPDR Dow Jones Industrial Average ETF"],
    [["BERKSHIRE"], "BRKB", "Berkshire Hathaway Inc."], [["JPMORGAN"], "JPM", "JPMorgan Chase & Co."], [["VISAINC"], "V", "Visa Inc."], [["MASTERCARD"], "MA", "Mastercard Inc."],
    [["JOHNSONJOHNSON"], "JNJ", "Johnson & Johnson"], [["PROCTER"], "PG", "Procter & Gamble Co."], [["PEPSICO"], "PEP", "PepsiCo Inc."], [["EXXON"], "XOM", "Exxon Mobil Corp."],
    [["CHEVRON"], "CVX", "Chevron Corp."], [["PFIZER"], "PFE", "Pfizer Inc."], [["INTELCORP"], "INTC", "Intel Corp."], [["ADVANCEDMICRODEVICES"], "AMD", "Advanced Micro Devices Inc."],
    [["ORACLE"], "ORCL", "Oracle Corp."], [["SALESFORCE"], "CRM", "Salesforce Inc."], [["ADOBE"], "ADBE", "Adobe Inc."], [["BOEING"], "BA", "Boeing Co."], [["NIKE"], "NKE", "Nike Inc."],
    [["STARBUCKS"], "SBUX", "Starbucks Corp."], [["ABBVIE"], "ABBV", "AbbVie Inc."], [["PETROBRAS"], "PBR", "Petróleo Brasileiro S.A. (Petrobras)"], [["ARCOSDORADOS"], "ARCO", "Arcos Dorados Holdings Inc."],
    [["GLOBANT"], "GLOB", "Globant S.A."], [["TENARIS"], "TS", "Tenaris S.A."], [["PAMPAENERGIA"], "PAM", "Pampa Energía S.A."], [["ENERGYSELECTSECTOR"], "XLE", "Energy Select Sector SPDR Fund"],
    [["FINANCIALSELECTSECTOR"], "XLF", "Financial Select Sector SPDR Fund"], [["ARKINNOVATION"], "ARKK", "ARK Innovation ETF"], [["SPDRGOLD", "GOLDTRUST"], "GLD", "SPDR Gold Shares"],
    [["ISHARESSILVER", "SILVERTRUST"], "SLV", "iShares Silver Trust"], [["URANIUM"], "URA", "Global X Uranium ETF"]
  ];
  var LOWER_W = { DE: 1, DEL: 1, LA: 1, EL: 1, OF: 1, AND: 1, Y: 1 };
  var UPPER_W = { ETF: 1, ADS: 1, ADR: 1, SA: 1, SAB: 1, CV: 1, USA: 1, NV: 1, PLC: 1, SPDR: 1, QQQ: 1, MSCI: 1, SP: 1, CEDEAR: 1, REIT: 1, LLC: 1, LTD: 1 };
  function titleName(s) {
    return String(s || "").trim().replace(/\s+/g, " ").split(" ").map(function (w, i) {
      var u = w.toUpperCase(), core = u.replace(/[^A-Z0-9&]/g, "");
      if (UPPER_W[core] || /^([A-Z]\.)+[A-Z]?\.?$/.test(u) || (/\d/.test(u) && u.length <= 5)) return u;
      if (i > 0 && LOWER_W[core]) return w.toLowerCase();
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    }).join(" ");
  }
  // ¿El texto de "Símbolo" ya es un ticker (AAPL, AL30D, BRK.B) o es una descripción?
  function isPlainTicker(raw) {
    var s = String(raw == null ? "" : raw).trim();
    return /^[A-Za-z0-9][A-Za-z0-9.\-]{0,9}$/.test(s) && /[A-Za-z]/.test(s) && !/^CEDEAR/i.test(s); // un código numérico (especie 9240) no es ticker
  }
  // Propone ticker de origen y nombre. id "" = no se pudo deducir (el inversor lo completa).
  function suggestSymbol(raw) {
    var r = String(raw == null ? "" : raw).trim();
    if (isPlainTicker(r)) return { id: cleanId(r), name: "", desc: false, known: false };
    var sq = squash(r), pre = /^CEDEAR/.test(sq) ? "CEDEAR " : "";
    for (var i = 0; i < KNOWN.length; i++) for (var j = 0; j < KNOWN[i][0].length; j++) if (sq.indexOf(KNOWN[i][0][j]) >= 0) return { id: KNOWN[i][1], name: pre + KNOWN[i][2], desc: true, known: true };
    var nm = /\s/.test(r) ? titleName(r) : titleName(r.replace(/^CEDEAR/i, "CEDEAR "));
    return { id: "", name: nm, desc: true, known: false };
  }

  /* Ticker de origen. En BYMA el mismo instrumento tiene un ticker por moneda de liquidación: METAD / METAC son el CEDEAR META
   * en dólares MEP / cable; YPFDD es YPFD; en las ON, TLCPD / TLCPC son TLCPO; en los BOPREAL, BPC7D es BPOC7.
   * La app guarda siempre el de origen (el que no depende de la moneda); la moneda queda en la operación. */
  var VARIANT_ALIAS = { GOGLD: "GOOGL", GOGLC: "GOOGL" };
  // tickers que terminan en D o C por nombre propio, no por moneda
  var NATIVE_DC = { YPFD: 1, GOLD: 1, AMD: 1, GILD: 1, BAC: 1, C: 1, TD: 1, HSBC: 1, CRWD: 1, DD: 1, SID: 1, ED: 1, NTAD: 1 };
  var BOND_LIKE = /^(AL|GD|AE|TX|TZX|TV|TO|DICP|PARP|CUAP|S\d|X\d|T\d)/;
  function originTicker(id, desc, cur) {
    id = cleanId(id);
    if (!id) return id;
    if (VARIANT_ALIAS[id]) return VARIANT_ALIAS[id];
    var bp = /^BP([A-D])(\d)[DC]$/.exec(id);
    if (bp) return "BPO" + bp[1] + bp[2];
    if (/\.E$/.test(id) || NATIVE_DC[id] || !(cur === "USD_MEP" || cur === "USD_CABLE")) return id;
    // el sufijo tiene que coincidir con la moneda: D = dólar MEP, C = dólar cable (Balanz usa el ticker base y la moneda aparte)
    var m = /^([A-Z0-9]{2,6})([DC])$/.exec(id);
    if (!m || (m[2] === "D") !== (cur === "USD_MEP")) return id;
    var d = norm(desc), base = m[1];
    var isOn = /^(on|o\.n\.|oblig)/.test(d) || (!BOND_LIKE.test(base) && /^[A-Z]{2,3}\d{1,2}$/.test(base) && !/^cedear/.test(d));
    return isOn ? base + "O" : base;
  }

  // Qué parte de los valores de una columna parecen tickers (AAPL, AL30D) y no descripciones.
  function plainFrac(rows, col) {
    var n = 0, p = 0;
    rows.forEach(function (r) { var v = String(r[col] == null ? "" : r[col]).trim(); if (!v) return; n++; if (isPlainTicker(v)) p++; });
    return n ? p / n : 0;
  }
  // Con dos columnas candidatas (Ticker / Símbolo), deja como ticker la que de verdad tiene tickers, mirando los datos.
  function pickTickerColumns(dataRows, map) {
    var m = Object.assign({}, map);
    if (m.ticker != null && m.desc != null && plainFrac(dataRows, m.desc) > plainFrac(dataRows, m.ticker) + 0.2) { var t = m.ticker; m.ticker = m.desc; m.desc = t; }
    return m;
  }

  /* ---------- armado de operaciones ----------
   * rows: filas de datos (sin encabezado). mapping: {date, type, ticker, qty, price, amount, fees, currency, note} -> índice de columna.
   * opts: {skipCashOps, feeMode:"ars"|"same", resolveSymbol(raw, descripción)->{id,name,key}, broker, defaultCurrency, dateOrder, typeMap:{valor normalizado: tipo|""}, assets, fx, existingOps, priceFactor(assetId)}
   * Devuelve [{row, op, errors, warnings, dup, skip}] */
  function buildOps(rows, mapping, opts) {
    opts = opts || {};
    var get = function (r, k) { return mapping[k] == null ? null : r[mapping[k]]; };
    var out = [], seen = [];
    rows.forEach(function (r, idx) {
      var res = { row: idx + 1, raw: r, op: null, errors: [], warnings: [], dup: false, skip: false };
      var rawType = get(r, "type"), tn = norm(rawType);
      var type = opts.typeMap && Object.prototype.hasOwnProperty.call(opts.typeMap, tn) ? opts.typeMap[tn] : guessType(rawType);
      if (opts.skipCashOps && (type === "deposit" || type === "withdrawal" || type === "exchange")) { res.skip = true; res.warnings.push("No se carga: la app no lleva el efectivo (se asume que siempre está invertido)."); out.push(res); return; }
      if (!type) { res.skip = true; res.warnings.push("Tipo no reconocido: " + (rawType || "(vacío)")); out.push(res); return; }
      var date = parseDate(get(r, "date"), opts.dateOrder);
      if (!date) res.errors.push("Fecha no válida: " + (get(r, "date") || "(vacía)"));
      // Si el extracto trae dos columnas (Ticker y Símbolo/descripción), el ticker es la que parece ticker; la otra es el nombre.
      var rawA = String(get(r, "ticker") || "").trim(), rawB = String(get(r, "desc") || "").trim(), rawSym = rawA, descText = "", ticker = "";
      if (rawB && rawB !== rawA) { if (!rawA || (!isPlainTicker(rawA) && isPlainTicker(rawB))) { rawSym = rawB; descText = rawA; } else descText = rawB; }
      var cur = guessCurrency(get(r, "currency"), opts.defaultCurrency);
      if (rawSym) {
        var sy = opts.resolveSymbol ? opts.resolveSymbol(rawSym, descText, cur) : { id: originTicker(rawSym, descText, cur), name: "", key: cleanId(rawSym) };
        ticker = sy.id || "";
        res.sym = { raw: rawSym, key: sy.key || cleanId(rawSym), id: ticker, name: sy.name || "" };
        if (!ticker) res.symMissing = true;
      }
      var qty = parseNum(get(r, "qty")), price = parseNum(get(r, "price")), amount = parseNum(get(r, "amount")), fees = parseNum(get(r, "fees")), tax = parseNum(get(r, "tax"));
      if (isNum(tax) && tax !== 0) fees = (isNum(fees) ? Math.abs(fees) : 0) + Math.abs(tax); // IVA aparte: es parte del costo
      var op = { type: type, date: date, broker: opts.broker || "", currency: cur, source: "import" };
      var needsAsset = ["buy", "sell", "opening", "dividend", "coupon", "amortization"].indexOf(type) >= 0;
      if (needsAsset) {
        if (!rawSym) res.errors.push("Falta el activo.");
        else if (!ticker) res.errors.push("Falta el ticker de origen de «" + rawSym.slice(0, 50) + "». Completalo en la tabla de activos.");
        else op.assetId = ticker;
      } else if (type === "fee" && ticker) op.assetId = ticker;
      // Comisión: en operaciones en dólares los brokers la cobran en pesos. Se convierte a la moneda de la operación con el dólar de la fecha.
      var usdOp = cur === "USD_MEP" || cur === "USD_CABLE";
      if (usdOp && (opts.feeMode || "ars") === "ars" && isNum(fees) && fees !== 0 && ["buy", "sell", "dividend", "coupon"].indexOf(type) >= 0) {
        var fxf = date ? fxNear(opts.fx || {}, date, 4) : null, rate = fxf ? (cur === "USD_CABLE" ? fxf.ccl : fxf.mep) : null;
        if (rate > 0) {
          var feeArs = Math.abs(fees);
          fees = Math.round(feeArs / rate * 1e6) / 1e6;
          op.feeArs = feeArs; op.feeFx = rate;
          res.warnings.push("Comisión de $ " + feeArs.toLocaleString("es-AR", { maximumFractionDigits: 2 }) + " pasada a US$ " + fees.toLocaleString("es-AR", { maximumFractionDigits: 2 }) + " (dólar " + (cur === "USD_CABLE" ? "CCL" : "MEP") + " " + rate.toLocaleString("es-AR", { maximumFractionDigits: 2 }) + ").");
        } else if (date) res.errors.push("Falta el dólar MEP del " + date.split("-").reverse().join("/") + " para pasar la comisión de pesos a dólares.");
      }
      var fac = ticker && opts.priceFactor ? opts.priceFactor(ticker) : 1;
      if (type === "buy" || type === "sell" || type === "opening") {
        if (isNum(qty)) qty = Math.abs(qty);
        if (isNum(price)) price = Math.abs(price);
        if (!isNum(price) && isNum(amount) && isNum(qty) && qty > 0) {
          var gross = Math.abs(amount) + (type === "buy" ? -1 : 1) * Math.abs(fees || 0);
          price = gross / (qty * fac);
          res.warnings.push("Precio calculado a partir del importe.");
        }
        // Control contra el total del extracto: cantidad × precio ± comisión tiene que dar el importe de la planilla.
        // Si no da, se prueba la escala (algunos brokers cotizan los bonos por 1 nominal y la app guarda el precio por 100)
        // y, si tampoco, se recalcula el precio desde el total de la planilla. Si el importe está en otra moneda, la fila queda para revisar.
        if (type !== "opening" && isNum(amount) && Math.abs(amount) > 0 && isNum(qty) && qty > 0 && isNum(price) && price > 0) {
          var A = Math.abs(amount), sg = type === "buy" ? 1 : -1, fe = Math.abs(fees || 0);
          var okTot = function (pr) { var ex = qty * pr * fac; return Math.abs(A / (ex + sg * fe) - 1) < 0.003 || Math.abs(A / ex - 1) < 0.003; };
          var fmt = function (n) { return n.toLocaleString("es-AR", { maximumFractionDigits: 2 }); };
          if (!okTot(price)) {
            if (okTot(price * 100)) { price = Math.round(price * 100 * 1e6) / 1e6; res.warnings.push("El extracto cotiza por 1 nominal: el precio se pasó a por 100 nominales para que el total coincida con la planilla (" + fmt(A) + ")."); }
            else if (okTot(price / 100)) { price = Math.round(price / 100 * 1e6) / 1e6; res.warnings.push("El extracto cotiza por 100 nominales: el precio se pasó a por 1 para que el total coincida con la planilla (" + fmt(A) + ")."); }
            else {
              var ratio = (A - sg * fe) / (qty * price * fac);
              if (ratio > 0.2 && ratio < 5) { var old = price; price = Math.round((A - sg * fe) / (qty * fac) * 1e6) / 1e6; res.warnings.push("El precio de la planilla (" + fmt(old) + ") no daba el total de la planilla (" + fmt(A) + "): se recalculó el precio a " + fmt(price) + " para que coincidan."); }
              else res.errors.push("El total de la planilla (" + fmt(A) + ") no coincide con cantidad × precio (" + fmt(qty * price * fac) + "). Revisá moneda, cantidad y precio.");
            }
          }
          res.sheetTotal = A;
        }
        if (!(qty > 0)) res.errors.push("Cantidad no válida.");
        if (!(price > 0)) res.errors.push("Precio no válido.");
        op.qty = qty; op.price = price; if (type !== "opening") op.fees = Math.abs(fees || 0);
      } else if (type === "amortization") {
        op.amount = isNum(amount) ? Math.abs(amount) : null;
        op.qty = isNum(qty) ? Math.abs(qty) : op.amount; // capital devuelto: si no viene, se toma el monto cobrado
        if (!(op.amount > 0)) res.errors.push("Monto no válido.");
        if (!isNum(qty)) res.warnings.push("Capital amortizado tomado igual al monto cobrado.");
      } else if (type === "exchange") {
        // Compra de dólares: importe en pesos y cantidad de dólares (si vienen ambos)
        var ars = Math.abs(amount || 0), usd = Math.abs(qty || 0);
        if (!(ars > 0 && usd > 0)) res.errors.push("Para compra/venta de dólares hacen falta el importe en pesos y la cantidad de dólares.");
        var sellUsd = /venta/.test(tn);
        op.fromCurrency = sellUsd ? "USD_MEP" : "ARS"; op.toCurrency = sellUsd ? "ARS" : "USD_MEP";
        op.fromAmount = sellUsd ? usd : ars; op.toAmount = sellUsd ? ars : usd;
        delete op.currency;
      } else {
        var a = isNum(amount) ? Math.abs(amount) : (isNum(qty) && isNum(price) ? Math.abs(qty * price) : null);
        if (!(a > 0)) res.errors.push("Monto no válido.");
        op.amount = a;
        if ((type === "dividend" || type === "coupon") && isNum(fees)) op.fees = Math.abs(fees);
      }
      var note = get(r, "note"); if (note) op.note = String(note).trim().slice(0, 200);
      // dólar de la fecha
      var curs = op.type === "exchange" ? [] : [op.currency];
      if (date && (curs.indexOf("ARS") >= 0 || curs.indexOf("USD_CABLE") >= 0)) {
        var fx = fxNear(opts.fx || {}, date, 4);
        if (fx && fx.mep) { op.fxMep = fx.mep; if (fx.ccl) op.fxCcl = fx.ccl; }
        else res.errors.push("Falta el dólar MEP del " + date.split("-").reverse().join("/") + ".");
        if (op.currency === "USD_CABLE" && !(fx && fx.ccl)) res.errors.push("Falta el dólar CCL del " + date.split("-").reverse().join("/") + ".");
      }
      // duplicado contra lo ya cargado
      if (date && opts.findDup) {
        // con el motor: igual (se excluye), casi igual o ya incluida en un saldo inicial (posible duplicado, a confirmar)
        var d = opts.findDup(op, opts.existingOps || []);
        if (d && d.op) res.dupOp = d.op;
        if (d && d.level === "exact") { res.dup = true; res.warnings.push(d.msg); }
        else if (d) res.maybeDup = d.msg;
        else {
          var s = opts.findDup(op, seen);
          if (s && s.level !== "opening") res.maybeDup = "Igual o casi igual a la fila " + (s.op._row + (opts.rowOffset || 0)) + " de este mismo archivo. Si son dos ejecuciones distintas, tildala.";
        }
      } else if (date && opts.existingOps) {
        res.dup = opts.existingOps.some(function (o) {
          return o.date === date && o.type === op.type && (o.assetId || "") === (op.assetId || "") && o.broker === op.broker &&
            near(o.qty, op.qty) && near(o.price, op.price) && near(o.amount, op.amount) && near(o.fromAmount, op.fromAmount);
        });
        if (res.dup) res.warnings.push("Ya está cargada (misma fecha, tipo, activo y montos).");
      }
      res.op = op;
      if (!res.errors.length) { Object.defineProperty(op, "_row", { value: res.row, enumerable: false }); seen.push(op); }
      out.push(res);
    });
    return out;
  }
  function near(a, b) { if (a == null && b == null) return true; if (!isNum(a) || !isNum(b)) return false; return Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-6); }
  function fxNear(series, date, tol) {
    var best = null;
    for (var d in series) if (d <= date && (!best || d > best)) best = d;
    if (!best) return null;
    var diff = (Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) - Date.UTC(+best.slice(0, 4), +best.slice(5, 7) - 1, +best.slice(8, 10))) / 86400000;
    return diff <= tol ? series[best] : null;
  }

  /* ---------- flujo de fondos pegado ----------
   * Acepta una tabla copiada (de un broker o de bonistas): una fila por pago con fecha y montos.
   * Devuelve {flows:[{date,int,amo}], warnings:[], scaled} por cada 100 de valor nominal original. */
  function parseFlows(text, dateOrder) {
    var lines = String(text || "").split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var warnings = [], flows = [], colInt = 0, colAmo = 1, header = null;
    lines.forEach(function (l) {
      var n = norm(l);
      if (!header && /(renta|interes|cupon)/.test(n) && /amort/.test(n)) {
        header = true;
        var cells = l.split(/\t|;|\s{2,}|\|/).map(norm).filter(Boolean).filter(function (c) { return !/fecha/.test(c); });
        var iI = cells.findIndex(function (c) { return /(renta|interes|cupon)/.test(c); }), iA = cells.findIndex(function (c) { return /amort/.test(c); });
        if (iI >= 0 && iA >= 0) { colInt = iI; colAmo = iA; }
      }
    });
    var order = dateOrder || detectDateOrder(lines.map(function (l) { var m = l.match(/\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}/); return m ? m[0] : ""; }));
    lines.forEach(function (l) {
      var dm = l.match(/\d{4}-\d{2}-\d{2}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}/);
      if (!dm) return;
      var date = parseDate(dm[0], order);
      if (!date) return;
      var rest = l.slice(l.indexOf(dm[0]) + dm[0].length);
      var nums = (rest.match(/-?\(?[\d.]+(,\d+)?\)?/g) || []).map(parseNum).filter(isNum);
      if (nums.length < 2) { warnings.push("Fila sin renta y amortización: " + l); return; }
      flows.push({ date: date, int: Math.abs(nums[colInt] || 0), amo: Math.abs(nums[colAmo] || 0) });
    });
    flows.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var dups = flows.filter(function (f, i) { return i && f.date === flows[i - 1].date; });
    if (dups.length) warnings.push("Hay fechas repetidas: revisá la tabla.");
    var sumAmo = flows.reduce(function (s, f) { return s + f.amo; }, 0), scaled = false;
    if (sumAmo > 0 && sumAmo <= 1.0001) { flows.forEach(function (f) { f.int *= 100; f.amo *= 100; }); scaled = true; sumAmo *= 100; warnings.push("Los montos parecían por cada 1 de valor nominal: se pasaron a cada 100."); }
    if (sumAmo > 100.5) warnings.push("La suma de amortizaciones da " + sumAmo.toFixed(2) + " (más de 100): revisá que los montos sean por cada 100 de valor nominal original.");
    flows.forEach(function (f) { f.int = Math.round(f.int * 1e6) / 1e6; f.amo = Math.round(f.amo * 1e6) / 1e6; });
    return { flows: flows, warnings: warnings, sumAmo: Math.round(sumAmo * 1e4) / 1e4, scaled: scaled };
  }

  /* ---------- filas extraídas por la IA ----------
   * La IA devuelve {filas:[{fecha, tipo, activo, cantidad, precio, importe, comision, moneda, nota}]} con números ya convertidos.
   * Se pasan al mismo formato de filas del extracto para validarlas con buildOps. */
  var AI_TYPES = { compra: "buy", venta: "sell", dividendo: "dividend", renta: "coupon", amortizacion: "amortization", deposito: "deposit", retiro: "withdrawal", comision: "fee", compra_dolar: "exchange", venta_dolar: "exchange", saldo_inicial: "opening" };
  var AI_MAP = { date: 0, type: 1, ticker: 2, qty: 3, price: 4, amount: 5, fees: 6, currency: 7, note: 8 };
  function aiRows(result, defaults) {
    defaults = defaults || {};
    var filas = (result && Array.isArray(result.filas)) ? result.filas : (Array.isArray(result) ? result : []);
    var rows = [["fecha", "tipo", "activo", "cantidad", "precio", "importe", "comision", "moneda", "nota"]];
    filas.forEach(function (f) {
      if (!f || typeof f !== "object") return;
      var tipo = norm(f.tipo).replace(/\s+/g, "_");
      if (tipo === "saldo_inicial" || defaults.forceOpening) tipo = "saldo_inicial";
      var n = function (x) { return typeof x === "number" ? x : parseNum(x); };
      rows.push([f.fecha || defaults.fecha || "", tipo, String(f.activo || "").toUpperCase(), n(f.cantidad), n(f.precio), n(f.importe), n(f.comision), f.moneda || defaults.moneda || "", f.nota || ""]);
    });
    return rows;
  }

  /* ---------- Movimientos de cuenta (cobros, vencimientos y comisiones en dólares) ----------
   * IOL ("Movimientos": Tipo de Movimiento, Tipo de Cuenta, Moneda, Monto…) y Balanz ("movimientos": Descripcion, Ticker, Moneda, Importe…).
   * Las compras y ventas NO salen de acá (vienen de "Operaciones finalizadas" / "Boletos"); de IOL se toman sus montos en dólares
   * para completar la comisión en dólares que el extracto de operaciones no trae. El efectivo (depósitos, extracciones,
   * cauciones, fondos, créditos) queda afuera: la app no lo lleva.
   * Devuelve { format, rows (formato normalizado, como aiRows), trades: [{date, side, qty, usd, ars, raw}], ignored: {texto: n}, review: [texto] } o null. */
  function movFormat(rows) {
    for (var i = 0; i < Math.min(rows.length, 8); i++) {
      var h = (rows[i] || []).map(function (c) { return norm(c); });
      if (h.indexOf("tipo de movimiento") >= 0 && h.indexOf("tipo de cuenta") >= 0) return { kind: "iol", header: i, h: h };
      if (h.indexOf("descripcion") >= 0 && h.indexOf("importe") >= 0 && h.indexOf("tipo de instrumento") >= 0) return { kind: "balanz", header: i, h: h };
    }
    return null;
  }
  function movCurrency(v) {
    var s = norm(v);
    if (/cable/.test(s)) return "USD_CABLE";
    if (/us\$|dolar|usd|u\$s/.test(s)) return "USD_MEP";
    return "ARS";
  }
  function isoDate(v) {
    if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
    if (typeof v === "number" && v > 20000 && v < 80000) { var d = new Date(Math.round((v - 25569) * 864e5)); return d.toISOString().slice(0, 10); }
    var s = String(v == null ? "" : v).trim();
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return m[1] + "-" + m[2] + "-" + m[3];
    return parseDate(s, "dmy");
  }
  function movementRows(rawRows) {
    var f = movFormat(rawRows || []);
    if (!f) return null;
    var col = function (name) { return f.h.indexOf(name); };
    var data = rawRows.slice(f.header + 1).filter(function (r) { return r && r.some(function (c) { return String(c).trim() !== ""; }); });
    var out = [["fecha", "tipo", "activo", "cantidad", "precio", "importe", "comision", "moneda", "nota"]], trades = [], ignored = {}, review = [];
    var r2 = function (x) { return Math.round(x * 100) / 100; };
    var ign = function (t) { ignored[t] = (ignored[t] || 0) + 1; };
    var groups = {}, order = [];
    var put = function (key, rec) { if (!groups[key]) { groups[key] = []; order.push(key); } groups[key].push(rec); };
    if (f.kind === "iol") {
      var cT = col("tipo de movimiento"), cD = col("fecha de concertacion"), cQ = col("cantidad"), cM = col("moneda"), cA = col("monto"), cN = col("nro. de movimiento");
      data.forEach(function (r) {
        var t = String(r[cT] || "").trim(), d = isoDate(r[cD]), q = parseNum(r[cQ]) || 0, cur = movCurrency(r[cM]), a = parseNum(r[cA]) || 0;
        var m = /^(Pago de renta|Pago de dividendos|Pago de amortizaci[oó]n|Compra de|Venta de|Licitaci[oó]n)\s*(\S*)$/i.exec(t);
        if (!m || !d) { ign(t.replace(/\s+\S+$/, "").replace(/\d+/g, "").trim() || "(vacío)"); return; }
        var kind = norm(m[1]), tk = (m[2] || "").toUpperCase();
        if (/^(compra de|venta de|licitacion)/.test(kind)) { put("T|" + d + "|" + kind + "|" + tk + "|" + Math.abs(q), { cur: cur, a: a, q: q, kind: kind, tk: tk, d: d, n: r[cN] }); return; }
        put("I|" + d + "|" + kind + "|" + tk, { cur: cur, a: a, q: q, kind: kind, tk: tk, d: d, n: r[cN] });
      });
      order.forEach(function (key) {
        var g = groups[key], k0 = g[0], usd = g.filter(function (x) { return x.cur !== "ARS"; }), ars = g.filter(function (x) { return x.cur === "ARS"; });
        var sum = function (l) { return l.reduce(function (s, x) { return s + x.a; }, 0); };
        if (key.charAt(0) === "T") {
          if (!usd.length) return; // operación en pesos: el extracto de operaciones ya trae su comisión
          trades.push({ date: k0.d, side: /^venta/.test(k0.kind) ? "sell" : "buy", qty: Math.abs(k0.q || g.reduce(function (m, x) { return Math.max(m, Math.abs(x.q)); }, 0)), usd: Math.abs(sum(usd)), ars: Math.abs(sum(ars)), currency: usd[0].cur, raw: (k0.kind === "licitacion" ? "Licitación" : k0.kind.replace(/^./, function (c) { return c.toUpperCase(); }) + " " + k0.tk) });
          return;
        }
        var note = "IOL movimientos";
        if (/^pago de amortizacion/.test(k0.kind)) {
          var vn = Math.abs(g.reduce(function (s, x) { return s + x.q; }, 0));
          var main = usd.filter(function (x) { return x.a > 0; }).length ? usd : ars;
          out.push([k0.d, "amortizacion", k0.tk, vn || "", "", r2(sum(main.filter(function (x) { return x.a > 0; }))), "", main[0].cur, note]);
          return;
        }
        var isDiv = /dividendos/.test(k0.kind);
        var pos = g.filter(function (x) { return x.a > 0; });
        if (!pos.length) {
          if (isDiv && g.some(function (x) { return x.q > 0; })) review.push("Dividendo en acciones de " + k0.tk + " del " + k0.d.split("-").reverse().join("/") + " (" + g.reduce(function (m, x) { return Math.max(m, x.q); }, 0) + " acciones): cargalo como “Cambio de ratio” si todavía no está.");
          else ign(k0.kind);
          return;
        }
        var pc = pos[0].cur, gross = sum(pos), ret = Math.abs(sum(g.filter(function (x) { return x.a < 0 && x.cur === "ARS"; })));
        out.push([k0.d, isDiv ? "dividendo" : "renta", k0.tk, "", "", r2(gross), pc !== "ARS" && ret ? r2(ret) : "", pc, note]);
      });
    } else {
      var bD = col("descripcion"), bT = col("ticker"), bF = col("concertacion"), bQ = col("cantidad"), bM = col("moneda"), bI = col("importe");
      data.forEach(function (r) {
        var desc = String(r[bD] || "").trim(), tk = String(r[bT] || "").trim().toUpperCase(), d = isoDate(r[bF]), q = parseNum(r[bQ]) || 0, cur = movCurrency(r[bM]), a = parseNum(r[bI]) || 0;
        var head = desc.split("/")[0].trim(), nh = norm(head), nd = norm(desc);
        if (!d) { ign(head || "(vacío)"); return; }
        if (/^dividendo en efectivo/.test(nh)) return put("D|" + d + "|" + tk, { cur: cur, a: a, d: d, tk: tk, k: "div" });
        if (/^renta y amortizacion/.test(nh)) return put("A|" + d + "|" + tk, { cur: cur, a: a, q: q, d: d, tk: tk, k: "amort" });
        if (/^amortizacion/.test(nh)) return put("A|" + d + "|" + tk, { cur: cur, a: a, q: q, d: d, tk: tk, k: "amort" });
        if (/^renta/.test(nh) && tk) return put("R|" + d + "|" + tk, { cur: cur, a: a, d: d, tk: tk, k: "coupon" });
        var mm = /(pago de dividendos|retencion de impuestos)\s*-\s*(\S+)$/.exec(nd);
        if (/^movimiento manual/.test(nh) && mm) return put("X|" + d + "|" + mm[2].toUpperCase(), { cur: cur, a: a, d: d, tk: mm[2].toUpperCase(), k: "divx" });
        if (/^movimiento manual/.test(nh) && /ret iigg y bbpp\s*-\s*(\S+)/.test(nd)) { var t2 = /ret iigg y bbpp\s*-\s*(\S+)/.exec(nd)[1].toUpperCase(); return put("D|" + d + "|" + t2, { cur: cur, a: a, d: d, tk: t2, k: "ret" }); }
        if (/^dividendo en acciones/.test(nh)) { review.push("Dividendo en acciones de " + tk + " del " + d.split("-").reverse().join("/") + " (" + q + " acciones): cargalo como “Cambio de ratio” si todavía no está."); return; }
        if (/^boleto/.test(nh)) return ign("Boleto (las compras y ventas se importan desde el archivo de Boletos)");
        if (tk && q && a && !/^(liquidacion de rescate|rescate a|liquidacion de suscripcion|suscripcion desde|operacion diferida|liquidacion de operacion diferida)/.test(nh) && !/^movimiento manual/.test(nh)) {
          review.push("Movimiento sin reconocer: «" + desc.slice(0, 90) + "» del " + d.split("-").reverse().join("/") + " (" + q + " de " + tk + ", " + a + "). Si es un canje, una adquisición o un vencimiento, cargalo a mano.");
          return;
        }
        if (/conversion/.test(nd) && /^movimiento manual/.test(nh) && tk) { review.push("Canje o conversión de " + tk + " del " + d.split("-").reverse().join("/") + ": revisá que esté cargado (costo y unificación)."); return; }
        ign(head.replace(/\d+/g, "").trim() || "(vacío)");
      });
      order.forEach(function (key) {
        var g = groups[key], k0 = g[0], sum = function (l) { return l.reduce(function (s, x) { return s + x.a; }, 0); };
        var pos = g.filter(function (x) { return x.a > 0 && x.k !== "ret"; });
        if (key.charAt(0) === "X") { // dividendos de acciones del exterior: neto de la retención (misma moneda)
          if (!pos.length) return;
          out.push([k0.d, "dividendo", k0.tk, "", "", r2(sum(g)), "", pos[0].cur, "Balanz movimientos · neto de la retención en EE.UU."]);
          return;
        }
        if (key.charAt(0) === "A") {
          var vn = Math.abs(g.reduce(function (s, x) { return s + (x.q || 0); }, 0)), cobro = pos.length ? pos : g;
          out.push([k0.d, "amortizacion", k0.tk, vn || "", "", r2(Math.abs(sum(cobro))), "", cobro[0].cur, "Balanz movimientos"]);
          return;
        }
        if (!pos.length) { if (g.some(function (x) { return x.k === "ret"; })) review.push("Retención de " + k0.tk + " del " + k0.d.split("-").reverse().join("/") + " sin dividendo ese día: cargala como comisión/gasto si corresponde."); return; }
        var pc = pos[0].cur, gross = sum(pos), ret = Math.abs(sum(g.filter(function (x) { return x.a < 0 && x.cur === "ARS"; })));
        out.push([k0.d, key.charAt(0) === "R" ? "renta" : "dividendo", k0.tk, "", "", r2(gross), ret ? r2(ret) : "", pc, "Balanz movimientos" + (g.some(function (x) { return x.k === "ret"; }) ? " · retención IIGG y BBPP descontada" : "")]);
      });
    }
    return { format: f.kind, rows: out, trades: trades, ignored: ignored, review: review };
  }


  /* ---------- páginas web guardadas (.html y .mhtml de Chrome "Guardar como") ---------- */
  // Bytes → texto. Sin TextDecoder (tests viejos), latin1.
  function decodeBytes(bytes, charset) {
    var cs = String(charset || "utf-8").toLowerCase();
    if (typeof TextDecoder === "function") {
      try { var t = new TextDecoder(cs).decode(bytes); if (cs === "utf-8" && t.indexOf("\ufffd") >= 0) return new TextDecoder("windows-1252").decode(bytes); return t; } catch (e) { /* charset desconocido */ }
    }
    var out = ""; for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]); return out;
  }
  // Texto "binario" (un carácter por byte) → bytes.
  function binToBytes(bin) { var b = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i) & 255; return b; }
  function qpDecode(body) {
    var s = body.replace(/=\r?\n/g, ""), out = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c === "=" && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 1, 2))) { out.push(parseInt(s.substr(i + 1, 2), 16)); i += 2; }
      else out.push(s.charCodeAt(i) & 255);
    }
    return new Uint8Array(out);
  }
  function b64Decode(body) {
    var clean = body.replace(/[^A-Za-z0-9+/=]/g, "");
    if (typeof atob === "function") return binToBytes(atob(clean));
    return new Uint8Array(Buffer.from(clean, "base64"));
  }
  // MHTML (una página con sus recursos en un solo archivo MIME): devuelve el HTML de la página principal.
  // bin: el archivo leído byte a byte (cada carácter = un byte).
  function mhtmlToHtml(bin) {
    var m = /boundary\s*=\s*"?([^"\r\n;]+)"?/i.exec(bin.slice(0, 4000));
    if (!m) return null;
    var parts = bin.split("--" + m[1]);
    for (var i = 1; i < parts.length; i++) {
      var part = parts[i], sep = /\r?\n\r?\n/.exec(part);
      if (!sep) continue;
      var head = part.slice(0, sep.index), body = part.slice(sep.index + sep[0].length);
      if (!/content-type:\s*text\/html/i.test(head)) continue;
      var enc = (/content-transfer-encoding:\s*([\w-]+)/i.exec(head) || [])[1] || "", cs = (/charset\s*=\s*"?([\w-]+)/i.exec(head) || [])[1];
      var bytes = /quoted-printable/i.test(enc) ? qpDecode(body) : /base64/i.test(enc) ? b64Decode(body) : binToBytes(body);
      var html = decodeBytes(bytes, cs || "utf-8");
      if (!cs) { var meta = /<meta[^>]+charset\s*=\s*"?([\w-]+)/i.exec(html.slice(0, 3000)); if (meta && !/utf-?8/i.test(meta[1])) html = decodeBytes(bytes, meta[1]); }
      return html;
    }
    return null;
  }
  var ENT = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", ntilde: "ñ", Ntilde: "Ñ", uuml: "ü", Uuml: "Ü", iquest: "¿", iexcl: "¡", ordm: "º", ordf: "ª", deg: "°", euro: "€", ndash: "–", mdash: "—", hellip: "…" };
  function decodeEntities(t) {
    return t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (all, e) {
      if (e.charAt(0) === "#") { var n = e.charAt(1).toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return isFinite(n) && n > 0 ? String.fromCodePoint(n) : all; }
      return Object.prototype.hasOwnProperty.call(ENT, e) ? ENT[e] : all;
    });
  }
  // Filas de todas las tablas de una página (texto de cada celda; colspan se completa con celdas vacías).
  function htmlRows(html) {
    var s = String(html || "").replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|template|svg|noscript)\b[\s\S]*?<\/\1\s*>/gi, "");
    var chunks = s.split(/<tr\b[^>]*>/i), rows = [];
    for (var i = 1; i < chunks.length; i++) {
      var tr = chunks[i].split(/<\/tr\s*>|<\/table\s*>/i)[0], cells = [], re = /<(td|th)\b([^>]*)>([\s\S]*?)(?=<(?:td|th)\b|<\/t[dh]\s*>|$)/gi, c;
      while ((c = re.exec(tr))) {
        var txt = decodeEntities(c[3].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, " ")).replace(/[\s\u00a0]+/g, " ").trim();
        cells.push(txt);
        var span = /colspan\s*=\s*["']?(\d+)/i.exec(c[2]), n = span ? Math.min(parseInt(span[1], 10), 30) : 1;
        for (var k = 1; k < n; k++) cells.push("");
      }
      if (cells.some(function (x) { return x; })) rows.push(cells);
    }
    return rows;
  }
  // Texto visible de una página (para pasársela a la IA si no hay tablas legibles).
  function htmlText(html) {
    return decodeEntities(String(html || "").replace(/<(script|style|template|svg|noscript|head)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<\/(p|div|tr|li|h\d)>/gi, "\n").replace(/<[^>]*>/g, " ")).replace(/[ \t\u00a0]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  }
  // Archivo de página guardada (bin = un carácter por byte) → { html, rows }. Acepta .mhtml/.mht y .html/.htm.
  function webPageRows(bin) {
    var html = /^\s*(From:|MIME-Version:|Content-Type:\s*multipart)/i.test(bin.slice(0, 800)) ? mhtmlToHtml(bin) : decodeBytes(binToBytes(bin), (/<meta[^>]+charset\s*=\s*"?([\w-]+)/i.exec(bin.slice(0, 3000)) || [])[1] || "utf-8");
    if (html == null) return null;
    return { html: html, rows: htmlRows(html) };
  }
  // Primera fila de encabezados de operaciones (fecha + al menos dos columnas más) dentro de una página con otras tablas.
  function findHeaderRowAny(rows, max) {
    for (var i = 0; i < Math.min(rows.length, max || 300); i++) { var m = guessColumns(rows[i].map(String)); if (Object.keys(m).length >= 3 && m.date != null) return i; }
    return -1;
  }
  // Tenencia de un broker desde una tabla (Excel, CSV o página guardada): [{t, q, usd?}].
  // Busca la fila de encabezados con ticker y cantidad; el ticker puede venir con la descripción ("BABAD Cedear Alibaba…").
  // usd: el valor de la fila si la columna de valor está en dólares (US$, u$s).
  var VALUE_COLS = ["valorizado", "v. actual", "valor actual", "valuacion", "monto valorizado", "tenencia valorizada", "valor de mercado"];
  function holdingRows(rows) {
    var hi = -1, map = null;
    for (var i = 0; i < Math.min(rows.length, 300); i++) { var m = guessColumns((rows[i] || []).map(String)); if (m.ticker != null && m.qty != null) { hi = i; map = m; break; } }
    if (hi < 0) return null;
    var H = rows[hi].map(norm), vi = -1;
    VALUE_COLS.some(function (kw) { for (var j = 0; j < H.length; j++) if (H[j] === kw || H[j].indexOf(kw) === 0) { vi = j; return true; } return false; });
    var out = [];
    rows.slice(hi + 1).forEach(function (r) {
      var raw = String(r[map.ticker] == null ? "" : r[map.ticker]).trim(), t = isPlainTicker(raw) ? raw : raw.split(/\s+/)[0];
      if (!isPlainTicker(t)) return;
      var q = parseNum(r[map.qty]);
      if (!(q > 0)) return;
      var row = { t: t.toUpperCase(), q: q };
      if (vi >= 0) { var c = String(r[vi] == null ? "" : r[vi]); if (/u\$s|us\$|usd/i.test(c)) { var v = parseNum(c); if (v != null) row.usd = v; } }
      out.push(row);
    });
    return out;
  }

  var api = { mhtmlToHtml: mhtmlToHtml, htmlRows: htmlRows, htmlText: htmlText, webPageRows: webPageRows, holdingRows: holdingRows, findHeaderRowAny: findHeaderRowAny, AI_TYPES: AI_TYPES, AI_MAP: AI_MAP, aiRows: aiRows, norm: norm, parseNum: parseNum, parseDate: parseDate, detectDateOrder: detectDateOrder, splitCSV: splitCSV, guessColumns: guessColumns, findHeaderRow: findHeaderRow, guessType: guessType, guessCurrency: guessCurrency, buildOps: buildOps, pickTickerColumns: pickTickerColumns, cleanId: cleanId, suggestSymbol: suggestSymbol, originTicker: originTicker, movementRows: movementRows, movFormat: movFormat, isPlainTicker: isPlainTicker, titleName: titleName, KNOWN: KNOWN, parseFlows: parseFlows, COLS: COLS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Importer = api;
})(typeof window !== "undefined" ? window : this);
