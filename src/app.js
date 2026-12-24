/* Interfaz de Weitblick (antes Cartera JM). Usa Engine (cálculo) y Store (datos). */
// Logo de Weitblick: la W que sube hacia la estrella (mismo dibujo que web/icon.svg).
var LOGO_SVG = '<svg viewBox="0 0 64 64"><defs><linearGradient id="wbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#12405a"/><stop offset="1" stop-color="#0c2737"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="url(#wbg)"/><path d="M10 22 L20 44 L32 28 L44 44 L54 16" fill="none" stroke="#6fd0ee" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="54" cy="16" r="4.5" fill="#f4b860"/></svg>';
(function () {
  "use strict";

  /* ================= utilidades ================= */
  var E = window.Engine;
  var store = new window.Store();
  var VIEWS = ["inicio", "resumen", "cartera", "variaciones", "evolucion", "rentafija", "asistente", "operaciones", "importar", "conciliar", "activos", "precios", "ajustes", "activo", "informes", "diario", "ips", "impuestos", "guia"];
  var SERVER = "Claude Code Remote";
  var LS_KEY = "cartera-jm-ui";
  function lsGet() { try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}"); } catch (e) { return {}; } }
  function lsSet(o) { try { localStorage.setItem(LS_KEY, JSON.stringify(o)); } catch (e) { /* sin almacenamiento */ } }
  var SAVED = lsGet();
  var S = {
    view: "inicio", calc: null, booted: false, noDb: false,
    caps: { downloads: null, mcp: null }, jobSeen: null, more: false,
    ui: {
      sort: { key: "valueUSD", dir: -1 }, broker: "", type: "", q: "", ccy: "USD", open: {},
      ops: { q: "", type: "", broker: "", asset: "", tab: "ops" }, confirmDel: null,
      assetsQ: "", showAllPrices: false, priceDate: today(), priceDrafts: {}, fxDraft: { date: today(), mep: "", ccl: "" },
      v: Object.assign({ range: "w1", mode: "all", n: "5", dir: "both", thr: "5", broker: "", type: "", lynch: "", sortKey: "w1", sortDir: 1, open: {} }, SAVED.v || {}),
      evo: Object.assign({ range: "all" }, SAVED.evo || {}), tmRange: SAVED.tmRange || "m1"
    },
    form: null, busy: false
  };

  function today() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function isNum(x) { return typeof x === "number" && isFinite(x); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  // Acepta "15.530,50", "15530,5", "15530.5", "1,5"
  function parseNum(s) {
    if (s == null) return null;
    if (typeof s === "number") return isFinite(s) ? s : null;
    s = String(s).trim().replace(/\s|\$|US\$/g, "");
    if (!s) return null;
    if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", ".");
    else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, "");
    else if (/^-?[1-9]\d{0,2}\.\d{3}$/.test(s)) s = s.replace(".", ""); // "1.500" = mil quinientos (formato argentino)
    var n = Number(s);
    return isFinite(n) ? n : null;
  }
  function nf(v, d, dmax) { return Number(v).toLocaleString("es-AR", { minimumFractionDigits: d, maximumFractionDigits: dmax == null ? d : dmax }); }
  function fNum(v, d, dmax) { return isNum(v) ? nf(v, d == null ? 2 : d, dmax) : "—"; }
  function fQty(v) { return isNum(v) ? nf(v, 0, 6) : "—"; }
  function fUSD(v, opt) {
    opt = opt || {};
    if (!isNum(v)) return "—";
    var sign = opt.sign && v > 0 ? "+" : (v < 0 ? "−" : "");
    var d = opt.dec != null ? opt.dec : (Math.abs(v) >= 100000 ? 0 : 2);
    if (d === 0 && Math.abs(v) < 1000) d = 2;
    return sign + "US$ " + nf(Math.abs(v), d);
  }
  function fARS(v, opt) {
    opt = opt || {};
    if (!isNum(v)) return "—";
    var sign = opt.sign && v > 0 ? "+" : (v < 0 ? "−" : "");
    var d = opt.dec != null ? opt.dec : (Math.abs(v) >= 1000000 ? 0 : 2);
    if (d === 0 && Math.abs(v) < 1000) d = 2;
    return sign + "$ " + nf(Math.abs(v), d);
  }
  function fMoney(v, ccy, opt) { return ccy === "ARS" ? fARS(v, opt) : (ccy === "USD_CABLE" ? (isNum(v) ? (v < 0 ? "−" : "") + "US$C " + nf(Math.abs(v), 2) : "—") : fUSD(v, opt)); }
  function fPct(v, d) { if (!isNum(v)) return "—"; d = d == null ? 1 : d; var r = Math.abs(v * 100), z = r < 0.5 * Math.pow(10, -d); var s = z ? "" : (v > 0 ? "+" : "−"); return s + nf(z ? 0 : r, d) + "%"; }
  function cls(v) { return isNum(v) ? (v > 1e-9 ? "up" : (v < -1e-9 ? "dn" : "")) : ""; }
  var MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  var MESES_L = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  function fDate(d) { return d ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4) : "—"; }
  function fDateS(d) { return d ? (+d.slice(8, 10)) + " " + MESES[+d.slice(5, 7) - 1] : "—"; }
  function age(d) { if (!d) return null; return E.daysBetween(d, today()); }
  function ageTxt(d) {
    var a = age(d); if (a === null) return "";
    return a <= 0 ? "hoy" : a === 1 ? "ayer" : "hace " + a + " días";
  }
  var CCY_LABEL = { ARS: "Pesos", USD_MEP: "Dólar MEP", USD_CABLE: "Dólar cable" };
  var CCY_SHORT = { ARS: "ARS", USD_MEP: "USD", USD_CABLE: "USD C" };
  var TYPE_LABEL = { cedear: "CEDEAR", cedear_etf: "CEDEAR ETF", accion_ar: "Acción AR", accion_usa: "Acción EE.UU.", bono: "Bono", on: "ON", letra: "Letra", fci: "FCI", otro: "Otro" };
  var LYNCH = ["Bajo crecimiento", "Estables", "Alto crecimiento", "Cíclicas", "Recuperables", "Activo oculto"];
  var BLOQUES = ["Acciones-Desarrolladas", "Acciones-EM", "Bonos", "Cash", "Oro / activos reales"];
  var OPT = {
    buy: { label: "Compra", tag: "t-buy" }, sell: { label: "Venta", tag: "t-sell" }, opening: { label: "Saldo inicial", tag: "t-open" },
    dividend: { label: "Dividendo", tag: "t-inc" }, coupon: { label: "Renta / cupón", tag: "t-inc" }, amortization: { label: "Amortización", tag: "t-inc" },
    deposit: { label: "Depósito", tag: "" }, withdrawal: { label: "Retiro", tag: "" }, exchange: { label: "Compra/venta USD", tag: "" },
    fee: { label: "Comisión / gasto", tag: "" }, split: { label: "Cambio de ratio", tag: "" }
  };
  function trackCash() { return store.state.settings.trackCash === true; }
  var CASH_TYPES = ["deposit", "withdrawal", "exchange"];
  var TYPE_ORDER = ["buy", "sell", "opening", "dividend", "coupon", "amortization", "deposit", "withdrawal", "exchange", "fee", "split"];

  var ICON = {
    inicio: '<svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/></svg>',
    cartera: '<svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
    operaciones: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
    activos: '<svg viewBox="0 0 24 24"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/></svg>',
    precios: '<svg viewBox="0 0 24 24"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
    ajustes: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    variaciones: '<svg viewBox="0 0 24 24"><path d="M5 20V10M12 20V4M19 20v-7"/></svg>',
    evolucion: '<svg viewBox="0 0 24 24"><path d="M3 20h18"/><path d="M4 16l5-5 4 3 7-8"/></svg>',
    mas: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
    rentafija: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M8 15h3"/></svg>',
    asistente: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/><path d="M9 10h.01M12 10h.01M15 10h.01"/></svg>',
    importar: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 20h16"/></svg>',
    refresh: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
    del: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    informes: '<svg viewBox="0 0 24 24"><path d="M5 4h11v16H6a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1z"/><path d="M16 8h3v10a2 2 0 0 1-2 2"/><path d="M8 8h5M8 12h5M8 16h3"/></svg>',
    ips: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/><path d="M8 7h4" stroke-dasharray="2 2"/></svg>',
    impuestos: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h5"/></svg>',
    diario: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M8 3v18M11 8h5M11 12h4"/></svg>',
    guia: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/></svg>'
  };
  var NAV = [["inicio", "Inicio"], ["cartera", "Cartera"], ["evolucion", "Evolución"], ["informes", "Informes"], ["rentafija", "Renta fija"], ["diario", "Tesis de activos"], ["ips", "IPS"], ["asistente", "Asistente"], ["operaciones", "Operaciones"], ["impuestos", "Impuestos"]];
  var TABS = [["inicio", "Inicio"], ["cartera", "Cartera"], ["evolucion", "Evolución"], ["informes", "Informes"], ["mas", "Más"]];
  var MORE = [["operaciones", "Operaciones"], ["rentafija", "Renta fija"], ["diario", "Tesis de activos"], ["ips", "IPS y simulador"], ["asistente", "Asistente"], ["impuestos", "Impuestos"], ["guia", "Guía de uso"], ["ajustes", "Ajustes y respaldo"]];
  // Pantallas agrupadas: una entrada del menú con subpestañas
  var GROUPS = {
    cartera: [["resumen", "Resumen"], ["cartera", "Posiciones"], ["variaciones", "Variaciones de precio"], ["activos", "Activos"], ["precios", "Precios y dólar"]],
    operaciones: [["operaciones", "Libro"], ["importar", "Importar extracto"], ["conciliar", "Conciliar con el broker"]]
  };
  function groupOf(v) { for (var g in GROUPS) if (GROUPS[g].some(function (x) { return x[0] === v; })) return g; return null; }
  function subtabs() {
    var g = groupOf(S.view); if (!g) return "";
    return '<nav class="subtabs" aria-label="Secciones de ' + (g === "cartera" ? "Cartera" : "Operaciones") + '">' + GROUPS[g].map(function (x) { return '<button type="button" data-nav="' + x[0] + '"' + (x[0] === S.view ? ' aria-current="page"' : "") + ">" + x[1] + "</button>"; }).join("") + "</nav>";
  }

  function toast(msg, err) {
    var t = document.createElement("div");
    t.className = "toast" + (err ? " err" : ""); t.setAttribute("role", "status"); t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, err ? 5200 : 2600);
  }
  function errMsg(e) {
    if (!e) return "Error desconocido.";
    var c = e.code;
    if (c === "quota_exceeded") return "La base de datos llegó a su límite de documentos.";
    if (c === "resource_exhausted") return "Demasiadas operaciones seguidas. Esperá unos segundos y volvé a intentar.";
    if (c === "invalid_argument") return "La base de datos rechazó el dato: " + (e.message || "");
    if (c === "revoked" || c === "not_granted") return "Esta vista perdió acceso a los datos. Recargá la página.";
    return e.message || String(e);
  }

  /* ================= cálculo ================= */
  function recompute() {
    S.calc = E.compute(store.state, { asOf: today() });
  }
  // Etapa 7: resultados caros se recalculan solo cuando cambian los datos (cada lectura de la base trae objetos nuevos).
  var MEMO = {};
  function memo(key, extra, fn) {
    var st = store.state, deps = [st.ops, st.prices, st.fx, st.assets, st.bench].concat(extra || []), m = MEMO[key];
    if (m && m.deps.length === deps.length && m.deps.every(function (d, i) { return d === deps[i]; })) return m.v;
    var v = fn(); MEMO[key] = { deps: deps, v: v }; return v;
  }
  function periodReturnM(from, to) { return memo("pr:" + from + ":" + to, [], function () { return E.periodReturn(store.state, from, to); }); }
  function fxNow() { return S.calc && S.calc.fx; }
  function mepNow() { var f = fxNow(); return f && isNum(f.mep) ? f.mep : null; }
  function inGroup(id) { var g = E.mergedGroup(store.state.assets, id); return function (o) { return g.indexOf(o.assetId) >= 0; }; }
  function opsByAsset(id) { return store.state.ops.filter(inGroup(id)); }
  function errorsByOp() { var m = {}; (S.calc ? S.calc.errors : []).forEach(function (e) { m[e.opId] = e.message; }); return m; }

  /* ================= shell ================= */
  function shell() {
    var nav = NAV.map(function (n) { return '<button type="button" data-nav="' + n[0] + '">' + ICON[n[0]] + "<span>" + n[1] + '</span><span class="badge" data-badge="' + n[0] + '" hidden></span></button>'; }).join("");
    var tabs = TABS.map(function (n) { return n[0] === "mas" ? '<button type="button" data-act="more" id="tab-mas">' + ICON.mas + "<span>Más</span></button>" : '<button type="button" data-nav="' + n[0] + '">' + ICON[n[0]] + "<span>" + n[1] + "</span></button>"; }).join("");
    document.getElementById("root").innerHTML =
      '<header class="topbar"><div class="brand"><span class="mark" aria-hidden="true">' + LOGO_SVG + '</span><b>Weitblick</b></div>' +
      '<div style="display:flex;align-items:center;gap:6px"><div class="tot" id="top-tot"></div><button type="button" class="icon-btn" id="top-upd" data-act="update-prices" aria-label="Actualizar precios" style="color:var(--side-ink2)">' + ICON.refresh + '</button><button type="button" class="icon-btn" data-nav="ajustes" aria-label="Ajustes" style="color:var(--side-ink2)">' + ICON.ajustes + "</button></div></header>" +
      '<div class="app"><aside class="side" aria-label="Navegación">' +
      '<div class="brand"><span class="mark" aria-hidden="true">' + LOGO_SVG + '</span><b>Weitblick</b></div>' +
      '<nav class="nav">' + nav + "</nav>" +
      '<div class="side-sum" id="side-sum"></div>' + '<div class="side-upd" id="side-upd"></div>' +
      '<div class="side-foot"><button type="button" data-nav="guia">Guía de uso</button><button type="button" data-nav="ajustes">Ajustes y respaldo</button><span id="side-fx"></span></div>' +
      "</aside>" +
      '<main class="main" id="main" tabindex="-1"><p class="loading">Cargando tu cartera…</p></main></div>' +
      '<nav class="tabbar" aria-label="Secciones">' + tabs + "</nav>" +
      '<div id="overlay"></div>';
  }

  function setView(v, noHash) {
    if (/^activo-/.test(v)) { S.ui.assetId = v.slice(7); v = "activo"; }
    if (VIEWS.indexOf(v) < 0) v = "inicio";
    if (v !== S.view) S.prevView = S.view;
    S.view = v;
    var hv = v === "activo" && S.ui.assetId ? "activo-" + S.ui.assetId : v;
    if (!noHash) { try { history.replaceState(null, "", "#" + hv); } catch (e) { /* sin historial */ } }
    render();
    var m = $("#main"); if (m) { m.scrollTop = 0; window.scrollTo(0, 0); }
  }

  function renderChrome() {
    var gv = groupOf(S.view) || S.view;
    $$(".nav [data-nav], .tabbar [data-nav]").forEach(function (b) { if (b.getAttribute("data-nav") === gv) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    var tm = $("#tab-mas"); if (tm) { if (MORE.some(function (m) { return m[0] === S.view; }) || S.view === "activo") tm.setAttribute("aria-current", "page"); else tm.removeAttribute("aria-current"); }
    var c = S.calc; if (!c) return;
    var t = c.totals, mep = mepNow();
    var nErr = c.errors.length;
    var badge = $('[data-badge="operaciones"]'); if (badge) { badge.hidden = !nErr; badge.textContent = nErr; }
    var tbadge = $('[data-badge="diario"]'); if (tbadge) { var nal = 0; try { nal = store.state.ops.length ? thesisAlertsNow().length : 0; } catch (x) { nal = 0; } tbadge.hidden = !nal; tbadge.textContent = nal; tbadge.setAttribute("aria-label", nal + " alertas de tesis"); }
    $("#side-sum").innerHTML = store.state.ops.length ?
      '<span class="l">Total cartera</span><span class="v">' + fUSD(t.totalUSD, { dec: 0 }) + '</span>' +
      '<span class="s ' + cls(t.unrealizedUSD) + '">' + fUSD(t.unrealizedUSD, { sign: true, dec: 0 }) + " no realizado (" + fPct(t.unrealizedPct) + ")</span>" : "";
    $("#side-fx").innerHTML = mep ? "MEP " + fNum(mep, 2) + " · " + fDate(c.fx.date) : "Sin dólar MEP cargado";
    var su = $("#side-upd"); if (su) su.innerHTML = updStatus();
    var tu = $("#top-upd"); if (tu) { var busy = !!(WEB.marketLoading || WEB.priceRun); tu.disabled = busy; tu.classList.toggle("spinning", busy); }
    $("#top-tot").innerHTML = store.state.ops.length ? fUSD(t.totalUSD, { dec: 0 }) + "<small>" + (mep ? "MEP " + fNum(mep, 0) : "sin MEP") + "</small>" : "";
  }

  function render() {
    renderChrome();
    var main = $("#main"); if (!main) return;
    if (S.noDb) { main.innerHTML = '<div class="empty"><h2>No se puede acceder a los datos</h2><p>Entrá con tu cuenta para ver y cargar tu cartera. Esta copia no tiene acceso a la base de datos.</p></div>'; return; }
    if (!store.isReady()) { main.innerHTML = '<p class="loading">Cargando tu cartera…</p>'; return; }
    if (store.error) {
      main.innerHTML = '<div class="alert err"><div><b>No se pudieron leer los datos</b><p>' + esc(errMsg(store.error)) + ". Recargá la página.</p></div></div>";
      return;
    }
    var fn = { inicio: vInicio, resumen: vResumen, cartera: vCartera, variaciones: vVariaciones, evolucion: vEvolucion, rentafija: vRentaFija, asistente: vAsistente, operaciones: vOps, importar: vImportar, conciliar: vConciliar, activos: vActivos, precios: vPrecios, ajustes: vAjustes, activo: vActivo, informes: vInformes, diario: vDiario, ips: vIps, impuestos: vImpuestos, guia: vGuia }[S.view];
    var html = fn(), stb = subtabs();
    if (stb) { var k = html.indexOf("</header>"); html = k >= 0 ? html.slice(0, k + 9) + stb + html.slice(k + 9) : stb + html; }
    main.innerHTML = bkBanner() + html;
    bkMaybeResume();
    afterRender();
  }
  function afterRender() {
    // valores de los borradores de precios (para no perder lo tipeado al refrescar)
    $$("input[data-price-draft]").forEach(function (i) { var k = i.getAttribute("data-price-draft"); if (S.ui.priceDrafts[k] != null) i.value = S.ui.priceDrafts[k]; });
  }

  /* ================= INICIO ================= */
  function vInicio() {
    var st = store.state, c = S.calc, t = c.totals;
    var nAssets = Object.keys(st.assets).length, nOps = st.ops.length;
    var hasPrices = Object.keys(st.prices).length > 0 && mepNow();
    if (!nOps) {
      var step = function (n, done, title, txt, act, btn) {
        return '<div class="step' + (done ? " done" : "") + '"><span class="n">' + (done ? "✓" : n) + "</span><b>" + title + "</b><p class=\"dim\" style=\"margin:0\">" + txt + "</p>" +
          (act ? '<div><button type="button" class="btn ' + (done ? "sec" : "") + ' small" data-act="' + act + '">' + btn + "</button></div>" : "") + "</div>";
      };
      return ph("Inicio", "Tu cartera medida en dólar MEP, calculada a partir de tus operaciones.") +
        '<div class="empty"><h2>Empecemos a cargar tu cartera</h2>' +
        "<p>La app calcula cantidades, precio promedio y resultados a partir de lo que cargues. Si no tenés el historial completo, cargá cada activo con un <b>saldo inicial</b>: la cantidad y el precio promedio que te muestra el broker hoy.</p>" +
        '<div class="steps">' +
        step(1, nOps > 0, "Cargá tus tenencias", "Una operación de saldo inicial por activo y broker, o tus compras y ventas. Los activos nuevos se crean al cargar la operación.", "new-opening", "Cargar saldo inicial") +
        step(2, !!mepNow(), "Cargá el dólar MEP", "Se usa para pasar a dólares todo lo que está en pesos.", "go-precios", "Ir a Precios") +
        step(3, hasPrices, "Cargá los precios actuales", "Con eso la app calcula el valor y el resultado de cada posición.", "go-precios", "Ir a Precios") +
        "</div></div>";
    }
    var mep = mepNow();
    var priced = c.positions.filter(function (p) { return p.price; });
    var oldest = priced.reduce(function (m, p) { return !m || p.price.date < m ? p.price.date : m; }, null);
    var stale = priced.filter(function (p) { return age(p.price.date) > 4; });
    var h = ph("Inicio", c.fx ? "Valores en dólar MEP · MEP " + fNum(mep, 2) + " del " + fDate(c.fx.date) : "Cargá el dólar MEP para ver los valores en dólares.");
    h += '<section class="hero"><div><div class="l">Total cartera</div><div class="v">' + fUSD(t.totalUSD, { dec: 0 }) + "</div>" +
      '<div class="s">Invertido ' + fUSD(t.valueUSD, { dec: 0 }) + (trackCash() ? " · Efectivo " + fUSD(t.cashUSD, { dec: 0 }) : "") + (mep ? ' · <span class="dim">≈ ' + fARS(t.totalUSD * mep, { dec: 0 }) + "</span>" : "") + "</div></div></section>";
    h += thesisAlertBlock();
    h += homeBlock();
    h += '<div class="ribbon" style="margin-top:18px">' +
      kpi("Resultado no realizado", fUSD(t.unrealizedUSD, { sign: true }), cls(t.unrealizedUSD), fPct(t.unrealizedPct) + " sobre el costo de lo que tenés", "teal") +
      kpi("Resultado realizado", fUSD(t.realizedUSD, { sign: true }), cls(t.realizedUSD), "Ventas y amortizaciones, neto de comisiones", "violet") +
      kpi("Dividendos y rentas", fUSD(t.incomeUSD), "", "Cobrados, netos de retenciones", "amber") +
      (function () { var ys = E.evolutionStats(evoSeries().points, st.bench || {}, E.refDates(today()).ytd, today()) || {}; return kpi("Rendimiento en el año", fPct(ys.twr), cls(ys.twr), isNum(ys.spy) ? "S&amp;P 500 " + fPct(ys.spy) + " · Benchmark IPS " + fPct(ys.ips) : "Ver Evolución", "coral"); })() +
      "</div>";
    h += schedMissedAlert();
    h += alertsHtml();
    h += summaryCard();
    var top = c.positions.filter(function (p) { return isNum(p.valueUSD); }).sort(function (a, b) { return b.valueUSD - a.valueUSD; }).slice(0, 6);
    var withPct = c.positions.filter(function (p) { return isNum(p.unrealizedUSD) && p.costUSD > 0; }).map(function (p) { return { p: p, r: p.unrealizedUSD / p.costUSD }; }).sort(function (a, b) { return b.r - a.r; });
    h += '<div class="grid2" style="margin-top:8px"><section><div class="sec-title"><h2>Mayores posiciones</h2><button type="button" class="btn ghost small" data-nav="cartera">Ver cartera</button></div>';
    h += top.length ? '<div class="tw" tabindex="0"><table><tbody>' + top.map(function (p) {
      return '<tr class="row" data-act="open-asset" data-id="' + esc(p.assetId) + '"><td><span class="tk">' + esc(p.assetId) + '</span><span class="sub">' + esc(p.asset.name || TYPE_LABEL[p.asset.type] || "") + "</span></td>" +
        '<td class="num">' + fUSD(p.valueUSD, { dec: 0 }) + '</td><td><span class="wbar"><i style="width:' + Math.min(100, Math.round((p.weight || 0) * 100 / Math.max(top[0].weight || 1, 0.0001))) + '%"></i></span><span class="num">' + fPct(p.weight, 1).replace("+", "") + "</span></td></tr>";
    }).join("") + "</tbody></table></div>" : '<p class="dim">Cargá precios para ver el valor de cada posición.</p>';
    h += '</section><section><div class="sec-title"><h2>Resultado por posición</h2><small>no realizado, sobre el costo</small></div>';
    if (withPct.length) {
      var best = withPct.slice(0, 3), worst = withPct.slice(-3).reverse().filter(function (x) { return best.indexOf(x) < 0; });
      h += '<div class="tw" tabindex="0"><table><tbody>' + best.concat(worst).map(function (x) {
        return '<tr class="row" data-act="open-asset" data-id="' + esc(x.p.assetId) + '"><td><span class="tk">' + esc(x.p.assetId) + '</span></td><td class="num ' + cls(x.p.unrealizedUSD) + '">' + fUSD(x.p.unrealizedUSD, { sign: true, dec: 0 }) + '</td><td class="num ' + cls(x.r) + '">' + fPct(x.r) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    } else h += '<p class="dim">Aparece cuando haya precios cargados.</p>';
    h += "</section></div>";
    return h;
  }
  function kpi(l, v, c, s, tone) { return '<div class="k" data-tone="' + (tone || "teal") + '"><div class="kl">' + l + '</div><div class="kv ' + (c || "") + '">' + v + '</div><div class="ks">' + (s || "") + "</div></div>"; }
  function ph(title, sub, acts) { var hl = HELP_VIEWS[S.view] ? ' <button type="button" class="linkish helplink" data-act="help" data-v="' + S.view + '">Cómo funciona</button>' : ""; return '<header class="ph"><div><h1>' + title + "</h1>" + (sub || hl ? "<p>" + (sub || "") + hl + "</p>" : "") + "</div>" + (acts ? '<div class="acts">' + acts + "</div>" : "") + "</header>"; }

  function alertsHtml() {
    var c = S.calc, a = [];
    if (c.positions.length) { var ipsR = ipsNow(); if (ipsR.exceeded.length) a.push(["err", ipsR.exceeded.length === 1 ? "Techo del IPS superado" : ipsR.exceeded.length + " techos del IPS superados", ipsR.exceeded.map(function (x) { return x.label + ": " + fPct(x.weight, 1).replace("+", "") + " (máx. " + fPct(x.max, 0).replace("+", "") + ")"; }).join(" · "), '<button type="button" class="btn small" data-nav="ips">Ver IPS</button>']); }
    if (c.errors.length) a.push(['err', c.errors.length === 1 ? "Hay 1 operación con un problema" : "Hay " + c.errors.length + " operaciones con problemas", "No se tienen en cuenta en los cálculos hasta que se corrijan.", '<button type="button" class="btn small" data-act="go-errors">Revisar</button>']);
    if (!c.fx) a.push(["", "Falta el dólar MEP", "Sin MEP no se puede pasar a dólares lo que está en pesos.", '<button type="button" class="btn sec small" data-nav="precios">Cargar MEP</button>']);
    else if (age(c.fx.date) > 3) a.push(["", "El dólar MEP es del " + fDate(c.fx.date), "Actualizalo para que los valores en dólares estén al día.", '<button type="button" class="btn sec small" data-nav="precios">Actualizar</button>']);
    if (c.cash.negative.length) a.push(["", "Efectivo negativo en " + c.cash.negative.map(function (n) { return n.broker + " (" + CCY_SHORT[n.currency] + ")"; }).join(", "), "Suele pasar cuando faltan cargar depósitos o la venta que financió una compra. Cargá un depósito o un saldo inicial de efectivo.", '<button type="button" class="btn sec small" data-act="new-deposit">Cargar depósito</button>']);
    if (!a.length) return "";
    return '<ul class="alerts">' + a.map(function (x) { return '<li class="alert ' + x[0] + '"><div><b>' + esc(x[1]) + "</b><p>" + esc(x[2]) + "</p></div>" + x[3] + "</li>"; }).join("") + "</ul>";
  }

  /* ================= CARTERA ================= */
  function vCartera() {
    var c = S.calc, st = store.state, u = S.ui, mep = mepNow();
    var ars = u.ccy === "ARS" && mep;
    var conv = function (v) { return ars ? (isNum(v) ? v * mep : v) : v; };
    var money = function (v, o) { return ars ? fARS(conv(v), o) : fUSD(v, o); };
    // Precio actual y PPP en la moneda elegida: en US$ MEP, o en pesos al MEP de hoy (igual que el valor y el resultado)
    var unitPrice = function (p) { if (!p.price) return null; var u = E.toUSD(p.price.p, p.asset.priceCurrency || "ARS", c.fx); return isNum(u) ? conv(u) : null; };
    var unitFmt = function (v) { return isNum(v) ? (ars ? fARS(v, { dec: v < 100 ? 2 : 0 }) : fUSD(v, { dec: v < 10 ? 4 : 2 })) : "—"; };
    var quoteSub = function (p) { var pr = p.price; if (!pr) return ""; var cur = p.asset.priceCurrency || "ARS", ag = age(pr.date); var same = (ars && cur === "ARS") || (!ars && cur === "USD_MEP"); return '<span class="age' + (ag > 4 ? " old" : "") + '">' + (same ? "" : "cotiza " + fMoney(pr.p, cur) + "<br>") + fDateS(pr.date) + (E.priceFactor(p.asset) !== 1 ? " · por 100 VN" : "") + "</span>"; };
    var brokers = brokersInUse();
    var rows = c.positions.filter(function (p) {
      if (u.broker && !p.brokers.some(function (b) { return b.broker === u.broker; })) return false;
      if (u.type && p.asset.type !== u.type) return false;
      if (u.q && (p.assetId + " " + (p.asset.name || "")).toLowerCase().indexOf(u.q.toLowerCase()) < 0) return false;
      return true;
    });
    var key = u.sort.key, dir = u.sort.dir;
    var getv = {
      assetId: function (p) { return p.assetId; }, qty: function (p) { return p.qty; }, ppcUSD: function (p) { return p.ppcUSD; },
      valueUSD: function (p) { return p.valueUSD; }, unrealizedUSD: function (p) { return p.unrealizedUSD; },
      pct: function (p) { return isNum(p.unrealizedUSD) && p.costUSD > 0 ? p.unrealizedUSD / p.costUSD : null; }, weight: function (p) { return p.weight; },
      tna: function (p) { var x = simpleMap()[p.assetId]; return x ? x.tna : null; }
    }[key] || function (p) { return p.valueUSD; };
    rows.sort(function (a, b) { var x = getv(a), y = getv(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * dir; });

    var filtered = !!(u.broker || u.type || u.q);
    var h = ph("Cartera", "Posiciones abiertas, calculadas desde tus operaciones. Tocá una fila para ver el detalle.",
      '<div class="seg" role="group" aria-label="Moneda"><button type="button" data-act="ccy" data-v="USD" aria-pressed="' + (!ars) + '">US$ MEP</button><button type="button" data-act="ccy" data-v="ARS" aria-pressed="' + (!!ars) + '"' + (mep ? "" : " disabled") + ">$ ARS</button></div>");
    if (!c.positions.length && !c.closed.length) return h + '<div class="empty"><h2>Todavía no hay posiciones</h2><p>Cargá una compra o un saldo inicial para empezar.</p><div><button type="button" class="btn" data-act="new-opening">Cargar saldo inicial</button></div></div>';

    h += '<div class="toolbar"><input type="search" id="f-q" placeholder="Buscar activo" value="' + esc(u.q) + '" aria-label="Buscar activo">' +
      '<div class="chips" role="group" aria-label="Broker"><button type="button" class="chip" data-act="f-broker" data-v="" aria-pressed="' + (!u.broker) + '">Todos</button>' +
      brokers.map(function (b) { return '<button type="button" class="chip" data-act="f-broker" data-v="' + esc(b) + '" aria-pressed="' + (u.broker === b) + '">' + esc(b) + "</button>"; }).join("") + "</div>" +
      '<select id="f-type" aria-label="Tipo"><option value="">Todos los tipos</option>' + Object.keys(TYPE_LABEL).map(function (k) { return '<option value="' + k + '"' + (u.type === k ? " selected" : "") + ">" + TYPE_LABEL[k] + "</option>"; }).join("") + "</select></div>";

    var th = function (k, label, l) { var s = u.sort.key === k ? (u.sort.dir > 0 ? "ascending" : "descending") : "none"; return '<th class="sortable' + (l ? " l" : "") + '" data-act="sort" data-k="' + k + '" aria-sort="' + s + '" scope="col">' + label + "</th>"; };
    h += '<div class="tw ptable" tabindex="0"><table class="wide"><thead><tr>' + th("assetId", "Activo", true) + '<th class="l" scope="col">Broker</th>' + th("qty", "Cantidad") + th("ppcUSD", '<span title="Precio promedio ponderado de compra, con comisiones">' + (ars ? "PPP ($)" : "PPP (US$)") + "</span>") + '<th scope="col">' + (ars ? "Precio actual ($)" : "Precio actual (US$)") + "</th>" +
      th("valueUSD", "Valor actual") + th("unrealizedUSD", "Resultado") + th("pct", "Resultado %") + th("tna", '<span title="Rendimiento simple anualizado, como Balanz: resultado % × 365 ÷ días promedio de tenencia">Anual<br>simple</span>') + th("weight", "Peso") + "</tr></thead><tbody>";
    var tv = 0, tc = 0, tu = 0;
    rows.forEach(function (p) {
      var a = p.asset, pr = p.price, pct = isNum(p.unrealizedUSD) && p.costUSD > 0 ? p.unrealizedUSD / p.costUSD : null;
      if (isNum(p.valueUSD)) { tv += p.valueUSD; tu += p.unrealizedUSD; tc += p.costUSD; }
      var open = !!u.open[p.assetId];
      var ag = pr ? age(pr.date) : null;
      h += '<tr class="row" data-act="toggle-row" data-id="' + esc(p.assetId) + '">' +
        '<td><button type="button" class="rowbtn tk" data-act="toggle-row" data-id="' + esc(p.assetId) + '" aria-expanded="' + open + '" aria-label="' + esc(p.assetId) + ': ' + (open ? "ocultar" : "ver") + ' detalle">' + esc(p.assetId) + '</button> ' + typeTag(a) + '<span class="sub">' + esc(a.name || "") + "</span></td>" +
        '<td class="l">' + p.brokers.map(function (b) { return '<span class="tag">' + esc(b.broker) + "</span>"; }).join(" ") + "</td>" +
        '<td class="num">' + fQty(p.qty) + '</td><td class="num">' + unitFmt(conv(p.ppcUSD / E.priceFactor(a))) + "</td>" +
        '<td class="num" data-label="Precio actual">' + (pr ? unitFmt(unitPrice(p)) + quoteSub(p) : '<span class="pill warn">Sin precio</span>') + "</td>" +
        '<td class="num">' + money(p.valueUSD, { dec: 0 }) + '</td><td class="num ' + cls(p.unrealizedUSD) + '">' + money(p.unrealizedUSD, { sign: true, dec: 0 }) + "</td>" +
        '<td class="num ' + cls(pct) + '">' + fPct(pct) + "</td>" + tnaCell(p) +
        '<td class="num"><span class="wbar"><i style="width:' + Math.round((p.weight || 0) * 100 / Math.max(maxWeight(), 0.0001)) + '%"></i></span>' + fPct(p.weight, 1).replace("+", "") + "</td></tr>";
      if (open) h += '<tr class="detail"><td colspan="10">' + detailHtml(p) + "</td></tr>";
    });
    if (!filtered) {
      c.cash.rows.forEach(function (r) {
        h += '<tr class="cashrow"><td><span class="tk">Efectivo</span><span class="sub">' + CCY_LABEL[r.currency] + '</span></td><td class="l"><span class="tag">' + esc(r.broker) + "</span></td>" +
          '<td class="num">' + fMoney(r.amount, r.currency) + '</td><td></td><td></td><td class="num ' + (r.amount < 0 ? "dn" : "") + '">' + money(r.usd, { dec: 0 }) + "</td><td></td><td></td><td></td><td></td></tr>";
      });
    }
    var totValue = filtered ? tv : tv + c.cash.usd;
    h += '<tr class="total"><td>' + (filtered ? "Total filtrado" : "Total") + '</td><td></td><td></td><td></td><td></td><td class="num">' + money(totValue, { dec: 0 }) + '</td><td class="num ' + cls(tu) + '">' + money(tu, { sign: true, dec: 0 }) + '</td><td class="num ' + cls(tu) + '">' + fPct(tc > 0 ? tu / tc : null) + "</td><td></td><td></td></tr>";
    h += "</tbody></table></div>";
    // Versión en tarjetas para pantallas angostas
    h += '<ul class="pcards" aria-label="Posiciones">' + rows.map(function (p) {
      var a = p.asset, pr = p.price, pct = isNum(p.unrealizedUSD) && p.costUSD > 0 ? p.unrealizedUSD / p.costUSD : null, open = !!u.open[p.assetId];
      return '<li class="pcard"><button type="button" class="pc-head" data-act="toggle-row" data-id="' + esc(p.assetId) + '" aria-expanded="' + open + '">' +
        '<span class="pc-l"><span class="tk">' + esc(p.assetId) + '</span><span class="sub">' + esc(a.name || TYPE_LABEL[a.type] || "") + " · " + p.brokers.map(function (b) { return esc(b.broker); }).join(", ") + "</span></span>" +
        '<span class="pc-r">' + (isNum(p.valueUSD) ? '<b class="num">' + money(p.valueUSD, { dec: 0 }) + '</b><span class="num ' + cls(p.unrealizedUSD) + '">' + money(p.unrealizedUSD, { sign: true, dec: 0 }) + " · " + fPct(pct) + "</span>" : '<span class="pill warn">Sin precio</span><span class="num dim">costo ' + fUSD(p.costUSD, { dec: 0 }) + "</span>") + "</span>" +
        '<span class="pc-m num">' + fQty(p.qty) + " × " + (pr ? unitFmt(unitPrice(p)) + " (" + fDateS(pr.date) + ")" : "sin precio") + " · promedio " + unitFmt(conv(p.ppcUSD / E.priceFactor(a))) + (simpleMap()[p.assetId] ? " · anual simple " + fPct(simpleMap()[p.assetId].tna) : "") + (isNum(p.weight) ? " · peso " + fPct(p.weight, 1).replace("+", "") : "") + "</span></button>" +
        (open ? '<div class="pc-det">' + detailHtml(p) + "</div>" : "") + "</li>";
    }).join("") +
    (filtered ? "" : c.cash.rows.map(function (r) { return '<li class="pcard cash"><div class="pc-head"><span class="pc-l"><span class="tk">Efectivo</span><span class="sub">' + CCY_LABEL[r.currency] + " · " + esc(r.broker) + '</span></span><span class="pc-r"><b class="num ' + (r.amount < 0 ? "dn" : "") + '">' + money(r.usd, { dec: 0 }) + '</b><span class="num dim">' + fMoney(r.amount, r.currency) + "</span></span></div></li>"; }).join("")) +
    '<li class="pcard total"><div class="pc-head"><span class="pc-l"><span class="tk">' + (filtered ? "Total filtrado" : "Total") + '</span></span><span class="pc-r"><b class="num">' + money(totValue, { dec: 0 }) + '</b><span class="num ' + cls(tu) + '">' + money(tu, { sign: true, dec: 0 }) + " · " + fPct(tc > 0 ? tu / tc : null) + "</span></span></div></li></ul>";
    if (!rows.length) h += '<p class="dim">Ninguna posición coincide con el filtro.</p>';
    h += '<p class="dim" style="font-size:13px">' + (ars ? "Todo en pesos al dólar MEP de hoy (" + fNum(mep, 2) + "): precio promedio, precio actual, valor y resultado. Lo que pagaste en pesos históricos está en el detalle de cada activo (“PPP en pesos”)." : "Todo en dólares MEP: precio promedio (incluye comisiones), precio actual pasado al MEP del día, valor y resultado.") + " En bonos, los precios son por 100 de valor nominal.</p>";

    // cerradas
    if (c.closed.length) {
      h += '<div class="sec-title"><h2>Posiciones cerradas</h2><small>' + c.closed.length + " activo" + (c.closed.length > 1 ? "s" : "") + " vendido" + (c.closed.length > 1 ? "s" : "") + " por completo</small></div>";
      h += '<div class="tw" tabindex="0"><table class="wide"><thead><tr><th scope="col">Activo</th><th scope="col">Desde</th><th scope="col">Hasta</th><th scope="col">Días</th><th scope="col">Invertido</th><th scope="col">Resultado</th><th scope="col">Resultado %</th><th scope="col">TIR anual</th><th class="l" scope="col">Revisión</th></tr></thead><tbody>';
      c.closed.slice().sort(function (a, b) { return (b.closedDate || "") < (a.closedDate || "") ? -1 : 1; }).forEach(function (p) {
        h += '<tr class="row" data-act="open-asset" data-id="' + esc(p.assetId) + '"><td><span class="tk">' + esc(p.assetId) + '</span><span class="sub">' + esc(p.asset.name || "") + "</span></td>" +
          '<td class="num">' + fDate(p.firstDate) + '</td><td class="num">' + fDate(p.closedDate) + '</td><td class="num">' + (p.daysHeld == null ? "—" : p.daysHeld) + "</td>" +
          '<td class="num">' + fUSD(p.investedUSD, { dec: 0 }) + '</td><td class="num ' + cls(p.totalUSD) + '">' + fUSD(p.totalUSD, { sign: true, dec: 0 }) + "</td>" +
          '<td class="num ' + cls(p.returnPct) + '">' + fPct(p.returnPct) + '</td><td class="num ' + cls(p.xirr) + '">' + (p.daysHeld > 30 ? fPct(p.xirr) : '<span class="dim" title="Menos de 30 días: la tasa anual no es representativa">—</span>') + "</td>" +
          '<td class="l"><button type="button" class="btn ghost small" data-act="review-open" data-id="' + esc(p.assetId) + '" data-v="' + esc(p.closedDate) + '">' + ((store.state.reviews || {})[reviewKey(p)] ? "Ver revisión" : "Escribir revisión") + "</button></td></tr>";
      });
      h += "</tbody></table></div>";
    }
    return h;
  }
  // Rendimiento simple anualizado de cada posición abierta (como Balanz): resultado % × 365 ÷ días promedio de tenencia.
  function simpleMap() {
    return memo("simple", [today(), S.calc], function () {
      var out = {}, st = store.state, t = today();
      (S.calc ? S.calc.positions : []).forEach(function (p) {
        var hd = E.holdingDays(st, p.assetId, t), sa = hd ? E.simpleAnnual(p.valueUSD, p.costUSD, hd.days) : null;
        if (sa) out[p.assetId] = sa;
      });
      return out;
    });
  }
  function tnaCell(p) {
    var x = simpleMap()[p.assetId];
    if (!x) return '<td class="num">—</td>';
    return '<td class="num ' + cls(x.tna) + '" title="' + fPct(x.ret) + " en " + Math.round(x.days) + ' días promedio de tenencia">' + (x.days < 30 ? '<span class="dim" title="Menos de 30 días promedio: la tasa anual no es representativa">' + fPct(x.tna) + "</span>" : fPct(x.tna)) + "</td>";
  }
  function typeTag(a) { return a && a.type ? '<span class="tag ty-' + esc(a.type) + '">' + esc(TYPE_LABEL[a.type] || a.type) + "</span>" : ""; }
  function maxWeight() { return S.calc.positions.reduce(function (m, p) { return Math.max(m, p.weight || 0); }, 0); }
  function brokersInUse() {
    var set = {};
    (store.state.settings.brokers || []).forEach(function (b) { set[b] = 1; });
    store.state.ops.forEach(function (o) { if (o.broker && o.broker !== "Todos") set[o.broker] = 1; });
    return Object.keys(set);
  }
  function detailHtml(p) {
    var a = p.asset;
    var kv = function (rows) { return '<dl class="kv-list">' + rows.map(function (r) { return "<dt>" + r[0] + "</dt><dd>" + r[1] + "</dd>"; }).join("") + "</dl>"; };
    var brokers = p.brokers.map(function (b) { return [esc(b.broker), fQty(b.qty) + " · PPP " + fUSD(b.ppcUSD, { dec: 4 })]; });
    return '<div class="det">' +
      "<div><h3>Por broker</h3>" + kv(brokers) + "</div>" +
      "<div><h3>Costo</h3>" + kv([["Costo total", fUSD(p.costUSD)], ["PPP en dólares", fUSD(p.ppcUSD, { dec: 4 })], ["PPP en pesos", p.ppcARS ? fARS(p.ppcARS) : "—"]]) + "</div>" +
      "<div><h3>Resultado</h3>" + kv([["No realizado", '<span class="' + cls(p.unrealizedUSD) + '">' + fUSD(p.unrealizedUSD, { sign: true }) + "</span>"], ["Realizado", '<span class="' + cls(p.realizedUSD) + '">' + fUSD(p.realizedUSD, { sign: true }) + "</span>"], ["Dividendos / rentas", fUSD(p.incomeUSD)], ["Total", '<b class="' + cls(p.totalUSD) + '">' + fUSD(p.totalUSD, { sign: true }) + "</b>"]]) + "</div>" +
      "<div><h3>Tiempo</h3>" + kv([["Primera compra", fDate(p.firstDate)], ["Días", p.daysHeld == null ? "—" : String(p.daysHeld)], ["TIR anual", p.daysHeld > 30 ? fPct(p.xirr) : "— (menos de 30 días)"], ["Anual simple (como Balanz)", simpleMap()[p.assetId] ? fPct(simpleMap()[p.assetId].tna) + " · " + Math.round(simpleMap()[p.assetId].days) + " días promedio" : "—"], ["Precio", p.price ? fMoney(p.price.p, a.priceCurrency || "ARS") + " · " + fDate(p.price.date) + (p.price.src ? " · " + esc(p.price.src) : "") : "sin precio"]]) + "</div>" +
      '</div><div style="margin-top:12px;display:flex;flex-wrap:wrap;gap:8px"><button type="button" class="btn small" data-act="open-asset" data-id="' + esc(p.assetId) + '">Ver ficha</button><button type="button" class="btn sec small" data-act="open-asset-ops" data-id="' + esc(p.assetId) + '">Ver sus ' + p.opCount + ' operaciones</button>' +
      '<button type="button" class="btn sec small" data-act="new-op-asset" data-id="' + esc(p.assetId) + '" data-type="buy">Comprar</button>' +
      '<button type="button" class="btn sec small" data-act="new-op-asset" data-id="' + esc(p.assetId) + '" data-type="sell">Vender</button>' +
      '<button type="button" class="btn ghost small" data-act="edit-asset" data-id="' + esc(p.assetId) + '">Editar activo</button></div>';
  }

  /* ================= OPERACIONES ================= */
  function describeOp(o) {
    var a = store.state.assets[o.assetId] || {}, fac = E.priceFactor(a), ccy = o.currency;
    var title = "", sub = [], native = null, nccy = ccy;
    switch (o.type) {
      case "buy": case "sell": case "opening":
        title = (o.assetId || "") + " · " + fQty(o.qty) + " × " + fMoney(o.price, ccy, { dec: o.price < 10 ? 4 : 2 });
        native = o.qty * o.price * fac + (o.type === "sell" ? -(o.fees || 0) : (o.fees || 0));
        if (o.fees) sub.push("comisión " + fMoney(o.fees, ccy));
        break;
      case "dividend": case "coupon":
        title = o.assetId; native = o.amount - (o.fees || 0); if (o.fees) sub.push("retención " + fMoney(o.fees, ccy)); break;
      case "amortization":
        title = o.assetId + " · " + fQty(o.qty) + " VN"; native = o.amount - (o.fees || 0); break;
      case "deposit": case "withdrawal": case "fee":
        title = o.type === "fee" && o.assetId ? o.assetId : CCY_LABEL[ccy]; native = o.type === "deposit" ? o.amount : -o.amount; break;
      case "split":
        title = o.assetId + " · factor " + fNum(o.factor, 0, 4); break;
      case "exchange":
        title = fMoney(o.fromAmount, o.fromCurrency) + " → " + fMoney(o.toAmount, o.toCurrency);
        var rate = o.fromCurrency === "ARS" ? o.fromAmount / o.toAmount : (o.toCurrency === "ARS" ? o.toAmount / o.fromAmount : null);
        if (rate) sub.push("a " + fNum(rate, 2) + " por dólar");
        break;
    }
    sub.unshift(o.broker || "");
    if (o.note) sub.push(o.note);
    var usd = native != null ? E.toUSD(native, ccy, { mep: o.fxMep, ccl: o.fxCcl }) : null;
    return { title: title, sub: sub.filter(Boolean).join(" · "), native: native, nccy: nccy, usd: usd };
  }

  /* ================= MANTENIMIENTO: qué cargar y conciliación ================= */
  var LOAD_SPEC = {
    Balanz: [
      { kind: "ops", name: "Boletos", where: "Resumen de cuenta › Boletos › Reportes (Excel)", what: "compras y ventas, con su comisión" },
      { kind: "mov", name: "Movimientos", where: "Resumen de cuenta › Movimientos › Reportes (Excel)", what: "dividendos, rentas, amortizaciones y vencimientos (netos de retenciones)" },
      { kind: "hold", name: "Tenencia", where: "Mis instrumentos: guardá la página (Ctrl+S, “Página web, un solo archivo” .mhtml), Exportar a Excel o una captura", what: "para conciliar cantidades y valor" }
    ],
    IOL: [
      { kind: "ops", name: "Operaciones finalizadas", where: "reporte “Operaciones finalizadas” (.xls)", what: "compras, ventas y licitaciones" },
      { kind: "mov", name: "Movimientos", where: "reporte “Movimientos” (.xlsx)", what: "dividendos, rentas, amortizaciones y la comisión en dólares de cada operación" },
      { kind: "hold", name: "Tenencia", where: "Mi portafolio valorizado en US$ MEP: guardá la página (Ctrl+S, .mhtml), una captura o el Excel", what: "para conciliar cantidades y valor" }
    ]
  };
  function loadSpec(b) { return LOAD_SPEC[b] || [{ kind: "ops", name: "Operaciones / boletos", where: "extracto de operaciones (Excel o CSV)", what: "compras y ventas" }, { kind: "mov", name: "Movimientos", where: "movimientos de la cuenta", what: "dividendos y rentas (si el formato no se reconoce, cargalos a mano)" }, { kind: "hold", name: "Tenencia", where: "Excel o captura de la tenencia", what: "para conciliar" }]; }
  function loadGuide(open) {
    var st = store.state, log = st.settings.importLog || {}, rec = st.settings.recon || {}, t = today(), stale = false;
    var brokers = brokersInUse().filter(function (b) { return b !== "Todos"; });
    if (!brokers.length) return "";
    var cards = brokers.map(function (b) {
      var items = loadSpec(b).map(function (it, i) {
        var l = it.kind === "hold" ? (rec[b] ? { at: rec[b].at, to: rec[b].at && rec[b].at.slice(0, 10) } : null) : (log[b] || {})[it.kind];
        var age = l && l.to ? E.daysBetween(l.to, t) : null, old = age === null || age > 10;
        if (old) stale = true;
        var stTxt = l ? (it.kind === "hold" ? (rec[b].ok ? "Concilia" : "Con diferencias") + " · " + fDate(rec[b].at.slice(0, 10)) : "Cargado hasta el " + fDate(l.to) + " · " + whenTxt(l.at)) : "Sin cargar desde la app";
        return '<li><span class="lg-n">' + (i + 1) + '</span><div><b>' + esc(it.name) + '</b> <span class="dim">· ' + esc(it.what) + '</span><br><span class="dim" style="font-size:13px">Dónde: ' + esc(it.where) + '</span><br><span class="pill ' + (l && !old && !(it.kind === "hold" && !rec[b].ok) ? "ok" : "warn") + '" style="margin-top:4px">' + esc(stTxt) + "</span></div></li>";
      }).join("");
      return '<div class="lg-card"><h2 class="lg-h">' + esc(b) + '</h2><ol class="lg-list">' + items + "</ol></div>";
    }).join("");
    return '<details class="panel lg"' + (open || stale ? " open" : "") + '><summary><b>Mantenimiento: qué cargar de cada broker</b><span class="dim"> · ' + (stale ? "hay archivos para actualizar" : "al día") + "</span></summary>" +
      '<p class="dim" style="font-size:13.5px;margin:10px 0">Una vez por semana (o después de operar), en este orden: <b>1</b> el extracto de operaciones, <b>2</b> los movimientos (así completa las comisiones en dólares de esas operaciones) y <b>3</b> conciliar con la tenencia. Bajá cada archivo desde la última fecha cargada hasta hoy: si se superpone, lo ya cargado se detecta solo. El efectivo, los fondos y las cauciones quedan fuera de la app.</p>' +
      '<div class="lg-grid">' + cards + '</div><div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn small" data-nav="importar">Importar un archivo</button><button type="button" class="btn sec small" data-nav="conciliar">Conciliar con el broker</button></div></details>';
  }
  // ---- Conciliación ----
  function recResolve(raw) {
    var as = store.state.assets, t = Importer.cleanId(raw);
    if (!t) return null;
    var cands = [t, { GOGLD: "GOOGL", GOGLC: "GOOGL" }[t], Importer.originTicker(t, "", "USD_MEP"), Importer.originTicker(t, "", "USD_CABLE"), /[DC]$/.test(t) ? t.slice(0, -1) : null, /[DC]$/.test(t) ? t.slice(0, -1) + "O" : null];
    for (var i = 0; i < cands.length; i++) if (cands[i] && as[cands[i]]) return cands[i];
    return null;
  }
  function recAppHoldings(b) {
    var out = {}, c = S.calc; if (!c) return out;
    c.positions.forEach(function (p) { p.brokers.forEach(function (x) { if (x.broker === b && x.qty > 1e-9) out[p.assetId] = { qty: x.qty, usd: p.valueUSD === null ? null : p.valueUSD * x.qty / p.qty }; }); });
    return out;
  }
  function recCompare(b) {
    var R = (S.rec || {})[b]; if (!R || !R.rows) return null;
    var as = store.state.assets, app = recAppHoldings(b), seen = {}, rows = [], extra = [];
    var brk = {};
    R.rows.forEach(function (r) {
      var id = recResolve(r.t);
      if (!id) { extra.push(r); return; }
      var k = E.canonId(as, id), q = r.q * E.mergeFactor(as, id);
      (brk[k] = brk[k] || { q: 0, raw: [] }).q += q; brk[k].raw.push(r.t + (id !== r.t ? " → " + id : ""));
    });
    Object.keys(app).concat(Object.keys(brk)).forEach(function (k) {
      if (seen[k]) return; seen[k] = 1;
      var a = app[k] ? app[k].qty : 0, x = brk[k] ? brk[k].q : 0;
      rows.push({ id: k, app: a, brk: x, raw: brk[k] ? brk[k].raw.join(", ") : "", diff: Math.abs(a - x) > Math.max(1e-6, Math.abs(x) * 1e-4) });
    });
    rows.sort(function (p, q) { return (q.diff - p.diff) || (p.id < q.id ? -1 : 1); });
    var appUSD = Object.keys(app).reduce(function (s, k) { return s + (app[k].usd || 0); }, 0);
    return { rows: rows, extra: extra, nDiff: rows.filter(function (r) { return r.diff; }).length, appUSD: appUSD };
  }
  function vConciliar() {
    var st = store.state, rec = st.settings.recon || {};
    S.rec = S.rec || {};
    var h = '<p style="margin:0 0 6px"><button type="button" class="btn ghost small" data-nav="operaciones">← Operaciones</button></p>';
    h += ph("Conciliar con el broker", "Compará lo que calcula la app con la tenencia que muestra cada broker: cantidad por activo y valor de los títulos. Si cierra, lo cargado está completo.");
    var brokers = brokersInUse().filter(function (b) { return b !== "Todos" && Object.keys(recAppHoldings(b)).length; });
    if (!brokers.length) return h + '<div class="empty"><h2>Sin tenencias</h2><p>Importá tus operaciones primero.</p></div>';
    brokers.forEach(function (b) {
      var R = S.rec[b] || {}, cmp = recCompare(b), last = rec[b], app = recAppHoldings(b);
      var appUSD = Object.keys(app).reduce(function (s, k) { return s + (app[k].usd || 0); }, 0);
      h += '<section class="panel" style="margin-bottom:16px"><div class="sec-title" style="margin-top:0"><h2>' + esc(b) + '</h2><small>' + Object.keys(app).length + " activos en la app · títulos " + fUSD(appUSD, { dec: 0 }) + (last ? " · último control " + fDate(last.at.slice(0, 10)) + ": " + (last.ok ? "concilia" : last.nDiff + " diferencias") : "") + "</small></div>";
      h += '<div class="row3" style="align-items:end"><div class="field"><label for="rec-file-' + esc(b) + '">Tenencia del broker (Excel, CSV, página guardada .html o .mhtml, captura o PDF)</label><input type="file" id="rec-file-' + esc(b) + '" data-rec-file="' + esc(b) + '" accept=".xlsx,.xls,.csv,.txt,.html,.htm,.mhtml,.mht,image/png,image/jpeg,image/webp,application/pdf,.pdf" multiple></div>' +
        '<div class="field"><label for="rec-usd-' + esc(b) + '">Valor de los títulos según ' + esc(b) + ' (US$)</label><input type="text" inputmode="decimal" id="rec-usd-' + esc(b) + '" data-rec-usd="' + esc(b) + '" value="' + (isNum(R.usd) ? nf(R.usd, 2) : "") + '" placeholder="sin efectivo ni fondos"></div><div class="dim" style="font-size:13px">' + (R.busy ? '<span class="spin"></span> ' + esc(R.busy) : R.file ? "Leído: " + esc(R.file) + (R.usdAuto && !R.usdTyped ? " · valor sumado de " + R.usdAuto + " activos que sigue la app (sin efectivo ni fondos)" : "") : "") + "</div></div>";
      if (isNum(R.usd)) {
        var d = appUSD - R.usd, pct = R.usd ? d / R.usd : 0;
        h += '<div class="alert ' + (Math.abs(pct) <= 0.005 ? "ok" : "warn") + '" style="margin-top:12px"><div><b>Valor: app ' + fUSD(appUSD, { dec: 0 }) + " · " + esc(b) + " " + fUSD(R.usd, { dec: 0 }) + " · diferencia " + fUSD(d, { sign: true, dec: 0 }) + " (" + fPct(pct) + ")</b><p>" + (Math.abs(pct) <= 0.005 ? "Cierra (diferencia menor a 0,5%: precios de otro horario y dólar MEP del día)." : "Más de 0,5% de diferencia: revisá cantidades, precios sin actualizar o cobros sin cargar.") + "</p></div></div>";
      }
      if (cmp) {
        h += '<div class="tw" tabindex="0" style="margin-top:12px"><table><thead><tr><th class="l" scope="col">Activo</th><th scope="col">En la app</th><th scope="col">En ' + esc(b) + '</th><th class="l" scope="col">Estado</th></tr></thead><tbody>' +
          cmp.rows.map(function (r) { return "<tr" + (r.diff ? ' style="background:var(--warn-bg)"' : "") + '><td class="l"><span class="tk">' + esc(r.id) + "</span>" + (r.raw && r.raw !== r.id ? '<span class="age">' + esc(r.raw) + "</span>" : "") + '</td><td class="num">' + fQty(r.app) + '</td><td class="num">' + fQty(r.brk) + '</td><td class="l">' + (r.diff ? '<span class="pill warn">Diferencia ' + fQty(r.app - r.brk) + "</span>" : '<span class="pill ok">Coincide</span>') + "</td></tr>"; }).join("") + "</tbody></table></div>";
        if (cmp.extra.length) h += '<p class="dim" style="font-size:13px">En ' + esc(b) + " pero no en el catálogo de la app (fondos, efectivo u otros que la app no sigue): " + esc(cmp.extra.map(function (r) { return r.t + " (" + fQty(r.q) + ")"; }).join(", ")) + ".</p>";
        h += '<p style="margin-top:10px"><b>' + (cmp.nDiff ? cmp.nDiff + " activo" + (cmp.nDiff > 1 ? "s" : "") + " con diferencia" : "Todas las cantidades coinciden") + "</b> · " + cmp.rows.length + ' activos comparados. <button type="button" class="btn small" data-act="rec-save" data-v="' + esc(b) + '">Guardar control</button></p>';
        if (cmp.nDiff) h += '<p class="note">Una diferencia suele ser una operación que falta (bajá el extracto desde la última fecha cargada), un dividendo en acciones o cambio de ratio sin cargar, o un vencimiento sin su cobro (archivo de movimientos).</p>';
      }
      h += "</section>";
    });
    return h;
  }
  // Página guardada desde el navegador (.html o .mhtml de "Guardar como"): se lee entera como bytes y se sacan sus tablas.
  function isWebPage(name) { return /\.(html?|mhtml?|mht)$/i.test(name || ""); }
  function readWebPage(file) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () {
        try {
          var bytes = new Uint8Array(fr.result), bin = "", CH = 0x8000;
          for (var i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
          var r = Importer.webPageRows(bin);
          if (!r) throw new Error("no es una página guardada que pueda leer");
          res(r);
        } catch (e) { rej(e); }
      };
      fr.onerror = function () { rej(new Error("no se pudo abrir el archivo")); };
      fr.readAsArrayBuffer(file);
    });
  }
  function recReadFiles(b, files) {
    S.rec[b] = S.rec[b] || {};
    var R = S.rec[b], list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    var sheet = list.filter(function (f) { return /\.(xlsx|xls|csv|txt)$/i.test(f.name || ""); })[0], page = list.filter(function (f) { return isWebPage(f.name); })[0];
    var setRows = function (rows, name) {
      R.rows = rows; R.file = name; R.busy = null;
      // valor de los títulos según el broker: la suma de la columna de valor en dólares de lo que la app sigue (sin efectivo ni fondos)
      if (!R.usdTyped) { var tot = 0, n = 0; rows.forEach(function (r) { if (isNum(r.usd) && recResolve(r.t)) { tot += r.usd; n++; } }); if (n) { R.usd = Math.round(tot * 100) / 100; R.usdAuto = n; } }
      render();
    };
    if (page) {
      R.busy = "Leyendo la página guardada…"; render();
      readWebPage(page).then(function (pg) {
        var out = Importer.holdingRows(pg.rows);
        if (out && out.length) return setRows(out, page.name);
        if (!AI.sample) throw new Error("no encontré una tabla con ticker y cantidad. Probá con el Excel de la tenencia o cargá tu clave de Anthropic para leerla con IA");
        R.busy = "No encontré la tabla: la IA está leyendo el texto de la página…"; render();
        var prompt = "Leé la TENENCIA de una cuenta de " + b + " (broker argentino). Devolvé una fila por instrumento con su ticker tal como figura (ej. METAD, GD35, YM38D, KO.E) y la cantidad (nominales o cuotapartes). Solo datos visibles; no incluyas el efectivo. Números en formato argentino (punto = miles, coma = decimales): devolvelos como números JSON. Respondé SOLO con JSON: {\"filas\":[{\"activo\":\"METAD\",\"cantidad\":30}],\"advertencias\":[]}\n\nTEXTO DE LA PÁGINA:\n" + Importer.htmlText(pg.html).slice(0, 60000);
        return AI.sample.json(prompt, { modelTier: "default", cache: false }).then(function (res) {
          var o2 = ((res && res.filas) || []).map(function (f) { return { t: String(f.activo || "").trim().toUpperCase(), q: typeof f.cantidad === "number" ? f.cantidad : Importer.parseNum(f.cantidad) }; }).filter(function (r) { return r.t && r.q > 0; });
          if (!o2.length) throw new Error("la IA no encontró instrumentos");
          setRows(o2, page.name + " (leído con IA)");
        });
      }).catch(function (e) { R.busy = null; toast(e && e.code ? aiErr(e) : "No se pudo leer la tenencia: " + (e && e.message || e), true); render(); });
      return;
    }
    if (sheet) {
      var fr = new FileReader();
      fr.onload = function () {
        try {
          var rows;
          if (/\.(csv|txt)$/i.test(sheet.name)) rows = Importer.splitCSV(String(fr.result)).rows;
          else {
            var bytes = new Uint8Array(fr.result), head = ""; for (var i = 0; i < Math.min(bytes.length, 2048); i++) head += String.fromCharCode(bytes[i]);
            if (/<\s*(html|table|tr|td)[\s>]/i.test(head)) { var doc = new DOMParser().parseFromString(new TextDecoder("utf-8").decode(bytes), "text/html"); rows = Array.prototype.map.call(doc.querySelectorAll("tr"), function (tr) { return Array.prototype.map.call(tr.querySelectorAll("td,th"), function (td) { return (td.textContent || "").trim(); }); }); }
            else { var wb = XLSX.read(bytes, { type: "array" }); rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" }); }
          }
          var hi = Importer.findHeaderRow(rows), map = Importer.guessColumns((rows[hi] || []).map(String)); map = Importer.pickTickerColumns(rows.slice(hi + 1), map);
          if (map.ticker == null || map.qty == null) throw new Error("no encontré las columnas de ticker y cantidad");
          var out = [];
          rows.slice(hi + 1).forEach(function (r) { var t = String(r[map.ticker] || "").trim(), q = Importer.parseNum(r[map.qty]); if (t && Importer.isPlainTicker(t) && q > 0) out.push({ t: t, q: q }); });
          if (!out.length) throw new Error("no encontré filas con ticker y cantidad");
          setRows(out, sheet.name);
        } catch (e) { R.busy = null; toast("No se pudo leer la tenencia: " + e.message, true); render(); }
      };
      if (/\.(csv|txt)$/i.test(sheet.name)) fr.readAsText(sheet); else fr.readAsArrayBuffer(sheet);
      return;
    }
    if (!AI.sample) return toast("Para leer capturas cargá tu clave de Anthropic en Ajustes, o subí el Excel de la tenencia.", true);
    var imgs = list.filter(function (f) { return /^image\//.test(f.type); }), pdf = list.filter(function (f) { return /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name || ""); })[0];
    R.busy = "La IA está leyendo la tenencia…"; render();
    var prep = pdf ? pdfToInputs(pdf, AI.limits && AI.limits.images ? AI.limits.images.maxCount : 0) : Promise.resolve({ text: "", images: [] });
    prep.then(function (inp) {
      var images = imgs.concat(inp.images || []), opts = { modelTier: "default", cache: false };
      if (images.length) opts.images = images;
      var prompt = "Leé la TENENCIA de una cuenta de " + b + " (broker argentino). Devolvé una fila por instrumento con su ticker tal como figura (ej. METAD, GD35, YM38D, KO.E) y la cantidad (nominales o cuotapartes). Solo datos visibles; no incluyas el efectivo. Números en formato argentino (punto = miles, coma = decimales): devolvelos como números JSON. Respondé SOLO con JSON: {\"filas\":[{\"activo\":\"METAD\",\"cantidad\":30}],\"advertencias\":[]}" + (inp.text ? "\n\nTEXTO DEL DOCUMENTO:\n" + inp.text : "\n\nEl documento está en las imágenes adjuntas.");
      return AI.sample.json(prompt, opts);
    }).then(function (res) {
      var out = ((res && res.filas) || []).map(function (f) { return { t: String(f.activo || "").trim().toUpperCase(), q: typeof f.cantidad === "number" ? f.cantidad : Importer.parseNum(f.cantidad) }; }).filter(function (r) { return r.t && r.q > 0; });
      if (!out.length) throw new Error("la IA no encontró instrumentos");
      setRows(out, list.map(function (f) { return f.name || "captura"; }).join(", ") + " (leído con IA)");
    }).catch(function (e) { R.busy = null; toast(e && e.code ? aiErr(e) : "No se pudo leer: " + (e && e.message || e), true); render(); });
  }
  function recSave(b) {
    var cmp = recCompare(b), R = S.rec[b] || {}; if (!cmp) return;
    var rec = JSON.parse(JSON.stringify(store.state.settings.recon || {}));
    var okVal = !isNum(R.usd) || Math.abs(cmp.appUSD - R.usd) <= Math.abs(R.usd) * 0.005;
    rec[b] = { at: new Date().toISOString(), source: R.file || "", n: cmp.rows.length, nDiff: cmp.nDiff, ok: !cmp.nDiff && okVal, appUSD: Math.round(cmp.appUSD * 100) / 100, brokerUSD: isNum(R.usd) ? R.usd : null, diffs: cmp.rows.filter(function (r) { return r.diff; }).map(function (r) { return { id: r.id, app: r.app, broker: r.brk }; }) };
    store.saveSettings({ recon: rec }).then(function () { toast("Control de " + b + " guardado"); }).catch(function (e) { toast(errMsg(e), true); });
  }

  function vOps() {
    var u = S.ui.ops, st = store.state, errs = errorsByOp();
    var h = ph("Operaciones", "El libro de todo lo que cargaste. Los cálculos salen de acá.", '<button type="button" class="btn sec" data-act="new-op">' + ICON.plus.replace("<svg", '<svg width="16" height="16" style="stroke:currentColor;fill:none;stroke-width:2.2"') + "Operación</button>");
    h += '<div class="seg" style="margin-bottom:14px"><button type="button" data-act="ops-tab" data-v="ops" aria-pressed="' + (u.tab === "ops") + '">Operaciones (' + st.ops.length + ')</button><button type="button" data-act="ops-tab" data-v="audit" aria-pressed="' + (u.tab === "audit") + '">Historial de cambios</button></div>';
    if (u.tab === "audit") return h + auditHtml();
    h += loadGuide(false);
    if (!st.ops.length) return h + '<div class="empty"><h2>Todavía no hay operaciones</h2><p>Cargá tu primera compra o un saldo inicial.</p><div><button type="button" class="btn" data-act="new-opening">Cargar saldo inicial</button></div></div>';
    var assetsUsed = {}; st.ops.forEach(function (o) { if (o.assetId) assetsUsed[o.assetId] = 1; });
    h += '<div class="toolbar"><input type="search" id="o-q" placeholder="Buscar activo o nota" value="' + esc(u.q) + '" aria-label="Buscar">' +
      '<select id="o-type" aria-label="Tipo de operación"><option value="">Todos los tipos</option>' + TYPE_ORDER.map(function (k) { return '<option value="' + k + '"' + (u.type === k ? " selected" : "") + ">" + OPT[k].label + "</option>"; }).join("") + "</select>" +
      '<select id="o-broker" aria-label="Broker"><option value="">Todos los brokers</option>' + brokersInUse().map(function (b) { return '<option' + (u.broker === b ? " selected" : "") + ">" + esc(b) + "</option>"; }).join("") + "</select>" +
      '<select id="o-asset" aria-label="Activo"><option value="">Todos los activos</option>' + Object.keys(assetsUsed).sort().map(function (k) { return '<option' + (u.asset === k ? " selected" : "") + ">" + esc(k) + "</option>"; }).join("") + "</select>" +
      (u.q || u.type || u.broker || u.asset || u.onlyErr || u.onlyQc ? '<button type="button" class="btn ghost small" data-act="ops-clear">Limpiar filtros</button>' : "") + "</div>";
    var qa = memo("qa", [today()], function () { return E.qualityAll(st, { today: today() }); }), nQa = Object.keys(qa).length;
    if (nQa && !u.onlyErr) h += '<div class="alert" style="margin-bottom:12px"><div><b>' + (nQa === 1 ? "1 operación para revisar" : nQa + " operaciones para revisar") + "</b><p>El control de calidad encontró precios, dólares o comisiones que no cierran con los datos guardados, o posibles duplicados. Si están bien, marcalas como revisadas.</p></div>" + (u.onlyQc ? '<button type="button" class="btn sec small" data-act="ops-clear">Ver todas</button>' : '<button type="button" class="btn small" data-act="go-qc">Ver solo esas</button>') + "</div>";
    var nErr = Object.keys(errs).length;
    if (nErr) h += '<div class="alert err" style="margin-bottom:12px"><div><b>' + (nErr === 1 ? "1 operación no se pudo aplicar" : nErr + " operaciones no se pudieron aplicar") + "</b><p>Están marcadas en rojo con el motivo. Editalas para corregirlas; mientras tanto no cuentan en los cálculos.</p></div>" + (u.onlyErr ? "" : '<button type="button" class="btn small" data-act="go-errors">Ver solo esas</button>') + "</div>";
    var list = E.sortOps(st.ops).reverse().filter(function (o) {
      if (u.onlyErr && !errs[o.id]) return false;
      if (u.onlyQc && !qa[o.id]) return false;
      if (u.type && o.type !== u.type) return false;
      if (u.broker && o.broker !== u.broker) return false;
      if (u.asset && o.assetId !== u.asset) return false;
      if (u.q) { var t = ((o.assetId || "") + " " + (o.note || "")).toLowerCase(); if (t.indexOf(u.q.toLowerCase()) < 0) return false; }
      return true;
    });
    if (!list.length) return h + '<p class="dim">Ninguna operación coincide con el filtro.</p>';
    var month = null, lim = u.limit || 200, more = list.length - lim;
    if (more > 0) list = list.slice(0, lim);
    list.forEach(function (o) {
      var m = o.date.slice(0, 7);
      if (m !== month) { if (month) h += "</ul>"; month = m; h += '<h2 class="month">' + MESES_L[+m.slice(5, 7) - 1] + " " + m.slice(0, 4) + '</h2><ul class="oplist">'; }
      var d = describeOp(o), conf = S.ui.confirmDel === o.id;
      h += '<li class="op' + (errs[o.id] ? " has-err" : "") + '" data-op="' + esc(o.id) + '"><span class="d">' + fDate(o.date) + '</span><span class="typecell"><span class="tag ' + OPT[o.type].tag + '">' + OPT[o.type].label + "</span></span>" +
        '<span class="what"><b>' + esc(d.title) + '</b><span class="sub"><span class="tag ' + OPT[o.type].tag + '" style="display:none"></span>' + esc(d.sub) + "</span></span>" +
        '<span class="amt">' + (d.native != null ? fMoney(d.native, d.nccy, { dec: 2 }) : "") + (d.usd != null && o.currency !== "USD_MEP" ? "<small>≈ " + fUSD(d.usd) + "</small>" : "") + "</span>" +
        '<span class="acts"><button type="button" class="icon-btn" data-act="edit-op" data-id="' + esc(o.id) + '" aria-label="Editar">' + ICON.edit + '</button><button type="button" class="icon-btn" data-act="ask-del-op" data-id="' + esc(o.id) + '" aria-label="Borrar">' + ICON.del + "</button></span>" +
        (errs[o.id] ? '<span class="operr">' + esc(errs[o.id]) + "</span>" : "") +
        (qa[o.id] ? '<span class="opqc">' + qa[o.id].map(function (w) { return esc(w.msg); }).join(" ") + ' <button type="button" class="btn ghost small" data-act="qc-ok" data-id="' + esc(o.id) + '">Está bien</button></span>' : "") +
        (conf ? '<div class="confirm"><span>¿Borrar esta operación? Queda registrada en el historial de cambios.</span><button type="button" class="btn danger small" data-act="del-op" data-id="' + esc(o.id) + '">Borrar</button><button type="button" class="btn sec small" data-act="cancel-del">Cancelar</button></div>' : "") + "</li>";
    });
    h += "</ul>";
    if (more > 0) h += '<div style="margin-top:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span class="dim" style="font-size:13.5px">Mostrando las ' + lim + ' más recientes de ' + (lim + more) + '.</span><button type="button" class="btn sec small" data-act="ops-more">Mostrar ' + Math.min(200, more) + ' más</button></div>';
    return h;
  }

  function auditHtml() {
    var a = store.state.audit;
    if (!a.length) return '<p class="dim">Todavía no hay cambios registrados.</p>';
    return '<div class="tw" tabindex="0"><table class="wide"><thead><tr><th scope="col">Cuándo</th><th class="l" scope="col">Qué</th><th class="l" scope="col">Detalle</th></tr></thead><tbody>' +
      a.slice(0, 200).map(function (e) {
        var d = new Date(e.at), det = "";
        var x = e.after || e.before || {};
        if (e.kind === "operación") det = (OPT[x.type] ? OPT[x.type].label : "") + " " + (x.assetId || "") + " " + (x.date ? fDate(x.date) : "") + (x.qty ? " · " + fQty(x.qty) : "") + (x.price ? " × " + fNum(x.price, 2) : "") + (x.amount ? " · " + fNum(x.amount, 2) : "");
        else if (e.kind === "precio") det = e.id + " → " + fNum(x.p, 2);
        else if (e.kind === "tipo de cambio") det = fDate(e.id) + " · MEP " + fNum(x.mep, 2) + (x.ccl ? " · CCL " + fNum(x.ccl, 2) : "");
        else det = e.id;
        return '<tr><td class="num">' + d.toLocaleDateString("es-AR") + " " + d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }) + '</td><td class="l">' + esc(e.action) + " de " + esc(e.kind) + '</td><td class="l" style="white-space:normal">' + esc(det) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }

  /* ================= ACTIVOS ================= */
  function vActivos() {
    var st = store.state, q = S.ui.assetsQ.toLowerCase();
    var counts = {}; st.ops.forEach(function (o) { if (o.assetId) counts[o.assetId] = (counts[o.assetId] || 0) + 1; });
    var list = Object.keys(st.assets).sort().map(function (k) { return st.assets[k]; }).filter(function (a) { return !q || (a.id + " " + (a.name || "") + " " + (a.sector || "")).toLowerCase().indexOf(q) >= 0; });
    var h = ph("Activos", "El catálogo de lo que tenés o tuviste: tipo, moneda en que cotiza, ratio y clasificación para el IPS.", '<button type="button" class="btn" data-act="new-asset">' + ICON.plus.replace("<svg", '<svg width="16" height="16" style="stroke:currentColor;fill:none;stroke-width:2.2"') + "Activo</button>");
    if (!Object.keys(st.assets).length) return h + '<div class="empty"><h2>El catálogo está vacío</h2><p>Los activos se crean solos cuando cargás una operación con un ticker nuevo. También podés crearlos acá.</p><div><button type="button" class="btn" data-act="new-asset">Crear activo</button></div></div>';
    var heldIds = {}; S.calc.positions.forEach(function (p) { heldIds[p.assetId] = 1; });
    var missing = list.filter(function (a) { var b = E.ipsBlockOf(a); return heldIds[a.id] && !a.mergeInto && (!b || (/^Acciones-/.test(b) && !a.lynch)); }).length;
    h += mergePanel(counts);
    h += clsPanel();
    h += '<div class="toolbar"><input type="search" id="a-q" placeholder="Buscar ticker, nombre o sector" value="' + esc(S.ui.assetsQ) + '" aria-label="Buscar activo">' + (missing ? '<span class="pill warn">' + missing + " de tus posiciones sin categoría Lynch o bloque</span>" : "") + "</div>";
    h += '<div class="tw" tabindex="0"><table class="wide"><thead><tr><th scope="col">Activo</th><th class="l" scope="col">Tipo</th><th class="l" scope="col">Cotiza en</th><th scope="col">Ratio</th><th class="l" scope="col">Subyacente</th><th class="l" scope="col">Categoría Lynch</th><th class="l" scope="col">Bloque</th><th class="l" scope="col">Sector</th><th scope="col">Operaciones</th></tr></thead><tbody>';
    list.forEach(function (a) {
      h += '<tr class="row" data-act="open-asset" data-id="' + esc(a.id) + '"><td><span class="tk">' + esc(a.id) + '</span><span class="sub">' + esc(a.name || "") + (a.mergeInto ? ' · <span class="pill">se cuenta como ' + esc(a.mergeInto) + (+a.mergeK && +a.mergeK !== 1 ? " ×" + fNum(+a.mergeK, 0, 4) : "") + "</span>" : "") + "</span></td>" +
        '<td class="l">' + esc(TYPE_LABEL[a.type] || "—") + '</td><td class="l">' + esc(CCY_LABEL[a.priceCurrency] || "—") + '</td><td class="num">' + (a.ratio ? fNum(a.ratio, 0, 4) + ":1" : "—") + "</td>" +
        '<td class="l">' + esc(a.underlying || "—") + '</td><td class="l">' + (a.lynch ? esc(a.lynch) : '<span class="dim">—</span>') + '</td><td class="l">' + (a.block ? esc(E.normBlock(a.block)) + (E.normBlock(a.block) === E.EM_BLOCK ? '<span class="sub">' + esc(E.emSubOf(a)) + "</span>" : "") : '<span class="dim">—</span>') + '</td><td class="l">' + esc(a.sector || "—") + '</td><td class="num">' + (counts[a.id] || 0) + "</td></tr>";
    });
    return h + "</tbody></table></div>";
  }


  /* Unificación de activos: sugerencias con un clic */
  function mergePanel(counts) {
    var st = store.state, sug = E.suggestMerges(st.assets, counts);
    if (!sug.length) return "";
    var h = '<div class="panel" id="merge-panel"><h3 style="margin:0 0 6px;font-size:15px">Activos que parecen ser el mismo</h3><p class="dim" style="margin:0 0 10px;font-size:13.5px">Unificarlos junta sus operaciones en un solo activo: una sola tenencia, un solo PPP y un solo precio. Las operaciones no se tocan y se puede deshacer desde el activo.</p><ul style="list-style:none;margin:0;padding:0;display:grid;gap:8px">';
    sug.forEach(function (x) {
      h += '<li style="display:flex;flex-wrap:wrap;gap:8px;align-items:center"><span><b class="tk">' + esc(x.from) + "</b> → <b class=\"tk\">" + esc(x.to) + "</b>" + (x.k !== 1 ? " (1 de " + esc(x.from) + " = " + fNum(x.k, 0, 4) + " de " + esc(x.to) + ")" : "") + '<span class="sub">' + esc(x.reason) + (x.needRatio ? " · revisá la equivalencia antes de unificar" : "") + "</span></span>" +
        '<span style="margin-left:auto;display:flex;gap:6px"><button type="button" class="btn small" data-act="merge-go" data-id="' + esc(x.from) + '" data-v="' + esc(x.to + "|" + x.k) + '">Unificar</button><button type="button" class="btn sec small" data-act="open-asset-form" data-id="' + esc(x.from) + '">Revisar</button></span></li>';
    });
    return h + "</ul></div>";
  }
  function mergeGo(from, to, k) {
    var a = store.state.assets[from]; if (!a) return;
    return store.saveAsset(Object.assign({}, a, { mergeInto: to, mergeK: k })).then(function () { toast(from + " ahora se cuenta como " + to); }).catch(function (e) { toast(errMsg(e), true); });
  }

  /* ================= PRECIOS ================= */
  // Días hábiles (lunes a viernes) entre dos fechas, inclusive
  function weekdays(from, to) { var out = [], d = new Date(from + "T12:00:00Z"), end = new Date(to + "T12:00:00Z"); while (d <= end) { var w = d.getUTCDay(); if (w > 0 && w < 6) out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); } return out; }
  function fxMissing(from) { var fx = store.state.fx, y = E.addDays ? E.addDays(today(), -1) : today(); return weekdays(from, y).filter(function (d) { return !(fx[d] && fx[d].mep); }); }
  function fxCoverage() {
    var u = S.ui, fx = store.state.fx, ds = Object.keys(fx).filter(function (d) { return fx[d] && fx[d].mep; }).sort();
    if (!u.fxFrom) u.fxFrom = ds.length && ds[0] < "2024-01-01" ? ds[0] : "2024-01-01";
    if (!u.fxJob) { var lj = (store.state.jobs || []).filter(function (j) { return j.type === "fx" && j.origin === "precios"; })[0]; if (lj) u.fxJob = lj.id; }
    var miss = fxMissing(u.fxFrom), job = u.fxJob && (store.state.jobs || []).filter(function (j) { return j.id === u.fxJob; })[0], run = job && jobRunning(job);
    var h = '<div class="fxcov"><div class="t"><b>Historial del dólar</b><span>' + (ds.length ? "Desde el " + fDate(ds[0]) + " · " + ds.length + " días con dato" : "Sin historial todavía") + " · " +
      (miss.length ? '<b class="dn">faltan ' + miss.length + " día" + (miss.length > 1 ? "s" : "") + " hábil" + (miss.length > 1 ? "es" : "") + "</b> desde el " + fDate(u.fxFrom) : '<b class="up">completo</b> desde el ' + fDate(u.fxFrom)) + "</span>" +
      (job && job.status === "done" ? '<span class="dim">Última búsqueda: ' + ((job.found || []).length) + " encontradas" + ((job.missing || []).length ? ", " + job.missing.length + " sin dato (feriados)" : "") + "</span>" : "") + "</div>" +
      '<div class="field" style="max-width:170px"><label for="fx-from">Completar desde</label><input type="date" id="fx-from" value="' + esc(u.fxFrom) + '" max="' + today() + '"></div>' +
      (run ? '<span class="dim" style="font-size:13.5px"><span class="spin"></span>Buscando ' + ((job.dates || []).length) + " fechas…</span>" : '<button type="button" class="btn sec small" data-act="fx-fill"' + (miss.length && S.caps.mcp ? "" : " disabled") + ">Buscar los días que faltan</button>") + "</div>";
    return h;
  }
  function vPrecios() {
    var st = store.state, c = S.calc, u = S.ui;
    var h = ph("Precios", "Los precios los baja un script (sin IA) a un repositorio público de GitHub: BYMA desde data912 y Yahoo Finance, el dólar desde argentinadatos y EE.UU. desde Yahoo Finance. El Actualizador solo los copia a la app. También podés cargar precios a mano.");
    h += updBanner(false);
    // MEP
    var fxs = Object.keys(st.fx).sort().reverse();
    var last = c.fx;
    h += '<section class="panel"><div class="sec-title" style="margin-top:0"><h2>Dólar</h2>' + (last ? '<small>Último: MEP ' + fNum(last.mep, 2) + (last.ccl ? " · CCL " + fNum(last.ccl, 2) : "") + " · " + fDate(last.date) + " (" + ageTxt(last.date) + ")</small>" : '<small>Sin datos todavía</small>') + "</div>" +
      '<form id="fx-form" class="row3" style="align-items:end" novalidate>' +
      '<div class="field"><label for="fx-date">Fecha</label><input type="date" id="fx-date" value="' + esc(u.fxDraft.date) + '" max="' + today() + '"></div>' +
      '<div class="field"><label for="fx-mep">Dólar MEP</label><input type="text" inputmode="decimal" class="numin" id="fx-mep" placeholder="1.542,70" value="' + esc(u.fxDraft.mep) + '"></div>' +
      '<div class="field"><label for="fx-ccl">CCL <span class="dim">(opcional)</span></label><input type="text" inputmode="decimal" class="numin" id="fx-ccl" placeholder="1.609,90" value="' + esc(u.fxDraft.ccl) + '"></div>' +
      '<div><button type="submit" class="btn">Guardar dólar</button></div></form>';
    h += fxCoverage();
    if (fxs.length) h += '<p class="dim" style="font-size:13px;margin:12px 0 0">Registros: ' + fxs.slice(0, 6).map(function (d) { return fDateS(d) + " " + fNum(st.fx[d].mep, 2); }).join(" · ") + (fxs.length > 6 ? " · …" : "") + "</p>";
    h += "</section>";
    // precios
    var held = {}; c.positions.forEach(function (p) { held[p.assetId] = p; });
    var ids = Object.keys(st.assets).sort().filter(function (id) { return u.showAllPrices || held[id]; });
    h += '<div class="sec-title"><h2>Precios de los activos</h2><label class="dim" style="font-size:13.5px;display:flex;gap:6px;align-items:center"><input type="checkbox" data-act="toggle-allprices"' + (u.showAllPrices ? " checked" : "") + "> Mostrar también los que no tenés</label></div>";
    if (!ids.length) return h + '<p class="dim">Cuando cargues tenencias, acá vas a poder cargar sus precios.</p>';
    h += '<div class="toolbar"><div class="field" style="max-width:200px"><label for="p-date">Fecha de los precios</label><input type="date" id="p-date" value="' + esc(u.priceDate) + '" max="' + today() + '"></div>' +
      '<p class="dim" style="font-size:13px;margin:18px 0 0;max-width:60ch">Usá el precio de cierre que muestra tu broker, en la moneda en que cotiza el activo. Los bonos van por cada 100 nominales.</p></div>';
    h += '<form id="prices-form" novalidate><div class="tw stackable" tabindex="0"><table class="wide stack"><thead><tr><th scope="col">Activo</th><th class="l" scope="col">Cotiza en</th><th scope="col">Último precio</th><th class="l" scope="col">Control</th><th scope="col">Cargar a mano</th></tr></thead><tbody>';
    ids.forEach(function (id) {
      var a = st.assets[id], pr = E.priceAt(st.prices[id], today()), ag = pr ? age(pr.date) : null;
      h += "<tr><td><span class=\"tk\">" + esc(id) + '</span><span class="sub">' + esc(a.name || TYPE_LABEL[a.type] || "") + "</span></td>" +
        '<td class="l" data-label="Cotiza en">' + esc(CCY_LABEL[a.priceCurrency] || "Pesos") + (E.priceFactor(a) !== 1 ? ' <span class="dim">· por 100 VN</span>' : "") + "</td>" +
        '<td class="num">' + (pr ? fMoney(pr.p, a.priceCurrency || "ARS") + '<span class="age' + (ag > 4 ? " old" : "") + '">' + fDate(pr.date) + " · " + ageTxt(pr.date) + (pr.src ? " · " + esc(pr.src) : "") + "</span>" : '<span class="pill warn">Sin precio</span>') + "</td>" +
        '<td class="l" data-label="Control" style="white-space:normal;min-width:160px">' + priceStatus(id, pr) + "</td>" +
        '<td style="width:190px" data-label="Cargar a mano"><input type="text" inputmode="decimal" class="numin" data-price-draft="' + esc(id) + '" aria-label="Nuevo precio de ' + esc(id) + '" placeholder="' + (pr ? esc(nf(pr.p, 2)) : "0,00") + '"></td></tr>';
    });
    h += '</tbody></table></div><div style="margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button type="submit" class="btn">Guardar precios</button><span class="dim" style="font-size:13px">Se guardan solo las filas que completaste.</span></div></form>';
    return h;
  }

  /* ================= AJUSTES ================= */
  /* ---------- Migración: activos con descripción larga como id -> ticker de origen ---------- */
  // Un "activo" a migrar agrupa los ids que en realidad son el mismo: el del catálogo y las variantes sin limpiar que quedaron en operaciones.
  function migCandidates() {
    var st = store.state, groups = {};
    var add = function (id) { var k = Importer.cleanId(id); (groups[k] = groups[k] || { key: k, ids: [] }); if (groups[k].ids.indexOf(id) < 0) groups[k].ids.push(id); };
    Object.keys(st.assets).forEach(add);
    st.ops.forEach(function (o) { if (o.assetId) add(o.assetId); });
    return Object.keys(groups).map(function (k) { return groups[k]; }).filter(function (g) {
      var longId = g.key.length > 9 || /^CEDEAR/.test(g.key), orphan = g.ids.some(function (id) { return !st.assets[id]; });
      return longId || orphan && g.ids.some(function (id) { return Importer.cleanId(id) !== id; });
    }).map(function (g) {
      var sg = Importer.suggestSymbol(g.key), ed = (S.ui.mig && S.ui.mig.edits[g.key]) || {};
      var asset = null; g.ids.forEach(function (id) { if (!asset && st.assets[id]) asset = st.assets[id]; });
      return { key: g.key, ids: g.ids, asset: asset, id: ed.id != null ? ed.id : sg.id, name: ed.name != null ? ed.name : ((asset && asset.name && asset.name !== g.key ? asset.name : "") || sg.name), impact: store.renameImpact(g.ids) };
    }).sort(function (a, b) { return a.key < b.key ? -1 : 1; });
  }
  function migPanel() {
    var cands = migCandidates();
    if (!cands.length) return "";
    var st = store.state, mig = S.ui.mig || {}, ready = cands.filter(function (c) { return c.id && c.id !== c.key; });
    var h = '<section class="panel" style="margin-bottom:16px"><h2 style="margin:0 0 6px;font-size:17px;color:var(--ink)">Ordenar activos con nombre largo</h2>' +
      '<p class="dim" style="margin:0 0 10px;font-size:13.5px">Estos activos se cargaron con la descripción del broker como ticker. Poné el ticker de origen (AAPL) y el nombre; al aplicar se actualizan operaciones, precios, tesis y revisiones. Si el ticker ya existe en tu catálogo, se fusionan. No se pierde nada: queda en el historial de cambios.</p>' +
      '<div class="tw" tabindex="0"><table><thead><tr><th class="l" scope="col">Hoy</th><th class="l" scope="col">Ticker de origen</th><th class="l" scope="col">Nombre</th><th class="l" scope="col">Qué se mueve</th></tr></thead><tbody>' +
      cands.map(function (c) {
        var im = c.impact, parts = [];
        if (im.ops) parts.push(im.ops + " operaci" + (im.ops === 1 ? "ón" : "ones")); if (im.prices) parts.push(im.prices + " precio" + (im.prices === 1 ? "" : "s")); if (im.theses) parts.push(im.theses + " tesis"); if (im.reviews) parts.push(im.reviews + " revisión" + (im.reviews === 1 ? "" : "es"));
        var merge = c.id && st.assets[c.id] && c.id !== c.key ? " · se fusiona con " + esc(c.id) + " del catálogo" : "";
        return '<tr><td class="l" style="white-space:normal;max-width:240px"><span class="age" style="white-space:normal" title="' + esc(c.key) + '">' + esc(c.key.length > 48 ? c.key.slice(0, 46) + "…" : c.key) + '</span></td><td class="l"><input type="text" value="' + esc(c.id) + '" data-mig-id="' + esc(c.key) + '" maxlength="14" style="width:96px;text-transform:uppercase' + (c.id ? "" : ";border-color:var(--dn)") + '" aria-label="Ticker de origen de ' + esc(c.key.slice(0, 40)) + '" placeholder="Ej. AAPL"></td><td class="l"><input type="text" value="' + esc(c.name) + '" data-mig-name="' + esc(c.key) + '" style="width:210px" aria-label="Nombre de ' + esc(c.key.slice(0, 40)) + '"></td><td class="l dim" style="white-space:normal">' + (parts.join(" · ") || "solo el catálogo") + merge + "</td></tr>";
      }).join("") + '</tbody></table></div><div style="margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button type="button" class="btn" data-act="mig-go"' + (ready.length && !mig.busy ? "" : " disabled") + ">" + (mig.busy ? "Renombrando " + (mig.progress || "") + "…" : "Aplicar a " + ready.length + " activo" + (ready.length === 1 ? "" : "s")) + '</button><span class="dim" style="font-size:13px">' + (cands.length - ready.length ? (cands.length - ready.length) + " sin ticker todavía: no se tocan." : "") + "</span></div></section>";
    return h;
  }
  function migGo() {
    var cands = migCandidates().filter(function (c) { return c.id && c.id !== c.key; });
    if (!cands.length) return;
    var mig = S.ui.mig = Object.assign({ edits: {} }, S.ui.mig, { busy: true, progress: "0/" + cands.length }), n = 0, p = Promise.resolve();
    var symMap = Object.assign({}, store.state.settings.symbolMap || {});
    render();
    cands.forEach(function (c) {
      p = p.then(function () { return store.renameAsset(c.ids, c.id, c.name); }).then(function () {
        n++; mig.progress = n + "/" + cands.length;
        var a = c.asset || {}; var rec = { id: Importer.cleanId(c.id), name: c.name || "", type: a.type || "", priceCurrency: a.priceCurrency || "" };
        Object.keys(rec).forEach(function (f) { if (!rec[f]) delete rec[f]; });
        symMap[c.key] = rec; render();
      });
    });
    p.then(function () { return store.saveSettings({ symbolMap: symMap }); })
      .then(function () { S.ui.mig = { edits: {} }; toast(n + " activo" + (n === 1 ? "" : "s") + " ordenado" + (n === 1 ? "" : "s")); render(); })
      .catch(function (e) { mig.busy = false; mig.progress = null; toast("Se ordenaron " + n + " de " + cands.length + ". Error: " + errMsg(e), true); render(); });
  }

  /* ---------- Borrar todas las operaciones (doble confirmación) ---------- */
  function delPanel() {
    var st = store.state, d = S.ui.del || { step: 0 }, n = st.ops.length;
    var longN = Object.keys(st.assets).filter(function (id) { return id.length > 9 || /^CEDEAR/.test(id); }).length;
    var h = '<section class="panel" style="margin-top:16px"><h2 style="margin:0 0 6px;font-size:17px;color:var(--ink)">Borrar todas las operaciones</h2>' +
      '<p class="dim" style="margin:0 0 12px;font-size:13.5px">Para volver a importar desde cero. Se borran las operaciones; los activos, precios y dólar se conservan (salvo que lo tildes abajo). Antes conviene descargar un respaldo.</p>';
    if (d.busy) return h + '<p style="margin:0"><span class="spin"></span>Borrando ' + esc(d.progress || "") + "…</p></section>";
    if (!n) return h + '<p class="dim" style="margin:0">No hay operaciones cargadas.</p></section>';
    if (d.step === 0) return h + '<button type="button" class="btn danger" data-act="del-1">Borrar las ' + n + " operaciones…</button></section>";
    var opt = longN ? '<label style="display:flex;gap:8px;align-items:flex-start;margin:0 0 12px;font-size:14px"><input type="checkbox" data-del-assets' + (d.assets ? " checked" : "") + ' style="width:auto;margin-top:3px"><span>Borrar también los ' + longN + " activos con nombre largo (la descripción del broker usada como ticker) y sus precios. Los que ya tienen ticker de origen no se tocan.</span></label>" : "";
    if (d.step === 1) return h + '<div class="formerr" role="alert" style="margin-bottom:12px"><b>Primera confirmación.</b> Vas a borrar <b>' + n + " operaciones</b>. Las posiciones, el costo y los resultados de la cartera se van a vaciar hasta que vuelvas a importar.</div>" +
      opt + '<div style="display:flex;flex-wrap:wrap;gap:8px">' + (S.caps.downloads ? '<button type="button" class="btn sec" data-act="export">Descargar respaldo primero</button>' : "") + '<button type="button" class="btn danger" data-act="del-2">Sí, seguir</button><button type="button" class="btn ghost" data-act="del-cancel">Cancelar</button></div></section>';
    return h + '<div class="formerr" role="alert" style="margin-bottom:12px"><b>Última confirmación.</b> Esto no se puede deshacer desde la app (solo con un respaldo). ¿Borrar definitivamente las ' + n + " operaciones" + (d.assets && longN ? " y " + longN + " activos con nombre largo" : "") + '?</div><div style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" class="btn danger" data-act="del-go">Borrar definitivamente</button><button type="button" class="btn ghost" data-act="del-cancel">Cancelar</button></div></section>';
  }
  function delGo() {
    var d = S.ui.del = Object.assign({}, S.ui.del, { busy: true, progress: "0/" + store.state.ops.length });
    render();
    store.deleteAllOps(function (n, t) { d.progress = n + "/" + t; render(); }, !!d.assets)
      .then(function (r) { S.ui.del = { step: 0 }; toast(r.ops + " operaciones borradas" + (r.assets ? " y " + r.assets + " activos" : "") + ". Ya podés volver a importar."); render(); })
      .catch(function (e) { S.ui.del = { step: 0 }; toast("No se pudo borrar todo: " + errMsg(e), true); render(); });
  }

  // Ajustes con subpestañas (Etapa 18.1); la última elegida se recuerda en este navegador.
  var AJ_TABS = [["cuenta", "Cuenta y claves"], ["precios", "Precios y alertas"], ["respaldo", "Respaldos e importación"], ["datos", "Datos y brokers"]];
  function ajTab() {
    var t = S.ui.ajTab; if (!t) { try { t = localStorage.getItem("cartera.ajTab"); } catch (e) { t = null; } }
    return AJ_TABS.some(function (x) { return x[0] === t; }) ? t : "cuenta";
  }
  function setAjTab(t) { S.ui.ajTab = t; try { localStorage.setItem("cartera.ajTab", t); } catch (e) { /* sin almacenamiento */ } }
  function vAjustes() {
    var st = store.state, brokers = st.settings.brokers || [], tab = ajTab();
    var h = ph("Ajustes", "Tu cuenta y claves, precios y alertas, respaldos e importación, y los datos de la app.");
    h += '<nav class="subtabs" aria-label="Secciones de Ajustes">' + AJ_TABS.map(function (x) { return '<button type="button" data-act="aj-tab" data-v="' + x[0] + '"' + (x[0] === tab ? ' aria-current="page"' : "") + ">" + x[1] + "</button>"; }).join("") + "</nav>";
    if (tab === "cuenta") h += schedPanel("keys");
    if (tab === "precios") {
      h += schedPanel("prices");
      h += '<section class="panel" style="margin-top:0"><h2 style="margin:0 0 6px;font-size:17px;color:var(--ink)">Alertas de tesis</h2><p class="dim" style="margin:0 0 10px;font-size:13.5px">Inicio y el menú «Tesis de activos» avisan cuando el precio de un activo está a menos de este porcentaje de un nivel de compra o de venta de su tesis, y cuando ya lo pasó.</p><div class="row2" style="max-width:560px"><div class="field"><label for="tal-pct">Margen del aviso (%)</label><input type="number" id="tal-pct" min="0" max="50" step="1" inputmode="numeric" value="' + fNum(alertMargin() * 100, 0) + '"></div><div class="field"><label for="tal-min">Mínimo contra el mercado para vender (%)</label><input type="number" id="tal-min" min="0" max="100" step="1" inputmode="numeric" value="' + fNum(minRelPct() * 100, 0) + '"><span class="hint">Es el mínimo general: aunque el ritmo anual se cumpla, la venta relativa pide al menos esta suba total por encima del índice. Cada nivel de venta puede tener su propio mínimo en la tesis.</span></div></div></section>';
    }
    if (tab === "respaldo") {
      h += bkPanel();
      h += '<section class="panel" style="margin-top:16px"><h2 style="margin:0 0 6px;font-size:17px;color:var(--ink)">Descargar respaldo</h2><p class="dim" style="margin:0 0 12px;font-size:13.5px">Descargá todos tus datos (activos, operaciones, precios y dólar) en un archivo JSON. Guardalo cada tanto como copia de seguridad.</p>' +
      '<p style="margin:0 0 12px;font-size:14px">' + Object.keys(st.assets).length + " activos · " + st.ops.length + " operaciones · " + Object.keys(st.prices).length + " series de precios · " + Object.keys(st.fx).length + " días de dólar</p>" +
      (S.caps.downloads ? '<div style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" class="btn" data-act="export">Descargar respaldo (JSON)</button><button type="button" class="btn sec" data-act="export-xlsx">Exportar a Excel</button><button type="button" class="btn sec" data-act="export-csv">Operaciones en CSV</button></div>' : '<p class="dim">La descarga no está disponible en esta vista.</p>') + "</section></div>";
      h += '<section class="panel" style="margin-top:16px"><h2 style="margin:0 0 6px;font-size:17px;color:var(--ink)">Importar desde archivo</h2><p class="dim" style="margin:0 0 12px;font-size:13.5px">Elegí un archivo .json de esta app: un respaldo (de tu carpeta de Drive o descargado) o un archivo con tesis nuevas. Antes de agregar nada vas a ver, por colección, cuántos registros trae el archivo, cuántos tenés hoy y cuántos faltan. Solo se agrega lo que falta.</p>' + restoreHtml() + "</section>";
    }
    if (tab === "datos") {
      h += migPanel();
      h += '<section class="panel" style="margin-top:16px"><h2 style="margin:0 0 6px;font-size:17px;color:var(--ink)">Brokers</h2><p class="dim" style="margin:0 0 12px;font-size:13.5px">Aparecen como opciones al cargar operaciones.</p>' +
        '<div class="chips" style="margin-bottom:12px">' + brokers.map(function (b) { return '<span class="chip" style="cursor:default">' + esc(b) + ' <button type="button" class="icon-btn" style="width:22px;height:22px" data-act="rm-broker" data-v="' + esc(b) + '" aria-label="Quitar ' + esc(b) + '">' + ICON.close + "</button></span>"; }).join("") + "</div>" +
        '<form id="broker-form" style="display:flex;gap:8px" novalidate><input type="text" id="broker-new" placeholder="Nombre del broker" aria-label="Nuevo broker"><button type="submit" class="btn sec">Agregar</button></form></section>';
      h += delPanel();
    }
    return h;
  }



  /* Estado de los precios: un solo lugar (barra lateral; en el celular, el botón de arriba). El detalle está en Cartera › Precios y dólar. */
  function updStatus() {
    var c = S.calc; if (!c || !store.state.ops.length) return "";
    var j = lastJob(), run = jobRunning(j) && !jobStale(j);
    var priced = c.positions.filter(function (p) { return p.price; });
    var newest = priced.reduce(function (m, p) { return !m || p.price.date > m ? p.price.date : m; }, null);
    var stale = priced.filter(function (p) { return age(p.price.date) > 4; }).length, miss = c.totals.missingPrice.length;
    var when = j && j.finishedAt ? new Date(j.finishedAt) : null;
    var line = run ? '<span class="spin" aria-hidden="true"></span>Actualizando precios…' : (when ? "Actualizado " + when.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" }) + " " + when.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }) : newest ? "Último cierre " + fDate(newest) : "Sin precios");
    var warn = [];
    if (j && j.status === "error" && !run) warn.push("la última actualización falló");
    if (miss) warn.push(miss + " sin precio");
    if (stale) warn.push(stale + " con precio viejo");
    return '<div class="su-row"><span class="su-dot ' + (run ? "run" : warn.length ? "warn" : "ok") + '" aria-hidden="true"></span><button type="button" class="su-txt" data-nav="precios" title="Ver el detalle en Cartera › Precios y dólar">' + line + (warn.length ? "<small>" + esc(warn.join(" · ")) + "</small>" : "") + "</button></div>" +
      '<button type="button" class="su-btn" data-act="update-prices"' + (run || S.busy || !S.caps.mcp ? " disabled" : "") + ">" + ICON.refresh.replace("<svg", '<svg width="14" height="14" style="stroke:currentColor;fill:none;stroke-width:2"') + (run ? "Actualizando…" : "Actualizar precios") + "</button>";
  }

  /* ================= ACTUALIZADOR ================= */
  function lastJob() { return (store.state.jobs || []).filter(function (j) { return !j.type || j.type === "prices"; })[0] || null; }
  function jobRunning(j) { return j && (j.status === "pending" || j.status === "running"); }
  function updButton() {
    var j = lastJob(), run = jobRunning(j) && !jobStale(j);
    return '<button type="button" class="btn upd-btn" data-act="update-prices"' + (run || S.busy || !S.caps.mcp ? " disabled" : "") + ">" + ICON.refresh.replace("<svg", '<svg width="16" height="16" style="stroke:currentColor;fill:none;stroke-width:2"') + (run ? "Actualizando…" : "Actualizar precios") + "</button>";
  }
  function jobStale(j) { return j && jobRunning(j) && (Date.now() - new Date(j.requestedAt).getTime()) > 40 * 60000; }
  function updBanner(compact) {
    var b = updBanner0(compact), sl = compact ? "" : schedLine(), ma = schedMissedAlert();
    if (sl) {
      var k = b.indexOf('<div class="t">');
      if (k >= 0) { var e = b.indexOf("</div>", k); b = b.slice(0, e) + sl.replace("<span>", '<span class="sched">') + b.slice(e); }
      else b += '<div class="upd"><div class="t">' + sl + "</div></div>";
    }
    return ma + b;
  }
  function updBanner0(compact) {
    var j = lastJob();
    if (!S.caps.mcp && !j) return compact ? "" : '<div class="upd"><div class="t"><b>Actualización automática no disponible en esta vista</b><span>Abrí la app desde Claude para usar el Actualizador. Podés cargar precios a mano abajo.</span></div></div>';
    if (!j) return compact ? "" : '<div class="upd"><div class="t"><b>Todavía no se actualizaron precios</b><span>Tocá "Actualizar precios": el Actualizador copia los últimos cierres de tus posiciones, el dólar MEP y los benchmarks desde el repositorio de precios. Tarda uno o dos minutos.</span></div></div>';
    var when = function (iso) { var d = new Date(iso); return d.toLocaleDateString("es-AR") + " " + d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }); };
    if (jobStale(j)) return '<div class="upd err"><div class="t"><b>El último pedido no terminó</b><span>Pedido ' + when(j.requestedAt) + '. Podés volver a pedir la actualización.</span></div></div>';
    if (jobRunning(j)) {
      var n = (j.items || []).length;
      return '<div class="upd run" role="status"><div class="t"><b><span class="spin" aria-hidden="true"></span>' + (j.status === "running" ? "Buscando precios de " + n + " activo" + (n === 1 ? "" : "s") + "…" : "Pedido enviado, esperando al Actualizador…") + '</b><span>Pedido ' + when(j.requestedAt) + '. Suele tardar entre 3 y 15 minutos según la cantidad de activos. Podés seguir usando la app o cerrarla.</span></div></div>';
    }
    if (j.status === "error") return '<div class="upd err"><div class="t"><b>La última actualización falló</b><span>' + esc(j.error || "Sin detalle") + " · " + when(j.finishedAt || j.requestedAt) + "</span></div></div>";
    var sm = j.summary || {};
    var parts = [];
    if (sm.ok) parts.push(sm.ok + " verificados");
    if (sm.single) parts.push(sm.single + " con una fuente");
    if (sm.discrepancy) parts.push(sm.discrepancy + " para revisar");
    if (sm.error) parts.push(sm.error + " sin dato");
    if (compact && !sm.discrepancy && !sm.error) return '<div class="upd ok"><div class="t"><b>Precios actualizados el ' + when(j.finishedAt) + "</b><span>" + esc(parts.join(" · ")) + "</span></div></div>";
    return '<div class="upd ' + (sm.discrepancy || sm.error ? "err" : "ok") + '"><div class="t"><b>Última actualización: ' + when(j.finishedAt) + "</b><span>" + esc(parts.join(" · ") || "Sin resultados") + (j.notes ? " · " + esc(j.notes) : "") + "</span></div>" + (compact && (sm.discrepancy || sm.error) ? '<button type="button" class="btn sec small" data-nav="precios">Ver detalle</button>' : "") + "</div>";
  }
  function priceStatus(id, pr) {
    var meta = store.state.priceMeta[id];
    var st = pr && pr.status, chk = pr && pr.chk;
    var map = { ok: ["ok", "Verificado"], discrepancy: ["err", "Revisar"], single: ["", "Una fuente"], manual: ["", "Manual"] };
    var m = map[st] || (pr && pr.src === "manual" ? map.manual : ["", pr ? "Sin control" : "—"]);
    var h = '<span class="pill ' + m[0] + '">' + m[1] + "</span>";
    if (chk) h += '<span class="age" style="white-space:normal">' + esc(chk) + "</span>";
    var a = store.state.assets[id];
    if (meta && meta.suggestRatio && a && !a.ratio) h += '<span class="age" style="white-space:normal">Ratio detectado: ' + esc(meta.suggestRatio) + ':1 · <button type="button" class="btn ghost small" style="padding:0 4px" data-act="set-ratio" data-id="' + esc(id) + '" data-v="' + esc(meta.suggestRatio) + '">Usarlo</button></span>';
    return h;
  }

  // Arma el pedido: posiciones actuales + qué cierres de referencia faltan.
  function buildPriceJob() {
    var st = store.state, t = today(), refs = E.refDates(t);
    var items = S.calc.positions.map(function (p) {
      var a = p.asset, series = st.prices[p.assetId] || {};
      var need = ["last"];
      E.REF_KEYS.forEach(function (k) { if (!E.priceNear(series, refs[k], 7)) need.push(k); });
      var it = { id: p.assetId, ticker: p.assetId, type: a.type || "otro", priceCurrency: a.priceCurrency || "ARS", need: need };
      if (a.ratio) it.ratio = a.ratio;
      if (a.underlying) it.underlying = a.underlying;
      return it;
    });
    var bench = {};
    ["SPY", "ACWI", "AGG", "GLD"].forEach(function (b) {
      var series = st.bench[b] || {}, need = ["last"];
      E.REF_KEYS.forEach(function (k) { if (!E.priceNear(series, refs[k], 7)) need.push(k); });
      bench[b] = need;
    });
    return { type: "prices", status: "pending", requestedAt: new Date().toISOString(), today: t, refs: refs, items: items, bench: bench };
  }
  var MCP_COPY = {
    server_not_connected: "El conector “Claude Code Remote” no está disponible para tu cuenta. Activalo en claude.ai → Configuración → Conectores.",
    not_in_manifest: "No se dio permiso a la app para disparar el Actualizador. Recargá la página y aceptá el permiso.",
    needs_reauth: "Volvé a conectar “Claude Code Remote” en claude.ai → Configuración → Conectores.",
    blocked_by_policy: "La política de tu cuenta no permite disparar tareas desde esta app.",
    selection_required: "Elegí cuál conector “Claude Code Remote” usar en el aviso de Claude y volvé a intentar."
  };
  function requestUpdate() {
    var w = store.state.worker;
    if (!S.caps.mcp) return toast("La actualización automática no está disponible en esta vista.", true);
    if (!w || !w.triggerId) return toast("Falta configurar el Actualizador.", true);
    if (!S.calc.positions.length) return toast("Primero cargá tus tenencias: el Actualizador busca precios de tus posiciones.", true);
    var job = buildPriceJob(), jobRef = null;
    S.busy = true; render();
    store.createJob(job).then(function (ref) {
      jobRef = ref;
      return S.caps.mcp.callTool(SERVER, "fire_trigger", { trigger_id: w.triggerId, text: JSON.stringify({ job: ref.path }) });
    }).then(function () {
      S.busy = false; S.jobSeen = jobRef ? jobRef.id : null;
      toast("Actualización pedida. Los precios aparecen solos cuando termine.");
      render();
    }).catch(function (e) {
      S.busy = false;
      var msg = (e && MCP_COPY[e.code]) || (e && e.code === "tool_error" ? "El Actualizador no se pudo disparar: " + (e.message || "") : errMsg(e));
      if (jobRef) store.markJob(jobRef.id, { status: "error", error: msg, finishedAt: new Date().toISOString() }).catch(function () { /* */ });
      toast(msg, true); render();
    });
  }
  function watchJobs() {
    var j = lastJob();
    if (!j || !S.jobSeen || j.id !== S.jobSeen) return;
    if (j.status === "done") { S.jobSeen = null; var sm = j.summary || {}; toast("Precios actualizados" + (sm.discrepancy ? " · " + sm.discrepancy + " para revisar" : "")); }
    else if (j.status === "error") { S.jobSeen = null; toast("La actualización falló: " + (j.error || ""), true); }
  }

  /* ================= ETAPA 7: PROGRAMACIÓN DEL ACTUALIZADOR ================= */
  var SCHED_MODES = [["off", "Desactivada (solo con el botón)"], ["weekdays", "Días hábiles (lunes a viernes)"], ["daily", "Todos los días"], ["weekly", "Una vez por semana"]];
  function curSched() { var w = store.state.worker || {}; return w.schedule || { mode: "off", time: "18:25", dow: 1 }; }
  function schedDraft() { return S.ui.sched || Object.assign({ time: "18:25", dow: 1 }, curSched()); }
  function autoItems() {
    return S.calc.positions.map(function (p) {
      var a = p.asset || {}, it = { id: p.assetId, ticker: p.assetId, type: a.type || "otro", priceCurrency: a.priceCurrency || "ARS" };
      if (a.ratio) it.ratio = a.ratio;
      if (a.underlying) it.underlying = a.underlying;
      return it;
    }).sort(function (x, y) { return x.id < y.id ? -1 : 1; });
  }
  // Mantiene config/autoJob con las posiciones actuales mientras haya una programación activa.
  function syncAutoJob() {
    var st = store.state;
    if (!st.autoJobLoaded || curSched().mode === "off" || S.autoJobSaving) return;
    var items = autoItems(), cur = (st.autoJob && st.autoJob.items) || null;
    if (cur && JSON.stringify(cur) === JSON.stringify(items)) return;
    S.autoJobSaving = true;
    store.saveAutoJob(items).catch(function () { /* vista sin permiso de escritura */ }).then(function () { S.autoJobSaving = false; });
  }
  function schedLine() {
    var sc = curSched(), w = store.state.worker || {};
    if (!w.schedTriggerId) return "";
    if (sc.mode === "off") return '<span>Actualización automática desactivada · <button type="button" class="linkish" data-nav="ajustes" data-aj="precios">Programarla</button></span>';
    var nx = E.schedNext(sc, new Date());
    return "<span>Automática: " + esc(E.schedLabel(sc).toLowerCase()) + (nx ? " · próxima " + esc(whenTxt(nx.toISOString())) : "") + ' · <button type="button" class="linkish" data-nav="ajustes" data-aj="precios">Cambiar</button></span>';
  }
  function schedMissedAlert() {
    var sc = curSched(); if (sc.mode === "off") return "";
    var miss = E.schedMissed(sc, store.state.jobs || [], new Date(), sc.updatedAt);
    if (!miss) return "";
    return '<div class="upd err" role="status"><div class="t"><b>La actualización programada del ' + esc(whenTxt(miss.at.toISOString())) + " no dejó registro</b><span>Suele pasar cuando se alcanzó el límite de uso del plan de Claude (las tareas programadas usan el mismo plan). Podés actualizar ahora con el botón.</span></div></div>";
  }
  function schedPanel(part) {
    if (part === "keys") return "";
    var w = store.state.worker || {}, sc = curSched(), d = schedDraft();
    var h = '<section class="panel" style="margin-bottom:16px" aria-labelledby="sch-h"><h2 id="sch-h" style="margin:0 0 6px;font-size:17px;color:var(--ink)">Actualización automática de precios</h2>' +
      '<p class="dim" style="margin:0 0 12px;font-size:13.5px">El botón "Actualizar precios" sigue funcionando siempre. Además podés programar que el Actualizador corra solo. Usa la hora de Buenos Aires y consume tu plan de Claude igual que el botón. Los cierres del día suelen estar disponibles desde las 17:30, así que conviene programarlo después de las 18.</p>';
    if (!w.schedTriggerId) return h + '<p class="dim">Falta configurar la tarea programada.</p></section>';
    var nx = sc.mode !== "off" ? E.schedNext(sc, new Date()) : null;
    h += '<p style="margin:0 0 12px;font-size:14px"><b>Ahora:</b> ' + esc(E.schedLabel(sc)) + (nx ? " · próxima corrida " + esc(whenTxt(nx.toISOString())) : "") + "</p>";
    h += '<form id="sched-form" class="schedform" novalidate>' +
      '<div class="field"><label for="sch-mode">Frecuencia</label><select id="sch-mode">' + SCHED_MODES.map(function (m) { return '<option value="' + m[0] + '"' + (d.mode === m[0] ? " selected" : "") + ">" + m[1] + "</option>"; }).join("") + "</select></div>" +
      (d.mode === "weekly" ? '<div class="field"><label for="sch-dow">Día</label><select id="sch-dow">' + [1, 2, 3, 4, 5, 6, 7].map(function (i) { return '<option value="' + i + '"' + (+d.dow === i ? " selected" : "") + ">" + E.DOW_NAMES[i].charAt(0).toUpperCase() + E.DOW_NAMES[i].slice(1) + "</option>"; }).join("") + "</select></div>" : "") +
      (d.mode !== "off" ? '<div class="field"><label for="sch-time">Hora (Buenos Aires)</label><input type="text" id="sch-time" class="numin" inputmode="numeric" value="' + esc(d.time || "") + '" placeholder="18:25" aria-describedby="sch-time-h"><span class="hint" id="sch-time-h">Formato HH:MM</span></div>' : "") +
      '<div class="field" style="justify-items:start"><span class="lbl-spacer" aria-hidden="true">&nbsp;</span><button type="submit" class="btn"' + (S.schedBusy || !S.caps.mcp ? " disabled" : "") + ">" + (S.schedBusy ? "Guardando…" : "Guardar") + "</button></div></form>";
    if (!S.caps.mcp) h += '<p class="dim" style="margin:10px 0 0;font-size:13px">Para cambiar la programación abrí la app desde Claude.</p>';
    return h + "</section>";
  }
  function saveSched() {
    var w = store.state.worker || {}, d = schedDraft();
    var mode = ($("#sch-mode") || {}).value || d.mode;
    var sched = { mode: mode, time: (($("#sch-time") || {}).value || d.time || "").trim(), dow: +((($("#sch-dow") || {}).value) || d.dow || 1) };
    if (mode !== "off") { var bad = E.schedValid(sched); if (bad) return toast(bad, true); var t = E.parseHHMM(sched.time); sched.time = pad(t.h) + ":" + pad(t.m); }
    if (!S.caps.mcp || !w.schedTriggerId) return toast("La programación no está disponible en esta vista.", true);
    var cron = E.schedCron(sched);
    var input = mode === "off" ? { trigger_id: w.schedTriggerId, enabled: false } : { trigger_id: w.schedTriggerId, cron_expression: cron, enabled: true };
    S.schedBusy = true; render();
    S.caps.mcp.callTool(SERVER, "update_trigger", input).then(function (res) {
      var tr = res && res.payload && (res.payload.trigger || res.payload);
      var rec = { mode: mode, time: sched.time, dow: sched.dow, cron: cron || "", updatedAt: new Date().toISOString() };
      if (tr && tr.next_run_at && mode !== "off") rec.nextRunAt = tr.next_run_at;
      return store.saveSchedule(rec);
    }).then(function () {
      S.schedBusy = false; S.ui.sched = null;
      if (mode !== "off") { store.saveAutoJob(autoItems()).catch(function () { /* */ }); }
      toast(mode === "off" ? "Actualización automática desactivada" : "Programado: " + E.schedLabel(sched).toLowerCase());
      render();
    }).catch(function (e) {
      S.schedBusy = false;
      var msg = (e && e.code === "not_in_manifest") ? "Falta el permiso para programar tareas. Recargá la página y aceptá el permiso." : (e && MCP_COPY[e.code]) || (e && e.code === "tool_error" ? "No se pudo programar: " + (e.message || "") : errMsg(e));
      toast(msg, true); render();
    });
  }

  /* ================= ETAPA 7: GUÍA DE USO ================= */
  var GUIDE = [
    ["inicio", "Inicio", "Lo importante de un vistazo: valor total en dólar MEP, resultado, cómo te fue esta semana contra SPY y el benchmark del IPS, avisos (precios viejos, techos del IPS superados, operaciones para revisar) y el resumen del período escrito con IA a partir de los números de la app."],
    ["cartera", "Cartera", "Tus posiciones abiertas con cantidad, precio promedio de compra (PPP), precio, valor, resultado y peso. Tocá una fila para ver el detalle por broker. Abajo están las posiciones cerradas con su resultado final y el acceso a la revisión post-venta."],
    ["variaciones", "Variaciones", "Cuánto se movió el PRECIO de cada activo en 1 semana, 1 mes, 3 meses, en el año y en 12 meses: los CEDEARs con el precio del activo de origen en EE.UU. (US$), para compararlo con cualquier gráfico; el resto en dólar MEP. No es tu ganancia: si compraste a mitad del período tu resultado es otro (ese está en Cartera). Una celda vacía significa que falta un cierre o el dólar de esa fecha, nunca 0%."],
    ["evolucion", "Evolución", "El rendimiento de lo invertido por el método Dietz modificado (no depende de que cargues el efectivo), comparado con SPY y con el benchmark del IPS (55% ACWI, 35% AGG, 10% oro), el gráfico del valor contra lo aportado y qué activo explicó cada suba o baja."],
    ["rentafija", "Renta fija", "Bonos, ONs y letras: TIR al último precio, vencimiento, capital que queda sin amortizar y cobros de los próximos 12 meses. Pegá una vez el flujo de fondos de cada bono (desde el broker o bonistas) y la app avisa los cupones o amortizaciones que debieron cobrarse y no cargaste."],
    ["asistente", "Asistente", "Preguntale a Claude sobre tu cartera. Responde solo con números que calcula la app (tiene herramientas para buscar operaciones, rendimientos, renta fija, IPS, noticias y tesis), no recomienda comprar ni vender y no reemplaza a un asesor."],
    ["informes", "Informes", "Noticias y contexto macro con fuente y fecha, armados por la tarea Analista: catalizador de cada activo, lo más importante para tu cartera, macro de EE.UU. y Argentina, renta fija y agenda. Cada afirmación tiene su cita numerada. Tarda unos 5 a 10 minutos."],
    ["diario", "Tesis de activos", "La tesis de cada activo (por qué lo compraste, la idea en 2 o 3 líneas, qué la reafirma, qué la invalida, el plazo y tus niveles de compra y de venta) y las revisiones post-venta. Los niveles se miden contra el mercado (S&P 500 o el índice que elijas en el activo): la compra como una caída mayor que la del índice y la venta como un rendimiento anual por encima del índice, con un mínimo general (Ajustes) o uno propio en cada nivel; también se puede poner un precio fijo. «Seguimiento de activos» muestra en una barra dónde está cada activo entre su piso de compra y su techo de venta, e Inicio te avisa cuando el precio se acerca. Arriba de la lista hay un buscador por ticker o nombre (Enter abre el primer resultado) y filtros por categoría y estado. Podés escribir una tesis o pedir un borrador al Analista: trae valuación Graham y DCF de owner earnings por separado, los tres scores (Buffett, Graham y Lynch, de 1 a 5, nunca promediados), el caso a favor y en contra y condiciones de revisión. Queda como borrador hasta que lo confirmás."],
    ["ips", "IPS y simulador", "Los 13 techos de tu IPS (máximos independientes por categoría Lynch y bloque, más bonos, efectivo y oro) contra los pesos actuales, con el margen en dólares. El simulador prueba compras, ventas o caídas de precio sin tocar tu cartera y muestra cómo quedarían los techos."],
    ["impuestos", "Impuestos", "Ordena los datos del año para declarar: tenencias al 31/12, dividendos y rentas, ventas con su costo y gastos, exportables a Excel. No calcula impuestos. El dólar comprador del BNA al cierre lo cargás vos, y podés pedirle al Analista un resumen de las normas vigentes para revisar con tu contador."],
    ["operaciones", "Operaciones", "El libro de todo lo que cargaste: es la fuente de verdad de todos los cálculos. Se puede buscar, filtrar, editar y borrar (todo queda en el historial de cambios). Las marcadas “para revisar” tienen un aviso del control de calidad (precio lejos del cierre, dólar distinto al registrado, comisión alta o posible duplicado): si están bien, tocá “Está bien”."],
    ["importar", "Importar", "Cargá muchas operaciones juntas desde el extracto de tu broker (Excel, CSV o la página guardada .html/.mhtml) o desde capturas y PDF leídos con IA. Siempre ves una vista previa: nada se guarda sin tu confirmación. Las ya cargadas se detectan y las “¿Duplicada?” quedan sin tildar."],
    ["activos", "Activos", "El catálogo: tipo, moneda en que cotiza, ratio del CEDEAR, subyacente, categoría Lynch y bloque (Nivel 1). La categoría y el bloque deciden en qué techo del IPS cuenta cada activo."],
    ["precios", "Precios", "Estado de cada precio (verificado, una fuente, revisar o manual) con el control que hizo el Actualizador, carga manual de precios y dólar, e historial del dólar MEP y CCL con el botón para completar los días que falten."],
    ["ajustes", "Ajustes", "Cuatro secciones: Cuenta y claves (Anthropic y GitHub), Precios y alertas de tesis, Respaldos e importación (Drive, descargar, exportar a Excel e importar un respaldo o un archivo de tesis) y Datos y brokers."]
  ];
  function guideSteps() {
    var st = store.state, c = S.calc, pos = c.positions;
    var sc = curSched(), lastP = lastJob();
    var bonds = pos.filter(function (p) { return ["bono", "on", "letra"].indexOf((p.asset || {}).type) >= 0; });
    var noClass = pos.filter(function (p) { var a = p.asset || {}; return ["bono", "on", "letra"].indexOf(a.type) < 0 && !(a.lynch && a.block); });
    return [
      { done: st.ops.length > 0, title: "Cargá tus tenencias", txt: "Un saldo inicial por activo y broker (cantidad y PPP del broker), o importá el extracto. Desde ahí, cargá cada compra, venta, dividendo y cupón.", act: st.ops.length ? null : ["new-opening", "Cargar saldo inicial"], nav: st.ops.length ? null : "importar" },
      { done: pos.length > 0 && !noClass.length, title: "Clasificá tus activos", txt: noClass.length ? noClass.length + " sin categoría Lynch o bloque: " + noClass.slice(0, 6).map(function (p) { return p.assetId; }).join(", ") + (noClass.length > 6 ? "…" : "") + ". Sin eso no cuentan en los techos del IPS." : "Cada acción y CEDEAR con su categoría Lynch y bloque.", nav: "activos" },
      { done: !!(lastP && lastP.status === "done"), title: "Actualizá precios", txt: "El Actualizador copia los cierres de tus posiciones, el dólar MEP y CCL y los benchmarks desde el repositorio de precios. Tarda uno o dos minutos.", nav: "precios" },
      { done: sc.mode !== "off", title: "Programá la actualización automática", txt: sc.mode !== "off" ? E.schedLabel(sc) + "." : "Por ejemplo, días hábiles a las 18:25. El botón sigue funcionando igual.", nav: "ajustes" },
      { done: !bonds.length || bonds.every(function (p) { return (p.asset.flows || []).length; }), title: "Cargá el flujo de fondos de tus bonos", txt: bonds.length ? "Para la TIR, el calendario de cobros y el aviso de cupones sin cargar." : "No tenés bonos: no hace falta.", nav: "rentafija" },
      { done: !!((st.backup && st.backup.ultimo) || (st.settings && st.settings.lastBackupAt)), title: "Respaldá tus datos", txt: st.backup && st.backup.ultimo ? "Último respaldo en Drive: " + whenTxt(st.backup.ultimo) + ". La app te avisa cuando toca el próximo." : st.settings && st.settings.lastBackupAt ? "Última descarga: " + whenTxt(st.settings.lastBackupAt) + ". Podés respaldar en Google Drive desde Ajustes." : "En Google Drive (Ajustes › Respaldar ahora en Drive) o descargando un archivo JSON.", nav: "ajustes" }
    ];
  }
  function vGuia() {
    var h = ph("Guía de uso", "Cómo sacarle provecho a la app y cómo leer sus números.");
    var steps = guideSteps(), nDone = steps.filter(function (x) { return x.done; }).length;
    h += '<section class="panel guide-steps" aria-labelledby="g-steps"><div class="sec-title" style="margin:0 0 10px"><h2 id="g-steps">Primeros pasos</h2><small>' + nDone + " de " + steps.length + " listos</small></div><ol class=\"gsteps\">" +
      steps.map(function (x, i) {
        return '<li class="' + (x.done ? "done" : "") + '"><span class="n" aria-hidden="true">' + (x.done ? "✓" : i + 1) + '</span><div><b>' + esc(x.title) + (x.done ? '<span class="vh"> (listo)</span>' : "") + '</b><p>' + esc(x.txt) + "</p></div>" +
          (x.act ? '<button type="button" class="btn small" data-act="' + x.act[0] + '">' + esc(x.act[1]) + "</button>" : x.nav && !x.done ? '<button type="button" class="btn sec small" data-nav="' + x.nav + '">Ir</button>' : "") + "</li>";
      }).join("") + "</ol></section>";
    h += '<div class="sec-title"><h2>Cómo leer los números</h2></div><div class="grid2 guide-cards">' +
      gcard("Todo en dólar MEP", "Cada operación se convierte con el MEP de su propia fecha. Un CEDEAR que sube en pesos puede bajar en dólares si el dólar subió más: por eso la app mide en MEP. Los CEDEARs se controlan además contra el subyacente en EE.UU. y el CCL.") +
      gcard("Costo por PPP y por broker", "Igual que Balanz e IOL: las compras suben el precio promedio, las ventas no lo cambian. Cada broker tiene su propio PPP. Resultado realizado = venta − PPP de ese broker; no realizado = precio actual − PPP.") +
      gcard("Rendimiento vs. resultado", "El resultado es cuánto ganaste en dólares. El rendimiento del período (Evolución) neutraliza lo que agregaste o retiraste, para poder compararlo con SPY y el benchmark del IPS en el mismo período.") +
      gcard("Bonos por 100 nominales", "Los bonos argentinos cotizan por cada 100 de valor nominal original. Cuando amortizan devuelven capital pero la cantidad de nominales no cambia: la app sigue el capital que queda por cobrar.") +
      gcard("Fecha y fuente de cada dato", "Cada precio y dólar guarda de dónde salió y cuándo. Tocá un precio o una variación para ver los dos cierres que la forman. Un dato viejo o con una sola fuente se marca, no se esconde.") +
      gcard("Lo que la app no hace", "No dice “comprá” ni “vendé”, la IA no calcula números (todos salen del motor, con tests) y nada reemplaza a un asesor matriculado ni a tu contador.") +
      "</div>";
    h += '<div class="sec-title"><h2>Las tareas de Claude</h2></div><div class="panel guide-text"><p><b>Actualizador.</b> Busca precios, dólar y benchmarks en la web y los escribe en tu base. Lo disparás con “Actualizar precios” o lo programás en Ajustes. Tarda de 3 a 15 minutos según la cantidad de activos.</p>' +
      "<p><b>Analista.</b> Arma informes de noticias y macro, borradores de tesis y el resumen de normas impositivas, siempre con fuente y fecha. Tarda de 5 a 10 minutos.</p>" +
      "<p><b>Uso del plan.</b> Las dos tareas y la IA dentro de la app usan tu plan de Claude. Si se alcanza el límite de uso, la tarea se corta: la app lo muestra (“El último pedido no terminó” o “no dejó registro”) y podés volver a pedirlo más tarde. Los datos que ya estaban quedan intactos.</p></div>";
    h += '<div class="sec-title"><h2>Qué hace cada pantalla</h2></div><div class="guide-acc">' + GUIDE.map(function (g) {
      return '<details id="g-' + g[0] + '"' + (S.ui.guideOpen === g[0] ? " open" : "") + '><summary><span>' + ICON[g[0] === "ajustes" ? "ajustes" : g[0]].replace("<svg", '<svg aria-hidden="true"') + "</span>" + esc(g[1]) + "</summary><p>" + esc(g[2]) + '</p><button type="button" class="btn ghost small" data-nav="' + g[0] + '">Ir a ' + esc(g[1]) + "</button></details>";
    }).join("") + "</div>";
    h += '<div class="sec-title"><h2>Preguntas frecuentes</h2></div><div class="guide-acc">' + [
      ["¿Por qué el valor no coincide con el de mi broker?", "El broker suele valuar con el último precio operado y en pesos o con su propio tipo de cambio; la app usa el cierre del día y el dólar MEP de esa fecha. También influye si cargaste todas las operaciones (dividendos, comisiones) y el efectivo."],
      ["Me equivoqué en una operación, ¿cómo la corrijo?", "En Operaciones, tocá el lápiz para editarla o el tacho para borrarla. Si al editarla una venta posterior queda sin tenencia, la app no te deja guardar y te dice cuál es. Todo queda en el historial de cambios."],
      ["Un CEDEAR cambió de ratio, ¿qué hago?", "Cargá una operación “Cambio de ratio” con el factor (por ejemplo 3 si cada CEDEAR pasa a ser 3) y actualizá el ratio en Activos. El Actualizador detecta el cambio en los cierres viejos y ajusta las variaciones."],
      ["Una operación dice “para revisar”.", "Es un aviso, no un error: el precio, el dólar o la comisión no cierran con lo guardado, o se parece a otra operación. Revisala y, si está bien, tocá “Está bien”."],
      ["¿Dónde quedan mis datos y cómo los respaldo?", "En la base de esta app dentro de Claude. En Ajustes › Respaldos e importación podés respaldar en Drive, descargar un respaldo JSON, exportar todo a Excel e importar un archivo (respaldo o tesis): solo agrega lo que falta."]
    ].map(function (q, i) { return '<details id="faq-' + i + '"><summary>' + esc(q[0]) + "</summary><p>" + esc(q[1]) + "</p></details>"; }).join("") + "</div>";
    return h;
  }
  function gcard(t, x) { return '<div class="panel gcard"><h3>' + esc(t) + "</h3><p>" + esc(x) + "</p></div>"; }
  var HELP_VIEWS = { inicio: 1, cartera: 1, variaciones: 1, evolucion: 1, rentafija: 1, asistente: 1, informes: 1, diario: 1, ips: 1, impuestos: 1, operaciones: 1, importar: 1, activos: 1, precios: 1, ajustes: 1 };

  /* ================= VARIACIONES ================= */
  function heatStyle(v) {
    if (!isNum(v)) return "";
    var a = Math.min(Math.abs(v) / 0.15, 1), pct = Math.round(12 + a * 33); // hasta 45%: el texto siempre se lee con el color normal
    var col = v >= 0 ? "var(--up)" : "var(--dn)";
    return "background:color-mix(in srgb," + col + " " + pct + "%,var(--surface));color:var(--ink)";
  }
  function saveUi() { lsSet({ v: Object.assign({}, S.ui.v, { open: {} }), evo: S.ui.evo, home: S.ui.home || SAVED.home, tmRange: S.ui.tmRange || SAVED.tmRange, assetKey: SAVED.assetKey, assetCmp: S.ui.assetCmp || SAVED.assetCmp }); }
  // Último precio en la vista: CEDEARs con el precio de origen en US$ (y su símbolo); el resto, su precio propio.
  function viewPriceTxt(r) {
    if ((r.kind === "origen" || r.kind === "calc") && r.viewNow) return fUSD(r.viewNow.p, { dec: 2 });
    return r.now ? fMoney(r.now.p, r.asset.priceCurrency || "ARS") : "—";
  }
  function viewPriceCell(r) {
    if ((r.kind === "origen" || r.kind === "calc") && r.viewNow) return fUSD(r.viewNow.p, { dec: 2 }) + '<span class="age">' + esc(r.sym || "") + (r.kind === "calc" ? " calc." : "") + " · " + fDateS(r.viewNow.date) + "</span>";
    return r.now ? fMoney(r.now.p, r.asset.priceCurrency || "ARS") + '<span class="age">' + fDateS(r.now.date) + "</span>" : "—";
  }
  function vVariaciones() {
    var st = store.state, u = S.ui.v, c = S.calc;
    var h = ph("Variaciones", "Cuánto se movió el precio de cada activo que tenés: los CEDEARs con el precio del activo de origen en EE.UU. (US$), el resto en dólar MEP. No es tu resultado: tu ganancia está en Cartera.");
    if (!c.positions.length) return h + '<div class="empty"><h2>Sin posiciones todavía</h2><p>Cuando cargues tus tenencias y actualices precios, acá vas a ver cuánto se movió cada activo en la semana, el mes, 3 meses, el año y 12 meses.</p></div>';
    var V = E.variations(st, c.positions.map(function (p) { return p.assetId; }), today());
    var held = {}; c.positions.forEach(function (p) { held[p.assetId] = p; });
    var rows = V.rows.filter(function (r) {
      var p = held[r.id];
      if (u.broker && !p.brokers.some(function (b) { return b.broker === u.broker; })) return false;
      if (u.type && r.asset.type !== u.type) return false;
      if (u.lynch && r.asset.lynch !== u.lynch) return false;
      return true;
    });
    var rk = u.range, val = function (r) { return r.v[rk].pct; };
    // filtro de movimiento
    if (u.mode === "top") {
      var withV = rows.filter(function (r) { return isNum(val(r)); });
      var n = Math.max(1, parseInt(u.n, 10) || 5);
      if (u.dir === "up") rows = withV.filter(function (r) { return val(r) > 0; }).sort(function (a, b) { return val(b) - val(a); }).slice(0, n);
      else if (u.dir === "down") rows = withV.filter(function (r) { return val(r) < 0; }).sort(function (a, b) { return val(a) - val(b); }).slice(0, n);
      else rows = withV.sort(function (a, b) { return Math.abs(val(b)) - Math.abs(val(a)); }).slice(0, n);
    } else if (u.mode === "thr") {
      var thr = Math.abs(parseNum(u.thr) || 0) / 100;
      rows = rows.filter(function (r) { var x = val(r); if (!isNum(x)) return false; return u.dir === "up" ? x >= thr : u.dir === "down" ? x <= -thr : Math.abs(x) >= thr; });
    }
    if (u.mode === "all") {
      var sk = u.sortKey, sd = u.sortDir;
      rows.sort(function (a, b) {
        var x = sk === "id" ? a.id : a.v[sk].pct, y = sk === "id" ? b.id : b.v[sk].pct;
        if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
        return (x < y ? -1 : x > y ? 1 : 0) * sd;
      });
    }
    // top 3 del rango elegido (sobre todas las posiciones, sin filtro de movimiento)
    var all = V.rows.filter(function (r) { return isNum(r.v[rk].pct); });
    var ups = all.filter(function (r) { return r.v[rk].pct > 0; }).sort(function (a, b) { return b.v[rk].pct - a.v[rk].pct; }).slice(0, 3);
    var dns = all.filter(function (r) { return r.v[rk].pct < 0; }).sort(function (a, b) { return a.v[rk].pct - b.v[rk].pct; }).slice(0, 3);
    var noData = V.rows.filter(function (r) { return !isNum(r.v[rk].pct); }).length;

    h += '<div class="rangebar"><span class="flabel">Período</span><div class="chips" role="group" aria-label="Período">' + E.REF_KEYS.map(function (k) { return '<button type="button" class="chip" data-act="v-range" data-v="' + k + '" aria-pressed="' + (rk === k) + '">' + E.REF_LABEL[k] + "</button>"; }).join("") + '</div><span class="dim" style="font-size:13px">desde el ' + fDate(V.refs[rk]) + "</span></div>";
    var li = function (r) { return "<li><span><b>" + esc(r.id) + '</b> <span class="dim">' + esc(TYPE_LABEL[r.asset.type] || "") + '</span></span><span class="num ' + cls(r.v[rk].pct) + '">' + fPct(r.v[rk].pct) + "</span></li>"; };
    h += '<div class="movers"><div class="mv"><h2>Más subieron · ' + E.REF_LABEL[rk].toLowerCase() + "</h2>" + (ups.length ? "<ol>" + ups.map(li).join("") + "</ol>" : '<p class="dim" style="margin:0">Ninguno subió en el período.</p>') + '</div><div class="mv dn"><h2>Más bajaron · ' + E.REF_LABEL[rk].toLowerCase() + "</h2>" + (dns.length ? "<ol>" + dns.map(li).join("") + "</ol>" : '<p class="dim" style="margin:0">Ninguno bajó en el período.</p>') + "</div></div>";
    // filtros
    var sel = function (id, val, opts) { return '<select id="' + id + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (val === o[0] ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select>"; };
    h += '<div class="vfilters">' +
      '<div class="field"><label for="v-mode">Mostrar</label>' + sel("v-mode", u.mode, [["all", "Todos"], ["top", "Los que más se movieron"], ["thr", "Los que superan un %"]]) + "</div>" +
      (u.mode === "top" ? '<div class="field"><label for="v-n">Cuántos</label>' + sel("v-n", String(u.n), [["3", "3"], ["5", "5"], ["10", "10"], ["15", "15"]]) + "</div>" : "") +
      (u.mode === "thr" ? '<div class="field"><label for="v-thr">Umbral (%)</label><input type="text" inputmode="decimal" class="numin" id="v-thr" value="' + esc(u.thr) + '"></div>' : "") +
      (u.mode !== "all" ? '<div class="field"><label for="v-dir">Dirección</label>' + sel("v-dir", u.dir, [["both", "Subas y bajas"], ["up", "Solo subas"], ["down", "Solo bajas"]]) + "</div>" : "") +
      '<div class="field"><label for="v-broker">Broker</label>' + sel("v-broker", u.broker, [["", "Todos"]].concat(brokersInUse().map(function (b) { return [b, b]; }))) + "</div>" +
      '<div class="field"><label for="v-type">Tipo</label>' + sel("v-type", u.type, [["", "Todos"]].concat(Object.keys(TYPE_LABEL).map(function (k) { return [k, TYPE_LABEL[k]]; }))) + "</div>" +
      '<div class="field"><label for="v-lynch">Categoría Lynch</label>' + sel("v-lynch", u.lynch, [["", "Todas"]].concat(LYNCH.map(function (k) { return [k, k]; }))) + "</div></div>";
    // tabla
    var th = function (k, label) { var srt = u.mode === "all" && u.sortKey === k ? (u.sortDir > 0 ? "ascending" : "descending") : "none"; return '<th class="sortable' + (k === "id" ? " l" : "") + '" data-act="v-sort" data-k="' + k + '" aria-sort="' + srt + '" scope="col"' + (k === rk ? ' style="color:var(--accent)"' : "") + ">" + label + "</th>"; };
    h += '<div class="tw vtable" tabindex="0"><table class="wide"><thead><tr>' + th("id", "Activo") + '<th scope="col">Último precio</th>' + E.REF_KEYS.map(function (k) { return th(k, E.REF_SHORT[k]); }).join("") + "</tr></thead><tbody>";
    rows.forEach(function (r) {
      var open = !!u.open[r.id];
      h += '<tr class="row" data-act="v-open" data-id="' + esc(r.id) + '"><td><button type="button" class="rowbtn tk" data-act="v-open" data-id="' + esc(r.id) + '" aria-expanded="' + open + '" aria-label="' + esc(r.id) + ': ' + (open ? "ocultar" : "ver") + ' los precios"> ' + esc(r.id) + "</button> " + typeTag(r.asset) + '<span class="sub">' + esc(r.asset.name || "") + "</span></td>" +
        '<td class="num">' + viewPriceCell(r) + "</td>" +
        E.REF_KEYS.map(function (k) { var x = r.v[k]; return '<td class="hc">' + (isNum(x.pct) ? '<span class="heat" style="' + heatStyle(x.pct) + '">' + fPct(x.pct) + "</span>" : '<span class="heat na" title="' + esc(x.reason || "") + '">—</span>') + "</td>"; }).join("") + "</tr>";
      if (open) {
        h += '<tr class="detail"><td colspan="7"><div class="vdet">' + E.REF_KEYS.map(function (k) {
          var x = r.v[k];
          if (!isNum(x.pct)) return "<div><b>" + E.REF_LABEL[k] + "</b><span>" + esc(x.reason || "Sin dato") + "</span></div>";
          var ccy = r.asset.priceCurrency || "ARS";
          if (r.kind === "mep") { var xm = E.variation(st.prices[r.id], r.asset, st.fx, V.refs[k], today()); if (isNum(xm.pct)) x = xm; } // detalle con el precio propio y su MEP
          var f = x.from, t = x.to;
          var line = function (z) { return r.kind !== "mep" ? fDate(z.date) + ": " + fUSD(z.v, { dec: Math.abs(z.v) < 10 ? 4 : 2 }) + " (" + esc(r.sym || r.id) + ")" : fDate(z.date) + ": " + fMoney(z.p, ccy) + (z.k && z.k !== 1 ? " (ajustado por cambio de ratio ÷" + fNum(z.k, 2) + ")" : "") + (z.mep ? " · MEP " + fNum(z.mep, 2) : "") + " = " + fUSD(z.v, { dec: 4 }); };
          return "<div><b>" + E.REF_LABEL[k] + ' · <span class="' + cls(x.pct) + '">' + fPct(x.pct) + "</span></b><span>Desde " + line(f) + "<br>Hasta " + line(t) + "</span></div>";
        }).join("") + '</div><div style="margin-top:10px"><button type="button" class="btn sec small" data-act="open-asset" data-id="' + esc(r.id) + '">Ver ficha de ' + esc(r.id) + "</button></div></td></tr>";
      }
    });
    h += "</tbody></table></div>";
    // Tarjetas para celular: orden elegible (en la computadora se ordena tocando los encabezados de la tabla)
    var sortOpts = [["id", "Activo (A-Z)"]].concat(E.REF_KEYS.map(function (k) { return [k, "Variación " + E.REF_LABEL[k].toLowerCase()]; }));
    var srtOn = u.mode === "all", pctKey = u.sortKey !== "id";
    h += '<div class="vsort-mob"><div class="field"><label for="v-sortk">Ordenar por</label>' + sel("v-sortk", srtOn ? u.sortKey : "", (srtOn ? [] : [["", "Según el filtro"]]).concat(sortOpts)) + "</div>" +
      (srtOn ? '<button type="button" class="btn sec small" data-act="v-sortdir" aria-label="Cambiar el orden">' + (pctKey ? (u.sortDir < 0 ? "↓ De mayor a menor" : "↑ De menor a mayor") : (u.sortDir < 0 ? "Z → A" : "A → Z")) + "</button>" : "") + "</div>";
    h += '<ul class="vcards">' + rows.map(function (r) {
      var open = !!u.open[r.id];
      return '<li class="vcard"><button type="button" class="vc-head" data-act="v-open" data-id="' + esc(r.id) + '" aria-expanded="' + open + '"><span class="pc-l"><span class="tk">' + esc(r.id) + "</span> " + typeTag(r.asset) + '<span class="sub">' + esc(r.asset.name || "") + '</span></span><span class="pc-r num">' + (r.now ? viewPriceTxt(r) + '<span class="dim">' + fDateS(r.now.date) + "</span>" : "—") + "</span></button>" +
        '<div class="vc-chips">' + E.REF_KEYS.map(function (k) { var x = r.v[k]; return '<span class="vc-chip' + (srtOn && pctKey ? (k === u.sortKey ? " sel" : "") : (k === rk ? " sel" : "")) + '"><small>' + E.REF_SHORT[k] + "</small>" + (isNum(x.pct) ? '<span class="heat" style="' + heatStyle(x.pct) + '">' + fPct(x.pct) + "</span>" : '<span class="heat na">—</span>') + "</span>"; }).join("") + "</div>" +
        (open ? '<div class="pc-det">' + E.REF_KEYS.map(function (k) { var x = r.v[k]; return '<p style="margin:6px 0;font-size:13px"><b>' + E.REF_LABEL[k] + ":</b> " + (isNum(x.pct) ? fDate(x.from.date) + " → " + fDate(x.to.date) + (r.kind === "mep" && x.from.k !== 1 ? " (ajustado por cambio de ratio)" : "") : esc(x.reason || "Sin dato")) + "</p>"; }).join("") + "</div>" : "") + "</li>";
    }).join("") + "</ul>";
    if (!rows.length) h += '<p class="dim">Ningún activo cumple el filtro en este período.</p>';
    if (noData) h += '<p class="note">' + noData + " activo" + (noData === 1 ? "" : "s") + " sin dato para " + E.REF_LABEL[rk].toLowerCase() + ". Tocá “Actualizar precios” para completar los cierres de referencia; pasá el cursor por el guion para ver el motivo.</p>";
    h += '<p class="note">Cada variación compara el cierre más cercano a la fecha de referencia con el último cierre. CEDEARs: precio del activo de origen en EE.UU. (Yahoo, ajustado por splits); si no está, CEDEAR × ratio ÷ CCL (“calculado”). Resto: precio pasado a dólares con el MEP de su propia fecha. Así se puede comparar con cualquier gráfico del activo; tu resultado (en Cartera) sale del precio del CEDEAR en pesos. Tocá una fila para ver los dos precios usados.</p>';
    return h;
  }

  /* ================= EVOLUCIÓN ================= */
  var EVO_RANGES = [["m1", "1 mes"], ["m3", "3 meses"], ["ytd", "En el año"], ["y1", "1 año"], ["all", "Todo"]];
  function evoSeries() {
    var t = today();
    return memo("evod:" + t, [], function () { return E.evolutionDaily(store.state, t); });
  }
  function vEvolucion() {
    var st = store.state, rk = S.ui.evo.range || "all", t = today();
    if (rk !== "custom" && !EVO_RANGES.some(function (r) { return r[0] === rk; })) rk = "all";
    var h = ph("Evolución", "Cuánto vale lo que tenés invertido, día por día, en dólar MEP, y qué habrías tenido poniendo la misma plata, en las mismas fechas, en el S&P 500 o en el benchmark de tu IPS.");
    if (!st.ops.length) return h + '<div class="empty"><h2>Sin datos todavía</h2><p>Importá tus operaciones para ver la evolución.</p></div>';
    var ev = evoSeries(), pts = ev.points;
    if (pts.length < 2) return h + '<div class="empty"><h2>Faltan precios para dibujar la curva</h2><p>Tocá “Actualizar” en el panel de la izquierda: copia el historial de precios desde el repositorio.</p></div>';
    var rg = rangeDates(Object.assign({}, S.ui.evo, { range: rk }), t, pts[0].date), from = rg[0], to = rg[1];
    var view = pts.filter(function (p) { return p.date >= from && p.date <= to; });
    if (view.length < 2) view = pts.slice(-2);
    var stt = E.evolutionStats(pts, st.bench || {}, view[0].date, view[view.length - 1].date) || {};
    h += '<div class="rangebar"><span class="flabel">Período</span><div class="chips" role="group" aria-label="Período">' + EVO_RANGES.map(function (r) { return '<button type="button" class="chip" data-act="evo-range" data-v="' + r[0] + '" aria-pressed="' + (rk === r[0]) + '">' + r[1] + "</button>"; }).join("") + (rk === "custom" ? '<span class="chip" aria-pressed="true" role="status">Personalizado</span>' : "") + '</div><span class="dim" style="font-size:13px">del ' + fDate(view[0].date) + " al " + fDate(view[view.length - 1].date) + "</span></div>";
    var last = view[view.length - 1];
    var dSpy = isNum(stt.twr) && isNum(stt.spy) ? stt.twr - stt.spy : null, dIps = isNum(stt.twr) && isNum(stt.ips) ? stt.twr - stt.ips : null;
    h += '<div class="cmp">' +
      kpi("Tu cartera", fPct(stt.twr), cls(stt.twr), fUSD(stt.gainUSD, { sign: true, dec: 0 }) + " de resultado" + (isNum(last.spyUSD) && isNum(view[0].spyUSD) ? " (con el S&amp;P 500: " + fUSD(last.spyUSD - view[0].spyUSD - (last.investedUSD - view[0].investedUSD), { sign: true, dec: 0 }) + ")" : ""), "teal") +
      kpi("S&P 500", fPct(stt.spy), cls(stt.spy), isNum(dSpy) ? (dSpy >= 0 ? "Le ganaste por " : "Te ganó por ") + fPct(Math.abs(dSpy)).replace("+", "").replace("%", " p.p.") : "SPY con dividendos", "amber") +
      kpi("Benchmark IPS", fPct(stt.ips), cls(stt.ips), isNum(dIps) ? (dIps >= 0 ? "Le ganaste por " : "Te ganó por ") + fPct(Math.abs(dIps)).replace("+", "").replace("%", " p.p.") : "55% ACWI · 35% AGG · 10% oro", "violet") + "</div>";
    h += '<div class="chartbox evo-box"><div class="legend">' +
      '<span><i style="background:var(--line-port)"></i>Tu cartera · <b>' + fUSD(last.valueUSD, { dec: 0 }) + "</b></span>" +
      (isNum(last.spyUSD) ? '<span><i class="dash" style="border-color:var(--line-spy)"></i>S&amp;P 500, misma plata · ' + fUSD(last.spyUSD, { dec: 0 }) + "</span>" : "") +
      (isNum(last.ipsUSD) ? '<span><i class="dot" style="border-color:var(--line-ips)"></i>Benchmark IPS, misma plata · ' + fUSD(last.ipsUSD, { dec: 0 }) + "</span>" : "") +
      '<span><i class="dash" style="border-color:var(--line-inv)"></i>Plata puesta (compras − ventas − rentas) · ' + fUSD(last.investedUSD, { dec: 0 }) + "</span></div>" +
      evoTChart("evo", view, stt.peak, 330, pts, true, function (f, tt) { S.ui.evo = { range: "custom", from: f, to: tt }; saveUi(); render(); }) + "</div>";
    var est = ev.skipped.filter(function (x) { return x.date >= view[0].date; });
    if (est.length) {
      var ids = {}; est.forEach(function (x) { (x.missing || []).concat(x.stale || []).forEach(function (m) { ids[m] = (ids[m] || 0) + 1; }); });
      h += '<p class="note"><b>Días sin cierre:</b> cuando un activo no tiene cotización ese día se usa su último cierre conocido, o su costo si todavía no cotizaba. ' + esc(Object.keys(ids).sort(function (a, b) { return ids[b] - ids[a]; }).map(function (k) { return k + " (" + ids[k] + " días)"; }).join(", ")) + "." + (ids["ALTM.E"] || ids.TX24 ? " ALTM.E (deslistada) y TX24 (vencido) siguen abiertas: cargá su cierre en Operaciones." : "") + "</p>";
    }
    h += acctSummary(rk === "all" ? E.addDays(pts[0].date, -1) : view[0].date, view[view.length - 1].date);
    // contribución por activo
    var pr = periodReturnM(view[0].date, t);
    if (pr.contrib && pr.contrib.length) {
      var all = pr.contrib.filter(function (x) { return Math.abs(x.gainUSD) >= 0.5; }).sort(function (a, b) { return b.gainUSD - a.gainUSD; });
      var list = S.ui.evoAll || all.length <= 16 ? all : all.slice(0, 8).concat(all.slice(-8));
      var maxAbs = list.reduce(function (m, x) { return Math.max(m, Math.abs(x.gainUSD)); }, 0) || 1;
      h += '<div class="sec-title"><h2>Qué explicó el resultado</h2><small>ganancia o pérdida de cada activo en el período, en US$ MEP</small></div><div class="panel">';
      h += list.map(function (x) {
        var w = Math.abs(x.gainUSD) / maxAbs * 50;
        return '<div class="cbar"><span class="tk" style="font-size:13.5px">' + esc(x.id) + '</span><span class="track"><i class="' + (x.gainUSD >= 0 ? "pos" : "neg") + '" style="width:' + w.toFixed(1) + "%;" + (x.gainUSD >= 0 ? "left:50%" : "right:50%") + '"></i></span><span class="num ' + cls(x.gainUSD) + '" style="text-align:right">' + fUSD(x.gainUSD, { sign: true, dec: 0 }) + "</span></div>";
      }).join("") + (all.length > 16 ? '<div style="text-align:center;margin-top:6px"><button type="button" class="btn ghost small" data-act="evo-all">' + (S.ui.evoAll ? "Ver solo los 8 mejores y peores" : "Ver los " + all.length + " activos") + "</button></div>" : "") + "</div>";
    }
    h += '<p class="note"><b>Cómo leerlo.</b> “Misma plata” = cada compra, venta y renta de tu cartera se replica el mismo día, por el mismo monto en dólares, en el índice (SPY con dividendos reinvertidos; el benchmark del IPS es 55% ACWI, 35% AGG y 10% GLD). Los porcentajes son rendimiento ponderado por tiempo: no cambian por cuánto pusiste ni cuándo. Precios: BYMA (data912 y Yahoo) pasados a dólar MEP del día; benchmarks en dólares de EE.UU. (Yahoo Finance).</p>';
    return h;
  }
  // Resumen de cuenta del período, por broker y total (como el de Balanz, sin el efectivo)
  function acctSummary(from, to) {
    var r = memo("acct:" + from + ":" + to, [], function () { return E.periodSummary(store.state, from, to); });
    var cols = r.brokers.length > 1 ? r.brokers.concat([r.total]) : r.brokers;
    if (!cols.length) return "";
    // en la tabla, sin "US$" (el encabezado lo dice) para que entre en el celular
    var fmt = function (v, sign) { var a = Math.abs(v), t = nf(a, a < 100 ? 2 : 0); return (v < 0 ? "−" : sign && v > 0 ? "+" : "") + t; };
    var td = function (v, o) { o = o || {}; return '<td class="num' + (o.color ? " " + cls(v) : "") + '">' + (Math.abs(v) < 0.005 && !o.keep ? '<span class="dim">—</span>' : fmt(v, !!o.sign)) + "</td>"; };
    var line = function (label, k, o) { o = o || {}; return "<tr" + (o.cls ? ' class="' + o.cls + '"' : "") + '><th scope="row" class="l">' + label + "</th>" + cols.map(function (c) { var v = typeof k === "function" ? k(c) : c[k]; return td(v, o); }).join("") + "</tr>"; };
    var head = '<thead><tr><th scope="col" class="l"><span class="vh">Concepto</span></th>' + cols.map(function (c) { return '<th scope="col">' + esc(c.broker) + "</th>"; }).join("") + "</tr></thead>";
    var h = '<div class="sec-title"><h2>Resumen de cuenta</h2><small>del ' + fDate(from) + " al " + fDate(to) + " · en US$ MEP · sin el efectivo de los brokers</small></div>";
    h += '<div class="acct">';
    h += '<div class="panel"><h3>Cómo cambió lo invertido</h3><div class="tw" tabindex="0"><table class="sumtbl">' + head + "<tbody>" +
      line("Valor al " + fDate(from), "v0", { keep: true }) +
      line("+ Compras", "buys", { sign: true }) +
      line("− Ventas", function (c) { return -c.sells; }, { sign: true }) +
      line("− Amortizaciones cobradas", function (c) { return -c.amort; }, { sign: true }) +
      line("± Resultado por tenencia", "holding", { sign: true, color: true, cls: "hl" }) +
      line("Valor al " + fDate(to), "v1", { keep: true, cls: "tot" }) + "</tbody></table></div></div>";
    h += '<div class="panel"><h3>Resultado del período</h3><div class="tw" tabindex="0"><table class="sumtbl">' + head + "<tbody>" +
      line("Resultado por tenencia", "holding", { sign: true, color: true }) +
      line("+ Dividendos", "div", { sign: true }) +
      line("+ Rentas de bonos y ON", "coupon", { sign: true }) +
      line("− Comisiones y gastos", function (c) { return -c.fees; }, { sign: true }) +
      line("= Resultado", "result", { sign: true, color: true, cls: "tot", keep: true }) + "</tbody></table></div>" +
      '<p class="dim" style="font-size:13px;margin:10px 0 0">Monto operado (compras + ventas), en US$: ' + cols.map(function (c) { return esc(c.broker) + " " + fmt(c.traded); }).join(" · ") + "</p></div>";
    h += "</div>";
    h += '<p class="note"><b>Cómo se arma.</b> Compras y ventas a precio de mercado (cantidad × precio); sus comisiones van en “Comisiones y gastos”, junto con otros gastos cargados (por ejemplo, un canje). Dividendos y rentas, netos de las retenciones. Las amortizaciones incluyen los vencimientos. <b>Resultado por tenencia</b> = valor al final − valor al inicio − compras + ventas + cobros: lo que se movieron los precios (y el dólar) de lo que tuviste. No incluye el efectivo de los brokers: las cuentas de Balanz e IOL suman también la plata disponible y los fondos.' + (r.estimated.length ? " Valuados con su primer cierre conocido (no cotizaban en esa fecha): " + esc(r.estimated.join(", ")) + "." : "") + (r.total.missing ? " Hay " + r.total.missing + " operaciones sin dólar de su fecha: no suman." : "") + "</p>";
    return h;
  }
  function kfmt(v) { var a = Math.abs(v); return a >= 1e6 ? "US$ " + nf(v / 1e6, 1) + "M" : a >= 1e3 ? "US$ " + nf(v / 1e3, a >= 1e4 ? 0 : 1) + "k" : "US$ " + nf(v, 0); }
  function evoTChart(id, view, peak, hh, all, brush, onRange) {
    return tChart({ id: id, pts: view, h: hh, floor0: true, aria: "Evolución de tu cartera contra el S&P 500 y el benchmark del IPS",
      series: [{ k: "valueUSD", label: "Tu cartera", color: "var(--line-port)", width: 2.2, area: true }, { k: "spyUSD", label: "S&P 500", color: "var(--line-spy)", dash: "7 4" }, { k: "ipsUSD", label: "Benchmark IPS", color: "var(--line-ips)", dash: "2 4" }, { k: "investedUSD", label: "Plata puesta", color: "var(--line-inv)", dash: "6 5", width: 1.5, end: false }],
      fmtY: kfmt, fmtTip: function (v) { return fUSD(v, { dec: 0 }); }, peak: peak ? { date: peak.date, v: peak.valueUSD, label: "Pico " + kfmt(peak.valueUSD) + " · " + fDateS(peak.date) + " " + peak.date.slice(2, 4) } : null,
      full: all.map(function (p) { return { date: p.date, v: p.valueUSD }; }), from: view[0].date, to: view[view.length - 1].date, brush: brush, onRange: onRange });
  }

  /* Historial de precios desde la primera compra: estado y botón para completarlo */
  function histPanel(hp, ev, firstOp) {
    var u = S.ui, job = u.histJob && (store.state.jobs || []).filter(function (j) { return j.id === u.histJob; })[0];
    if (!job) { var lj = (store.state.jobs || []).filter(function (j) { return j.type === "history"; })[0]; if (lj && jobRunning(lj)) { job = lj; u.histJob = lj.id; } }
    var run = job && jobRunning(job), sk = ev.skipped || [];
    if (!hp.total && !run && !sk.length) return "";
    var h = '<div class="panel" id="hist-panel" style="margin-bottom:12px">';
    if (run) return h + '<p style="margin:0"><span class="spin"></span><b>Completando el historial.</b> El Actualizador está copiando los cierres desde el repositorio de precios. Tarda uno o dos minutos; se actualiza solo.</p></div>';
    if (hp.total) {
      var nA = hp.items.length;
      h += '<p style="margin:0 0 8px"><b>Al historial le faltan ' + hp.total + " cierre" + (hp.total > 1 ? "s" : "") + "</b> de " + nA + " activo" + (nA > 1 ? "s" : "") + " (el de cada viernes desde la primera compra de cada uno y el de los días en que operaste). El historial ya está bajado en el repositorio de precios: completarlo es copiarlo, para dibujar la curva desde el " + fDate(firstOp) + ".</p>" +
        '<button type="button" class="btn small" data-act="hist-fill"' + (S.caps.mcp ? "" : " disabled") + '>Completar historial</button>' +
        (job && job.status === "done" ? ' <span class="dim" style="font-size:13px">Última búsqueda: ' + esc(job.notes || "terminada") + "</span>" : "") +
        (job && job.status === "error" ? ' <span class="dn" style="font-size:13px">La última búsqueda falló: ' + esc(job.error || "") + "</span>" : "");
    } else if (sk.length) {
      var ms = {}; sk.forEach(function (x) { x.missing.forEach(function (m) { ms[m] = 1; }); });
      h += '<p style="margin:0" class="dim">' + sk.length + " fecha" + (sk.length > 1 ? "s" : "") + " quedan fuera del gráfico por falta de " + (Object.keys(ms).length ? "precio de " + esc(Object.keys(ms).slice(0, 8).join(", ")) + (Object.keys(ms).length > 8 ? "…" : "") : "dólar") + ". No se estiman: son datos que el broker o la fuente no tienen para esa fecha.</p>";
    }
    return h + "</div>";
  }
  function requestHistory() {
    var w = store.state.worker;
    if (!S.caps.mcp || !w) return toast("La búsqueda automática no está disponible en esta vista.", true);
    var plan = E.historyPlan(store.state, today());
    if (!plan.items.length) return toast("No falta ningún cierre.");
    var capped = 0;
    var items = plan.items.map(function (it) { return { id: it.id, from: it.from, n: it.targets.length }; });
    var job = { type: "history", status: "pending", requestedAt: new Date().toISOString(), today: plan.today, items: items, origin: "evolucion" }, jr;
    store.createJob(job).then(function (ref) { jr = ref; S.ui.histJob = ref.id; render(); return S.caps.mcp.callTool(SERVER, "fire_trigger", { trigger_id: w.triggerId, text: JSON.stringify({ job: ref.path }) }); })
      .then(function () {
        var mf = plan.fxFrom ? fxMissing(plan.fxFrom) : [];
        toast("Buscando el historial de " + items.length + " activo" + (items.length > 1 ? "s" : "") + (capped ? " (los " + capped + " cierres más recientes quedan para la próxima vez)" : "") + ". Tarda uno o dos minutos: también completa el dólar que falte.");
      })
      .catch(function (e) { var msg = (e && MCP_COPY[e.code]) || errMsg(e); if (jr) store.markJob(jr.id, { status: "error", error: msg, finishedAt: new Date().toISOString() }).catch(function () { /* */ }); S.ui.histJob = null; toast(msg, true); render(); });
  }

  function moreSheet() {
    var ov = $("#overlay");
    if (!S.more) { if ($(".more-sheet")) { ov.innerHTML = ""; } return; }
    ov.innerHTML = '<div class="scrim" data-act="close-more" style="align-items:flex-end"></div><div class="more-sheet" role="dialog" aria-label="Más secciones">' +
      MORE.map(function (m) { var nb = m[0] === "diario" && store.state.ops.length ? thesisAlertsNow().length : 0; return '<button type="button" data-nav="' + m[0] + '">' + (ICON[m[0]] || ICON.ajustes) + esc(m[1]) + (nb ? ' <span class="badge" aria-label="' + nb + ' alertas de tesis">' + nb + "</span>" : "") + "</button>"; }).join("") + "</div>";
  }

  /* ================= GRÁFICOS DE TIEMPO (comunes) =================
     Eje de fechas con marcas intermedias según el rango, cursor con los valores del día y,
     debajo, un minimapa de toda la historia con el período que se ve resaltado (arrastrable). */
  var CH = {};
  function niceStep(range, n) {
    if (!(range > 0)) return 1;
    var raw = range / n, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
    return p * (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10);
  }
  function dPlus(d, n) { return E.addDays(d, n); }
  function tickLabel(d, kind) { var m = MESES[+d.slice(5, 7) - 1]; return kind === "m" || kind === "y" ? m + " " + d.slice(2, 4) : (+d.slice(8, 10)) + " " + m; }
  // Marcas del eje x: el paso más chico que entra en maxN (días, semanas, meses o años)
  function timeTicks(d0, d1, maxN) {
    var span = E.daysBetween(d0, d1);
    if (span < 2) return [];
    var steps = [["d", 1], ["d", 2], ["w", 1], ["w", 2], ["m", 1], ["m", 2], ["m", 3], ["m", 6], ["y", 1], ["y", 2]];
    for (var i = 0; i < steps.length; i++) {
      var k = steps[i][0], n = steps[i][1], out = [], d;
      if (k === "d") { for (d = dPlus(d0, n); d <= d1; d = dPlus(d, n)) out.push(d); }
      else if (k === "w") { d = dPlus(d0, 1); while (new Date(d + "T12:00:00Z").getUTCDay() !== 1) d = dPlus(d, 1); var wi = 0; for (; d <= d1; d = dPlus(d, 7)) { if (wi++ % n === 0) out.push(d); } }
      else {
        var dt = new Date(d0.slice(0, 7) + "-01T12:00:00Z"); dt.setUTCMonth(dt.getUTCMonth() + 1);
        for (; ; dt.setUTCMonth(dt.getUTCMonth() + 1)) { d = dt.toISOString().slice(0, 10); if (d > d1) break; if (k === "m" ? dt.getUTCMonth() % n === 0 : dt.getUTCMonth() === 0 && dt.getUTCFullYear() % n === 0) out.push(d); }
      }
      if (out.length && out.length <= maxN) return out.map(function (x) { return { date: x, label: tickLabel(x, k) }; });
    }
    return [];
  }
  function spanTxt(days) {
    if (days < 60) return days + " días";
    var m = Math.round(days / 30.44);
    if (m < 24) return m + " meses";
    var y = Math.floor(m / 12), r = m % 12;
    return y + " años" + (r ? " y " + r + " mes" + (r > 1 ? "es" : "") : "");
  }
  // o: {id, pts:[{date,...}], series:[{k,label,color,dash,width,area}], fmtY, fmtTip, h, peak, marks:[{date,v,sell}], aria,
  //     full:[{date,v}] (minimapa), from, to, brush (bool), onRange(from,to), dots}
  function tChart(o) {
    var narrow = typeof window !== "undefined" && window.innerWidth < 700;
    var W = narrow ? 420 : 860, H = Math.round((o.h || 320) * (narrow ? 0.9 : 1)), L = narrow ? 56 : 70, R = narrow ? 12 : 18, T = 26, B = 30;
    var pts = o.pts, vals = [];
    pts.forEach(function (p) { o.series.forEach(function (s) { if (isNum(p[s.k])) vals.push(p[s.k]); }); });
    (o.marks || []).forEach(function (m) { vals.push(m.v); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.05 || 0.01;
    lo -= pad; hi += pad; if (o.floor0 && lo < 0 && Math.min.apply(null, vals) >= 0) lo = 0;
    var d0 = pts[0].date, d1 = pts[pts.length - 1].date, span = Math.max(1, E.daysBetween(d0, d1));
    var x = function (d) { return L + (W - L - R) * E.daysBetween(d0, d) / span; };
    var y = function (v) { return T + (H - T - B) * (1 - (v - lo) / (hi - lo)); };
    var g = "", st = niceStep(hi - lo, narrow ? 4 : 5);
    for (var v = Math.ceil(lo / st) * st; v <= hi + 1e-9; v += st) {
      var yy = y(v).toFixed(1);
      g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="var(--rule)"' + (Math.abs(v) < st / 1e6 && o.zeroLine ? ' stroke-width="1.5" stroke-opacity="1" style="stroke:var(--rule2)"' : "") + '/><text x="' + (L - 8) + '" y="' + (+yy + 4) + '" text-anchor="end" font-size="11.5" fill="var(--ink3)">' + o.fmtY(v) + "</text>";
    }
    var ticks = timeTicks(d0, d1, narrow ? 4 : 8), xl = "";
    ticks.forEach(function (t) { var xx = x(t.date).toFixed(1); xl += '<line x1="' + xx + '" x2="' + xx + '" y1="' + T + '" y2="' + (H - B) + '" stroke="var(--rule)" stroke-dasharray="2 4"/><text x="' + xx + '" y="' + (H - 9) + '" text-anchor="middle" font-size="11.5" fill="var(--ink3)">' + t.label + "</text>"; });
    if (!ticks.length) xl = '<text x="' + L + '" y="' + (H - 9) + '" font-size="11.5" fill="var(--ink3)">' + fDate(d0) + '</text><text x="' + (W - R) + '" y="' + (H - 9) + '" text-anchor="end" font-size="11.5" fill="var(--ink3)">' + fDate(d1) + "</text>";
    var path = function (k) { var d = "", pen = false; pts.forEach(function (p) { if (!isNum(p[k])) { pen = false; return; } d += (pen ? "L" : "M") + x(p.date).toFixed(1) + "," + y(p[k]).toFixed(1); pen = true; }); return d; };
    var body = "", lastP = pts[pts.length - 1];
    o.series.slice().reverse().forEach(function (s) {
      var pth = path(s.k); if (!pth) return;
      if (s.area) body += '<path d="' + pth + " L" + x(d1).toFixed(1) + "," + (H - B) + " L" + x(d0).toFixed(1) + "," + (H - B) + ' Z" fill="' + s.color + '" fill-opacity=".08"/>';
      body += '<path d="' + pth + '" fill="none" stroke="' + s.color + '" stroke-width="' + (s.width || 2) + '"' + (s.dash ? ' stroke-dasharray="' + s.dash + '" stroke-linecap="round"' : "") + ' stroke-linejoin="round"/>';
    });
    if (o.dots) body += pts.map(function (p) { var s = o.series[0]; return isNum(p[s.k]) ? '<circle cx="' + x(p.date).toFixed(1) + '" cy="' + y(p[s.k]).toFixed(1) + '" r="2.2" fill="' + s.color + '"/>' : ""; }).join("");
    o.series.forEach(function (s) { if (s.end !== false && isNum(lastP[s.k])) body += '<circle cx="' + x(lastP.date).toFixed(1) + '" cy="' + y(lastP[s.k]).toFixed(1) + '" r="4" fill="' + s.color + '" stroke="var(--surface)" stroke-width="2"/>'; });
    (o.marks || []).forEach(function (m) { body += '<circle cx="' + x(m.date).toFixed(1) + '" cy="' + y(m.v).toFixed(1) + '" r="5.5" fill="' + (m.sell ? "var(--dn)" : "var(--up)") + '" stroke="var(--surface)" stroke-width="2"><title>' + esc(m.info ? markTxt(m) : (m.sell ? "Venta" : "Compra") + " " + fDate(m.date) + ": " + o.fmtTip(m.v)) + "</title></circle>"; });
    if (o.peak && o.peak.date !== lastP.date && isNum(o.peak.v)) {
      var px = x(o.peak.date), py = y(o.peak.v), anchor = px > W - 160 ? "end" : px < L + 120 ? "start" : "middle";
      body += '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="4.5" fill="var(--up)" stroke="var(--surface)" stroke-width="2"/><text x="' + px.toFixed(1) + '" y="' + (py - 10).toFixed(1) + '" text-anchor="' + anchor + '" font-size="12" font-weight="600" fill="var(--ink)">' + esc(o.peak.label) + "</text>";
    }
    CH[o.id] = { d0: d0, span: span, L: L, R: R, W: W, T: T, B: B, H: H, pts: pts, series: o.series, fmtTip: o.fmtTip, tipExtra: o.tipExtra, onRange: o.onRange, marks: (o.marks || []).filter(function (m) { return m.info; }) };
    var svg = '<svg class="tc-svg" data-tc="' + o.id + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(o.aria || "") + " entre el " + fDate(d0) + " y el " + fDate(d1) + '">' + g + xl + body +
      '<line class="tc-x" x1="0" x2="0" y1="' + T + '" y2="' + (H - B) + '" stroke="var(--ink3)" stroke-width="1" visibility="hidden"/><rect x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (H - T - B) + '" fill="transparent"/></svg>';
    return '<div class="tc" data-tc="' + o.id + '">' + svg + '<div class="evo-tip tc-tip" hidden></div>' + (o.full && o.full.length > 2 ? tcMini(o, W, L, R) : "") + "</div>";
  }
  function tcMini(o, W, L, R) {
    var full = o.full, Hm = 44, f0 = full[0].date, f1 = full[full.length - 1].date, sp = Math.max(1, E.daysBetween(f0, f1));
    var vs = full.map(function (p) { return p.v; }).filter(isNum), lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs); if (hi === lo) hi = lo + 1;
    var x = function (d) { return L + (W - L - R) * Math.max(0, Math.min(1, E.daysBetween(f0, d) / sp)); };
    var y = function (v) { return 4 + (Hm - 8) * (1 - (v - lo) / (hi - lo)); };
    var line = "", pen = false; full.forEach(function (p) { if (!isNum(p.v)) { pen = false; return; } line += (pen ? "L" : "M") + x(p.date).toFixed(1) + "," + y(p.v).toFixed(1); pen = true; });
    var from = o.from < f0 ? f0 : o.from, to = o.to > f1 ? f1 : o.to;
    var yr = "", dt = new Date(f0.slice(0, 4) + "-01-01T12:00:00Z");
    for (dt.setUTCFullYear(dt.getUTCFullYear() + 1); dt.toISOString().slice(0, 10) <= f1; dt.setUTCFullYear(dt.getUTCFullYear() + 1)) { var yx = x(dt.toISOString().slice(0, 10)).toFixed(1); yr += '<line x1="' + yx + '" x2="' + yx + '" y1="0" y2="' + Hm + '" stroke="var(--rule2)"/><text x="' + (+yx + 3) + '" y="11" font-size="10" fill="var(--ink3)">' + dt.getUTCFullYear() + "</text>"; }
    CH[o.id].mini = { f0: f0, sp: sp, L: L, R: R, W: W, from: from, to: to, brush: !!o.brush, f1: f1 };
    var x0 = x(from), x1 = Math.max(x(to), x0 + 3);
    var svg = '<svg class="tc-mini' + (o.brush ? " brush" : "") + '" data-tc="' + o.id + '" viewBox="0 0 ' + W + " " + Hm + '" preserveAspectRatio="none"' +
      (o.brush ? ' tabindex="0" role="slider" aria-label="Período del gráfico: arrastrá para moverlo o sus bordes para cambiar el largo; con las flechas se mueve" aria-valuetext="' + esc(fDate(from) + " a " + fDate(to)) + '"' : ' role="img" aria-label="Período del gráfico dentro de toda la historia"') + ">" +
      '<rect x="' + L + '" y="0" width="' + (W - L - R) + '" height="' + Hm + '" fill="var(--sunk)"/>' + yr +
      '<path d="' + line + '" fill="none" stroke="var(--line-port)" stroke-width="1.4" vector-effect="non-scaling-stroke"/>' +
      '<rect class="m-l" x="' + L + '" y="0" width="' + Math.max(0, x0 - L).toFixed(1) + '" height="' + Hm + '" fill="var(--surface)" fill-opacity=".62"/>' +
      '<rect class="m-r" x="' + x1.toFixed(1) + '" y="0" width="' + Math.max(0, W - R - x1).toFixed(1) + '" height="' + Hm + '" fill="var(--surface)" fill-opacity=".62"/>' +
      '<rect class="m-w" x="' + x0.toFixed(1) + '" y="0.5" width="' + (x1 - x0).toFixed(1) + '" height="' + (Hm - 1) + '" fill="var(--accent)" fill-opacity=".10" stroke="var(--accent)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>' +
      (o.brush ? '<rect class="m-h1" x="' + (x0 - 3).toFixed(1) + '" y="12" width="6" height="' + (Hm - 24) + '" rx="2" fill="var(--accent)"/><rect class="m-h2" x="' + (x1 - 3).toFixed(1) + '" y="12" width="6" height="' + (Hm - 24) + '" rx="2" fill="var(--accent)"/>' : "") + "</svg>";
    return '<div class="tc-minibox">' + svg + '<p class="tc-cap">' + miniCap(from, to, f0, f1, o.brush) + "</p></div>";
  }
  function miniCap(from, to, f0, f1, brush) {
    return "<b>" + spanTxt(E.daysBetween(from, to)) + "</b> · del " + fDate(from) + " al " + fDate(to) + ' <span class="dim">de ' + spanTxt(E.daysBetween(f0, f1)) + " de historia" + (brush ? " · arrastrá el recuadro o sus bordes para cambiar el período" : "") + "</span>";
  }
  function tcHover(ev) {
    var svg = ev.target.closest && ev.target.closest(".tc-svg");
    if (S.tcOn && (!svg || svg.getAttribute("data-tc") !== S.tcOn)) {
      var box0 = document.querySelector('.tc[data-tc="' + S.tcOn + '"]');
      if (box0) { box0.querySelector(".tc-tip").hidden = true; box0.querySelector(".tc-x").setAttribute("visibility", "hidden"); }
      S.tcOn = null;
    }
    if (!svg) return;
    var id = svg.getAttribute("data-tc"), g = CH[id], box = svg.parentNode, tip = box.querySelector(".tc-tip");
    if (!g || !tip) return;
    var r = svg.getBoundingClientRect(), sx = (ev.clientX - r.left) / r.width * g.W;
    if (sx < g.L || sx > g.W - g.R) { tip.hidden = true; svg.querySelector(".tc-x").setAttribute("visibility", "hidden"); return; }
    S.tcOn = id;
    var target = E.addDays(g.d0, Math.round((sx - g.L) / (g.W - g.L - g.R) * g.span)), best = g.pts[0], mk = null, mkd = 1e9;
    (g.marks || []).forEach(function (m) { var mx = g.L + (g.W - g.L - g.R) * E.daysBetween(g.d0, m.date) / g.span, dd = Math.abs(mx - sx); if (dd <= 10 && dd < mkd) { mk = m; mkd = dd; } });
    if (mk) target = mk.date;
    g.pts.forEach(function (p) { if (p.date <= target) best = p; });
    var bx = g.L + (g.W - g.L - g.R) * E.daysBetween(g.d0, best.date) / g.span, ln = svg.querySelector(".tc-x");
    ln.setAttribute("x1", bx.toFixed(1)); ln.setAttribute("x2", bx.toFixed(1)); ln.setAttribute("visibility", "visible");
    tip.innerHTML = "<strong>" + fDate(best.date) + (best.isOp ? " · operaste" : "") + "</strong>" + g.series.map(function (s) { return isNum(best[s.k]) ? '<div><i style="background:' + s.color + '"></i>' + esc(s.label) + "<b>" + esc(g.fmtTip(best[s.k], s.k)) + "</b></div>" : ""; }).join("") + (g.tipExtra ? g.tipExtra(best) : "") +
      (g.marks || []).filter(function (m) { return mk ? m.date === mk.date : m.date === best.date; }).map(function (m) { var i = m.info; return '<div class="tc-op ' + (m.sell ? "dn" : "up") + '"><b>' + esc(i.kind) + (m.date !== best.date ? " " + fDate(m.date) : "") + "</b> " + esc(i.qty) + "<br>a " + esc(i.price) + " · total " + esc(i.total) + (i.broker ? " · " + esc(i.broker) : "") + "</div>"; }).join("");
    tip.hidden = false;
    var bb = box.getBoundingClientRect(), px = bx / g.W * r.width + (r.left - bb.left);
    tip.style.left = Math.min(Math.max(8, px + 12), bb.width - tip.offsetWidth - 8) + "px"; tip.style.top = (r.top - bb.top + 30) + "px";
  }
  // Minimapa: arrastre del recuadro (mover) o de sus bordes (largo); clic afuera lo centra ahí
  function tcMiniDate(m, svg, clientX) { var r = svg.getBoundingClientRect(), sx = (clientX - r.left) / r.width * m.W; return E.addDays(m.f0, Math.round(Math.max(0, Math.min(1, (sx - m.L) / (m.W - m.L - m.R))) * m.sp)); }
  function tcMiniDraw(svg, m) {
    var x = function (d) { return m.L + (m.W - m.L - m.R) * E.daysBetween(m.f0, d) / m.sp; }, x0 = x(m.from), x1 = Math.max(x(m.to), x0 + 3), q = function (s) { return svg.querySelector(s); };
    q(".m-w").setAttribute("x", x0.toFixed(1)); q(".m-w").setAttribute("width", (x1 - x0).toFixed(1));
    q(".m-l").setAttribute("width", Math.max(0, x0 - m.L).toFixed(1)); q(".m-r").setAttribute("x", x1.toFixed(1)); q(".m-r").setAttribute("width", Math.max(0, m.W - m.R - x1).toFixed(1));
    if (q(".m-h1")) { q(".m-h1").setAttribute("x", (x0 - 3).toFixed(1)); q(".m-h2").setAttribute("x", (x1 - 3).toFixed(1)); }
    svg.setAttribute("aria-valuetext", fDate(m.from) + " a " + fDate(m.to));
    var cap = svg.parentNode.querySelector(".tc-cap"); if (cap) cap.innerHTML = miniCap(m.from, m.to, m.f0, m.f1, true);
  }
  function tcClamp(m, from, to, keepLen) {
    var len = E.daysBetween(from, to);
    if (from < m.f0) { from = m.f0; if (keepLen) to = E.addDays(from, len); }
    if (to > m.f1) { to = m.f1; if (keepLen) from = E.addDays(to, -len); if (from < m.f0) from = m.f0; }
    if (E.daysBetween(from, to) < 4) { if (to === m.f1) from = E.addDays(to, -4); else to = E.addDays(from, 4); }
    m.from = from; m.to = to;
  }
  function tcDown(ev) {
    var svg = ev.target.closest && ev.target.closest(".tc-mini.brush"); if (!svg) return;
    var m = (CH[svg.getAttribute("data-tc")] || {}).mini; if (!m) return;
    ev.preventDefault();
    var r = svg.getBoundingClientRect(), px = function (d) { return r.left + (m.L + (m.W - m.L - m.R) * E.daysBetween(m.f0, d) / m.sp) / m.W * r.width; };
    var cx = ev.clientX, mode = Math.abs(cx - px(m.from)) <= 9 ? "l" : Math.abs(cx - px(m.to)) <= 9 ? "r" : cx > px(m.from) && cx < px(m.to) ? "move" : "jump";
    var d = tcMiniDate(m, svg, cx), len = E.daysBetween(m.from, m.to);
    if (mode === "jump") { tcClamp(m, E.addDays(d, -Math.round(len / 2)), E.addDays(d, len - Math.round(len / 2)), true); tcMiniDraw(svg, m); mode = "move"; }
    S.tcDrag = { svg: svg, m: m, mode: mode, start: d, from0: m.from, to0: m.to, id: svg.getAttribute("data-tc") };
    try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* */ }
  }
  function tcMove(ev) {
    var dg = S.tcDrag; if (!dg) return tcHover(ev);
    var m = dg.m, d = tcMiniDate(m, dg.svg, ev.clientX), delta = E.daysBetween(dg.start, d);
    if (dg.mode === "move") tcClamp(m, E.addDays(dg.from0, delta), E.addDays(dg.to0, delta), true);
    else if (dg.mode === "l") tcClamp(m, d < dg.to0 ? d : E.addDays(dg.to0, -4), dg.to0);
    else tcClamp(m, dg.from0, d > dg.from0 ? d : E.addDays(dg.from0, 4));
    tcMiniDraw(dg.svg, m);
  }
  function tcUp() {
    var dg = S.tcDrag; if (!dg) return; S.tcDrag = null;
    var g = CH[dg.id]; if (g && g.onRange && (dg.m.from !== dg.from0 || dg.m.to !== dg.to0)) g.onRange(dg.m.from, dg.m.to);
  }
  function tcKey(ev) {
    var svg = ev.target.closest && ev.target.closest(".tc-mini.brush"); if (!svg || (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight")) return;
    var id = svg.getAttribute("data-tc"), g = CH[id], m = g && g.mini; if (!m) return;
    ev.preventDefault();
    var step = Math.max(1, Math.round(E.daysBetween(m.from, m.to) / 5)) * (ev.key === "ArrowLeft" ? -1 : 1), f0 = m.from, t0 = m.to;
    tcClamp(m, E.addDays(m.from, step), E.addDays(m.to, step), true);
    if (m.from !== f0 || m.to !== t0) { g.onRange(m.from, m.to); setTimeout(function () { var s2 = document.querySelector('.tc-mini[data-tc="' + id + '"]'); if (s2) s2.focus(); }, 0); }
  }
  // Rango elegido en un gráfico: [desde, hasta] a partir de una clave (w1, m1, …), "days" o "custom"
  function rangeDates(r, t, firstDate) {
    var refs = E.refDates(t);
    if (r.range === "custom" && r.from && r.to) return [r.from < firstDate ? firstDate : r.from, r.to > t ? t : r.to];
    if (r.range === "days" && +r.days > 0) return [E.addDays(t, -Math.round(+r.days)), t];
    if (r.range === "all") return [firstDate, t];
    return [refs[r.range] || refs.w1, t];
  }
  function sparkSvg(vals, up) {
    if (vals.length < 2) return '<svg class="spark" viewBox="0 0 80 24" aria-hidden="true"></svg>';
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals); if (hi === lo) { hi += 1; lo -= 1; }
    var d = vals.map(function (v, i) { return (i ? "L" : "M") + (2 + 76 * i / (vals.length - 1)).toFixed(1) + "," + (2 + 20 * (1 - (v - lo) / (hi - lo))).toFixed(1); }).join("");
    var y0 = (2 + 20 * (1 - (vals[0] - lo) / (hi - lo))).toFixed(1);
    return '<svg class="spark" viewBox="0 0 80 24" aria-hidden="true"><line x1="2" x2="78" y1="' + y0 + '" y2="' + y0 + '" stroke="var(--rule2)" stroke-dasharray="2 3"/><path d="' + d + '" fill="none" stroke="' + (up ? "var(--up)" : "var(--dn)") + '" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  }
  function priceSeriesView(id, from, to) {
    var s = E.viewSeries(store.state, id).series;
    return Object.keys(s).filter(function (d) { return d >= from && d <= to; }).sort().map(function (d) { return s[d].p; }).filter(isNum);
  }

  /* ================= INICIO: cómo se movió la cartera ================= */
  var HOME_RANGES = [["w1", "1 semana"], ["m1", "1 mes"], ["m3", "3 meses"], ["ytd", "En el año"]];
  function homeUi() { return S.ui.home || (S.ui.home = Object.assign({ range: "w1", mode: "usd", days: "" }, SAVED.home || {})); }
  function homeBlock() {
    var st = store.state, c = S.calc, hu = homeUi(), t = today();
    var ev = evoSeries(), pts = ev.points;
    if (pts.length < 2) return "";
    var rg = rangeDates(hu, t, pts[0].date), from = rg[0], to = rg[1];
    var view = pts.filter(function (p) { return p.date >= from && p.date <= to; });
    var prev = pts.filter(function (p) { return p.date < from; }).slice(-1);
    if (prev.length) view = prev.concat(view);
    if (view.length < 2) view = pts.slice(-2);
    var stt = E.evolutionStats(pts, st.bench || {}, view[0].date, to) || {};
    var spy0 = E.priceAt((st.bench || {}).SPY, view[0].date), a0 = view[0];
    var data = view.map(function (p) {
      var sp = E.priceAt((st.bench || {}).SPY, p.date);
      return { date: p.date, isOp: p.isOp, valueUSD: p.valueUSD, spyUSD: p.spyUSD, pct: a0.twr ? p.twr / a0.twr - 1 : null, spyPct: spy0 && sp ? sp.p / spy0.p - 1 : null };
    });
    var pctMode = hu.mode === "pct", last = view[view.length - 1];
    var chips = HOME_RANGES.map(function (r) { return '<button type="button" class="chip" data-act="home-range" data-v="' + r[0] + '" aria-pressed="' + (hu.range === r[0]) + '">' + r[1] + "</button>"; }).join("") +
      '<button type="button" class="chip" data-act="home-range" data-v="days" aria-pressed="' + (hu.range === "days") + '">Elegir días</button>' + (hu.range === "custom" ? '<span class="chip" aria-pressed="true" role="status">Personalizado</span>' : "");
    var h = '<section class="homechart" aria-labelledby="hc-h"><div class="sec-title" style="margin-top:22px"><h2 id="hc-h">Cómo se movió tu cartera</h2><div class="seg" role="group" aria-label="Mostrar en"><button type="button" data-act="home-mode" data-v="usd" aria-pressed="' + !pctMode + '">US$</button><button type="button" data-act="home-mode" data-v="pct" aria-pressed="' + pctMode + '">%</button></div></div>';
    h += '<div class="rangebar"><div class="chips" role="group" aria-label="Período">' + chips + "</div>" +
      (hu.range === "days" ? '<form class="daysform" data-form="home-days"><label for="home-days">Últimos</label><input id="home-days" type="number" min="2" max="3650" inputmode="numeric" value="' + esc(hu.days || "") + '" placeholder="10"><span>días</span><button type="submit" class="btn sec small">Ver</button></form>' : "") + "</div>";
    h += '<div class="hc-head"><div><span class="hc-v ' + cls(stt.twr) + '">' + (pctMode ? fPct(stt.twr) : fUSD(stt.gainUSD, { sign: true, dec: 0 })) + '</span> <span class="' + cls(stt.twr) + '">' + (pctMode ? fUSD(stt.gainUSD, { sign: true, dec: 0 }) : fPct(stt.twr)) + '</span><span class="dim"> en ' + spanTxt(E.daysBetween(from > view[0].date ? from : view[0].date, last.date)) + "</span></div>" +
      '<div class="dim" style="font-size:13.5px">S&amp;P 500 en el mismo período: <b class="' + cls(stt.spy) + '">' + fPct(stt.spy) + "</b>" + (isNum(stt.twr) && isNum(stt.spy) ? " · " + (stt.twr >= stt.spy ? "le ganaste por " : "te ganó por ") + nf(Math.abs(stt.twr - stt.spy) * 100, 1) + " p.p." : "") + "</div></div>";
    var series = pctMode ? [{ k: "pct", label: "Tu cartera", color: "var(--line-port)", width: 2.4, area: false }, { k: "spyPct", label: "S&P 500", color: "var(--line-spy)", dash: "2 4" }]
      : [{ k: "valueUSD", label: "Tu cartera", color: "var(--line-port)", width: 2.4, area: true }, { k: "spyUSD", label: "S&P 500, misma plata", color: "var(--line-spy)", dash: "2 4" }];
    h += '<div class="chartbox"><div class="legend"><span><i style="background:var(--line-port)"></i>Tu cartera' + (pctMode ? "" : " · <b>" + fUSD(last.valueUSD, { dec: 0 }) + "</b>") + '</span><span><i class="dot" style="border-color:var(--line-spy)"></i>S&amp;P 500' + (pctMode ? "" : ", misma plata") + "</span></div>" +
      tChart({ id: "home", pts: data, series: series, h: 260, zeroLine: pctMode, aria: pctMode ? "Variación de tu cartera y del S&P 500" : "Valor de tu cartera y del S&P 500 con la misma plata",
        fmtY: pctMode ? function (v) { return fPct(v, Math.abs(v) < 0.1 ? 1 : 0); } : kfmt, fmtTip: pctMode ? function (v) { return fPct(v); } : function (v) { return fUSD(v, { dec: 0 }); },
        full: pts.map(function (p) { return { date: p.date, v: p.valueUSD }; }), from: view[0].date, to: last.date, brush: true,
        onRange: function (f, tt) { var u = homeUi(); u.range = "custom"; u.from = f; u.to = tt; saveUi(); render(); } }) + "</div>";
    h += homeMovers(view[0].date, last.date);
    return h + "</section>";
  }
  function homeMovers(from, to) {
    var st = store.state, c = S.calc;
    var rows = c.positions.map(function (p) {
      // % del precio del activo (CEDEARs: el de origen); lo ganado, con el precio propio en dólar MEP sobre la tenencia de hoy
      var ch = E.viewChangeSince(st, p.assetId, from, to), hm = E.priceChangeSince(st, p.assetId, from, to);
      if (!ch || !isNum(ch.pct)) return null;
      return { id: p.assetId, pct: ch.pct, usd: hm && isNum(hm.pct) && isNum(p.valueUSD) ? p.valueUSD - p.valueUSD / (1 + hm.pct) : null, spark: priceSeriesView(p.assetId, ch.from.date, to) };
    }).filter(Boolean);
    if (!rows.length) return "";
    var ups = rows.filter(function (r) { return r.pct > 0; }).sort(function (a, b) { return b.pct - a.pct; }).slice(0, 5);
    var dns = rows.filter(function (r) { return r.pct < 0; }).sort(function (a, b) { return a.pct - b.pct; }).slice(0, 5);
    var li = function (r) { return '<li><button type="button" class="mvrow" data-act="open-asset" data-id="' + esc(r.id) + '"><b class="tk">' + esc(r.id) + "</b>" + sparkSvg(r.spark, r.pct >= 0) + '<span class="num ' + cls(r.pct) + '">' + fPct(r.pct) + '</span><span class="num dim mvusd">' + (isNum(r.usd) ? "(" + fUSD(r.usd, { sign: true, dec: 0 }) + ")" : "") + "</span></button></li>"; };
    return '<div class="movers hm"><div class="mv"><h3>Más subieron</h3>' + (ups.length ? "<ol>" + ups.map(li).join("") + "</ol>" : '<p class="dim" style="margin:0">Ninguno subió.</p>') + '</div><div class="mv dn"><h3>Más bajaron</h3>' + (dns.length ? "<ol>" + dns.map(li).join("") + "</ol>" : '<p class="dim" style="margin:0">Ninguno bajó.</p>') + "</div></div>" +
      '<p class="note" style="margin-top:-6px">Variación del precio en el período (para los CEDEARs, el del activo de origen en EE.UU. en US$; para el resto, en dólar MEP); entre paréntesis, cuánto ganó o perdió en US$ lo que tenés hoy de cada activo. Todos los activos están en <button type="button" class="linkish" data-nav="variaciones">Variaciones</button>.</p>';
  }

  /* ================= CARTERA › RESUMEN ================= */
  var CAT_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
  var REGIONES = ["EE.UU.", "Europa", "Reino Unido / Australia", "Japón", "Canadá", "Global", "Oro (global)", "Argentina", "Brasil", "China", "Chile", "Latinoamérica", "Emergentes (varios)"];
  var SECTORES = ["Tecnología / IA", "Semiconductores", "Comercio electrónico", "Fintech y pagos", "Finanzas", "Salud", "Consumo masivo", "Consumo y viajes", "Medios y entretenimiento", "Energía y petróleo", "Electricidad", "Oro y mineras de oro", "Minería y materiales", "Industria", "Diversificado", "Renta fija"];
  function hbars(title, rows, note, total) {
    var max = rows.reduce(function (m, r) { return Math.max(m, r.v); }, 0) || 1;
    return '<div class="panel hb"><h3>' + esc(title) + '</h3><ul class="hbl">' + rows.map(function (r) {
      var w = total > 0 ? r.v / total : 0;
      return '<li><span class="hl">' + esc(r.label) + '</span><span class="ht"><i style="width:' + (r.v / max * 100).toFixed(1) + "%" + (r.color ? ";background:" + r.color : "") + '"></i></span><span class="num hv">' + fPct(w, w < 0.1 ? 1 : 0).replace("+", "") + "</span></li>";
    }).join("") + "</ul>" + (note ? '<p class="note" style="margin:8px 0 0">' + note + "</p>" : "") + "</div>";
  }
  function groupBy(list, keyFn) {
    var m = {}; list.forEach(function (p) { var k = keyFn(p) || "Sin clasificar"; m[k] = (m[k] || 0) + p.valueUSD; });
    return Object.keys(m).map(function (k) { return { label: k, v: m[k] }; }).sort(function (a, b) { return (a.label === "Sin clasificar") - (b.label === "Sin clasificar") || b.v - a.v; });
  }
  function donutSvg(slices, total) {
    var R0 = 70, R1 = 44, cx = 80, cy = 80, a = -Math.PI / 2, d = "";
    slices.forEach(function (s, i) {
      var ang = total > 0 ? s.v / total * Math.PI * 2 : 0; if (ang <= 0) return;
      var gap = slices.length > 1 ? Math.min(0.012, ang / 4) : 0, a0 = a + gap, a1 = a + ang - gap, big = a1 - a0 > Math.PI ? 1 : 0;
      var p = function (r, t) { return (cx + r * Math.cos(t)).toFixed(2) + "," + (cy + r * Math.sin(t)).toFixed(2); };
      if (ang >= Math.PI * 2 - 1e-6) d += '<circle cx="80" cy="80" r="' + ((R0 + R1) / 2) + '" fill="none" stroke="' + s.color + '" stroke-width="' + (R0 - R1) + '"/>';
      else d += '<path d="M' + p(R0, a0) + " A" + R0 + "," + R0 + " 0 " + big + " 1 " + p(R0, a1) + " L" + p(R1, a1) + " A" + R1 + "," + R1 + " 0 " + big + " 0 " + p(R1, a0) + ' Z" fill="' + s.color + '"><title>' + esc(s.label) + " · " + fPct(s.v / total, 1).replace("+", "") + "</title></path>";
      a += ang;
    });
    return '<svg class="donut" viewBox="0 0 160 160" role="img" aria-label="Composición por bloque">' + d + '<text x="80" y="76" text-anchor="middle" font-size="11" fill="var(--ink3)">Total</text><text x="80" y="94" text-anchor="middle" font-size="15" font-weight="700" fill="var(--ink)">' + kfmt(total) + "</text></svg>";
  }
  // Mapa de rectángulos (squarified): tamaño = peso, color = variación del precio en el período
  function squarify(items, x, y, w, h) {
    var out = [], rest = items.slice(), tot = rest.reduce(function (t, i) { return t + i.v; }, 0);
    if (!(tot > 0)) return out;
    var scale = w * h / tot;
    function worst(row, side) { var s = row.reduce(function (t, r) { return t + r.v * scale; }, 0), mx = Math.max.apply(null, row.map(function (r) { return r.v * scale; })), mn = Math.min.apply(null, row.map(function (r) { return r.v * scale; })); return Math.max(side * side * mx / (s * s), s * s / (side * side * mn)); }
    while (rest.length) {
      var side = Math.min(w, h), row = [rest.shift()];
      while (rest.length && worst(row.concat([rest[0]]), side) <= worst(row, side)) row.push(rest.shift());
      var sum = row.reduce(function (t, r) { return t + r.v * scale; }, 0), thick = sum / side, off = 0;
      row.forEach(function (r) { var len = r.v * scale / thick; if (w >= h) out.push({ it: r, x: x, y: y + off, w: thick, h: len }); else out.push({ it: r, x: x + off, y: y, w: len, h: thick }); off += len; });
      if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    }
    return out;
  }
  var TM_RANGES = [["w1", "1 semana"], ["m1", "1 mes"], ["m3", "3 meses"], ["ytd", "En el año"]];
  function treemapHtml() {
    var st = store.state, c = S.calc, rk = S.ui.tmRange || "m1", refs = E.refDates(today());
    var V = memo("varpos", [], function () { return E.variations(st, c.positions.map(function (p) { return p.assetId; }), today()); }), vv = {};
    V.rows.forEach(function (r) { vv[r.id] = r.v; });
    var items = c.positions.filter(function (p) { return p.valueUSD > 0; }).sort(function (a, b) { return b.valueUSD - a.valueUSD; }).map(function (p) { var x = vv[p.assetId] && vv[p.assetId][rk]; return { id: p.assetId, v: p.valueUSD, pct: x ? x.pct : null, w: p.weight }; });
    var narrow = typeof window !== "undefined" && window.innerWidth < 700, W = narrow ? 360 : 860, H = narrow ? 420 : 380;
    var rects = squarify(items, 0, 0, W, H);
    var g = rects.map(function (r) {
      var it = r.it, big = r.w > 46 && r.h > 30, mid = r.w > 30 && r.h > 16;
      var fill = isNum(it.pct) ? "color-mix(in srgb," + (it.pct >= 0 ? "var(--up)" : "var(--dn)") + " " + Math.round(14 + Math.min(Math.abs(it.pct) / 0.15, 1) * 46) + "%,var(--surface))" : "var(--sunk)";
      return '<g class="tm" data-act="open-asset" data-id="' + esc(it.id) + '"><rect x="' + (r.x + 1).toFixed(1) + '" y="' + (r.y + 1).toFixed(1) + '" width="' + Math.max(0, r.w - 2).toFixed(1) + '" height="' + Math.max(0, r.h - 2).toFixed(1) + '" rx="3" style="fill:' + fill + '" stroke="var(--surface)"><title>' + esc(it.id) + " · " + fPct(it.w, 1).replace("+", "") + " de la cartera · " + (isNum(it.pct) ? fPct(it.pct) : "sin variación") + "</title></rect>" +
        (mid ? '<text x="' + (r.x + 6).toFixed(1) + '" y="' + (r.y + 15).toFixed(1) + '" font-size="' + (big ? 12.5 : 10.5) + '" font-weight="700" fill="var(--ink)">' + esc(it.id) + "</text>" : "") +
        (big ? '<text x="' + (r.x + 6).toFixed(1) + '" y="' + (r.y + 30).toFixed(1) + '" font-size="11.5" fill="var(--ink2)">' + (isNum(it.pct) ? fPct(it.pct) : "—") + "</text>" : "") + "</g>";
    }).join("");
    return '<div class="panel"><div class="tm-head"><h3>Mapa de la cartera</h3><div class="chips" role="group" aria-label="Variación de">' + TM_RANGES.map(function (r) { return '<button type="button" class="chip" data-act="tm-range" data-v="' + r[0] + '" aria-pressed="' + (rk === r[0]) + '">' + r[1] + "</button>"; }).join("") + "</div></div>" +
      '<svg class="treemap" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Mapa de la cartera: tamaño según el peso de cada activo, color según la variación del precio">' + g + "</svg>" +
      '<p class="note" style="margin:8px 0 0">Tamaño: peso en la cartera. Color: variación del precio desde el ' + fDate(refs[rk]) + ' (CEDEARs: activo de origen en US$; resto: dólar MEP; verde sube, rojo baja; más intenso, más movimiento; gris sin dato). Tocá un activo para ver su ficha.</p></div>';
  }
  function vResumen() {
    var c = S.calc, st = store.state;
    var h = ph("Cartera", "Cómo está compuesta tu cartera hoy, en dólar MEP.");
    if (!c.positions.length) return h + '<div class="empty"><h2>Sin posiciones todavía</h2><p>Cuando cargues tus operaciones y haya precios, acá vas a ver la composición de tu cartera.</p></div>';
    var pos = c.positions.filter(function (p) { return p.valueUSD > 0; }).sort(function (a, b) { return b.valueUSD - a.valueUSD; }), total = pos.reduce(function (t, p) { return t + p.valueUSD; }, 0);
    // dona: por bloque del IPS; al lado, las mayores posiciones
    var bl = groupBy(pos.map(function (p) { var a = p.asset || st.assets[p.assetId] || {}; return { valueUSD: p.valueUSD, a: a }; }), function (x) { var b = E.ipsBlockOf(x.a); return !b ? null : b === E.EM_BLOCK ? (E.emSubOf(x.a) === E.EM_SUB_AR ? "Acciones EM-Argentina" : "Acciones EM global") : b === "Oro / activos reales" ? "Oro" : b.replace("Acciones-", "Acciones "); });
    var slices = bl.map(function (x, i) { return { label: x.label, v: x.v, color: x.label === "Sin clasificar" ? "var(--ink4)" : CAT_COLORS[i % CAT_COLORS.length] }; });
    var top = pos.slice(0, 10), tmax = top[0].valueUSD;
    h += '<div class="rs-top"><div class="panel donutbox"><h3>Composición</h3><div class="dn-wrap">' + donutSvg(slices, total) + '<ul class="dn-leg">' + slices.map(function (s) { return '<li><i style="background:' + s.color + '"></i><span>' + esc(s.label) + '</span><b class="num">' + fPct(s.v / total, 1).replace("+", "") + "</b></li>"; }).join("") + "</ul></div>" +
      '<h3 style="margin-top:16px">Mayores posiciones</h3><ul class="hbl">' + top.map(function (p) { return '<li><button type="button" class="hl linkish tk" data-act="open-asset" data-id="' + esc(p.assetId) + '">' + esc(p.assetId) + '</button><span class="ht"><i style="width:' + (p.valueUSD / tmax * 100).toFixed(1) + '%"></i></span><span class="num hv">' + fPct(p.valueUSD / total, 1).replace("+", "") + "</span></li>"; }).join("") + '</ul><p class="note" style="margin:8px 0 0">Las ' + top.length + " mayores suman " + fPct(top.reduce(function (t, p) { return t + p.valueUSD; }, 0) / total, 0).replace("+", "") + " de la cartera (" + pos.length + " activos).</p></div>";
    // resultado por activo
    var res = pos.map(function (p) { var s = c.byAsset[p.assetId] || {}; return { id: p.assetId, v: isNum(s.totalUSD) ? s.totalUSD : p.unrealizedUSD }; }).filter(function (x) { return isNum(x.v); }).sort(function (a, b) { return b.v - a.v; });
    var list = res.length > 12 ? res.slice(0, 6).concat(res.slice(-6)) : res, mx = list.reduce(function (m, x) { return Math.max(m, Math.abs(x.v)); }, 0) || 1;
    h += '<div class="panel"><h3>Quién ganó y quién perdió</h3><p class="dim" style="margin:-4px 0 8px;font-size:13px">Resultado total en US$ desde que lo tenés (precio, ventas, dividendos y rentas, neto de comisiones)' + (res.length > 12 ? "; los 6 mejores y los 6 peores" : "") + ".</p>" +
      list.map(function (x) { var w = Math.abs(x.v) / mx * 50; return '<div class="cbar"><span class="tk" style="font-size:13.5px">' + esc(x.id) + '</span><span class="track"><i class="' + (x.v >= 0 ? "pos" : "neg") + '" style="width:' + w.toFixed(1) + "%;" + (x.v >= 0 ? "left:50%" : "right:50%") + '"></i></span><span class="num ' + cls(x.v) + '" style="text-align:right">' + fUSD(x.v, { sign: true, dec: 0 }) + "</span></div>"; }).join("") + "</div></div>";
    // barras por región, sector y tipo
    var assetOf = function (p) { return p.asset || st.assets[p.assetId] || {}; };
    var byReg = groupBy(pos, function (p) { return assetOf(p).geo; }), bySec = groupBy(pos, function (p) { return assetOf(p).sector; }), byType = groupBy(pos, function (p) { return TYPE_LABEL[assetOf(p).type]; });
    var unc = byReg.concat(bySec).some(function (r) { return r.label === "Sin clasificar"; });
    h += '<div class="rs-bars">' + hbars("Por región", byReg, null, total) + hbars("Por tema o sector", bySec, null, total) + hbars("Por tipo de activo", byType, null, total) + "</div>";
    if (unc) h += '<p class="note">Hay activos sin región o sector: se completan en <button type="button" class="linkish" data-nav="activos">Cartera › Activos</button> (Clasificación).</p>';
    h += treemapHtml();
    // en esta pantalla los títulos de los paneles son el segundo nivel (debajo del h1)
    return h.replace(/<h3( style="[^"]*")?>/g, function (m, st) { return '<h2 class="h3"' + (st || "") + ">"; }).replace(/<\/h3>/g, "</h2>");
  }
  /* ================= IPS: composición por bloque, categoría y perfil de riesgo ================= */
  // Perfil de riesgo derivado de la categoría: Defensivo (bajo crecimiento, estables y bonos), Cobertura (oro), Oportunista (el resto de las acciones)
  function riskProfile(h) {
    var bl = E.ipsBlockOf(h);
    if (bl === "Oro / activos reales") return "Cobertura (oro)";
    if (bl === "Bonos" || bl === "Cash") return "Defensivo";
    if (h.lynch === "Bajo crecimiento" || h.lynch === "Estables") return "Defensivo";
    if (h.lynch) return "Oportunista";
    return "Sin clasificar";
  }
  function ipsCompo(r) {
    var hs = ipsHoldings().filter(function (h) { return isNum(h.valueUSD) && h.valueUSD > 0; }), tot = r.totalUSD;
    var blockLabel = function (h) { var b = E.ipsBlockOf(h); if (!b) return "Sin clasificar"; if (b === E.EM_BLOCK) return E.emSubOf(h) === E.EM_SUB_AR ? "EM-Argentina" : "EM global"; return b === "Oro / activos reales" ? "Oro" : b.replace("Acciones-", ""); };
    var col = { "Defensivo": "var(--green)", "Cobertura (oro)": "var(--amber)", "Oportunista": "var(--violet)" };
    var prof = groupBy(hs, riskProfile).map(function (x) { x.color = col[x.label]; return x; });
    return '<div class="sec-title"><h2>Composición</h2><small>sobre la cartera total</small></div><div class="rs-bars">' +
      hbars("Por bloque", groupBy(hs, blockLabel), null, tot) +
      hbars("Por categoría Lynch", groupBy(hs, function (h) { var b = E.ipsBlockOf(h); return b === "Bonos" ? "Bonos" : b === "Oro / activos reales" ? "Oro" : h.lynch; }), null, tot) +
      hbars("Por perfil de riesgo", prof, "Defensivo = bajo crecimiento, estables y bonos. Cobertura = oro. Oportunista = alto crecimiento, cíclicas, recuperables y activo oculto.", tot) + "</div>";
  }

  /* ================= ACTIVOS › CLASIFICACIÓN (categoría, bloque, región, sector) ================= */
  var CLS_FIELDS = [["lynch", "Categoría"], ["block", "Bloque"], ["geo", "Región"], ["sector", "Sector"]];
  function clsOptions(f) { return f === "lynch" ? LYNCH : f === "block" ? BLOQUES : f === "geo" ? REGIONES : SECTORES; }
  function clsPanel() {
    var st = store.state, c = S.calc, u = S.ui, dr = u.clsDraft || (u.clsDraft = {});
    var held = {}; c.positions.forEach(function (p) { held[p.assetId] = p; });
    var ids = Object.keys(st.assets).filter(function (k) { return !st.assets[k].mergeInto && (held[k] || u.clsAll); }).sort(function (a, b) { return ((held[b] || {}).valueUSD || 0) - ((held[a] || {}).valueUSD || 0) || (a < b ? -1 : 1); });
    var val = function (id, f) { return dr[id] && dr[id][f] !== undefined ? dr[id][f] : E.normBlock((st.assets[id] || {})[f]) || ""; };
    var nDirty = Object.keys(dr).length, nMissing = ids.filter(function (id) { var a = st.assets[id], b = E.ipsBlockOf(Object.assign({}, a, { block: val(id, "block") })); return !b || (/^Acciones-/.test(b) && !val(id, "lynch")) || !val(id, "geo") || !val(id, "sector"); }).length;
    var h = '<details class="panel clsp"' + (u.clsOpen || nMissing || nDirty ? " open" : "") + '><summary><h2 class="lg-h">Clasificación para el IPS y los gráficos</h2><span class="dim">' + (nMissing ? nMissing + " activo" + (nMissing > 1 ? "s" : "") + " con datos sin completar" : "Todo clasificado") + "</span></summary>" +
      '<p class="dim" style="margin:6px 0 10px;font-size:13.5px">Categoría Lynch y bloque cuentan para los techos del IPS; región y sector, para los gráficos de Cartera. En el bloque <b>Acciones-EM</b>, los activos con región <b>Argentina</b> se muestran como EM-Argentina y el resto como EM global (ex Argentina); los techos del IPS son los mismos para todo EM. Bonos y oro no llevan categoría.</p>' +
      '<div class="cls-tools"><label class="btn sec small" for="cls-file">Importar desde Excel</label><input type="file" id="cls-file" accept=".xlsx,.xls,.csv" class="vh">' +
      '<label class="chk"><input type="checkbox" id="cls-all"' + (u.clsAll ? " checked" : "") + "> Mostrar también los que ya no tenés</label>" +
      (nDirty ? '<span class="pill warn">' + nDirty + " con cambios sin guardar</span><button type=\"button\" class=\"btn small\" data-act=\"cls-save\"" + (S.busy ? " disabled" : "") + '>Guardar cambios</button><button type="button" class="btn ghost small" data-act="cls-discard">Descartar</button>' : "") + "</div>" +
      (u.clsMsg ? '<p class="alert ' + (u.clsMsg.err ? "warn" : "ok") + '" style="margin:8px 0" role="status">' + esc(u.clsMsg.txt) + "</p>" : "");
    var sel = function (id, f) { var v = val(id, f), opts = clsOptions(f).slice(); if (v && opts.indexOf(v) < 0) opts.push(v); return '<select data-cls="' + esc(id) + '" data-f="' + f + '" aria-label="' + CLS_FIELDS.filter(function (x) { return x[0] === f; })[0][1] + " de " + esc(id) + '"' + (dr[id] && dr[id][f] !== undefined ? ' class="chg"' : "") + '><option value="">—</option>' + opts.map(function (o) { return '<option value="' + esc(o) + '"' + (o === v ? " selected" : "") + ">" + esc(o) + "</option>"; }).join("") + "</select>"; };
    h += '<div class="tw" tabindex="0" role="region" aria-label="Clasificación de activos"><table class="wide clstable"><thead><tr><th class="l" scope="col">Activo</th><th scope="col">Peso</th>' + CLS_FIELDS.map(function (x) { return '<th class="l" scope="col">' + x[1] + "</th>"; }).join("") + "</tr></thead><tbody>" +
      ids.map(function (id) { var p = held[id], kids = E.mergedGroup(st.assets, id).filter(function (k) { return k !== id; }); return '<tr><td class="l"><span class="tk">' + esc(id) + '</span><span class="sub">' + esc((st.assets[id].name || "") + (kids.length ? " · incluye " + kids.join(", ") : "")) + '</span></td><td class="num">' + (p && isNum(p.weight) ? fPct(p.weight, 1).replace("+", "") : '<span class="dim">—</span>') + "</td>" + CLS_FIELDS.map(function (x) { return '<td class="l">' + sel(id, x[0]) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
    return h + "</details>";
  }
  function clsSave() {
    var st = store.state, dr = S.ui.clsDraft || {}, ids = Object.keys(dr), p = Promise.resolve(), n = 0;
    S.busy = true; render();
    ids.forEach(function (id) {
      var a = st.assets[id]; if (!a) return;
      var upd = Object.assign({}, a, { id: id });
      Object.keys(dr[id]).forEach(function (f) { upd[f] = dr[id][f] || undefined; });
      if (upd.block) upd.block = E.normBlock(upd.block);
      p = p.then(function () { return store.saveAsset(upd); }).then(function () { n++; });
    });
    p.then(function () { S.busy = false; S.ui.clsDraft = {}; S.ui.clsMsg = { txt: n + " activo" + (n !== 1 ? "s" : "") + " guardado" + (n !== 1 ? "s" : "") + "." }; toast("Clasificación guardada"); render(); })
      .catch(function (e) { S.busy = false; toast("No se pudo guardar: " + errMsg(e), true); render(); });
  }
  // Excel de clasificación: columnas Ticker y, si están, Bloque final/Bloque, Categoría final/Categoría, Región, Sector
  var CLS_BLOCK_MAP = { "desarrolladas": "Acciones-Desarrolladas", "acciones-desarrolladas": "Acciones-Desarrolladas", "em-argentina": "Acciones-EM", "em global (ex argentina)": "Acciones-EM", "em global": "Acciones-EM", "acciones-em": "Acciones-EM", "acciones-em-argentina": "Acciones-EM", "em": "Acciones-EM", "bonos": "Bonos", "oro": "Oro / activos reales", "oro / activos reales": "Oro / activos reales", "cash": "Cash" };
  function clsFromRows(rows) {
    var st = store.state, low = function (s) { return String(s == null ? "" : s).trim().toLowerCase(); };
    var hi = -1; for (var i = 0; i < Math.min(rows.length, 15); i++) { if ((rows[i] || []).some(function (c) { return low(c) === "ticker"; })) { hi = i; break; } }
    if (hi < 0) return { err: "No encontré una columna “Ticker” en el archivo." };
    var hd = rows[hi].map(low), col = function (names) { for (var j = 0; j < names.length; j++) { var k = hd.indexOf(names[j]); if (k >= 0) return k; } return -1; };
    var cT = hd.indexOf("ticker"), cB = col(["bloque final", "bloque"]), cC = col(["categoría final", "categoria final", "categoría", "categoria", "categoría lynch"]), cR = col(["región", "region"]), cS = col(["sector", "tema o sector"]);
    var dr = {}, unknown = [], n = 0;
    rows.slice(hi + 1).forEach(function (r) {
      var t = String(r[cT] == null ? "" : r[cT]).trim().toUpperCase(); if (!t || t === "TOTAL") return;
      var id = st.assets[t] ? t : null; if (!id) { if (/^[A-Z0-9.]{1,10}$/.test(t)) unknown.push(t); return; }
      id = E.canonId(st.assets, id);
      var a = st.assets[id], ch = {}, bRaw = cB >= 0 ? low(r[cB]) : "", cat = cC >= 0 ? String(r[cC] == null ? "" : r[cC]).trim() : "";
      if (cat === "Oro") bRaw = "oro"; if (cat === "Bonos") bRaw = "bonos";
      var block = CLS_BLOCK_MAP[bRaw] || (bRaw === "—" || bRaw === "-" ? (cat === "Oro" ? "Oro / activos reales" : cat === "Bonos" ? "Bonos" : "") : "");
      var lynch = LYNCH.indexOf(cat) >= 0 ? cat : "";
      if (block === "Bonos" || block === "Oro / activos reales") lynch = "";
      var geo = cR >= 0 ? String(r[cR] == null ? "" : r[cR]).trim() : "";
      if (!geo && bRaw === "em-argentina") geo = "Argentina";
      var sector = cS >= 0 ? String(r[cS] == null ? "" : r[cS]).trim() : "";
      var put = function (f, v) { if (v && v !== (f === "block" ? E.normBlock(a[f]) : a[f])) ch[f] = v; };
      put("block", block); if (block) { if ((a.lynch || "") !== lynch && (lynch || block === "Bonos" || block === "Oro / activos reales")) ch.lynch = lynch; } else put("lynch", lynch);
      put("geo", geo); put("sector", sector);
      if (Object.keys(ch).length) { dr[id] = Object.assign(dr[id] || {}, ch); n++; }
    });
    return { draft: dr, n: n, unknown: unknown };
  }
  function clsImport(file) {
    if (!file) return;
    if (typeof XLSX === "undefined") { toast("No se pudo cargar el lector de Excel. Recargá la página.", true); return; }
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var wb = XLSX.read(new Uint8Array(rd.result), { type: "array" }), name = wb.SheetNames.indexOf("Clasificación") >= 0 ? "Clasificación" : wb.SheetNames[0];
        var rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: "" }), r = clsFromRows(rows);
        if (r.err) { S.ui.clsMsg = { txt: r.err, err: true }; render(); return; }
        S.ui.clsDraft = Object.assign(S.ui.clsDraft || {}, r.draft); S.ui.clsOpen = true;
        S.ui.clsMsg = { txt: (r.n ? r.n + " activo" + (r.n > 1 ? "s" : "") + " con cambios desde el Excel: revisalos (quedan marcados) y tocá “Guardar cambios”." : "El Excel no trae cambios respecto de lo que ya está guardado.") + (r.unknown.length ? " No están en tu catálogo: " + r.unknown.join(", ") + "." : ""), err: !r.n };
        render();
      } catch (e) { S.ui.clsMsg = { txt: "No se pudo leer el archivo: " + errMsg(e), err: true }; render(); }
    };
    rd.readAsArrayBuffer(file);
  }

  /* ================= FICHA DE ACTIVO ================= */
  function openAsset(id) { S.ui.assetId = id; setView("activo"); }
  function isBond(a) { return a && ["bono", "on", "letra"].indexOf(a.type) >= 0; }
  function vActivo() {
    var st = store.state, id = S.ui.assetId, a = st.assets[id], c = S.calc;
    if (!id || !a) return ph("Activo", "") + '<div class="empty"><h2>No se encontró el activo</h2><p>Volvé a Cartera o a Activos y elegilo de nuevo.</p><div><button type="button" class="btn" data-nav="cartera">Ir a Cartera</button></div></div>';
    var s = c.byAsset[id] || null, held = s && s.qty > 1e-9, ccy = a.priceCurrency || "ARS";
    var pr = E.priceAt(st.prices[id], today());
    var acts = (held ? '<button type="button" class="btn sec" data-act="new-op-asset" data-id="' + esc(id) + '" data-type="sell">Vender</button>' : "") +
      '<button type="button" class="btn sec" data-act="new-op-asset" data-id="' + esc(id) + '" data-type="buy">Comprar</button>' +
      '<button type="button" class="btn ghost" data-act="edit-asset" data-id="' + esc(id) + '">Editar activo</button>';
    var h = '<p style="margin:0 0 6px"><button type="button" class="btn ghost small" data-act="back">← Volver</button></p>';
    h += ph(esc(id) + " " + typeTag(a), esc(a.name || "") + (a.lynch ? " · " + esc(a.lynch) : "") + (a.block ? " · " + esc(E.normBlock(a.block) === E.EM_BLOCK ? E.emSubOf(a) : a.block) : "") + (a.geo ? " · " + esc(a.geo) : "") + (a.sector ? " · " + esc(a.sector) : ""), acts);
    if (!s) return h + '<div class="empty"><h2>Sin operaciones todavía</h2><p>Cargá una compra o un saldo inicial de ' + esc(id) + ".</p></div>";
    var pct = s.investedUSD > 0 ? s.totalUSD / s.investedUSD : null;
    h += '<div class="ribbon">' +
      kpi(held ? "Valor actual" : "Posición cerrada", held ? fUSD(s.valueUSD) : fDate(s.closedDate), "", held ? fQty(s.qty) + (isBond(a) ? " nominales" : "") + (pr ? " × " + fMoney(pr.p, ccy) + " (" + fDateS(pr.date) + ")" : " · sin precio") : "Vendida por completo", "teal") +
      kpi("Resultado total", fUSD(s.totalUSD, { sign: true }), cls(s.totalUSD), (isNum(pct) ? fPct(pct) + " sobre lo invertido · " : "") + "incluye rentas", "violet") +
      kpi(held ? "No realizado" : "Realizado", held ? fUSD(s.unrealizedUSD, { sign: true }) : fUSD(s.realizedUSD, { sign: true }), cls(held ? s.unrealizedUSD : s.realizedUSD), held ? "Realizado " + fUSD(s.realizedUSD, { sign: true }) + " · rentas " + fUSD(s.incomeUSD) : "Rentas " + fUSD(s.incomeUSD), "amber") +
      kpi("Tu rendimiento anual", s.daysHeld > 30 && isNum(s.xirr) ? fPct(s.xirr) : "—", cls(s.xirr), (s.daysHeld != null ? "TIR de tus flujos · " + s.daysHeld + " días desde " + fDate(s.firstDate) : "") + simpleAnnualTxt(id, s), "green") + "</div>";
    // variaciones del precio (CEDEARs: activo de origen en US$); cada recuadro elige el período del gráfico
    var V = E.variations(st, [id], today()).rows[0], vs = E.viewSeries(st, id), ar = assetRangeOf(id);
    var pts = Object.keys(vs.series).sort().map(function (d) { return { date: d, v: vs.series[d].p }; });
    if (pts.length) {
      var allPct = pts.length >= 2 ? pts[pts.length - 1].v / pts[0].v - 1 : null;
      h += '<div class="sec-title"><h2>Variación del precio</h2><small>' + esc(V.label) + "</small></div>" +
        '<div class="vc-chips vc-btns" role="group" aria-label="Período del gráfico">' + E.REF_KEYS.map(function (k) { var x = V.v[k]; return '<button type="button" class="vc-chip" data-act="asset-range" data-v="' + k + '" aria-pressed="' + (ar.key === k) + '"' + (isNum(x.pct) ? "" : ' title="' + esc(x.reason || "") + '"') + "><small>" + E.REF_LABEL[k] + "</small>" + (isNum(x.pct) ? '<span class="heat" style="' + heatStyle(x.pct) + '">' + fPct(x.pct) + "</span>" : '<span class="heat na">—</span>') + "</button>"; }).join("") +
        '<button type="button" class="vc-chip" data-act="asset-range" data-v="all" aria-pressed="' + (ar.key === "all") + '"><small>Todo</small>' + (isNum(allPct) ? '<span class="heat" style="' + heatStyle(allPct) + '">' + fPct(allPct) + "</span>" : '<span class="heat na">—</span>') + "</button></div>";
    }
    if (pts.length >= 2) {
      var marks = st.ops.filter(function (o) { return inGroup(id)(o) && (o.type === "buy" || o.type === "sell" || o.type === "opening") && o.date >= pts[0].date; }).map(function (o) {
        var u = E.opViewPrice(st, Object.assign({}, o, { assetId: id, price: o.price / E.mergeFactor(st.assets, o.assetId) })); return isNum(u) ? { date: o.date, v: u, sell: o.type === "sell", info: opMarkInfo(o) } : null;
      }).filter(Boolean);
      var cmp = assetCmp(), unit = isBond(a) ? "100 nominales" : "unidad";
      var ttl = vs.kind === "origen" ? "Precio de " + esc(vs.sym) + " en EE.UU. (US$)" : vs.kind === "calc" ? "Precio de " + esc(vs.sym) + " en US$ (calculado)" : vs.kind === "usd" ? "Precio en US$" : "Precio en dólar MEP";
      h += '<div class="sec-title"><h2>' + ttl + '</h2><div class="chips" role="group" aria-label="Comparar con"><button type="button" class="chip" data-act="asset-cmp" data-v="spy" aria-pressed="' + !!cmp.spy + '">S&amp;P 500</button><button type="button" class="chip" data-act="asset-cmp" data-v="ips" aria-pressed="' + !!cmp.ips + '">Benchmark IPS</button></div></div>' +
        '<div class="chartbox">' + assetChart(id, pts, marks, { unit: unit, cmp: cmp, sym: vs.kind === "origen" || vs.kind === "calc" ? vs.sym : id }) + "</div>" +
        (vs.kind === "origen" ? '<p class="note">Precio de ' + esc(vs.sym) + " en la bolsa de EE.UU. (Yahoo Finance, ajustado por splits), para compararlo con cualquier gráfico del activo. El valor y tu resultado salen del precio del CEDEAR en pesos al dólar MEP, así que pueden moverse distinto por la brecha entre MEP y CCL.</p>"
          : vs.kind === "calc" ? '<p class="note">No hay precio de ' + esc(vs.sym) + " en EE.UU. en el paquete de precios: se calcula con el CEDEAR × ratio (" + esc(a.ratio) + ") ÷ dólar CCL de cada día.</p>" : "");
    }
    // por broker
    if (held) {
      h += '<div class="sec-title"><h2>Por broker</h2></div><div class="tw" tabindex="0"><table><thead><tr><th class="l" scope="col">Broker</th><th scope="col">Cantidad</th>' + (isBond(a) ? '<th scope="col">Capital residual</th>' : "") + '<th scope="col">PPP (US$)</th><th scope="col">Costo</th></tr></thead><tbody>' +
        s.brokers.map(function (b) { return '<tr><td class="l"><span class="tag">' + esc(b.broker) + '</span></td><td class="num">' + fQty(b.qty) + "</td>" + (isBond(a) ? '<td class="num">' + fQty(b.prin) + "</td>" : "") + '<td class="num">' + fUSD(b.ppcUSD, { dec: 4 }) + '</td><td class="num">' + fUSD(b.costUSD) + "</td></tr>"; }).join("") +
        '</tbody></table></div><p class="note">PPP en pesos: ' + (s.ppcARS ? fARS(s.ppcARS) : "—") + ". El resultado de cada venta se calcula con el PPP del broker donde vendés.</p>";
    }
    // renta fija
    if (isBond(a)) h += bondSection(a, s);
    h += fichaAnalysis(id, a);
    // control del precio
    if (pr) h += '<div class="sec-title"><h2>Último precio</h2></div><div class="panel" style="font-size:14px">' + fMoney(pr.p, ccy) + " · " + fDate(pr.date) + (pr.src ? " · " + esc(pr.src) : "") + (pr.url ? ' · <a href="' + esc(pr.url) + '" target="_blank" rel="noopener">ver fuente</a>' : "") + '<div style="margin-top:6px">' + priceStatus(id, pr) + "</div></div>";
    // operaciones
    var ops = E.sortOps(st.ops.filter(inGroup(id))).reverse();
    h += '<div class="sec-title"><h2>Operaciones</h2><small>' + ops.length + "</small></div>" + opListHtml(ops);
    if (a.note) h += '<p class="note">Nota: ' + esc(a.note) + "</p>";
    return h;
  }

  // Detalle de una compra o venta para el gráfico: cantidad, precio de la operación, total (y en US$) y broker.
  function opMarkInfo(o) {
    var oa = store.state.assets[o.assetId] || {}, q = Number(o.qty) || 0, ccy = o.currency || "ARS";
    var unitTxt = isBond(oa) ? "VN" : oa.type === "cedear" || oa.type === "cedear_etf" ? (/\.E$/.test(o.assetId) ? "acciones" : "CEDEARs") : "acciones";
    var total = q * (Number(o.price) || 0) * (isBond(oa) ? 0.01 : 1), fx = { mep: Number(o.fxMep) || null, ccl: Number(o.fxCcl) || null };
    if (!fx.mep) { var f = E.fxAt(store.state.fx, o.date); if (f) { fx.mep = f.mep; fx.ccl = fx.ccl || f.ccl; } }
    var usd = E.toUSD(total, ccy, fx);
    return { kind: o.type === "sell" ? "Venta" : o.type === "opening" ? "Saldo inicial" : "Compra", qty: fNum(q, q % 1 ? 2 : 0) + " " + unitTxt + (o.assetId !== S.ui.assetId ? " de " + o.assetId : ""),
      price: fMoney(Number(o.price), ccy) + (isBond(oa) ? " por 100 VN" : " c/u"), total: fMoney(total, ccy) + (ccy !== "USD_MEP" && isNum(usd) ? " (" + fUSD(usd, { dec: 0 }) + ")" : ""), broker: o.broker || "" };
  }
  function markTxt(m) { var i = m.info; return i ? i.kind + " " + fDate(m.date) + ": " + i.qty + " a " + i.price + " · total " + i.total + (i.broker ? " · " + i.broker : "") : (m.sell ? "Venta" : "Compra") + " " + fDate(m.date); }
  // Período y comparación del gráfico del activo: recuadros de variación (1S…1A, Todo), minimapa (personalizado) y S&P 500 / benchmark.
  // Rendimiento "como Balanz": (valor − costo) ÷ costo, anualizado en forma simple con los días promedio de tenencia.
  function simpleAnnualTxt(id, s) {
    if (!s || !(s.qty > 1e-9)) return "";
    var hd = E.holdingDays(store.state, id, today()), sa = hd ? E.simpleAnnual(s.valueUSD, s.costUSD, hd.days) : null;
    return sa ? '<span class="ks2">Simple, como Balanz: <b class="' + cls(sa.tna) + '">' + fPct(sa.tna) + "</b> (" + fPct(sa.ret) + " en " + Math.round(sa.days) + " días promedio de tenencia)</span>" : "";
  }
  function assetRangeOf(id) { var r = S.ui.assetRange; return r && r.id === id ? r : { id: id, key: SAVED.assetKey || "all" }; }
  function assetCmp() { return S.ui.assetCmp || (S.ui.assetCmp = Object.assign({ spy: false, ips: false }, SAVED.assetCmp || {})); }
  function benchIdx(t, d) { var r = E.priceAt((store.state.bench || {})[t], d); return r && E.daysBetween(r.date, d) <= 7 ? r.p : null; }
  function assetChart(id, pts, marks, o) {
    var ar = assetRangeOf(id), t = today(), from = null, to = t;
    if (ar.key === "custom") { from = ar.from; to = ar.to; } else if (ar.key !== "all") from = E.refDates(t)[ar.key];
    var view = from ? pts.filter(function (p) { return p.date >= from && p.date <= to; }) : pts;
    if (from) { var prev = pts.filter(function (p) { return p.date < from; }).slice(-1); if (prev.length && (!view.length || view[0].date > from)) view = prev.concat(view); }
    if (view.length < 2) view = pts.slice(-2);
    var d0 = view[0].date, dN = view[view.length - 1].date;
    var mk = marks.filter(function (m) { return m.date >= d0 && m.date <= dN; });
    var pct = !!(o.cmp.spy || o.cmp.ips), v0 = view[0].v, data = view, series, fmtY, fmtTip;
    if (pct) {
      var s0 = benchIdx("SPY", d0), b0 = {}; E.IPS_BENCH.forEach(function (x) { b0[x[0]] = benchIdx(x[0], d0); });
      data = view.map(function (p) {
        var r = { date: p.date, v: p.v / v0 - 1 };
        if (o.cmp.spy) { var sp = benchIdx("SPY", p.date); r.spy = s0 && sp ? sp / s0 - 1 : null; }
        if (o.cmp.ips) { var ok = true, acc = 0; E.IPS_BENCH.forEach(function (x) { var q = benchIdx(x[0], p.date); if (!q || !b0[x[0]]) ok = false; else acc += x[1] * q / b0[x[0]]; }); r.ips = ok ? acc - 1 : null; }
        return r;
      });
      mk = mk.map(function (m) { return { date: m.date, v: m.v / v0 - 1, sell: m.sell }; });
      series = [{ k: "v", label: o.sym, color: "var(--line-port)", width: 2.2 }];
      if (o.cmp.spy) series.push({ k: "spy", label: "S&P 500", color: "var(--line-spy)", dash: "7 4" });
      if (o.cmp.ips) series.push({ k: "ips", label: "Benchmark IPS", color: "var(--line-ips)", dash: "2 4" });
      fmtY = function (v) { return fPct(v, Math.abs(v) < 0.1 ? 1 : 0); }; fmtTip = function (v) { return fPct(v); };
    } else {
      var dec = view[view.length - 1].v < 10 ? 2 : 0;
      series = [{ k: "v", label: "Precio ese día", color: "var(--line-port)", width: 2 }];
      // niveles de la tesis (piso de compra y techo de venta) en línea punteada
      var th = E.activeTheses(store.state.theses || {})[id], lvl = [];
      if (th && th.levels) {
        [["buy", th.levels.buy || []], ["sell", th.levels.sell || []]].forEach(function (pr) {
          pr[1].forEach(function (l, i) {
            var path = l ? E.levelPath(store.state, id, l, pr[0], d0, dN, { minRel: minRelPct(), thesisDate: th.date }) : [];
            if (!path.length) return;
            var k = (pr[0] === "buy" ? "lb" : "ls") + i, nm = pr[0] === "buy" ? "Compra (tesis)" : l.kind === "parcial" ? "Venta parcial (tesis)" : l.kind === "alerta" ? "Alerta (tesis)" : "Venta (tesis)";
            lvl.push({ k: k, path: path, label: nm, color: pr[0] === "buy" ? "var(--up)" : "var(--dn)" });
          });
        });
      }
      if (lvl.length) {
        data = view.map(function (pt) { return Object.assign({}, pt); });
        lvl.forEach(function (L) {
          var j = 0, ps = L.path;
          data.forEach(function (pt) { while (j + 1 < ps.length && ps[j + 1].date <= pt.date) j++; if (ps[0].date <= pt.date) pt[L.k] = ps[j].p; });
          series.push({ k: L.k, label: L.label, color: L.color, dash: "6 5", width: 1.6, end: false });
        });
      }
      fmtY = function (v) { return nf(v, dec); }; fmtTip = function (v) { return fUSD(v, { dec: Math.abs(v) < 10 ? 4 : 2 }); };
    }
    var last = data[data.length - 1], lg = '<div class="legend"><span><i style="background:var(--line-port)"></i>' + (pct ? esc(o.sym) + " · <b>" + fPct(last.v) + "</b>" : "Precio por " + o.unit + " · <b>" + fUSD(view[view.length - 1].v, { dec: Math.abs(view[view.length - 1].v) < 10 ? 4 : 2 }) + "</b>") + "</span>" +
      (pct && o.cmp.spy ? '<span><i class="dash" style="border-color:var(--line-spy)"></i>S&amp;P 500 · <b>' + (isNum(last.spy) ? fPct(last.spy) : "—") + "</b></span>" : "") +
      (pct && o.cmp.ips ? '<span><i class="dot" style="border-color:var(--line-ips)"></i>Benchmark IPS · <b>' + (isNum(last.ips) ? fPct(last.ips) : "—") + "</b></span>" : "") +
      (!pct && series.length > 1 ? series.slice(1).map(function (x) { return '<span><i class="dash" style="border-color:' + x.color + '"></i>' + esc(x.label) + " · <b>" + (isNum(last[x.k]) ? fUSD(last[x.k], { dec: Math.abs(last[x.k]) < 10 ? 4 : 2 }) : "—") + "</b></span>"; }).join("") : "") +
      (mk.length ? '<span><i style="background:var(--up);height:8px;width:8px;border-radius:50%"></i>Compra</span><span><i style="background:var(--dn);height:8px;width:8px;border-radius:50%"></i>Venta</span>' : "") + "</div>";
    return lg + tChart({ id: "asset", pts: data, h: 240, series: series, dots: !pct && data.length <= 90, marks: mk, zeroLine: pct, aria: pct ? "Variación del precio de " + o.sym + (o.cmp.spy ? " y del S&P 500" : "") + (o.cmp.ips ? " y del benchmark del IPS" : "") : "Precio de " + o.sym,
        fmtY: fmtY, fmtTip: fmtTip, full: pts.length > 20 ? pts : null, from: d0, to: dN, brush: true, onRange: function (f, tt) { S.ui.assetRange = { id: id, key: "custom", from: f, to: tt }; render(); } }) +
      (pct ? '<p class="note">En % desde el ' + fDate(d0) + ". S&amp;P 500 con dividendos reinvertidos; benchmark del IPS: 55% ACWI, 35% AGG y 10% oro desde el inicio del período.</p>" : "");
  }

  function opListHtml(list) {
    if (!list.length) return '<p class="dim">Sin operaciones.</p>';
    var errs = errorsByOp();
    return '<ul class="oplist">' + list.map(function (o) {
      var d = describeOp(o), conf = S.ui.confirmDel === o.id;
      return '<li class="op' + (errs[o.id] ? " has-err" : "") + '" data-op="' + esc(o.id) + '"><span class="d">' + fDate(o.date) + '</span><span class="typecell"><span class="tag ' + OPT[o.type].tag + '">' + OPT[o.type].label + "</span></span>" +
        '<span class="what"><b>' + esc(d.title) + '</b><span class="sub">' + esc(d.sub) + "</span></span>" +
        '<span class="amt">' + (d.native != null ? fMoney(d.native, d.nccy, { dec: 2 }) : "") + (d.usd != null && o.currency !== "USD_MEP" ? "<small>≈ " + fUSD(d.usd) + "</small>" : "") + "</span>" +
        '<span class="acts"><button type="button" class="icon-btn" data-act="edit-op" data-id="' + esc(o.id) + '" aria-label="Editar">' + ICON.edit + '</button><button type="button" class="icon-btn" data-act="ask-del-op" data-id="' + esc(o.id) + '" aria-label="Borrar">' + ICON.del + "</button></span>" +
        (errs[o.id] ? '<span class="operr">' + esc(errs[o.id]) + "</span>" : "") +
        (conf ? '<div class="confirm"><span>¿Borrar esta operación? Queda registrada en el historial de cambios.</span><button type="button" class="btn danger small" data-act="del-op" data-id="' + esc(o.id) + '">Borrar</button><button type="button" class="btn sec small" data-act="cancel-del">Cancelar</button></div>' : "") + "</li>";
    }).join("") + "</ul>";
  }

  /* ================= RENTA FIJA ================= */
  function bondSection(a, s) {
    var fl = E.bondFlows(a), t = today(), ccy = a.priceCurrency || "USD_MEP";
    var h = '<div class="sec-title"><h2>Flujo de fondos</h2><button type="button" class="btn sec small" data-act="flows" data-id="' + esc(a.id) + '">' + (fl.length ? "Editar flujo" : "Cargar flujo") + "</button></div>";
    if (!fl.length) return h + '<div class="alert"><div><b>Sin flujo de fondos cargado</b><p>Pegá la tabla de pagos que muestra tu broker o bonistas.com (fecha, renta y amortización por cada 100 nominales). Con eso la app calcula la TIR, los próximos cobros y avisa si te falta registrar alguno.</p></div><button type="button" class="btn small" data-act="flows" data-id="' + esc(a.id) + '">Cargar flujo</button></div>';
    var pr = E.priceAt(store.state.prices[a.id], t), y = pr ? E.bondYield(a, pr.p, pr.date) : null;
    var fut = fl.filter(function (f) { return f.date > t; }), qty = s ? s.qty : 0;
    h += '<div class="cmp">' + kpi("TIR al precio actual", isNum(y) ? fPct(y, 2) : "—", "", pr ? "Precio " + fMoney(pr.p, ccy) + " del " + fDate(pr.date) : "Sin precio", "violet") +
      kpi("Vencimiento", fDate(E.maturity(a)), "", fut.length + " pagos pendientes", "sky") +
      kpi("Capital residual", fNum(E.residualFactor(a, t) * 100, 2) + "%", "", "por cada 100 nominales originales", "amber") + "</div>";
    if (fut.length) {
      h += '<div class="tw" tabindex="0"><table><thead><tr><th scope="col">Fecha</th><th scope="col">Renta c/100</th><th scope="col">Amortización c/100</th><th scope="col">Cobrás' + (qty ? " (" + fQty(qty) + " VN)" : "") + "</th></tr></thead><tbody>" +
        fut.slice(0, 12).map(function (f) { return '<tr><td class="num">' + fDate(f.date) + '</td><td class="num">' + fNum(f.int, 4, 4) + '</td><td class="num">' + fNum(f.amo, 4, 4) + '</td><td class="num">' + (qty ? fMoney(qty * (f.int + f.amo) / 100, ccy) : "—") + "</td></tr>"; }).join("") +
        "</tbody></table></div>" + (fut.length > 12 ? '<p class="note">Y ' + (fut.length - 12) + " pagos más hasta el vencimiento.</p>" : "");
    }
    return h + '<p class="note">La TIR se calcula con el último precio contra los pagos futuros cargados. Es aproximada: no descuenta intereses corridos ni impuestos.</p>';
  }

  function vRentaFija() {
    var st = store.state, c = S.calc, t = today();
    var bonds = c.positions.filter(function (p) { return isBond(p.asset); });
    var h = ph("Renta fija", "Tus bonos y obligaciones negociables: rendimiento, próximos cobros y cobros sin registrar.");
    if (!bonds.length) return h + '<div class="empty"><h2>No tenés bonos cargados</h2><p>Cuando cargues bonos u ON (tipo "Bono", "ON" o "Letra" en el catálogo), acá vas a ver su TIR, el calendario de cobros y los cupones que te falte registrar.</p></div>';
    var miss = E.missingCollections(st, t, 400);
    if (miss.length) {
      h += '<ul class="alerts" style="margin-bottom:16px">' + miss.map(function (m) {
        return '<li class="alert"><div><b>¿Cobraste el pago de ' + esc(m.assetId) + " del " + fDate(m.date) + " en " + esc(m.broker) + "?</b><p>Según el flujo cargado, con " + fQty(m.qty) + " nominales correspondían " + fMoney(m.int, m.currency) + " de renta" + (m.amo ? " y " + fMoney(m.amo, m.currency) + " de amortización" : "") + ". Cargalo para que el resultado sea correcto.</p></div>" +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-left:auto">' + (m.int > 0 ? '<button type="button" class="btn small" data-act="reg-pay" data-kind="coupon" data-id="' + esc(m.assetId) + '" data-date="' + m.date + '" data-broker="' + esc(m.broker) + '" data-amount="' + m.int + '" data-ccy="' + m.currency + '">Registrar renta</button>' : "") +
          (m.amo > 0 ? '<button type="button" class="btn sec small" data-act="reg-pay" data-kind="amortization" data-id="' + esc(m.assetId) + '" data-date="' + m.date + '" data-broker="' + esc(m.broker) + '" data-amount="' + m.amo + '" data-ccy="' + m.currency + '">Registrar amortización</button>' : "") + "</div></li>";
      }).join("") + "</ul>";
    }
    h += '<div class="tw" tabindex="0"><table class="wide"><thead><tr><th scope="col">Bono</th><th scope="col">Nominales</th><th scope="col">Precio</th><th scope="col">Valor</th><th scope="col">TIR</th><th scope="col">Vencimiento</th><th scope="col">Próximo pago</th></tr></thead><tbody>';
    bonds.forEach(function (p) {
      var a = p.asset, fl = E.bondFlows(a), pr = p.price, y = pr && fl.length ? E.bondYield(a, pr.p, pr.date) : null;
      var nx = fl.filter(function (f) { return f.date > t; })[0];
      h += '<tr class="row" data-act="open-asset" data-id="' + esc(p.assetId) + '"><td><span class="tk">' + esc(p.assetId) + "</span> " + typeTag(a) + '<span class="sub">' + esc(a.name || "") + "</span></td>" +
        '<td class="num">' + fQty(p.qty) + '</td><td class="num">' + (pr ? fMoney(pr.p, a.priceCurrency || "USD_MEP") : "—") + '</td><td class="num">' + fUSD(p.valueUSD) + "</td>" +
        '<td class="num">' + (fl.length ? (isNum(y) ? fPct(y, 2) : "—") : '<span class="pill warn">Falta flujo</span>') + '</td><td class="num">' + fDate(E.maturity(a)) + "</td>" +
        '<td class="num">' + (nx ? fDate(nx.date) + '<span class="age">' + fMoney(p.qty * (nx.int + nx.amo) / 100, a.priceCurrency || "USD_MEP") + "</span>" : "—") + "</td></tr>";
    });
    h += "</tbody></table></div>";
    var exp = E.expectedPayments(st, t, E.addMonths(t, 12));
    h += '<div class="sec-title"><h2>Cobros de los próximos 12 meses</h2><small>según los flujos cargados y tu tenencia actual</small></div>';
    if (!exp.length) h += '<p class="dim">No hay pagos en los próximos 12 meses, o faltan cargar los flujos de fondos.</p>';
    else {
      var tot = {}; exp.forEach(function (e) { tot[e.currency] = (tot[e.currency] || 0) + e.total; });
      h += '<div class="tw" tabindex="0"><table><thead><tr><th scope="col">Fecha</th><th class="l" scope="col">Bono</th><th class="l" scope="col">Broker</th><th scope="col">Renta</th><th scope="col">Amortización</th><th scope="col">Total</th></tr></thead><tbody>' +
        exp.map(function (e) { return '<tr><td class="num">' + fDate(e.date) + '</td><td class="l"><span class="tk">' + esc(e.assetId) + '</span></td><td class="l"><span class="tag">' + esc(e.broker) + '</span></td><td class="num">' + fMoney(e.int, e.currency) + '</td><td class="num">' + fMoney(e.amo, e.currency) + '</td><td class="num"><b>' + fMoney(e.total, e.currency) + "</b></td></tr>"; }).join("") +
        Object.keys(tot).map(function (k) { return '<tr class="total"><td>Total</td><td></td><td></td><td></td><td></td><td class="num">' + fMoney(tot[k], k) + "</td></tr>"; }).join("") + "</tbody></table></div>";
    }
    return h;
  }

  /* --- editor de flujo de fondos --- */
  function openFlowsForm(id) {
    var a = store.state.assets[id];
    var txt = E.bondFlows(a).map(function (f) { return fDate(f.date) + "\t" + nf(f.int, 0, 6) + "\t" + nf(f.amo, 0, 6); }).join("\n");
    S.form = { kind: "flows", id: id, text: txt ? "Fecha\tRenta\tAmortización\n" + txt : "", order: "" };
    drawFlowsForm();
  }
  function drawFlowsForm() {
    var f = S.form, parsed = Importer.parseFlows(f.text, f.order || undefined);
    var h = '<div class="scrim" data-act="scrim"><div class="drawer" role="dialog" aria-modal="true" aria-labelledby="fl-title"><header role="none"><h2 id="fl-title">Flujo de fondos de ' + esc(f.id) + '</h2><button type="button" class="icon-btn" data-act="close-form" aria-label="Cerrar">' + ICON.close + "</button></header>" +
      '<div class="body"><p class="dim" style="margin:0;font-size:13.5px">Copiá la tabla de pagos de tu broker o de bonistas.com y pegala acá: una fila por pago, con fecha, renta y amortización <b>por cada 100 de valor nominal original</b>. La columna de total se ignora.</p>' +
      '<div class="field"><label for="fl-text">Tabla de pagos</label><textarea id="fl-text" rows="9" style="font-family:var(--f-num);font-size:13px" placeholder="Fecha\tRenta\tAmortización\n09/01/2027\t2,00\t0,00\n09/07/2027\t2,00\t4,00">' + esc(f.text) + "</textarea></div>" +
      '<div class="field" style="max-width:240px"><label for="fl-order">Formato de fecha</label><select id="fl-order"><option value="">Detectar</option><option value="dmy"' + (f.order === "dmy" ? " selected" : "") + '>día/mes/año</option><option value="mdy"' + (f.order === "mdy" ? " selected" : "") + ">mes/día/año</option></select></div>";
    if (parsed.flows.length) {
      h += '<div class="preview"><span class="dim">Vista previa: ' + parsed.flows.length + " pagos · suma de amortizaciones " + fNum(parsed.sumAmo, 2) + "</span>" +
        '<div class="tw" tabindex="0" style="max-height:220px;overflow:auto"><table><thead><tr><th scope="col">Fecha</th><th scope="col">Renta</th><th scope="col">Amortización</th></tr></thead><tbody>' +
        parsed.flows.map(function (x) { return '<tr><td class="num">' + fDate(x.date) + '</td><td class="num">' + fNum(x.int, 4) + '</td><td class="num">' + fNum(x.amo, 4) + "</td></tr>"; }).join("") + "</tbody></table></div></div>";
    }
    if (parsed.warnings.length) h += '<div class="formerr" style="background:var(--warn-bg);color:var(--warn)">' + parsed.warnings.map(esc).join("<br>") + "</div>";
    h += '</div><footer><button type="button" class="btn ghost" style="margin-right:auto;color:var(--dn)" data-act="flows-clear">Borrar flujo</button><button type="button" class="btn" data-act="flows-save"' + (parsed.flows.length ? "" : " disabled") + ">Guardar " + parsed.flows.length + " pagos</button></footer></div></div>";
    var ov = $("#overlay"), act = document.activeElement && document.activeElement.id, pos = act === "fl-text" ? document.activeElement.selectionStart : null;
    ov.innerHTML = h;
    if (act && document.getElementById(act)) { var el = document.getElementById(act); el.focus(); if (pos != null) try { el.setSelectionRange(pos, pos); } catch (e) { /* */ } }
  }
  function saveFlows(clear) {
    var f = S.form, a = Object.assign({}, store.state.assets[f.id]);
    a.flows = clear ? [] : Importer.parseFlows(f.text, f.order || undefined).flows;
    store.saveAsset(a).then(function () { toast(clear ? "Flujo borrado" : "Flujo de fondos guardado"); closeForm(); }).catch(function (e) { toast(errMsg(e), true); });
  }

  /* ================= IMPORTAR ================= */
  var IMP_FIELDS = [["date", "Fecha"], ["type", "Tipo de operación"], ["ticker", "Activo (ticker)"], ["desc", "Nombre / descripción"], ["qty", "Cantidad"], ["price", "Precio"], ["amount", "Importe"], ["fees", "Comisión"], ["tax", "Otros gastos (IVA, derechos)"], ["currency", "Moneda"], ["note", "Nota"]];
  function impReset(mode) { S.imp = { mode: mode || (S.imp && S.imp.mode) || "file", source: "file", broker: (store.state.settings.brokers || [])[0] || "", fileName: "", rows: null, header: 0, map: {}, typeMap: {}, order: "dmy", defCcy: "ARS", include: {}, newAssets: {}, sym: {}, feeMode: "ars", busy: false, progress: null, fxJob: null, aiKind: "ops", aiDate: today(), aiFiles: [], aiBusy: false, aiStatus: "", aiWarnings: [] }; }
  function vImportar() {
    if (!S.imp) impReset();
    var I = S.imp, h = '<p style="margin:0 0 6px"><button type="button" class="btn ghost small" data-nav="operaciones">← Operaciones</button></p>';
    h += ph("Importar", "Subí el extracto de tu broker (Excel o CSV) o una captura o PDF para que la lea la IA. Te muestra cada operación y solo importa lo que confirmes.");
    if (!I.rows) h += loadGuide(true);
    h += '<div class="seg" style="margin-bottom:14px"><button type="button" data-act="imp-mode" data-v="file" aria-pressed="' + (I.mode === "file") + '">Extracto Excel o CSV</button><button type="button" data-act="imp-mode" data-v="ai" aria-pressed="' + (I.mode === "ai") + '">Captura o PDF (con IA)</button></div>';
    if (I.mode === "ai") { h += aiPanel(); if (!I.rows || I.source !== "ia") return h; }
    // paso 1
    if (I.mode === "file") h += '<section class="panel"><div class="sec-title" style="margin-top:0"><h2>1 · Archivo</h2>' + (I.fileName ? "<small>" + esc(I.fileName) + " · " + (I.rows ? I.rows.length : 0) + " filas</small>" : "") + "</div>" +
      '<div class="row3 imp-file-row" style="align-items:end"><div class="field"><label for="imp-broker">Broker del extracto</label><select id="imp-broker">' + brokersInUse().map(function (b) { return "<option" + (I.broker === b ? " selected" : "") + ">" + esc(b) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="imp-file">Archivo (.xlsx, .xls, .csv o página guardada .html/.mhtml)</label><input type="file" id="imp-file" accept=".xlsx,.xls,.csv,.txt,.html,.htm,.mhtml,.mht"></div><div></div></div>' +
      '<details style="margin-top:10px"><summary class="dim" style="cursor:pointer;font-size:13.5px">O pegá el contenido (copiado de una planilla)</summary><textarea id="imp-paste" rows="5" style="margin-top:8px;font-family:var(--f-num);font-size:12.5px" placeholder="Fecha;Operación;Símbolo;Cantidad;Precio;Importe"></textarea><div style="margin-top:6px"><button type="button" class="btn sec small" data-act="imp-paste">Leer lo pegado</button></div></details></section>';
    if (!I.rows || (I.mode === "file" && I.source !== "file" && I.source !== "mov")) return h;
    var headers = I.rows[I.header] || [], data = I.rows.slice(I.header + 1);
    // paso 2: columnas (solo para extractos)
    if (I.source === "ia") {
      h += '<section class="panel" style="margin-top:14px"><div class="sec-title" style="margin-top:0"><h2>2 · Lo que leyó la IA</h2><small>' + (I.rows.length - 1) + " fila" + (I.rows.length === 2 ? "" : "s") + " de " + esc(I.fileName) + "</small></div>" +
        '<p class="dim" style="margin:0;font-size:13.5px">Revisá cada fila contra el documento. Las que tengan problemas no se importan; podés corregirlas después de importar o cargarlas a mano.</p>' +
        (I.aiWarnings.length ? '<div class="qcbox" style="margin-top:10px"><b>Avisos de la IA</b>' + I.aiWarnings.map(function (w) { return "<span>" + esc(w) + "</span>"; }).join("") + "</div>" : "") + "</section>";
    }
    var colOpt = function (k) { return '<select id="imp-col-' + k + '"><option value="">— No está —</option>' + headers.map(function (hh, i) { return '<option value="' + i + '"' + (I.map[k] === i ? " selected" : "") + ">" + esc(String(hh || "Columna " + (i + 1))) + "</option>"; }).join("") + "</select>"; };
    if (I.source === "mov") h += movPanel();
    if (I.source === "file") h += '<section class="panel" style="margin-top:14px"><div class="sec-title" style="margin-top:0"><h2>2 · Columnas</h2><small>Revisá qué columna corresponde a cada dato. Se recuerda para la próxima vez.</small></div>' +
      '<div class="row3"><div class="field"><label for="imp-header">Fila de encabezados</label><select id="imp-header">' + I.rows.slice(0, 15).map(function (r, i) { return '<option value="' + i + '"' + (I.header === i ? " selected" : "") + ">Fila " + (i + 1) + ": " + esc(r.slice(0, 4).join(" · ").slice(0, 60)) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="imp-order">Formato de fecha</label><select id="imp-order"><option value="dmy"' + (I.order === "dmy" ? " selected" : "") + '>día/mes/año</option><option value="mdy"' + (I.order === "mdy" ? " selected" : "") + ">mes/día/año</option></select></div>" +
      '<div class="field"><label for="imp-ccy">Moneda si no hay columna</label><select id="imp-ccy">' + ["ARS", "USD_MEP", "USD_CABLE"].map(function (c) { return '<option value="' + c + '"' + (I.defCcy === c ? " selected" : "") + ">" + CCY_LABEL[c] + "</option>"; }).join("") + "</select></div></div>" +
      '<div class="row3" style="margin-top:10px"><div class="field"><label for="imp-fee">Comisión en operaciones en dólares</label><select id="imp-fee"><option value="ars"' + (I.feeMode !== "same" ? " selected" : "") + '>Viene en pesos: la paso a dólares</option><option value="same"' + (I.feeMode === "same" ? " selected" : "") + ">Viene en dólares (misma moneda)</option></select><small class=\"dim\">Se convierte con el dólar de la fecha de cada operación.</small></div></div>" +
      '<div class="row3" style="margin-top:10px">' + IMP_FIELDS.map(function (f) { return '<div class="field"><label for="imp-col-' + f[0] + '">' + f[1] + "</label>" + colOpt(f[0]) + "</div>"; }).join("") + "</div>";
    // tipos
    if (I.source === "file" && I.map.type != null) {
      var vals = {}; data.forEach(function (r) { var v = String(r[I.map.type] || "").trim(); if (v) vals[Importer.norm(v)] = v; });
      h += '<div class="sec-title"><h2 style="font-size:15px">Tipos de operación del extracto</h2><small>"Ignorar" deja afuera esas filas (cauciones, transferencias de títulos, etc.)</small></div><div class="row3">' +
        Object.keys(vals).sort().map(function (k, i) {
          var cur = Object.prototype.hasOwnProperty.call(I.typeMap, k) ? I.typeMap[k] : Importer.guessType(vals[k]);
          return '<div class="field"><label for="imp-t-' + i + '">' + esc(vals[k]) + '</label><select id="imp-t-' + i + '" data-tkey="' + esc(k) + '"><option value="">Ignorar</option>' + TYPE_ORDER.filter(function (t) { return (trackCash() || CASH_TYPES.indexOf(t) < 0) && t !== "opening" && t !== "split"; }).map(function (t) { return '<option value="' + t + '"' + (cur === t ? " selected" : "") + ">" + OPT[t].label + "</option>"; }).join("") + "</select></div>";
        }).join("") + "</div>";
    }
    if (I.source === "file") h += "</section>";
    // paso 3: vista previa
    var res = impEvaluate();
    var nFix = I.source === "mov" ? movFeeFixes().length : 0;
    var nOk = res.filter(function (r) { return r.state === "ok"; }).length, nSel = res.filter(impIncluded).length, nMaybe = res.filter(function (r) { return r.state === "maybe"; }).length;
    var nErr = res.filter(function (r) { return r.state === "err"; }).length, nDup = res.filter(function (r) { return r.dup; }).length, nSkip = res.filter(function (r) { return r.skip; }).length;
    var missFx = {}; res.forEach(function (r) { r.errors.forEach(function (e) { var m = e.match(/Falta el dólar MEP del (\d{2})\/(\d{2})\/(\d{4})/); if (m) missFx[m[3] + "-" + m[2] + "-" + m[1]] = 1; }); });
    var missDates = Object.keys(missFx).sort();
    h += '<section class="panel" style="margin-top:14px"><div class="sec-title" style="margin-top:0"><h2>3 · Revisar e importar</h2><small>' + nOk + " listas · " + (nMaybe ? nMaybe + " posibles duplicadas · " : "") + nErr + " con problemas · " + nDup + " ya cargadas · " + nSkip + " ignoradas</small></div>";
    if (nMaybe) h += '<div class="alert warn" style="margin-bottom:12px"><div><b>' + nMaybe + (nMaybe === 1 ? " fila parece" : " filas parecen") + " ya cargada" + (nMaybe === 1 ? "" : "s") + "</b><p>Coinciden casi del todo con operaciones que ya tenés (otra fecha de liquidación, precio con comisión, otro broker o un saldo inicial que ya las incluye). Quedan sin tildar para no duplicarlas; tildá solo las que sean operaciones distintas.</p></div></div>";
    if (missDates.length) {
      var fj = I.fxJob && (store.state.jobs || []).filter(function (j) { return j.id === I.fxJob; })[0];
      h += '<div class="upd ' + (fj && jobRunning(fj) ? "run" : "") + '"><div class="t"><b>' + (fj && jobRunning(fj) ? '<span class="spin"></span>Buscando el dólar MEP de ' + missDates.length + " fecha" + (missDates.length > 1 ? "s" : "") + "…" : "Falta el dólar MEP de " + missDates.length + " fecha" + (missDates.length > 1 ? "s" : "")) + "</b><span>" + missDates.slice(0, 10).map(fDate).join(" · ") + (missDates.length > 10 ? " · …" : "") + "</span></div>" + (fj && jobRunning(fj) ? "" : '<button type="button" class="btn upd-btn small" data-act="imp-fx"' + (S.caps.mcp ? "" : " disabled") + ">Buscar el dólar de esas fechas</button>") + "</div>";
    }
    var symKeys = impSymRows(res);
    if (symKeys.length) {
      var nNew = symKeys.filter(function (k) { return !store.state.assets[I.sym[k].id]; }).length, nMiss = symKeys.filter(function (k) { return !I.sym[k].id; }).length;
      h += '<div class="newasset" style="margin-bottom:12px"><p><b>Activos del extracto</b> · ' + (nNew ? nNew + " nuevo" + (nNew > 1 ? "s" : "") + " (se crean al importar)" : "todos ya están en el catálogo") + (nMiss ? " · <b>" + nMiss + " sin ticker</b>" : "") + ".</p>" +
        '<p class="dim" style="margin:0 0 8px;font-size:13.5px">El <b>ticker</b> es el del activo de origen (AAPL, no la descripción del broker). La descripción queda como nombre. Lo que corrijas se recuerda para las próximas importaciones.</p>' +
        '<div class="tw" tabindex="0"><table><thead><tr><th class="l" scope="col">En el extracto</th><th class="l" scope="col">Ticker</th><th class="l" scope="col">Nombre</th><th class="l" scope="col">Tipo</th><th class="l" scope="col">Cotiza en</th></tr></thead><tbody>' +
        symKeys.map(function (k) {
          var e = I.sym[k], inCat = e.id && store.state.assets[e.id], ka = esc(k);
          var cat = inCat ? '<td class="l dim" colspan="2">Ya está en el catálogo' + (inCat.name ? " · " + esc(inCat.name) : "") + "</td>" :
            '<td class="l"><select data-sym-type="' + ka + '" aria-label="Tipo de ' + esc(e.id || e.raw) + '"' + (e.id ? "" : " disabled") + ">" + Object.keys(TYPE_LABEL).map(function (t) { return '<option value="' + t + '"' + (e.type === t ? " selected" : "") + ">" + TYPE_LABEL[t] + "</option>"; }).join("") + '</select></td><td class="l"><select data-sym-ccy="' + ka + '" aria-label="Moneda de ' + esc(e.id || e.raw) + '"' + (e.id ? "" : " disabled") + ">" + ["ARS", "USD_MEP", "USD_CABLE"].map(function (c) { return '<option value="' + c + '"' + (e.priceCurrency === c ? " selected" : "") + ">" + CCY_LABEL[c] + "</option>"; }).join("") + "</select></td>";
          return '<tr><td class="l" style="white-space:normal;max-width:260px"><span class="age" style="white-space:normal" title="' + esc(e.raw) + '">' + esc(e.raw.length > 70 ? e.raw.slice(0, 68) + "…" : e.raw) + '</span></td><td class="l"><input type="text" value="' + esc(e.id) + '" data-sym-id="' + ka + '" maxlength="14" style="width:96px;text-transform:uppercase' + (e.id ? "" : ";border-color:var(--dn)") + '" aria-label="Ticker de origen de ' + esc(e.raw.slice(0, 40)) + '" placeholder="Ej. AAPL"></td><td class="l"><input type="text" value="' + esc(inCat ? (inCat.name || e.name) : e.name) + '" data-sym-name="' + ka + '" style="width:210px" aria-label="Nombre de ' + esc(e.id || e.raw.slice(0, 40)) + '"' + (inCat && inCat.name ? " disabled" : "") + "></td>" + cat + "</tr>";
        }).join("") + "</tbody></table></div></div>";
    }
    h += '<div class="tw" tabindex="0" style="max-height:520px;overflow:auto"><table class="wide"><thead><tr><th scope="col"><span class="vh">Incluir</span></th><th scope="col">Fila</th><th scope="col">Fecha</th><th class="l" scope="col">Tipo</th><th class="l" scope="col">Activo</th><th scope="col">Cantidad</th><th scope="col">Precio / monto</th><th scope="col">Total</th><th scope="col">MEP</th><th class="l" scope="col">Estado</th></tr></thead><tbody>' +
      res.map(function (r) {
        var o = r.op || {}, okRow = r.state === "ok" || r.state === "maybe";
        var stTxt = r.state === "ok" ? '<span class="pill ok">Lista</span>' : r.state === "maybe" ? '<span class="pill warn">¿Duplicada?</span>' : r.state === "dup" ? '<span class="pill">Ya cargada</span>' : r.state === "skip" ? '<span class="pill">Se ignora</span>' : '<span class="pill err">Revisar</span>';
        var msgs = r.errors.concat(r.state === "maybe" ? [r.maybeDup] : []).concat(r.warnings);
        return '<tr' + (r.state === "err" ? ' style="background:var(--dn-bg)"' : r.state === "maybe" ? ' style="background:var(--warn-bg)"' : "") + '><td><input type="checkbox" data-imp-row="' + r.row + '"' + (impIncluded(r) ? " checked" : "") + (okRow ? "" : " disabled") + ' aria-label="Incluir fila ' + r.row + '"></td><td class="num">' + (r.row + I.header + 1) + '</td><td class="num">' + (o.date ? fDate(o.date) : "—") + '</td><td class="l">' + (o.type && OPT[o.type] ? '<span class="tag ' + OPT[o.type].tag + '">' + OPT[o.type].label + "</span>" : "—") + '</td><td class="l">' + esc(o.assetId || "") + '</td><td class="num">' + (isNum(o.qty) ? fQty(o.qty) : "") + '</td><td class="num">' + (isNum(o.price) ? fMoney(o.price, o.currency) : isNum(o.amount) ? fMoney(o.amount, o.currency) : isNum(o.fromAmount) ? fMoney(o.fromAmount, o.fromCurrency) + " → " + fMoney(o.toAmount, o.toCurrency) : "") + '</td><td class="num">' + ((o.type === "buy" || o.type === "sell") && isNum(o.qty) && isNum(o.price) ? fMoney(o.qty * o.price * E.priceFactor(store.state.assets[o.assetId] || I.newAssets[o.assetId]) + (o.type === "buy" ? 1 : -1) * (o.fees || 0), o.currency) : isNum(o.amount) ? fMoney(o.amount, o.currency) : "") + '</td><td class="num">' + (o.fxMep ? fNum(o.fxMep, 2) : "") + '</td><td class="l" style="white-space:normal;min-width:200px">' + stTxt + (msgs.length ? '<span class="age" style="white-space:normal">' + esc(msgs.join(" ")) + "</span>" : "") + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    h += '<div style="margin-top:12px;display:flex;flex-wrap:wrap;gap:10px;align-items:center"><button type="button" class="btn" data-act="imp-go"' + ((nSel || nFix) && !I.busy ? "" : " disabled") + ">" + (I.progress ? "Importando " + I.progress + "…" : "Importar " + nSel + " operaci" + (nSel === 1 ? "ón" : "ones") + (nFix ? " y completar " + nFix + " comisi" + (nFix === 1 ? "ón" : "ones") : "")) + '</button><button type="button" class="btn ghost" data-act="imp-reset">Empezar de nuevo</button><span class="dim" style="font-size:13px">Las filas con problemas o ya cargadas no se importan. Todo queda en el historial de cambios.</span></div></section>';
    return h;
  }
  function guessAsset(id, res) {
    var I0 = S.imp, r = res.filter(function (x) { return x.op && x.op.assetId === id; })[0];
    var bondLike = /^(AL|GD|AE|BP|TX|TZX|S\d|X\d|T\d|BPO|PARP|DICP)/.test(id) && /\d/.test(id);
    var on = /^[A-Z]{2,4}\d{1,2}[OD]$/.test(id) && !bondLike;
    // Se cotiza con el ticker de origen en pesos (todos los instrumentos de BYMA lo tienen); solo la acción del exterior (.E) va en dólares cable.
    var desc = r && r.sym ? Importer.norm((I0.sym[r.sym.key] || {}).name || "") : "";
    if (/^on\b|obligacion/.test(desc) && !bondLike) on = true;
    return { type: bondLike ? (/^S\d|^X\d/.test(id) ? "letra" : "bono") : on ? "on" : "cedear", priceCurrency: /\.E$/.test(id) ? "USD_CABLE" : "ARS" };
  }
  // Claves de origen (lo que dice el extracto) que se muestran en la tabla de activos: los nuevos y los que venían como descripción.
  function impSymRows(res) {
    var I = S.imp, seen = {}, out = [];
    res.forEach(function (r) {
      if (!r.sym || r.skip || seen[r.sym.key]) return;
      seen[r.sym.key] = 1;
      var e = I.sym[r.sym.key]; if (!e) return;
      if (!e.id || !store.state.assets[e.id] || e.desc) out.push(r.sym.key);
    });
    return out.sort(function (a, b) { return (I.sym[a].id || "\uffff") < (I.sym[b].id || "\uffff") ? -1 : 1; });
  }
  function impEvaluate() {
    var I = S.imp, st = store.state, data = I.rows.slice(I.header + 1);
    var assets = Object.assign({}, st.assets), symMap = st.settings.symbolMap || {};
    if (!I.sym) I.sym = {};
    var resolve = function (raw, descText, cur) {
      var key = Importer.cleanId(raw), e = I.sym[key];
      if (!e) {
        var m = symMap[key], g = Importer.suggestSymbol(raw), dn = descText && Importer.cleanId(descText) !== key ? Importer.titleName(descText) : "";
        // ticker de origen: METAD → META, TLCPD → TLCPO (la moneda queda en la operación)
        var gid = g.id && !g.known ? Importer.originTicker(g.id, descText || raw, cur) : g.id;
        e = I.sym[key] = { raw: String(raw).trim(), id: m ? m.id : gid, name: m ? (m.name || "") : (g.name || dn), desc: g.desc || (!!gid && gid !== g.id) };
        if (m && m.type) e.type = m.type; if (m && m.priceCurrency) e.priceCurrency = m.priceCurrency;
      }
      return { id: e.id, name: e.name, key: key };
    };
    var typeById = function (t) { for (var k in I.sym) if (I.sym[k].id === t && I.sym[k].type) return I.sym[k]; return null; };
    var run = function () {
      return Importer.buildOps(data, I.map, {
        broker: I.broker, defaultCurrency: I.defCcy, dateOrder: I.order, typeMap: I.typeMap, fx: st.fx, existingOps: st.ops, findDup: E.findDuplicate, rowOffset: I.header + 1,
        feeMode: I.feeMode, resolveSymbol: resolve, skipCashOps: !trackCash(),
        priceFactor: function (t) { var a = assets[t] || typeById(t); return E.priceFactor(a); }
      });
    };
    var res = run();
    // tipo y moneda de los activos nuevos: se deducen antes de validar, para que la primera vista ya los reconozca
    var filled = false;
    res.forEach(function (r) {
      var id = r.op && r.op.assetId, e = r.sym && I.sym[r.sym.key];
      if (id && e && !st.assets[id] && !r.skip && !e.type) { var g = guessAsset(id, res); e.type = g.type; e.priceCurrency = g.priceCurrency; filled = true; }
    });
    if (filled) res = run();
    I.newAssets = {};
    res.forEach(function (r) { var e = r.sym && I.sym[r.sym.key]; if (e && e.id && !r.skip && !st.assets[e.id] && !I.newAssets[e.id]) I.newAssets[e.id] = { name: e.name, type: e.type || "cedear", priceCurrency: e.priceCurrency || "ARS" }; });
    Object.keys(I.newAssets).forEach(function (id) { if (!assets[id]) assets[id] = Object.assign({ id: id }, I.newAssets[id]); });
    // validación de conjunto: tenencias y ventas, con las filas incluidas
    var cand = [], replaced = {};
    res.forEach(function (r) {
      // una operación cargada provisoriamente (por ejemplo desde una captura, con comisión estimada) se reemplaza por la del extracto
      if ((r.dup || r.maybeDup) && r.dupOp && r.dupOp.id && /estimad/i.test(r.dupOp.note || "") && !replaced[r.dupOp.id]) {
        replaced[r.dupOp.id] = 1; r.replaces = r.dupOp; r.dup = false; r.maybeDup = null;
        r.warnings = r.warnings.filter(function (w) { return !/^Ya está cargada/.test(w); });
        r.warnings.push("Reemplaza la operación del " + fDate(r.dupOp.date) + " cargada con comisión estimada.");
      }
      r.state = r.skip ? "skip" : r.dup ? "dup" : r.errors.length ? "err" : r.maybeDup ? "maybe" : "ok";
      if (r.state === "ok" || r.state === "maybe") {
        var sh = E.validateShape(r.op, assets);
        if (sh.length) { r.errors = r.errors.concat(sh); r.state = "err"; }
      }
      if (impIncluded(r)) { r.op.id = "__imp" + r.row; r.op.seq = 1e12 + r.row; cand.push(r.op); }
    });
    var errs = E.compute({ assets: assets, ops: st.ops.filter(function (o) { return !replaced[o.id]; }).concat(cand), prices: st.prices, fx: st.fx }, { asOf: "9999-12-31" }).errors;
    errs.forEach(function (e) { var m = String(e.opId).match(/^__imp(\d+)$/); if (m) { var r = res.filter(function (x) { return x.row === +m[1]; })[0]; if (r) { r.errors.push(e.message); r.state = "err"; } } });
    return res;
  }
  // Filas que se importan: las listas (salvo que se destilden) y los posibles duplicados que el usuario tilde a propósito
  // Comisiones en dólares que el extracto de operaciones de IOL no trae: se completan con los montos de los movimientos.
  function movFeeFixes() {
    var I = S.imp; if (!I || !I.mov || !I.mov.trades.length) return [];
    return memo("movfix:" + I.fileName + ":" + I.broker + ":" + I.mov.trades.length, [], function () {
      var st = store.state, out = [];
      I.mov.trades.forEach(function (t) {
        var c = st.ops.filter(function (o) { return o.broker === I.broker && o.type === t.side && o.date === t.date && Math.abs(Math.abs(o.qty) - t.qty) < 1e-6 && (o.currency === "USD_MEP" || o.currency === "USD_CABLE"); });
        if (c.length !== 1) return;
        var o = c[0], fac = E.priceFactor(st.assets[o.assetId]), gross = o.qty * o.price * fac;
        var feeUsd = t.side === "buy" ? t.usd - gross : gross - t.usd;
        if (feeUsd < -0.01 || feeUsd > gross * 0.05) return; // no cierra: no se toca
        var fx = o.feeFx || o.fxMep || (function () { var f = st.fx || {}, d = o.date; for (var i = 0; i < 6; i++) { var k = E.addDays(d, -i); if (f[k] && f[k].mep) return f[k].mep; } return null; })();
        if (t.ars && !fx) return;
        var fee = Math.round((Math.max(0, feeUsd) + (t.ars ? t.ars / fx : 0)) * 1e6) / 1e6;
        if (Math.abs(fee - (o.fees || 0)) <= 0.01) return;
        out.push({ op: o, raw: t.raw, fee: fee, feeUsd: Math.round(Math.max(0, feeUsd) * 100) / 100, feeArs: t.ars || undefined, feeFx: t.ars ? fx : undefined, before: o.fees || 0 });
      });
      return out;
    });
  }
  function movPanel() {
    var I = S.imp, mv = I.mov, fixes = movFeeFixes(), nRows = I.rows.length - 1;
    var ign = Object.keys(mv.ignored).map(function (k) { return k + " (" + mv.ignored[k] + ")"; });
    var h = '<section class="panel" style="margin-top:14px"><div class="sec-title" style="margin-top:0"><h2>2 · Movimientos de la cuenta</h2><small>' + esc(mv.format === "iol" ? "IOL" : "Balanz") + " · " + nRows + " cobro" + (nRows === 1 ? "" : "s") + " (dividendos, rentas y amortizaciones)" + (mv.trades.length ? " · " + mv.trades.length + " operaciones en dólares" : "") + "</small></div>";
    h += '<p class="dim" style="margin:0;font-size:13.5px">De este archivo se toman los cobros (netos de retenciones) y, en IOL, la comisión en dólares de las compras y ventas. Las compras y ventas en sí se importan desde el extracto de operaciones o boletos; el efectivo queda afuera.</p>';
    if (fixes.length) {
      h += '<div class="sec-title"><h2 style="font-size:15px">Comisiones en dólares a completar</h2><small>el extracto de operaciones no las trae</small></div><div class="tw" tabindex="0"><table><thead><tr><th scope="col"><span class="vh">Incluir</span></th><th scope="col">Fecha</th><th class="l" scope="col">Operación</th><th scope="col">Cantidad</th><th scope="col">Comisión cargada</th><th scope="col">Comisión real</th></tr></thead><tbody>' +
        fixes.map(function (f) { return '<tr><td><input type="checkbox" data-fix="' + esc(f.op.id) + '"' + ((I.fixOff || {})[f.op.id] ? "" : " checked") + ' aria-label="Completar comisión de ' + esc(f.op.assetId) + '"></td><td class="num">' + fDate(f.op.date) + '</td><td class="l">' + esc(f.raw) + " → " + esc(f.op.assetId) + '</td><td class="num">' + fQty(f.op.qty) + '</td><td class="num">' + fUSD(f.before) + '</td><td class="num">' + fUSD(f.fee) + '<span class="age">US$ ' + nf(f.feeUsd, 2) + (f.feeArs ? " + $ " + nf(f.feeArs, 2) : "") + "</span></td></tr>"; }).join("") + "</tbody></table></div>";
    } else if (mv.trades.length) h += '<p class="dim" style="font-size:13.5px">Las comisiones en dólares de las operaciones de este archivo ya están completas.</p>';
    if (mv.review.length) h += '<div class="qcbox" style="margin-top:12px"><b>Para revisar a mano</b>' + mv.review.map(function (w) { return "<span>" + esc(w) + "</span>"; }).join("") + "</div>";
    if (ign.length) h += '<p class="dim" style="font-size:13px;margin:10px 0 0">No se importan (efectivo, fondos, cauciones o vienen de otro archivo): ' + esc(ign.join(" · ")) + ".</p>";
    return h + "</section>";
  }
  function impIncluded(r) { var inc = S.imp.include[r.row]; return r.state === "ok" ? inc !== false : r.state === "maybe" ? inc === true : false; }
  function impLoadRows(rows, name) {
    var I = S.imp;
    var mv = Importer.movementRows(rows);
    if (mv) {
      // movimientos de la cuenta: cobros, vencimientos y comisiones en dólares (formato fijo, sin paso de columnas)
      var brk = mv.format === "iol" ? "IOL" : "Balanz";
      if (brokersInUse().indexOf(brk) >= 0) I.broker = brk;
      I.mov = mv; I.rows = mv.rows; I.header = 0; I.fileName = name; I.source = "mov";
      I.map = Object.assign({}, Importer.AI_MAP); I.typeMap = Object.assign({}, Importer.AI_TYPES); I.order = "dmy"; I.feeMode = "ars"; I.defCcy = "ARS";
      I.include = {}; I.newAssets = {}; I.sym = {}; I.fixOff = {};
      render(); return;
    }
    I.mov = null;
    I.rows = rows.map(function (r) { return r.map(function (c) { return c == null ? "" : c; }); });
    I.fileName = name; I.source = "file"; I.header = Importer.findHeaderRow(I.rows);
    impApplyProfile();
    render();
  }
  function impApplyProfile() {
    var I = S.imp, headers = (I.rows[I.header] || []).map(String);
    I.map = Importer.guessColumns(headers);
    var prof = ((store.state.settings.importProfiles || {})[I.broker]) || null;
    if (prof) {
      Object.keys(prof.cols || {}).forEach(function (k) { if (k === "ticker" || k === "desc") return; var i = headers.map(Importer.norm).indexOf(prof.cols[k]); if (i >= 0) I.map[k] = i; });
      if (prof.feeMode) I.feeMode = prof.feeMode;
      if (prof.order) I.order = prof.order; if (prof.defCcy) I.defCcy = prof.defCcy; I.typeMap = Object.assign({}, prof.typeMap || {});
    } else {
      var dates = I.rows.slice(I.header + 1).map(function (r) { return I.map.date != null ? r[I.map.date] : ""; });
      I.order = Importer.detectDateOrder(dates);
    }
    // Ticker o Símbolo: se queda como ticker la columna que de verdad tiene tickers (se mira el contenido, no solo el nombre)
    I.map = Importer.pickTickerColumns(I.rows.slice(I.header + 1), I.map);
    I.sym = {};
  }
  function impReadFile(file) {
    var I = S.imp, name = file.name || "archivo";
    if (isWebPage(name)) {
      return readWebPage(file).then(function (pg) {
        var hi = Importer.findHeaderRowAny(pg.rows);
        if (hi < 0) throw new Error("no encontré una tabla de operaciones (fecha, tipo, activo, cantidad…). Si es la tenencia, usá Operaciones › Conciliar");
        impLoadRows(pg.rows.slice(hi), name);
      }).catch(function (e) { toast("No se pudo leer la página: " + e.message, true); });
    }
    var fr = new FileReader();
    if (/\.(xlsx|xls)$/i.test(name)) {
      if (!window.XLSX) return toast("No se pudo cargar el lector de Excel. Guardá el archivo como CSV y probá de nuevo.", true);
      fr.onload = function () {
        try {
          var bytes = new Uint8Array(fr.result), head = "";
          for (var bi = 0; bi < Math.min(bytes.length, 2048); bi++) head += String.fromCharCode(bytes[bi]);
          // Algunos brokers (IOL) bajan un ".xls" que en realidad es una tabla HTML con números en formato argentino.
          // El lector de Excel la convierte mal (toma "72,0000" como 720.000 y "8/1/2026" como 1 de agosto): se lee como texto.
          if (/<\s*(html|table|tr|td)[\s>]/i.test(head)) {
            var txt = new TextDecoder("utf-8").decode(bytes);
            if (txt.indexOf("\ufffd") >= 0) txt = new TextDecoder("windows-1252").decode(bytes);
            var doc = new DOMParser().parseFromString(txt, "text/html"), rowsH = [];
            Array.prototype.forEach.call(doc.querySelectorAll("tr"), function (tr) {
              var cells = Array.prototype.map.call(tr.querySelectorAll("td,th"), function (td) { return (td.textContent || "").replace(/\s+/g, " ").trim(); });
              if (cells.some(function (c) { return c; })) rowsH.push(cells);
            });
            if (!rowsH.length) throw new Error("la tabla está vacía");
            return impLoadRows(rowsH, name);
          }
          var wb = XLSX.read(bytes, { type: "array" });
          var ws = wb.Sheets[wb.SheetNames[0]];
          impLoadRows(XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }), name);
        } catch (e) { toast("No se pudo leer el Excel: " + e.message, true); }
      };
      fr.readAsArrayBuffer(file);
    } else {
      fr.onload = function () { impLoadRows(Importer.splitCSV(String(fr.result)).rows, name); };
      fr.readAsText(file);
    }
  }
  // Pide al Actualizador el dólar MEP y CCL de una lista de fechas. setJob(id|null) guarda el pedido en curso.
  function requestFx(dates, setJob, origin) {
    var w = store.state.worker;
    if (!S.caps.mcp || !w) return toast("La búsqueda automática no está disponible en esta vista.", true);
    var job = { type: "fx", status: "pending", requestedAt: new Date().toISOString(), dates: dates, origin: origin || "importar" }, jr;
    store.createJob(job).then(function (ref) { jr = ref; setJob(ref.id); render(); return S.caps.mcp.callTool(SERVER, "fire_trigger", { trigger_id: w.triggerId, text: JSON.stringify({ job: ref.path }) }); })
      .then(function () { toast("Buscando el dólar de " + dates.length + " fecha" + (dates.length > 1 ? "s" : "") + (dates.length > 40 ? ". Puede tardar unos minutos" : "") + ". Se actualiza solo."); })
      .catch(function (e) { var msg = (e && MCP_COPY[e.code]) || errMsg(e); if (jr) store.markJob(jr.id, { status: "error", error: msg, finishedAt: new Date().toISOString() }).catch(function () { /* */ }); setJob(null); toast(msg, true); render(); });
  }
  function impRequestFx(dates) { requestFx(dates, function (id) { S.imp.fxJob = id; }); }
  function impGo() {
    var I = S.imp, res = impEvaluate();
    var sel = res.filter(impIncluded), fixes = I.source === "mov" ? movFeeFixes().filter(function (f) { return !(I.fixOff || {})[f.op.id]; }) : [];
    if (!sel.length && !fixes.length) return;
    I.busy = true;
    var newIds = {}; sel.forEach(function (r) { if (r.op.assetId && !store.state.assets[r.op.assetId]) newIds[r.op.assetId] = 1; });
    var p = Promise.resolve(), done = 0;
    // unificación automática: acción de origen (.E) con su CEDEAR, versiones D/C del mismo CEDEAR (solo con equivalencia segura)
    var hyp = Object.assign({}, store.state.assets);
    Object.keys(newIds).forEach(function (id) { var na = I.newAssets[id] || {}; hyp[id] = { id: id, name: na.name || "", type: na.type || "cedear", priceCurrency: na.priceCurrency || "ARS" }; });
    var autoMerge = {}; E.suggestMerges(hyp, {}).forEach(function (x) { if (newIds[x.from] && !x.needRatio && /^Es la acción de origen|^Mismo CEDEAR/.test(x.reason)) autoMerge[x.from] = x; });
    Object.keys(newIds).forEach(function (id) { var na = I.newAssets[id] || {}, am = autoMerge[id]; p = p.then(function () { return store.saveAsset(Object.assign({ id: id, name: na.name || "", type: na.type || "cedear", priceCurrency: na.priceCurrency || "ARS" }, am ? { mergeInto: am.to, mergeK: am.k } : {})); }); });
    // lo que el inversor corrigió (descripción del broker -> ticker de origen) se recuerda para la próxima importación
    var usedKeys = {}; sel.forEach(function (r) { if (r.sym) usedKeys[r.sym.key] = 1; });
    var symMap = Object.assign({}, store.state.settings.symbolMap || {}), symChanged = false;
    Object.keys(usedKeys).forEach(function (k) {
      var e = I.sym[k]; if (!e || !e.id || !e.desc) return;
      var cat = store.state.assets[e.id], prev = symMap[k];
      var rec = { id: e.id, name: e.name || (cat && cat.name) || "", type: e.type || (cat && cat.type) || "", priceCurrency: e.priceCurrency || (cat && cat.priceCurrency) || "" };
      Object.keys(rec).forEach(function (f) { if (!rec[f]) delete rec[f]; });
      if (!prev || prev.id !== rec.id || prev.name !== rec.name) { symMap[k] = rec; symChanged = true; }
      // activo que ya estaba en el catálogo sin nombre: se completa con la descripción del broker
      if (cat && !cat.name && e.name) p = p.then(function () { return store.saveAsset(Object.assign({}, cat, { name: e.name })); });
    });
    if (symChanged) p = p.then(function () { return store.saveSettings({ symbolMap: symMap }); });
    sel.forEach(function (r) { if (r.replaces) p = p.then(function () { return store.deleteOp(r.replaces.id); }); });
    sel.forEach(function (r) {
      p = p.then(function () { var op = Object.assign({}, r.op); delete op.id; op.seq = Date.now() + done; op.source = I.source === "ia" ? "ia" : "import"; op.note = op.note || ((I.source === "ia" ? "Leído con IA de " : "Importado de ") + (I.fileName || "extracto") + (op.feeArs ? " · comisión $ " + op.feeArs.toLocaleString("es-AR", { maximumFractionDigits: 2 }) + " al dólar " + op.feeFx.toLocaleString("es-AR", { maximumFractionDigits: 2 }) : "")); return store.saveOp(op).then(function () { done++; I.progress = done + "/" + sel.length; render(); }); });
    });
    fixes.forEach(function (f) {
      p = p.then(function () { return store.saveOp(Object.assign({}, f.op, { fees: f.fee, feeUsd: f.feeUsd, feeArs: f.feeArs, feeFx: f.feeFx, note: (f.op.note ? f.op.note + " · " : "") + "comisión en dólares completada con los movimientos" })); });
    });
    // registro de lo importado (lo usa la guía "Qué cargar" de Operaciones)
    if (I.source !== "ia") {
      var ds = sel.map(function (r) { return r.op.date; }).concat(fixes.map(function (f) { return f.op.date; })).concat((I.rows || []).slice(I.header + 1).map(function (r) { return Importer.parseDate(r[I.map.date], I.order); })).filter(Boolean).sort();
      var log = JSON.parse(JSON.stringify(store.state.settings.importLog || {})), kind = I.source === "mov" ? "mov" : "ops";
      log[I.broker] = log[I.broker] || {}; log[I.broker][kind] = { at: new Date().toISOString(), file: I.fileName || "", from: ds[0] || null, to: ds[ds.length - 1] || null, n: sel.length, fixes: fixes.length };
      p = p.then(function () { return store.saveSettings({ importLog: log }); });
    }
    if (I.source === "mov") {
      p.then(function () { toast(done + " cobros importados" + (fixes.length ? " y " + fixes.length + " comisiones completadas" : "")); impReset(); setView("operaciones"); }).catch(function (e) { I.busy = false; I.progress = null; toast("Se importaron " + done + " de " + sel.length + ". Error: " + errMsg(e), true); render(); });
      return;
    }
    // perfil de columnas para la próxima vez (solo extractos)
    if (I.source === "ia") { p.then(function () { toast(done + " operaciones importadas"); impReset("ai"); setView("operaciones"); }).catch(function (e) { I.busy = false; I.progress = null; toast("Se importaron " + done + " de " + sel.length + ". Error: " + errMsg(e), true); render(); }); return; }
    var headers = (I.rows[I.header] || []).map(String), cols = {};
    Object.keys(I.map).forEach(function (k) { if (I.map[k] != null) cols[k] = Importer.norm(headers[I.map[k]]); });
    var profiles = Object.assign({}, store.state.settings.importProfiles || {}); profiles[I.broker] = { cols: cols, order: I.order, defCcy: I.defCcy, typeMap: I.typeMap, feeMode: I.feeMode };
    p.then(function () { return store.saveSettings({ importProfiles: profiles }); })
      .then(function () { toast(done + " operaciones importadas"); impReset(); setView("operaciones"); })
      .catch(function (e) { I.busy = false; I.progress = null; toast("Se importaron " + done + " de " + sel.length + ". Error: " + errMsg(e), true); render(); });
  }

  /* ================= EXPORTAR Y RESTAURAR ================= */
  function exportExcel() {
    if (!window.XLSX) return toast("No se pudo cargar el generador de Excel en esta vista.", true);
    var c = S.calc, st = store.state, wb = XLSX.utils.book_new();
    var pos = [["Activo", "Nombre", "Tipo", "Brokers", "Cantidad", "PPP US$ MEP", "Costo US$", "Precio", "Moneda precio", "Fecha precio", "Valor US$", "No realizado US$", "Realizado US$", "Rentas US$", "Resultado total US$", "TIR anual", "Anual simple (como Balanz)", "Días promedio de tenencia", "Peso"]];
    c.positions.forEach(function (p) { pos.push([p.assetId, p.asset.name || "", TYPE_LABEL[p.asset.type] || "", p.brokers.map(function (b) { return b.broker; }).join(", "), p.qty, p.ppcUSD, p.costUSD, p.price ? p.price.p : "", CCY_LABEL[p.asset.priceCurrency] || "", p.price ? p.price.date : "", p.valueUSD, p.unrealizedUSD, p.realizedUSD, p.incomeUSD, p.totalUSD, p.daysHeld > 30 ? p.xirr : "", simpleMap()[p.assetId] ? simpleMap()[p.assetId].tna : "", simpleMap()[p.assetId] ? Math.round(simpleMap()[p.assetId].days) : "", p.weight]); });
    var clo = [["Activo", "Nombre", "Desde", "Hasta", "Días", "Invertido US$", "Resultado US$", "Resultado %", "TIR anual"]];
    c.closed.forEach(function (p) { clo.push([p.assetId, p.asset.name || "", p.firstDate, p.closedDate, p.daysHeld, p.investedUSD, p.totalUSD, p.returnPct, p.daysHeld > 30 ? p.xirr : ""]); });
    var ops = [["Fecha", "Tipo", "Activo", "Broker", "Cantidad", "Precio", "Monto", "Comisión", "Moneda", "MEP", "CCL", "Entregás", "Recibís", "Nota", "Origen"]];
    E.sortOps(st.ops).forEach(function (o) { ops.push([o.date, OPT[o.type] ? OPT[o.type].label : o.type, o.assetId || "", o.broker || "", o.qty == null ? "" : o.qty, o.price == null ? "" : o.price, o.amount == null ? "" : o.amount, o.fees || "", CCY_LABEL[o.currency] || "", o.fxMep || "", o.fxCcl || "", o.fromAmount ? o.fromAmount + " " + CCY_SHORT[o.fromCurrency] : "", o.toAmount ? o.toAmount + " " + CCY_SHORT[o.toCurrency] : "", o.note || "", o.source || ""]); });
    var pr = [["Activo", "Fecha", "Precio", "Fuente", "Control"]];
    Object.keys(st.prices).sort().forEach(function (id) { Object.keys(st.prices[id]).sort().forEach(function (d) { var r = st.prices[id][d]; pr.push([id, d, r.p, r.src || "", r.st || ""]); }); });
    var fx = [["Fecha", "MEP", "CCL", "Fuente"]];
    Object.keys(st.fx).sort().forEach(function (d) { var r = st.fx[d]; fx.push([d, r.mep || "", r.ccl || "", r.src || ""]); });
    [["Posiciones", pos], ["Cerradas", clo], ["Operaciones", ops], ["Precios", pr], ["Dólar", fx]].forEach(function (x) { XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(x[1]), x[0]); });
    var buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    S.caps.downloads.save({ filename: "cartera-jm-" + today() + ".xlsx", data: buf }).then(function () { toast("Excel descargado"); }).catch(function (e) { if (e && e.code === "declined") return; toast("No se pudo descargar: " + (e && e.message || e), true); });
  }
  function exportCsv() {
    var rows = [["fecha", "tipo", "activo", "broker", "cantidad", "precio", "monto", "comision", "moneda", "mep", "ccl", "nota"]];
    E.sortOps(store.state.ops).forEach(function (o) { rows.push([o.date, o.type, o.assetId || "", o.broker || "", o.qty == null ? "" : String(o.qty).replace(".", ","), o.price == null ? "" : String(o.price).replace(".", ","), o.amount == null ? "" : String(o.amount).replace(".", ","), o.fees ? String(o.fees).replace(".", ",") : "", o.currency || "", o.fxMep ? String(o.fxMep).replace(".", ",") : "", o.fxCcl ? String(o.fxCcl).replace(".", ",") : "", (o.note || "").replace(/;/g, ",")]); });
    var csv = "﻿" + rows.map(function (r) { return r.join(";"); }).join("\r\n");
    S.caps.downloads.save({ filename: "cartera-jm-operaciones-" + today() + ".csv", data: csv }).then(function () { toast("CSV descargado"); }).catch(function (e) { if (e && e.code === "declined") return; toast("No se pudo descargar: " + (e && e.message || e), true); });
  }
  // Restaurar: el archivo (respaldo de Drive o descargado, también el formato viejo) contra lo que hay hoy en la base,
  // colección por colección. Se agregan solo los registros que faltan (por id); nada se pisa.
  function readRestore(file) {
    var fr = new FileReader();
    fr.onload = function () {
      var parsed;
      try { parsed = Backup.parse(String(fr.result)); } catch (e) { toast("No se pudo leer el respaldo: " + e.message, true); return; }
      S.restore = { file: file.name, parsed: parsed, plan: null }; render();
      store.db.dump(Backup.COLLECTIONS).then(function (now) { if (S.restore && S.restore.parsed === parsed) { S.restore.plan = Backup.plan(parsed, now); render(); } })
        .catch(function (e) { S.restore = null; toast("No se pudo leer la base para comparar: " + errMsg(e), true); render(); });
    };
    fr.readAsText(file);
  }
  function doRestore() {
    var R = S.restore; if (!R || !R.plan) return;
    var p = Promise.resolve(), n = 0;
    R.plan.rows.forEach(function (row) {
      row.missing.forEach(function (id) {
        p = p.then(function () { var x = JSON.parse(JSON.stringify(R.parsed.collections[row.coll][id])); if (x && typeof x === "object") delete x.id; n++; return store.db.doc(row.coll + "/" + id).set(x); });
      });
    });
    S.restoring = true; render();
    p.then(function () { S.restoring = false; S.restore = null; toast("Importación lista: " + n + " registro" + (n === 1 ? "" : "s") + " agregado" + (n === 1 ? "" : "s")); render(); })
      .catch(function (e) { S.restoring = false; toast("Se cortó la importación después de " + n + " registros: " + errMsg(e) + ". Podés volver a importar el archivo: lo ya agregado no se repite.", true); render(); });
  }
  function restoreHtml() {
    var R = S.restore;
    if (!R) return '<input type="file" id="restore-file" accept=".json,application/json" aria-label="Archivo para importar (respaldo o tesis)">';
    var when = R.parsed.exportedAt ? fDate(R.parsed.exportedAt.slice(0, 10)) + " " + R.parsed.exportedAt.slice(11, 16) + " UTC" : "sin fecha";
    var h = '<p style="margin:0 0 8px;font-size:14px"><b>' + esc(R.file) + "</b> · generado el " + esc(when) + (R.parsed.legacy ? " · formato anterior (de precios y dólar se toman solo las cargas manuales)" : "") + "</p>";
    if (!R.plan) return h + '<p class="dim"><span class="spin"></span> Comparando con tu base…</p>';
    h += '<div class="tw" tabindex="0"><table class="rtable"><thead><tr><th scope="col" class="l">Colección</th><th scope="col">En el archivo</th><th scope="col">Hoy en la base</th><th scope="col">Faltan (se agregan)</th></tr></thead><tbody>' +
      R.plan.rows.map(function (r) { return '<tr><td class="l">' + esc(r.label) + '</td><td class="num">' + r.file + '</td><td class="num">' + r.now + '</td><td class="num' + (r.missing.length ? " up" : "") + '">' + r.missing.length + "</td></tr>"; }).join("") + "</tbody></table></div>";
    h += '<p class="dim" style="font-size:13px;margin:8px 0">Se agregan solo los registros que faltan; lo que ya está en la base no se toca. Los ajustes solo se traen si la base no tiene ninguno.</p>';
    return h + '<div style="display:flex;gap:8px;flex-wrap:wrap">' + (R.plan.total ? '<button type="button" class="btn" data-act="restore-go"' + (S.restoring ? " disabled" : "") + ">" + (S.restoring ? "Importando…" : "Agregar " + R.plan.total + " registro" + (R.plan.total === 1 ? "" : "s")) + "</button>" : '<span class="dim">No falta nada: tu base ya tiene todo lo del archivo.</span>') + '<button type="button" class="btn sec" data-act="restore-cancel">' + (R.plan.total ? "Cancelar" : "Cerrar") + "</button></div>";
  }

  /* ================= Respaldo en Google Drive ================= */
  function bkWeb() { var w = window.CarteraWeb; return w && w.driveToken ? w : null; }
  function bkStatus() { return Backup.status(store.state.backup || {}, new Date()); }
  function bkAgo(days) { return days == null ? "nunca" : days === 0 ? "hoy" : days === 1 ? "hace 1 día" : "hace " + days + " días"; }
  function bkSize(n) { return !(n > 0) ? "" : n < 1024 * 1024 ? fNum(n / 1024, 0) + " KB" : fNum(n / 1048576, 1) + " MB"; }
  function bkErrHtml(e) {
    if (!e) return "";
    var link = "";
    if (e.code === "api_disabled") {
      var proj = (window.CARTERA_CONFIG && window.CARTERA_CONFIG.firebase && window.CARTERA_CONFIG.firebase.projectId) || "";
      var url = e.link || "https://console.cloud.google.com/apis/library/drive.googleapis.com" + (proj ? "?project=" + encodeURIComponent(proj) : "");
      link = ' <a href="' + esc(url) + '" target="_blank" rel="noopener">Activar la API de Google Drive</a> y después volvé a tocar Respaldar.';
    }
    return '<p class="bk-err" role="alert">' + esc(e.message || String(e)) + link + "</p>";
  }
  // Cartel arriba: pasaron `freq` días o más desde el último respaldo (o nunca hubo). Solo con datos cargados.
  function bkBanner() {
    if (!bkWeb() || S.bkDismissed || !store.isReady() || !store.state.ops.length) return "";
    var stt = bkStatus(), busy = S.bk && S.bk.busy;
    if (!stt.due && !busy && !(S.bk && S.bk.error && S.bk.from === "banner")) return "";
    return '<div class="alert warn bk-banner" role="status"><span class="bk-ico" aria-hidden="true">🛟</span><div><b>' + (stt.days == null ? "Sin respaldo en Drive" : "Respaldo " + bkAgo(stt.days)) + "</b>" +
      (busy ? '<p><span class="spin"></span> ' + esc(S.bk.busy) + "</p>" : S.bk && S.bk.error ? bkErrHtml(S.bk.error) : "<p>Guardá una copia de tus datos en tu Google Drive.</p>") + "</div>" +
      '<button type="button" class="btn small" data-act="bk-run" data-v="banner"' + (busy ? " disabled" : "") + ">Respaldar</button>" +
      '<button type="button" class="icon-btn" data-act="bk-dismiss" aria-label="Posponer el aviso hasta la próxima vez que abras la app">' + ICON.close + "</button></div>";
  }
  function bkRun(from) {
    var web = bkWeb();
    if (!web || (S.bk && S.bk.busy)) return;
    var cfg = store.state.backup || {}, stt = bkStatus(), tok = null;
    S.bk = { busy: "Pidiendo permiso a Google…", from: from || "ajustes" }; render();
    web.driveToken().then(function (t) {
      tok = t; S.bk.busy = "Armando el respaldo…"; render();
      return store.db.dump(Backup.COLLECTIONS);
    }).then(function (dump) {
      var data = Backup.build(dump), content = JSON.stringify(data);
      S.bk.busy = "Subiendo a Google Drive (" + bkSize(content.length) + ")…"; render();
      return Backup.toDrive(web.driveFetch, tok, { content: content, fileName: Backup.fileName(new Date()), folderName: Backup.folderName(), folderId: cfg.carpetaId, keep: stt.keep, prefix: "cartera-jm_respaldo_" });
    }).then(function (res) {
      return store.saveBackupCfg({ ultimo: new Date().toISOString(), archivo: res.name, archivoId: (res.file && res.file.id) || null, tam: res.size, carpetaId: res.folderId }).then(function () { return res; });
    }).then(function (res) {
      S.bk = null;
      toast("Respaldo guardado en Drive: " + res.name + (res.trashed ? " · " + res.trashed + " copia" + (res.trashed === 1 ? "" : "s") + " vieja" + (res.trashed === 1 ? "" : "s") + " a la papelera" : "") + (res.pruneError ? " (no se pudieron limpiar las copias viejas: " + res.pruneError.message + ")" : ""));
      render();
    }).catch(function (e) {
      if (e && e.code === "expired" && web.driveForget) web.driveForget();
      S.bk = { error: e, from: from || "ajustes" }; render();
    });
  }
  function bkMaybeResume() {
    var web = bkWeb();
    if (!web || !store.isReady()) return;
    if (web.driveResumeError) { S.bk = { error: web.driveResumeError, from: "banner" }; web.driveResumeError = null; setTimeout(render, 0); return; }
    if (web.driveResume) { web.driveResume = false; setTimeout(function () { bkRun("banner"); }, 0); }
  }
  if (typeof window !== "undefined") window.addEventListener("cartera-drive-resume", function () { if (store && store.isReady && store.isReady()) render(); });
  function bkPanel() {
    var web = bkWeb(), cfg = store.state.backup || {}, stt = bkStatus(), busy = S.bk && S.bk.busy;
    var h = '<section class="panel bk-panel"><h2 style="margin:0 0 6px;font-size:17px;color:var(--ink)">Respaldo en Google Drive</h2>';
    if (!web) return h + '<p class="dim" style="margin:0">Disponible en la versión web de la app.</p></section>';
    h += '<p class="dim" style="margin:0 0 10px;font-size:13.5px">Guarda todo lo que tenés en la base (operaciones, activos, ajustes, precios cargados a mano, informes y tesis) en la carpeta "' + esc(Backup.folderName()) + '" de tu Drive. La app solo puede ver los archivos que ella misma crea.</p>';
    h += '<p style="margin:0 0 4px;font-size:15px"><b class="' + (cfg.ultimo ? (stt.due ? "warn" : "up") : "warn") + '">' + (cfg.ultimo ? "Último: " + bkAgo(stt.days) : "Todavía no hay respaldos en Drive") + "</b></p>";
    if (cfg.ultimo) h += '<p class="dim" style="margin:0 0 10px;font-size:13px">' + esc(cfg.archivo || "") + " · " + fDate(cfg.ultimo.slice(0, 10)) + " " + new Date(cfg.ultimo).toTimeString().slice(0, 5) + (cfg.tam ? " · " + bkSize(cfg.tam) : "") + "</p>";
    if (busy && S.bk.from !== "banner") h += '<p class="dim"><span class="spin"></span> ' + esc(S.bk.busy) + "</p>";
    if (S.bk && S.bk.error && S.bk.from !== "banner") h += bkErrHtml(S.bk.error);
    h += '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:8px 0 12px"><button type="button" class="btn" data-act="bk-run"' + (busy ? " disabled" : "") + ">Respaldar ahora en Drive</button>" +
      (cfg.carpetaId ? '<a href="https://drive.google.com/drive/folders/' + esc(cfg.carpetaId) + '" target="_blank" rel="noopener">Abrir carpeta</a>' : "") + "</div>";
    h += '<div class="bk-cfg"><div class="field"><label for="bk-freq">Avisar cada (días)</label><input type="number" id="bk-freq" min="0" max="90" step="1" value="' + stt.freq + '"><small class="dim">0 = sin aviso</small></div>' +
      '<div class="field"><label for="bk-keep">Copias a conservar</label><input type="number" id="bk-keep" min="1" max="100" step="1" value="' + stt.keep + '"><small class="dim">Las más viejas van a la papelera de Drive</small></div></div>';
    return h + "</section>";
  }

  /* ================= IA: base común ================= */
  var AI = { sample: null, limits: null };
  var AI_ERR = {
    not_granted: "No se dio permiso a la app para usar Claude. Recargá la página y aceptá el permiso cuando lo pida.",
    sampling_disabled: "La IA no está disponible para tu cuenta en esta vista.",
    rate_limited: "Se alcanzó el límite de uso por ahora. Probá de nuevo en unos minutos.",
    session_expired: "Tu sesión de Claude venció. Volvé a iniciar sesión.",
    image_rejected: "Alguna imagen no se pudo usar (tipo, tamaño o cantidad). Probá con otra captura o con menos imágenes.",
    images_unavailable: "Esta vista de Claude no permite enviar imágenes a la IA. Recargá la página y, si Claude pide permiso para enviar imágenes, aceptalo. Si sigue igual, abrí la app desde claude.ai en el navegador o subí el PDF con texto.",
    refused: "La IA no quiso procesar este pedido. Probá con otro archivo o reformulá la pregunta.",
    invalid_json: "La IA no devolvió datos legibles. Probá de nuevo o con una captura más nítida.",
    prompt_too_large: "Es demasiado contenido para una sola consulta. Probá con menos páginas o imágenes.",
    empty_completion: "La IA no devolvió respuesta. Probá de nuevo.",
    cancelled: "Cancelado.",
    upstream_error: "Falló la conexión con la IA. Probá de nuevo."
  };
  function aiErr(e) { return AI_ERR[e && e.code] || ("La IA no pudo responder" + (e && e.message ? ": " + e.message : ".")); }
  function loadScript(src) { return new Promise(function (res, rej) { var sc = document.createElement("script"); sc.src = src; sc.onload = res; sc.onerror = function () { rej(new Error("No se pudo cargar " + src)); }; document.head.appendChild(sc); }); }
  var PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
  function ensurePdf() {
    if (window.pdfjsLib && window.pdfjsWorker) return Promise.resolve(window.pdfjsLib);
    return (window.pdfjsWorker ? Promise.resolve() : loadScript(PDFJS + "pdf.worker.min.js")).then(function () { return window.pdfjsLib ? null : loadScript(PDFJS + "pdf.min.js"); }).then(function () { return window.pdfjsLib; });
  }
  // Reconstruye renglones de una página de PDF agrupando los fragmentos por altura.
  function pdfLines(items) {
    var rows = [];
    items.forEach(function (it) {
      if (!it.str || !it.str.trim()) return;
      var y = Math.round(it.transform[5]), x = it.transform[4];
      var r = rows.filter(function (q) { return Math.abs(q.y - y) <= 2; })[0];
      if (!r) { r = { y: y, parts: [] }; rows.push(r); }
      r.parts.push({ x: x, s: it.str.trim() });
    });
    rows.sort(function (a, b) { return b.y - a.y; });
    return rows.map(function (r) { return r.parts.sort(function (a, b) { return a.x - b.x; }).map(function (p) { return p.s; }).join("  |  "); }).join("\n");
  }
  function pdfToInputs(file, maxImages) {
    return ensurePdf().then(function (lib) {
      if (!lib) throw new Error("No se pudo cargar el lector de PDF.");
      return file.arrayBuffer().then(function (buf) { return lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise; });
    }).then(function (doc) {
      var n = Math.min(doc.numPages, 12), texts = [], p = Promise.resolve();
      for (var i = 1; i <= n; i++) (function (k) { p = p.then(function () { return doc.getPage(k).then(function (pg) { return pg.getTextContent().then(function (tc) { texts.push(pdfLines(tc.items)); }); }); }); })(i);
      return p.then(function () {
        var text = texts.join("\n\n--- página siguiente ---\n\n");
        if (text.replace(/\s/g, "").length > 120) return { text: text.slice(0, 40000), images: [], pages: doc.numPages };
        var imgs = [], q = Promise.resolve();
        for (var j = 1; j <= Math.min(doc.numPages, maxImages || 3); j++) (function (k) {
          q = q.then(function () { return doc.getPage(k).then(function (pg) { var vp = pg.getViewport({ scale: 2 }), cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height; return pg.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise.then(function () { return new Promise(function (r) { cv.toBlob(function (b) { imgs.push(b); r(); }, "image/png"); }); }); }); });
        })(j);
        return q.then(function () { return { text: "", images: imgs, pages: doc.numPages, scanned: true }; });
      });
    });
  }

  /* ================= IMPORTAR CON IA (captura o PDF) ================= */
  function aiPrompt(kind, broker, text) {
    var modo = kind === "holdings"
      ? 'El documento muestra TENENCIAS actuales (lo que hay en la cuenta). Devolvé una fila por activo con tipo "saldo_inicial": cantidad = cantidad o nominales; precio = PRECIO PROMEDIO DE COMPRA (PPC), nunca el precio actual; moneda = la del PPC. Si el PPC no figura, dejá precio en null y avisalo en advertencias. Dejá fecha vacía. No incluyas el saldo de efectivo.'
      : "El documento muestra OPERACIONES (boletos, comprobantes o movimientos de la cuenta). Devolvé una fila por operación.";
    return "Sos un asistente que extrae datos de documentos de brokers argentinos (" + broker + "). " + modo + "\n\n" +
      "Reglas:\n- Solo datos visibles en el documento. Nunca inventes ni completes un dato que no esté.\n" +
      "- Números en formato argentino: punto = miles, coma = decimales (\"1.968,40\" = 1968.40). Devolvelos como números JSON sin signo.\n" +
      "- Fechas como AAAA-MM-DD (convertí desde día/mes/año).\n" +
      "- tipo: uno de compra, venta, dividendo, renta, amortizacion, deposito, retiro, comision, compra_dolar, venta_dolar, saldo_inicial.\n" +
      "- activo: el ticker (ej. NVDA, GD35D, GGAL). precio: por unidad (en bonos, por cada 100 nominales). importe: monto total. comision: comisiones + derechos + IVA si figuran, si no 0.\n" +
      "- moneda: ARS, USD (dólar MEP o \"US$\") o USD_CABLE (dólar cable o exterior).\n" +
      "- Para compra_dolar o venta_dolar: cantidad = dólares, importe = pesos.\n" +
      "- Si algo no es una operación de esos tipos (caución, transferencia de títulos, etc.), no lo incluyas y mencionalo en advertencias.\n" +
      "Respondé SOLO con JSON con esta forma: {\"filas\":[{\"fecha\":\"2026-10-01\",\"tipo\":\"compra\",\"activo\":\"NVDA\",\"cantidad\":5,\"precio\":15600,\"importe\":78000,\"comision\":0,\"moneda\":\"ARS\",\"nota\":\"Boleto 123\"}],\"advertencias\":[\"...\"]}" +
      (text ? "\n\nTEXTO DEL DOCUMENTO (extraído de un PDF; las columnas están separadas por |):\n" + text : "\n\nEl documento está en las imágenes adjuntas.");
  }
  function aiAddFiles(files) {
    var I = S.imp, max = AI.limits && AI.limits.images ? AI.limits.images.maxCount : 0;
    Array.prototype.forEach.call(files, function (f) {
      if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name || "")) { I.aiFiles = I.aiFiles.filter(function (x) { return !x.pdf; }); I.aiFiles.push({ file: f, name: f.name || "documento.pdf", pdf: true }); return; }
      if (!/^image\//.test(f.type)) return toast((f.name || "Archivo") + ": solo imágenes o PDF.", true);
      if (!max) return toast(AI_ERR.images_unavailable, true);
      if (I.aiFiles.filter(function (x) { return !x.pdf; }).length >= (max || 5)) return toast("Máximo " + (max || 5) + " imágenes por lectura.", true);
      I.aiFiles.push({ file: f, name: f.name || "captura.png", url: URL.createObjectURL(f) });
    });
    render();
  }
  function aiRead() {
    var I = S.imp;
    if (!AI.sample) return toast("La IA no está disponible en esta vista.", true);
    if (!I.aiFiles.length) return toast("Agregá una captura o un PDF.", true);
    var imgs = I.aiFiles.filter(function (x) { return !x.pdf; }).map(function (x) { return x.file; });
    var pdf = I.aiFiles.filter(function (x) { return x.pdf; })[0];
    if (imgs.length && !(AI.limits && AI.limits.images)) return toast(AI_ERR.images_unavailable, true);
    I.aiBusy = true; I.aiStatus = pdf ? "Leyendo el PDF…" : "La IA está leyendo las imágenes…"; render();
    var prep = pdf ? pdfToInputs(pdf.file, AI.limits && AI.limits.images ? AI.limits.images.maxCount : 0) : Promise.resolve({ text: "", images: [] });
    prep.then(function (inp) {
      var images = imgs.concat(inp.images || []);
      if (pdf && inp.scanned && !images.length) throw { code: "images_unavailable" };
      I.aiStatus = "La IA está leyendo " + (inp.text ? "el texto del PDF" : images.length + " imagen" + (images.length > 1 ? "es" : "")) + "… (puede tardar hasta un minuto)"; render();
      var opts = { modelTier: "default", cache: false };
      if (images.length) opts.images = images;
      return AI.sample.json(aiPrompt(I.aiKind, I.broker, inp.text), opts);
    }).then(function (res) {
      var rows = Importer.aiRows(res, { fecha: I.aiKind === "holdings" ? I.aiDate : "", forceOpening: I.aiKind === "holdings" });
      I.aiBusy = false; I.aiStatus = "";
      if (rows.length <= 1) { toast("La IA no encontró operaciones en el documento.", true); I.aiWarnings = (res && res.advertencias) || []; render(); return; }
      I.rows = rows; I.header = 0; I.map = Object.assign({}, Importer.AI_MAP); I.typeMap = Object.assign({}, Importer.AI_TYPES); I.order = "dmy";
      I.source = "ia"; I.fileName = I.aiFiles.map(function (x) { return x.name; }).join(", "); I.include = {}; I.newAssets = {}; I.sym = {};
      I.aiWarnings = (res && Array.isArray(res.advertencias)) ? res.advertencias.map(String) : [];
      render();
    }).catch(function (e) { I.aiBusy = false; I.aiStatus = ""; toast(e && e.code ? aiErr(e) : ("No se pudo leer: " + (e && e.message || e)), true); render(); });
  }
  function aiPanel() {
    var I = S.imp, max = AI.limits && AI.limits.images ? AI.limits.images.maxCount : 0;
    var h = '<section class="panel"><div class="sec-title" style="margin-top:0"><h2>1 · Captura o PDF</h2><small>La IA lee el documento y te muestra las operaciones para revisar.</small></div>';
    if (!AI.sample) return h + '<p class="dim">Para leer capturas o PDF con IA, cargá tu clave de Anthropic en <button type="button" class="btn ghost small" data-nav="ajustes" data-aj="cuenta">Ajustes</button>.</p></section>';
    h += '<div class="row3" style="align-items:end"><div class="field"><label for="imp-broker">Broker</label><select id="imp-broker">' + brokersInUse().map(function (b) { return "<option" + (I.broker === b ? " selected" : "") + ">" + esc(b) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="ai-kind">Qué muestra el documento</label><select id="ai-kind"><option value="ops"' + (I.aiKind === "ops" ? " selected" : "") + '>Operaciones (boletos, movimientos)</option><option value="holdings"' + (I.aiKind === "holdings" ? " selected" : "") + ">Tenencias actuales (para saldo inicial)</option></select></div>" +
      (I.aiKind === "holdings" ? '<div class="field"><label for="ai-date">Fecha del saldo inicial</label><input type="date" id="ai-date" value="' + esc(I.aiDate) + '" max="' + today() + '"></div>' : "<div></div>") + "</div>";
    h += '<div class="dropzone" id="ai-drop"><input type="file" id="ai-file" accept="image/png,image/jpeg,image/webp,application/pdf,.pdf" multiple aria-label="Elegir capturas o PDF"><p>Elegí capturas o un PDF del broker' + (max ? " (hasta " + max + " imágenes)" : "") + ". También podés <b>pegar una captura</b> con Ctrl+V.</p>" + (max ? "" : '<p class="dim" style="font-size:13px">En esta vista Claude no permite enviar imágenes a la IA: por ahora solo se leen PDF con texto. Si Claude te pide permiso para imágenes, aceptalo y recargá; si no, abrí la app desde claude.ai en el navegador.</p>') + "</div>";
    if (I.aiFiles.length) h += '<div class="thumbs">' + I.aiFiles.map(function (f, i) { return '<div class="thumb">' + (f.pdf ? '<span class="pdfico">PDF</span>' : '<img src="' + esc(f.url) + '" alt="">') + '<span class="nm">' + esc(f.name) + '</span><button type="button" class="icon-btn" data-act="ai-rm" data-v="' + i + '" aria-label="Quitar ' + esc(f.name) + '">' + ICON.close + "</button></div>"; }).join("") + "</div>";
    h += '<div style="margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button type="button" class="btn upd-btn" data-act="ai-read"' + (I.aiFiles.length && !I.aiBusy ? "" : " disabled") + ">" + (I.aiBusy ? '<span class="spin" style="border-color:rgba(255,255,255,.4);border-top-color:#fff"></span>Leyendo…' : "Leer con IA") + "</button>" + (I.aiStatus ? '<span class="dim" style="font-size:13.5px" role="status">' + esc(I.aiStatus) + "</span>" : "") + "</div>";
    h += '<p class="note">La IA puede equivocarse al leer: revisá cada fila antes de importar. Nada se guarda hasta que confirmes. Usa tu clave de Anthropic (se cobra por uso).</p></section>';
    return h;
  }

  /* ================= ASISTENTE ================= */
  function chatInit() {
    if (!S.chat) S.chat = { turns: [], loaded: false, loading: false, busy: false, stream: "", ctl: null, draft: "", imgs: [], err: "" };
    // Si la vista se dibujó antes de conectar la base, se carga el historial cuando la base esté disponible.
    if (S.chat.loaded || S.chat.loading || !store.db) return;
    S.chat.loading = true;
    store.db.doc("chat/main").get().then(function (s) { if (!S.chat.turns.length) S.chat.turns = (s.exists && s.data().turns) || []; S.chat.loaded = true; S.chat.loading = false; if (S.view === "asistente") render(); }).catch(function () { S.chat.loaded = true; S.chat.loading = false; });
  }
  function chatSave() { var t = S.chat.turns.slice(-40); return store.db.doc("chat/main").set({ turns: t, updatedAt: new Date().toISOString() }).catch(function () { /* el historial es secundario */ }); }
  function r2(x, d) { return isNum(x) ? Math.round(x * Math.pow(10, d == null ? 2 : d)) / Math.pow(10, d == null ? 2 : d) : null; }
  function chatSnapshot() {
    var st = store.state, c = S.calc, t = today(), V = E.variations(st, c.positions.map(function (p) { return p.assetId; }), t), vm = {};
    V.rows.forEach(function (r) { vm[r.id] = r.v; });
    var pos = c.positions.map(function (p) {
      var v = vm[p.assetId] || {}, pv = function (k) { return v[k] && isNum(v[k].pct) ? r2(v[k].pct * 100, 1) : null; };
      return { activo: p.assetId, nombre: p.asset.name || "", tipo: TYPE_LABEL[p.asset.type] || "", lynch: p.asset.lynch || "", bloque: p.asset.block || "", brokers: p.brokers.map(function (b) { return b.broker; }).join(","),
        cantidad: r2(p.qty, 4), ppp_usd: r2(p.ppcUSD, 4), precio: p.price ? p.price.p : null, moneda_precio: p.asset.priceCurrency, fecha_precio: p.price ? p.price.date : null,
        valor_usd: r2(p.valueUSD), peso_pct: isNum(p.weight) ? r2(p.weight * 100, 1) : null, costo_usd: r2(p.costUSD), no_realizado_usd: r2(p.unrealizedUSD), no_realizado_pct: isNum(p.unrealizedUSD) && p.costUSD > 0 ? r2(p.unrealizedUSD / p.costUSD * 100, 1) : null,
        realizado_usd: r2(p.realizedUSD), rentas_usd: r2(p.incomeUSD), desde: p.firstDate, tir_anual_pct: p.daysHeld > 30 && isNum(p.xirr) ? r2(p.xirr * 100, 1) : null,
        var_1s_pct: pv("w1"), var_1m_pct: pv("m1"), var_3m_pct: pv("m3"), var_anio_pct: pv("ytd"), var_12m_pct: pv("y1") };
    });
    var closed = c.closed.map(function (p) { return { activo: p.assetId, desde: p.firstDate, hasta: p.closedDate, invertido_usd: r2(p.investedUSD), resultado_usd: r2(p.totalUSD), resultado_pct: isNum(p.returnPct) ? r2(p.returnPct * 100, 1) : null }; });
    var tt = c.totals;
    return { fecha: t, moneda: "USD MEP", mep: c.fx ? { valor: c.fx.mep, fecha: c.fx.date } : null,
      totales: { total_usd: r2(tt.totalUSD), invertido_usd: r2(tt.valueUSD), efectivo_usd: r2(tt.cashUSD), no_realizado_usd: r2(tt.unrealizedUSD), no_realizado_pct: isNum(tt.unrealizedPct) ? r2(tt.unrealizedPct * 100, 1) : null, realizado_usd: r2(tt.realizedUSD), rentas_usd: r2(tt.incomeUSD), sin_precio: tt.missingPrice },
      posiciones: pos, cerradas: closed, efectivo: c.cash.rows.map(function (r) { return { broker: r.broker, moneda: r.currency, monto: r.amount }; }), errores_de_carga: c.errors.length };
  }
  var CHAT_RULES = "Sos el asistente de Weitblick, la app de seguimiento de la cartera de Julio, inversor retail argentino (estilo value semi-activo, horizonte 10 años, riesgo medio-alto). Respondé en español rioplatense, claro y breve.\n" +
    "Reglas:\n1. Los números salen SOLO de los datos de la app (la foto de abajo y las herramientas). No inventes ni estimes cifras; si un dato no está, decilo.\n" +
    "2. Todo está medido en dólar MEP salvo que se indique otra moneda. Citá fechas de los datos cuando importen (por ejemplo, la fecha del último precio).\n" +
    "3. Nada binario: no digas \"comprá\" ni \"vendé\". Podés describir hechos, riesgos, concentración y qué mirar; la decisión es del inversor. No sos asesor licenciado.\n" +
    "4. Para cálculos usá las herramientas (operaciones, rendimiento por período, renta fija, ficha de un activo) en vez de calcular de memoria. Para novedades usá 'noticias' (informes del Analista, con fecha) y para el porqué de cada posición, 'tesis'. No tenés acceso a internet: si no hay informe, decilo.\n" +
    "5. Si el inversor comparte una imagen (por ejemplo una cotización o un gráfico), analizala en relación con su cartera.\n" +
    "6. Formato: párrafos cortos y, si ayuda, una lista breve. Sin tablas largas.";
  function chatTools() {
    var st = store.state;
    var P = { w1: 1, m1: 1, m3: 1, ytd: 1, y1: 1 };
    return [
      { name: "buscar_operaciones", description: "Lista operaciones cargadas (máximo 60, de la más nueva a la más vieja). Filtros opcionales: activo (ticker), tipo (buy, sell, opening, dividend, coupon, amortization, deposit, withdrawal, exchange, fee, split), desde y hasta (AAAA-MM-DD).",
        inputSchema: { type: "object", properties: { activo: { type: "string" }, tipo: { type: "string" }, desde: { type: "string" }, hasta: { type: "string" } } },
        execute: function (inp) {
          inp = inp || {};
          var l = E.sortOps(st.ops).reverse().filter(function (o) { return (!inp.activo || o.assetId === String(inp.activo).toUpperCase()) && (!inp.tipo || o.type === inp.tipo) && (!inp.desde || o.date >= inp.desde) && (!inp.hasta || o.date <= inp.hasta); });
          return { total: l.length, operaciones: l.slice(0, 60).map(function (o) { var d = describeOp(o); return { fecha: o.date, tipo: OPT[o.type] ? OPT[o.type].label : o.type, activo: o.assetId || null, broker: o.broker, detalle: d.title, monto: d.native != null ? r2(d.native) : null, moneda: o.currency || null, equivalente_usd_mep: r2(d.usd) }; }) };
        } },
      { name: "rendimiento", description: "Rendimiento de lo invertido en un período (w1 = 1 semana, m1 = 1 mes, m3 = 3 meses, ytd = en lo que va del año, y1 = 12 meses), comparado con SPY y con el benchmark del IPS (55% ACWI, 35% AGG, 10% oro), y qué activos explicaron el resultado.",
        inputSchema: { type: "object", properties: { periodo: { type: "string", enum: ["w1", "m1", "m3", "ytd", "y1"] } }, required: ["periodo"] },
        execute: function (inp) {
          var k = inp && P[inp.periodo] ? inp.periodo : "m1", t = today(), from = E.refDates(t)[k];
          var pr = periodReturnM(from, t), b = E.benchReturns(st.bench || {}, from, t);
          return { desde: from, hasta: t, completo: pr.complete, faltan_precios_de: pr.missing, cartera_pct: isNum(pr.pct) ? r2(pr.pct * 100, 2) : null, ganancia_usd: r2(pr.gainUSD), spy_pct: isNum(b.spy) ? r2(b.spy * 100, 2) : null, benchmark_ips_pct: isNum(b.ips) ? r2(b.ips * 100, 2) : null,
            contribucion: pr.contrib.slice(0, 15).map(function (x) { return { activo: x.id, ganancia_usd: r2(x.gainUSD) }; }) };
        } },
      { name: "renta_fija", description: "Bonos y ON: TIR al precio actual, vencimiento, cobros de los próximos 12 meses y cobros que debieron registrarse y faltan.",
        inputSchema: { type: "object", properties: {} },
        execute: function () {
          var t = today(), bonds = S.calc.positions.filter(function (p) { return isBond(p.asset); });
          return { bonos: bonds.map(function (p) { var fl = E.bondFlows(p.asset), y = p.price && fl.length ? E.bondYield(p.asset, p.price.p, p.price.date) : null; return { activo: p.assetId, nominales: p.qty, valor_usd: r2(p.valueUSD), tir_pct: isNum(y) ? r2(y * 100, 2) : null, vencimiento: E.maturity(p.asset), flujo_cargado: fl.length > 0 }; }),
            proximos_cobros: E.expectedPayments(st, t, E.addMonths(t, 12)).map(function (e) { return { fecha: e.date, activo: e.assetId, broker: e.broker, total: r2(e.total), moneda: e.currency }; }),
            cobros_sin_registrar: E.missingCollections(st, t, 400).map(function (e) { return { fecha: e.date, activo: e.assetId, broker: e.broker, total: r2(e.total) }; }) };
        } },
      { name: "noticias", description: "Último informe de noticias y macro del Analista (con fecha y nombre de las fuentes). Filtro opcional: activo (ticker) para traer solo lo de ese activo.",
        inputSchema: { type: "object", properties: { activo: { type: "string" } } },
        execute: function (inp) {
          var id = inp && inp.activo ? String(inp.activo).toUpperCase() : "", reps = (st.reports || []).filter(function (x) { return x.kind !== "tax"; });
          var r = id ? (latestNewsFor(id) || {}).report : reps.filter(function (x) { return x.scope !== "activo"; })[0] || reps[0];
          if (!r) return { error: "Todavía no hay informes del Analista." };
          var srcName = function (ids) { return (ids || []).map(function (k) { var x = (r.sources || []).filter(function (y) { return y.id === k; })[0]; return x ? x.name : k; }); };
          var clean = function (t) { return String(t || "").replace(/\[s\d+(?:\s*,\s*s\d+)*\]/g, "").trim(); };
          return { fecha: (r.createdAt || "").slice(0, 10), periodo: r.period, lo_mas_importante: clean(r.highlight),
            activos: (r.assets || []).filter(function (x) { return !id || x.id === id; }).map(function (x) { return { activo: x.id, texto: clean(x.text), fuentes: srcName(x.src) }; }),
            secciones: id ? [] : (r.sections || []).map(function (sec) { return { titulo: sec.title, bloques: (sec.blocks || []).map(function (b) { return { titulo: b.title, texto: clean(b.text), fuentes: srcName(b.src) }; }) }; }) };
        } },
      { name: "ips", description: "Techos del IPS (máximos independientes por categoría Lynch y bloque, sobre la cartera total): peso actual, techo, margen en US$ y estado; activos sin clasificar o sin techo.",
        inputSchema: { type: "object", properties: {} },
        execute: function () { var r = ipsNow(); return { total_usd: r2(r.totalUSD), fuente: E.IPS_SOURCE, filas: r.rows.map(function (x) { return { categoria: x.label, peso_pct: r2(x.weight * 100, 1), techo_pct: r2(x.max * 100, 0), margen_usd: r2(x.roomUSD), estado: x.status, activos: x.assets.map(function (a) { return a.id; }) }; }), sin_clasificar: r.unclassified, sin_techo: r.noCeiling.map(function (x) { return x.id; }), sin_precio: r.unpriced }; } },
      { name: "tesis", description: "Tesis de activos: la tesis en 2 o 3 líneas, por qué se compró, qué la reafirma, qué la invalida, plazo, niveles de compra y de venta que definió el inversor (con el precio actual y cuánto falta), categoría del IPS, los tres scores (Buffett, Graham, Lynch: nunca se promedian), estado y últimos seguimientos. Filtro opcional: activo. Los niveles son del inversor: describilos, no los conviertas en una orden.",
        inputSchema: { type: "object", properties: { activo: { type: "string" } } },
        execute: function (inp) {
          var id = inp && inp.activo ? String(inp.activo).toUpperCase() : "";
          var l = thesesOf(id || null).filter(function (t) { return id || t.status === "vigente" || t.status === "borrador"; }).slice(0, 12);
          if (!l.length) return { error: id ? "No hay tesis de " + id + "." : "No hay tesis vigentes." };
          return { tesis: l.map(function (t) { var ch = E.viewChangeSince(st, t.assetId, t.date, today()); var aa = st.assets[t.assetId] || {}, lv = E.thesisLevels(st, t, lvOpts()); return { activo: t.assetId, estado: t.status, fecha: t.date, categoria_lynch: aa.lynch || null, bloque_ips: aa.block || null, tesis: t.summary || null, por_que_se_compro: t.why || null, que_la_reafirma: t.reaffirm || [], que_la_invalida: t.invalidate || [], plazo: t.horizon || null, precio_actual: lv.price ? { valor: r2(lv.price.p, 2), fecha: lv.price.date, unidad: lv.label } : null, contra_el_mercado: lv.rel ? { desde: lv.rel.since, indice: benchName(lv.rel.sym), activo_pct: r2(lv.rel.asset * 100, 1), indice_pct: r2(lv.rel.market * 100, 1), relativo_pct: r2(lv.rel.rel * 100, 1) } : null, niveles: lv.levels.map(function (l) { return { tipo: lvName(l), meta: l.mode === "rel" ? (l.side === "buy" ? l.pct + "% contra " + benchName(l.sym) : "+" + l.rate + "% por año contra " + benchName(l.sym) + ", mínimo " + r2(l.min * 100, 2) + "%" + (l.minOwn ? "" : " (general)")) : "precio fijo", hoy_salta_en: isNum(l.p) ? r2(l.p, 2) : null, plazo: l.horizon || null, nota: l.note || null, estado: l.state || "lejos", falta_pct: isNum(l.gap) ? r2(l.gap * 100, 1) : null }; }), historia: t.story, que_tiene_que_ocurrir: t.needs, que_la_invalidaria: t.risks, condiciones: t.review || [], scores: t.scores || {}, sintesis: t.synthesis || null, precio_desde_la_tesis_pct: ch ? r2(ch.pct * 100, 1) : null, ultimo_seguimiento: (t.checks || []).slice(-1)[0] || null }; }) };
        } },
      { name: "ficha_activo", description: "Detalle de un activo: tenencia por broker, PPP, resultados, últimos precios guardados y su flujo de fondos si es un bono.",
        inputSchema: { type: "object", properties: { activo: { type: "string" } }, required: ["activo"] },
        execute: function (inp) {
          var id = String(inp && inp.activo || "").toUpperCase(), a = st.assets[id], s = S.calc.byAsset[id];
          if (!a) return { error: "No existe el activo " + id + " en el catálogo." };
          var ps = Object.keys(st.prices[id] || {}).sort().slice(-10).map(function (d) { return { fecha: d, precio: st.prices[id][d].p, fuente: st.prices[id][d].src || null }; });
          return { activo: id, nombre: a.name || "", tipo: TYPE_LABEL[a.type] || "", ratio: a.ratio || null, lynch: a.lynch || null, bloque: a.block || null,
            brokers: s ? s.brokers.map(function (b) { return { broker: b.broker, cantidad: b.qty, ppp_usd: r2(b.ppcUSD, 4) }; }) : [],
            no_realizado_usd: s ? r2(s.unrealizedUSD) : null, realizado_usd: s ? r2(s.realizedUSD) : null, rentas_usd: s ? r2(s.incomeUSD) : null, ultimos_precios: ps, flujo: E.bondFlows(a).slice(0, 30) };
        } }
    ];
  }
  function mdLite(t) {
    var lines = esc(t).split(/\n/), out = [], inList = false;
    lines.forEach(function (l) {
      var m = l.match(/^\s*([-*•]|\d+\.)\s+(.*)$/);
      if (m) { if (!inList) { out.push("<ul>"); inList = true; } out.push("<li>" + m[2] + "</li>"); return; }
      if (inList) { out.push("</ul>"); inList = false; }
      var hd = l.match(/^#{1,4}\s+(.*)$/);
      out.push(hd ? "<p><b>" + hd[1] + "</b></p>" : (l.trim() ? "<p>" + l + "</p>" : ""));
    });
    if (inList) out.push("</ul>");
    return out.join("").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>");
  }
  var CHIPS = ["¿Cuánto gané o perdí en lo que va del año?", "¿Qué posiciones pesan más y cuánta concentración tengo?", "¿Qué activos cayeron más en el último mes y por cuánto?", "¿Cómo me fue contra SPY y contra mi benchmark en 3 meses?", "¿Qué cobros de bonos tengo en los próximos meses?"];
  function vAsistente() {
    chatInit();
    var C = S.chat, h = ph("Asistente", "Preguntale a Claude sobre tu cartera. Responde con los números de la app y dentro de tu marco: describe, no te dice qué comprar o vender.", C.turns.length ? '<button type="button" class="btn ghost" data-act="chat-clear">Borrar conversación</button>' : "");
    if (!AI.sample) return h + '<div class="empty"><h2>Falta la clave de Anthropic</h2><p>Para usar el asistente, cargá tu clave en Ajustes. Queda guardada solo en este navegador.</p><p><button type="button" class="btn" data-nav="ajustes" data-aj="cuenta">Ir a Ajustes</button></p></div>';
    h += '<div class="chat"><div class="chat-log" id="chat-log" aria-live="polite">';
    if (!C.turns.length && !C.busy) h += '<div class="chat-empty"><p>Probá con alguna de estas preguntas:</p><div class="chips">' + CHIPS.map(function (q) { return '<button type="button" class="chip" data-act="chat-chip">' + esc(q) + "</button>"; }).join("") + "</div></div>";
    C.turns.forEach(function (t) { h += '<div class="msg ' + (t.role === "user" ? "me" : "ai") + '">' + (t.role === "user" ? esc(t.content).replace(/\n/g, "<br>") + (t.imgs ? '<span style="display:block;font-size:12px;opacity:.85">' + t.imgs + " imagen" + (t.imgs > 1 ? "es" : "") + " adjunta" + (t.imgs > 1 ? "s" : "") + "</span>" : "") : mdLite(t.content)) + "</div>"; });
    if (C.busy) h += '<div class="msg ai" id="chat-stream">' + (C.stream ? mdLite(C.stream) : '<span class="dim"><span class="spin"></span>' + esc(C.status || "Pensando…") + "</span>") + "</div>";
    if (C.err) h += '<div class="msg err">' + esc(C.err) + "</div>";
    h += "</div>";
    var canImg = AI.limits && AI.limits.images;
    h += '<form id="chat-form" class="chat-in" novalidate>' + (C.imgs.length ? '<div class="thumbs" style="grid-column:1/-1">' + C.imgs.map(function (f, i) { return '<div class="thumb"><img src="' + esc(f.url) + '" alt=""><span class="nm">' + esc(f.name) + '</span><button type="button" class="icon-btn" data-act="chat-rmimg" data-v="' + i + '" aria-label="Quitar imagen">' + ICON.close + "</button></div>"; }).join("") + "</div>" : "") +
      '<textarea id="chat-text" rows="2" placeholder="Escribí tu pregunta…" aria-label="Pregunta">' + esc(C.draft) + "</textarea>" +
      '<div class="chat-btns">' + (canImg ? '<label class="btn sec small" for="chat-img" title="Adjuntar imagen">Imagen<input type="file" id="chat-img" accept="image/png,image/jpeg,image/webp" multiple class="vh"></label>' : "") +
      (C.busy ? '<button type="button" class="btn sec" data-act="chat-stop">Detener</button>' : '<button type="submit" class="btn">Enviar</button>') + "</div></form>";
    h += '<p class="note">Usa tu clave de Anthropic (se cobra por uso). Las respuestas salen de tus datos cargados; si algo no cierra, revisalo en la pantalla correspondiente.</p></div>';
    return h;
  }
  function chatSend(text) {
    var C = S.chat; text = (text || "").trim();
    if (C.busy) return;
    if (!text && !C.imgs.length) return;
    if (!text) text = "¿Qué ves en esta imagen en relación con mi cartera?";
    var imgs = C.imgs.map(function (x) { return x.file; });
    C.turns.push({ role: "user", content: text, at: new Date().toISOString(), imgs: imgs.length || undefined });
    C.draft = ""; C.imgs = []; C.err = ""; C.busy = true; C.stream = ""; C.status = "Pensando…";
    render(); scrollChat();
    var snap = JSON.stringify(chatSnapshot());
    if (snap.length > 36000) snap = snap.slice(0, 36000) + "…(recortado)";
    var head = { role: "user", content: CHAT_RULES + "\n\nFOTO DE LA CARTERA (datos de la app, " + today() + "):\n" + snap };
    var hist = C.turns.slice(-12).map(function (t) { return { role: t.role, content: t.content.slice(0, 4000) }; });
    var input = [head, { role: "assistant", content: "Entendido. Uso solo esos datos y las herramientas." }].concat(hist);
    var opts = { signal: (C.ctl = new AbortController()).signal, cache: false, modelTier: "default", onText: function (o) { C.stream = o.text; var el = document.getElementById("chat-stream"); if (el) { el.innerHTML = mdLite(o.text); scrollChat(); } } };
    if (AI.limits && AI.limits.tools) opts.tools = chatTools().map(function (tl) { var ex = tl.execute; return Object.assign({}, tl, { execute: function (inp) { C.status = "Consultando " + tl.name.replace(/_/g, " ") + "…"; var el = document.getElementById("chat-stream"); if (el && !C.stream) el.innerHTML = '<span class="dim"><span class="spin"></span>' + esc(C.status) + "</span>"; return ex(inp); } }); });
    if (imgs.length) opts.images = imgs;
    AI.sample(input, opts).then(function (r) {
      C.turns.push({ role: "assistant", content: r.text + (r.truncated ? "\n\n(La respuesta se cortó por largo.)" : ""), at: new Date().toISOString() });
    }).catch(function (e) {
      if (e && e.text) C.turns.push({ role: "assistant", content: e.text + "\n\n(Respuesta interrumpida.)", at: new Date().toISOString() });
      if (!(e && e.code === "cancelled")) C.err = aiErr(e);
    }).then(function () { C.busy = false; C.stream = ""; C.ctl = null; chatSave(); render(); scrollChat(); });
  }
  function scrollChat() { var l = document.getElementById("chat-log"); if (l) l.scrollTop = l.scrollHeight; }

  /* ================= ETAPA 5: ANALISTA (informes y tesis), DIARIO, RESUMEN DEL PERÍODO ================= */
  var EQUITY = ["cedear", "cedear_etf", "accion_ar", "accion_usa"];
  var ST_LABEL = { borrador: ["warn", "Borrador"], vigente: ["ok", "Vigente"], cerrada: ["", "Cerrada"], reemplazada: ["", "Reemplazada"] };
  function analystReady() { var w = store.state.worker; return !!(S.caps.mcp && w && w.analystTriggerId); }
  function lastJobOf(type, pred) { return (store.state.jobs || []).filter(function (j) { return j.type === type && (!pred || pred(j)); })[0] || null; }
  function whenTxt(iso) { if (!iso) return "—"; var d = new Date(iso); return d.toLocaleDateString("es-AR") + " " + d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }); }
  // Texto con citas [s1] o [s1, s3] → enlaces numerados a la fuente
  function citeHtml(text, sources) {
    var map = {}; (sources || []).forEach(function (s, i) { map[s.id] = { n: i + 1, s: s }; });
    return esc(text || "").replace(/\[((?:s\d+)(?:\s*,\s*s\d+)*)\]/g, function (m, ids) {
      return ids.split(/\s*,\s*/).map(function (id) { var x = map[id]; return x ? '<a class="cite" href="' + esc(x.s.url) + '" target="_blank" rel="noopener" title="' + esc(x.s.name || "") + '">' + x.n + "</a>" : ""; }).join("");
    });
  }
  // Nombre legible de una fuente: si viene como id ("s3"), se busca en la lista de fuentes
  function srcLabel(x, sources) { var m = /^s\d+$/.test(String(x || "").trim()) ? (sources || []).filter(function (s) { return s.id === String(x).trim(); })[0] : null; return m ? (m.name || m.url) : (x || ""); }
  function sourcesHtml(sources) {
    if (!sources || !sources.length) return "";
    return '<details class="srcs"><summary>Fuentes (' + sources.length + ")</summary><ol>" + sources.map(function (s) { return '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name || s.url) + "</a>" + (s.date ? ' <span class="dim">· ' + esc(String(s.date).slice(0, 10).split("-").reverse().join("/")) + "</span>" : "") + "</li>"; }).join("") + "</ol></details>";
  }
  function starsHtml(sc, label) {
    var s = sc && isNum(+sc.s) && sc.s !== "" && sc.s != null ? Math.max(0, Math.min(5, Math.round(+sc.s))) : null;
    return '<span class="stars" title="' + esc(label + (s ? ": " + s + " de 5" : ": sin calificar")) + '"><b>' + label + "</b>" + (s ? '<span class="on">' + "★".repeat(s) + '</span><span class="off">' + "★".repeat(5 - s) + "</span>" : '<span class="dim" style="font-size:12px">sin calificar</span>') + "</span>";
  }
  function scoresHtml(t) { var sc = t.scores || {}; return '<span class="scores">' + starsHtml(sc.buffett, "Buffett") + starsHtml(sc.graham, "Graham") + starsHtml(sc.lynch, "Lynch") + "</span>"; }

  // Dispara al Analista con un pedido. kind: "news" | "thesis"
  function requestAnalyst(job, okMsg) {
    var w = store.state.worker;
    if (!S.caps.mcp) return toast("El Analista no está disponible en esta vista. Abrí la app desde Claude.", true);
    if (!w || !w.analystTriggerId) return toast("Falta configurar la tarea del Analista.", true);
    job.status = "pending"; job.requestedAt = new Date().toISOString();
    var jr = null; S.busy = true; render();
    return store.createJob(job).then(function (ref) { jr = ref; return S.caps.mcp.callTool(SERVER, "fire_trigger", { trigger_id: w.analystTriggerId, text: JSON.stringify({ job: ref.path }) }); })
      .then(function () { S.busy = false; S.anaSeen = jr.id; toast(okMsg); render(); })
      .catch(function (e) {
        S.busy = false;
        var msg = (e && MCP_COPY[e.code]) || (e && e.code === "tool_error" ? "No se pudo disparar al Analista: " + (e.message || "") : errMsg(e));
        if (jr) store.markJob(jr.id, { status: "error", error: msg, finishedAt: new Date().toISOString() }).catch(function () { /* */ });
        toast(msg, true); render();
      });
  }
  function watchAnalyst() {
    if (!S.anaSeen) return;
    var j = (store.state.jobs || []).filter(function (x) { return x.id === S.anaSeen; })[0];
    if (!j) return;
    if (j.status === "done") { S.anaSeen = null; toast(j.type === "news" ? "Informe listo" : j.type === "taxrules" ? "Resumen de normas listo (Impuestos)" : "Borrador de tesis listo: revisalo en Tesis de activos"); if (j.reportId) S.ui.repId = j.reportId; }
    else if (j.status === "error") { S.anaSeen = null; toast("El Analista no pudo terminar: " + (j.error || ""), true); }
  }
  function anaBanner(j, what, mins) {
    if (!j) return "";
    if (jobRunning(j) && !jobStale(j)) return '<div class="upd run" role="status"><div class="t"><b><span class="spin" aria-hidden="true"></span>' + (j.status === "running" ? "El Analista está " + what + "…" : "Pedido enviado, esperando al Analista…") + "</b><span>Pedido " + whenTxt(j.requestedAt) + ". Suele tardar " + mins + ". Podés seguir usando la app o cerrarla.</span></div></div>";
    if (jobStale(j)) return '<div class="upd err"><div class="t"><b>El último pedido no terminó</b><span>Pedido ' + whenTxt(j.requestedAt) + ". Podés volver a pedirlo.</span></div></div>";
    if (j.status === "error") return '<div class="upd err"><div class="t"><b>El último pedido falló</b><span>' + esc(j.error || "Sin detalle") + " · " + whenTxt(j.finishedAt || j.requestedAt) + "</span></div></div>";
    return "";
  }
  function newsItem(p) { var a = p.asset || store.state.assets[p.assetId] || {}; var it = { id: p.assetId || a.id, ticker: p.assetId || a.id, name: a.name || "", type: a.type || "otro" }; if (a.underlying) it.underlying = a.underlying; return it; }
  function newsPeriod() { var t = today(), k = S.ui.newsRange || "w1"; return { from: E.refDates(t)[k], to: t }; }
  function requestNews(assetId) {
    if (assetId) {
      var a = store.state.assets[assetId]; if (!a) return;
      return requestAnalyst({ type: "news", scope: "activo", assetId: assetId, period: { from: E.addDays(today(), -30), to: today() }, macro: false, items: [newsItem({ assetId: assetId, asset: a })] }, "Pedido enviado: el Analista busca las noticias de " + assetId + ".");
    }
    var pos = S.calc.positions;
    if (!pos.length) return toast("Primero cargá tus tenencias.", true);
    var per = newsPeriod(), st = store.state;
    var mv = pos.map(function (p) { var v = E.variationView(st, p.assetId, per.from, per.to); return { id: p.assetId, pct: v.pct }; }).filter(function (x) { return isNum(x.pct); }).sort(function (a, b) { return b.pct - a.pct; });
    var movers = mv.slice(0, 5).filter(function (x) { return x.pct > 0; }).concat(mv.slice(-5).filter(function (x) { return x.pct < 0; })).map(function (x) { return { id: x.id, pct: Math.round(x.pct * 1000) / 10 }; });
    return requestAnalyst({ type: "news", scope: "cartera", period: per, macro: true, items: pos.map(newsItem), movers: movers }, "Pedido enviado: el Analista busca noticias y contexto macro. Suele tardar 5 a 15 minutos.");
  }
  function latestNewsFor(id) {
    var r = (store.state.reports || []).filter(function (x) { return (x.assets || []).some(function (y) { return y.id === id; }); })[0];
    if (!r) return null;
    return { report: r, item: r.assets.filter(function (y) { return y.id === id; })[0] };
  }

  /* ---------- Informes ---------- */
  function vInformes() {
    var st = store.state, reps = (st.reports || []).filter(function (x) { return x.kind !== "tax"; }), u = S.ui;
    var j = lastJobOf("news"), run = j && jobRunning(j) && !jobStale(j);
    var acts = '<div class="seg" role="group" aria-label="Período"><button type="button" data-act="news-range" data-v="w1" aria-pressed="' + ((u.newsRange || "w1") === "w1") + '">Última semana</button><button type="button" data-act="news-range" data-v="m1" aria-pressed="' + (u.newsRange === "m1") + '">Último mes</button></div>' +
      '<button type="button" class="btn upd-btn" data-act="news-cartera"' + (run || S.busy || !analystReady() || !S.calc.positions.length ? " disabled" : "") + ">" + (run ? "Buscando…" : "Generar informe") + "</button>";
    var h = ph("Informes", "Noticias de tus activos y contexto macro, investigados por el Analista con fuente y fecha. Se generan solo cuando los pedís.", acts);
    h += anaBanner(j, "buscando noticias de " + ((j && j.items) || []).length + " activos y el contexto macro", "entre 5 y 15 minutos");
    if (!analystReady() && !reps.length) h += '<div class="upd"><div class="t"><b>El Analista no está disponible en esta vista</b><span>Abrí la app desde Claude para pedir informes.</span></div></div>';
    if (!reps.length) return h + '<div class="empty"><h2>Todavía no hay informes</h2><p>Tocá "Generar informe": el Analista busca las novedades de cada activo que tenés (resultados, regulaciones, calificaciones), el contexto de EE.UU. y Argentina, la renta fija y la agenda de la próxima semana. Cada dato queda con su fuente.</p></div>';
    var r = reps.filter(function (x) { return x.id === u.repId; })[0] || reps[0];
    h += '<div class="toolbar"><div class="field" style="max-width:340px"><label for="rep-sel">Informe</label><select id="rep-sel">' + reps.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === r.id ? " selected" : "") + ">" + whenTxt(x.createdAt) + " · " + (x.scope === "activo" ? esc(x.assetId || "un activo") : "Cartera completa") + "</option>"; }).join("") + "</select></div></div>";
    h += reportHtml(r);
    h += u.confirmRep === r.id ? '<div class="confirm" style="margin-top:12px"><span>¿Borrar este informe?</span><button type="button" class="btn danger small" data-act="rep-del" data-id="' + esc(r.id) + '">Borrar</button><button type="button" class="btn sec small" data-act="rep-del-cancel">Cancelar</button></div>' : '<p style="margin-top:14px"><button type="button" class="btn ghost small" data-act="rep-ask-del" data-id="' + esc(r.id) + '">Borrar este informe</button></p>';
    return h;
  }
  function reportHtml(r) {
    if (r.kind !== "tax" && r.scope !== "activo") return reportView(r);
    var src = r.sources || [], h = '<article class="report">';
    h += '<p class="dim" style="margin:0 0 10px;font-size:13.5px">' + (r.kind === "tax" ? "Normas impositivas para " + esc(r.year) + " · generado " + whenTxt(r.createdAt) : (r.scope === "activo" ? "Noticias de " + esc(r.assetId || "") : "Cartera completa") + " · período " + fDate(r.period && r.period.from) + " al " + fDate(r.period && r.period.to) + " · generado " + whenTxt(r.createdAt)) + "</p>";
    if (r.highlight) h += '<div class="hl"><b>Lo más importante</b><p>' + citeHtml(r.highlight, src) + "</p></div>";
    var items = r.assets || [], quiet = items.filter(function (x) { return /^sin news relevante\.?$/i.test(String(x.text || "").trim()); }), news = items.filter(function (x) { return quiet.indexOf(x) < 0; });
    if (items.length) {
      h += '<h2 class="rep-h">Tus activos</h2>';
      if (news.length) h += '<ul class="newslist">' + news.map(function (x) { return '<li><button type="button" class="tk linkish" data-act="open-asset" data-id="' + esc(x.id) + '">' + esc(x.id) + "</button><p>" + citeHtml(x.text, src) + "</p></li>"; }).join("") + "</ul>";
      if (quiet.length) h += '<p class="dim" style="font-size:13.5px">Sin novedades relevantes: ' + quiet.map(function (x) { return esc(x.id); }).join(", ") + ".</p>";
    }
    (r.sections || []).forEach(function (sec) {
      if (!sec.blocks || !sec.blocks.length) return;
      h += '<h2 class="rep-h">' + esc(sec.title || "") + "</h2>" + sec.blocks.map(function (b) { return '<div class="rep-b"><h3>' + esc(b.title || "") + "</h3><p>" + citeHtml(b.text, src) + "</p></div>"; }).join("");
    });
    if (r.notes) h += '<p class="note">Nota del Analista: ' + esc(r.notes) + "</p>";
    h += sourcesHtml(src) + '<p class="note">Informe generado por IA a partir de las fuentes citadas: verificá lo importante en la fuente. No es una recomendación de inversión.</p></article>';
    return h;
  }


  /* Informe de la cartera: los números y gráficos salen del motor de la app; el texto (por qué se movió cada activo y el
     contexto) es del Analista. Así se lee como un tablero con explicaciones, no como una lista de textos. */
  function reportView(r) {
    var st = store.state, src = r.sources || [], per = r.period || {}, to = per.to || (r.createdAt || today()).slice(0, 10), from = per.from || E.addDays(to, -7);
    if (to > today()) to = today();
    var days = E.daysBetween(from, to), perTxt = days <= 8 ? "la semana" : days <= 35 ? "el mes" : "el período";
    var text = {}; (r.assets || []).forEach(function (x) { text[x.id] = x.text; });
    var quiet = function (t) { return !t || /^sin news relevante\.?$/i.test(String(t).trim()); };
    // números del período
    var stt = E.evolutionStats(evoSeries().points, st.bench || {}, from, to) || {};
    var pr = periodReturnM(from, to), gain = {}; (pr.contrib || []).forEach(function (x) { gain[x.id] = x.gainUSD; });
    var ids = {}; S.calc.positions.forEach(function (p) { ids[p.assetId] = 1; }); Object.keys(text).forEach(function (k) { if (st.assets[k]) ids[k] = 1; });
    var rows = Object.keys(ids).map(function (id) {
      var v = st.assets[id] ? E.variationView(st, id, from, to) : { pct: null };
      return { id: id, a: st.assets[id] || {}, pct: v.pct, gain: gain[id], text: text[id] };
    });
    var withPct = rows.filter(function (x) { return isNum(x.pct); }).sort(function (a, b) { return b.pct - a.pct; });
    var ups = withPct.filter(function (x) { return x.pct > 0; }).slice(0, 5), dns = withPct.filter(function (x) { return x.pct < 0; }).slice(-5).reverse();
    var h = '<article class="report rep2">';
    h += '<p class="dim rep-meta">Informe de ' + perTxt + " · " + fDate(from) + " al " + fDate(to) + " · generado " + whenTxt(r.createdAt) + " · " + src.length + " fuentes</p>";
    // 1. resumen en números
    h += '<section class="rep-sec"><h2 class="rep-h">1. Cómo le fue a tu cartera</h2><p class="rep-help">Rendimiento en dólar MEP, sin contar lo que pusiste o sacaste, comparado con lo que habría hecho la misma plata en el S&amp;P 500 y en tu benchmark.</p>';
    if (isNum(stt.twr)) {
      var dS = isNum(stt.spy) ? stt.twr - stt.spy : null;
      h += '<div class="cmp">' + kpi("Tu cartera", fPct(stt.twr), cls(stt.twr), fUSD(stt.gainUSD, { sign: true, dec: 0 }) + " en " + perTxt, "teal") +
        kpi("S&amp;P 500", fPct(stt.spy), cls(stt.spy), isNum(dS) ? (dS >= 0 ? "Le ganaste por " : "Te ganó por ") + fPct(Math.abs(dS)).replace("+", "").replace("%", " p.p.") : "", "amber") +
        kpi("Benchmark IPS", fPct(stt.ips), cls(stt.ips), "55% ACWI · 35% AGG · 10% oro", "violet") + "</div>";
      var pts = evoSeries().points.filter(function (p) { return p.date >= E.addDays(from, -1) && p.date <= to; });
      if (pts.length >= 3) h += '<div class="chartbox evo-box"><div class="legend"><span><i style="background:var(--line-port)"></i>Tu cartera</span><span><i class="dash" style="border-color:var(--line-spy)"></i>S&amp;P 500, misma plata</span><span><i class="dot" style="border-color:var(--line-ips)"></i>Benchmark IPS, misma plata</span><span><i class="dash" style="border-color:var(--line-inv)"></i>Plata puesta</span></div>' + evoTChart("rep", pts, null, 240, evoSeries().points, false) + "</div>";
    } else h += '<p class="dim">Faltan precios del período para calcular el rendimiento.</p>';
    h += "</section>";
    // 2. lo más importante
    if (r.highlight) h += '<section class="rep-sec"><h2 class="rep-h">2. Lo más importante</h2><div class="hl"><p>' + citeHtml(r.highlight, src) + "</p></div></section>";
    // 3. movers con explicación
    var moverCard = function (x) {
      var w = Math.min(100, Math.abs(x.pct) / Math.max(0.0001, Math.abs((x.pct > 0 ? ups[0] : dns[0]).pct)) * 100);
      return '<li class="mover"><div class="mtop"><button type="button" class="tk linkish" data-act="open-asset" data-id="' + esc(x.id) + '">' + esc(x.id) + '</button><span class="mname">' + esc(x.a.name || "") + '</span><span class="num mpct ' + cls(x.pct) + '">' + fPct(x.pct) + '</span></div><div class="mbar"><i class="' + (x.pct >= 0 ? "pos" : "neg") + '" style="width:' + w.toFixed(0) + '%"></i></div>' +
        (isNum(x.gain) ? '<div class="mgain">En tu cartera: <b class="' + cls(x.gain) + '">' + fUSD(x.gain, { sign: true, dec: 0 }) + "</b></div>" : "") +
        '<p class="mwhy">' + (quiet(x.text) ? '<span class="dim">Sin noticias relevantes: el movimiento acompañó al mercado o al sector.</span>' : citeHtml(x.text, src)) + "</p></li>";
    };
    h += '<section class="rep-sec"><h2 class="rep-h">3. Qué subió y qué bajó, y por qué</h2><p class="rep-help">Variación del precio en ' + perTxt + ' (CEDEARs: activo de origen en EE.UU., en US$; resto: dólar MEP; no es tu resultado: “en tu cartera” es cuánto ganaste o perdiste con lo que tenés). La explicación es del Analista, con fuente.</p>';
    h += '<div class="movers2"><div><h3 class="up">Más subieron</h3>' + (ups.length ? '<ul class="mlist">' + ups.map(moverCard).join("") + "</ul>" : '<p class="dim">Ninguno subió.</p>') + "</div>" +
      '<div><h3 class="dn">Más bajaron</h3>' + (dns.length ? '<ul class="mlist">' + dns.map(moverCard).join("") + "</ul>" : '<p class="dim">Ninguno bajó.</p>') + "</div></div></section>";
    // 4. el resto
    var shown = {}; ups.concat(dns).forEach(function (x) { shown[x.id] = 1; });
    var rest = rows.filter(function (x) { return !shown[x.id]; }).sort(function (a, b) { return (isNum(b.pct) ? b.pct : -9) - (isNum(a.pct) ? a.pct : -9); });
    if (rest.length) {
      var withNews = rest.filter(function (x) { return !quiet(x.text); });
      h += '<section class="rep-sec"><h2 class="rep-h">4. El resto de tus activos</h2><p class="rep-help">' + withNews.length + " con novedades · " + (rest.length - withNews.length) + " sin noticias relevantes.</p>";
      h += '<div class="tw" tabindex="0"><table class="rep-rest"><thead><tr><th class="l">Activo</th><th>Precio en ' + perTxt + "</th><th>En tu cartera</th><th class=\"l\">Novedad</th></tr></thead><tbody>" + rest.map(function (x) {
        return '<tr><td class="l"><button type="button" class="tk linkish" data-act="open-asset" data-id="' + esc(x.id) + '">' + esc(x.id) + '</button></td><td class="num ' + cls(x.pct) + '">' + fPct(x.pct) + '</td><td class="num ' + cls(x.gain) + '">' + (isNum(x.gain) ? fUSD(x.gain, { sign: true, dec: 0 }) : "—") + '</td><td class="l rep-news">' + (quiet(x.text) ? '<span class="dim">—</span>' : citeHtml(x.text, src)) + "</td></tr>";
      }).join("") + "</tbody></table></div></section>";
    }
    // 5. contexto
    var secs = (r.sections || []).filter(function (x) { return x.blocks && x.blocks.length; });
    if (secs.length) {
      h += '<section class="rep-sec"><h2 class="rep-h">5. Contexto</h2><p class="rep-help">Lo que pasó afuera de tu cartera y puede afectarla: EE.UU., Argentina, renta fija y lo que viene.</p>';
      secs.forEach(function (sec) {
        h += '<h3 class="rep-h3">' + esc(sec.title || "") + '</h3><div class="ctx-grid">' + sec.blocks.map(function (b) { return '<div class="ctx"><h4>' + esc(b.title || "") + "</h4><p>" + citeHtml(b.text, src) + "</p></div>"; }).join("") + "</div>";
      });
      h += "</section>";
    }
    if (r.notes) h += '<p class="note">Nota del Analista: ' + esc(r.notes) + "</p>";
    h += sourcesHtml(src);
    h += '<p class="note">Los números (rendimientos, variaciones, ganancias y gráficos) los calcula la app con tus operaciones y precios. Los textos los escribe el Analista (IA) a partir de las fuentes citadas: verificá lo importante en la fuente. No es una recomendación de inversión.</p></article>';
    return h;
  }

  /* ---------- Diario: tesis y revisiones ---------- */
  /* ---------- Etapa 17/17.1: niveles de las tesis (relativos al mercado o precio fijo) y alertas ---------- */
  function alertMargin() { var v = (store.state.settings || {}).thesisAlertPct; return v !== undefined && v !== null && v !== "" && isNum(+v) && +v >= 0 ? +v / 100 : 0.10; }
  function minRelPct() { var v = (store.state.settings || {}).thesisMinRelPct; return v !== undefined && v !== null && v !== "" && isNum(+v) && +v >= 0 ? +v / 100 : 0.05; }
  function lvOpts() { return { margin: alertMargin(), minRel: minRelPct(), today: today() }; }
  function thesisAlertsNow() { return memo("thal:" + today(), [store.state.theses, store.state.settings, store.state.origin, store.state.px], function () { return E.thesisAlerts(store.state, store.state.theses || {}, lvOpts()); }); }
  function benchName(sym) { return !sym || sym === "SPY" ? "S&P 500" : sym; }
  function unitTxt(kind) { return kind === "mep" ? "US$ MEP" : "US$"; }
  function lvPrice(p, kind) { return isNum(p) ? unitTxt(kind) + " " + fNum(p, 2) : "—"; }
  function lvName(l) { return l.side === "buy" ? "Compra" : l.kind === "parcial" ? "Venta parcial" : l.kind === "alerta" ? "Alerta lejana" : "Venta"; }
  function lvGoal(l) {
    if (l.mode !== "rel") return "Precio fijo" + (l.horizon ? " · " + esc(l.horizon) : "");
    var mn = l.side === "sell" && isNum(l.min) ? " · mínimo " + fNum(l.min * 100, 0, 2) + "%" + (l.minOwn ? "" : " (general)") : "";
    return (l.side === "buy" ? fPct(l.pct / 100, 0) : fPct(l.rate / 100, 0) + " por año") + mn + " · contra el " + esc(benchName(l.sym)) + (l.ref ? " desde el " + fDate(l.ref.date) : "");
  }
  function lvStateTxt(l) {
    if (!l.state) return null;
    if (l.side === "buy") return l.state === "zona" ? ["ok", "En tu zona de compra"] : ["warn", "Cerca de tu nivel de compra"];
    var n = l.kind === "parcial" ? "venta parcial" : l.kind === "alerta" ? "alerta" : "venta";
    return l.state === "superado" ? ["ok", "Pasó tu nivel de " + n] : ["warn", "Cerca de tu nivel de " + n];
  }
  function distTxt(l) {
    if (!isNum(l.price)) return "sin precio";
    if (!isNum(l.p)) return "falta el dato del índice";
    if (l.state === "zona" || l.state === "superado") return "ya está " + fNum(Math.abs(l.vsLevel) * 100, 1) + "% " + (l.side === "buy" ? "por debajo" : "por encima");
    return "tiene que " + (l.side === "buy" ? "bajar " : "subir ") + fNum(l.gap * 100, 1) + "%";
  }
  function relTxt(rel, sym) {
    if (!rel) return "";
    return "Desde el " + fDate(rel.since) + ": " + esc(sym) + " " + fPct(rel.asset) + ", " + esc(benchName(rel.sym)) + " " + fPct(rel.market) + " → <b>" + fPct(rel.rel) + " contra el mercado</b>" + (isNum(rel.ann) ? " (" + fPct(rel.ann) + " por año)" : "");
  }
  function thSummary(t) { return t.summary || t.story || ""; }
  function blockTxt(a) { var b = E.normBlock(a && a.block); return b ? b + (b === E.EM_BLOCK ? " · " + E.emSubOf(a) : "") : ""; }
  // Tabla de niveles de una tesis: meta, precio en el que salta hoy, estado y cuánto falta (compact: para la ficha del activo)
  function levelsHtml(t, compact) {
    var r = E.thesisLevels(store.state, t, lvOpts());
    if (!r.levels.length) return '<p class="dim" style="margin:0;font-size:13.5px">Sin niveles de compra ni de venta. Editá la tesis para cargarlos' + (compact ? "" : ": con ellos Inicio te avisa cuando el precio se acerca") + ".</p>";
    var anyRel = r.levels.some(function (l) { return l.mode === "rel"; });
    var head = '<p class="dim" style="margin:0 0 6px;font-size:13px">Precio actual: <b>' + (r.price ? lvPrice(r.price.p, r.kind) + "</b> (" + esc(r.label) + ", " + fDate(r.price.date) + ")" : "sin precio</b>") + (r.rel ? "<br>" + relTxt(r.rel, t.assetId) : "") + "</p>";
    var tb = '<div class="tw" tabindex="0"><table class="lvtable"><thead><tr><th class="l">Nivel</th><th class="l">Meta</th><th>Hoy salta en</th><th class="l">Estado</th>' + (compact ? "" : '<th class="l">Nota</th>') + "</tr></thead><tbody>" +
      r.levels.map(function (l) { var st = lvStateTxt(l); return '<tr><td class="l">' + lvName(l) + '</td><td class="l lvgoal">' + lvGoal(l) + '</td><td class="num">' + lvPrice(l.p, r.kind) + '</td><td class="l">' + (st ? '<span class="pill ' + st[0] + '">' + esc(st[1]) + "</span> " : "") + '<span class="dim">' + distTxt(l) + "</span></td>" + (compact ? "" : '<td class="l dim">' + esc(l.note || "") + "</td>") + "</tr>"; }).join("") + "</tbody></table></div>";
    var foot = compact ? "" : '<p class="note" style="margin:6px 0 0">' + (anyRel ? "Los niveles relativos se mueven con el " + esc(benchName(r.bench)) + " y, en la venta, con el tiempo al ritmo anual que pusiste, con el mínimo de cada nivel (el general es " + fNum(r.minRel * 100, 0, 2) + "% contra el mercado). " : "") + "«Hoy salta en» es el precio del activo que hoy dispara el nivel.</p>" +
      (anyRel && t.id ? '<button type="button" class="btn sec small" style="margin-top:8px" data-act="thesis-reref" data-id="' + esc(t.id) + '">Empezar de nuevo desde hoy</button>' : "");
    return head + tb + foot;
  }
  function levelsChips(t) {
    var r = E.thesisLevels(store.state, t, lvOpts());
    if (!r.levels.length) return '<div class="meta dim">Sin niveles de precio</div>';
    return '<div class="meta lvchips">' + r.levels.map(function (l) { var st = lvStateTxt(l); return '<span class="lvchip' + (st ? " " + st[0] : "") + '">' + lvName(l) + " " + lvPrice(l.p, r.kind) + "</span>"; }).join("") + "</div>";
  }
  function thesisAlertBlock() {
    var al = thesisAlertsNow(); if (!al.length) return "";
    var h = '<section class="panel talert"><div class="sec-title" style="margin-top:0"><h2>Alertas de tesis</h2><small>' + al.length + " nivel" + (al.length > 1 ? "es" : "") + " cerca o alcanzado" + (al.length > 1 ? "s" : "") + '</small></div><ul class="tal-list">';
    al.slice(0, 6).forEach(function (l) {
      var st = lvStateTxt(l);
      h += '<li><button type="button" class="tal" data-act="thesis-open" data-id="' + esc(l.thesisId) + '"><span class="tk">' + esc(l.assetId) + '</span><span class="pill ' + st[0] + '">' + esc(st[1]) + '</span><span class="tal-d"><b>' + lvName(l) + " en " + lvPrice(l.p, l.unit) + "</b>" + (l.mode === "rel" ? " (" + lvGoal(l) + ")" : l.horizon ? " (" + esc(l.horizon) + ")" : "") + " · precio " + lvPrice(l.price, l.unit) + " del " + fDate(l.date) + " · " + distTxt(l) + (l.status === "borrador" ? " · tesis en borrador" : "") + "</span></button></li>";
    });
    return h + '</ul><p class="note" style="margin:8px 0 0">' + (al.length > 6 ? '<button type="button" class="linkbtn" data-act="seg-all">Ver todas (' + al.length + ")</button> · " : '<button type="button" class="linkbtn" data-act="seg-all">Ver el seguimiento de activos</button> · ') + "Son los niveles de cada tesis; avisa a menos de " + fNum(alertMargin() * 100, 0) + "% (se cambia en Ajustes). Es un recordatorio de tu plan, no una recomendación.</p></section>";
  }
  // Seguimiento de activos: una barra por activo entre su piso de compra y su techo de venta (los precios que hoy disparan cada nivel)
  function segRows() {
    var st = store.state, act = E.activeTheses(st.theses || {}), rows = [], none = [], noneId = {};
    Object.keys(act).forEach(function (id) {
      var t = act[id], r = E.thesisLevels(st, t, lvOpts());
      var buys = r.levels.filter(function (l) { return l.side === "buy" && l.p > 0; }), sells = r.levels.filter(function (l) { return l.side === "sell" && l.p > 0; });
      if (!buys.length && !sells.length) { none.push(id); noneId[id] = t.id; return; }
      var fl = buys.length ? buys.reduce(function (a, b) { return b.p > a.p ? b : a; }) : null, ce = sells.length ? sells.reduce(function (a, b) { return b.p < a.p ? b : a; }) : null;
      var gaps = r.levels.filter(function (l) { return isNum(l.gap); }).map(function (l) { return l.gap; });
      rows.push({ id: id, t: t, r: r, floor: fl, ceil: ce, state: r.levels.some(function (l) { return l.state && l.state !== "cerca"; }) ? 0 : r.levels.some(function (l) { return l.state; }) ? 1 : 2, gap: gaps.length ? Math.min.apply(null, gaps) : 9,
        nearBuy: buys.some(function (l) { return l.state; }), nearSell: sells.some(function (l) { return l.state; }) });
    });
    rows.sort(function (a, b) { return a.state - b.state || a.gap - b.gap || (a.id < b.id ? -1 : 1); });
    return { rows: rows, none: none.sort(), noneId: noneId };
  }
  function segBar(x) {
    var P = x.r.price ? x.r.price.p : null, m = alertMargin();
    if (!(P > 0)) return '<div class="sgbar empty"><span class="dim">Sin precio</span></div>';
    var lo = x.floor ? x.floor.p : P * P / x.ceil.p, hi = x.ceil ? x.ceil.p : P * P / x.floor.p;
    if (!(hi > lo)) { lo = Math.min(lo, hi) * 0.9; hi = Math.max(lo, hi) * 1.1; }
    var pos = function (v) { return Math.max(0, Math.min(1, Math.log(v / lo) / Math.log(hi / lo))); };
    var pm = pos(P), out = P < lo || P > hi;
    var zB = x.floor ? '<i class="zb" style="width:' + (pos(lo * (1 + m)) * 100).toFixed(1) + '%"></i>' : "", zS = x.ceil ? '<i class="zs" style="left:' + (pos(hi * (1 - m)) * 100).toFixed(1) + '%"></i>' : "";
    var lbl = (x.floor ? "a " + fNum(x.floor.gap * 100, 1) + "% de la compra" : "sin nivel de compra") + " y " + (x.ceil ? "a " + fNum(x.ceil.gap * 100, 1) + "% de la venta" : "sin nivel de venta");
    return '<div class="sgbar" role="img" aria-label="' + esc("Precio " + lbl) + '">' + zB + zS + '<b class="mk' + (out ? " out" : "") + '" style="left:' + (pm * 100).toFixed(1) + '%"></b></div>';
  }
  // Buscador y filtros de Tesis de activos (los mismos para el seguimiento y para la lista de tesis)
  function thFilter() { return S.ui.thF || (S.ui.thF = { q: "", lynch: "", status: "" }); }
  function thNorm(x) { return String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim(); }
  // Orden del resultado: 0 ticker exacto, 1 empieza el ticker, 2 empieza una palabra del nombre, 3 aparece adentro (desde 3 letras); -1 no coincide
  function thRank(id) {
    var q = thNorm(thFilter().q), a = store.state.assets[id] || {}; if (!q) return 0;
    var tk = [id, a.underlying].map(thNorm).filter(Boolean), nm = thNorm(a.name);
    if (tk.indexOf(q) >= 0) return 0;
    if (tk.some(function (x) { return x.indexOf(q) === 0; })) return 1;
    if ((" " + nm).indexOf(" " + q) >= 0) return 2;
    return q.length >= 3 && tk.concat(nm).some(function (x) { return x.indexOf(q) >= 0; }) ? 3 : -1;
  }
  function thPass(id) { var f = thFilter(), l = (store.state.assets[id] || {}).lynch || ""; return thRank(id) >= 0 && (!f.lynch || (f.lynch === "__sin" ? !l : l === f.lynch)); }
  function thPick(rows, idOf) { return rows.filter(function (x) { return thPass(idOf(x)); }).map(function (x, i) { return [x, thRank(idOf(x)), i]; }).sort(function (a, b) { return a[1] - b[1] || a[2] - b[2]; }).map(function (x) { return x[0]; }); }
  function thFiltered() { var f = thFilter(); return !!(thNorm(f.q) || f.lynch || (f.status && S.ui.diarioTab === "tesis")); }
  function thTools(ids, shown, total, withStatus) {
    var f = thFilter(), cats = {}, opt = function (v, t, cur) { return '<option value="' + esc(v) + '"' + (cur === v ? " selected" : "") + ">" + esc(t) + "</option>"; };
    ids.forEach(function (id) { cats[(store.state.assets[id] || {}).lynch || "__sin"] = 1; });
    if (f.lynch) cats[f.lynch] = 1;
    return '<div class="toolbar thtools" role="search"><input type="search" id="tf-q" autocomplete="off" spellcheck="false" placeholder="Buscar activo: ticker o nombre" aria-label="Buscar activo por ticker o nombre" value="' + esc(f.q) + '">' +
      '<select id="tf-lynch" aria-label="Filtrar por categoría">' + opt("", "Todas las categorías", f.lynch) + Object.keys(cats).sort().map(function (c) { return opt(c, c === "__sin" ? "Sin categoría" : c, f.lynch); }).join("") + "</select>" +
      (withStatus ? '<select id="tf-status" aria-label="Filtrar por estado">' + [["", "Todos los estados"], ["borrador", "Borradores"], ["vigente", "Vigentes"], ["cerrada", "Cerradas"], ["reemplazada", "Reemplazadas"]].map(function (o) { return opt(o[0], o[1], f.status); }).join("") + "</select>" : "") +
      '<span class="dim thcount" role="status">' + (shown === total ? total : shown + " de " + total) + (withStatus ? " tesis" : total === 1 ? " activo" : " activos") + "</span>" +
      (thFiltered() ? '<button type="button" class="linkbtn" data-act="th-clear">Limpiar</button>' : "") + "</div>";
  }
  function thEmpty() { var q = thFilter().q.trim(); return '<p class="dim thnone">' + (q ? "Ningún activo coincide con «" + esc(q) + "»" : "Ningún activo coincide") + " con los filtros elegidos. " + '<button type="button" class="linkbtn" data-act="th-clear">Limpiar la búsqueda</button></p>'; }
  function segView() {
    var sg = segRows(), f = S.ui.segFilter || "todos", near = sg.rows.filter(function (x) { return f === "compra" ? x.nearBuy : f === "venta" ? x.nearSell : true; });
    var rowId = function (x) { return x.id; }, u = thPick(near, rowId), none = sg.none.filter(thPass);
    var h = '<p class="dim" style="margin:0 0 10px;font-size:13.5px">Dónde está el precio de cada activo entre su piso de compra (izquierda) y su techo de venta (derecha). Los niveles relativos se mueven con el mercado y con el tiempo; las zonas de color marcan el ' + fNum(alertMargin() * 100, 0) + '% de aviso.</p>';
    h += '<div class="seg" style="margin-bottom:10px" role="group" aria-label="Filtrar">' + [["todos", "Todos"], ["compra", "Cerca de compra"], ["venta", "Cerca de venta"]].map(function (o) { return '<button type="button" data-act="seg-filter" data-v="' + o[0] + '" aria-pressed="' + (f === o[0]) + '">' + o[1] + "</button>"; }).join("") + "</div>";
    if (!sg.rows.length) return h + '<div class="empty"><h2>Todavía no hay niveles</h2><p>Cargá en cada tesis tu nivel de compra y tus niveles de venta: acá vas a ver qué tan cerca está cada activo.</p></div>';
    h += thTools(sg.rows.map(rowId), u.length, sg.rows.length, false);
    if (near.length && !u.length) h += none.length ? "" : thEmpty();
    else if (!u.length) h += '<p class="dim">Ningún activo cerca de ' + (f === "compra" ? "su nivel de compra" : "su nivel de venta") + ".</p>";
    h += '<ul class="sglist">' + u.map(function (x) {
      var r = x.r, P = r.price ? r.price.p : null, stB = x.floor && lvStateTxt(x.floor), stS = x.ceil && lvStateTxt(x.ceil);
      return '<li><button type="button" class="sgrow" data-act="thesis-open" data-id="' + esc(x.t.id) + '"><span class="sg-h"><span class="tk">' + esc(x.id) + '</span><span class="sg-p">' + lvPrice(P, r.kind) + (r.price ? ' <small class="dim">' + fDate(r.price.date) + "</small>" : "") + "</span>" + (x.t.status === "borrador" ? '<span class="pill">Borrador</span>' : "") + "</span>" +
        segBar(x) +
        '<span class="sg-l"><span class="' + (stB ? stB[0] : "dim") + '">' + (x.floor ? "Compra " + lvPrice(x.floor.p, r.kind) + " · " + distTxt(x.floor) : "Sin nivel de compra") + '</span><span class="' + (stS ? stS[0] : "dim") + '" style="text-align:right">' + (x.ceil ? lvName(x.ceil) + " " + lvPrice(x.ceil.p, r.kind) + " · " + distTxt(x.ceil) : "Sin nivel de venta") + "</span></span>" +
        (r.rel ? '<span class="sg-r dim">' + relTxt(r.rel, x.id) + "</span>" : "") + "</button></li>";
    }).join("") + "</ul>";
    if (none.length) h += '<p class="note">Tesis sin niveles: ' + none.map(function (id) { return '<button type="button" class="linkbtn" data-act="thesis-open" data-id="' + esc(sg.noneId[id]) + '">' + esc(id) + "</button>"; }).join(", ") + ".</p>";
    return h;
  }
  function thesesOf(id) { return Object.keys(store.state.theses || {}).map(function (k) { return store.state.theses[k]; }).filter(function (t) { return !id || t.assetId === id; }).sort(function (a, b) { return (b.date || "") < (a.date || "") ? -1 : (b.date || "") > (a.date || "") ? 1 : ((b.createdAt || "") < (a.createdAt || "") ? -1 : 1); }); }
  function currentThesis(id) { return thesesOf(id).filter(function (t) { return t.status === "vigente"; })[0] || null; }
  function reviewKey(p) { return "rev-" + String(p.assetId).toLowerCase() + "-" + String(p.closedDate || "").replace(/-/g, ""); }
  function thesisCard(t) {
    var a = store.state.assets[t.assetId] || {}, ch = E.viewChangeSince(store.state, t.assetId, t.date, today()), stl = ST_LABEL[t.status] || ["", t.status];
    return '<li class="tcard" data-act="thesis-open" data-id="' + esc(t.id) + '" tabindex="0"><div class="top"><span class="tk">' + esc(t.assetId) + "</span>" + '<span class="pill ' + stl[0] + '">' + stl[1] + "</span>" + (t.origin === "analista" ? '<span class="pill">Del Analista</span>' : "") + '<span class="dim" style="margin-left:auto;font-size:13px">' + fDate(t.date) + "</span></div>" +
      '<div class="meta">' + esc([a.name, a.lynch, blockTxt(a)].filter(Boolean).join(" · ")) + "</div>" + scoresHtml(t) +
      (thSummary(t) ? '<p class="story">' + esc(String(thSummary(t)).slice(0, 220)) + (String(thSummary(t)).length > 220 ? "…" : "") + "</p>" : "") + levelsChips(t) +
      (ch ? '<div class="meta">Precio desde la tesis (en MEP): <b class="' + cls(ch.pct) + '">' + fPct(ch.pct) + "</b> · " + fDate(ch.from.date) + " → " + fDate(ch.to.date) + "</div>" : "") + "</li>";
  }
  function vDiario() {
    var st = store.state, u = S.ui, tab = u.diarioTab || "seguimiento";
    if (u.thesisId && st.theses[u.thesisId]) return thesisDetail(st.theses[u.thesisId]);
    var j = lastJobOf("thesis"), run = j && jobRunning(j) && !jobStale(j);
    var acts = '<button type="button" class="btn sec" data-act="thesis-new">Nueva tesis</button><button type="button" class="btn upd-btn" data-act="thesis-ask"' + (run || S.busy || !analystReady() ? " disabled" : "") + ">" + (run ? "El Analista está trabajando…" : "Pedir borrador al Analista") + "</button>";
    var h = ph("Tesis de activos", "Por qué tenés cada activo, tus niveles de compra y de venta, y qué aprendiste al venderlo. Inicio te avisa cuando el precio se acerca a un nivel. El Analista puede proponerte un borrador; la decisión es tuya.", acts);
    h += anaBanner(j, "investigando " + esc((j && j.assetId) || "el activo") + " (datos, valuación dual y los tres scores)", "entre 8 y 20 minutos");
    h += '<div class="seg" style="margin-bottom:14px"><button type="button" data-act="diario-tab" data-v="seguimiento" aria-pressed="' + (tab === "seguimiento") + '">Seguimiento de activos</button><button type="button" data-act="diario-tab" data-v="tesis" aria-pressed="' + (tab === "tesis") + '">Tesis</button><button type="button" data-act="diario-tab" data-v="revisiones" aria-pressed="' + (tab === "revisiones") + '">Revisiones post-venta</button></div>';
    if (u.thesisAsk) h += thesisAskPanel();
    if (tab === "revisiones") return h + reviewsList();
    if (tab === "seguimiento") return h + segView();
    var all = thesesOf();
    if (!all.length) return h + '<div class="empty"><h2>Todavía no hay tesis</h2><p>Anotá la tesis de cada posición: la idea en 2 o 3 líneas, por qué la compraste, qué la reafirma, qué la invalida, el plazo y tus niveles de compra y de venta. Con los niveles, Inicio te avisa cuando el precio se acerca.</p></div>';
    var groups = [["borrador", "Borradores para revisar"], ["vigente", "Vigentes"], ["cerrada", "Cerradas"], ["reemplazada", "Reemplazadas"]];
    var tf = thFilter(), tId = function (t) { return t.assetId; }, hit = thPick(all, tId).filter(function (t) { return !tf.status || t.status === tf.status; });
    h += thTools(all.map(tId), hit.length, all.length, true);
    if (!hit.length) h += thEmpty();
    groups.forEach(function (g) {
      var l = hit.filter(function (t) { return t.status === g[0]; });
      if (!l.length) return;
      h += '<div class="sec-title"><h2>' + g[1] + "</h2><small>" + l.length + "</small></div><ul class=\"tlist\">" + l.map(thesisCard).join("") + "</ul>";
    });
    return h;
  }
  function thesisAskPanel() {
    var u = S.ui, ids = Object.keys(store.state.assets).filter(function (k) { return EQUITY.indexOf(store.state.assets[k].type) >= 0; }).sort();
    var held = {}; S.calc.positions.forEach(function (p) { held[p.assetId] = 1; });
    return '<section class="panel" style="margin-bottom:14px"><h2 style="margin:0 0 6px;font-size:16px">Pedir un borrador al Analista</h2><p class="dim" style="margin:0 0 12px;font-size:13.5px">Investiga en la web con fecha y fuente: datos de mercado y comparables, valuación dual (Graham y DCF de owner earnings, por separado), los tres scores con sus criterios, caso a favor y en contra con el mismo rigor, y condiciones de revisión. Queda como borrador hasta que lo confirmes. Solo renta variable.</p>' +
      '<div class="row2"><div class="field"><label for="ta-asset">Activo</label><select id="ta-asset"><option value="">Elegí un activo</option>' + ids.map(function (k) { return '<option value="' + esc(k) + '"' + (u.thesisAsk.asset === k ? " selected" : "") + ">" + esc(k) + (held[k] ? "" : " (no lo tenés)") + "</option>"; }).join("") + "</select>" + (ids.length ? "" : '<span class="hint">Cargá primero el activo en el catálogo (CEDEAR o acción).</span>') + "</div>" +
      '<div class="field"><label for="ta-notes">Tus ideas (opcional)</label><textarea id="ta-notes" rows="2" placeholder="Ej.: me interesa por el negocio de data centers; me preocupa la valuación">' + esc(u.thesisAsk.notes || "") + "</textarea></div></div>" +
      '<div style="display:flex;gap:10px;margin-top:10px"><button type="button" class="btn" data-act="thesis-ask-go"' + (u.thesisAsk.asset ? "" : " disabled") + '>Pedir borrador</button><button type="button" class="btn ghost" data-act="thesis-ask-cancel">Cancelar</button></div></section>';
  }
  function thesisDetail(t) {
    var st = store.state, a = st.assets[t.assetId] || {}, src = t.sources || [], stl = ST_LABEL[t.status] || ["", t.status], u = S.ui;
    var ch = E.viewChangeSince(st, t.assetId, t.date, today());
    var acts = (t.status === "borrador" ? '<button type="button" class="btn" data-act="thesis-confirm" data-id="' + esc(t.id) + '">Confirmar como vigente</button>' : "") +
      '<button type="button" class="btn sec" data-act="thesis-edit" data-id="' + esc(t.id) + '">Editar</button>' +
      (t.status === "vigente" ? '<button type="button" class="btn sec" data-act="thesis-close" data-id="' + esc(t.id) + '">Cerrar tesis</button>' : "");
    var h = '<p style="margin:0 0 6px"><button type="button" class="btn ghost small" data-act="thesis-back">← Tesis de activos</button></p>';
    h += ph("Tesis de " + esc(t.assetId) + ' <span class="pill ' + stl[0] + '" style="font-size:13px;vertical-align:middle">' + stl[1] + "</span>", esc([a.name, "escrita el " + fDate(t.date), t.origin === "analista" ? "borrador del Analista" : ""].filter(Boolean).join(" · ")), acts);
    if (t.status === "borrador" && t.origin === "analista") h += '<div class="alert warn" style="margin-bottom:12px"><div><b>Borrador del Analista</b><p>Revisalo: el Analista sugiere los scores y la valuación; vos definís la tesis, la categoría y tus niveles de compra y de venta. Al confirmarlo pasa a vigente' + (currentThesis(t.assetId) ? " y la tesis vigente actual queda como reemplazada" : "") + ".</p></div></div>";
    if (u.closingThesis === t.id) h += '<section class="panel" style="margin-bottom:14px"><div class="field"><label for="th-closenote">¿Por qué cerrás la tesis?</label><textarea id="th-closenote" rows="2" placeholder="Ej.: vendí; se cumplió la condición de revisión de márgenes"></textarea></div><div style="display:flex;gap:8px;margin-top:10px"><button type="button" class="btn" data-act="thesis-close-go" data-id="' + esc(t.id) + '">Cerrar tesis</button><button type="button" class="btn ghost" data-act="thesis-close-cancel">Cancelar</button></div></section>';
    h += '<div class="ribbon">' + kpi("Precio al escribirla", t.price && isNum(+t.price.p) ? fMoney(+t.price.p, t.price.ccy === "USD" ? "USD_MEP" : (t.price.ccy || a.priceCurrency)) : "—", "", t.price ? fDate(t.price.date) + (t.price.src ? " · " + esc(srcLabel(t.price.src, src)) : "") : "", "teal") +
      kpi("Desde la tesis", ch ? fPct(ch.pct) : "—", ch ? cls(ch.pct) : "", ch ? "Precio en MEP, " + fDate(ch.from.date) + " → " + fDate(ch.to.date) : "Todavía no hay cierres posteriores a la tesis", "violet") +
      '<div class="k" data-tone="amber"><div class="kl">Scores (no se promedian)</div><div class="kv" style="font-size:15px">' + scoresHtml(t) + "</div></div></div>";
    var sec = function (title, body) { return body ? '<section class="tsec"><h2>' + title + "</h2>" + body + "</section>" : ""; };
    var p = function (x) { return x ? "<p>" + citeHtml(x, src).replace(/\n/g, "<br>") + "</p>" : ""; };
    var list = function (l) { return l && l.length ? "<ul>" + l.map(function (x) { return "<li>" + citeHtml(x, src) + "</li>"; }).join("") + "</ul>" : ""; };
    h += sec("La tesis", p(t.summary) + (t.why ? "<h3>Por qué se compró</h3>" + p(t.why) : "") + (t.horizon ? "<p><b>Plazo estimado:</b> " + esc(t.horizon) + "</p>" : ""));
    h += sec("Niveles de precio", levelsHtml(t));
    if ((t.reaffirm && t.reaffirm.length) || (t.invalidate && t.invalidate.length)) h += '<div class="grid2">' + sec("Qué la reafirma", list(t.reaffirm)) + sec("Qué la invalida", list(t.invalidate)) + "</div>";
    h += sec("Clasificación (la misma del IPS)", "<p><b>Categoría Lynch:</b> " + esc(a.lynch || "sin definir") + " · <b>Bloque:</b> " + esc(blockTxt(a) || "sin definir") + '</p><p class="dim" style="font-size:13px">Es el dato del activo: si lo cambiás acá, cambia también en Activos y en el IPS.</p>' + (t.lynch && t.lynch !== a.lynch ? '<p class="dim" style="font-size:13px">El Analista sugería: ' + esc(t.lynch) + (t.lynchWhy ? " — " + citeHtml(t.lynchWhy, src) : "") + "</p>" : ""));
    h += sec("Rutina de dos minutos", (t.story ? "<h3>La historia</h3>" + p(t.story) : "") + (t.needs ? "<h3>Qué tiene que ocurrir</h3>" + p(t.needs) : "") + (t.risks ? "<h3>Qué la invalidaría</h3>" + p(t.risks) : ""));
    h += sec("Condiciones de revisión", list(t.review));
    if ((t.pros && t.pros.length) || (t.cons && t.cons.length)) h += '<div class="grid2">' + sec("A favor", list(t.pros)) + sec("En contra", list(t.cons)) + "</div>";
    var sc = t.scores || {};
    h += sec("Los tres scores", ["buffett", "graham", "lynch"].map(function (k) { var x = sc[k] || {}; return '<div class="scrow">' + starsHtml(x, k[0].toUpperCase() + k.slice(1)) + (x.why ? "<p>" + citeHtml(x.why, src) + "</p>" : "") + "</div>"; }).join("") + (t.synthesis ? "<h3>Síntesis</h3>" + p(t.synthesis) : ""));
    var v = t.valuation || {};
    h += sec("Valuación dual (por separado, nunca combinadas)", (v.graham && (v.graham.verdict || v.graham.text) ? "<h3>Graham — margen de seguridad" + (v.graham.verdict ? ": " + esc(v.graham.verdict) : "") + "</h3>" + p(v.graham.text) : "") + (v.buffett && (v.buffett.verdict || v.buffett.text) ? "<h3>Buffett — DCF de owner earnings" + (v.buffett.verdict ? ": " + esc(v.buffett.verdict) : "") + "</h3>" + p(v.buffett.text) : "") + (v.abct ? "<h3>Ajuste ABCT</h3>" + p(v.abct) : ""));
    h += sec("P/E vs. comparables", p(t.peers)) + sec("Rendimiento esperado", p(t.expected)) + sec("Técnico (lo decidís vos)", p(t.technical));
    if (t.facts && t.facts.length) h += sec("Datos clave", '<div class="tw" tabindex="0"><table><tbody>' + t.facts.map(function (f) { return '<tr><td class="l">' + esc(f.label) + '</td><td class="num">' + esc(f.value) + '</td><td class="l dim" style="font-size:12.5px">' + esc([/^\d{4}-\d{2}-\d{2}$/.test(f.date || "") ? fDate(f.date) : f.date, srcLabel(f.src, src)].filter(Boolean).join(" · ")) + "</td></tr>"; }).join("") + "</tbody></table></div>");
    if (t.holders) h += sec("Nota (no suma al score)", p(t.holders));
    if (t.missing && t.missing.length) h += '<div class="alert warn"><div><b>Datos que el Analista no pudo verificar</b><p>' + esc(t.missing.join(" · ")) + "</p></div></div>";
    if (t.closeNote) h += sec("Cierre", p(t.closeNote));
    // comparación con IA
    var checks = t.checks || [];
    h += '<section class="tsec"><h2>Seguimiento con IA</h2><p class="dim" style="font-size:13.5px;margin:0 0 10px">Compara las condiciones de la tesis con los datos de la app (precio, resultado, últimas noticias). No te dice qué hacer.</p>' +
      '<button type="button" class="btn sec small" data-act="thesis-check" data-id="' + esc(t.id) + '"' + (AI.sample && !u.checking ? "" : " disabled") + ">" + (u.checking ? '<span class="spin"></span>Revisando…' : "Revisar la tesis ahora") + "</button>" +
      (checks.length ? checks.slice().reverse().map(function (c) { return '<div class="check"><div class="dim" style="font-size:12.5px">' + whenTxt(c.at) + "</div>" + (c.resumen ? "<p>" + esc(c.resumen) + "</p>" : "") + (c.condiciones && c.condiciones.length ? '<ul class="conds">' + c.condiciones.map(function (x) { var k = x.estado === "cumplida" ? "ok" : x.estado === "no cumplida" ? "err" : ""; return '<li><span class="pill ' + k + '">' + esc(x.estado || "sin datos") + "</span> " + esc(x.texto || "") + (x.nota ? '<span class="dim"> — ' + esc(x.nota) + "</span>" : "") + "</li>"; }).join("") + "</ul>" : "") + (c.alertas && c.alertas.length ? '<p class="dim">A mirar: ' + esc(c.alertas.join(" · ")) + "</p>" : "") + "</div>"; }).join("") : "") + "</section>";
    h += sourcesHtml(src);
    h += u.confirmThesis === t.id ? '<div class="confirm" style="margin-top:12px"><span>¿Borrar esta tesis? Queda registrada en el historial de cambios.</span><button type="button" class="btn danger small" data-act="thesis-del" data-id="' + esc(t.id) + '">Borrar</button><button type="button" class="btn sec small" data-act="thesis-del-cancel">Cancelar</button></div>' : '<p style="margin-top:14px"><button type="button" class="btn ghost small" data-act="thesis-ask-del" data-id="' + esc(t.id) + '">Borrar esta tesis</button></p>';
    return h;
  }
  function reviewsList() {
    var c = S.calc, st = store.state, h = "";
    var closedEv = closedEvents();
    if (!closedEv.length) return '<div class="empty"><h2>Sin ventas para revisar</h2><p>Cuando vendas un activo por completo, acá vas a poder escribir la revisión: qué se cumplió de la tesis, qué no, cómo te fue contra el SPY en ese período y qué aprendiste.</p></div>';
    h += '<ul class="tlist">' + closedEv.map(function (p) {
      var rv = st.reviews[reviewKey(p)];
      return '<li class="tcard"><div class="top"><span class="tk">' + esc(p.assetId) + '</span><span class="pill ' + (rv ? "ok" : "warn") + '">' + (rv ? "Revisada" : "Pendiente") + '</span><span class="dim" style="margin-left:auto;font-size:13px">' + fDate(p.firstDate) + " → " + fDate(p.closedDate) + "</span></div>" +
        '<div class="meta">Resultado <b class="' + cls(p.totalUSD) + '">' + fUSD(p.totalUSD, { sign: true, dec: 0 }) + "</b> (" + fPct(p.returnPct) + ") · " + (p.daysHeld == null ? "" : p.daysHeld + " días") + "</div>" +
        (rv ? (rv.lesson ? '<p class="story"><b>Lección:</b> ' + esc(String(rv.lesson).slice(0, 240)) + "</p>" : "") + '<div><button type="button" class="btn ghost small" data-act="review-open" data-id="' + esc(p.assetId) + '" data-v="' + esc(p.closedDate) + '">Ver o editar</button></div>' : '<div><button type="button" class="btn sec small" data-act="review-open" data-id="' + esc(p.assetId) + '" data-v="' + esc(p.closedDate) + '">Escribir revisión</button></div>') + "</li>";
    }).join("") + "</ul>";
    return h;
  }
  // Cierres completos de posición (los de hoy en Cartera); se agregan los cierres viejos de activos que se volvieron a comprar, desde las revisiones guardadas.
  function closedEvents() {
    var out = S.calc.closed.slice();
    Object.keys(store.state.reviews || {}).forEach(function (k) { var r = store.state.reviews[k]; if (!out.some(function (p) { return p.assetId === r.assetId && p.closedDate === r.closedDate; })) out.push({ assetId: r.assetId, closedDate: r.closedDate, firstDate: r.firstDate, daysHeld: r.daysHeld, totalUSD: r.resultUSD, returnPct: r.resultPct, investedUSD: r.investedUSD, asset: store.state.assets[r.assetId] || {} }); });
    return out.sort(function (a, b) { return (b.closedDate || "") < (a.closedDate || "") ? -1 : 1; });
  }

  /* ---------- Editor de tesis (panel) ---------- */
  function openThesisForm(t) {
    var d = JSON.parse(JSON.stringify(t || {}));
    if (!d.date) d.date = today();
    if (!d.status) d.status = "vigente";
    d.scores = d.scores || {}; ["buffett", "graham", "lynch"].forEach(function (k) { d.scores[k] = d.scores[k] || {}; });
    d.valuation = d.valuation || {}; d.valuation.graham = d.valuation.graham || {}; d.valuation.buffett = d.valuation.buffett || {};
    S.form = { kind: "thesis", t: d, editing: !!(t && t.id), showErr: false };
    drawThesisForm();
  }
  function thesisErrors(t) {
    var e = {};
    if (!t.assetId) e.assetId = "Elegí el activo.";
    if (!String(t.summary || "").trim() && !String(t.story || "").trim()) e.summary = "Escribí la tesis en 2 o 3 líneas.";
    if (t._lvErr) e.levels = t._lvErr;
    else if (t.assetId) {
      var lr = E.thesisLevels(store.state, t, lvOpts()).levels, bMax = Math.max.apply(null, [0].concat(lr.filter(function (l) { return l.side === "buy" && l.p > 0; }).map(function (l) { return l.p; }))), sMin = Math.min.apply(null, [Infinity].concat(lr.filter(function (l) { return l.side === "sell" && l.p > 0; }).map(function (l) { return l.p; })));
      if (bMax > 0 && sMin < Infinity && bMax >= sMin) e.levels = "Hoy el nivel de compra (" + fNum(bMax, 2) + ") quedaría por encima de uno de venta (" + fNum(sMin, 2) + "): revisá los valores.";
    }
    if (t.status === "vigente" && !t.etf) {
      var miss = ["buffett", "graham", "lynch"].filter(function (k) { var s = t.scores[k] && t.scores[k].s; return !(+s >= 1 && +s <= 5); });
      if (miss.length) e.scores = "Para que quede vigente van los tres scores (falta" + (miss.length > 1 ? "n " : " ") + miss.map(function (k) { return k[0].toUpperCase() + k.slice(1); }).join(", ") + "). Se califican siempre los tres y no se promedian. Si es un ETF, elegí el tipo «ETF o fondo».";
      if (!String(t.synthesis || "").trim()) e.synthesis = "Agregá la síntesis en prosa: cómo se leen juntos los scores.";
    }
    return e;
  }
  function drawThesisForm() {
    var f = S.form, t = f.t, e = f.showErr ? thesisErrors(t) : {};
    var ids = Object.keys(store.state.assets).filter(function (k) { return !store.state.assets[k].mergeInto; }).sort();
    var a = store.state.assets[t.assetId] || null;
    if (t._lynch === undefined) t._lynch = a ? a.lynch || "" : "";
    if (t._block === undefined) t._block = a ? E.normBlock(a.block) || "" : "";
    if (t.etf === undefined) t.etf = !!(a && a.type === "cedear_etf");
    var ta = function (id, label, val, rows, hint) { return '<div class="field' + (e[id] ? " has-err" : "") + '"><label for="th-' + id + '">' + label + '</label><textarea id="th-' + id + '" rows="' + (rows || 3) + '">' + esc(val || "") + "</textarea>" + (hint ? '<span class="hint">' + hint + "</span>" : "") + (e[id] ? '<span class="err">' + esc(e[id]) + "</span>" : "") + "</div>"; };
    var sel = function (id, label, list, val, empty) { return '<div class="field"><label for="th-' + id + '">' + label + '</label><select id="th-' + id + '">' + (empty ? '<option value="">' + empty + "</option>" : "") + list.map(function (x) { var v = Array.isArray(x) ? x[0] : x, l = Array.isArray(x) ? x[1] : x; return '<option value="' + esc(v) + '"' + (val === v ? " selected" : "") + ">" + esc(l) + "</option>"; }).join("") + "</select></div>"; };
    var star = function (k, label) { var x = t.scores[k] || {}; return '<div class="scedit"><div class="field"><label for="th-s-' + k + '">' + label + '★</label><select id="th-s-' + k + '"><option value="">Sin calificar</option>' + [1, 2, 3, 4, 5].map(function (n) { return '<option value="' + n + '"' + (+x.s === n ? " selected" : "") + ">" + "★".repeat(n) + " (" + n + ")</option>"; }).join("") + '</select></div><div class="field"><label for="th-w-' + k + '">Por qué</label><textarea id="th-w-' + k + '" rows="2">' + esc(x.why || "") + "</textarea></div></div>"; };
    if (!f.prev) f.prev = JSON.parse(JSON.stringify(t.levels || {}));
    if (t._bench === undefined) t._bench = (a && a.benchmark) || "SPY";
    var lvInfo = a ? E.thesisLevels(store.state, { assetId: t.assetId }, lvOpts()) : null;
    var unit = lvInfo ? unitTxt(lvInfo.kind) : "US$";
    var lv = t.levels || {}, buys = (lv.buy || []).slice(), sells = (lv.sell || []).slice();
    var nb = Math.min(4, Math.max(2, buys.length + 1)), ns = Math.min(5, Math.max(3, sells.length + 1));
    var inp = function (id, val, label, ph, cls) { return '<input type="text" id="' + id + '" class="' + (cls || "") + '" value="' + esc(val == null ? "" : val) + '" aria-label="' + esc(label) + '" placeholder="' + esc(ph || "") + '"' + (cls === "lvp" ? ' inputmode="decimal"' : "") + ">"; };
    var modeSel = function (id, mode, label, relTxt) { return '<select id="' + id + '" aria-label="' + esc(label) + '"><option value="rel"' + (mode === "rel" ? " selected" : "") + ">" + relTxt + '</option><option value="precio"' + (mode !== "rel" ? " selected" : "") + ">Precio fijo</option></select>"; };
    var valOf = function (l, side) { if (!l) return ""; if (l._valRaw !== undefined) return l._valRaw; var x = l.mode === "rel" ? (side === "buy" ? l.pct : l.rate) : l.p; return isNum(x) ? (l.mode === "rel" ? fNum(x, 0, 2) : fNum(x, 2)) : ""; };
    var bn = benchName(t._bench), rowsB = "", rowsS = "";
    var fm = f.modes || { lb: [], ls: [] }, nB = buys.length, nS = sells.length;
    for (var i = 0; i < nb; i++) { var b = buys[i] || { mode: fm.lb[i - nB] === "precio" ? "precio" : "rel" }, mb = b.mode === "rel" ? "rel" : "precio"; rowsB += '<div class="lvrow buy"><span class="lvk">Compra</span>' + modeSel("th-lb-m-" + i, mb, "Cómo se mide la compra " + (i + 1), "Caída vs " + esc(bn)) + inp("th-lb-p-" + i, valOf(b, "buy"), "Valor de la compra " + (i + 1), mb === "rel" ? "−20 (%)" : unit, "lvp") + inp("th-lb-n-" + i, b.note, "Nota de la compra " + (i + 1), "Nota (opcional)") + "</div>"; }
    for (var j = 0; j < ns; j++) { var x = sells[j] || { mode: fm.ls[j - nS] === "precio" ? "precio" : "rel" }, ms = x.mode === "rel" ? "rel" : "precio"; rowsS += '<div class="lvrow sell"><select id="th-ls-k-' + j + '" aria-label="Tipo del nivel de venta ' + (j + 1) + '">' + [["venta", "Venta"], ["parcial", "Venta parcial"], ["alerta", "Alerta lejana"]].map(function (o) { return '<option value="' + o[0] + '"' + ((x.kind || "venta") === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select>" + modeSel("th-ls-m-" + j, ms, "Cómo se mide la venta " + (j + 1), "% anual vs " + esc(bn)) + inp("th-ls-p-" + j, valOf(x, "sell"), "Valor de la venta " + (j + 1), ms === "rel" ? "25 (% por año)" : unit, "lvp") + '<input type="text" id="th-ls-x-' + j + '" class="lvp lvmin" inputmode="decimal" value="' + esc(x._minRaw !== undefined ? x._minRaw : E.ownMin(x) !== null ? fNum(E.ownMin(x) * 100, 0, 2) : "") + '" aria-label="Mínimo contra el mercado de la venta ' + (j + 1) + ' (%)" title="Mínimo contra el mercado (%): vacío = general" placeholder="' + esc(fNum(minRelPct() * 100, 0, 2) + " (general)") + '"' + (ms === "rel" ? "" : " disabled") + ">" + inp("th-ls-n-" + j, x.note, "Nota de la venta " + (j + 1), "Nota (opcional)") + "</div>"; }
    var benchOpts = [["SPY", "S&P 500 (SPY)"]].concat(Object.keys(store.state.px || {}).filter(function (k) { return k !== "SPY"; }).sort().map(function (k) { return [k, k]; }));
    if (!benchOpts.some(function (o) { return o[0] === t._bench; })) benchOpts.push([t._bench, t._bench]);
    var h = '<div class="scrim" data-act="scrim"><div class="drawer wide" role="dialog" aria-modal="true" aria-labelledby="th-title"><header role="none"><h2 id="th-title">' + (f.editing ? "Editar tesis de " + esc(t.assetId) : "Nueva tesis") + '</h2><button type="button" class="icon-btn" data-act="close-form" aria-label="Cerrar">' + ICON.close + "</button></header>" +
      '<form id="thesis-form" class="body" novalidate>' +
      '<div class="row3"><div class="field' + (e.assetId ? " has-err" : "") + '"><label for="th-assetId">Activo</label><select id="th-assetId"' + (f.editing ? " disabled" : "") + '><option value="">Elegí</option>' + ids.map(function (k) { return '<option value="' + esc(k) + '"' + (t.assetId === k ? " selected" : "") + ">" + esc(k) + "</option>"; }).join("") + "</select>" + (e.assetId ? '<span class="err">' + esc(e.assetId) + "</span>" : "") + "</div>" +
      '<div class="field"><label for="th-date">Fecha</label><input type="date" id="th-date" value="' + esc(t.date) + '" max="' + today() + '"></div>' +
      sel("status", "Estado", ["vigente", "borrador"].concat(f.editing && (t.status === "cerrada" || t.status === "reemplazada") ? [t.status] : []), t.status) + "</div>" +
      '<h3 class="fsub">Clasificación <span class="dim">— la misma del IPS: se guarda en el activo</span></h3>' +
      '<div class="row3">' + sel("alynch", "Categoría Lynch", LYNCH, t._lynch, "Sin definir") + sel("ablock", "Bloque (IPS)", BLOQUES, t._block, "Sin definir") + sel("etf", "Tipo", [["0", "Empresa"], ["1", "ETF o fondo"]], t.etf ? "1" : "0") + "</div>" +
      '<div class="row3">' + sel("bench", "Se mide contra", benchOpts, t._bench) + "</div>" +
      ta("summary", "La tesis en 2 o 3 líneas", t.summary, 3) + ta("why", "Por qué se compró", t.why, 2) +
      '<div class="row2">' + ta("reaffirm", "Qué la reafirma", (t.reaffirm || []).join("\n"), 3, "Una por línea: hechos observables que confirman la idea.") + ta("invalidate", "Qué la invalida", (t.invalidate || []).join("\n"), 3, "Una por línea: qué tendría que pasar para que deje de valer.") + "</div>" +
      '<div class="field" style="max-width:340px"><label for="th-horizon">Plazo estimado</label><input type="text" id="th-horizon" value="' + esc(t.horizon || "") + '" placeholder="Ej.: 2 a 3 años"></div>' +
      '<h3 class="fsub">Niveles de compra y de venta <span class="dim">— contra el ' + esc(bn) + " o a precio fijo (" + esc(lvInfo ? lvInfo.label : "unidad de la ficha") + ")</span></h3>" +
      (lvInfo && lvInfo.price ? '<p class="dim" style="margin:0 0 8px;font-size:13.5px">Precio actual: <b>' + lvPrice(lvInfo.price.p, lvInfo.kind) + "</b> (" + fDate(lvInfo.price.date) + ")</p>" : "") +
      (e.levels ? '<p class="err" style="margin:0 0 8px">' + esc(e.levels) + "</p>" : "") +
      '<div class="lvgrid">' + rowsB + rowsS + "</div>" +
      '<p class="hint" style="margin:6px 0 0">Compra: cuánto tiene que caer más que el ' + esc(bn) + " (−20 = 20% peor que el índice). Venta: cuánto tiene que rendir por año más que el índice; «Mínimo» es la suba total que pide como piso desde el primer día (vacío = el general de " + fNum(minRelPct() * 100, 0, 2) + "%, que se cambia en Ajustes). Cambiar solo el mínimo no reinicia el punto de partida. El punto de partida es el precio de hoy, salvo en los niveles que no cambiaste. Inicio avisa a menos de " + fNum(alertMargin() * 100, 0) + "%. Dejá vacío lo que no uses.</p>" +
      '<h3 class="fsub">Rutina de dos minutos <span class="dim">(opcional)</span></h3>' +
      ta("story", "La historia", t.story, 2) + ta("needs", "Qué tiene que ocurrir", t.needs, 2) + ta("risks", "Qué la invalidaría", t.risks, 2) +
      ta("review", "Condiciones de revisión", (t.review || []).join("\n"), 3, "Una por línea. Hechos observables y con fecha: «margen bruto del Q4 debajo de 70%», «resultados del 28/10».") +
      '<div class="row2">' + ta("pros", "A favor", (t.pros || []).join("\n"), 3, "Uno por línea.") + ta("cons", "En contra (mismo rigor)", (t.cons || []).join("\n"), 3, "Uno por línea.") + "</div>" +
      '<h3 class="fsub">Los tres scores <span class="dim">— siempre los tres, de 1 a 5, nunca promediados' + (t.etf ? " (no hacen falta en un ETF)" : "") + "</span></h3>" + (e.scores ? '<p class="err" style="margin:0 0 8px">' + esc(e.scores) + "</p>" : "") +
      star("buffett", "Buffett") + star("graham", "Graham") + star("lynch", "Lynch") + ta("synthesis", "Síntesis en prosa", t.synthesis, 3, "Cómo se leen juntos los scores y la valuación (ej.: «Graham bajo es esperable en un alto crecimiento»).") +
      '<h3 class="fsub">Valuación dual <span class="dim">— por separado, nunca combinadas (opcional)</span></h3>' +
      '<div class="row2"><div class="field"><label for="th-vg">Graham: veredicto</label><input type="text" id="th-vg" value="' + esc(t.valuation.graham.verdict || "") + '" placeholder="margen amplio / moderado / escaso / inexistente"></div><div class="field"><label for="th-vb">Buffett (DCF): veredicto</label><input type="text" id="th-vb" value="' + esc(t.valuation.buffett.verdict || "") + '" placeholder="infravalorado / valor justo / sobrevaluado"></div></div>' +
      '<div class="row2">' + ta("vgt", "Graham: detalle", t.valuation.graham.text, 2) + ta("vbt", "Buffett: detalle", t.valuation.buffett.text, 2) + "</div>" +
      '<div class="foot"><button type="submit" class="btn">Guardar</button><button type="button" class="btn ghost" data-act="close-form">Cancelar</button></div></form></div></div>';
    $("#overlay").innerHTML = h;
  }
  function readThesisForm() {
    var t = S.form.t, v = function (id) { var el = $("#th-" + id); return el ? el.value : ""; };
    var lines = function (id) { return v(id).split(/\n/).map(function (x) { return x.trim(); }).filter(Boolean); };
    if (!S.form.editing) { var na = v("assetId"); if (na !== t.assetId) { t.assetId = na; var a2 = store.state.assets[na] || {}; t._lynch = a2.lynch || ""; t._block = E.normBlock(a2.block) || ""; t.etf = a2.type === "cedear_etf"; return; } }
    t.date = v("date") || today(); t.status = v("status");
    t._lynch = v("alynch"); t._block = v("ablock"); t.etf = v("etf") === "1";
    ["summary", "why", "story", "needs", "risks", "synthesis"].forEach(function (k) { t[k] = v(k).trim(); });
    t.horizon = v("horizon").trim();
    t.reaffirm = lines("reaffirm"); t.invalidate = lines("invalidate");
    t.review = lines("review"); t.pros = lines("pros"); t.cons = lines("cons");
    t._bench = v("bench") || t._bench || "SPY";
    var bad = [], badMin = [], buy = [], sell = [], prev = S.form.prev || {}, refNow;
    var getRef = function () {
      if (refNow !== undefined) return refNow;
      var st0 = store.state, aa = st0.assets[t.assetId];
      refNow = aa ? E.levelRef(Object.assign({}, st0, { assets: Object.assign({}, st0.assets, (function () { var o = {}; o[t.assetId] = Object.assign({}, aa, { benchmark: t._bench }); return o; })()) }), t.assetId, today()) : null;
      return refNow;
    };
    var readRow = function (side, i) {
      var pre = side === "buy" ? "lb" : "ls", raw = v(pre + "-p-" + i).replace("%", "").trim(); if (!raw) return null;
      var mode = v(pre + "-m-" + i) === "precio" ? "precio" : "rel", n = parseNum(raw), old = (prev[side] || [])[i] || null, note = v(pre + "-n-" + i).trim();
      var l = { note: note };
      if (side === "sell") l.kind = v("ls-k-" + i) || "venta";
      // un valor inválido no borra la fila: se conserva lo escrito hasta que se corrija (y el error impide guardar)
      var keep = function () { l.mode = mode; l._valRaw = raw; var mr = side === "sell" ? v("ls-x-" + i).trim() : ""; if (mr) l._minRaw = mr; return l; };
      if (!isNum(n) || n === 0) { bad.push(raw); return keep(); }
      if (mode === "rel") {
        l.mode = "rel";
        if (side === "buy") l.pct = -Math.abs(n); else {
          if (n <= 0) { bad.push(raw); return keep(); } l.rate = n;
          var mraw = v("ls-x-" + i).replace("%", "").trim();
          if (mraw) { var mn = parseNum(mraw); if (!(isNum(mn) && mn >= 0 && mn <= 100)) { badMin.push(mraw); l._minRaw = v("ls-x-" + i).trim(); } else l.min = mn; }
        }
        var same = old && old.mode === "rel" && old.ref && (old.ref.sym || "SPY") === t._bench && (side === "buy" ? old.pct === l.pct : old.rate === l.rate);
        l.ref = same ? old.ref : getRef();
        if (!l.ref) { t._refErr = true; return null; }
      } else {
        if (!(n > 0)) { bad.push(raw); return keep(); }
        l.p = n; if (old && old.mode !== "rel" && old.p === n && old.horizon) l.horizon = old.horizon;
      }
      return l;
    };
    t._refErr = false;
    S.form.modes = { lb: [], ls: [] }; ["lb", "ls"].forEach(function (pf) { for (var q = 0; $("#th-" + pf + "-m-" + q); q++) if (!v(pf + "-p-" + q).trim()) S.form.modes[pf].push(v(pf + "-m-" + q)); });
    for (var i = 0; $("#th-lb-p-" + i); i++) { var rb = readRow("buy", i); if (rb) buy.push(rb); }
    for (var j = 0; $("#th-ls-p-" + j); j++) { var rs = readRow("sell", j); if (rs) sell.push(rs); }
    t.levels = { buy: buy, sell: sell };
    t._lvErr = bad.length ? "Revisá el valor «" + bad[0] + "»: tiene que ser un número (un % en los niveles relativos, mayor que cero en la venta)." : badMin.length ? "Revisá el mínimo «" + badMin[0] + "»: va de 0 a 100 % (vacío = el general)." : t._refErr ? "Falta el precio del activo o del índice para fijar el punto de partida de los niveles relativos." : null;
    ["buffett", "graham", "lynch"].forEach(function (k) { var s = v("s-" + k); t.scores[k] = { s: s ? +s : null, why: v("w-" + k).trim() }; });
    t.valuation.graham.verdict = v("vg").trim(); t.valuation.graham.text = v("vgt").trim(); t.valuation.buffett.verdict = v("vb").trim(); t.valuation.buffett.text = v("vbt").trim();
  }
  function saveThesisForm() {
    readThesisForm();
    var t = S.form.t, errs = thesisErrors(t);
    if (Object.keys(errs).length) { S.form.showErr = true; drawThesisForm(); var el = $("#overlay .has-err, #overlay .err"); if (el) el.scrollIntoView({ block: "center" }); return; }
    if (!t.origin) t.origin = "manual";
    var asset = store.state.assets[t.assetId], cls2 = { lynch: t._lynch || "", block: t._block || "", benchmark: t._bench && t._bench !== "SPY" ? t._bench : "" };
    delete t._lynch; delete t._block; delete t._bench; delete t._lvErr; delete t._refErr; delete t.eje2; delete t.eje2Why;
    ["buy", "sell"].forEach(function (sd) { ((t.levels || {})[sd] || []).forEach(function (l) { delete l._valRaw; delete l._minRaw; }); });
    var pre = asset && ((asset.lynch || "") !== cls2.lynch || (E.normBlock(asset.block) || "") !== cls2.block || (asset.benchmark || "") !== cls2.benchmark) ? store.saveAsset(Object.assign({}, asset, { id: t.assetId, lynch: cls2.lynch, block: cls2.block, benchmark: cls2.benchmark || undefined })) : Promise.resolve();
    if (!t.price) { var a = store.state.assets[t.assetId], pr = E.priceAt(store.state.prices[t.assetId], t.date); if (pr) t.price = { p: pr.p, ccy: (a && a.priceCurrency) || "ARS", date: pr.date, src: pr.src || "app" }; }
    pre.then(function () { return saveThesisWithStatus(t); }).then(function (id) { closeForm(); S.ui.thesisId = id; S.ui.diarioTab = "tesis"; if (S.view !== "diario") setView("diario"); else render(); toast("Tesis guardada"); }).catch(function (e) { toast(errMsg(e), true); });
  }
  // Al dejar una tesis vigente, la vigente anterior del mismo activo pasa a "reemplazada".
  function saveThesisWithStatus(t) {
    var p = Promise.resolve();
    if (t.status === "vigente") thesesOf(t.assetId).filter(function (x) { return (x.status === "vigente" || (x.status === "borrador" && (x.date || "") <= (t.date || ""))) && x.id !== t.id; }).forEach(function (x) { var y = Object.assign({}, x, { status: "reemplazada", replacedAt: today() }); p = p.then(function () { return store.saveThesis(y); }); });
    return p.then(function () { return store.saveThesis(t); });
  }
  function confirmThesis(id) {
    var t = store.state.theses[id]; if (!t) return;
    var errs = thesisErrors(Object.assign({}, t, { status: "vigente", scores: t.scores || {} }));
    if (Object.keys(errs).length) { openThesisForm(Object.assign({}, t, { status: "vigente" })); S.form.showErr = true; drawThesisForm(); return; }
    saveThesisWithStatus(Object.assign({}, t, { status: "vigente", confirmedAt: today() })).then(function () { toast("Tesis confirmada como vigente"); render(); }).catch(function (e) { toast(errMsg(e), true); });
  }

  /* ---------- Seguimiento de la tesis con IA ---------- */
  function thesisCheck(id) {
    var st = store.state, t = st.theses[id]; if (!t || !AI.sample) return;
    var s = S.calc.byAsset[t.assetId] || null, ch = E.viewChangeSince(st, t.assetId, t.date, today()), nw = latestNewsFor(t.assetId);
    var data = {
      hoy: today(), activo: t.assetId, tesis: { fecha: t.date, estado: t.status, categoria_lynch: (st.assets[t.assetId] || {}).lynch || null, tesis: t.summary || null, por_que_se_compro: t.why || null, que_la_reafirma: t.reaffirm || [], que_la_invalida: t.invalidate || [], plazo: t.horizon || null, historia: t.story || null, que_tiene_que_ocurrir: t.needs || null, que_la_invalidaria: t.risks || null, condiciones_de_revision: t.review || [], scores: t.scores || {} },
      precio_desde_la_tesis: ch ? { desde: ch.from.date, hasta: ch.to.date, variacion_pct_en_mep: r2(ch.pct * 100, 1) } : "sin precios suficientes",
      posicion: s ? { cantidad: r2(s.qty, 4), valor_usd: r2(s.valueUSD), resultado_total_usd: r2(s.totalUSD), no_realizado_usd: r2(s.unrealizedUSD), desde: s.firstDate } : "sin operaciones",
      ultima_noticia: nw ? { fecha_informe: (nw.report.createdAt || "").slice(0, 10), texto: String(nw.item.text || "").replace(/\[s\d+(?:\s*,\s*s\d+)*\]/g, "") } : "sin informes del Analista"
    };
    var prompt = "Sos el asistente de seguimiento de las tesis de inversión de Julio. Compará su tesis con los datos de la app de abajo. Reglas: usá SOLO estos datos (no agregues hechos ni números que no estén); si una condición no se puede evaluar con estos datos, su estado es \"sin datos\"; nada binario: no digas comprar, vender ni mantener; español rioplatense, breve.\n" +
      "Devolvé JSON: {\"resumen\": \"2 o 3 oraciones\", \"condiciones\": [{\"texto\": \"condición o hito de la tesis\", \"estado\": \"cumplida\" | \"no cumplida\" | \"sin datos\", \"nota\": \"qué dato lo muestra\"}], \"alertas\": [\"cosas concretas para mirar\"]}. Incluí en condiciones cada condición de revisión y los puntos de \"qué tiene que ocurrir\" y \"qué la invalidaría\".\n\nDATOS:\n" + JSON.stringify(data);
    S.ui.checking = true; render();
    AI.sample.json(prompt, { modelTier: "default", cache: false }).then(function (r) {
      var c = { at: new Date().toISOString(), resumen: String(r && r.resumen || "").slice(0, 1200), condiciones: (r && r.condiciones || []).slice(0, 12).map(function (x) { return { texto: String(x.texto || "").slice(0, 300), estado: ["cumplida", "no cumplida", "sin datos"].indexOf(x.estado) >= 0 ? x.estado : "sin datos", nota: String(x.nota || "").slice(0, 300) }; }), alertas: (r && r.alertas || []).slice(0, 6).map(function (x) { return String(x).slice(0, 200); }) };
      var checks = (t.checks || []).concat([c]).slice(-5);
      return store.saveThesis(Object.assign({}, t, { checks: checks }));
    }).then(function () { S.ui.checking = false; toast("Revisión de la tesis lista"); render(); })
      .catch(function (e) { S.ui.checking = false; toast(aiErr(e), true); render(); });
  }

  /* ---------- Revisión post-venta ---------- */
  function reviewData(assetId, closedDate) {
    var st = store.state, p = closedEvents().filter(function (x) { return x.assetId === assetId && x.closedDate === closedDate; })[0];
    if (!p) return null;
    var b = p.firstDate && closedDate ? E.benchReturns(st.bench || {}, p.firstDate, closedDate) : { spy: null, ips: null };
    var th = thesesOf(assetId).filter(function (t) { return t.date <= closedDate && t.status !== "borrador"; })[0] || null;
    return { p: p, spy: b.spy, ips: b.ips, thesis: th };
  }
  function openReviewForm(assetId, closedDate) {
    var d = reviewData(assetId, closedDate); if (!d) return;
    var key = reviewKey(d.p), cur = store.state.reviews[key];
    S.form = { kind: "review", d: d, r: Object.assign({ id: key, assetId: assetId, closedDate: closedDate, fulfilled: "", missed: "", lesson: "", closeThesis: !!(d.thesis && d.thesis.status === "vigente") }, cur || {}), busy: false };
    drawReviewForm();
  }
  function drawReviewForm() {
    var f = S.form, d = f.d, r = f.r, p = d.p, th = d.thesis;
    var ta = function (id, label, val, hint) { return '<div class="field"><label for="rv-' + id + '">' + label + '</label><textarea id="rv-' + id + '" rows="3">' + esc(val || "") + "</textarea>" + (hint ? '<span class="hint">' + hint + "</span>" : "") + "</div>"; };
    var h = '<div class="scrim" data-act="scrim"><div class="drawer wide" role="dialog" aria-modal="true" aria-labelledby="rv-title"><header role="none"><h2 id="rv-title">Revisión de ' + esc(p.assetId) + '</h2><button type="button" class="icon-btn" data-act="close-form" aria-label="Cerrar">' + ICON.close + "</button></header>" +
      '<form id="review-form" class="body" novalidate>' +
      '<div class="preview"><span><b>' + fDate(p.firstDate) + " → " + fDate(p.closedDate) + "</b>" + (p.daysHeld != null ? " · " + p.daysHeld + " días" : "") + "</span><span>Resultado <b class=\"" + cls(p.totalUSD) + '">' + fUSD(p.totalUSD, { sign: true }) + "</b> (" + fPct(p.returnPct) + " sobre lo invertido)</span><span>En el mismo período: SPY " + (isNum(d.spy) ? fPct(d.spy) : "sin dato") + " · benchmark del IPS " + (isNum(d.ips) ? fPct(d.ips) : "sin dato") + "</span>" +
      (th ? '<span>Tesis del ' + fDate(th.date) + ": " + esc(String(th.story || "").slice(0, 160)) + "</span>" : '<span class="dim">No hay una tesis guardada para esta posición.</span>') + "</div>" +
      '<div style="margin:12px 0"><button type="button" class="btn sec small" data-act="review-ai"' + (AI.sample && !f.busy ? "" : " disabled") + ">" + (f.busy ? '<span class="spin"></span>Escribiendo borrador…' : "Borrador con IA") + '</button> <span class="dim" style="font-size:13px">Usa solo los datos de arriba y tus operaciones; revisalo y corregilo.</span></div>' +
      ta("fulfilled", "Qué se cumplió de la tesis", r.fulfilled) + ta("missed", "Qué no se cumplió (o no pasó todavía)", r.missed) + ta("lesson", "Qué aprendí", r.lesson, "Una observación concreta para la próxima, no un juicio sobre la venta.") +
      (th && th.status === "vigente" ? '<label style="display:flex;gap:8px;align-items:center;font-size:14px;margin-top:6px"><input type="checkbox" id="rv-close"' + (r.closeThesis ? " checked" : "") + "> Cerrar la tesis vigente de " + esc(p.assetId) + "</label>" : "") +
      '<div class="foot"><button type="submit" class="btn">Guardar revisión</button><button type="button" class="btn ghost" data-act="close-form">Cancelar</button></div></form></div></div>';
    $("#overlay").innerHTML = h;
  }
  function readReviewForm() { var r = S.form.r, v = function (id) { var el = $("#rv-" + id); return el ? el.value.trim() : ""; }; r.fulfilled = v("fulfilled"); r.missed = v("missed"); r.lesson = v("lesson"); var cb = $("#rv-close"); r.closeThesis = !!(cb && cb.checked); }
  function reviewAI() {
    readReviewForm();
    var f = S.form, d = f.d, p = d.p, th = d.thesis;
    var ops = E.sortOps(store.state.ops.filter(function (o) { return inGroup(p.assetId)(o) && o.date <= p.closedDate && (!p.firstDate || o.date >= p.firstDate); })).map(function (o) { var x = describeOp(o); return { fecha: o.date, tipo: OPT[o.type] ? OPT[o.type].label : o.type, detalle: x.title, usd: r2(x.usd) }; });
    var data = { activo: p.assetId, desde: p.firstDate, hasta: p.closedDate, dias: p.daysHeld, resultado_usd: r2(p.totalUSD), resultado_pct: isNum(p.returnPct) ? r2(p.returnPct * 100, 1) : null, spy_mismo_periodo_pct: isNum(d.spy) ? r2(d.spy * 100, 1) : null, benchmark_ips_mismo_periodo_pct: isNum(d.ips) ? r2(d.ips * 100, 1) : null, operaciones: ops,
      tesis: th ? { fecha: th.date, historia: th.story, que_tiene_que_ocurrir: th.needs, que_la_invalidaria: th.risks, condiciones: th.review || [], scores: th.scores || {}, seguimientos: (th.checks || []).slice(-2) } : null, lo_que_ya_escribio: { cumplido: f.r.fulfilled, no_cumplido: f.r.missed, leccion: f.r.lesson } };
    var prompt = "Ayudá a Julio a escribir la revisión post-venta de una posición de su cartera. Reglas: usá SOLO los datos de abajo (no agregues hechos ni números); si no hay tesis guardada, decilo y basate en los números; nada de juzgar si vender estuvo bien o mal, ni recomendaciones de comprar o vender; la lección es una observación concreta y verificable para la próxima; si ya escribió algo, respetalo y completalo. Español rioplatense, breve.\n" +
      "Devolvé JSON: {\"cumplido\": \"2-4 oraciones\", \"no_cumplido\": \"2-4 oraciones\", \"leccion\": \"1-3 oraciones\"}.\n\nDATOS:\n" + JSON.stringify(data);
    f.busy = true; drawReviewForm();
    AI.sample.json(prompt, { modelTier: "default", cache: false }).then(function (r) {
      if (S.form !== f) return;
      f.busy = false; f.r.fulfilled = String(r.cumplido || f.r.fulfilled || ""); f.r.missed = String(r.no_cumplido || f.r.missed || ""); f.r.lesson = String(r.leccion || f.r.lesson || ""); f.r.aiDraft = true; drawReviewForm();
    }).catch(function (e) { if (S.form !== f) return; f.busy = false; drawReviewForm(); toast(aiErr(e), true); });
  }
  function saveReviewForm() {
    readReviewForm();
    var f = S.form, d = f.d, p = d.p, r = f.r;
    if (!r.fulfilled && !r.missed && !r.lesson) return toast("Escribí al menos una parte de la revisión.", true);
    var doc = { id: r.id, assetId: p.assetId, closedDate: p.closedDate, firstDate: p.firstDate, daysHeld: p.daysHeld, resultUSD: r2(p.totalUSD), resultPct: isNum(p.returnPct) ? p.returnPct : null, investedUSD: r2(p.investedUSD), spyPct: isNum(d.spy) ? d.spy : null, ipsPct: isNum(d.ips) ? d.ips : null, thesisId: d.thesis ? d.thesis.id : null, fulfilled: r.fulfilled, missed: r.missed, lesson: r.lesson, aiDraft: !!r.aiDraft };
    var pr = store.saveReview(doc);
    if (r.closeThesis && d.thesis && d.thesis.status === "vigente") pr = pr.then(function () { return store.saveThesis(Object.assign({}, d.thesis, { status: "cerrada", closedAt: p.closedDate, closeNote: "Posición vendida el " + fDate(p.closedDate) + ". Ver la revisión post-venta." })); });
    pr.then(function () { closeForm(); toast("Revisión guardada"); render(); }).catch(function (e) { toast(errMsg(e), true); });
  }

  /* ---------- Resumen del período (Inicio) ---------- */
  var SUM_LABEL = { w1: "la semana", m1: "el mes", m3: "los últimos 3 meses", ytd: "el año" };
  function summaryCard() {
    var u = S.ui, k = u.sumRange || "w1", s = (store.state.summaries || {})[k];
    var h = '<section class="panel sumcard"><div class="sec-title" style="margin-top:0"><h2>Resumen de ' + SUM_LABEL[k] + '</h2><div class="seg" role="group" aria-label="Período del resumen">' + ["w1", "m1", "m3", "ytd"].map(function (x) { return '<button type="button" data-act="sum-range" data-v="' + x + '" aria-pressed="' + (x === k) + '">' + { w1: "Semana", m1: "Mes", m3: "3 meses", ytd: "Año" }[x] + "</button>"; }).join("") + "</div></div>";
    if (s) h += '<div class="sumtext">' + mdLite(s.text || "") + '</div><p class="dim" style="font-size:12.5px;margin:8px 0 0">Del ' + fDate(s.from) + " al " + fDate(s.to) + " · generado " + whenTxt(s.createdAt) + ". Con IA, a partir de los números de la app.</p>";
    else h += '<p class="dim" style="margin:0">Un resumen corto de qué movió tu cartera en ' + SUM_LABEL[k] + ", contra SPY y tu benchmark, escrito con IA a partir de los números de la app.</p>";
    h += '<div style="margin-top:10px"><button type="button" class="btn sec small" data-act="sum-gen"' + (AI.sample && !u.sumBusy ? "" : " disabled") + ">" + (u.sumBusy ? '<span class="spin"></span>Escribiendo…' : s ? "Actualizar resumen" : "Generar resumen") + "</button>" + (AI.sample ? "" : ' <span class="dim" style="font-size:13px">Disponible al abrir la app desde Claude.</span>') + "</div></section>";
    return h;
  }
  function summaryGen() {
    var st = store.state, k = S.ui.sumRange || "w1", t = today(), from = E.refDates(t)[k];
    var pr = periodReturnM(from, t), b = E.benchReturns(st.bench || {}, from, t), fl = E.periodFlows(st, from, t);
    var V = E.variations(st, S.calc.positions.map(function (p) { return p.assetId; }), t);
    var mv = V.rows.map(function (r) { return { activo: r.id, pct: r.v[k] && isNum(r.v[k].pct) ? r2(r.v[k].pct * 100, 1) : null }; }).filter(function (x) { return x.pct !== null; }).sort(function (a, b) { return b.pct - a.pct; });
    var rep = (st.reports || []).filter(function (r) { return r.scope !== "activo" && (r.createdAt || "").slice(0, 10) >= from; })[0];
    var FL = { buy: "compras", sell: "ventas", opening: "saldos iniciales", dividend: "dividendos", coupon: "rentas", amortization: "amortizaciones", deposit: "depósitos", withdrawal: "retiros", exchange: "compra/venta de dólares", fee: "gastos" };
    var data = { periodo: { desde: from, hasta: t, nombre: SUM_LABEL[k] }, rendimiento_cartera_pct: isNum(pr.pct) ? r2(pr.pct * 100, 2) : null, ganancia_usd: r2(pr.gainUSD), completo: pr.complete, faltan_precios_de: pr.missing,
      spy_pct: isNum(b.spy) ? r2(b.spy * 100, 2) : null, benchmark_ips_pct: isNum(b.ips) ? r2(b.ips * 100, 2) : null,
      contribucion_usd: pr.contrib.slice(0, 6).map(function (x) { return { activo: x.id, usd: r2(x.gainUSD) }; }).concat(pr.contrib.slice(-3).map(function (x) { return { activo: x.id, usd: r2(x.gainUSD) }; })),
      mas_subieron_pct: mv.slice(0, 3), mas_bajaron_pct: mv.slice(-3).reverse(),
      movimientos: Object.keys(fl).map(function (x) { return { tipo: FL[x] || x, cantidad: fl[x].n, usd: r2(fl[x].usd) }; }),
      total_cartera_usd: r2(S.calc.totals.totalUSD), dolar_mep: S.calc.fx ? { valor: S.calc.fx.mep, fecha: S.calc.fx.date } : null,
      informe_del_analista: rep ? { fecha: rep.createdAt.slice(0, 10), lo_mas_importante: String(rep.highlight || "").replace(/\[s\d+(?:\s*,\s*s\d+)*\]/g, "") } : null };
    var prompt = "Escribí el resumen de " + SUM_LABEL[k] + " de la cartera de Julio (inversor argentino, todo medido en dólar MEP). Reglas: usá SOLO los números de abajo y citá los que importen; si el rendimiento está incompleto (faltan precios), decilo; nada binario: no digas comprar, vender ni mantener, ni des recomendaciones; podés mencionar lo más importante del informe del Analista si está. Formato: 4 a 6 viñetas cortas en español rioplatense, empezando por el rendimiento contra SPY y el benchmark del IPS, después qué activos lo explicaron, los movimientos del período y, si corresponde, una cosa a mirar. Sin títulos.\n\nDATOS:\n" + JSON.stringify(data);
    S.ui.sumBusy = true; render();
    AI.sample(prompt, { modelTier: "default", cache: false }).then(function (r) {
      return store.saveSummary(k, { from: from, to: t, text: String(r.text || "").slice(0, 4000), basis: { pct: data.rendimiento_cartera_pct, spy: data.spy_pct, ips: data.benchmark_ips_pct } });
    }).then(function () { S.ui.sumBusy = false; render(); }).catch(function (e) { S.ui.sumBusy = false; toast(aiErr(e), true); render(); });
  }

  /* ---------- Bloque de la Ficha ---------- */
  function fichaAnalysis(id, a) {
    var t = currentThesis(id) || thesesOf(id)[0], nw = latestNewsFor(id), h = "";
    var j = lastJobOf("news", function (x) { return x.scope === "activo" && x.assetId === id; }), run = j && jobRunning(j) && !jobStale(j);
    h += '<div class="sec-title"><h2>Tesis</h2><button type="button" class="btn sec small" data-act="' + (t ? "thesis-open" : "thesis-new-asset") + '" data-id="' + esc(t ? t.id : id) + '">' + (t ? "Ver tesis" : "Escribir tesis") + "</button></div>";
    if (t) { var stl = ST_LABEL[t.status] || ["", t.status]; h += '<div class="panel" style="font-size:14px"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="pill ' + stl[0] + '">' + stl[1] + '</span><span class="dim">' + fDate(t.date) + "</span>" + scoresHtml(t) + "</div>" + (thSummary(t) ? '<p style="margin:8px 0 0">' + esc(String(thSummary(t)).slice(0, 300)) + "</p>" : "") + '<div style="margin-top:8px">' + levelsHtml(t, true) + "</div>" + (t.checks && t.checks.length ? '<p class="dim" style="margin:6px 0 0;font-size:13px">Último seguimiento (' + fDate(t.checks[t.checks.length - 1].at.slice(0, 10)) + "): " + esc(String(t.checks[t.checks.length - 1].resumen || "").slice(0, 220)) + "</p>" : "") + "</div>"; }
    else h += '<p class="dim" style="margin:0">Sin tesis. Anotá por qué lo tenés' + (EQUITY.indexOf(a.type) >= 0 ? " o pedile un borrador al Analista desde Tesis de activos" : "") + ".</p>";
    h += '<div class="sec-title"><h2>Noticias</h2><button type="button" class="btn sec small" data-act="news-asset" data-id="' + esc(id) + '"' + (run || S.busy || !analystReady() ? " disabled" : "") + ">" + (run ? '<span class="spin"></span>Buscando…' : "Buscar noticias") + "</button></div>";
    if (nw) h += '<div class="panel" style="font-size:14px"><p style="margin:0">' + citeHtml(nw.item.text, nw.report.sources) + '</p><p class="dim" style="margin:6px 0 0;font-size:12.5px">Informe del ' + whenTxt(nw.report.createdAt) + ' · <button type="button" class="btn ghost small" style="padding:0 4px" data-act="rep-open" data-id="' + esc(nw.report.id) + '">ver informe</button></p></div>';
    else h += '<p class="dim" style="margin:0">Todavía no hay noticias de este activo. "Buscar noticias" le pide al Analista lo del último mes, con fuente.</p>';
    return h;
  }

  /* ================= ETAPA 6: IPS (techos y simulador) E IMPUESTOS ================= */
  function ipsCeilings() {
    var over = (store.state.settings && store.state.settings.ipsMax) || {};
    return E.IPS_CEILINGS.map(function (c) { return Object.assign({}, c, isNum(over[c.key]) && Math.abs(over[c.key] - c.max) > 1e-9 ? { max: over[c.key], edited: true } : {}); });
  }
  function ipsHoldings() { return S.calc.positions.map(function (p) { var a = p.asset || {}; return { id: p.assetId, valueUSD: p.valueUSD, costUSD: p.costUSD, lynch: a.lynch || "", block: a.block || "", type: a.type || "", geo: a.geo || "" }; }); }
  function ipsNow() { return E.ipsCheck(ipsHoldings(), S.calc.totals.cashUSD, ipsCeilings()); }
  var IPS_ST = { ok: ["ok", "Dentro"], cerca: ["warn", "Cerca del techo"], excedido: ["err", "Excedido"] };
  function ipsBar(w, max) {
    var scale = Math.max(max * 1.25, w, 0.0001), pw = Math.min(100, w / scale * 100), pm = Math.min(100, max / scale * 100);
    return '<span class="ipsbar" aria-hidden="true"><i class="' + (w > max ? "over" : w >= max * 0.9 ? "near" : "") + '" style="width:' + pw.toFixed(1) + '%"></i><b style="left:' + pm.toFixed(1) + '%"></b></span>';
  }
  function vIps() {
    var st = store.state, c = S.calc, u = S.ui;
    var h = ph("IPS", "Techos de tu IPS: máximos independientes por categoría, sobre la cartera total. Frenan la concentración; no son una asignación objetivo ni dicen qué comprar o vender.", '<button type="button" class="btn sec" data-act="ips-edit">' + (u.ipsEdit ? "Cancelar edición" : "Editar techos") + "</button>");
    if (!c.positions.length) return h + '<div class="empty"><h2>Sin posiciones todavía</h2><p>Cuando cargues tus tenencias y sus precios, acá vas a ver cuánto pesa cada categoría contra los techos del IPS.</p></div>';
    var r = ipsNow();
    h += '<div class="ribbon">' + kpi("Cartera total", fUSD(r.totalUSD, { dec: 0 }), "", (trackCash() ? "Posiciones con precio + efectivo" : "Posiciones con precio"), "teal") +
      kpi("Techos excedidos", String(r.exceeded.length), r.exceeded.length ? "dn" : "up", r.exceeded.length ? r.exceeded.map(function (x) { return x.label; }).join(" · ") : "Todo dentro de los techos", r.exceeded.length ? "coral" : "green") +
      kpi("Cerca del techo", String(r.near.length), "", "Desde el 90% del máximo", "amber") +
      kpi("Sin clasificar", String(r.unclassified.length + r.unpriced.length), r.unclassified.length + r.unpriced.length ? "dn" : "", (r.unclassified.length ? r.unclassified.length + " sin categoría o bloque" : "Todo clasificado") + (r.unpriced.length ? " · " + r.unpriced.length + " sin precio" : ""), "violet") + "</div>";
    if (u.ipsEdit) h += ipsEditForm();
    // celular: tarjetas (la tabla se oculta por CSS)
    h += '<ul class="ipscards">' + r.rows.map(function (x) { var s = IPS_ST[x.status], open = u.ipsOpen === x.key; return '<li data-act="ips-open" data-id="' + x.key + '"><div class="top"><button type="button" class="rowbtn" data-act="ips-open" data-id="' + x.key + '" aria-expanded="' + open + '"><b>' + esc(x.label) + '</b></button><span class="pill ' + s[0] + '">' + s[1] + "</span></div>" + ipsBar(x.weight, x.max) + '<div class="meta"><span>Actual <b>' + fPct(x.weight, 1).replace("+", "") + "</b></span><span>Techo " + fPct(x.max, 0).replace("+", "") + "</span>" + (x.sub && x.weight > 0 ? "<span>Argentina " + fPct(x.sub[E.EM_SUB_AR], 1).replace("+", "") + " · EM global " + fPct(x.sub[E.EM_SUB_GL], 1).replace("+", "") + "</span>" : "") + '<span class="' + (x.roomUSD < 0 ? "dn" : "") + '">Margen ' + (x.roomUSD < 0 ? "−" + fUSD(-x.roomUSD, { dec: 0 }) : fUSD(x.roomUSD, { dec: 0 })) + "</span></div>" + (open && x.assets.length ? '<div class="meta">' + x.assets.map(function (a) { return esc(a.id) + " " + fPct(a.weight, 1).replace("+", ""); }).join(" · ") + "</div>" : "") + "</li>"; }).join("") + "</ul>";
    h += '<div class="tw ipswide" tabindex="0"><table class="wide ipstable"><thead><tr><th class="l" scope="col">Categoría</th><th class="l" scope="col">Peso vs. techo</th><th scope="col">Actual</th><th scope="col">Techo</th><th scope="col">Margen</th><th class="l" scope="col">Estado</th></tr></thead><tbody>' +
      r.rows.map(function (x) {
        var s = IPS_ST[x.status], open = u.ipsOpen === x.key;
        return '<tr class="row" data-act="ips-open" data-id="' + x.key + '"><td class="l"><button type="button" class="rowbtn" data-act="ips-open" data-id="' + x.key + '" aria-expanded="' + open + '"><b>' + esc(x.label) + "</b></button>" + (x.assets.length ? '<span class="sub">' + x.assets.length + " activo" + (x.assets.length > 1 ? "s" : "") + "</span>" + (x.sub && x.weight > 0 ? '<span class="sub" style="white-space:normal">Argentina ' + fPct(x.sub[E.EM_SUB_AR], 1).replace("+", "") + " · EM global " + fPct(x.sub[E.EM_SUB_GL], 1).replace("+", "") + "</span>" : "") : "") + '</td><td class="l" style="min-width:150px">' + ipsBar(x.weight, x.max) + '</td><td class="num">' + fPct(x.weight, 1).replace("+", "") + '</td><td class="num">' + fPct(x.max, 0).replace("+", "") + (ipsCeilings().filter(function (cc) { return cc.key === x.key && cc.edited; }).length ? ' <span class="dim" title="Editado por vos">✎</span>' : "") + '</td><td class="num ' + (x.roomUSD < 0 ? "dn" : "") + '">' + (x.roomUSD < 0 ? "−" + fUSD(-x.roomUSD, { dec: 0 }) : fUSD(x.roomUSD, { dec: 0 })) + '</td><td class="l"><span class="pill ' + s[0] + '">' + s[1] + "</span></td></tr>" +
          (open ? '<tr class="detail"><td colspan="6">' + (x.assets.length || x.block === "Cash" ? (x.block === "Cash" ? '<p class="dim" style="margin:0 0 6px">Efectivo en los brokers: ' + fUSD(r.cashUSD, { dec: 0 }) + "</p>" : "") + '<ul class="ipsassets">' + x.assets.map(function (a) { return '<li><button type="button" class="tk linkish" data-act="open-asset" data-id="' + esc(a.id) + '">' + esc(a.id) + "</button><span>" + fUSD(a.valueUSD, { dec: 0 }) + "</span><span class=\"dim\">" + fPct(a.weight, 1).replace("+", "") + "</span></li>"; }).join("") + "</ul>" : '<p class="dim" style="margin:0">No tenés activos en esta categoría.</p>') + "</td></tr>" : "");
      }).join("") + "</tbody></table></div>";
    h += '<p class="note">Fuente de los techos: ' + esc(E.IPS_SOURCE) + ". No son bandas que reparten un 100%: pueden sumar más. Margen = cuánto podría crecer la categoría (en US$ de hoy) antes de tocar el techo.</p>";
    if (r.unclassified.length || r.noCeiling.length || r.unpriced.length) {
      h += '<div class="alerts">';
      if (r.unclassified.length) h += '<div class="alert warn"><div><b>Sin clasificar: ' + esc(r.unclassified.join(", ")) + "</b><p>Completá la categoría Lynch y el bloque (Nivel 1) en Cartera › Activos › Clasificación (también se puede importar desde Excel) para que cuenten contra un techo.</p></div><button type=\"button\" class=\"btn small\" data-nav=\"activos\">Ir a Clasificación</button></div>";
      if (r.noCeiling.length) h += '<div class="alert"><div><b>Sin techo en el IPS: ' + esc(r.noCeiling.map(function (x) { return x.id + " (" + (x.lynch || "—") + " · " + x.block.replace("Acciones-", "") + ")"; }).join(", ")) + "</b><p>El IPS no define un máximo para esa combinación. Si corresponde otra categoría, corregila en Activos; si no, es una decisión del IPS (Momento A).</p></div></div>";
      if (r.unpriced.length) h += '<div class="alert"><div><b>Sin precio: ' + esc(r.unpriced.join(", ")) + "</b><p>No entran en el cálculo hasta que tengan precio.</p></div></div>";
      h += "</div>";
    }
    // composición contra el benchmark (referencia)
    var eq = r.rows.filter(function (x) { return /^Acciones-/.test(x.block); }).reduce(function (t, x) { return t + x.valueUSD; }, 0) + r.noCeiling.filter(function (x) { return /^Acciones-/.test(x.block); }).reduce(function (t, x) { return t + x.valueUSD; }, 0);
    var get = function (k) { return (r.rows.filter(function (x) { return x.key === k; })[0] || {}).valueUSD || 0; };
    var comp = [["Renta variable", eq, 0.55], ["Renta fija (bonos)", get("bonos"), 0.35], ["Oro / activos reales", get("oro"), 0.10], ["Efectivo", get("cash"), 0]];
    h += '<div class="sec-title"><h2>Composición vs. benchmark</h2><small>el benchmark es la vara para medir el rendimiento, no un objetivo de asignación</small></div><div class="tw" tabindex="0"><table><thead><tr><th class="l" scope="col">Bloque</th><th scope="col">Tu cartera</th><th scope="col">Benchmark IPS</th></tr></thead><tbody>' +
      comp.map(function (x) { return '<tr><td class="l">' + x[0] + '</td><td class="num">' + fPct(r.totalUSD > 0 ? x[1] / r.totalUSD : 0, 1).replace("+", "") + '</td><td class="num">' + (x[2] ? fPct(x[2], 0).replace("+", "") : "—") + "</td></tr>"; }).join("") + "</tbody></table></div>" +
      '<p class="note">Liquidez: el IPS prevé que ~15% de la cartera tenga horizonte de 2 a 3 años. BTC está fuera del alcance de la app.</p>';
    h += ipsCompo(r);
    h += simulatorHtml(r);
    return h;
  }
  function ipsEditForm() {
    var cs = ipsCeilings();
    return '<form id="ips-form" class="panel" style="margin-bottom:14px" novalidate><h2 style="margin:0 0 4px;font-size:16px">Editar techos</h2><p class="dim" style="margin:0 0 12px;font-size:13.5px">Según tu marco, el IPS solo se modifica ante un cambio permanente de circunstancias (Cap. 2.3), nunca por volatilidad. Los cambios quedan en el historial.</p><div class="ipsedit">' +
      cs.map(function (c) { return '<div class="field"><label for="ipsmax-' + c.key + '">' + esc(E.ceilingLabel(c)) + '</label><input type="text" inputmode="decimal" class="numin" id="ipsmax-' + c.key + '" value="' + nf(c.max * 100, 0) + '"><span class="hint">% máximo' + (c.edited ? " · original " + nf(E.IPS_CEILINGS.filter(function (o) { return o.key === c.key; })[0].max * 100, 0) + "%" : "") + "</span></div>"; }).join("") +
      '</div><div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button type="submit" class="btn">Guardar techos</button><button type="button" class="btn ghost" data-act="ips-reset">Volver a los del IPS confirmado</button></div></form>';
  }
  function saveIpsForm() {
    var over = {}, bad = [];
    // Se guardan siempre los 13 techos: así el resultado no depende de cómo la base mezcla los campos.
    E.IPS_CEILINGS.forEach(function (c) { var v = parseNum(($("#ipsmax-" + c.key) || {}).value); if (!isNum(v) || v <= 0 || v > 100) bad.push(E.ceilingLabel(c)); else over[c.key] = Math.round(v * 100) / 10000; });
    if (bad.length) return toast("Revisá: " + bad.join(", ") + " (entre 1 y 100).", true);
    store.saveSettings({ ipsMax: over }).then(function () { store._audit("edición", "techos del IPS", "ipsMax", null, over); S.ui.ipsEdit = false; toast("Techos guardados"); render(); }).catch(function (e) { toast(errMsg(e), true); });
  }

  /* ---------- Simulador "qué pasa si" ---------- */
  function simulatorHtml(before) {
    var u = S.ui, moves = u.sim || [], d = u.simDraft || (u.simDraft = { kind: "buy", id: "", usd: "", pct: "", funding: "cash", newId: "", lynch: "", block: "" });
    var ids = S.calc.positions.map(function (p) { return p.assetId; }).sort();
    var h = '<div class="sec-title"><h2>¿Qué pasa si…?</h2><small>simulación: no cambia tu cartera ni es una recomendación</small></div><section class="panel sim">';
    var targetOpts = d.kind === "var" ? ids.concat(BLOQUES.filter(function (b) { return b !== "Cash"; }).map(function (b) { return "bloque:" + b; })) : ids;
    h += '<form id="sim-form" class="simrow" novalidate><div class="field"><label for="sim-kind">Movimiento</label><select id="sim-kind">' + [["buy", "Comprar"], ["sell", "Vender"], ["var", "Cambio de precio"]].map(function (x) { return '<option value="' + x[0] + '"' + (d.kind === x[0] ? " selected" : "") + ">" + x[1] + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="sim-id">' + (d.kind === "var" ? "Activo o bloque" : "Activo") + '</label><select id="sim-id"><option value="">Elegí</option>' + targetOpts.map(function (k) { return '<option value="' + esc(k) + '"' + (d.id === k ? " selected" : "") + ">" + esc(k.replace("bloque:", "Todo el bloque ")) + "</option>"; }).join("") + (d.kind === "buy" ? '<option value="__new"' + (d.id === "__new" ? " selected" : "") + ">Un activo nuevo…</option>" : "") + "</select></div>" +
      (d.kind === "var" ? '<div class="field"><label for="sim-pct">Variación %</label><input type="text" inputmode="decimal" class="numin" id="sim-pct" value="' + esc(d.pct) + '" placeholder="-30"></div>' : '<div class="field"><label for="sim-usd">Monto US$</label><input type="text" inputmode="decimal" class="numin" id="sim-usd" value="' + esc(d.usd) + '" placeholder="5.000"></div>') +
      (d.kind === "buy" && trackCash() ? '<div class="field"><label for="sim-fund">Con</label><select id="sim-fund"><option value="cash"' + (d.funding === "cash" ? " selected" : "") + '>Efectivo que ya tenés</option><option value="aporte"' + (d.funding === "aporte" ? " selected" : "") + ">Un aporte nuevo</option></select></div>" : "") +
      (d.kind === "buy" && d.id === "__new" ? '<div class="field"><label for="sim-new">Ticker</label><input type="text" id="sim-new" value="' + esc(d.newId) + '" placeholder="PG" style="text-transform:uppercase"></div><div class="field"><label for="sim-lynch">Categoría</label><select id="sim-lynch"><option value="">Elegí</option>' + LYNCH.map(function (x) { return '<option' + (d.lynch === x ? " selected" : "") + ">" + x + "</option>"; }).join("") + '</select></div><div class="field"><label for="sim-block">Bloque</label><select id="sim-block"><option value="">Elegí</option>' + BLOQUES.map(function (x) { return '<option' + (d.block === x ? " selected" : "") + ">" + x + "</option>"; }).join("") + "</select></div>" : "") +
      '<div class="field"><span class="lbl-spacer" aria-hidden="true">&nbsp;</span><button type="submit" class="btn sec">Agregar</button></div></form>';
    if (!moves.length) return h + '<p class="dim" style="margin:10px 0 0;font-size:13.5px">Agregá uno o más movimientos (por ejemplo, vender US$ 5.000 de un activo y comprar otro con ese efectivo, o "¿y si las desarrolladas caen 30%?") para ver cómo quedan los techos.</p></section>';
    h += '<ul class="simmoves">' + moves.map(function (m, i) { return "<li>" + esc(simMoveText(m)) + ' <button type="button" class="icon-btn" data-act="sim-rm" data-v="' + i + '" aria-label="Quitar">' + ICON.close + "</button></li>"; }).join("") + '</ul><button type="button" class="btn ghost small" data-act="sim-clear">Limpiar todo</button>';
    var sim = E.simulateMoves(ipsHoldings(), S.calc.totals.cashUSD, moves, { noCash: !trackCash() }), after = E.ipsCheck(sim.holdings, sim.cashUSD, ipsCeilings());
    var changed = after.rows.filter(function (x, i) { var b = before.rows[i]; return Math.abs(x.weight - b.weight) > 1e-6; });
    h += '<div class="ribbon" style="margin-top:12px">' + kpi("Cartera total", fUSD(after.totalUSD, { dec: 0 }), "", "Hoy " + fUSD(before.totalUSD, { dec: 0 }), "teal") + (trackCash() ? kpi("Efectivo después", fUSD(sim.cashUSD, { dec: 0 }), sim.cashUSD < 0 ? "dn" : "", "Hoy " + fUSD(S.calc.totals.cashUSD, { dec: 0 }), "violet") : "") +
      kpi("Resultado realizado estimado", fUSD(sim.realizedUSD, { sign: true, dec: 0 }), cls(sim.realizedUSD), "De las ventas, con el costo promedio (PPP)", "amber") + kpi("Techos excedidos", before.exceeded.length + " → " + after.exceeded.length, after.exceeded.length > before.exceeded.length ? "dn" : after.exceeded.length < before.exceeded.length ? "up" : "", "Antes → después", "coral") + "</div>";
    h += '<ul class="ipscards simcards">' + changed.map(function (x) { var b = before.rows.filter(function (y) { return y.key === x.key; })[0], s0 = IPS_ST[b.status], s1 = IPS_ST[x.status]; return '<li><div class="top"><b>' + esc(x.label) + "</b><span>" + (b.status !== x.status ? '<span class="pill ' + s0[0] + '">' + s0[1] + "</span> → " : "") + '<span class="pill ' + s1[0] + '">' + s1[1] + '</span></span></div><div class="meta"><span>' + fPct(b.weight, 1).replace("+", "") + " → <b>" + fPct(x.weight, 1).replace("+", "") + "</b></span><span>Techo " + fPct(x.max, 0).replace("+", "") + "</span></div></li>"; }).join("") + "</ul>";
    h += '<div class="tw ipswide" tabindex="0"><table><thead><tr><th class="l" scope="col">Categoría</th><th scope="col">Antes</th><th scope="col">Después</th><th scope="col">Techo</th><th class="l" scope="col">Estado</th></tr></thead><tbody>' +
      (changed.length ? changed : after.rows.slice(0, 0)).map(function (x) { var b = before.rows.filter(function (y) { return y.key === x.key; })[0], s0 = IPS_ST[b.status], s1 = IPS_ST[x.status]; return '<tr><td class="l">' + esc(x.label) + '</td><td class="num">' + fPct(b.weight, 1).replace("+", "") + '</td><td class="num"><b>' + fPct(x.weight, 1).replace("+", "") + '</b></td><td class="num">' + fPct(x.max, 0).replace("+", "") + '</td><td class="l">' + (b.status !== x.status ? '<span class="pill ' + s0[0] + '">' + s0[1] + '</span> → ' : "") + '<span class="pill ' + s1[0] + '">' + s1[1] + "</span></td></tr>"; }).join("") + "</tbody></table></div>";
    if (!changed.length) h += '<p class="dim" style="font-size:13.5px">Ningún techo cambia con estos movimientos.</p>';
    if (after.unclassified.length > before.unclassified.length) h += '<p class="dim" style="font-size:13.5px">Hay activos simulados sin categoría o bloque: no cuentan contra ningún techo.</p>';
    if (sim.notes.length) h += '<div class="alert warn" style="margin-top:10px"><div><b>A tener en cuenta</b><p>' + esc(sim.notes.join(" ")) + "</p></div></div>";
    return h + '<p class="note">Los pesos se calculan con los precios de hoy. El resultado realizado es una estimación con el PPP en dólar MEP (sin comisiones ni impuestos).</p></section>';
  }
  function simMoveText(m) {
    if (m.kind === "var") return "Cambio de precio de " + (m.id || "").replace("bloque:", "todo el bloque ") + ": " + (m.pct > 0 ? "+" : "") + nf(m.pct * 100, 1) + "%";
    return (m.kind === "buy" ? "Comprar " : "Vender ") + fUSD(m.usd, { dec: 0 }) + " de " + m.id + (m.kind === "buy" ? (m.funding === "aporte" ? " con un aporte nuevo" : " con efectivo") + (m.lynch || m.block ? " (" + [m.lynch, m.block].filter(Boolean).join(" · ") + ")" : "") : "");
  }
  function simAdd() {
    var d = S.ui.simDraft, m = { kind: d.kind };
    if (d.kind === "buy" && d.id === "__new") {
      m.id = String(d.newId || "").trim().toUpperCase(); m.lynch = d.lynch; m.block = d.block;
      if (!m.id) return toast("Escribí el ticker del activo nuevo.", true);
      if (!m.block || (/^Acciones-/.test(m.block) && !m.lynch)) return toast("Elegí la categoría y el bloque del activo nuevo.", true);
    } else m.id = d.id;
    if (!m.id) return toast("Elegí el activo.", true);
    if (d.kind === "var") { var p = parseNum(d.pct); if (!isNum(p) || p <= -100 || p === 0) return toast("Escribí la variación en % (por ejemplo −30).", true); m.pct = p / 100; }
    else { var v = parseNum(d.usd); if (!(v > 0)) return toast("Escribí el monto en US$.", true); m.usd = v; if (d.kind === "buy") m.funding = d.funding; }
    S.ui.sim = (S.ui.sim || []).concat([m]); S.ui.simDraft = { kind: d.kind, id: "", usd: "", pct: "", funding: d.funding, newId: "", lynch: "", block: "" }; render();
  }

  /* ---------- Impuestos: datos del año ---------- */
  function taxYears() { var ys = {}; store.state.ops.forEach(function (o) { if (o.date) ys[o.date.slice(0, 4)] = 1; }); var cur = +today().slice(0, 4); ys[cur] = 1; ys[cur - 1] = 1; return Object.keys(ys).map(Number).sort(function (a, b) { return b - a; }); }
  function taxYear() { if (S.ui.taxYear) return S.ui.taxYear; var t = today(); return +t.slice(5, 7) <= 6 ? +t.slice(0, 4) - 1 : +t.slice(0, 4); }
  function taxBna(y) { var tf = (store.state.settings.taxFx || {})[y]; return tf && isNum(tf.bna) ? tf : null; }
  function vImpuestos() {
    var u = S.ui, y = taxYear(), R = E.annualReport(store.state, y), bna = taxBna(y);
    var h = ph("Impuestos", "Los datos de tu cartera para declarar: tenencias al 31/12, rentas cobradas, ventas con su costo y gastos. No es una liquidación: los criterios cambian y conviene revisarlos con tu contador.",
      '<div class="field" style="min-width:110px"><label for="tax-year">Año</label><select id="tax-year">' + taxYears().map(function (x) { return '<option' + (x === y ? " selected" : "") + ">" + x + "</option>"; }).join("") + '</select></div><button type="button" class="btn" data-act="tax-xlsx"' + (S.caps.downloads && window.XLSX ? "" : " disabled") + ">Exportar a Excel</button>");
    if (+today().slice(0, 4) === y) h += '<div class="alert"><div><b>El año ' + y + " todavía no terminó</b><p>Las tenencias se muestran al 31/12 con los últimos precios guardados; el reporte definitivo es después del cierre del año.</p></div></div>";
    if (R.errors.length) h += '<div class="alert err"><div><b>Hay ' + R.errors.length + " operaciones con problemas hasta el 31/12/" + y + "</b><p>No se tienen en cuenta: corregilas para que el reporte sea completo.</p></div><button type=\"button\" class=\"btn small\" data-act=\"go-errors\">Revisar</button></div>";
    var hs = R.holdings, stale = hs.filter(function (x) { return x.priceAgeDays === null || x.priceAgeDays > 7; });
    var usdQuoted = hs.filter(function (x) { return x.currency !== "ARS"; });
    var arsOf = function (x) { return isNum(x.valueARS) ? x.valueARS : (bna && isNum(x.valueNative) ? x.valueNative * (x.currency === "USD_CABLE" ? (bna.bnaCable || bna.bna) : bna.bna) : null); };
    var totARS = hs.reduce(function (t, x) { var v = arsOf(x); return isNum(v) ? t + v : t; }, 0), missARS = hs.filter(function (x) { return !isNum(arsOf(x)); }).length;
    h += '<div class="ribbon">' + kpi("Tenencias al 31/12", fUSD(R.totals.holdingsUSD, { dec: 0 }), "", hs.length + " tenencias por broker" + (missARS ? "" : " · " + fARS(totARS, { dec: 0 })), "teal") +
      kpi("Rentas cobradas", fUSD(R.totals.incomeUSD, { dec: 0 }), "", R.income.length + " cobros · " + fARS(R.totals.incomeARS, { dec: 0 }) + (R.totals.incomeARSincomplete ? " (incompleto)" : ""), "violet") +
      kpi("Resultado de ventas", fUSD(R.totals.salesResultUSD, { sign: true, dec: 0 }), cls(R.totals.salesResultUSD), R.realizations.filter(function (x) { return x.type === "sell"; }).length + " ventas · en pesos históricos " + fARS(R.totals.salesResultARS, { sign: true, dec: 0 }) + (R.totals.salesResultARSincomplete ? " (incompleto)" : ""), "amber") +
      kpi("Gastos y comisiones", fUSD(R.totals.feesUSD, { dec: 0 }), "", "Pagados en el año", "coral") + "</div>";
    // 1. Tenencias
    h += '<div class="sec-title"><h2>1 · Tenencias al 31/12/' + y + "</h2><small>valuación con el último precio guardado hasta esa fecha</small></div>";
    if (usdQuoted.length) h += '<form id="tax-fx-form" class="toolbar" novalidate><div class="field" style="max-width:240px"><label for="tax-bna">Dólar comprador BNA al cierre</label><input type="text" inputmode="decimal" class="numin" id="tax-bna" value="' + (bna ? nf(bna.bna, 2) : "") + '" placeholder="1.450,00"><span class="hint">Lo cargás vos (dato del BNA); se usa para pasar a pesos lo que cotiza en dólares.</span></div><div class="field"><span class="lbl-spacer" aria-hidden="true">&nbsp;</span><button type="submit" class="btn sec small">Guardar</button></div>' + (R.mep31 ? '<p class="dim" style="font-size:13px;margin:22px 0 0">Referencia: MEP ' + fNum(R.mep31.mep, 2) + " del " + fDate(R.mep31.date) + " (no es el que pide AFIP/ARCA).</p>" : "") + "</form>";
    h += hs.length ? '<div class="tw" tabindex="0"><table class="wide"><thead><tr><th class="l" scope="col">Activo</th><th class="l" scope="col">Broker</th><th scope="col">Cantidad</th><th scope="col">Precio</th><th scope="col">Valor (moneda de cotización)</th><th scope="col">Valor en pesos</th><th scope="col">Valor US$ MEP</th></tr></thead><tbody>' +
      hs.map(function (x) { var ars = arsOf(x); return '<tr><td class="l"><span class="tk">' + esc(x.assetId) + '</span><span class="sub">' + esc(TYPE_LABEL[x.type] || x.type || "") + '</span></td><td class="l">' + esc(x.broker) + '</td><td class="num">' + fQty(x.qty) + '</td><td class="num">' + (isNum(x.price) ? fMoney(x.price, x.currency) + '<small class="' + (x.priceAgeDays > 7 ? "dn" : "dim") + '">' + fDate(x.priceDate) + "</small>" : '<span class="dn">sin precio</span>') + '</td><td class="num">' + (isNum(x.valueNative) ? fMoney(x.valueNative, x.currency) : "—") + '</td><td class="num">' + (isNum(ars) ? fARS(ars) : '<span class="dim" title="Cargá el dólar comprador BNA">—</span>') + '</td><td class="num">' + (isNum(x.valueUSD) ? fUSD(x.valueUSD) : "—") + "</td></tr>"; }).join("") + "</tbody></table></div>" : '<p class="dim">Sin tenencias al 31/12/' + y + ".</p>";
    if (stale.length) h += '<p class="note dn">Sin precio de cierre del año (o de más de 7 días antes): ' + esc(stale.map(function (x) { return x.assetId; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(", ")) + ". Cargá el precio del último día hábil en Precios.</p>";
    // 2. Rentas
    h += '<div class="sec-title"><h2>2 · Dividendos y rentas cobradas</h2><small>en pesos, al dólar MEP de cada fecha</small></div>';
    h += R.income.length ? '<div class="tw" tabindex="0"><table class="wide"><thead><tr><th class="l" scope="col">Fecha</th><th class="l" scope="col">Activo</th><th class="l" scope="col">Tipo</th><th class="l" scope="col">Broker</th><th scope="col">Bruto</th><th scope="col">Retenido</th><th scope="col">Neto</th><th scope="col">Neto en pesos</th><th scope="col">Neto US$</th></tr></thead><tbody>' +
      R.income.map(function (x) { return '<tr><td class="l">' + fDate(x.date) + '</td><td class="l"><span class="tk">' + esc(x.assetId) + '</span></td><td class="l">' + (x.type === "dividend" ? "Dividendo" : "Renta") + '</td><td class="l">' + esc(x.broker) + '</td><td class="num">' + fMoney(x.gross, x.currency) + '</td><td class="num">' + (x.withheld ? fMoney(x.withheld, x.currency) : "—") + '</td><td class="num">' + fMoney(x.net, x.currency) + '</td><td class="num">' + (isNum(x.netARS) ? fARS(x.netARS) : "—") + '</td><td class="num">' + (isNum(x.netUSD) ? fUSD(x.netUSD) : "—") + "</td></tr>"; }).join("") + "</tbody></table></div>" : '<p class="dim">Sin dividendos ni rentas cobradas en ' + y + ".</p>";
    // 3. Ventas y amortizaciones
    var sells = R.realizations.filter(function (x) { return x.type === "sell"; }), amort = R.realizations.filter(function (x) { return x.type === "amortization"; });
    h += '<div class="sec-title"><h2>3 · Ventas</h2><small>costo por precio promedio ponderado del broker · en pesos con el tipo de cambio de cada operación</small></div>';
    h += sells.length ? realTable(sells, false) : '<p class="dim">Sin ventas en ' + y + ".</p>";
    if (amort.length) h += '<div class="sec-title"><h2>Amortizaciones cobradas</h2></div>' + realTable(amort, true);
    // 4. Gastos y fondos
    var f = R.fees;
    h += '<div class="sec-title"><h2>4 · Gastos, comisiones y movimientos de fondos</h2></div><div class="panel" style="font-size:14px">Comisiones y gastos: ' + ["ARS", "USD_MEP", "USD_CABLE"].filter(function (k) { return f[k]; }).map(function (k) { return fMoney(f[k], k); }).join(" · ") + (f.usd ? " (≈ " + fUSD(f.usd) + ")" : "") + (["ARS", "USD_MEP", "USD_CABLE"].some(function (k) { return f[k]; }) ? "" : "sin gastos registrados") +
      (R.funds.length ? "<br>Depósitos y retiros: " + R.funds.map(function (x) { return fDateS(x.date) + " " + (x.type === "deposit" ? "depósito " : "retiro ") + fMoney(x.amount, x.currency) + " (" + esc(x.broker) + ")"; }).join(" · ") : "") + "</div>";
    // 5. Normas vigentes
    var j = lastJobOf("taxrules", function (x) { return +x.year === y; }), run = j && jobRunning(j) && !jobStale(j);
    var rep = (store.state.reports || []).filter(function (x) { return x.kind === "tax" && +x.year === y; })[0];
    h += '<div class="sec-title"><h2>5 · Normas vigentes para ' + y + '</h2><button type="button" class="btn sec small" data-act="tax-rules"' + (run || S.busy || !analystReady() ? " disabled" : "") + ">" + (run ? '<span class="spin"></span>Buscando…' : rep ? "Actualizar" : "Pedir resumen al Analista") + "</button></div>";
    h += anaBanner(j, "buscando las normas de Bienes Personales y Ganancias para " + y, "entre 5 y 10 minutos");
    h += rep ? reportHtml(rep) : '<p class="dim">El Analista busca en fuentes oficiales y especializadas (ARCA, Boletín Oficial, prensa económica) cómo tributan en ' + y + " tus tipos de activo en Bienes Personales y Ganancias, con fecha y fuente. Tu IPS pide verificar esto cada vez porque cambia seguido.</p>";
    h += '<p class="note">No es asesoramiento impositivo. Los números salen de tus operaciones cargadas; revisá que estén todas antes de usarlos.</p>';
    return h;
  }
  function realTable(list, amort) {
    return '<div class="tw" tabindex="0"><table class="wide"><thead><tr><th class="l" scope="col">Fecha</th><th class="l" scope="col">Activo</th><th class="l" scope="col">Broker</th><th scope="col">' + (amort ? "Capital" : "Cantidad") + '</th><th scope="col">Neto cobrado</th><th scope="col">Costo US$</th><th scope="col">Resultado US$</th><th scope="col">Neto en pesos</th><th scope="col">Costo en pesos</th><th scope="col">Resultado en pesos</th></tr></thead><tbody>' +
      list.map(function (x) { return '<tr><td class="l">' + fDate(x.date) + '</td><td class="l"><span class="tk">' + esc(x.assetId) + '</span></td><td class="l">' + esc(x.broker) + '</td><td class="num">' + fQty(x.qty) + '</td><td class="num">' + fMoney(x.native, x.currency) + '</td><td class="num">' + fUSD(x.costUSD) + '</td><td class="num ' + cls(x.resultUSD) + '">' + fUSD(x.resultUSD, { sign: true }) + '</td><td class="num">' + (isNum(x.proceedsARS) ? fARS(x.proceedsARS) : "—") + '</td><td class="num">' + (isNum(x.costARS) ? fARS(x.costARS) : "—") + '</td><td class="num ' + cls(x.resultARS) + '">' + (isNum(x.resultARS) ? fARS(x.resultARS, { sign: true }) : "—") + "</td></tr>"; }).join("") + "</tbody></table></div>";
  }
  function saveTaxFx() {
    var y = taxYear(), v = parseNum(($("#tax-bna") || {}).value);
    if (!(v > 100 && v < 100000)) return toast("Escribí el dólar comprador del BNA (por ejemplo 1.450,00).", true);
    var all = Object.assign({}, store.state.settings.taxFx || {}); all[y] = { bna: v, src: "cargado por el usuario", at: new Date().toISOString() };
    store.saveSettings({ taxFx: all }).then(function () { toast("Dólar BNA guardado para " + y); render(); }).catch(function (e) { toast(errMsg(e), true); });
  }
  function requestTaxRules() {
    var y = taxYear(), types = {}; Object.keys(store.state.assets).forEach(function (k) { var t = store.state.assets[k].type; if (t) types[t] = 1; });
    requestAnalyst({ type: "taxrules", year: y, assetTypes: Object.keys(types), brokers: store.state.settings.brokers || [] }, "Pedido enviado: el Analista busca las normas de " + y + ". Suele tardar 5 a 10 minutos.");
  }
  function taxXlsx() {
    var y = taxYear(), R = E.annualReport(store.state, y), bna = taxBna(y);
    if (!window.XLSX || !S.caps.downloads) return toast("La descarga no está disponible en esta vista.", true);
    var r2x = function (v, d) { return isNum(v) ? Math.round(v * Math.pow(10, d == null ? 2 : d)) / Math.pow(10, d == null ? 2 : d) : ""; };
    var wb = XLSX.utils.book_new(), add = function (name, rows) { XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name); };
    add("Resumen", [["Weitblick · datos para impuestos " + y], ["Generado", today()], ["Dólar comprador BNA al cierre (cargado por el usuario)", bna ? bna.bna : "no cargado"], ["MEP de referencia al cierre", R.mep31 ? R.mep31.mep : ""], [],
      ["Tenencias al 31/12 (US$ MEP)", r2x(R.totals.holdingsUSD)], ["Rentas netas (US$)", r2x(R.totals.incomeUSD)], ["Rentas netas (ARS)", r2x(R.totals.incomeARS)], ["Resultado de ventas (US$)", r2x(R.totals.salesResultUSD)], ["Resultado de ventas en pesos históricos (ARS)", r2x(R.totals.salesResultARS)], ["Gastos y comisiones (US$)", r2x(R.totals.feesUSD)], [], ["No es una liquidación de impuestos. Verificá los criterios vigentes con tu contador."]]);
    add("Tenencias 31-12", [["Activo", "Tipo", "Broker", "Cantidad", "Precio", "Fecha del precio", "Moneda", "Valor en moneda", "Valor ARS", "Valor US$ MEP"]].concat(R.holdings.map(function (x) { var ars = isNum(x.valueARS) ? x.valueARS : (bna && isNum(x.valueNative) ? x.valueNative * bna.bna : ""); return [x.assetId, TYPE_LABEL[x.type] || x.type, x.broker, x.qty, r2x(x.price, 4), x.priceDate || "", CCY_LABEL[x.currency] || x.currency, r2x(x.valueNative), r2x(ars), r2x(x.valueUSD)]; })));
    add("Rentas", [["Fecha", "Activo", "Tipo", "Broker", "Moneda", "Bruto", "Retenido", "Neto", "MEP", "Neto ARS", "Neto US$"]].concat(R.income.map(function (x) { return [x.date, x.assetId, x.type === "dividend" ? "Dividendo" : "Renta", x.broker, CCY_LABEL[x.currency] || x.currency, r2x(x.gross), r2x(x.withheld), r2x(x.net), r2x(x.fxMep), r2x(x.netARS), r2x(x.netUSD)]; })));
    add("Ventas y amortizaciones", [["Fecha", "Tipo", "Activo", "Broker", "Cantidad o capital", "Moneda", "Neto cobrado", "Costo US$ (PPP)", "Resultado US$", "Neto ARS", "Costo ARS (PPP)", "Resultado ARS"]].concat(R.realizations.map(function (x) { return [x.date, x.type === "sell" ? "Venta" : "Amortización", x.assetId, x.broker, x.qty, CCY_LABEL[x.currency] || x.currency, r2x(x.native), r2x(x.costUSD), r2x(x.resultUSD), r2x(x.proceedsARS), r2x(x.costARS), r2x(x.resultARS)]; })));
    add("Gastos y fondos", [["Concepto", "Moneda", "Monto"]].concat(["ARS", "USD_MEP", "USD_CABLE"].filter(function (k) { return R.fees[k]; }).map(function (k) { return ["Comisiones y gastos", CCY_LABEL[k], r2x(R.fees[k])]; })).concat(R.funds.map(function (x) { return [(x.type === "deposit" ? "Depósito " : "Retiro ") + x.date + " (" + x.broker + ")", CCY_LABEL[x.currency] || x.currency, r2x(x.amount)]; })));
    var out = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    S.caps.downloads.save({ filename: "cartera-jm-impuestos-" + y + ".xlsx", data: out }).then(function () { toast("Excel descargado"); }).catch(function (e) { if (e && e.code === "declined") return; toast("No se pudo descargar: " + (e && e.message || e), true); });
  }

  /* ================= FORMULARIO DE OPERACIÓN ================= */
  function openOpForm(init) {
    var last = S.lastForm || {};
    var op = Object.assign({ type: "buy", date: today(), broker: last.broker || (store.state.settings.brokers || [])[0] || "", currency: "", fees: "" }, init || {});
    S.form = { kind: "op", op: op, editing: !!op.id, newAsset: { type: "cedear", priceCurrency: "ARS", name: "", ratio: "" }, showErr: false };
    if (op.assetId && !op.currency) { var a = store.state.assets[op.assetId]; op.currency = a ? a.priceCurrency || "ARS" : "ARS"; }
    if (!op.currency) op.currency = "ARS";
    if (op.type === "exchange") { op.fromCurrency = op.fromCurrency || "ARS"; op.toCurrency = op.toCurrency || "USD_MEP"; }
    autofillFx(true);
    drawForm();
    setTimeout(function () { var f = $("#overlay input:not([type=hidden]), #overlay select"); var a = $("#fo-asset") || f; if (a) a.focus(); }, 30);
  }

  function needs(op) {
    var t = op.type;
    return {
      asset: ["buy", "sell", "opening", "dividend", "coupon", "amortization", "split"].indexOf(t) >= 0,
      assetOpt: t === "fee",
      qtyPrice: ["buy", "sell", "opening"].indexOf(t) >= 0,
      amount: ["dividend", "coupon", "deposit", "withdrawal", "fee", "amortization"].indexOf(t) >= 0,
      vn: t === "amortization",
      fees: ["buy", "sell", "dividend", "coupon", "amortization"].indexOf(t) >= 0,
      currency: t !== "split" && t !== "exchange",
      factor: t === "split",
      exchange: t === "exchange",
      broker: t !== "split"
    };
  }
  function opCurrencies(op) { return op.type === "exchange" ? [op.fromCurrency, op.toCurrency] : (op.type === "split" ? [] : [op.currency]); }
  function needsMep(op) { var c = opCurrencies(op); return c.indexOf("ARS") >= 0 && op.type !== "exchange" || c.indexOf("USD_CABLE") >= 0; }
  function needsCcl(op) { return opCurrencies(op).indexOf("USD_CABLE") >= 0; }

  function autofillFx(onlyIfEmpty) {
    var op = S.form.op, rec = store.state.fx[op.date];
    if (rec) {
      if (rec.mep && (!onlyIfEmpty || !op.fxMep)) { op.fxMep = rec.mep; S.form.fxFrom = "registro del " + fDate(op.date); }
      if (rec.ccl && (!onlyIfEmpty || !op.fxCcl)) op.fxCcl = rec.ccl;
    } else if (!onlyIfEmpty) S.form.fxFrom = null;
  }

  function buildOp() {
    var f = S.form, o = f.op, n = needs(o);
    var op = { type: o.type, date: o.date, broker: n.broker ? o.broker : "Todos", note: (o.note || "").trim() || undefined, source: o.source || "manual" };
    if (o.id) { op.id = o.id; op.seq = o.seq; op.createdAt = o.createdAt; }
    if (n.asset || (n.assetOpt && o.assetId)) op.assetId = (o.assetId || "").trim().toUpperCase();
    if (n.currency) op.currency = o.currency;
    if (n.qtyPrice) { op.qty = parseNum(o.qty); op.price = parseNum(o.price); }
    if (n.amount) op.amount = parseNum(o.amount);
    if (n.vn) op.qty = parseNum(o.qty);
    if (n.fees && o.type !== "opening") op.fees = parseNum(o.fees) || 0;
    if (n.factor) op.factor = parseNum(o.factor);
    if (n.exchange) { op.fromCurrency = o.fromCurrency; op.toCurrency = o.toCurrency; op.fromAmount = parseNum(o.fromAmount); op.toAmount = parseNum(o.toAmount); }
    if (needsMep(op) || (n.exchange && o.fxMep)) op.fxMep = parseNum(o.fxMep);
    else if (op.type !== "split" && parseNum(o.fxMep)) op.fxMep = parseNum(o.fxMep); // dato informativo para operaciones en USD
    if (needsCcl(op)) op.fxCcl = parseNum(o.fxCcl);
    Object.keys(op).forEach(function (k) { if (op[k] === undefined || op[k] === null) delete op[k]; });
    return op;
  }

  function isNewAsset() { var o = S.form.op, n = needs(o); var id = (o.assetId || "").trim().toUpperCase(); return (n.asset || (n.assetOpt && id)) && id && !store.state.assets[id]; }

  function formState() {
    var f = S.form, op = buildOp(), st = store.state;
    var assets = Object.assign({}, st.assets);
    if (isNewAsset()) assets[op.assetId] = { id: op.assetId, type: f.newAsset.type, priceCurrency: f.newAsset.priceCurrency };
    var errs = E.validateShape(op, assets);
    if (op.assetId && !/^[A-Z0-9_.\-]{1,20}$/.test(op.assetId)) errs.push("El ticker solo puede tener letras, números, punto, guion o guion bajo.");
    if (isNum(op.fxMep) && (op.fxMep < 100 || op.fxMep > 100000)) errs.push("El dólar MEP " + fNum(op.fxMep, 2) + " parece fuera de rango. Revisalo (se escribe como 1.542,70).");
    if (isNum(op.fxCcl) && (op.fxCcl < 100 || op.fxCcl > 100000)) errs.push("El dólar CCL " + fNum(op.fxCcl, 2) + " parece fuera de rango.");
    var info = {};
    if ((op.type === "sell" || op.type === "amortization") && op.assetId && op.broker && op.date) {
      var hld = E.holdingAt({ assets: assets, ops: st.ops, prices: st.prices, fx: st.fx }, op.assetId, op.broker, op.date, op.id);
      info.held = hld;
      if (op.type === "amortization") { if (isNum(op.qty) && op.qty > (hld.prin || 0) + 1e-6) errs.push("En " + op.broker + " quedaba " + fQty(hld.prin || 0) + " de capital residual de " + op.assetId + " al " + fDate(op.date) + "."); }
      else if (isNum(op.qty) && op.qty > hld.qty + 1e-9) errs.push("En " + op.broker + " tenías " + fQty(hld.qty) + " de " + op.assetId + " al " + fDate(op.date) + ".");
    }
    // efecto sobre operaciones posteriores (por ejemplo, editar una compra que financia una venta)
    if (!errs.length) {
      var others = st.ops.filter(function (x) { return x.id !== op.id; });
      var before = E.compute({ assets: assets, ops: st.ops, prices: st.prices, fx: st.fx }, { asOf: "9999-12-31" }).errors.map(function (e) { return e.opId; });
      var candidate = Object.assign({}, op, { id: op.id || "__nuevo__", seq: op.seq || Date.now() });
      var after = E.compute({ assets: assets, ops: others.concat([candidate]), prices: st.prices, fx: st.fx }, { asOf: "9999-12-31" }).errors;
      var newErrs = after.filter(function (e) { return before.indexOf(e.opId) < 0; });
      newErrs.forEach(function (e) { errs.push(e.opId === candidate.id ? e.message : "Con este cambio, una operación posterior deja de cerrar (" + fDate(e.date) + " " + (OPT[e.type] ? OPT[e.type].label.toLowerCase() : "") + " " + (e.assetId || "") + "): " + e.message); });
    }
    var warns = errs.length ? [] : E.qualityCheck({ assets: assets, ops: st.ops, prices: st.prices, fx: st.fx }, op, { today: today() });
    return { op: op, errs: errs, info: info, assets: assets, warns: warns };
  }

  function previewHtml(fs) {
    var op = fs.op, a = fs.assets[op.assetId] || {}, fac = E.priceFactor(a), fx = { mep: op.fxMep, ccl: op.fxCcl }, lines = [];
    var money = function (v) { return fMoney(v, op.currency); };
    if (op.type === "buy" || op.type === "opening" || op.type === "sell") {
      if (!isNum(op.qty) || !isNum(op.price)) return "";
      var gross = op.qty * op.price * fac, fees = op.fees || 0;
      var tot = op.type === "sell" ? gross - fees : gross + fees, usd = E.toUSD(tot, op.currency, fx);
      lines.push('<span class="dim">' + (op.type === "sell" ? "Cobrás (neto de comisión)" : op.type === "opening" ? "Costo total" : "Pagás (con comisión)") + '</span><span class="big">' + money(tot) + (op.currency !== "USD_MEP" && usd != null ? ' <span class="dim" style="font-size:15px;font-weight:500">≈ ' + fUSD(usd) + "</span>" : "") + "</span>");
      if (op.type !== "sell" && usd != null) lines.push("<span>Precio por unidad en dólares: <b>" + fUSD(usd / op.qty, { dec: 4 }) + "</b></span>");
      if (op.type === "sell" && fs.info.held) {
        var h = fs.info.held;
        lines.push("<span>Tenías en " + esc(op.broker) + ": <b>" + fQty(h.qty) + "</b>" + (h.ppcUSD ? " · PPP " + fUSD(h.ppcUSD, { dec: 4 }) : "") + "</span>");
        if (usd != null && h.ppcUSD) { var r = usd - h.ppcUSD * op.qty; lines.push('<span>Resultado de esta venta: <b class="' + cls(r) + '">' + fUSD(r, { sign: true }) + " (" + fPct(r / (h.ppcUSD * op.qty)) + ")</b></span>"); }
      }
    } else if (op.type === "amortization" && fs.info.held) {
      lines.push("<span>Nominales en " + esc(op.broker) + ": <b>" + fQty(fs.info.held.qty) + "</b> · capital residual: <b>" + fQty(fs.info.held.prin) + "</b></span>");
    } else if (op.type === "exchange" && isNum(op.fromAmount) && isNum(op.toAmount)) {
      var rate = op.fromCurrency === "ARS" ? op.fromAmount / op.toAmount : (op.toCurrency === "ARS" ? op.toAmount / op.fromAmount : op.toAmount / op.fromAmount);
      lines.push('<span class="dim">Tipo de cambio de la operación</span><span class="big">' + fNum(rate, 2) + "</span>");
    } else if (isNum(op.amount)) {
      var net = op.amount - (op.fees || 0), u2 = E.toUSD(net, op.currency, fx);
      if (op.currency !== "USD_MEP" && u2 != null) lines.push('<span class="dim">Equivale a</span><span class="big">' + fUSD(u2) + "</span>");
    }
    return lines.length ? '<div class="preview" aria-live="polite">' + lines.join("") + "</div>" : "";
  }

  function drawForm() {
    var f = S.form; if (!f) { $("#overlay").innerHTML = ""; return; }
    if (f.kind === "asset") return drawAssetForm();
    if (f.kind === "flows") return drawFlowsForm();
    var o = f.op, n = needs(o), st = store.state, fs = formState();
    var brokers = brokersInUse();
    var newA = isNewAsset();
    var assetOpts = Object.keys(st.assets).sort().map(function (k) { return '<option value="' + esc(k) + '">' + esc(st.assets[k].name || "") + "</option>"; }).join("");
    var ccySel = function (id, val) { return '<select id="' + id + '">' + ["ARS", "USD_MEP", "USD_CABLE"].map(function (c) { return '<option value="' + c + '"' + (val === c ? " selected" : "") + ">" + CCY_LABEL[c] + "</option>"; }).join("") + "</select>"; };
    var inp = function (id, label, val, opt) { opt = opt || {}; return '<div class="field"><label for="' + id + '">' + label + "</label>" + '<input type="text" inputmode="decimal" class="numin" id="' + id + '" value="' + esc(val == null ? "" : val) + '"' + (opt.ph ? ' placeholder="' + esc(opt.ph) + '"' : "") + ">" + (opt.hint ? '<span class="hint">' + opt.hint + "</span>" : "") + "</div>"; };
    var priceLabel = o.type === "opening" ? "Precio promedio de compra" : "Precio";
    var a = st.assets[(o.assetId || "").toUpperCase()];
    var per100 = a ? E.priceFactor(a) !== 1 : (newA && ["bono", "on", "letra"].indexOf(f.newAsset.type) >= 0);
    var h = '<div class="scrim" data-act="scrim"><div class="drawer" role="dialog" aria-modal="true" aria-labelledby="fo-title">' +
      '<header role="none"><h2 id="fo-title">' + (f.editing ? "Editar operación" : "Nueva operación") + '</h2><button type="button" class="icon-btn" data-act="close-form" aria-label="Cerrar">' + ICON.close + "</button></header>" +
      '<form id="op-form" class="body" novalidate>' +
      '<div class="field"><span class="flabel" id="lbl-type">Tipo</span><div class="types" role="group" aria-labelledby="lbl-type">' +
      TYPE_ORDER.filter(function (t) { return trackCash() || CASH_TYPES.indexOf(t) < 0 || o.type === t; }).map(function (t) { return '<button type="button" data-act="fo-type" data-v="' + t + '" aria-pressed="' + (o.type === t) + '">' + OPT[t].label + "</button>"; }).join("") + "</div></div>";
    if (o.type === "opening") h += '<p class="dim" style="margin:0;font-size:13.5px">Para cargar lo que ya tenés sin el historial: la cantidad y el precio promedio de compra que te muestra el broker. Usá como fecha la de tu primera compra si la sabés; si no, la de hoy.</p>';
    if (n.asset || n.assetOpt) {
      h += '<div class="field"><label for="fo-asset">Activo' + (n.assetOpt ? ' <span class="dim">(opcional)</span>' : "") + '</label><input type="text" id="fo-asset" list="dl-assets" autocomplete="off" value="' + esc(o.assetId || "") + '" placeholder="Ticker, ej. NVDA" style="text-transform:uppercase"><datalist id="dl-assets">' + assetOpts + "</datalist>" +
        (a ? '<span class="hint">' + esc((a.name ? a.name + " · " : "") + (TYPE_LABEL[a.type] || "") + " · cotiza en " + (CCY_LABEL[a.priceCurrency] || "pesos").toLowerCase()) + "</span>" : "") + "</div>";
      if (newA) {
        h += '<div class="newasset"><p><b>' + esc(o.assetId.toUpperCase()) + "</b> no está en tu catálogo. Se va a crear con estos datos (después podés completar el resto en Activos).</p>" +
          '<div class="row2"><div class="field"><label for="na-type">Tipo</label><select id="na-type">' + Object.keys(TYPE_LABEL).map(function (k) { return '<option value="' + k + '"' + (f.newAsset.type === k ? " selected" : "") + ">" + TYPE_LABEL[k] + "</option>"; }).join("") + "</select></div>" +
          '<div class="field"><label for="na-ccy">Cotiza en</label>' + ccySel("na-ccy", f.newAsset.priceCurrency) + "</div></div>" +
          '<div class="row2"><div class="field"><label for="na-name">Nombre <span class="dim">(opcional)</span></label><input type="text" id="na-name" value="' + esc(f.newAsset.name) + '"></div>' +
          (["cedear", "cedear_etf"].indexOf(f.newAsset.type) >= 0 ? '<div class="field"><label for="na-ratio">Ratio <span class="dim">(CEDEARs por acción)</span></label><input type="text" inputmode="decimal" class="numin" id="na-ratio" value="' + esc(f.newAsset.ratio) + '" placeholder="24"></div>' : "<div></div>") + "</div></div>";
      }
    }
    h += '<div class="row2"><div class="field"><label for="fo-date">Fecha</label><input type="date" id="fo-date" value="' + esc(o.date) + '" max="' + today() + '"></div>';
    if (n.broker) h += '<div class="field"><label for="fo-broker">Broker</label><select id="fo-broker">' + (o.broker && brokers.indexOf(o.broker) < 0 ? '<option selected>' + esc(o.broker) + "</option>" : "") + brokers.map(function (b) { return "<option" + (o.broker === b ? " selected" : "") + ">" + esc(b) + "</option>"; }).join("") + "</select></div>";
    else h += "<div></div>";
    h += "</div>";
    if (n.qtyPrice) h += '<div class="row2">' + inp("fo-qty", "Cantidad", o.qty, { ph: per100 ? "Valor nominal" : "0" }) + inp("fo-price", priceLabel, o.price, { hint: per100 ? "Por cada 100 de valor nominal · decimales con coma" : "Decimales con coma: 15.530,50" }) + "</div>";
    if (n.vn) h += '<div class="row2">' + inp("fo-qty", "Capital amortizado", o.qty, { hint: "Valor nominal de capital devuelto (ej.: 4% de 1.000 VN = 40). Los nominales que tenés no cambian." }) + inp("fo-amount", "Monto cobrado", o.amount) + "</div>";
    else if (n.amount) h += '<div class="row2">' + inp("fo-amount", o.type === "dividend" || o.type === "coupon" ? "Monto bruto cobrado" : "Monto", o.amount) + (n.fees ? inp("fo-fees", "Retención / gastos", o.fees) : "<div></div>") + "</div>";
    if (n.factor) h += inp("fo-factor", "Factor", o.factor, { hint: "Cuántos CEDEARs nuevos recibís por cada uno que tenías. Ej.: si 10 pasan a ser 30, el factor es 3. Si 3 pasan a ser 1, es 0,3333." });
    if (n.exchange) {
      h += '<div class="row2"><div class="field"><label for="fo-fromccy">Entregás</label>' + ccySel("fo-fromccy", o.fromCurrency) + "</div>" + inp("fo-fromamt", "Monto entregado", o.fromAmount) + "</div>" +
        '<div class="row2"><div class="field"><label for="fo-toccy">Recibís</label>' + ccySel("fo-toccy", o.toCurrency) + "</div>" + inp("fo-toamt", "Monto recibido", o.toAmount) + "</div>";
    }
    if (n.currency) h += '<div class="row2"><div class="field"><label for="fo-ccy">Moneda de la operación</label>' + ccySel("fo-ccy", o.currency) + "</div>" + (n.qtyPrice && o.type !== "opening" ? inp("fo-fees", "Comisión y gastos", o.fees, { hint: "En la misma moneda. 0 si no sabés." }) : "<div></div>") + "</div>";
    if (needsMep(o) || needsCcl(o)) {
      var lastFx = E.fxAt(st.fx, o.date);
      h += '<div class="row2">' + inp("fo-mep", "Dólar MEP de ese día", o.fxMep, { hint: f.fxFrom && o.fxMep ? "Tomado del " + esc(f.fxFrom) : (lastFx ? 'Último registrado: ' + fNum(lastFx.mep, 2) + " (" + fDate(lastFx.date) + ') · <button type="button" class="btn ghost small" style="padding:0 4px" data-act="use-fx">Usar</button>' : "Lo ves en tu broker o en el boleto.") }) +
        (needsCcl(o) ? inp("fo-ccl", "Dólar CCL de ese día", o.fxCcl) : "<div></div>") + "</div>";
    }
    h += '<div class="field"><label for="fo-note">Nota <span class="dim">(opcional)</span></label><input type="text" id="fo-note" value="' + esc(o.note || "") + '" maxlength="200"></div>';
    h += previewHtml(fs);
    if (fs.warns && fs.warns.length) h += '<div class="qcbox" role="status"><b>Revisá antes de guardar</b>' + fs.warns.map(function (w) { return "<span>" + esc(w.msg) + "</span>"; }).join("") + "</div>";
    if (f.showErr && fs.errs.length) h += '<div class="formerr" role="alert">' + fs.errs.map(esc).join("<br>") + "</div>";
    h += '</form><footer>' + (f.editing ? "" : '<button type="button" class="btn sec" data-act="save-op" data-again="1"' + (S.busy ? " disabled" : "") + ">Guardar y cargar otra</button>") +
      '<button type="button" class="btn" data-act="save-op"' + (S.busy ? " disabled" : "") + ">" + (f.editing ? "Guardar cambios" : "Guardar") + "</button></footer></div></div>";
    var ov = $("#overlay"), active = document.activeElement, aid = active && active.id, sel = null;
    try { if (active && active.selectionStart != null) sel = [active.selectionStart, active.selectionEnd]; } catch (e) { sel = null; }
    var sc = $(".drawer", ov) ? $(".drawer", ov).scrollTop : 0;
    ov.innerHTML = h;
    if ($(".drawer", ov)) $(".drawer", ov).scrollTop = sc;
    if (aid) { var el = document.getElementById(aid); if (el) { el.focus(); try { if (sel) el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* select/date */ } } }
  }

  function readForm() {
    var f = S.form; if (!f || f.kind !== "op") return;
    var o = f.op, v = function (id) { var e = document.getElementById(id); return e ? e.value : undefined; };
    var map = { "fo-asset": "assetId", "fo-date": "date", "fo-broker": "broker", "fo-qty": "qty", "fo-price": "price", "fo-amount": "amount", "fo-fees": "fees", "fo-factor": "factor", "fo-fromccy": "fromCurrency", "fo-fromamt": "fromAmount", "fo-toccy": "toCurrency", "fo-toamt": "toAmount", "fo-ccy": "currency", "fo-mep": "fxMep", "fo-ccl": "fxCcl", "fo-note": "note" };
    Object.keys(map).forEach(function (id) { var x = v(id); if (x !== undefined) o[map[id]] = x; });
    if (o.assetId) o.assetId = o.assetId.toUpperCase();
    var na = f.newAsset;
    if (v("na-type") !== undefined) na.type = v("na-type");
    if (v("na-ccy") !== undefined) na.priceCurrency = v("na-ccy");
    if (v("na-name") !== undefined) na.name = v("na-name");
    if (v("na-ratio") !== undefined) na.ratio = v("na-ratio");
  }

  function saveOp(again) {
    readForm();
    var f = S.form, fs = formState();
    if (fs.errs.length) { f.showErr = true; drawForm(); var e = $(".formerr"); if (e) e.scrollIntoView({ block: "nearest" }); return; }
    S.busy = true; drawForm();
    var op = fs.op, p = Promise.resolve();
    if (isNewAsset()) {
      var na = f.newAsset;
      p = p.then(function () { return store.saveAsset({ id: op.assetId, type: na.type, priceCurrency: na.priceCurrency, name: na.name.trim() || undefined, ratio: parseNum(na.ratio) || undefined }); });
    }
    var fxRec = store.state.fx[op.date];
    if (op.fxMep && (!fxRec || !fxRec.mep)) p = p.then(function () { return store.setFx(op.date, op.fxMep, op.fxCcl || null, "cargado en una operación"); });
    else if (op.type === "exchange" && op.fromCurrency === "ARS" && op.toCurrency === "USD_MEP" && (!fxRec || !fxRec.mep)) {
      p = p.then(function () { return store.setFx(op.date, op.fromAmount / op.toAmount, null, "compra de dólares MEP"); });
    }
    p.then(function () { return store.saveOp(op); }).then(function () {
      S.busy = false;
      S.lastForm = { broker: op.broker };
      toast(f.editing ? "Cambios guardados" : "Operación guardada");
      if (again) openOpForm({ type: op.type, date: op.date, broker: op.broker, currency: op.currency, fxMep: op.fxMep, fxCcl: op.fxCcl });
      else closeForm();
    }).catch(function (e) { S.busy = false; drawForm(); toast("No se pudo guardar: " + errMsg(e), true); });
  }
  function closeForm() { S.form = null; $("#overlay").innerHTML = ""; }

  /* ================= FORMULARIO DE ACTIVO ================= */
  function openAssetForm(id) {
    var a = id ? Object.assign({}, store.state.assets[id]) : { type: "cedear", priceCurrency: "ARS" };
    S.form = { kind: "asset", a: a, editing: !!id, confirmDel: false, showErr: false };
    drawAssetForm();
    setTimeout(function () { var x = $(id ? "#as-name" : "#as-id"); if (x) x.focus(); }, 30);
  }
  function drawAssetForm() {
    var f = S.form, a = f.a;
    var nOps = a.id ? opsByAsset(a.id).length : 0;
    var opt = function (list, val, empty) { return (empty ? '<option value="">' + empty + "</option>" : "") + list.map(function (x) { var k = Array.isArray(x) ? x[0] : x, l = Array.isArray(x) ? x[1] : x; return '<option value="' + esc(k) + '"' + (val === k ? " selected" : "") + ">" + esc(l) + "</option>"; }).join(""); };
    var txt = function (id, label, val, extra) { return '<div class="field"><label for="' + id + '">' + label + '</label><input type="text" id="' + id + '" value="' + esc(val == null ? "" : val) + '"' + (extra || "") + "></div>"; };
    var isCedear = a.type === "cedear" || a.type === "cedear_etf";
    var errs = assetErrors(a);
    var h = '<div class="scrim" data-act="scrim"><div class="drawer" role="dialog" aria-modal="true" aria-labelledby="as-title"><header role="none"><h2 id="as-title">' + (f.editing ? "Editar " + esc(a.id) : "Nuevo activo") + '</h2><button type="button" class="icon-btn" data-act="close-form" aria-label="Cerrar">' + ICON.close + "</button></header>" +
      '<form id="asset-form" class="body" novalidate>' +
      '<div class="row2">' + txt("as-id", "Ticker", a.id, f.editing ? " readonly" : ' style="text-transform:uppercase" placeholder="NVDA"') + txt("as-name", "Nombre", a.name, ' placeholder="NVIDIA"') + "</div>" +
      '<div class="row2"><div class="field"><label for="as-type">Tipo</label><select id="as-type">' + opt(Object.keys(TYPE_LABEL).map(function (k) { return [k, TYPE_LABEL[k]]; }), a.type) + "</select></div>" +
      '<div class="field"><label for="as-ccy">Cotiza en</label><select id="as-ccy">' + opt([["ARS", "Pesos"], ["USD_MEP", "Dólar MEP"], ["USD_CABLE", "Dólar cable"]], a.priceCurrency) + "</select></div></div>" +
      (isCedear ? '<div class="row2"><div class="field"><label for="as-ratio">Ratio</label><input type="text" inputmode="decimal" class="numin" id="as-ratio" value="' + esc(a.ratio == null ? "" : a.ratio) + '" placeholder="24"><span class="hint">CEDEARs por cada acción en EE.UU. (ej. 24 = 24:1)</span></div>' + txt("as-under", "Subyacente en EE.UU.", a.underlying, ' placeholder="' + esc(a.id || "NVDA") + '" style="text-transform:uppercase"') + "</div>" : "") +
      (["bono", "on", "letra"].indexOf(a.type) >= 0 ? '<p class="dim" style="margin:0;font-size:13.5px">Los ' + esc(TYPE_LABEL[a.type].toLowerCase()) + "s se cargan en valor nominal y su precio por cada 100 nominales.</p>" : "") +
      '<div class="row2"><div class="field"><label for="as-lynch">Categoría Lynch</label><select id="as-lynch">' + opt(LYNCH, a.lynch, "Sin definir") + '</select></div><div class="field"><label for="as-block">Bloque (Nivel 1)</label><select id="as-block">' + opt(BLOQUES, E.normBlock(a.block), "Sin definir") + "</select></div></div>" +
      '<div class="row3"><div class="field"><label for="as-geo">Región</label><select id="as-geo">' + opt(REGIONES.concat(a.geo && REGIONES.indexOf(a.geo) < 0 ? [a.geo] : []), a.geo, "Sin definir") + '</select></div><div class="field"><label for="as-sector">Tema o sector</label><select id="as-sector">' + opt(SECTORES.concat(a.sector && SECTORES.indexOf(a.sector) < 0 ? [a.sector] : []), a.sector, "Sin definir") + '</select></div><div class="field"><label for="as-style">Estilo</label><select id="as-style">' + opt(["Value", "Growth", "Blend"], a.style, "—") + "</select></div></div>" +
      (E.normBlock(a.block) === E.EM_BLOCK ? '<p class="dim" style="margin:0;font-size:13.5px">Bloque emergente: con región Argentina se muestra como EM-Argentina; con cualquier otra, como EM global (ex Argentina). Los techos del IPS son los mismos para todo EM.</p>' : "") +
      mergeFields(a, f) +
      txt("as-note", "Nota", a.note) +
      (f.showErr && errs.length ? '<div class="formerr" role="alert">' + errs.map(esc).join("<br>") + "</div>" : "") +
      (f.confirmDel ? '<div class="confirm"><span>¿Borrar ' + esc(a.id) + ' del catálogo?</span><button type="button" class="btn danger small" data-act="del-asset">Borrar</button><button type="button" class="btn sec small" data-act="cancel-del-asset">Cancelar</button></div>' : "") +
      '</form><footer>' + (f.editing ? (nOps ? '<span class="dim" style="font-size:13px;margin-right:auto;align-self:center">' + nOps + " operaciones · no se puede borrar</span>" : '<button type="button" class="btn ghost" style="margin-right:auto;color:var(--dn)" data-act="ask-del-asset">Borrar activo</button>') : "") +
      '<button type="button" class="btn" data-act="save-asset"' + (S.busy ? " disabled" : "") + ">Guardar</button></footer></div></div>";
    var ov = $("#overlay"), aid = document.activeElement && document.activeElement.id;
    ov.innerHTML = h;
    if (aid && document.getElementById(aid)) document.getElementById(aid).focus();
  }
  function mergeFields(a, f) {
    var others = Object.keys(store.state.assets).filter(function (k) { return k !== a.id && store.state.assets[k].mergeInto !== a.id; }).sort();
    var kids = a.id ? E.mergedGroup(store.state.assets, a.id).filter(function (k) { return k !== a.id; }) : [];
    return '<div class="row2"><div class="field"><label for="as-merge">Contar como otro activo</label><select id="as-merge"><option value="">No, es un activo propio</option>' + others.map(function (k) { return '<option value="' + esc(k) + '"' + (a.mergeInto === k ? " selected" : "") + ">" + esc(k + (store.state.assets[k].name ? " · " + store.state.assets[k].name : "")) + "</option>"; }).join("") + '</select><span class="hint">Para la acción de origen y su CEDEAR, o el mismo CEDEAR con dos tickers.</span></div>' +
      (a.mergeInto ? '<div class="field"><label for="as-mergek">Unidades de ' + esc(a.mergeInto) + ' por cada 1 de ' + esc(a.id || "este") + '</label><input type="text" inputmode="decimal" class="numin" id="as-mergek" value="' + esc(a.mergeK == null ? "1" : a.mergeK) + '"><span class="hint">Si es la acción de origen, el ratio del CEDEAR (24 = 1 acción son 24 CEDEARs). Si es el mismo CEDEAR, 1.</span></div>' : "<div></div>") + "</div>" +
      (kids.length ? '<p class="dim" style="margin:0;font-size:13.5px">Se cuentan junto a este: ' + esc(kids.join(", ")) + ".</p>" : "");
  }
  function readAssetForm() {
    var a = S.form.a, v = function (id) { var e = document.getElementById(id); return e ? e.value : undefined; };
    if (!S.form.editing && v("as-id") !== undefined) a.id = v("as-id").trim().toUpperCase();
    var m = { "as-name": "name", "as-type": "type", "as-ccy": "priceCurrency", "as-under": "underlying", "as-lynch": "lynch", "as-block": "block", "as-sector": "sector", "as-geo": "geo", "as-style": "style", "as-note": "note" };
    Object.keys(m).forEach(function (id) { var x = v(id); if (x !== undefined) a[m[id]] = x.trim(); });
    if (a.underlying) a.underlying = a.underlying.toUpperCase();
    if (v("as-ratio") !== undefined) a.ratio = v("as-ratio");
    if (v("as-merge") !== undefined) {
      var mv = v("as-merge");
      if (mv !== (a.mergeInto || "")) { a.mergeInto = mv || undefined; if (!mv) a.mergeK = undefined; else { a.mergeK = suggestK(a, store.state.assets[mv]); } }
      else if (v("as-mergek") !== undefined) a.mergeK = v("as-mergek");
    }
  }
  // equivalencia sugerida: acción de origen -> ratio del CEDEAR; CEDEAR con CEDEAR -> cociente de ratios; si no, 1
  function suggestK(a, t) {
    var isC = function (x) { return x && (x.type === "cedear" || x.type === "cedear_etf"); };
    var ra = parseNum(a.ratio), rt = t && parseNum(t.ratio);
    if (isC(t) && !(ra > 0) && rt > 0) return rt;
    if (isC(t) && ra > 0 && rt > 0) return rt / ra;
    return 1;
  }
  function assetErrors(a) {
    var e = [];
    if (!a.id) e.push("Falta el ticker.");
    else if (!/^[A-Z0-9_.\-]{1,20}$/.test(a.id)) e.push("El ticker solo puede tener letras, números, punto, guion o guion bajo.");
    else if (!S.form.editing && store.state.assets[a.id]) e.push(a.id + " ya está en el catálogo.");
    if (a.ratio !== undefined && a.ratio !== "" && !(parseNum(a.ratio) > 0)) e.push("El ratio tiene que ser un número mayor que cero.");
    if (a.mergeInto && !(parseNum(a.mergeK) > 0)) e.push("La equivalencia con " + a.mergeInto + " tiene que ser un número mayor que cero.");
    if (a.mergeInto && store.state.assets[a.mergeInto] && E.canonId(store.state.assets, a.mergeInto) === a.id) e.push(a.mergeInto + " ya se cuenta como " + a.id + ": no se puede unificar en círculo.");
    return e;
  }
  function saveAsset() {
    readAssetForm();
    var f = S.form, a = f.a, errs = assetErrors(a);
    if (errs.length) { f.showErr = true; drawAssetForm(); return; }
    var data = { id: a.id, name: a.name, type: a.type, priceCurrency: a.priceCurrency, lynch: a.lynch, block: a.block, sector: a.sector, geo: a.geo, style: a.style, note: a.note };
    if (a.type === "cedear" || a.type === "cedear_etf") { data.ratio = parseNum(a.ratio) || undefined; data.underlying = a.underlying || undefined; }
    if (a.mergeInto) { data.mergeInto = a.mergeInto; data.mergeK = parseNum(a.mergeK) || 1; }
    S.busy = true; drawAssetForm();
    store.saveAsset(data).then(function () { S.busy = false; toast("Activo guardado"); closeForm(); })
      .catch(function (e) { S.busy = false; drawAssetForm(); toast("No se pudo guardar: " + errMsg(e), true); });
  }

  /* ================= eventos ================= */
  document.addEventListener("click", function (ev) {
    var t = ev.target.closest("[data-act],[data-nav]");
    if (!t) return;
    if (t.hasAttribute("data-nav") && !t.hasAttribute("data-act")) { ev.preventDefault(); if (t.getAttribute("data-aj")) setAjTab(t.getAttribute("data-aj")); S.more = false; closeForm(); var nv = t.getAttribute("data-nav"); if (nv === "diario") S.ui.thesisId = null; if (GROUPS[nv] && t.closest(".nav,.tabbar")) nv = GROUPS[nv][0][0]; setView(nv); return; }
    var act = t.getAttribute("data-act"), id = t.getAttribute("data-id"), v = t.getAttribute("data-v");
    switch (act) {
      case "scrim": if (ev.target === t) closeForm(); return;
      case "aj-tab": setAjTab(v); render(); var tb = $('[data-act="aj-tab"][data-v="' + v + '"]'); if (tb) tb.focus(); return;
      case "merge-go": { var mp = String(v).split("|"); mergeGo(id, mp[0], +mp[1] || 1); return; }
      case "open-asset-form": openAssetForm(id); return;
      // Etapa 6
      case "ips-edit": S.ui.ipsEdit = !S.ui.ipsEdit; render(); return;
      case "ips-reset": store.saveSettings({ ipsMax: E.IPS_CEILINGS.reduce(function (m, c) { m[c.key] = c.max; return m; }, {}) }).then(function () { store._audit("edición", "techos del IPS", "ipsMax", null, { reset: true }); S.ui.ipsEdit = false; toast("Techos del IPS confirmado restaurados"); render(); }).catch(function (e) { toast(errMsg(e), true); }); return;
      case "ips-open": S.ui.ipsOpen = S.ui.ipsOpen === id ? null : id; render(); return;
      case "sim-rm": S.ui.sim.splice(+v, 1); render(); return;
      case "sim-clear": S.ui.sim = []; render(); return;
      case "tax-xlsx": taxXlsx(); return;
      case "tax-rules": requestTaxRules(); return;
      // Etapa 5
      case "news-range": S.ui.newsRange = v; render(); return;
      case "news-cartera": requestNews(); return;
      case "news-asset": requestNews(id); return;
      case "rep-open": S.ui.repId = id; setView("informes"); return;
      case "rep-ask-del": S.ui.confirmRep = id; render(); return;
      case "rep-del-cancel": S.ui.confirmRep = null; render(); return;
      case "rep-del": S.ui.confirmRep = null; store.deleteReport(id).then(function () { S.ui.repId = null; toast("Informe borrado"); }).catch(function (e) { toast(errMsg(e), true); }); return;
      case "diario-tab": S.ui.diarioTab = v; S.ui.thesisId = null; render(); return;
      case "seg-filter": S.ui.segFilter = v; render(); return;
      case "th-clear": S.ui.thF = null; S.ui.segFilter = "todos"; render(); { var tq = $("#tf-q"); if (tq) tq.focus(); } return;
      case "seg-all": S.ui.thF = null; S.ui.segFilter = "todos"; S.ui.diarioTab = "seguimiento"; S.ui.thesisId = null; setView("diario"); return;
      case "thesis-reref": {
        var tr = store.state.theses[id]; if (!tr) return;
        var ref = E.levelRef(store.state, tr.assetId, today());
        if (!ref) { toast("No hay precio del activo o del índice para fijar el punto de partida.", true); return; }
        var nl = { buy: ((tr.levels || {}).buy || []).map(function (l) { return l && l.mode === "rel" ? Object.assign({}, l, { ref: ref }) : l; }), sell: ((tr.levels || {}).sell || []).map(function (l) { return l && l.mode === "rel" ? Object.assign({}, l, { ref: ref }) : l; }) };
        store.saveThesis(Object.assign({}, tr, { id: id, levels: nl })).then(function () { toast("Los niveles relativos empiezan de nuevo desde el " + fDate(ref.date)); }).catch(function (e) { toast(errMsg(e), true); });
        return;
      }
      case "thesis-new": openThesisForm(null); return;
      case "thesis-new-asset": openThesisForm({ assetId: id }); return;
      case "thesis-ask": S.ui.thesisAsk = { asset: "", notes: "" }; S.ui.diarioTab = "tesis"; render(); return;
      case "thesis-ask-cancel": S.ui.thesisAsk = null; render(); return;
      case "thesis-ask-go": {
        var ta = S.ui.thesisAsk, aa = ta && store.state.assets[ta.asset]; if (!aa) return;
        var tj = { type: "thesis", assetId: aa.id, ticker: aa.id, name: aa.name || "", assetType: aa.type, underlying: aa.underlying || "", lynchHint: aa.lynch || "", userNotes: String(ta.notes || "").slice(0, 1000) };
        S.ui.thesisAsk = null;
        requestAnalyst(tj, "Pedido enviado: el Analista arma el borrador de " + aa.id + ". Suele tardar 8 a 20 minutos.");
        return;
      }
      case "thesis-open": S.ui.thesisId = id; S.ui.confirmThesis = null; if (S.view !== "diario") setView("diario"); else { render(); window.scrollTo(0, 0); } return;
      case "thesis-back": S.ui.thesisId = null; render(); return;
      case "thesis-edit": openThesisForm(store.state.theses[id]); return;
      case "thesis-confirm": confirmThesis(id); return;
      case "thesis-close": S.ui.closingThesis = id; render(); return;
      case "thesis-close-cancel": S.ui.closingThesis = null; render(); return;
      case "thesis-close-go": {
        var tc = store.state.theses[id]; if (!tc) return;
        var note = (($("#th-closenote") || {}).value || "").trim();
        S.ui.closingThesis = null;
        store.saveThesis(Object.assign({}, tc, { status: "cerrada", closedAt: today(), closeNote: note || "Cerrada el " + fDate(today()) + "." })).then(function () { toast("Tesis cerrada"); }).catch(function (e) { toast(errMsg(e), true); });
        return;
      }
      case "thesis-check": thesisCheck(id); return;
      case "thesis-ask-del": S.ui.confirmThesis = id; render(); return;
      case "thesis-del-cancel": S.ui.confirmThesis = null; render(); return;
      case "thesis-del": S.ui.confirmThesis = null; S.ui.thesisId = null; store.deleteThesis(id).then(function () { toast("Tesis borrada"); }).catch(function (e) { toast(errMsg(e), true); }); return;
      case "review-open": ev.stopPropagation(); openReviewForm(id, v); return;
      case "review-ai": reviewAI(); return;
      case "sum-range": S.ui.sumRange = v; render(); return;
      case "sum-gen": summaryGen(); return;
      case "close-form": closeForm(); return;
      case "new-op": openOpForm(); return;
      case "new-opening": openOpForm({ type: "opening" }); return;
      case "new-deposit": openOpForm({ type: "deposit" }); return;
      case "new-op-asset": openOpForm({ type: t.getAttribute("data-type"), assetId: id }); return;
      case "edit-op": {
        var o = store.state.ops.filter(function (x) { return x.id === id; })[0]; if (!o) return;
        var c = Object.assign({}, o);
        ["qty", "price", "amount", "fees", "factor", "fxMep", "fxCcl", "fromAmount", "toAmount"].forEach(function (k) { if (isNum(c[k])) c[k] = nf(c[k], 0, 10).replace(/\./g, ""); });
        openOpForm(c); return;
      }
      case "ask-del-op": S.ui.confirmDel = id; render(); return;
      case "cancel-del": S.ui.confirmDel = null; render(); return;
      case "del-op": store.deleteOp(id).then(function () { S.ui.confirmDel = null; toast("Operación borrada"); }).catch(function (e) { toast("No se pudo borrar: " + errMsg(e), true); }); return;
      case "fo-type": readForm(); S.form.op.type = v; if (v === "exchange") { S.form.op.fromCurrency = S.form.op.fromCurrency || "ARS"; S.form.op.toCurrency = S.form.op.toCurrency || "USD_MEP"; } S.form.showErr = false; drawForm(); return;
      case "use-fx": { readForm(); var lf = E.fxAt(store.state.fx, S.form.op.date); if (lf) { S.form.op.fxMep = nf(lf.mep, 0, 6).replace(/\./g, ""); if (lf.ccl) S.form.op.fxCcl = nf(lf.ccl, 0, 6).replace(/\./g, ""); S.form.fxFrom = "registro del " + fDate(lf.date); } drawForm(); return; }
      case "save-op": saveOp(!!t.getAttribute("data-again")); return;
      case "new-asset": openAssetForm(); return;
      case "edit-asset": openAssetForm(id); return;
      case "save-asset": saveAsset(); return;
      case "ask-del-asset": readAssetForm(); S.form.confirmDel = true; drawAssetForm(); return;
      case "cancel-del-asset": S.form.confirmDel = false; drawAssetForm(); return;
      case "del-asset": store.deleteAsset(S.form.a.id).then(function () { toast("Activo borrado"); closeForm(); }).catch(function (e) { toast(errMsg(e), true); }); return;
      case "toggle-row": S.ui.open[id] = !S.ui.open[id]; render(); return;
      case "open-asset": openAsset(id); return;
      case "back": setView(S.prevView && S.prevView !== "activo" ? S.prevView : "cartera"); return;
      case "flows": openFlowsForm(id); return;
      case "flows-save": saveFlows(false); return;
      case "flows-clear": saveFlows(true); return;
      case "reg-pay": {
        var amt = nf(parseFloat(t.getAttribute("data-amount")), 0, 6).replace(/\./g, ""), kind = t.getAttribute("data-kind");
        var init = { type: kind, assetId: id, date: t.getAttribute("data-date"), broker: t.getAttribute("data-broker"), currency: t.getAttribute("data-ccy"), amount: amt };
        if (kind === "amortization") init.qty = amt;
        openOpForm(init); return;
      }
      case "imp-paste": { var txt = ($("#imp-paste") || {}).value || ""; if (!txt.trim()) return toast("Pegá primero el contenido.", true); impLoadRows(Importer.splitCSV(txt).rows, "texto pegado"); return; }
      case "hist-fill": requestHistory(); return;
      case "fx-fill": { var mf = fxMissing(S.ui.fxFrom); if (mf.length) requestFx(mf, function (id) { S.ui.fxJob = id; }, "precios"); return; }
      case "imp-fx": { var md = {}; impEvaluate().forEach(function (r) { r.errors.forEach(function (e) { var m = e.match(/Falta el dólar MEP del (\d{2})\/(\d{2})\/(\d{4})/); if (m) md[m[3] + "-" + m[2] + "-" + m[1]] = 1; }); }); impRequestFx(Object.keys(md).sort()); return; }
      case "imp-go": impGo(); return;
      case "rec-save": recSave(v); return;
      case "mig-go": migGo(); return;
      case "del-1": S.ui.del = { step: 1, assets: false }; render(); return;
      case "del-2": S.ui.del = Object.assign({}, S.ui.del, { step: 2 }); render(); return;
      case "del-cancel": S.ui.del = { step: 0 }; render(); return;
      case "del-go": delGo(); return;
      case "imp-mode": if (S.imp.mode !== v) { impReset(v); } render(); return;
      case "ai-rm": { var rmf = S.imp.aiFiles.splice(+v, 1)[0]; if (rmf && rmf.url) URL.revokeObjectURL(rmf.url); render(); return; }
      case "ai-read": aiRead(); return;
      case "chat-chip": chatSend(t.textContent); return;
      case "chat-stop": if (S.chat && S.chat.ctl) S.chat.ctl.abort(); return;
      case "chat-clear": S.chat.turns = []; S.chat.err = ""; chatSave(); render(); return;
      case "chat-rmimg": S.chat.imgs.splice(+v, 1); render(); return;
      case "imp-reset": impReset(); render(); return;
      case "export-xlsx": exportExcel(); return;
      case "export-csv": exportCsv(); return;
      case "restore-go": doRestore(); return;
      case "bk-run": bkRun(v || "ajustes"); return;
      case "bk-dismiss": S.bkDismissed = true; if (S.bk && !S.bk.busy) S.bk = null; render(); return;
      case "restore-cancel": S.restore = null; render(); return;
      case "open-asset-ops": S.ui.ops = { q: "", type: "", broker: "", asset: id, tab: "ops" }; setView("operaciones"); return;
      case "sort": { var k = t.getAttribute("data-k"); if (S.ui.sort.key === k) S.ui.sort.dir *= -1; else { S.ui.sort.key = k; S.ui.sort.dir = k === "assetId" ? 1 : -1; } render(); return; }
      case "f-broker": S.ui.broker = v; render(); return;
      case "ccy": S.ui.ccy = v; render(); return;
      case "ops-tab": S.ui.ops.tab = v; render(); return;
      case "ops-clear": S.ui.ops = { q: "", type: "", broker: "", asset: "", tab: "ops" }; render(); return;
      case "go-qc": S.ui.ops = { q: "", type: "", broker: "", asset: "", tab: "ops", onlyQc: true }; setView("operaciones"); return;
      case "qc-ok": { var qo = store.state.ops.filter(function (x) { return x.id === id; })[0]; if (!qo) return; store.saveOp(Object.assign({}, qo, { qcOk: true })).then(function () { toast("Marcada como revisada"); }).catch(function (e) { toast(errMsg(e), true); }); return; }
      case "go-errors": S.ui.ops = { q: "", type: "", broker: "", asset: "", tab: "ops", onlyErr: true }; setView("operaciones"); return;
      case "go-precios": setView("precios"); return;
      case "toggle-allprices": S.ui.showAllPrices = t.checked; render(); return;
      case "help": S.ui.guideOpen = v; setView("guia"); setTimeout(function () { var el = document.getElementById("g-" + v); if (el) { el.scrollIntoView({ block: "start" }); var sm = el.querySelector("summary"); if (sm) sm.focus(); } }, 30); return;
      case "ops-more": S.ui.ops.limit = (S.ui.ops.limit || 200) + 200; render(); return;
      case "rm-broker": { var bs = (store.state.settings.brokers || []).filter(function (b) { return b !== v; }); store.saveSettings({ brokers: bs }).catch(function (e) { toast(errMsg(e), true); }); return; }
      case "export": doExport(); return;
      case "update-prices": requestUpdate(); return;
      case "set-ratio": { var as = Object.assign({}, store.state.assets[id], { ratio: parseNum(v) }); store.saveAsset(as).then(function () { toast("Ratio de " + id + " guardado: " + v + ":1"); }).catch(function (e) { toast(errMsg(e), true); }); return; }
      case "more": S.more = !S.more; moreSheet(); return;
      case "close-more": S.more = false; moreSheet(); return;
      case "v-range": S.ui.v.range = v; if (S.ui.v.mode === "all") { S.ui.v.sortKey = v; S.ui.v.sortDir = 1; } saveUi(); render(); return;
      case "v-sort": { var vk = t.getAttribute("data-k"); if (S.ui.v.mode !== "all") { S.ui.v.mode = "all"; } if (S.ui.v.sortKey === vk) S.ui.v.sortDir *= -1; else { S.ui.v.sortKey = vk; S.ui.v.sortDir = vk === "id" ? 1 : 1; } saveUi(); render(); return; }
      case "v-sortdir": S.ui.v.sortDir = (S.ui.v.sortDir || 1) * -1; saveUi(); render(); return;
      case "v-open": S.ui.v.open[id] = !S.ui.v.open[id]; render(); return;
      case "evo-all": S.ui.evoAll = !S.ui.evoAll; render(); return;
      case "evo-range": S.ui.evo = { range: v }; saveUi(); render(); return;
      case "home-range": { var hu = homeUi(); hu.range = v; if (v !== "days") hu.days = ""; saveUi(); render(); if (v === "days") { var di = document.getElementById("home-days"); if (di) di.focus(); } return; }
      case "home-mode": homeUi().mode = v; saveUi(); render(); return;
      case "tm-range": S.ui.tmRange = v; saveUi(); render(); return;
      case "asset-range-all": S.ui.assetRange = null; render(); return;
      case "asset-range": S.ui.assetRange = { id: S.ui.assetId, key: v }; SAVED.assetKey = v; saveUi(); render(); return;
      case "asset-cmp": var ac = assetCmp(); ac[v] = !ac[v]; saveUi(); render(); return;
      case "cls-save": clsSave(); return;
      case "cls-discard": S.ui.clsDraft = {}; S.ui.clsMsg = null; render(); return;
    }
  });

  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (S.form && t.closest("#op-form")) {
      readForm();
      if (t.id === "fo-date") { S.form.fxFrom = null; S.form.op.fxMep = ""; S.form.op.fxCcl = ""; autofillFx(false); }
      if (t.id === "fo-asset") { var a = store.state.assets[S.form.op.assetId]; if (a && a.priceCurrency) S.form.op.currency = a.priceCurrency; }
      if (t.id === "na-ccy" || t.id === "na-type") { var na = S.form.newAsset; na.priceCurrency = $("#na-ccy").value; na.type = $("#na-type").value; S.form.op.currency = na.priceCurrency; }
      if (t.id === "fo-ccy" || t.id === "fo-fromccy" || t.id === "fo-toccy") autofillFx(true);
      // Redibujar solo cuando cambia la estructura o la vista previa
      drawForm();
      return;
    }
    if (S.form && S.form.kind === "flows" && (t.id === "fl-text" || t.id === "fl-order")) {
      if (t.id === "fl-text") S.form.text = t.value; else S.form.order = t.value;
      drawFlowsForm(); return;
    }
    if (S.form && S.form.kind === "asset" && t.closest("#asset-form")) {
      if (t.id === "as-type" || t.id === "as-merge") { readAssetForm(); drawAssetForm(); }
      return;
    }
    if (t.id === "ta-notes" && S.ui.thesisAsk) { S.ui.thesisAsk.notes = t.value; return; }
    if (S.ui.simDraft && (t.id === "sim-usd" || t.id === "sim-pct" || t.id === "sim-new")) { S.ui.simDraft[{ "sim-usd": "usd", "sim-pct": "pct", "sim-new": "newId" }[t.id]] = t.value; return; }
    if (t.id === "f-q") { S.ui.q = t.value; rerenderKeepFocus(); }
    else if (t.id === "o-q") { S.ui.ops.q = t.value; rerenderKeepFocus(); }
    else if (t.id === "a-q") { S.ui.assetsQ = t.value; rerenderKeepFocus(); }
    else if (t.id === "tf-q") { thFilter().q = t.value; rerenderKeepFocus(); }
    else if (t.hasAttribute("data-price-draft")) S.ui.priceDrafts[t.getAttribute("data-price-draft")] = t.value;
    else if (t.id === "fx-date" || t.id === "fx-mep" || t.id === "fx-ccl") { S.ui.fxDraft[t.id.slice(3)] = t.value; }
    else if (t.id === "p-date") S.ui.priceDate = t.value;
    else if (t.id === "v-thr") { S.ui.v.thr = t.value; saveUi(); rerenderKeepFocus(); }
    else if (t.id === "chat-text" && S.chat) { S.chat.draft = t.value; }
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (S.form && S.form.kind === "thesis" && /^th-l[bs]-m-/.test(t.id)) {
      var inpV = $("#" + t.id.replace("-m-", "-p-")), isBuy = t.id.indexOf("th-lb") === 0, aU = store.state.assets[S.form.t.assetId];
      if (inpV) inpV.placeholder = t.value === "rel" ? (isBuy ? "−20 (%)" : "25 (% por año)") : (aU ? unitTxt(E.thesisLevels(store.state, { assetId: aU.id || S.form.t.assetId }, lvOpts()).kind) : "US$");
      var inpM = $("#" + t.id.replace("-m-", "-x-")); if (inpM) inpM.disabled = t.value !== "rel";
      return;
    }
    if (S.form && S.form.kind === "thesis" && (t.id === "th-assetId" || t.id === "th-etf" || t.id === "th-bench")) { readThesisForm(); drawThesisForm(); var bk = $("#" + t.id); if (bk) bk.focus(); return; }
    if (t.id === "tal-min") {
      var mv = parseNum(t.value);
      if (!(mv >= 0 && mv <= 100)) { toast("El mínimo va de 0 a 100 %.", true); return; }
      store.saveSettings({ thesisMinRelPct: mv }).then(function () { toast("Mínimo contra el mercado para vender: " + fNum(mv, 0) + " %"); }).catch(function (e) { toast(errMsg(e), true); });
      return;
    }
    if (t.id === "tal-pct") {
      var pv = parseNum(t.value);
      if (!(pv >= 0 && pv <= 50)) { toast("El margen va de 0 a 50 %.", true); return; }
      store.saveSettings({ thesisAlertPct: pv }).then(function () { toast("Margen de las alertas de tesis: " + fNum(pv, 0) + " %"); }).catch(function (e) { toast(errMsg(e), true); });
      return;
    }
    if (S.form && (t.closest("#op-form") || t.closest("#asset-form"))) {
      if (t.tagName === "SELECT" || t.type === "date") { var e2 = new Event("input", { bubbles: true }); t.dispatchEvent(e2); }
      return;
    }
    if (t.id === "f-type") { S.ui.type = t.value; render(); }
    if (t.id === "tf-lynch" || t.id === "tf-status") { thFilter()[t.id.slice(3)] = t.value; rerenderKeepFocus(); return; }
    if (t.hasAttribute && t.hasAttribute("data-cls")) {
      var cid = t.getAttribute("data-cls"), cf = t.getAttribute("data-f"), cur = E.normBlock((store.state.assets[cid] || {})[cf]) || "", dr = S.ui.clsDraft || (S.ui.clsDraft = {});
      dr[cid] = dr[cid] || {}; if (t.value === cur) delete dr[cid][cf]; else dr[cid][cf] = t.value;
      if (!Object.keys(dr[cid]).length) delete dr[cid];
      S.ui.clsOpen = true; S.ui.clsMsg = null; render();
      var back = document.querySelector('select[data-cls="' + cid + '"][data-f="' + cf + '"]'); if (back) back.focus();
      return;
    }
    if (t.id === "cls-file") { clsImport(t.files && t.files[0]); t.value = ""; return; }
    if (t.id === "cls-all") { S.ui.clsAll = t.checked; S.ui.clsOpen = true; render(); return; }
    else if (t.id === "tax-year") { S.ui.taxYear = +t.value; render(); }
    else if (t.id === "sch-mode" || t.id === "sch-dow" || t.id === "sch-time") { var dd = S.ui.sched = Object.assign({}, schedDraft()); dd.mode = ($("#sch-mode") || {}).value || dd.mode; if ($("#sch-dow")) dd.dow = +$("#sch-dow").value; if ($("#sch-time")) dd.time = $("#sch-time").value; if (t.id === "sch-mode") render(); }
    else if (S.ui.simDraft && ["sim-kind", "sim-id", "sim-fund", "sim-lynch", "sim-block"].indexOf(t.id) >= 0) { var sd = S.ui.simDraft, k = { "sim-kind": "kind", "sim-id": "id", "sim-fund": "funding", "sim-lynch": "lynch", "sim-block": "block" }[t.id]; sd[k] = t.value; if (k === "kind") { sd.id = ""; } render(); }
    else if (t.id === "rep-sel") { S.ui.repId = t.value; S.ui.confirmRep = null; render(); }
    else if (t.id === "ta-asset" && S.ui.thesisAsk) { S.ui.thesisAsk.asset = t.value; render(); }
    else if (t.id === "fx-from") { if (/^\d{4}-\d{2}-\d{2}$/.test(t.value)) { S.ui.fxFrom = t.value; render(); } }
    else if (t.id === "o-type") { S.ui.ops.type = t.value; render(); }
    else if (t.id === "o-broker") { S.ui.ops.broker = t.value; render(); }
    else if (t.id === "o-asset") { S.ui.ops.asset = t.value; render(); }
    else if (t.id === "v-sortk") { if (t.value) { S.ui.v.mode = "all"; S.ui.v.sortKey = t.value; S.ui.v.sortDir = t.value === "id" ? 1 : -1; saveUi(); render(); } }
    else if (/^v-(mode|n|dir|broker|type|lynch)$/.test(t.id)) { S.ui.v[t.id.slice(2)] = t.value; saveUi(); render(); }
    else if (S.imp && t.id === "imp-file" && t.files && t.files[0]) impReadFile(t.files[0]);
    else if (S.imp && t.id === "imp-broker") { S.imp.broker = t.value; if (S.imp.rows) impApplyProfile(); render(); }
    else if (S.imp && t.id === "imp-header") { S.imp.header = +t.value; impApplyProfile(); render(); }
    else if (S.imp && t.id === "imp-order") { S.imp.order = t.value; render(); }
    else if (S.imp && t.id === "imp-ccy") { S.imp.defCcy = t.value; render(); }
    else if (S.imp && t.id === "imp-fee") { S.imp.feeMode = t.value; render(); }
    else if (S.imp && t.hasAttribute("data-sym-id")) { var sk = t.getAttribute("data-sym-id"), se = S.imp.sym[sk]; if (se) { var nid = Importer.cleanId(t.value); if (nid !== se.id) { se.id = nid; delete se.type; delete se.priceCurrency; } } render(); }
    else if (S.imp && t.hasAttribute("data-sym-name")) { var sn = S.imp.sym[t.getAttribute("data-sym-name")]; if (sn) sn.name = t.value.trim().slice(0, 120); render(); }
    else if (t.hasAttribute && t.hasAttribute("data-del-assets")) { S.ui.del = Object.assign({}, S.ui.del, { assets: t.checked }); render(); }
    else if (t.hasAttribute && t.hasAttribute("data-mig-id")) { var mk = t.getAttribute("data-mig-id"); S.ui.mig = S.ui.mig || { edits: {} }; (S.ui.mig.edits[mk] = S.ui.mig.edits[mk] || {}).id = Importer.cleanId(t.value); render(); }
    else if (t.hasAttribute && t.hasAttribute("data-mig-name")) { var mn = t.getAttribute("data-mig-name"); S.ui.mig = S.ui.mig || { edits: {} }; (S.ui.mig.edits[mn] = S.ui.mig.edits[mn] || {}).name = t.value.trim().slice(0, 120); render(); }
    else if (S.imp && t.hasAttribute("data-sym-type")) { S.imp.sym[t.getAttribute("data-sym-type")].type = t.value; render(); }
    else if (S.imp && t.hasAttribute("data-sym-ccy")) { S.imp.sym[t.getAttribute("data-sym-ccy")].priceCurrency = t.value; render(); }
    else if (S.imp && /^imp-col-/.test(t.id)) { var ck = t.id.slice(8); if (t.value === "") delete S.imp.map[ck]; else S.imp.map[ck] = +t.value; render(); }
    else if (S.imp && t.hasAttribute("data-tkey")) { S.imp.typeMap[t.getAttribute("data-tkey")] = t.value; render(); }
    else if (S.imp && t.hasAttribute("data-imp-row")) { S.imp.include[+t.getAttribute("data-imp-row")] = t.checked; render(); }
    else if (t.hasAttribute("data-rec-file")) { recReadFiles(t.getAttribute("data-rec-file"), t.files); }
    else if (t.hasAttribute("data-rec-usd")) { var rb = t.getAttribute("data-rec-usd"); S.rec = S.rec || {}; S.rec[rb] = S.rec[rb] || {}; var nv = parseNum(t.value); S.rec[rb].usd = isNum(nv) ? nv : null; S.rec[rb].usdTyped = isNum(nv); render(); }
    else if (S.imp && t.hasAttribute("data-fix")) { S.imp.fixOff = S.imp.fixOff || {}; S.imp.fixOff[t.getAttribute("data-fix")] = !t.checked; render(); }
    else if (t.id === "restore-file" && t.files && t.files[0]) readRestore(t.files[0]);
    else if (t.id === "bk-freq" || t.id === "bk-keep") {
      var bn = parseInt(t.value, 10), bkey = t.id === "bk-freq" ? "freq" : "keep";
      if (!isNaN(bn) && bn >= (bkey === "keep" ? 1 : 0)) { var bp = {}; bp[bkey] = bn; store.saveBackupCfg(bp).then(function () { toast(bkey === "freq" ? (bn ? "Aviso cada " + bn + " días" : "Aviso de respaldo desactivado") : "Se conservan las últimas " + bn + " copias"); }).catch(function (e) { toast("No se pudo guardar: " + errMsg(e), true); }); }
      else { toast(bkey === "freq" ? "Poné un número de días (0 = sin aviso)" : "Poné al menos 1 copia", true); render(); }
    }
    else if (S.imp && t.id === "ai-file" && t.files && t.files.length) { aiAddFiles(t.files); }
    else if (S.imp && t.id === "ai-kind") { S.imp.aiKind = t.value; render(); }
    else if (S.imp && t.id === "ai-date") { S.imp.aiDate = t.value; }
    else if (S.chat && t.id === "chat-img" && t.files && t.files.length) { Array.prototype.forEach.call(t.files, function (f) { if (/^image\//.test(f.type) && S.chat.imgs.length < ((AI.limits && AI.limits.images && AI.limits.images.maxCount) || 3)) S.chat.imgs.push({ file: f, name: f.name || "imagen", url: URL.createObjectURL(f) }); }); render(); }
    else if (t.getAttribute && t.getAttribute("data-act") === "toggle-allprices") { S.ui.showAllPrices = t.checked; render(); }
  });
  document.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var f = ev.target;
    if (f.getAttribute && f.getAttribute("data-form") === "home-days") { var nd = parseInt((document.getElementById("home-days") || {}).value, 10); if (!(nd >= 2 && nd <= 3650)) { toast("Elegí entre 2 y 3650 días.", true); return; } var hu = homeUi(); hu.range = "days"; hu.days = String(nd); saveUi(); render(); return; }
    if (f.id === "op-form") saveOp(false);
    else if (f.id === "asset-form") saveAsset();
    else if (f.id === "fx-form") saveFx();
    else if (f.id === "prices-form") savePrices();
    else if (f.id === "thesis-form") saveThesisForm();
    else if (f.id === "ips-form") saveIpsForm();
    else if (f.id === "sim-form") simAdd();
    else if (f.id === "tax-fx-form") saveTaxFx();
    else if (f.id === "review-form") saveReviewForm();
    else if (f.id === "chat-form") chatSend(($("#chat-text") || {}).value || "");
    else if (f.id === "sched-form") saveSched();
    else if (f.id === "broker-form") {
      var name = ($("#broker-new").value || "").trim(); if (!name) return;
      var bs = (store.state.settings.brokers || []).slice(); if (bs.indexOf(name) < 0) bs.push(name);
      store.saveSettings({ brokers: bs }).then(function () { toast("Broker agregado"); }).catch(function (e) { toast(errMsg(e), true); });
    }
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape" && S.form) { closeForm(); }
    if (ev.key === "Escape" && S.more) { S.more = false; moreSheet(); }
    if (ev.key === "Enter" && ev.target.classList && ev.target.classList.contains("tcard")) { ev.target.click(); }
    if (ev.key === "Enter" && ev.target.id === "tf-q" && thNorm(ev.target.value)) { var first = document.querySelector('.sglist [data-act="thesis-open"], .tlist [data-act="thesis-open"], .note [data-act="thesis-open"]'); ev.preventDefault(); if (first) first.click(); }
    if (ev.key === "Enter" && S.form && S.form.kind === "op" && ev.target.tagName === "INPUT") { ev.preventDefault(); saveOp(false); }
    if (ev.key === "Enter" && !ev.shiftKey && ev.target.id === "chat-text") { ev.preventDefault(); chatSend(ev.target.value); }
  });
  document.addEventListener("paste", function (ev) {
    var items = ev.clipboardData && ev.clipboardData.files;
    if (!items || !items.length) return;
    var imgs = Array.prototype.filter.call(items, function (f) { return /^image\//.test(f.type); });
    if (!imgs.length) return;
    if (S.view === "importar" && S.imp && S.imp.mode === "ai") { ev.preventDefault(); aiAddFiles(imgs); }
    else if (S.view === "asistente" && S.chat && AI.limits && AI.limits.images) { ev.preventDefault(); imgs.forEach(function (f) { S.chat.imgs.push({ file: f, name: "captura pegada", url: URL.createObjectURL(f) }); }); render(); }
  });
  window.addEventListener("hashchange", function () { var v = (location.hash || "").slice(1); if (v && v !== S.view && v !== "activo-" + S.ui.assetId) setView(v, true); });

  function rerenderKeepFocus() {
    var a = document.activeElement, id = a && a.id, pos = a && a.selectionStart;
    render();
    if (id) { var e = document.getElementById(id); if (e) { e.focus(); try { e.setSelectionRange(pos, pos); } catch (x) { /* */ } } }
  }

  function saveFx() {
    var d = S.ui.fxDraft, mep = parseNum(d.mep), ccl = parseNum(d.ccl);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || "")) return toast("Elegí una fecha válida.", true);
    if (!(mep > 0)) return toast("Cargá el valor del dólar MEP.", true);
    if (d.ccl && !(ccl > 0)) return toast("El CCL no es un número válido.", true);
    if (mep < 100 || mep > 100000) return toast("El MEP " + d.mep + " parece fuera de rango. Revisalo.", true);
    store.setFx(d.date, mep, ccl || null, "manual").then(function () { S.ui.fxDraft = { date: today(), mep: "", ccl: "" }; toast("Dólar guardado"); render(); }).catch(function (e) { toast(errMsg(e), true); });
  }
  function savePrices() {
    var date = S.ui.priceDate, drafts = S.ui.priceDrafts, ids = Object.keys(drafts).filter(function (k) { return String(drafts[k]).trim() !== ""; });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return toast("Elegí la fecha de los precios.", true);
    if (!ids.length) return toast("Completá al menos un precio.", true);
    var bad = ids.filter(function (k) { return !(parseNum(drafts[k]) > 0); });
    if (bad.length) return toast("Precio no válido en " + bad.join(", ") + ".", true);
    // alerta de salto grande respecto del último precio
    var jumps = ids.filter(function (k) { var pr = E.priceAt(store.state.prices[k], date); return pr && Math.abs(parseNum(drafts[k]) / pr.p - 1) > 0.5; });
    if (jumps.length && !S.ui.confirmJumps) { S.ui.confirmJumps = true; return toast("Ojo: " + jumps.join(", ") + " cambia más de 50% contra su último precio. Si es correcto, volvé a tocar Guardar.", true); }
    S.ui.confirmJumps = false;
    ids.reduce(function (p, k) { return p.then(function () { return store.setPrice(k, date, parseNum(drafts[k]), "manual"); }); }, Promise.resolve())
      .then(function () { ids.forEach(function (k) { delete drafts[k]; }); toast(ids.length === 1 ? "Precio guardado" : ids.length + " precios guardados"); render(); })
      .catch(function (e) { toast("No se pudieron guardar todos: " + errMsg(e), true); });
  }
  function doExport() {
    var data = JSON.stringify(store.exportAll(), null, 2);
    S.caps.downloads.save({ filename: "cartera-jm-respaldo-" + today() + ".json", data: data })
      .then(function () { toast("Respaldo descargado"); store.saveSettings({ lastBackupAt: new Date().toISOString() }).catch(function () { /* */ }); })
      .catch(function (e) { if (e && e.code === "declined") return; toast("No se pudo descargar: " + (e && e.message || e), true); });
  }


  /* Prueba (una vez por día) si la página puede leer el repositorio de precios directamente.
     Si puede, más adelante la actualización se hace sin el Actualizador (sin consumo de IA). Guarda el resultado en config/probe. */
  var REPO_RAW = "https://raw.githubusercontent.com/jmn1235/cartera-datos/main/data/";
  function probeRepo() {
    var key = "cj-probe-" + today(), done = false;
    try { if (localStorage.getItem(key)) return; } catch (e) { /* sin almacenamiento */ }
    if (!store.db || typeof fetch !== "function") return;
    var t0 = Date.now(), ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    fetch(REPO_RAW + "status.json", ctl ? { signal: ctl.signal, cache: "no-store" } : { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json().then(function (j) { return { ok: true, finishedAt: j.finishedAt || null }; }) : { ok: false, err: "HTTP " + r.status }; })
      .catch(function (e) { return { ok: false, err: String((e && e.name) || "") + ": " + String((e && e.message) || e).slice(0, 160) }; })
      .then(function (r) {
        clearTimeout(timer); if (done) return; done = true;
        r.at = new Date().toISOString(); r.ms = Date.now() - t0;
        S.repoDirect = !!r.ok;
        try { localStorage.setItem(key, "1"); } catch (e) { /* */ }
        store.db.doc("config/probe").set(r).catch(function () { /* solo informativo */ });
      });
  }

  /* ================= VERSIÓN WEB (GitHub Pages + Firebase) =================
   * Precios: se leen del repositorio cartera-datos (sin Actualizador). Analista: tarea programada de Claude
   * que toma los pedidos de la base en sus horarios. IA dentro de la página: con la clave de Anthropic del navegador. */
  var WEB = window.CarteraWeb || { market: null, caps: {} };
  var WEBCFG = window.CARTERA_CONFIG || {};
  var ANA_SCHED = WEBCFG.analystSchedule || "8:30 y 18:30 de los días hábiles";
  var ANA_TASK = WEBCFG.analystTask || "Cartera JM · Analista";
  function mktWhen() { var b = WEB.market; return b && b.updatedAt ? whenTxt(b.updatedAt) : null; }
  var ANA_TYPES = { news: 1, thesis: 1, taxrules: 1 };
  jobStale = function (j) {
    if (!j || !jobRunning(j)) return false;
    var lim = ANA_TYPES[j.type] ? 30 * 3600e3 : 40 * 60000; // el Analista pasa en horarios fijos
    return Date.now() - new Date(j.requestedAt).getTime() > lim;
  };
  // Actualizar precios: con clave de GitHub se le pide a GitHub que los baje ya; sin clave, se relee el repositorio
  var PX_PHASE = { start: "Pidiendo la actualización a GitHub…", queued: "Esperando que GitHub empiece…", running: "GitHub está bajando los precios…", reading: "Leyendo los precios nuevos…" };
  function pxBusy() { return !!(WEB.marketLoading || WEB.priceRun); }
  function pxLine() { return WEB.priceRun ? PX_PHASE[WEB.priceRun.phase] || PX_PHASE.start : "Leyendo precios…"; }
  function pxRunHtml() {
    return '<div class="t"><b><span class="spin" aria-hidden="true"></span>' + esc(pxLine()) + "</b><span>GitHub baja los precios de BYMA, EE.UU. y el dólar en este momento; tarda unos 3 minutos. Podés seguir usando la app.</span></div>";
  }
  function pxStatus() {
    var el = document.getElementById("px-run"); if (el) el.innerHTML = pxRunHtml();
    renderChrome();
  }
  function refreshBtn(cls, size, run) {
    return '<button type="button" class="' + cls + '" data-act="update-prices"' + (run ? " disabled" : "") + ">" + ICON.refresh.replace("<svg", '<svg width="' + size + '" height="' + size + '" style="stroke:currentColor;fill:none;stroke-width:2"') + (run ? (WEB.priceRun ? "Bajando…" : "Leyendo…") : "Actualizar precios") + "</button>";
  }
  updStatus = function () {
    var c = S.calc; if (!c || !store.state.ops.length) return "";
    var run = pxBusy(), when = mktWhen(), miss = c.totals.missingPrice.length;
    var priced = c.positions.filter(function (p) { return p.price; });
    var stale = priced.filter(function (p) { return age(p.price.date) > 4; }).length;
    var line = run ? '<span class="spin" aria-hidden="true"></span>' + esc(pxLine()) : when ? "Precios del " + when : "Sin precios";
    var warn = [];
    if (WEB.marketErr && !run) warn.push("no se pudo leer el repositorio de precios");
    if (miss) warn.push(miss + " sin precio");
    if (stale) warn.push(stale + " con precio viejo");
    return '<div class="su-row"><span class="su-dot ' + (run ? "run" : warn.length ? "warn" : "ok") + '" aria-hidden="true"></span><button type="button" class="su-txt" data-nav="precios" title="Ver el detalle en Cartera › Precios y dólar">' + line + (warn.length ? "<small>" + esc(warn.join(" · ")) + "</small>" : "") + "</button></div>" + refreshBtn("su-btn", 14, run);
  };
  updButton = function () { return refreshBtn("btn upd-btn", 16, pxBusy()); };
  updBanner = function (compact) {
    if (WEB.priceRun) return '<div class="upd run" role="status" id="px-run">' + pxRunHtml() + "</div>";
    if (WEB.marketLoading) return '<div class="upd run" role="status"><div class="t"><b><span class="spin" aria-hidden="true"></span>Leyendo precios del repositorio…</b></div></div>';
    if (WEB.marketErr) return '<div class="upd err"><div class="t"><b>No se pudieron leer los precios</b><span>' + esc(WEB.marketErr) + '. Probá "Actualizar precios" en un rato; mientras tanto podés cargar precios a mano abajo.</span></div></div>';
    if (compact) return "";
    var b = WEB.market || {};
    return '<div class="upd ok"><div class="t"><b>Precios del repositorio: ' + esc(mktWhen() || "—") + "</b><span>Último cierre o precio en vivo de BYMA (data912), Yahoo Finance para EE.UU. y dólar MEP/CCL de argentinadatos. El repositorio se actualiza solo a las 12:10, 15:10 y 18:10 de los días hábiles (GitHub suele atrasar esas corridas varias horas); la app vuelve a leerlo cada 15 minutos. " + (WEB.ghToken ? "“Actualizar precios” le pide a GitHub que los baje en el momento (unos 3 minutos)." : "Para que “Actualizar precios” los baje en el momento, cargá la clave de GitHub en Ajustes.") + (b.errors && b.errors.length ? " Avisos de la última corrida: " + esc(b.errors.slice(0, 3).join(" · ")) + "." : "") + "</span></div></div>";
  };
  schedLine = function () { return ""; };
  schedMissedAlert = function () { return ""; };
  syncAutoJob = function () { /* no hay Actualizador en la versión web */ };
  requestUpdate = function () {
    if (WEB.priceRun) { toast("Ya se están bajando los precios; tarda unos 3 minutos."); return; }
    var before = (WEB.market || {}).updatedAt;
    if (WEB.ghToken && WEB.refreshPrices) {
      var q = WEB.refreshPrices(pxStatus);
      toast("Le pedí a GitHub que baje los precios; tarda unos 3 minutos. Podés seguir usando la app.");
      render();
      q.then(function () { toast("Precios actualizados: " + (mktWhen() || "—") + "."); render(); },
        function (e) { toast(e && e.message || String(e), true); render(); });
      return;
    }
    var p = WEB.loadMarket ? WEB.loadMarket(true) : Promise.reject(new Error("sin repositorio"));
    render();
    p.then(function () {
      var now = (WEB.market || {}).updatedAt;
      if (before && now === before) toast("Todavía no hay precios nuevos en el repositorio (los últimos son del " + (mktWhen() || "—") + "). Para bajarlos en el momento, cargá la clave de GitHub en Ajustes.", true);
      else toast("Precios actualizados: " + (mktWhen() || "—") + ".");
      render();
    }, function (e) { toast("No se pudieron leer los precios: " + (e && e.message || e), true); render(); });
  };
  requestFx = function () { toast("El dólar MEP y CCL vienen solos del repositorio (desde junio de 2023). Para una fecha anterior, cargalo a mano en Cartera › Precios y dólar.", true); };
  requestHistory = function () { toast("El historial viene solo del repositorio. Si un activo nuevo no tiene historial, el Analista lo agrega a la lista en su próxima pasada.", true); };
  histPanel = function () { return ""; };
  analystReady = function () { return true; };
  requestAnalyst = function (job, okMsg) {
    job.status = "pending"; job.requestedAt = new Date().toISOString(); job.origin = "web";
    S.busy = true; render();
    return store.createJob(job).then(function (ref) {
      S.busy = false; S.anaSeen = ref.id;
      toast("Pedido guardado. El Analista lo toma en su próxima pasada (" + ANA_SCHED + ").");
      render();
    }).catch(function (e) { S.busy = false; toast(errMsg(e), true); render(); });
  };
  anaBanner = function (j, what) {
    if (!j) return "";
    if (jobRunning(j) && !jobStale(j)) {
      if (j.status === "running") return '<div class="upd run" role="status"><div class="t"><b><span class="spin" aria-hidden="true"></span>El Analista está ' + what + "…</b><span>Empezó " + whenTxt(j.startedAt || j.requestedAt) + ". Podés seguir usando la app o cerrarla.</span></div></div>";
      return '<div class="upd run" role="status"><div class="t"><b>Pedido guardado, esperando al Analista</b><span>Pedido ' + whenTxt(j.requestedAt) + ". Lo toma en su próxima pasada (" + esc(ANA_SCHED) + "). Si lo querés antes, en Claude abrí la tarea programada «" + esc(ANA_TASK) + "» y tocá “Ejecutar ahora”.</span></div></div>";
    }
    if (jobStale(j)) return '<div class="upd err"><div class="t"><b>El último pedido no se tomó</b><span>Pedido ' + whenTxt(j.requestedAt) + ". Revisá en Claude que la tarea «" + esc(ANA_TASK) + "» esté activa; podés volver a pedirlo.</span></div></div>";
    if (j.status === "error") return '<div class="upd err"><div class="t"><b>El último pedido falló</b><span>' + esc(j.error || "Sin detalle") + " · " + whenTxt(j.finishedAt || j.requestedAt) + "</span></div></div>";
    return "";
  };
  // Ajustes: cuenta, clave de Anthropic, precios y Analista
  schedPanel = function (part) {
    if (part === "prices") return '<section class="panel" style="margin-bottom:16px"><h2 style="margin:0 0 6px;font-size:17px;color:var(--ink)">Precios</h2><p class="dim" style="margin:0;font-size:13.5px">Se leen del repositorio público jmn1235/cartera-datos (BYMA por data912, EE.UU. y benchmarks por Yahoo Finance, dólar por argentinadatos), que se actualiza solo a las 12:10, 15:10 y 18:10 de los días hábiles. Última corrida: ' + esc(mktWhen() || "—") + '</p><p style="margin:10px 0 0;font-size:13.5px">La clave de GitHub para bajarlos en el momento está en <button type="button" class="linkish" data-act="aj-tab" data-v="cuenta">Cuenta y claves</button>. El detalle por activo está en <button type="button" class="linkish" data-nav="precios">Cartera › Precios y dólar</button>.</p></section>';
    var u = WEB.user || {}, hint = WEB.keyHint ? WEB.keyHint() : null, b = WEB.market || {};
    var h = '<section class="panel" style="margin-bottom:16px"><div class="sec-title" style="margin-top:0"><h2>Cuenta y claves</h2><small>versión web</small></div>';
    h += '<p style="margin:0 0 12px">Entraste como <b>' + esc(u.email || "—") + '</b>. <button type="button" class="btn ghost small" data-act="web-signout">Salir</button></p>';
    h += '<h3 style="font-size:15px;margin:14px 0 6px">Clave de Anthropic</h3>';
    if (hint) h += '<p style="margin:0 0 8px">Cargada en este navegador: <code>' + esc(hint) + '</code> <button type="button" class="btn sec small" data-act="web-key-del">Borrar de este navegador</button></p>';
    else h += '<form class="row3 keyform" data-form="web-key" style="align-items:end"><div class="field"><label for="web-key">Clave (empieza con sk-ant-)</label><input type="password" id="web-key" autocomplete="off" spellcheck="false" placeholder="sk-ant-…"></div><div class="field" style="justify-items:start"><span class="lbl-spacer" aria-hidden="true">&nbsp;</span><button type="submit" class="btn">Guardar en este navegador</button></div></form>';
    h += '<p class="note">La clave se usa solo para la IA dentro de la página (asistente, leer capturas o PDF, resumen del período, seguimiento de tesis y leer la tenencia al conciliar) y se cobra por uso en tu cuenta de Anthropic. Queda guardada <b>solo en este navegador</b>: no va al repositorio ni a Firebase, así que en cada dispositivo la cargás una vez. Para que sea seguro: usá una clave creada solo para esta app, ponele un <b>límite de gasto mensual</b> en console.anthropic.com y borrala (o revocala) si perdés el dispositivo. Los informes y las tesis no la usan: los hace el Analista con tu plan de Claude.</p>';
    h += usagePanel();
    h += ghKeyPanel();
    h += '<h3 style="font-size:15px;margin:14px 0 6px">Analista</h3><p class="dim" style="margin:0;font-size:13.5px">Los informes de noticias, los borradores de tesis y las normas impositivas los hace la tarea programada «' + esc(ANA_TASK) + "» de Claude, con tu plan: toma los pedidos a las " + esc(ANA_SCHED) + ". Para no esperar, en Claude abrí la tarea y tocá “Ejecutar ahora”.</p>";
    return h + "</section>";
  };
  // Clave de GitHub para que “Actualizar precios” baje los precios en el momento (solo en este navegador)
  function ghKeyPanel() {
    var hint = WEB.ghHint ? WEB.ghHint() : null, repo = (WEB.ghRepo || "").split("/")[1] || "cartera-datos";
    var h = '<h3 style="font-size:15px;margin:14px 0 6px">Clave de GitHub (para “Actualizar precios”)</h3>';
    if (hint) h += '<p style="margin:0 0 8px">Cargada en este navegador: <code>' + esc(hint) + '</code> <button type="button" class="btn sec small" data-act="web-gh-test">Probar</button> <button type="button" class="btn sec small" data-act="web-gh-del">Borrar de este navegador</button></p>';
    else h += '<form class="row3 keyform" data-form="web-gh" style="align-items:end"><div class="field"><label for="web-gh">Clave (empieza con github_pat_)</label><input type="password" id="web-gh" autocomplete="off" spellcheck="false" placeholder="github_pat_…"></div><div class="field" style="justify-items:start"><span class="lbl-spacer" aria-hidden="true">&nbsp;</span><button type="submit" class="btn">Guardar en este navegador</button></div></form>';
    h += '<p class="note">Con esta clave, “Actualizar precios” le pide a GitHub que baje los precios en ese momento (tarda unos 3 minutos) en vez de esperar las corridas programadas, que GitHub suele atrasar varias horas. Creala en github.com › Settings › Developer settings › Personal access tokens › <b>Fine-grained tokens</b>, solo para el repositorio <b>' + esc(repo) + '</b>, con permisos <b>Actions: lectura y escritura</b> y <b>Contents: solo lectura</b>. Queda guardada <b>solo en este navegador</b> (no va al repositorio ni a Firebase): cargala una vez en cada dispositivo y revocala en GitHub si perdés uno.</p>';
    return h;
  }
  // Uso de la clave en este navegador (tokens por mes y modelo; el costo exacto está en console.anthropic.com)
  var MODEL_NAME = { "claude-haiku-5-5": "Haiku (rápido)", "claude-sonnet-5-5": "Sonnet (normal)", "claude-opus-5-5": "Opus (complejo)" };
  function fTok(n) { return n >= 1e6 ? fNum(n / 1e6, 1) + " M" : n >= 1e3 ? fNum(n / 1e3, 0) + " mil" : fNum(n, 0); }
  function usagePanel() {
    var all = WEB.usage ? WEB.usage() : {}, months = Object.keys(all).sort().reverse().slice(0, 3);
    var h = '<h3 style="font-size:15px;margin:14px 0 6px">Uso de la clave en este navegador</h3>';
    if (!months.length) return h + '<p class="dim" style="margin:0;font-size:13.5px">Todavía no hay consultas registradas en este navegador.</p>';
    h += '<div class="tw" tabindex="0" role="region" aria-label="Uso de la clave por mes"><table class="sumtbl"><thead><tr><th scope="col" style="text-align:left">Mes</th><th scope="col" style="text-align:left">Modelo</th><th scope="col">Consultas</th><th scope="col">Tokens de entrada</th><th scope="col">Releídos de caché</th><th scope="col">Tokens de salida</th></tr></thead><tbody>';
    months.forEach(function (m) {
      Object.keys(all[m]).sort().forEach(function (md) {
        var r = all[m][md];
        h += "<tr><td>" + esc(MESES_L[+m.slice(5, 7) - 1] + " " + m.slice(0, 4)) + "</td><td>" + esc(MODEL_NAME[md] || md) + '</td><td class="num">' + fNum(r.calls, 0) + '</td><td class="num">' + fTok(r.input + r.cacheWrite) + '</td><td class="num">' + fTok(r.cacheRead) + '</td><td class="num">' + fTok(r.output) + "</td></tr>";
      });
    });
    h += '</tbody></table></div><p class="note">Cuenta solo lo consultado desde este navegador. Los tokens releídos de caché se cobran mucho más barato. El gasto en dólares y el límite mensual están en console.anthropic.com (Usage). <button type="button" class="btn ghost small" data-act="web-usage-clear">Poner en cero</button></p>';
    return h;
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-act^='web-']"); if (!t) return;
    var a = t.getAttribute("data-act");
    if (a === "web-signout" && WEB.signOut) WEB.signOut();
    if (a === "web-usage-clear" && WEB.clearUsage) { WEB.clearUsage(); render(); }
    if (a === "web-key-del") { WEB.setKey(""); AI.sample = null; toast("Clave borrada de este navegador"); render(); }
    if (a === "web-gh-del") { WEB.setGhToken(""); toast("Clave de GitHub borrada de este navegador"); render(); }
    if (a === "web-gh-test") WEB.ghCheck().then(function () { toast("La clave de GitHub funciona."); }, function (e) { toast(e.message, true); });
  });
  document.addEventListener("submit", function (e) {
    if (!e.target.matches || !e.target.matches('[data-form="web-gh"]')) return;
    e.preventDefault();
    var v = (($("#web-gh") || {}).value || "").trim();
    if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(v)) return toast("Eso no parece una clave de GitHub (empieza con github_pat_).", true);
    WEB.setGhToken(v); render();
    WEB.ghCheck().then(function () { toast("Clave de GitHub guardada y probada."); }, function (er) {
      if (er.code === "gh_auth" || er.code === "gh_perm") { WEB.setGhToken(""); render(); toast(er.message + " No se guardó.", true); }
      else toast("Clave guardada, pero no se pudo probar: " + er.message, true);
    });
  }, true);
  document.addEventListener("submit", function (e) {
    if (!e.target.matches || !e.target.matches('[data-form="web-key"]')) return;
    e.preventDefault();
    var v = ($("#web-key") || {}).value || "";
    if (!/^sk-ant-[A-Za-z0-9_\-]{20,}$/.test(v.trim())) return toast("Eso no parece una clave de Anthropic (empieza con sk-ant-).", true);
    WEB.setKey(v); AI.sample = WEB.caps.sample; AI.limits = { images: { maxCount: 20, maxBytes: 5 * 1024 * 1024 }, tools: true };
    toast("Clave guardada en este navegador"); render();
  }, true);

  /* ================= arranque ================= */
  function boot() {
    shell();
    var v = (location.hash || "").slice(1);
    if (/^activo-[A-Z0-9_.\-~]+$/.test(v)) { S.view = "activo"; S.ui.assetId = v.slice(7); } else if (VIEWS.indexOf(v) >= 0) S.view = v;
    renderChrome();
    store.onChange(function () { recompute(); watchJobs(); watchAnalyst(); if (store.isReady()) { render(); syncAutoJob(); } });
    if (!window.claude || typeof window.claude.use !== "function") { S.noDb = true; render(); return; }
    window.claude.use("db").then(function (db) {
      if (!db) { S.noDb = true; render(); return; }
      store.init(db);
    });
    document.addEventListener("pointermove", tcMove);
    document.addEventListener("pointerdown", tcDown);
    document.addEventListener("pointerup", tcUp);
    document.addEventListener("pointercancel", tcUp);
    document.addEventListener("keydown", tcKey);
    window.claude.use("downloads").then(function (d) { S.caps.downloads = d; if (S.view === "ajustes") render(); });
    window.claude.use("sample").then(function (sm) {
      AI.sample = sm; if (!sm) return;
      sm.limits().then(function (l) { AI.limits = l; }).catch(function () { AI.limits = null; }).then(function () { if (store.isReady()) render(); });
    });
  }
  boot();
})();
