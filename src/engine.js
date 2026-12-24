/* Motor de cálculo de Cartera JM.
 * JavaScript puro, sin dependencias ni acceso a datos: recibe el estado (activos, operaciones,
 * precios, tipos de cambio) y devuelve posiciones, resultados y efectivo. Moneda de medición: USD MEP.
 * Funciona en el navegador (window.Engine) y en Node (module.exports) para los tests.
 */
(function (root) {
  "use strict";

  var EPS = 1e-9;
  var CURRENCIES = ["ARS", "USD_MEP", "USD_CABLE"];
  var OP_TYPES = ["buy", "sell", "opening", "dividend", "coupon", "amortization", "deposit", "withdrawal", "fee", "split", "exchange"];
  var ASSET_TYPES = ["cedear", "cedear_etf", "accion_ar", "accion_usa", "bono", "on", "letra", "fci", "otro"];

  function isNum(x) { return typeof x === "number" && isFinite(x); }
  function num(x) { return isNum(x) ? x : (typeof x === "string" && x.trim() !== "" && isFinite(+x) ? +x : null); }
  function round(x, d) { if (!isNum(x)) return x; var f = Math.pow(10, d == null ? 8 : d); return Math.round(x * f) / f; }

  /* ---------- Tipo de cambio ---------- */

  // fxSeries: { "YYYY-MM-DD": { mep, ccl } }. Devuelve el último registro con fecha <= date.
  // Fechas ordenadas de una serie {fecha: dato}, en caché (las series no se modifican: cada lectura de la base trae objetos nuevos).
  var SORTED = typeof WeakMap === "function" ? new WeakMap() : null;
  function sortedDates(series, ok, tag) {
    var m = SORTED && SORTED.get(series), c = m && m[tag];
    if (!c) {
      c = Object.keys(series).filter(function (d) { return ok(series[d]); }).sort();
      if (SORTED) { if (!m) { m = {}; SORTED.set(series, m); } m[tag] = c; }
    }
    return c;
  }
  function validP(x) { return x && isNum(num(x.p)); }
  function lastOnOrBefore(arr, date) { // índice de la última fecha <= date, o -1
    var lo = 0, hi = arr.length - 1, r = -1;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (arr[mid] <= date) { r = mid; lo = mid + 1; } else hi = mid - 1; }
    return r;
  }
  function fxAt(fxSeries, date) {
    if (!fxSeries) return null;
    var ds = sortedDates(fxSeries, function (x) { return !!x; }, "fx"), i = lastOnOrBefore(ds, date);
    if (i < 0) return null;
    var bestDate = ds[i], best = fxSeries[bestDate];
    return { date: bestDate, mep: num(best.mep), ccl: num(best.ccl), src: best.src || null };
  }

  // Convierte un monto a USD MEP. fx = { mep, ccl } (pesos por dólar). Devuelve null si falta el dato.
  function toUSD(amount, currency, fx) {
    if (!isNum(amount)) return null;
    if (currency === "USD_MEP") return amount;
    if (currency === "ARS") return fx && isNum(fx.mep) && fx.mep > 0 ? amount / fx.mep : null;
    if (currency === "USD_CABLE") return fx && isNum(fx.mep) && isNum(fx.ccl) && fx.mep > 0 ? amount * fx.ccl / fx.mep : null;
    return null;
  }
  // Monto en pesos (para mostrar el PPP en ARS).
  function toARS(amount, currency, fx) {
    if (!isNum(amount)) return null;
    if (currency === "ARS") return amount;
    if (currency === "USD_MEP") return fx && isNum(fx.mep) ? amount * fx.mep : null;
    if (currency === "USD_CABLE") return fx && isNum(fx.ccl) ? amount * fx.ccl : null;
    return null;
  }

  /* ---------- Precios ---------- */

  // priceSeries: { "YYYY-MM-DD": { p, src, ... } } -> último precio con fecha <= date
  function priceAt(priceSeries, date) {
    if (!priceSeries) return null;
    var ds = sortedDates(priceSeries, validP, "p"), i = lastOnOrBefore(ds, date);
    if (i < 0) return null;
    var bestDate = ds[i], r = priceSeries[bestDate];
    return { date: bestDate, p: num(r.p), src: r.src || null, status: r.st || r.status || null, k: num(r.k) || 1, chk: r.chk || null, url: r.url || null };
  }

  function priceFactor(asset) {
    if (!asset) return 1;
    if (isNum(asset.priceFactor) && asset.priceFactor > 0) return asset.priceFactor;
    return asset.type === "bono" || asset.type === "on" || asset.type === "letra" ? 0.01 : 1;
  }

  /* ---------- Orden de las operaciones ---------- */

  function sortOps(ops) {
    return ops.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      var sa = isNum(a.seq) ? a.seq : 0, sb = isNum(b.seq) ? b.seq : 0;
      if (sa !== sb) return sa - sb;
      return String(a.id || "") < String(b.id || "") ? -1 : 1;
    });
  }

  function opFx(op) { return { mep: num(op.fxMep), ccl: num(op.fxCcl) }; }

  /* ---------- Validación de una operación aislada ---------- */

  var LABEL = {
    buy: "Compra", sell: "Venta", opening: "Saldo inicial", dividend: "Dividendo", coupon: "Renta / cupón",
    amortization: "Amortización", deposit: "Depósito", withdrawal: "Retiro", fee: "Comisión o gasto",
    split: "Cambio de ratio", exchange: "Compra/venta de dólares"
  };

  function validateShape(op, assets) {
    var e = [];
    if (!op || OP_TYPES.indexOf(op.type) < 0) { e.push("Elegí el tipo de operación."); return e; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(op.date || "")) e.push("La fecha no es válida.");
    if (!op.broker) e.push("Elegí el broker.");
    var needsAsset = ["buy", "sell", "opening", "dividend", "coupon", "amortization", "split"].indexOf(op.type) >= 0;
    if (needsAsset) {
      if (!op.assetId) e.push("Elegí el activo.");
      else if (assets && !assets[op.assetId]) e.push("El activo " + op.assetId + " no está en el catálogo.");
    }
    var cur = op.currency;
    if (op.type !== "split" && op.type !== "exchange" && CURRENCIES.indexOf(cur) < 0) e.push("Elegí la moneda.");
    if (["buy", "sell", "opening"].indexOf(op.type) >= 0) {
      if (!(num(op.qty) > 0)) e.push("La cantidad tiene que ser mayor que cero.");
      if (!(num(op.price) > 0)) e.push(op.type === "opening" ? "El precio promedio de compra tiene que ser mayor que cero." : "El precio tiene que ser mayor que cero.");
    }
    if (["dividend", "coupon", "deposit", "withdrawal", "fee"].indexOf(op.type) >= 0 && !(num(op.amount) > 0)) e.push("El monto tiene que ser mayor que cero.");
    if (op.type === "amortization") {
      if (!(num(op.amount) > 0)) e.push("El monto cobrado tiene que ser mayor que cero.");
      if (!(num(op.qty) > 0)) e.push("Indicá cuántos nominales se amortizaron.");
    }
    if (op.type === "split" && !(num(op.factor) > 0)) e.push("El factor tiene que ser mayor que cero (ej. 2 si cada CEDEAR pasa a ser 2).");
    if (op.fees != null && op.fees !== "" && !(num(op.fees) >= 0)) e.push("La comisión no puede ser negativa.");
    if (op.type === "exchange") {
      if (CURRENCIES.indexOf(op.fromCurrency) < 0 || CURRENCIES.indexOf(op.toCurrency) < 0) e.push("Elegí las monedas de origen y destino.");
      else if (op.fromCurrency === op.toCurrency) e.push("Las monedas de origen y destino tienen que ser distintas.");
      if (!(num(op.fromAmount) > 0) || !(num(op.toAmount) > 0)) e.push("Indicá los dos montos de la operación de cambio.");
    }
    // tipo de cambio necesario para valuar en USD MEP
    var curs = op.type === "exchange" ? [op.fromCurrency, op.toCurrency] : [cur];
    if (op.type !== "split") {
      if (curs.indexOf("ARS") >= 0 && !(num(op.fxMep) > 0) && op.type !== "exchange") e.push("Falta el dólar MEP de ese día.");
      if (curs.indexOf("USD_CABLE") >= 0 && (!(num(op.fxMep) > 0) || !(num(op.fxCcl) > 0))) e.push("Para operaciones en dólar cable hacen falta el MEP y el CCL de ese día.");
    }
    return e;
  }

  /* ---------- Cálculo principal ---------- */

  function emptyLot() { return { qty: 0, prin: 0, costUSD: 0, costARS: 0, costARSok: true }; }

  function newAssetSummary(id) {
    return {
      assetId: id, qty: 0, costUSD: 0, costARS: 0, costARSok: true,
      realizedUSD: 0, incomeUSD: 0, feesUSD: 0, investedUSD: 0, proceedsUSD: 0,
      firstDate: null, lastDate: null, closedDate: null, brokers: {}, flows: [], opCount: 0
    };
  }

  function addCash(cash, broker, currency, amt) {
    if (!cash[broker]) cash[broker] = { ARS: 0, USD_MEP: 0, USD_CABLE: 0 };
    cash[broker][currency] = round((cash[broker][currency] || 0) + amt, 8);
  }

  /*
   * state = { assets: {id: asset}, ops: [op], prices: {id: {date: {p}}}, fx: {date: {mep, ccl}} }
   * opts  = { asOf: "YYYY-MM-DD" }
   */

  /* Unificación de activos: un activo con mergeInto:"OTRO" (y mergeK = unidades de OTRO por 1 unidad de este)
     se cuenta como el mismo activo. Las operaciones se remapean (cantidad × k, precio ÷ k) y todo el motor las ve unificadas.
     Ej.: acción de origen KO.E → CEDEAR KO con ratio 5: mergeK 5. DIS y DISN (mismo CEDEAR, dos tickers): mergeK 1. */
  function canonId(assets, id) {
    var seen = 0, a = assets && assets[id];
    while (a && a.mergeInto && assets[a.mergeInto] && a.mergeInto !== id && seen < 5) { id = a.mergeInto; a = assets[id]; seen++; }
    return id;
  }
  function mergeFactor(assets, id) {
    var k = 1, seen = 0, a = assets && assets[id];
    while (a && a.mergeInto && assets[a.mergeInto] && a.mergeInto !== id && seen < 5) { var kk = +a.mergeK; k *= (isFinite(kk) && kk > 0 ? kk : 1); id = a.mergeInto; a = assets[id]; seen++; }
    return k;
  }

  /* ids que se cuentan como el activo `id` (él mismo y los que se unificaron a él) */
  function mergedGroup(assets, id) {
    var out = [id];
    Object.keys(assets || {}).forEach(function (k) { if (k !== id && canonId(assets, k) === id) out.push(k); });
    return out;
  }
  /* Sugerencias de unificación entre activos del catálogo. Devuelve [{from, to, k, reason, needRatio}]:
     "from" pasa a contarse como "to"; k = unidades de "to" por 1 unidad de "from".
     Reglas: sufijo .E (acción de origen) con su CEDEAR base; sufijo D/C (versión dólar/cable del mismo CEDEAR); mismo subyacente. */
  function suggestMerges(assets, counts) {
    counts = counts || {};
    var ids = Object.keys(assets || {}), out = [], taken = {};
    var isCed = function (a) { return a && (a.type === "cedear" || a.type === "cedear_etf"); };
    var ratio = function (a) { var r = +a.ratio; return r > 0 ? r : null; };
    var push = function (from, to, k, reason, need) { if (taken[from] || from === to) return; taken[from] = 1; out.push({ from: from, to: to, k: k, reason: reason, needRatio: !!need }); };
    ids.forEach(function (id) {
      var a = assets[id]; if (!a || a.mergeInto) return;
      var m = /^(.+)\.E$/.exec(id);
      if (m && assets[m[1]] && !assets[m[1]].mergeInto) { var t = assets[m[1]], r = ratio(t); push(id, t.id || m[1], r || 1, "Es la acción de origen de " + m[1] + " (el CEDEAR)", !r); }
    });
    ids.forEach(function (id) {
      var a = assets[id]; if (!a || a.mergeInto || taken[id]) return;
      var m = /^(.{2,})([DC])$/.exec(id);
      if (m && assets[m[1]] && !assets[m[1]].mergeInto && isCed(a) && isCed(assets[m[1]])) push(id, m[1], 1, "Mismo CEDEAR que " + m[1] + " en su versión " + (m[2] === "D" ? "dólar MEP" : "dólar cable"), false);
    });
    var byUnd = {};
    ids.forEach(function (id) { var a = assets[id]; if (!a || a.mergeInto || taken[id] || !isCed(a) || !a.underlying) return; (byUnd[a.underlying] = byUnd[a.underlying] || []).push(a); });
    Object.keys(byUnd).forEach(function (u) {
      var g = byUnd[u]; if (g.length < 2) return;
      g.sort(function (x, y) { return (counts[y.id] || 0) - (counts[x.id] || 0) || (x.id < y.id ? -1 : 1); });
      var to = g[0];
      g.slice(1).forEach(function (a) { var rf = ratio(a), rt = ratio(to), k = rf && rt ? rt / rf : 1; push(a.id, to.id, k, "Mismo subyacente (" + u + ") que " + to.id, !(rf && rt)); });
    });
    return out.filter(function (x) { return !(assets[x.to] && assets[x.to].mergeInto === x.from); });
  }
  var UCACHE = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function unify(state) {
    var assets = state.assets || {}, ops = state.ops || [], any = false, id;
    for (id in assets) if (assets[id] && assets[id].mergeInto) { any = true; break; }
    if (!any) return state;
    // Se cachean solo las operaciones convertidas (dependen de ops y assets). El resto del estado
    // (precios, dólar, benchmarks) se toma siempre del estado actual: llegan en otro momento que las operaciones.
    var hit = UCACHE && UCACHE.get(ops);
    if (hit && hit.assets === assets) return Object.assign({}, state, { ops: hit.mapped });
    var mapped = ops.map(function (o) {
      if (!o || !o.assetId || !assets[o.assetId] || !assets[o.assetId].mergeInto) return o;
      var c = canonId(assets, o.assetId); if (c === o.assetId) return o;
      var k = mergeFactor(assets, o.assetId), n = Object.assign({}, o, { assetId: c, mergedFrom: o.assetId });
      if ((o.type === "buy" || o.type === "sell" || o.type === "opening") && k !== 1) { n.qty = num(o.qty) * k; n.price = num(o.price) / k; }
      return n;
    });
    var out = Object.assign({}, state, { ops: mapped });
    if (UCACHE) UCACHE.set(ops, { assets: assets, mapped: mapped });
    return out;
  }

  function compute(state, opts) {
    state = unify(state);
    opts = opts || {};
    var assets = state.assets || {}, prices = state.prices || {};
    var asOf = opts.asOf || new Date().toISOString().slice(0, 10);
    var ops = sortOps((state.ops || []).filter(function (o) { return o && o.date <= asOf; }));
    var lots = {};            // lots[assetId][broker] = lot
    var summ = {};            // summ[assetId] = summary
    var cash = {};            // cash[broker][currency]
    var errors = [];          // {opId, message}
    var feesUnassignedUSD = 0;
    var flowsAll = [];        // aportes/retiros de la cartera (para rendimiento, etapa 2)
    var realizations = [];    // detalle de cada venta y amortización (etapa 6: reporte anual)

    function lot(a, b) { lots[a] = lots[a] || {}; lots[a][b] = lots[a][b] || emptyLot(); return lots[a][b]; }
    // Tipo de cambio para pasar a pesos: el de la operación y, si no lo trae (operaciones en dólares), el registrado para esa fecha (hasta 4 días antes).
    function arsFx(op) { return fxForARS(state.fx, op); }
    function sm(a) { summ[a] = summ[a] || newAssetSummary(a); return summ[a]; }
    function fail(op, msg) { errors.push({ opId: op.id, date: op.date, type: op.type, assetId: op.assetId || null, message: msg }); }

    ops.forEach(function (op) {
      var shape = validateShape(op, assets);
      if (shape.length) { fail(op, shape.join(" ")); return; }
      var fx = opFx(op), asset = assets[op.assetId], fac = priceFactor(asset);
      var fees = num(op.fees) || 0, b = op.broker, s, l, gross, feesUSD;

      switch (op.type) {
        case "buy":
        case "opening": {
          gross = num(op.qty) * num(op.price) * fac;
          var costNative = gross + fees;
          var costUSD = toUSD(costNative, op.currency, fx);
          if (costUSD === null) { fail(op, "No se pudo convertir a USD MEP (falta tipo de cambio)."); return; }
          var costARS = toARS(costNative, op.currency, arsFx(op));
          l = lot(op.assetId, b); s = sm(op.assetId);
          l.qty = round(l.qty + num(op.qty)); l.prin = round(l.prin + num(op.qty) * residualFactor(asset, op.date)); l.costUSD += costUSD;
          if (costARS === null) l.costARSok = false; else l.costARS += costARS;
          s.investedUSD += costUSD;
          if (fees) { var f1 = toUSD(fees, op.currency, fx); s.feesUSD += f1 || 0; }
          s.flows.push({ date: op.date, usd: -costUSD });
          if (!s.firstDate) s.firstDate = op.date;
          s.closedDate = null;
          if (op.type === "buy") addCash(cash, b, op.currency, -costNative);
          break;
        }
        case "sell": {
          l = lot(op.assetId, b); s = sm(op.assetId);
          var q = num(op.qty);
          if (q > l.qty + EPS) { fail(op, "Venta de " + q + " pero en " + b + " había " + round(l.qty, 6) + " de " + op.assetId + " a esa fecha."); return; }
          gross = q * num(op.price) * fac;
          var netNative = gross - fees;
          var procUSD = toUSD(netNative, op.currency, fx);
          if (procUSD === null) { fail(op, "No se pudo convertir a USD MEP (falta tipo de cambio)."); return; }
          var share = l.qty > EPS ? q / l.qty : 0;
          var costOutUSD = l.costUSD * share, costOutARS = l.costARS * share;
          var procARS = toARS(netNative, op.currency, arsFx(op));
          realizations.push({ opId: op.id, date: op.date, type: "sell", assetId: op.assetId, broker: b, qty: q, native: netNative, currency: op.currency, feesNative: fees,
            proceedsUSD: procUSD, costUSD: costOutUSD, resultUSD: procUSD - costOutUSD,
            proceedsARS: procARS, costARS: l.costARSok ? costOutARS : null, resultARS: procARS !== null && l.costARSok ? procARS - costOutARS : null });
          l.prin = round(l.prin - l.prin * share);
          l.qty = round(l.qty - q); l.costUSD -= costOutUSD; l.costARS -= costOutARS;
          if (l.qty < EPS) { l.qty = 0; l.prin = 0; l.costUSD = 0; l.costARS = 0; }
          s.realizedUSD += procUSD - costOutUSD;
          s.proceedsUSD += procUSD;
          if (fees) { feesUSD = toUSD(fees, op.currency, fx); s.feesUSD += feesUSD || 0; }
          s.flows.push({ date: op.date, usd: procUSD });
          addCash(cash, b, op.currency, netNative);
          break;
        }
        case "dividend":
        case "coupon": {
          s = sm(op.assetId);
          var net = num(op.amount) - fees;
          var inc = toUSD(net, op.currency, fx);
          if (inc === null) { fail(op, "No se pudo convertir a USD MEP (falta tipo de cambio)."); return; }
          s.incomeUSD += inc;
          s.flows.push({ date: op.date, usd: inc });
          addCash(cash, b, op.currency, net);
          break;
        }
        case "amortization": {
          // Los bonos argentinos cotizan por cada 100 de valor nominal ORIGINAL: la amortización devuelve capital
          // pero no cambia la cantidad de nominales. Se descuenta del capital residual y sale costo en proporción.
          l = lot(op.assetId, b); s = sm(op.assetId);
          var vn = num(op.qty);
          if (l.qty <= EPS) { fail(op, "No había tenencia de " + op.assetId + " en " + b + " para amortizar."); return; }
          if (vn > l.prin + 1e-6) { fail(op, "Amortización de " + round(vn, 4) + " de capital pero en " + b + " quedaba " + round(l.prin, 4) + " de capital residual."); return; }
          var rec = toUSD(num(op.amount) - fees, op.currency, fx);
          if (rec === null) { fail(op, "No se pudo convertir a USD MEP (falta tipo de cambio)."); return; }
          var sh = l.prin > EPS ? vn / l.prin : 0;
          var cOut = l.costUSD * sh, cOutARS = l.costARS * sh, recARS = toARS(num(op.amount) - fees, op.currency, arsFx(op));
          realizations.push({ opId: op.id, date: op.date, type: "amortization", assetId: op.assetId, broker: b, qty: vn, native: num(op.amount) - fees, currency: op.currency, feesNative: fees,
            proceedsUSD: rec, costUSD: cOut, resultUSD: rec - cOut,
            proceedsARS: recARS, costARS: l.costARSok ? cOutARS : null, resultARS: recARS !== null && l.costARSok ? recARS - cOutARS : null });
          l.prin = round(l.prin - vn); l.costUSD -= cOut; l.costARS -= l.costARS * sh;
          if (l.prin < 1e-6) { l.qty = 0; l.prin = 0; l.costUSD = 0; l.costARS = 0; }
          s.realizedUSD += rec - cOut;
          s.proceedsUSD += rec;
          s.flows.push({ date: op.date, usd: rec });
          addCash(cash, b, op.currency, num(op.amount) - fees);
          break;
        }
        case "split": {
          var f = num(op.factor), any = false;
          if (lots[op.assetId]) for (var bb in lots[op.assetId]) { lots[op.assetId][bb].qty = round(lots[op.assetId][bb].qty * f); lots[op.assetId][bb].prin = round(lots[op.assetId][bb].prin * f); any = true; }
          if (!any) { fail(op, "No había tenencia de " + op.assetId + " para aplicar el cambio de ratio."); return; }
          sm(op.assetId);
          break;
        }
        case "deposit":
          addCash(cash, b, op.currency, num(op.amount));
          var dUSD = toUSD(num(op.amount), op.currency, fx);
          flowsAll.push({ date: op.date, usd: dUSD });
          break;
        case "withdrawal":
          addCash(cash, b, op.currency, -num(op.amount));
          var wUSD = toUSD(num(op.amount), op.currency, fx);
          flowsAll.push({ date: op.date, usd: wUSD === null ? null : -wUSD });
          break;
        case "fee": {
          var feeUSD = toUSD(num(op.amount), op.currency, fx);
          if (feeUSD === null) { fail(op, "No se pudo convertir a USD MEP (falta tipo de cambio)."); return; }
          addCash(cash, b, op.currency, -num(op.amount));
          if (op.assetId && assets[op.assetId]) { s = sm(op.assetId); s.feesUSD += feeUSD; s.realizedUSD -= feeUSD; s.flows.push({ date: op.date, usd: -feeUSD }); }
          else feesUnassignedUSD += feeUSD;
          break;
        }
        case "exchange":
          addCash(cash, b, op.fromCurrency, -num(op.fromAmount));
          addCash(cash, b, op.toCurrency, num(op.toAmount));
          break;
      }
      if (op.assetId && summ[op.assetId]) { summ[op.assetId].lastDate = op.date; summ[op.assetId].opCount++; }
    });

    /* Valuación al cierre */
    var fxNow = fxAt(state.fx, asOf);
    if (fxNow && isNum(opts.maxFxAgeDays) && daysBetween(fxNow.date, asOf) > opts.maxFxAgeDays) fxNow = null;
    var positions = [], closed = [];
    var tot = { valueUSD: 0, costUSD: 0, costPricedUSD: 0, unrealizedUSD: 0, realizedUSD: 0, incomeUSD: 0, feesUSD: 0, missingPrice: [] };

    Object.keys(summ).sort().forEach(function (id) {
      var s = summ[id], asset = assets[id] || { id: id, ticker: id };
      var qty = 0, cUSD = 0, cARS = 0, cARSok = true, brokers = [];
      var lb = lots[id] || {};
      Object.keys(lb).sort().forEach(function (b) {
        var L = lb[b];
        if (L.qty > EPS) {
          qty += L.qty; cUSD += L.costUSD; cARS += L.costARS; if (!L.costARSok) cARSok = false;
          brokers.push({ broker: b, qty: round(L.qty, 8), prin: round(L.prin, 8), costUSD: round(L.costUSD, 6), ppcUSD: L.qty > 0 ? L.costUSD / L.qty : null });
        }
      });
      s.qty = round(qty, 8); s.costUSD = cUSD; s.costARS = cARSok ? cARS : null; s.brokers = brokers;
      s.ppcUSD = qty > EPS ? cUSD / qty : null;
      s.ppcARS = qty > EPS && cARSok ? cARS / qty : null;
      var fac = priceFactor(asset);
      var pr = priceAt(prices[id], asOf);
      if (pr && isNum(opts.maxPriceAgeDays) && daysBetween(pr.date, asOf) > opts.maxPriceAgeDays) pr = null;
      s.price = pr; s.valueNative = null; s.valueUSD = null; s.unrealizedUSD = null;
      if (qty > EPS) {
        if (pr) {
          var cur = asset.priceCurrency || "ARS";
          s.valueNative = qty * pr.p * fac;
          s.valueUSD = toUSD(s.valueNative, cur, fxNow);
          if (s.valueUSD !== null) s.unrealizedUSD = s.valueUSD - cUSD;
        }
        if (s.valueUSD === null) tot.missingPrice.push(id);
      } else if (!s.closedDate) {
        s.closedDate = s.lastDate;
      }
      s.totalUSD = s.realizedUSD + s.incomeUSD + (s.unrealizedUSD || 0);
      var endDate = qty > EPS ? asOf : s.closedDate;
      s.daysHeld = s.firstDate ? daysBetween(s.firstDate, endDate) : null;
      var fl = s.flows.slice();
      if (qty > EPS && s.valueUSD !== null) fl.push({ date: asOf, usd: s.valueUSD });
      s.xirr = (qty > EPS && s.valueUSD === null) ? null : xirr(fl);
      s.returnPct = s.investedUSD > 0 ? s.totalUSD / s.investedUSD : null;
      s.asset = asset;

      tot.realizedUSD += s.realizedUSD; tot.incomeUSD += s.incomeUSD; tot.feesUSD += s.feesUSD;
      if (qty > EPS) {
        positions.push(s);
        tot.costUSD += cUSD;
        if (s.valueUSD !== null) { tot.valueUSD += s.valueUSD; tot.unrealizedUSD += s.unrealizedUSD; tot.costPricedUSD += cUSD; }
      } else closed.push(s);
    });
    tot.feesUSD += feesUnassignedUSD;
    tot.realizedUSD -= feesUnassignedUSD;

    /* Efectivo */
    // La app no lleva el efectivo (settings.trackCash === false): se asume que la plata siempre está invertida.
    var trackCash = !(state.settings && state.settings.trackCash === false) && !(opts && opts.trackCash === false);
    var cashUSD = 0, cashRows = [], cashMissingFx = false, negative = [];
    Object.keys(trackCash ? cash : {}).sort().forEach(function (b) {
      CURRENCIES.forEach(function (c) {
        var v = cash[b][c];
        if (Math.abs(v) < 1e-6) return;
        var u = toUSD(v, c, fxNow);
        if (u === null) cashMissingFx = true; else cashUSD += u;
        if (v < -1e-6) negative.push({ broker: b, currency: c, amount: v });
        cashRows.push({ broker: b, currency: c, amount: round(v, 2), usd: u });
      });
    });

    positions.forEach(function (p) { p.weight = tot.valueUSD + Math.max(cashUSD, 0) > 0 && p.valueUSD !== null ? p.valueUSD / (tot.valueUSD + Math.max(cashUSD, 0)) : null; });

    return {
      asOf: asOf, fx: fxNow, positions: positions, closed: closed, byAsset: summ, errors: errors,
      cash: { rows: cashRows, usd: cashUSD, missingFx: cashMissingFx, negative: negative },
      totals: {
        valueUSD: tot.valueUSD, costUSD: tot.costUSD, unrealizedUSD: tot.unrealizedUSD,
        unrealizedPct: tot.costPricedUSD > 0 ? tot.unrealizedUSD / tot.costPricedUSD : null, costPricedUSD: tot.costPricedUSD,
        realizedUSD: tot.realizedUSD, incomeUSD: tot.incomeUSD, feesUSD: tot.feesUSD,
        cashUSD: cashUSD, totalUSD: tot.valueUSD + cashUSD, missingPrice: tot.missingPrice
      },
      portfolioFlows: flowsAll, realizations: realizations
    };
  }

  /* ---------- Fechas y TIR ---------- */

  function daysBetween(a, b) {
    var da = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
    var db = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
    return Math.round((db - da) / 86400000);
  }

  // TIR anual de flujos irregulares [{date, usd}]. Devuelve null si no hay solución confiable.
  function xirr(flows) {
    var f = flows.filter(function (x) { return isNum(x.usd) && Math.abs(x.usd) > 1e-9; });
    if (f.length < 2) return null;
    var hasNeg = f.some(function (x) { return x.usd < 0; }), hasPos = f.some(function (x) { return x.usd > 0; });
    if (!hasNeg || !hasPos) return null;
    var d0 = f.reduce(function (m, x) { return x.date < m ? x.date : m; }, f[0].date);
    var t = f.map(function (x) { return daysBetween(d0, x.date) / 365; });
    if (Math.max.apply(null, t) < 1 / 365) return null;
    function npv(r) { var s = 0; for (var i = 0; i < f.length; i++) s += f[i].usd / Math.pow(1 + r, t[i]); return s; }
    // bisección robusta en (-0.9999, 1e4)
    var lo = -0.9999, hi = 10, flo = npv(lo), fhi = npv(hi);
    var tries = 0;
    while (flo * fhi > 0 && tries < 6) { hi *= 10; fhi = npv(hi); tries++; }
    if (flo * fhi > 0) return null;
    for (var k = 0; k < 300; k++) {
      var mid = (lo + hi) / 2, fm = npv(mid);
      if (Math.abs(fm) < 1e-10 || (hi - lo) < 1e-12) return mid;
      if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
    }
    return (lo + hi) / 2;
  }


  /* ================= Etapa 2: fechas de referencia, variaciones y rendimiento ================= */

  function addDays(d, n) {
    var t = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) + n * 86400000, x = new Date(t);
    return x.getUTCFullYear() + "-" + ("0" + (x.getUTCMonth() + 1)).slice(-2) + "-" + ("0" + x.getUTCDate()).slice(-2);
  }
  function addMonths(d, n) {
    var y = +d.slice(0, 4), m = +d.slice(5, 7) - 1 + n, day = +d.slice(8, 10);
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return y + "-" + ("0" + (m + 1)).slice(-2) + "-" + ("0" + Math.min(day, last)).slice(-2);
  }
  var REF_KEYS = ["w1", "m1", "m3", "ytd", "y1"];
  var REF_LABEL = { w1: "1 semana", m1: "1 mes", m3: "3 meses", ytd: "En el año", y1: "1 año" };
  var REF_SHORT = { w1: "1S", m1: "1M", m3: "3M", ytd: "Año", y1: "1A" };
  function refDates(today) {
    return { w1: addDays(today, -7), m1: addMonths(today, -1), m3: addMonths(today, -3), ytd: (+today.slice(0, 4) - 1) + "-12-31", y1: addMonths(today, -12) };
  }

  // Precio con fecha <= target y a no más de tol días del target.
  function priceNear(series, target, tol) {
    var pr = priceAt(series, target);
    if (!pr || daysBetween(pr.date, target) > (tol == null ? 7 : tol)) return null;
    return pr;
  }

  // Precio expresado en USD MEP en su propia fecha, ajustado por cambio de ratio (k). null si falta el dólar de esa fecha.
  function priceInMep(pr, asset, fxSeries) {
    var cur = (asset && asset.priceCurrency) || "ARS";
    var fx = null;
    if (cur !== "USD_MEP") {
      fx = fxAt(fxSeries, pr.date);
      if (!fx || daysBetween(fx.date, pr.date) > 4) return null;
    }
    var v = toUSD(pr.p, cur, fx);
    if (v === null) return null;
    return { v: v / (pr.k || 1), date: pr.date, p: pr.p, k: pr.k || 1, mep: fx ? fx.mep : null, fxDate: fx ? fx.date : null };
  }

  // Variación de precio en USD MEP entre el cierre de referencia (cerca de target) y el último cierre.
  function variation(series, asset, fxSeries, target, nowDate) {
    var now = priceAt(series, nowDate);
    if (!now) return { pct: null, reason: "Sin precio actual" };
    var ref = priceNear(series, target, 7);
    if (!ref) return { pct: null, reason: "Falta el cierre de referencia (cerca del " + target.split("-").reverse().join("/") + ")" };
    if (ref.date >= now.date) return { pct: null, reason: "El último precio no es posterior a la fecha de referencia" };
    var a = priceInMep(now, asset, fxSeries), b = priceInMep(ref, asset, fxSeries);
    if (!a || !b) return { pct: null, reason: "Falta el dólar MEP de " + (!a ? now.date : ref.date).split("-").reverse().join("/") };
    return { pct: a.v / b.v - 1, from: b, to: a };
  }

  // Variaciones de un conjunto de activos para todas las fechas de referencia.
  function variations(state, ids, today) {
    var refs = refDates(today), rows = [];
    ids.forEach(function (id) {
      var asset = state.assets[id] || { id: id }, series = (state.prices || {})[id];
      // Variaciones con el precio del activo de origen (ver viewSeries); `now` sigue siendo el precio propio del activo.
      var now = priceAt(series, today), v = {}, vs = viewSeries(state, id);
      REF_KEYS.forEach(function (k) { v[k] = variationView(state, id, refs[k], today); });
      rows.push({ id: id, asset: asset, now: now, v: v, kind: vs.kind, sym: vs.sym, label: vs.label, viewNow: priceAt(vs.series, today) });
    });
    return { refs: refs, rows: rows };
  }

  // Flujo en USD MEP de una operación hacia/desde lo invertido en títulos (+ entra plata a títulos, − sale).
  function opFlowUSD(op, assets) {
    var a = assets[op.assetId], fac = priceFactor(a), fx = opFx(op), fees = num(op.fees) || 0, v;
    switch (op.type) {
      case "buy": case "opening": v = toUSD(num(op.qty) * num(op.price) * fac + fees, op.currency, fx); return v;
      case "sell": v = toUSD(num(op.qty) * num(op.price) * fac - fees, op.currency, fx); return v === null ? null : -v;
      case "dividend": case "coupon": case "amortization": v = toUSD(num(op.amount) - fees, op.currency, fx); return v === null ? null : -v;
      case "fee": if (!op.assetId) return 0; v = toUSD(num(op.amount), op.currency, fx); return v;
      default: return 0;
    }
  }

  // Valor de las posiciones (sin efectivo) a una fecha, exigiendo precios y dólar recientes.
  function valueAt(state, date, tol) {
    var r = compute(state, { asOf: date, maxPriceAgeDays: tol == null ? 5 : tol, maxFxAgeDays: 5 });
    var byAsset = {};
    r.positions.forEach(function (p) { byAsset[p.assetId] = p.valueUSD; });
    return { date: date, valueUSD: r.totals.valueUSD, cashUSD: r.cash.usd, missing: r.totals.missingPrice.slice(), byAsset: byAsset, errors: r.errors.length, fx: r.fx };
  }

  /* Rendimiento de lo invertido entre dos fechas (Dietz modificado):
     R = (V1 − V0 − F) / (V0 + Σ w·F), con F = compras − ventas − rentas cobradas en el período.
     No depende de que se cargue el efectivo. Devuelve también la ganancia y la contribución por activo. */
  function periodReturn(state, from, to, tol) {
    var v0 = valueAt(state, from, tol), v1 = valueAt(state, to, tol);
    var missing = v0.missing.concat(v1.missing).filter(function (x, i, arr) { return arr.indexOf(x) === i; });
    var span = daysBetween(from, to);
    var F = 0, WF = 0, flowsByAsset = {}, flowErr = false;
    (state.ops || []).forEach(function (op) {
      if (!(op.date > from && op.date <= to) || !op.assetId) return;
      var f = opFlowUSD(op, state.assets || {});
      if (f === null) { flowErr = true; return; }
      if (!f) return;
      var w = span > 0 ? daysBetween(op.date, to) / span : 0;
      F += f; WF += w * f;
      flowsByAsset[op.assetId] = (flowsByAsset[op.assetId] || 0) + f;
    });
    var gain = v1.valueUSD - v0.valueUSD - F, base = v0.valueUSD + WF;
    var ids = {};
    Object.keys(v0.byAsset).concat(Object.keys(v1.byAsset)).concat(Object.keys(flowsByAsset)).forEach(function (k) { ids[k] = 1; });
    var contrib = Object.keys(ids).map(function (id) {
      var a0 = v0.byAsset[id] || 0, a1 = v1.byAsset[id] || 0, f = flowsByAsset[id] || 0;
      return { id: id, gainUSD: a1 - a0 - f, v0: a0, v1: a1, flowUSD: f };
    }).sort(function (a, b) { return b.gainUSD - a.gainUSD; });
    return {
      from: from, to: to, v0: v0.valueUSD, v1: v1.valueUSD, flowsUSD: F, gainUSD: gain,
      pct: base > 1e-6 ? gain / base : null, complete: !missing.length && !flowErr && v0.fx !== null && v1.fx !== null,
      missing: missing, contrib: contrib
    };
  }

  // Rendimiento de una serie de referencia (benchmark) entre dos fechas.
  function seriesReturn(series, from, to) {
    var a = priceNear(series, from, 7), b = priceNear(series, to, 5);
    if (!a || !b || b.date <= a.date) return null;
    return { pct: b.p / a.p - 1, from: a, to: b };
  }
  var IPS_BENCH = [["ACWI", 0.55], ["AGG", 0.35], ["GLD", 0.10]];
  function benchReturns(bench, from, to) {
    var spy = seriesReturn(bench.SPY, from, to), comp = 0, ok = true, parts = {};
    IPS_BENCH.forEach(function (x) { var r = seriesReturn(bench[x[0]], from, to); parts[x[0]] = r; if (!r) ok = false; else comp += x[1] * r.pct; });
    return { spy: spy ? spy.pct : null, ips: ok ? comp : null, parts: parts, spyDetail: spy };
  }

  // Serie de valor de la cartera: un punto por cada fecha con precios y dólar completos.
  // maxPoints: con muchas fechas se toma la última de cada semana (y siempre la última), para que el gráfico no recalcule cientos de días.

  /* ---------- Etapa 9.1: historial de precios desde la primera compra ----------
   * Por cada activo (unificado) pide el cierre de cada viernes desde su primera compra hasta hoy (o hasta que lo vendió entero)
   * y el cierre exacto de cada fecha en que operó. Solo lo que falta en prices/<id>. Precios reales del broker, nunca teóricos. */
  function weekFriday(d) {
    var dt = new Date(d + "T12:00:00Z"), dow = dt.getUTCDay();
    return addDays(d, dow === 0 ? -2 : 5 - dow);
  }
  function isWeekend(d) { var w = new Date(d + "T12:00:00Z").getUTCDay(); return w === 0 || w === 6; }
  function historyPlan(state, today) {
    state = unify(state);
    var assets = state.assets || {}, prices = state.prices || {}, by = {};
    sortOps((state.ops || []).filter(function (o) { return o.assetId && assets[o.assetId] && (o.type === "buy" || o.type === "sell" || o.type === "opening") && o.date <= today; }))
      .forEach(function (o) { (by[o.assetId] = by[o.assetId] || []).push(o); });
    var items = [], total = 0, fxFrom = null;
    Object.keys(by).sort().forEach(function (id) {
      var a = assets[id], list = by[id], qty = 0, closedAt = null, first = list[0].date;
      list.forEach(function (o) {
        qty += (o.type === "sell" ? -1 : 1) * num(o.qty);
        if (qty <= 1e-9) closedAt = o.date; else closedAt = null;
      });
      var to = closedAt || today, ser = prices[id] || {}, have = Object.keys(ser).filter(function (d) { return validP(ser[d]); }).sort();
      var hasIn = function (lo, hi) { for (var i = 0; i < have.length; i++) if (have[i] >= lo && have[i] <= hi) return true; return false; };
      var targets = {}, nOps = 0, nWeeks = 0;
      var f = weekFriday(first); if (f < first) f = addDays(f, 7);
      for (; f <= to; f = addDays(f, 7)) { var t = f > today ? today : f; if (!hasIn(addDays(t, -4), t)) { targets[t] = 1; nWeeks++; } }
      list.forEach(function (o) {
        if (targets[o.date]) return;
        var ok = ser[o.date] && validP(ser[o.date]) || (isWeekend(o.date) && hasIn(addDays(o.date, -2), o.date));
        if (!ok) { targets[o.date] = 1; nOps++; }
      });
      var tl = Object.keys(targets).sort();
      if (!tl.length) return;
      total += tl.length;
      if (!fxFrom || first < fxFrom) fxFrom = first;
      items.push({ id: id, ticker: id, type: a.type || "", priceCurrency: a.priceCurrency || "ARS", ratio: a.ratio || undefined, underlying: a.underlying || undefined, from: first, to: to, targets: tl, nWeekly: nWeeks, nOps: nOps });
    });
    return { today: today, items: items, total: total, fxFrom: fxFrom };
  }


  /* ---------- Etapa 11: evolución diaria con benchmarks "a igual flujo" ----------
   * Un punto por día con mercado (fechas de precios, dólar y operaciones) desde la primera operación.
   * Cartera: tenencia de cada día (cantidades del motor) × último cierre de cada activo, con hasta CARRY días de antigüedad
   *   (fines de semana, feriados y activos que no operaron ese día), convertido con el MEP del día.
   * S&P 500 y benchmark del IPS: la misma plata que entró y salió de la cartera, en las mismas fechas, comprando o vendiendo
   *   el ETF (SPY, o 55% ACWI / 35% AGG / 10% GLD) con cierres con dividendos reinvertidos. Responde: "¿qué tendría si hubiera
   *   puesto cada peso en el índice?".
   * twr: índice de rendimiento ponderado por tiempo (encadena los días neutralizando aportes y retiros). */
  var _keysCache = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function firstPriceAfter(prices, id, d) {
    var ser = prices && prices[id]; if (!ser) return null;
    var ks = _keysCache && _keysCache.get(ser);
    if (!ks) { ks = Object.keys(ser).filter(function (k) { return ser[k] && ser[k].p > 0; }).sort(); if (_keysCache) _keysCache.set(ser, ks); }
    for (var i = 0; i < ks.length; i++) if (ks[i] >= d) return { date: ks[i], p: ser[ks[i]].p };
    return null;
  }
  function evolutionDaily(state, to, opts) {
    opts = opts || {};
    state = unify(state);
    var assets = state.assets || {}, prices = state.prices || {}, fxs = state.fx || {}, bench = state.bench || {};
    var CARRY = opts.carry || 10;
    var ops = sortOps((state.ops || []).filter(function (o) { return o.assetId && assets[o.assetId] && o.date <= to; }));
    if (!ops.length) return { points: [], skipped: [], first: null };
    var first = ops[0].date;
    // tenencias en cada fecha de operación
    var opDates = [], seen = {};
    ops.forEach(function (o) { if (!seen[o.date]) { seen[o.date] = 1; opDates.push(o.date); } });
    var snaps = opDates.map(function (d) {
      var r = compute(state, { asOf: d }), h = [];
      r.positions.forEach(function (ps) { if (ps.qty > EPS) h.push({ id: ps.assetId, qty: ps.qty, costUSD: ps.costUSD, fac: priceFactor(assets[ps.assetId]), cur: (assets[ps.assetId] || {}).priceCurrency || "ARS" }); });
      return h;
    });
    // flujos por fecha
    var flowBy = {};
    ops.forEach(function (o) { var f = opFlowUSD(o, assets); if (f) flowBy[o.date] = (flowBy[o.date] || 0) + f; });
    // fechas: días con algún cierre o dólar desde la primera operación
    var ds = {};
    Object.keys(prices).forEach(function (id) { Object.keys(prices[id] || {}).forEach(function (d) { if (d >= first && d <= to) ds[d] = 1; }); });
    Object.keys(fxs).forEach(function (d) { if (d >= first && d <= to) ds[d] = 1; });
    opDates.forEach(function (d) { ds[d] = 1; });
    var dates = Object.keys(ds).sort().filter(function (d) { var w = new Date(d + "T12:00:00Z").getUTCDay(); return w !== 0 && w !== 6 || seen[d]; });
    var benchUnits = { SPY: 0, ACWI: 0, AGG: 0, GLD: 0 }, benchOk = { SPY: true, IPS: true };
    function bp(t, d) { var r = priceAt(bench[t], d); return r && daysBetween(r.date, d) <= CARRY ? r.p : null; }
    var out = [], skipped = [], si = -1, invested = 0, prevV = null, twr = 1, pendingFlow = 0;
    dates.forEach(function (d) {
      while (si + 1 < opDates.length && opDates[si + 1] <= d) si++;
      var f = flowBy[d] || 0;
      invested += f;
      // benchmarks: invierten o retiran la misma plata ese día
      if (f) {
        var ps = bp("SPY", d); if (ps) benchUnits.SPY += f / ps; else benchOk.SPY = false;
        IPS_BENCH.forEach(function (x) { var pb = bp(x[0], d); if (pb) benchUnits[x[0]] += f * x[1] / pb; else benchOk.IPS = false; });
      }
      var fx = fxAt(fxs, d);
      if (!fx || daysBetween(fx.date, d) > 7) { skipped.push({ date: d, missing: [], noFx: true }); pendingFlow += f; return; }
      // Si un activo no tiene cierre en los últimos CARRY días se usa su último cierre conocido (aviso "precio viejo");
      // si todavía no tiene ninguno, su costo (aviso "al costo"). Así un activo sin datos no borra el día entero.
      var hold = si >= 0 ? snaps[si] : [], v = 0, old = [], atCost = [];
      hold.forEach(function (h) {
        var pr = priceAt(prices[h.id], d), u = null;
        if (pr) { u = toUSD(h.qty * pr.p * h.fac, h.cur, fx); if (u !== null && daysBetween(pr.date, d) > CARRY) old.push(h.id); }
        if (u === null) {
          // sin cierres hasta esa fecha: se usa el primer cierre posterior (así la diferencia con el costo cae el día de la compra
          // y no el día en que aparecen los datos); si no hay ninguno, el costo.
          var nx = firstPriceAfter(prices, h.id, d), fxn = nx ? fxAt(fxs, nx.date) : null;
          if (nx && fxn) u = toUSD(h.qty * nx.p * h.fac, h.cur, fxn); // con el dólar de la fecha de ese cierre
          if (u === null) u = isNum(h.costUSD) ? h.costUSD : 0;
          atCost.push(h.id);
        }
        v += u;
      });
      if (old.length || atCost.length) skipped.push({ date: d, missing: atCost.slice(), stale: old.slice(), noFx: false });
      var flowT = f + pendingFlow; pendingFlow = 0;
      if (prevV !== null && prevV > 0) { var r = (v - flowT) / prevV; if (isFinite(r) && r > 0) twr *= r; }
      prevV = v;
      var pt = { date: d, valueUSD: v, investedUSD: invested, twr: twr, isOp: !!seen[d], est: old.length + atCost.length };
      var sp = bp("SPY", d); pt.spyUSD = benchOk.SPY && sp ? benchUnits.SPY * sp : null;
      var ipsV = 0; IPS_BENCH.forEach(function (x) { var pb = bp(x[0], d); if (pb === null) ipsV = null; else if (ipsV !== null) ipsV += benchUnits[x[0]] * pb; });
      pt.ipsUSD = benchOk.IPS ? ipsV : null;
      out.push(pt);
    });
    return { points: out, skipped: skipped, first: first };
  }
  // Rendimiento ponderado por tiempo entre dos puntos de la serie diaria, y el de los benchmarks en el mismo tramo.
  /* Resumen del período por broker (como el "resumen de cuenta" de los brokers, sin el efectivo):
     valor al inicio + compras − ventas − amortizaciones cobradas + resultado por tenencia = valor al final;
     resultado del período = resultado por tenencia + dividendos + rentas − comisiones y gastos.
     Compras y ventas van brutas (cantidad × precio); las comisiones van aparte. Dividendos y rentas, netos de retenciones.
     Valuación igual que la curva diaria: último cierre hasta la fecha, si no hay el primero posterior, si no el costo. */
  function brokerValues(st, date) {
    var r = compute(st, { asOf: date }), fx = fxAt(st.fx || {}, date), out = {}, est = [];
    r.positions.forEach(function (p) {
      if (!(p.qty > EPS)) return;
      var a = p.asset || {}, fac = priceFactor(a), cur = a.priceCurrency || "ARS", pr = priceAt((st.prices || {})[p.assetId], date), f = fx;
      if (!pr) { pr = firstPriceAfter(st.prices || {}, p.assetId, date); f = pr ? fxAt(st.fx || {}, pr.date) : null; est.push(p.assetId); }
      p.brokers.forEach(function (b) {
        var v = pr && f ? toUSD(b.qty * pr.p * fac, cur, f) : null;
        if (v === null) { v = b.costUSD || 0; if (est.indexOf(p.assetId) < 0) est.push(p.assetId); }
        out[b.broker] = (out[b.broker] || 0) + v;
      });
    });
    return { byBroker: out, est: est };
  }
  function periodSummary(state, from, to) {
    var st = unify(state), assets = st.assets || {}, fxs = st.fx || {};
    var blank = function (b) { return { broker: b, v0: 0, v1: 0, buys: 0, sells: 0, amort: 0, div: 0, coupon: 0, fees: 0, nOps: 0, missing: 0 }; };
    var rows = {}, row = function (b) { return rows[b] || (rows[b] = blank(b)); };
    var V0 = brokerValues(st, from), V1 = brokerValues(st, to);
    Object.keys(V0.byBroker).forEach(function (b) { row(b).v0 = V0.byBroker[b]; });
    Object.keys(V1.byBroker).forEach(function (b) { row(b).v1 = V1.byBroker[b]; });
    (st.ops || []).forEach(function (op) {
      if (!(op.date > from && op.date <= to)) return;
      var r = row(op.broker || "—"), fx = fxForARS(fxs, op), cur = op.currency, fac = priceFactor(assets[op.assetId]);
      var u = function (x) { var v = toUSD(num(x), cur, fx); if (v === null) r.missing++; return v || 0; };
      var fees = num(op.fees) || 0;
      switch (op.type) {
        case "buy": case "opening": r.buys += u(num(op.qty) * num(op.price) * fac); if (fees) r.fees += u(fees); r.nOps++; break;
        case "sell": r.sells += u(num(op.qty) * num(op.price) * fac); if (fees) r.fees += u(fees); r.nOps++; break;
        case "amortization": r.amort += u(num(op.amount) - fees); break;
        case "dividend": r.div += u(num(op.amount) - fees); break;
        case "coupon": r.coupon += u(num(op.amount) - fees); break;
        case "fee": if (op.assetId) r.fees += u(op.amount); break;
      }
    });
    var fin = function (r) {
      r.traded = r.buys + r.sells;
      r.netIn = r.buys - r.sells - r.amort;
      r.holding = r.v1 - r.v0 - r.netIn;
      r.income = r.div + r.coupon;
      r.result = r.holding + r.income - r.fees;
      return r;
    };
    var list = Object.keys(rows).sort().map(function (b) { return fin(rows[b]); });
    var tot = blank("Total");
    list.forEach(function (r) { ["v0", "v1", "buys", "sells", "amort", "div", "coupon", "fees", "nOps", "missing"].forEach(function (k) { tot[k] += r[k]; }); });
    return { from: from, to: to, brokers: list, total: fin(tot), estimated: V0.est.concat(V1.est.filter(function (x) { return V0.est.indexOf(x) < 0; })) };
  }
  function evolutionStats(points, bench, from, to) {
    var a = null, b = null;
    for (var i = 0; i < points.length; i++) { if (points[i].date >= from && !a) a = points[i]; if (points[i].date <= to) b = points[i]; }
    if (!a || !b || b.date <= a.date) return null;
    var br = benchReturns(bench || {}, a.date, b.date);
    var peak = null; points.forEach(function (p) { if (p.date >= a.date && p.date <= b.date && (!peak || p.valueUSD > peak.valueUSD)) peak = p; });
    return { from: a.date, to: b.date, twr: b.twr / a.twr - 1, spy: br.spy, ips: br.ips, startUSD: a.valueUSD, endUSD: b.valueUSD, flowUSD: b.investedUSD - a.investedUSD, gainUSD: b.valueUSD - a.valueUSD - (b.investedUSD - a.investedUSD), peak: peak };
  }

  function evolution(state, from, to, maxPoints) {
    state = unify(state);
    var dates = {}, opDates = {};
    Object.keys(state.prices || {}).forEach(function (id) { Object.keys(state.prices[id] || {}).forEach(function (d) { if (d >= from && d <= to) dates[d] = 1; }); });
    (state.ops || []).forEach(function (o) { if (o.assetId && (o.type === "buy" || o.type === "sell" || o.type === "opening") && o.date >= from && o.date <= to) opDates[o.date] = 1; });
    var all = Object.keys(dates).sort(), lim = maxPoints == null ? 120 : maxPoints;
    if (lim && all.length > lim) {
      var wk = {};
      all.forEach(function (d) { var k = Math.floor(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000 + 3) / 7 | 0; wk[k] = d; }); // semanas de lunes a domingo
      all = Object.keys(wk).map(function (k) { return wk[k]; });
    }
    // un punto en cada fecha en que se compró o vendió (precio exacto de ese día, o el más cercano anterior)
    var seen = {}; all.forEach(function (d) { seen[d] = 1; });
    Object.keys(opDates).forEach(function (d) { if (!seen[d]) { all.push(d); seen[d] = 1; } });
    all.sort();
    var flows = sortOps((state.ops || []).filter(function (op) { return op.assetId; })).map(function (op) { return { date: op.date, f: opFlowUSD(op, state.assets || {}) || 0 }; });
    var out = [], k = 0, invested = 0, skipped = [];
    all.forEach(function (d) {
      while (k < flows.length && flows[k].date <= d) { invested += flows[k].f; k++; }
      var v = valueAt(state, d, 4);
      if (v.missing.length || !v.fx) { if (invested > 0 || v.valueUSD > 0 || v.missing.length) skipped.push({ date: d, missing: v.missing.slice(), noFx: !v.fx }); return; }
      if (v.valueUSD <= 0 && invested <= 0) return;
      out.push({ date: d, valueUSD: v.valueUSD, netInvestedUSD: invested, isOp: !!opDates[d] });
    });
    out.skipped = skipped;
    return out;
  }


  /* ================= Etapa 3: renta fija ================= */
  // asset.flows = [{date, int, amo}] por cada 100 de valor nominal ORIGINAL (renta y amortización).
  function bondFlows(asset) {
    if (!asset || !Array.isArray(asset.flows)) return [];
    return asset.flows.map(function (f) { return { date: f.date, int: num(f.int) || 0, amo: num(f.amo) || 0 }; })
      .filter(function (f) { return /^\d{4}-\d{2}-\d{2}$/.test(f.date || ""); })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }
  // Fracción de capital que queda sin amortizar antes de una fecha (pagos con fecha < date).
  function residualFactor(asset, date) {
    var fl = bondFlows(asset), r = 1;
    fl.forEach(function (f) { if (f.date < date) r -= f.amo / 100; });
    return Math.max(0, round(r, 10));
  }
  function maturity(asset) { var fl = bondFlows(asset); return fl.length ? fl[fl.length - 1].date : (asset && asset.maturity) || null; }

  // TIR anual por precio de mercado (por cada 100 VNO) contra los flujos futuros cargados.
  function bondYield(asset, price, date) {
    var fl = bondFlows(asset).filter(function (f) { return f.date > date; });
    if (!fl.length || !isNum(price) || price <= 0) return null;
    return xirr([{ date: date, usd: -price }].concat(fl.map(function (f) { return { date: f.date, usd: f.int + f.amo }; })));
  }

  // Pagos esperados de las posiciones en bonos entre dos fechas (from < fecha <= to), por broker.
  function expectedPayments(state, from, to) {
    var out = [];
    Object.keys(state.assets || {}).forEach(function (id) {
      var a = state.assets[id], fl = bondFlows(a);
      if (!fl.length) return;
      fl.forEach(function (f) {
        if (!(f.date > from && f.date <= to)) return;
        // tenencia al día anterior al pago
        var r = compute(state, { asOf: addDays(f.date, -1) }), sm = r.byAsset[id];
        if (!sm) return;
        (sm.brokers || []).forEach(function (bk) {
          if (!(bk.qty > 1e-9)) return;
          out.push({ date: f.date, assetId: id, broker: bk.broker, qty: bk.qty, int: bk.qty * f.int / 100, amo: bk.qty * f.amo / 100, total: bk.qty * (f.int + f.amo) / 100, currency: a.priceCurrency || "USD_MEP" });
        });
      });
    });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.assetId < b.assetId ? -1 : 1); });
  }

  // Pagos que ya debieron cobrarse (hasta hoy) y no tienen una renta o amortización cargada cerca de la fecha.
  function missingCollections(state, today, lookbackDays) {
    var from = addDays(today, -(lookbackDays || 400));
    var exp = expectedPayments(state, from, today);
    return exp.filter(function (e) {
      return !(state.ops || []).some(function (o) {
        return o.assetId === e.assetId && o.broker === e.broker && (o.type === "coupon" || o.type === "amortization") && Math.abs(daysBetween(o.date, e.date)) <= 12;
      });
    });
  }


  /* ================= Etapa 4: control de calidad de carga ================= */
  // Avisos (no bloqueantes) sobre una operación: precio lejos del cierre guardado, MEP distinto del registro,
  // posible duplicado, comisión alta, fecha extraña. state = {assets, ops, prices, fx}.
  function qualityCheck(state, op, opts) {
    opts = opts || {};
    var w = [], assets = state.assets || {}, a = assets[op.assetId];
    var today = opts.today || new Date().toISOString().slice(0, 10);
    var fx = opFx(op);
    // MEP del día contra el registro
    if (isNum(fx.mep) && op.date) {
      var rec = fxAt(state.fx, op.date);
      if (rec && isNum(rec.mep) && daysBetween(rec.date, op.date) <= 2) {
        var dm = fx.mep / rec.mep - 1;
        if (Math.abs(dm) > 0.03) w.push({ code: "fx", msg: "El dólar MEP cargado (" + fx.mep + ") difiere " + Math.round(dm * 1000) / 10 + "% del registrado el " + rec.date.split("-").reverse().join("/") + " (" + rec.mep + ")." });
      }
    }
    // Precio contra el cierre guardado más cercano (hasta 5 días antes o después)
    if (a && (op.type === "buy" || op.type === "sell" || op.type === "opening") && isNum(num(op.price)) && op.date && op.type !== "opening") {
      var series = (state.prices || {})[op.assetId] || {}, best = null, sd = sortedDates(series, validP, "p"), ix = lastOnOrBefore(sd, op.date);
      [sd[ix], sd[ix + 1]].forEach(function (d) { if (!d) return; var dd = Math.abs(daysBetween(d, op.date)); if (dd <= 5 && (!best || dd < best.dd)) best = { d: d, dd: dd }; });
      if (best) {
        var pr = series[best.d];
        if (num(pr.p) && !(num(pr.k) && num(pr.k) !== 1)) {
          var stored = priceInMep({ date: best.d, p: num(pr.p), k: 1 }, a, state.fx);
          var mine = toUSD(num(op.price), op.currency, fx);
          if (stored && isNum(mine) && stored.v > 0) {
            var dp = mine / stored.v - 1;
            if (Math.abs(dp) > 0.15) w.push({ code: "price", msg: "El precio cargado equivale a " + (Math.round(mine * 10000) / 10000) + " US$ MEP y el cierre del " + best.d.split("-").reverse().join("/") + " fue " + (Math.round(stored.v * 10000) / 10000) + " (" + (dp > 0 ? "+" : "") + Math.round(dp * 1000) / 10 + "%). ¿La moneda o la cantidad de decimales son correctas?" });
          }
        }
      }
    }
    // Comisión alta
    if ((op.type === "buy" || op.type === "sell") && num(op.fees) > 0 && num(op.qty) > 0 && num(op.price) > 0) {
      var gross = num(op.qty) * num(op.price) * priceFactor(a);
      if (gross > 0 && num(op.fees) / gross > 0.03) w.push({ code: "fees", msg: "La comisión es el " + Math.round(num(op.fees) / gross * 1000) / 10 + "% del monto: revisá que esté en la misma moneda." });
    }
    // Posible duplicado: igual, casi igual (fecha de liquidación, precio con comisión, otro broker) o ya incluida en un saldo inicial
    var dup = findDuplicate(op, state.ops || []);
    if (dup) w.push({ code: "dup", msg: dup.msg });
    // Fechas extrañas
    if (op.date && op.date > today) w.push({ code: "date", msg: "La fecha es posterior a hoy." });
    if (op.date && daysBetween(op.date, today) > 365 * 20) w.push({ code: "date", msg: "La fecha tiene más de 20 años." });
    return w;
  }
  /* Busca si `op` ya está cargada en `ops`. Devuelve null o {level, op, msg}:
   *  - "exact": misma fecha, tipo, activo y broker, con cantidades y montos iguales (±0,5%).
   *  - "near": mismo tipo y activo, fecha a 3 días o menos (concertación vs. liquidación), misma cantidad (±0,5%)
   *            y precio o monto parecido (±3%, en dólar MEP si las monedas difieren); vale entre brokers distintos.
   *  - "opening": compra o venta con fecha igual o anterior a un saldo inicial del mismo activo y broker (el saldo ya la incluye). */
  function findDuplicate(op, ops) {
    if (!op || !op.type || !op.date) return null;
    var fd = function (d) { return d.split("-").reverse().join("/"); };
    var same = function (x, y, tol) { x = num(x); y = num(y); if (x === null && y === null) return true; if (x === null || y === null) return false; return Math.abs(x - y) <= Math.max(1e-9, Math.abs(y) * tol); };
    var val = function (o) { // monto comparable: precio o monto, en la moneda de la operación y en US$ MEP si se puede
      var v = num(o.price) !== null ? num(o.price) : num(o.amount) !== null ? num(o.amount) : num(o.fromAmount);
      var usd = v !== null && o.currency ? toUSD(v, o.currency, opFx(o)) : null;
      return { v: v, ccy: o.currency || o.fromCurrency || "", usd: isNum(usd) ? usd : null };
    };
    var a = val(op), best = null;
    (ops || []).forEach(function (o) {
      if (!o || o === op || (op.id && o.id === op.id) || !o.date) return;
      if ((o.assetId || "") !== (op.assetId || "")) return;
      var who = (o.note ? "«" + String(o.note).slice(0, 40) + "»" : "") + (o.broker ? (o.note ? ", " : "") + o.broker : "");
      if (o.type === op.type && o.date === op.date && o.broker === op.broker && same(o.qty, op.qty, 0.005) && same(o.price, op.price, 0.005) && same(o.amount, op.amount, 0.005) && same(o.fromAmount, op.fromAmount, 0.005)) {
        best = { level: "exact", op: o, msg: "Ya está cargada: misma fecha, tipo, activo, broker y montos (" + who + ")." };
        return;
      }
      if (best && best.level === "exact") return;
      if (o.type === op.type && Math.abs(daysBetween(o.date, op.date)) <= 3 && (num(op.qty) === null || same(o.qty, op.qty, 0.005))) {
        var b = val(o), close;
        if (a.v === null || b.v === null) close = a.v === b.v;
        else if (a.ccy === b.ccy) close = same(b.v, a.v, 0.03);
        else close = a.usd !== null && b.usd !== null && same(b.usd, a.usd, 0.03);
        if (close && (!best || best.level === "opening")) best = { level: "near", op: o, msg: "Parece la misma operación que la del " + fd(o.date) + " (" + who + "): mismo activo y cantidad, montos casi iguales" + (o.date !== op.date ? ", fecha a " + Math.abs(daysBetween(o.date, op.date)) + " día(s)" : "") + (o.broker !== op.broker ? ", otro broker" : "") + ". ¿Es un duplicado?" };
        return;
      }
      if (!best && o.type === "opening" && (op.type === "buy" || op.type === "sell") && op.assetId && o.broker === op.broker && op.date <= o.date)
        best = { level: "opening", op: o, msg: "Ya cargaste un saldo inicial de " + op.assetId + " en " + o.broker + " al " + fd(o.date) + ": esa tenencia ya incluye esta " + (op.type === "buy" ? "compra" : "venta") + ". Cargarla la contaría dos veces." };
    });
    return best;
  }
  /* ================= Etapa 5: apoyo al diario y a los resúmenes ================= */
  // Variación del precio en dólar MEP desde una fecha (cierre en esa fecha o hasta 7 días antes) hasta `to` (último cierre).
  function priceChangeSince(state, assetId, from, to) {
    var a = (state.assets || {})[assetId], series = (state.prices || {})[assetId];
    if (!a || !series || !from) return null;
    var p0 = priceNear(series, from, 7) || (function () { var ks = Object.keys(series).filter(function (d) { return d >= from && daysBetween(from, d) <= 7; }).sort(); return ks.length ? priceAt(series, ks[0]) : null; })();
    var p1 = priceAt(series, to || "9999-12-31");
    if (!p0 || !p1 || p1.date <= p0.date) return null; // sin cierres posteriores: no hay variación que mostrar
    var m0 = priceInMep(p0, a, state.fx), m1 = priceInMep(p1, a, state.fx);
    if (!m0 || !m1 || !(m0.v > 0)) return null;
    return { from: { date: p0.date, v: m0.v }, to: { date: p1.date, v: m1.v }, pct: m1.v / m0.v - 1 };
  }
  /* ================= Etapa 14: precio del activo de origen, cambios de ratio y datos malos ================= */
  /* Datos malos de un día: un cierre (o hasta 3 seguidos) que se aleja más de 20 % de los dos vecinos que lo rodean
     mientras esos vecinos coinciden entre sí (±10 %). Pasa en data912 (3-ago-2023 en casi todos los activos). Un cambio de
     ratio no se descarta: el precio no vuelve. */
  var SPIKE_JUMP = 0.2, SPIKE_BACK = 0.1, SPIKE_RUN = 3;
  function spikeDates(series) {
    var ds = Object.keys(series || {}).filter(function (d) { return validP(series[d]) && series[d].p > 0; }).sort(), out = [];
    var P = function (i) { return num(series[ds[i]].p); };
    for (var i = 1; i < ds.length - 1; i++) {
      for (var L = 1; L <= SPIKE_RUN && i + L < ds.length; L++) {
        var prev = P(i - 1), next = P(i + L);
        if (Math.abs(next / prev - 1) > SPIKE_BACK) continue;
        var ok = true, up = null;
        for (var j = i; j < i + L; j++) {
          var r = P(j) / prev - 1, u = r > 0;
          if (Math.abs(r) <= SPIKE_JUMP || (up !== null && u !== up)) { ok = false; break; }
          up = u;
        }
        if (ok) { for (var m = i; m < i + L; m++) out.push(ds[m]); i += L - 1; break; }
      }
    }
    return out;
  }
  // Factor acumulado de cambio de ratio para un precio de la fecha d. adj: [[desde, k], ...] (los precios con fecha < desde se dividen por k).
  function ratioFactorAt(adj, d) {
    var f = 1;
    (adj || []).forEach(function (x) { if (d < x[0] && num(x[1]) > 0) f *= num(x[1]); });
    return f;
  }
  // Serie limpia: sin datos malos de un día y con el factor k de cambio de ratio en cada cierre (los manuales no se tocan).
  function cleanSeries(series, adj) {
    var drop = {}, out = {};
    spikeDates(series).forEach(function (d) { drop[d] = 1; });
    Object.keys(series || {}).forEach(function (d) {
      var r = series[d];
      if (drop[d] && !(r && r.manual)) return;
      var f = adj && adj.length ? ratioFactorAt(adj, d) : 1;
      out[d] = f !== 1 && !(num(r.k) > 0 && num(r.k) !== 1) ? Object.assign({}, r, { k: f }) : r;
    });
    return { series: out, dropped: Object.keys(drop).sort() };
  }

  /* Precio para mostrar ("precio del activo"): lo que se ve en gráficos y variaciones. El valor y el resultado siguen
     saliendo del precio propio de cada activo (CEDEAR en pesos ÷ MEP).
     - CEDEAR: el activo de origen en US$ (Yahoo, ajustado por splits); si no hay, CEDEAR × ratio ÷ CCL ("calculado");
       si tampoco hay ratio, el CEDEAR en dólar MEP.
     - Acción del exterior (.E): su precio en US$.
     - El resto (acciones argentinas, bonos, ON, letras): precio en dólar MEP, como siempre. */
  var VCACHE = typeof WeakMap === "function" ? new WeakMap() : null;
  function isCedearType(a) { return a && (a.type === "cedear" || a.type === "cedear_etf"); }
  function viewSeries(state, id) {
    var a = (state.assets || {})[id] || { id: id }, prices = (state.prices || {})[id] || {}, fx = state.fx || {};
    var org = state.origin && state.origin[id], oser = org && org.series;
    var hit = VCACHE && VCACHE.get(prices);
    if (hit && hit.fx === fx && hit.org === org && hit.a === a && hit.ops === state.ops) return hit.v;
    // Cambio de ratio sin dato del paquete de precios (acciones argentinas, CEDEARs sin origen): se toma de las operaciones
    // "Cambio de ratio" cargadas (YPFD, dividendo en acciones 9:1 del 3-ago-2026: los cierres anteriores ÷10).
    var sadj = state.adj && state.adj[id] && state.adj[id].length ? null : splitAdj(state, id);
    var withK = function (pr) { return sadj && !(pr.k && pr.k !== 1) ? Object.assign({}, pr, { k: ratioFactorAt(sadj, pr.date) }) : pr; };
    var out = {}, kind, sym = null, ratio = num(a.ratio) > 0 ? num(a.ratio) : null, ccy = a.priceCurrency || "ARS";
    if (isCedearType(a) && oser && Object.keys(oser).length) {
      kind = "origen"; sym = org.sym || a.underlying || id;
      Object.keys(oser).forEach(function (d) { var v = num(oser[d] && oser[d].p != null ? oser[d].p : oser[d]); if (v > 0) out[d] = { p: v, src: "Yahoo Finance · " + sym }; });
    } else if (isCedearType(a) && ratio) {
      kind = "calc"; sym = a.underlying || id;
      Object.keys(prices).forEach(function (d) {
        var pr = priceAt(prices, d); if (!pr || pr.date !== d) return; pr = withK(pr);
        var f = fxAt(fx, d), p = pr.p / (pr.k || 1) * ratio, v = null;
        if (!f || daysBetween(f.date, d) > 4) return;
        if (ccy === "ARS") v = f.ccl > 0 ? p / f.ccl : null;
        else if (ccy === "USD_MEP") v = f.ccl > 0 && f.mep > 0 ? p * f.mep / f.ccl : null;
        else if (ccy === "USD_CABLE") v = p;
        if (v > 0) out[d] = { p: v, src: "Calculado: CEDEAR × " + ratio + " ÷ CCL" };
      });
    } else if (a.type === "accion_usa" || /\.E$/.test(id)) {
      kind = "usd"; sym = a.underlying || id.replace(/\.E$/, "");
      Object.keys(prices).forEach(function (d) {
        var pr = priceAt(prices, d); if (!pr || pr.date !== d) return; pr = withK(pr);
        if (ccy === "USD_CABLE") out[d] = { p: pr.p / (pr.k || 1), src: pr.src || "" };
        else { var m = priceInMep(pr, a, fx); if (m) out[d] = { p: m.v, src: pr.src || "" }; }
      });
    } else {
      kind = "mep";
      Object.keys(prices).forEach(function (d) {
        var pr = priceAt(prices, d); if (!pr || pr.date !== d) return; pr = withK(pr);
        var m = priceInMep(pr, a, fx); if (m) out[d] = { p: m.v, src: pr.src || "" };
      });
    }
    var label = kind === "origen" ? "precio de " + sym + " en EE.UU., en US$" : kind === "calc" ? "precio de " + sym + " en US$, calculado con el CEDEAR (× ratio ÷ CCL)" : kind === "usd" ? "precio en US$" : "en dólar MEP";
    var v = { kind: kind, sym: sym, label: label, series: out };
    if (VCACHE) VCACHE.set(prices, { fx: fx, org: org, a: a, ops: state.ops, v: v });
    return v;
  }
  function splitAdj(state, id) {
    var assets = state.assets || {}, out = [];
    (state.ops || []).forEach(function (o) { if (o && o.type === "split" && num(o.factor) > 0 && num(o.factor) !== 1 && (o.assetId === id || canonId(assets, o.assetId) === id)) out.push([o.date, num(o.factor)]); });
    return out.length ? out.sort(function (x, y) { return x[0] < y[0] ? -1 : 1; }) : null;
  }
  var USD_VIEW = { priceCurrency: "USD_MEP" }; // la serie de vista ya está en dólares: sin conversión
  function variationView(state, id, from, to) {
    var vs = viewSeries(state, id), r = variation(vs.series, USD_VIEW, state.fx, from, to);
    r.kind = vs.kind; r.sym = vs.sym;
    if (r.reason && /dólar MEP/.test(r.reason) && vs.kind !== "mep") r.reason = "Falta el precio de una de las fechas";
    return r;
  }
  // Variación de la vista desde una fecha (misma regla que priceChangeSince, pero con el precio del activo de origen).
  function viewChangeSince(state, assetId, from, to) {
    if (!(state.assets || {})[assetId] || !from) return null;
    var vs = viewSeries(state, assetId), series = vs.series;
    if (!Object.keys(series).length) return null;
    var p0 = priceNear(series, from, 7) || (function () { var ks = Object.keys(series).filter(function (d) { return d >= from && daysBetween(from, d) <= 7; }).sort(); return ks.length ? priceAt(series, ks[0]) : null; })();
    var p1 = priceAt(series, to || "9999-12-31");
    if (!p0 || !p1 || p1.date <= p0.date || !(p0.p > 0)) return null;
    return { from: { date: p0.date, v: p0.p }, to: { date: p1.date, v: p1.p }, pct: p1.p / p0.p - 1, kind: vs.kind, sym: vs.sym };
  }
  /* ---------- Etapa 17/17.1: niveles de las tesis y alertas ----------
     Precio en la MISMA unidad que la ficha (viewSeries): CEDEAR → activo de origen en US$; .E → US$; acción argentina → pesos ÷ MEP.
     Cada nivel es relativo al mercado (índice del activo, `asset.benchmark`, por defecto SPY, serie de precio sin dividendos `state.px`)
     o un precio fijo:
       compra relativa  {mode:"rel", pct:-20, ref:{date, p, m, sym}}  → dispara en ref.p × (M_hoy / ref.m) × (1 + pct)
       venta relativa   {mode:"rel", rate:25, kind, ref}              → dispara en ref.p × (M_hoy / ref.m) × max((1 + rate)^años, 1 + mínimo)
       precio fijo      {p, kind, horizon}                            (sin mode, o mode:"precio")
     "Contra el mercado" es multiplicativo: (1 + suba del activo) ÷ (1 + suba del índice) − 1.
     Compra: "zona" si precio ≤ disparo; "cerca" si ≤ disparo × (1 + margen). Venta: "superado" si ≥ disparo; "cerca" si ≥ disparo × (1 − margen). */
  var THESIS_ACTIVE = { vigente: 1, borrador: 1 };
  function benchSym(state, id) { var a = (state.assets || {})[id] || {}; return a.benchmark || "SPY"; }
  function benchSer(state, sym) { return ((state.px || {})[sym]) || {}; }
  // Punto de partida de un nivel relativo: precio del activo y del índice en la última fecha con precio del activo.
  function levelRef(state, id, today) {
    var vs = viewSeries(state, id), last = priceAt(vs.series, today || "9999-12-31"); if (!last) return null;
    var sym = benchSym(state, id), m = priceAt(benchSer(state, sym), last.date);
    if (!m || daysBetween(m.date, last.date) > 7) return null;
    return { date: last.date, p: last.p, m: m.p, sym: sym };
  }
  function levelMode(l) { return l && l.mode === "rel" ? "rel" : "precio"; }
  // Punto de partida resuelto: la FECHA manda; precio del activo y del índice se releen de las series (que vienen ajustadas por
  // splits y cambios de ratio), así un split posterior no se confunde con una caída. Lo guardado queda solo como respaldo.
  // Sin punto de partida guardado se usa la fecha de la tesis.
  function resolveRef(state, id, l, tDate, vs) {
    var saved = l && l.ref, date = (saved && saved.date) || tDate; if (!date) return saved || null;
    var sym = (saved && saved.sym) || benchSym(state, id);
    var p0 = priceAt((vs || viewSeries(state, id)).series, date), m0 = priceAt(benchSer(state, sym), date);
    if (p0 && m0 && daysBetween(p0.date, date) <= 7 && daysBetween(m0.date, date) <= 7) return { date: date, p: p0.p, m: m0.p, sym: sym };
    return saved && saved.p > 0 && saved.m > 0 ? saved : null;
  }
  // Precio que dispara un nivel relativo en la fecha d (con el índice de esa fecha). null si falta algún dato.
  // Mínimo propio de una venta relativa (en %, 0 a 100); null si no tiene y manda el general.
  function ownMin(l) {
    var v = l && l.min; if (v === undefined || v === null || v === "") return null;
    var n = num(v); return isNum(n) && n >= 0 && n <= 100 ? n / 100 : null;
  }
  function relTrigger(l, side, mD, d, minRel) {
    var ref = l.ref; if (!ref || !(ref.p > 0) || !(ref.m > 0) || !(mD > 0)) return null;
    var mk = mD / ref.m;
    if (side === "buy") return ref.p * mk * (1 + num(l.pct) / 100);
    var yrs = Math.max(0, daysBetween(ref.date, d) / 365.25);
    var om = ownMin(l), mn = om !== null ? om : minRel;
    return ref.p * mk * Math.max(Math.pow(1 + num(l.rate) / 100, yrs), 1 + mn);
  }
  function thesisLevels(state, t, opts) {
    opts = opts || {};
    var margin = isNum(opts.margin) && opts.margin >= 0 ? opts.margin : 0.10, today = opts.today || "9999-12-31";
    var minRel = isNum(opts.minRel) && opts.minRel >= 0 ? opts.minRel : 0.05;
    var vs = viewSeries(state, t.assetId), last = priceAt(vs.series, today), out = [];
    var sym = benchSym(state, t.assetId), bser = benchSer(state, sym);
    var mNow = last ? priceAt(bser, last.date) : null; if (mNow && daysBetween(mNow.date, last.date) > 7) mNow = null;
    var lv = t.levels || {}, firstRef = null;
    [["buy", lv.buy || []], ["sell", lv.sell || []]].forEach(function (pair) {
      pair[1].forEach(function (l, i) {
        if (!l) return;
        var mode = levelMode(l), side = pair[0];
        var r = { side: side, idx: i, mode: mode, kind: side === "buy" ? "compra" : (l.kind || "venta"), horizon: l.horizon || "", note: l.note || "", price: last ? last.p : null, date: last ? last.date : null, state: null, gap: null, p: null };
        if (mode === "rel") {
          var v = side === "buy" ? num(l.pct) : num(l.rate); if (!isNum(v) || (side === "buy" ? v >= 0 : v <= 0)) return;
          r.pct = side === "buy" ? v : null; r.rate = side === "sell" ? v : null;
          if (side === "sell") { var om = ownMin(l); r.minOwn = om !== null; r.min = r.minOwn ? om : minRel; }
          var rf = resolveRef(state, t.assetId, l, t.date, vs); r.ref = rf; r.sym = (rf && rf.sym) || sym;
          if (!firstRef && rf) firstRef = rf;
          var mL = last ? (r.sym === sym ? mNow : priceAt(benchSer(state, r.sym), last.date)) : null;
          if (mL && daysBetween(mL.date, last.date) > 7) mL = null;
          if (last && mL && rf) r.p = relTrigger(Object.assign({}, l, { ref: rf }), side, mL.p, last.date, minRel);
        } else {
          var lp = num(l.p); if (!(lp > 0)) return; r.p = lp;
        }
        if (last && last.p > 0 && r.p > 0) {
          if (side === "buy") { r.gap = Math.max(0, (last.p - r.p) / last.p); r.state = last.p <= r.p ? "zona" : last.p <= r.p * (1 + margin) ? "cerca" : null; }
          else { r.gap = Math.max(0, (r.p - last.p) / last.p); r.state = last.p >= r.p ? "superado" : last.p >= r.p * (1 - margin) ? "cerca" : null; }
          r.vsLevel = last.p / r.p - 1;
        }
        out.push(r);
      });
    });
    // Movimiento contra el mercado desde el punto de partida (el del primer nivel relativo; si no hay, la fecha de la tesis)
    var rel = null, ref0 = firstRef;
    if (!ref0 && t.date && last) { var p0 = priceAt(vs.series, t.date), m0 = priceAt(bser, t.date); if (p0 && m0) ref0 = { date: t.date, p: p0.p, m: m0.p, sym: sym }; }
    var m0Now = ref0 && last ? ((ref0.sym || sym) === sym ? mNow : priceAt(benchSer(state, ref0.sym), last.date)) : null;
    if (ref0 && last && m0Now && ref0.p > 0 && ref0.m > 0) {
      var yrs = daysBetween(ref0.date, last.date) / 365.25, rr = (last.p / ref0.p) / (m0Now.p / ref0.m) - 1;
      rel = { since: ref0.date, sym: ref0.sym || sym, rel: rr, asset: last.p / ref0.p - 1, market: m0Now.p / ref0.m - 1, years: yrs, ann: yrs >= 0.5 ? Math.pow(1 + rr, 1 / yrs) - 1 : null };
    }
    return { kind: vs.kind, sym: vs.sym, label: vs.label, price: last, bench: sym, levels: out, rel: rel, minRel: minRel };
  }
  // Recorrido del precio de disparo de un nivel entre `from` y `to` (para la línea punteada del gráfico).
  function levelPath(state, id, l, side, from, to, opts) {
    var minRel = opts && isNum(opts.minRel) ? opts.minRel : 0.05;
    if (levelMode(l) !== "rel") { var lp = num(l && l.p); return lp > 0 ? [{ date: from, p: lp }, { date: to, p: lp }] : []; }
    var rf = resolveRef(state, id, l, opts && opts.thesisDate); if (!rf) return [];
    var lr = Object.assign({}, l, { ref: rf });
    var bser = benchSer(state, rf.sym || benchSym(state, id)), d0 = from > rf.date ? from : rf.date;
    return Object.keys(bser).filter(function (d) { return d >= d0 && d <= to; }).sort().map(function (d) {
      var m = bser[d], mv = m && typeof m === "object" ? m.p : m; return { date: d, p: relTrigger(lr, side, mv, d, minRel) };
    }).filter(function (x) { return x.p > 0; });
  }
  // Tesis que manda por activo: la vigente; si no hay, el borrador más nuevo. Cerradas y reemplazadas no cuentan.
  function activeTheses(theses) {
    var by = {};
    Object.keys(theses || {}).forEach(function (k) {
      var t = theses[k]; if (!t || !THESIS_ACTIVE[t.status] || !t.assetId) return;
      var cur = by[t.assetId];
      var rank = function (x) { return (x.status === "vigente" ? "1" : "0") + (x.date || "") + (x.createdAt || ""); };
      if (!cur || rank(t) > rank(cur)) by[t.assetId] = Object.assign({ id: k }, t);
    });
    return by;
  }
  function thesisAlerts(state, theses, opts) {
    var act = activeTheses(theses), out = [];
    Object.keys(act).forEach(function (id) {
      var t = act[id], r = thesisLevels(state, t, opts);
      r.levels.forEach(function (l) { if (l.state) out.push(Object.assign({ assetId: id, thesisId: t.id, status: t.status, unit: r.kind, sym: r.sym }, l)); });
    });
    var rk = { zona: 0, superado: 0, cerca: 1 };
    return out.sort(function (a, b) { return rk[a.state] - rk[b.state] || (a.gap || 0) - (b.gap || 0) || (a.assetId < b.assetId ? -1 : 1); });
  }

  // Precio de una operación expresado como la vista (para marcar compras y ventas en el gráfico del activo).
  function nearOrAfter(series, d, tol) {
    var pr = priceNear(series, d, tol);
    if (pr) return pr;
    var ks = Object.keys(series || {}).filter(function (x) { return x > d && daysBetween(d, x) <= tol; }).sort();
    return ks.length ? priceAt(series, ks[0]) : null;
  }
  function opViewPrice(state, op) {
    var id = op.assetId, a = (state.assets || {})[id] || {}, vs = viewSeries(state, id), fx = { mep: num(op.fxMep), ccl: num(op.fxCcl) };
    if (!(fx.mep > 0) || !(fx.ccl > 0)) { var f = fxAt(state.fx || {}, op.date); if (f) { if (!(fx.mep > 0)) fx.mep = f.mep; if (!(fx.ccl > 0)) fx.ccl = f.ccl; } }
    var p = num(op.price) / mergeFactor(state.assets || {}, id);
    if (!isNum(p)) return null;
    // Método general: la operación relativa al cierre propio más cercano (en su moneda), llevada a la escala de la vista
    // de ese día. Sirve para todos los casos: precio de origen sin ratio cargado, cambios de ratio y splits (la vista ya
    // está ajustada y el cierre propio no), acciones del exterior unificadas con su CEDEAR.
    var own = nearOrAfter((state.prices || {})[id] || {}, op.date, 5);
    if (own && own.p > 0) {
      var rel = null, ccy = a.priceCurrency || "ARS";
      if (op.currency === ccy) rel = p / own.p;
      else {
        var ownRaw = priceInMep(Object.assign({}, own, { k: 1 }), a, state.fx || {}), opMep = toUSD(p, op.currency, fx);
        if (ownRaw && ownRaw.v > 0 && isNum(opMep)) rel = opMep / ownRaw.v;
      }
      var vv = nearOrAfter(vs.series, own.date, 5);
      if (isNum(rel) && vv && vv.p > 0) return rel * vv.p;
    }
    if (vs.kind === "origen" || vs.kind === "calc") {
      var ratio = num(a.ratio) > 0 ? num(a.ratio) : null;
      if (!ratio) return null;
      var adj = state.adj && state.adj[id], r = ratio / ratioFactorAt(adj, op.date); // ratio vigente en esa fecha
      if (op.currency === "ARS") return fx.ccl > 0 ? p * r / fx.ccl : null;
      if (op.currency === "USD_MEP") return fx.ccl > 0 && fx.mep > 0 ? p * r * fx.mep / fx.ccl : null;
      if (op.currency === "USD_CABLE") return p * r;
      return null;
    }
    if (vs.kind === "usd" && op.currency === "USD_CABLE") return p;
    return toUSD(p, op.currency, fx);
  }

  /* Rendimiento "como Balanz": (valor − costo) ÷ costo de la posición abierta, pasado a anual en forma simple con los
     días promedio de tenencia (cada compra pesa por su monto en US$). Las ventas, con PPP, sacan de todas las compras
     por igual: no cambian el promedio. Si la posición se cerró y se volvió a abrir, cuentan solo las compras nuevas. */
  function holdingDays(state, id, asOf) {
    var st = unify(state), assets = st.assets || {}, cid = canonId(assets, id);
    var ops = sortOps((st.ops || []).filter(function (o) { return o.assetId === cid && o.date <= asOf; }));
    var qty = 0, lots = [];
    ops.forEach(function (o) {
      var q = num(o.qty) || 0;
      if (o.type === "buy" || o.type === "opening") { var w = opFlowUSD(o, assets); if (qty <= EPS) lots = []; qty += q; if (w > 0) lots.push({ date: o.date, w: w }); }
      else if (o.type === "sell") { qty -= q; if (qty <= EPS) { qty = 0; lots = []; } }
      else if (o.type === "split") { var f = num(o.factor); if (f > 0) qty *= f; }
    });
    if (qty <= EPS || !lots.length) return null;
    var W = 0, S = 0;
    lots.forEach(function (l) { W += l.w; S += l.w * daysBetween(l.date, asOf); });
    return W > 0 ? { days: S / W, first: lots[0].date, lots: lots.length } : null;
  }
  function simpleAnnual(valueUSD, costUSD, days) {
    if (!(costUSD > 0) || !isNum(valueUSD) || !(days > 0)) return null;
    var r = valueUSD / costUSD - 1;
    return { ret: r, tna: r * 365 / days, days: days };
  }

  // Movimientos de un período (from exclusivo, to inclusivo): cantidad y monto en US$ MEP por tipo de operación.
  function periodFlows(state, from, to) {
    state = unify(state);
    var out = {}, assets = state.assets || {};
    (state.ops || []).forEach(function (op) {
      if (!(op.date > from && op.date <= to)) return;
      var r = out[op.type] || (out[op.type] = { n: 0, usd: 0, missing: 0 });
      r.n++;
      var v = null, fx = opFx(op);
      if (op.type === "buy" || op.type === "sell" || op.type === "opening") v = toUSD(num(op.qty) * num(op.price) * priceFactor(assets[op.assetId]), op.currency, fx);
      else if (op.type === "exchange") v = toUSD(num(op.toAmount), op.toCurrency, fx);
      else v = toUSD(num(op.amount), op.currency, fx);
      if (isNum(v)) r.usd += Math.abs(v); else r.missing++;
    });
    return out;
  }
  /* ================= Etapa 6: IPS, simulador y reporte anual ================= */
  // Techos del IPS confirmado (Paso 5): independientes, sobre la cartera total; pueden sumar más de 100%.
  var IPS_SOURCE = "IPS confirmado (31-ago-2026, bloque emergente actualizado el 1-dic-2026), Paso 5";
  // Bloque emergente único: los techos se miden sobre todo EM (Argentina + resto). Argentina y "EM global (ex Argentina)" son sub-bloques solo para ver.
  var EM_BLOCK = "Acciones-EM", EM_SUB_AR = "EM-Argentina", EM_SUB_GL = "EM global (ex Argentina)";
  function normBlock(b) { return b === "Acciones-EM-Argentina" ? EM_BLOCK : b; }
  function emSubOf(a) { return a && (a.geo || a.region) === "Argentina" ? EM_SUB_AR : EM_SUB_GL; }
  var IPS_CEILINGS = [
    { key: "des-bajo", lynch: "Bajo crecimiento", block: "Acciones-Desarrolladas", max: 0.25 },
    { key: "des-estables", lynch: "Estables", block: "Acciones-Desarrolladas", max: 0.40 },
    { key: "des-alto", lynch: "Alto crecimiento", block: "Acciones-Desarrolladas", max: 0.40 },
    { key: "des-ciclicas", lynch: "Cíclicas", block: "Acciones-Desarrolladas", max: 0.25 },
    { key: "des-recup", lynch: "Recuperables", block: "Acciones-Desarrolladas", max: 0.18 },
    { key: "des-oculto", lynch: "Activo oculto", block: "Acciones-Desarrolladas", max: 0.18 },
    { key: "ar-ciclicas", lynch: "Cíclicas", block: "Acciones-EM", max: 0.25 },
    { key: "ar-recup", lynch: "Recuperables", block: "Acciones-EM", max: 0.18 },
    { key: "ar-oculto", lynch: "Activo oculto", block: "Acciones-EM", max: 0.18 },
    { key: "ar-alto", lynch: "Alto crecimiento", block: "Acciones-EM", max: 0.18, note: "casos puntuales" },
    { key: "bonos", block: "Bonos", max: 0.25 },
    { key: "cash", block: "Cash", max: 0.12 },
    { key: "oro", block: "Oro / activos reales", max: 0.08 }
  ];
  function fxForARS(fxSeries, op) {
    var f = opFx(op);
    if (op.currency === "ARS" || (op.currency === "USD_MEP" && isNum(f.mep)) || (op.currency === "USD_CABLE" && isNum(f.ccl))) return f;
    var r = fxAt(fxSeries, op.date);
    if (!r || daysBetween(r.date, op.date) > 4) return f;
    return { mep: isNum(f.mep) ? f.mep : num(r.mep), ccl: isNum(f.ccl) ? f.ccl : num(r.ccl) };
  }
  function ipsBlockOf(a) { if (!a) return null; if (a.block) return normBlock(a.block); return ["bono", "on", "letra"].indexOf(a.type) >= 0 ? "Bonos" : null; }
  function ceilingLabel(c) { return c.lynch ? c.lynch + (c.note ? " (" + c.note + ")" : "") + " · " + c.block.replace("Acciones-", "") : c.block; }
  // holdings: [{id, valueUSD, lynch, block, type}] ; cashUSD: efectivo en US$ (si es negativo cuenta como 0, igual que el peso de Cartera)
  function ipsCheck(holdings, cashUSD, ceilings) {
    ceilings = ceilings || IPS_CEILINGS;
    var cash = Math.max(num(cashUSD) || 0, 0), total = cash, priced = [], unpriced = [], unclassified = [], noCeiling = [];
    (holdings || []).forEach(function (h) { if (isNum(h.valueUSD)) { priced.push(h); total += h.valueUSD; } else unpriced.push(h.id); });
    var used = {};
    var rows = ceilings.map(function (c) {
      var members = priced.filter(function (h) { var bl = ipsBlockOf(h); return bl === c.block && (!c.lynch || h.lynch === c.lynch); });
      members.forEach(function (h) { used[h.id] = 1; });
      var v = members.reduce(function (t, h) { return t + h.valueUSD; }, 0) + (c.block === "Cash" ? cash : 0);
      var w = total > 0 ? v / total : 0;
      var sub = null;
      if (c.block === EM_BLOCK) { sub = {}; sub[EM_SUB_AR] = 0; sub[EM_SUB_GL] = 0; members.forEach(function (h) { sub[emSubOf(h)] += total > 0 ? h.valueUSD / total : 0; }); }
      return { key: c.key, label: ceilingLabel(c), lynch: c.lynch || null, block: c.block, max: c.max, valueUSD: v, weight: w, sub: sub,
        roomUSD: c.max * total - v, status: w > c.max + 1e-9 ? "excedido" : w >= c.max * 0.9 ? "cerca" : "ok",
        assets: members.slice().sort(function (a, b) { return b.valueUSD - a.valueUSD; }).map(function (h) { return { id: h.id, valueUSD: h.valueUSD, weight: total > 0 ? h.valueUSD / total : 0 }; }) };
    });
    priced.forEach(function (h) {
      if (used[h.id]) return;
      var bl = ipsBlockOf(h);
      if (!bl || (/^Acciones-/.test(bl) && !h.lynch)) unclassified.push(h.id); else noCeiling.push({ id: h.id, lynch: h.lynch || null, block: bl, valueUSD: h.valueUSD });
    });
    return { totalUSD: total, cashUSD: cash, rows: rows, unclassified: unclassified, noCeiling: noCeiling, unpriced: unpriced, exceeded: rows.filter(function (r) { return r.status === "excedido"; }), near: rows.filter(function (r) { return r.status === "cerca"; }) };
  }
  // Simulador "qué pasa si": aplica movimientos hipotéticos sobre una copia de las tenencias.
  // move: {kind:"buy"|"sell"|"var", id, usd, pct, funding:"cash"|"aporte", lynch, block, type}
  //  - buy: suma valor (y costo); se paga con efectivo o con un aporte nuevo. Si el activo no existe, se crea con lynch/block.
  //  - sell: resta valor (hasta lo que hay) y pasa a efectivo; estima el resultado realizado con el costo proporcional.
  //  - var: cambia el precio de un activo (id) o de todo un bloque ("bloque:<nombre>") en pct (−0,3 = −30%).
  function simulateMoves(holdings, cashUSD, moves, sopts) {
    var noCash = !!(sopts && sopts.noCash);
    var H = (holdings || []).map(function (h) { return Object.assign({}, h); }), cash = num(cashUSD) || 0, realized = 0, notes = [];
    var find = function (id) { return H.filter(function (h) { return h.id === id; })[0]; };
    (moves || []).forEach(function (m, i) {
      var usd = Math.abs(num(m.usd) || 0), h = m.id ? find(m.id) : null;
      if (m.kind === "buy") {
        if (!(usd > 0)) return;
        if (!h) { h = { id: m.id || ("nuevo-" + (i + 1)), valueUSD: 0, costUSD: 0, lynch: m.lynch || null, block: m.block || null, type: m.type || "cedear", isNew: true }; H.push(h); }
        if (!isNum(h.valueUSD)) { notes.push(h.id + ": no tiene precio, no se puede simular."); return; }
        h.valueUSD += usd; h.costUSD = (num(h.costUSD) || 0) + usd;
        if (m.funding !== "aporte" && !noCash) cash -= usd;
      } else if (m.kind === "sell") {
        if (!h || !isNum(h.valueUSD) || !(usd > 0)) { notes.push((m.id || "?") + ": no está en la cartera o no tiene precio."); return; }
        var q = Math.min(usd, h.valueUSD), cost = h.valueUSD > 0 && isNum(num(h.costUSD)) ? num(h.costUSD) * q / h.valueUSD : 0;
        if (usd > h.valueUSD + 0.005) notes.push(h.id + ": se vende el total (" + Math.round(h.valueUSD * 100) / 100 + " US$).");
        realized += q - cost; h.costUSD = (num(h.costUSD) || 0) - cost; h.valueUSD -= q; if (!noCash) cash += q;
      } else if (m.kind === "var") {
        var pct = num(m.pct); if (!isNum(pct)) return;
        var targets = /^bloque:/.test(m.id || "") ? H.filter(function (x) { return ipsBlockOf(x) === m.id.slice(7); }) : (h ? [h] : []);
        targets.forEach(function (x) { if (isNum(x.valueUSD)) x.valueUSD *= (1 + pct); });
        if (!targets.length) notes.push((m.id || "?") + ": no hay activos para aplicar la variación.");
      }
    });
    H = H.filter(function (h) { return !(isNum(h.valueUSD) && h.valueUSD < 0.005 && !h.isNew); });
    if (cash < -0.005) notes.push("El efectivo queda negativo (" + Math.round(cash * 100) / 100 + " US$): esas compras necesitan un aporte o una venta.");
    return { holdings: H, cashUSD: cash, realizedUSD: realized, notes: notes };
  }
  // Datos del año para impuestos: tenencias al 31/12, rentas cobradas, ventas y amortizaciones con su costo, gastos y movimientos de fondos.
  function annualReport(state, year) {
    state = unify(state);
    var y = String(year), from = y + "-01-01", to = y + "-12-31", assets = state.assets || {};
    var c = compute(state, { asOf: to }), fx31 = fxAt(state.fx, to);
    var holdings = [];
    c.positions.forEach(function (p) {
      var a = assets[p.assetId] || {}, pr = priceAt((state.prices || {})[p.assetId], to), fac = priceFactor(a);
      p.brokers.forEach(function (b) {
        if (!(b.qty > 1e-9)) return;
        var native = pr ? b.qty * pr.p * fac / (pr.k || 1) : null, ccy = a.priceCurrency || "ARS";
        var fxp = pr ? fxAt(state.fx, pr.date) : null;
        holdings.push({ assetId: p.assetId, name: a.name || "", type: a.type || "", broker: b.broker, qty: b.qty, prin: b.prin, price: pr ? pr.p : null, priceDate: pr ? pr.date : null, priceAgeDays: pr ? daysBetween(pr.date, to) : null,
          currency: ccy, valueNative: native, valueUSD: native !== null ? toUSD(native, ccy, fxp) : null, valueARS: native !== null && ccy === "ARS" ? native : null, costUSD: b.costUSD });
      });
    });
    var inYear = function (o) { return o.date >= from && o.date <= to; };
    var income = [], fees = { ARS: 0, USD_MEP: 0, USD_CABLE: 0, usd: 0 }, funds = [];
    sortOps(state.ops || []).filter(inYear).forEach(function (o) {
      var fx = opFx(o);
      if (o.type === "dividend" || o.type === "coupon") {
        var net = num(o.amount) - (num(o.fees) || 0);
        var fa = fxForARS(state.fx, o);
        income.push({ opId: o.id, date: o.date, type: o.type, assetId: o.assetId, broker: o.broker, gross: num(o.amount), withheld: num(o.fees) || 0, net: net, currency: o.currency, fxMep: isNum(fx.mep) ? fx.mep : fa.mep, netUSD: toUSD(net, o.currency, fx), netARS: toARS(net, o.currency, fa) });
      }
      var f = o.type === "fee" ? num(o.amount) : (o.type === "buy" || o.type === "sell" ? num(o.fees) || 0 : 0);
      if (f > 0 && o.currency) { fees[o.currency] = (fees[o.currency] || 0) + f; var fu = toUSD(f, o.currency, fx); if (isNum(fu)) fees.usd += fu; }
      if (o.type === "deposit" || o.type === "withdrawal") funds.push({ date: o.date, type: o.type, broker: o.broker, amount: num(o.amount), currency: o.currency, usd: toUSD(num(o.amount), o.currency, fx) });
    });
    var real = (c.realizations || []).filter(inYear);
    var sum = function (l, k) { return l.reduce(function (t, x) { return isNum(x[k]) ? t + x[k] : t; }, 0); };
    var hasNull = function (l, k) { return l.some(function (x) { return !isNum(x[k]); }); };
    return { year: +y, from: from, to: to, mep31: fx31 ? { date: fx31.date, mep: fx31.mep, ccl: fx31.ccl || null } : null,
      holdings: holdings, income: income, realizations: real, fees: fees, funds: funds, cash: c.cash.rows, errors: c.errors.filter(function (e) { return e.date <= to; }),
      totals: { holdingsUSD: sum(holdings, "valueUSD"), holdingsMissing: holdings.filter(function (h) { return !isNum(h.valueUSD); }).map(function (h) { return h.assetId; }),
        incomeUSD: sum(income, "netUSD"), incomeARS: sum(income, "netARS"), incomeARSincomplete: hasNull(income, "netARS"),
        salesResultUSD: sum(real.filter(function (r) { return r.type === "sell"; }), "resultUSD"), salesResultARS: sum(real.filter(function (r) { return r.type === "sell"; }), "resultARS"), salesResultARSincomplete: hasNull(real.filter(function (r) { return r.type === "sell"; }), "resultARS"),
        amortUSD: sum(real.filter(function (r) { return r.type === "amortization"; }), "proceedsUSD"), feesUSD: fees.usd } };
  }
  // Recorre todas las operaciones y devuelve {opId: [avisos]} (excluye las que el usuario ya revisó: op.qcOk).
  function qualityAll(state, opts) {
    var out = {};
    (state.ops || []).forEach(function (o) { if (o.qcOk) return; var w = qualityCheck(state, o, opts); if (w.length) out[o.id] = w; });
    return out;
  }

  /* ---------- Tenencia disponible para una venta (para el formulario) ---------- */
  function holdingAt(state, assetId, broker, date, excludeOpId) {
    assetId = canonId(state.assets, assetId);
    var st = { assets: state.assets, prices: state.prices, fx: state.fx,
      ops: (state.ops || []).filter(function (o) { return o.id !== excludeOpId; }) };
    var r = compute(st, { asOf: date });
    var s = r.byAsset[assetId];
    if (!s) return { qty: 0, ppcUSD: null };
    var b = (s.brokers || []).filter(function (x) { return x.broker === broker; })[0];
    return b ? { qty: b.qty, prin: b.prin, ppcUSD: b.ppcUSD, costUSD: b.costUSD } : { qty: 0, prin: 0, ppcUSD: null };
  }


  /* ---------- Etapa 7: programación del Actualizador ----------
   * sched = {mode: "off"|"weekdays"|"daily"|"weekly", time: "HH:MM", dow: 1..7 (1 = lunes, 7 = domingo)}
   * Hora de Buenos Aires (UTC−3 todo el año). */
  var SCHED_TZ = "America/Argentina/Buenos_Aires", ART_OFFSET_MIN = -180;
  var DOW_NAMES = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
  var DOW_PLURAL = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados", "domingos"];
  function parseHHMM(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || "").trim());
    if (!m) return null;
    var h = +m[1], mi = +m[2];
    return h <= 23 && mi <= 59 ? { h: h, m: mi } : null;
  }
  function schedValid(sched) {
    if (!sched || sched.mode === "off") return null;
    if (["weekdays", "daily", "weekly"].indexOf(sched.mode) < 0) return "Elegí la frecuencia.";
    if (!parseHHMM(sched.time)) return "La hora no es válida (formato HH:MM, por ejemplo 18:25).";
    if (sched.mode === "weekly" && !(sched.dow >= 1 && sched.dow <= 7)) return "Elegí el día de la semana.";
    return null;
  }
  function schedCron(sched) {
    if (schedValid(sched) || !sched || sched.mode === "off") return null;
    var t = parseHHMM(sched.time);
    var dow = sched.mode === "weekdays" ? "1-5" : sched.mode === "daily" ? "*" : String(sched.dow % 7);
    return "CRON_TZ=" + SCHED_TZ + " " + t.m + " " + t.h + " * * " + dow;
  }
  function schedRuns(sched, dow) { // dow 1..7
    return sched.mode === "daily" || (sched.mode === "weekdays" && dow <= 5) || (sched.mode === "weekly" && dow === sched.dow);
  }
  // Corridas programadas en [from, to) (Date), en orden. Máximo 400.
  function schedOccurrences(sched, from, to) {
    var out = [];
    if (!schedCron(sched)) return out;
    var t = parseHHMM(sched.time), off = ART_OFFSET_MIN * 60000;
    var loc = new Date(from.getTime() + off); // "reloj" de Buenos Aires expresado en UTC
    var day = Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth(), loc.getUTCDate());
    for (var i = 0; i < 400; i++, day += 86400000) {
      var d = new Date(day), dow = d.getUTCDay() || 7;
      var at = new Date(day + (t.h * 60 + t.m) * 60000 - off);
      if (at >= to) break;
      if (at >= from && schedRuns(sched, dow)) out.push(at);
    }
    return out;
  }
  function schedNext(sched, now) { var r = schedOccurrences(sched, now, new Date(now.getTime() + 8 * 86400000)); return r[0] || null; }
  function schedPrev(sched, now) { var r = schedOccurrences(sched, new Date(now.getTime() - 8 * 86400000), now); return r.length ? r[r.length - 1] : null; }
  function schedLabel(sched) {
    if (!sched || sched.mode === "off") return "Desactivada";
    var t = sched.time;
    return sched.mode === "weekdays" ? "Días hábiles (lunes a viernes) a las " + t : sched.mode === "daily" ? "Todos los días a las " + t : "Los " + DOW_PLURAL[sched.dow] + " a las " + t;
  }
  // ¿La última corrida programada dejó registro? jobs: pedidos de precios (cualquier origen).
  // Devuelve null si está todo bien o {at} con la corrida que no dejó rastro.
  function schedMissed(sched, jobs, now, since) {
    if (!schedCron(sched)) return null;
    var prev = schedPrev(sched, new Date(now.getTime() - 45 * 60000));
    if (!prev || (since && prev < new Date(since))) return null;
    var p = prev.getTime();
    var ok = (jobs || []).some(function (j) {
      if (j.type && j.type !== "prices") return false;
      var rq = j.requestedAt ? new Date(j.requestedAt).getTime() : NaN, fin = j.finishedAt ? new Date(j.finishedAt).getTime() : NaN;
      if (rq >= p - 5 * 60000 && rq <= p + 45 * 60000) return true;           // la corrida armó su pedido
      if (j.status === "done" && fin <= p && fin >= p - 3 * 3600000) return true; // no hacía falta: había una actualización reciente
      return (j.status === "pending" || j.status === "running") && rq <= p && rq >= p - 40 * 60000; // había una en curso
    });
    return ok ? null : { at: prev };
  }

  var api = {
    CURRENCIES: CURRENCIES, OP_TYPES: OP_TYPES, ASSET_TYPES: ASSET_TYPES, LABEL: LABEL,
    compute: compute, unify: unify, mergedGroup: mergedGroup, suggestMerges: suggestMerges, canonId: canonId, mergeFactor: mergeFactor, validateShape: validateShape, toUSD: toUSD, toARS: toARS, fxAt: fxAt, priceAt: priceAt,
    priceFactor: priceFactor, xirr: xirr, daysBetween: daysBetween, sortOps: sortOps, holdingAt: holdingAt, num: num,
    addDays: addDays, addMonths: addMonths, REF_KEYS: REF_KEYS, REF_LABEL: REF_LABEL, REF_SHORT: REF_SHORT, refDates: refDates,
    priceNear: priceNear, priceInMep: priceInMep, variation: variation, variations: variations, opFlowUSD: opFlowUSD,
    EM_BLOCK: EM_BLOCK, EM_SUB_AR: EM_SUB_AR, EM_SUB_GL: EM_SUB_GL, emSubOf: emSubOf, normBlock: normBlock,
    valueAt: valueAt, periodReturn: periodReturn, qualityCheck: qualityCheck, qualityAll: qualityAll, findDuplicate: findDuplicate, priceChangeSince: priceChangeSince, spikeDates: spikeDates, ratioFactorAt: ratioFactorAt, cleanSeries: cleanSeries, viewSeries: viewSeries, variationView: variationView, viewChangeSince: viewChangeSince, opViewPrice: opViewPrice, thesisLevels: thesisLevels, levelRef: levelRef, resolveRef: resolveRef, ownMin: ownMin, levelPath: levelPath, activeTheses: activeTheses, thesisAlerts: thesisAlerts, holdingDays: holdingDays, simpleAnnual: simpleAnnual, periodFlows: periodFlows, IPS_CEILINGS: IPS_CEILINGS, IPS_SOURCE: IPS_SOURCE, ipsBlockOf: ipsBlockOf, ipsCheck: ipsCheck, simulateMoves: simulateMoves, annualReport: annualReport, ceilingLabel: ceilingLabel, bondFlows: bondFlows, residualFactor: residualFactor, maturity: maturity, bondYield: bondYield, expectedPayments: expectedPayments, missingCollections: missingCollections, seriesReturn: seriesReturn, benchReturns: benchReturns, IPS_BENCH: IPS_BENCH, evolution: evolution, evolutionDaily: evolutionDaily, periodSummary: periodSummary, evolutionStats: evolutionStats, historyPlan: historyPlan, weekFriday: weekFriday, SCHED_TZ: SCHED_TZ, DOW_NAMES: DOW_NAMES, parseHHMM: parseHHMM, schedValid: schedValid, schedCron: schedCron, schedOccurrences: schedOccurrences, schedNext: schedNext, schedPrev: schedPrev, schedLabel: schedLabel, schedMissed: schedMissed
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof window !== "undefined" ? window : this);
