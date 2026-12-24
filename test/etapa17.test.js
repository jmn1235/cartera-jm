// Etapa 17: niveles de precio de las tesis y alertas por cercanía (en la unidad de la ficha del activo).
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../src/engine.js");
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `esperado ${b}, obtenido ${a}`);

// BRKB: CEDEAR con precio de origen (BRK-B en US$); GGAL: acción argentina en pesos ÷ MEP.
const state = () => ({
  assets: { BRKB: { id: "BRKB", type: "cedear", priceCurrency: "ARS" }, GGAL: { id: "GGAL", type: "accion_ar", priceCurrency: "ARS" }, NVDA: { id: "NVDA", type: "cedear", priceCurrency: "ARS" } },
  prices: { BRKB: { "2026-12-11": { p: 44920 } }, GGAL: { "2026-12-10": { p: 6000 }, "2026-12-11": { p: 6636 } }, NVDA: { "2026-12-11": { p: 11000 } } },
  origin: { BRKB: { sym: "BRK-B", series: { "2026-12-10": { p: 500 }, "2026-12-11": { p: 520 } } }, NVDA: { sym: "NVDA", series: { "2026-12-11": { p: 180 } } } },
  fx: { "2026-12-10": { mep: 1659, ccl: 1750 }, "2026-12-11": { mep: 1659, ccl: 1756 } },
  ops: []
});

test("Niveles: se comparan contra el precio de la ficha (origen en US$ / pesos ÷ MEP)", () => {
  const st = state();
  const r = E.thesisLevels(st, { assetId: "BRKB", levels: { buy: [{ p: 470 }], sell: [{ p: 560, kind: "venta", horizon: "1 año" }] } }, { today: "2026-12-14" });
  assert.equal(r.kind, "origen"); assert.equal(r.price.p, 520); assert.equal(r.price.date, "2026-12-11");
  const buy = r.levels.find((l) => l.side === "buy"), sell = r.levels.find((l) => l.side === "sell");
  assert.equal(buy.state, null); close(buy.gap, 50 / 520);           // 520 está 10,6 % arriba de 470: fuera del 10 %
  assert.equal(sell.state, "cerca"); close(sell.gap, 40 / 520);      // 560 ≥ 520 ≥ 504 (560 × 0,9)
  assert.equal(sell.horizon, "1 año");
  const g = E.thesisLevels(st, { assetId: "GGAL", levels: { sell: [{ p: 4.2 }] } }, { today: "2026-12-14" });
  assert.equal(g.kind, "mep"); close(g.price.p, 6636 / 1659);        // 4,0000 US$ por acción
  assert.equal(g.levels[0].state, "cerca");
});

test("Estados: en zona de compra, venta superada y margen configurable", () => {
  const st = state();
  const t = { assetId: "NVDA", levels: { buy: [{ p: 185 }, { p: 150 }], sell: [{ p: 175, kind: "parcial" }, { p: 260 }] } };
  const r = E.thesisLevels(st, t, { today: "2026-12-14" });
  assert.deepEqual(r.levels.map((l) => [l.side, l.p, l.state]), [["buy", 185, "zona"], ["buy", 150, null], ["sell", 175, "superado"], ["sell", 260, null]]);
  assert.equal(r.levels[0].gap, 0); assert.equal(r.levels[2].gap, 0);
  assert.equal(r.levels[2].kind, "parcial");
  // margen 25 %: el de compra a 150 (180 ≤ 187,5) pasa a "cerca"
  const r2 = E.thesisLevels(st, t, { today: "2026-12-14", margin: 0.25 });
  assert.equal(r2.levels[1].state, "cerca");
  // margen 0: solo cuenta cruzar el nivel
  assert.equal(E.thesisLevels(st, { assetId: "BRKB", levels: { sell: [{ p: 560 }] } }, { margin: 0 }).levels[0].state, null);
});

test("Sin precio, nivel vacío o inválido: no hay alerta", () => {
  const st = state();
  const r = E.thesisLevels(st, { assetId: "XYZ", levels: { buy: [{ p: 10 }] } }, {});
  assert.equal(r.price, null); assert.equal(r.levels[0].state, null);
  assert.equal(E.thesisLevels(st, { assetId: "BRKB", levels: { buy: [{ p: "" }, { p: -3 }, null] } }, {}).levels.length, 0);
  assert.equal(E.thesisLevels(st, { assetId: "BRKB" }, {}).levels.length, 0);
});

test("Alertas: una tesis por activo (vigente antes que borrador; cerradas no) y orden por urgencia", () => {
  const st = state();
  const theses = {
    "t-brkb-old": { assetId: "BRKB", status: "reemplazada", date: "2026-09-01", levels: { sell: [{ p: 521 }] } },
    "t-brkb-b": { assetId: "BRKB", status: "borrador", date: "2026-12-14", levels: { sell: [{ p: 900 }] } },
    "t-brkb": { assetId: "BRKB", status: "vigente", date: "2026-09-01", levels: { buy: [{ p: 470 }], sell: [{ p: 560 }] } },
    "t-nvda": { assetId: "NVDA", status: "borrador", date: "2026-09-01", levels: { buy: [{ p: 185 }], sell: [{ p: 260 }] } },
    "t-ggal": { assetId: "GGAL", status: "cerrada", date: "2026-09-01", levels: { sell: [{ p: 4.2 }] } }
  };
  const act = E.activeTheses(theses);
  assert.deepEqual(Object.keys(act).sort(), ["BRKB", "NVDA"]);
  assert.equal(act.BRKB.id, "t-brkb");
  const al = E.thesisAlerts(st, theses, { today: "2026-12-14" });
  assert.deepEqual(al.map((a) => [a.assetId, a.side, a.state]), [["NVDA", "buy", "zona"], ["BRKB", "sell", "cerca"]]);
  assert.equal(al[1].thesisId, "t-brkb"); assert.equal(al[1].unit, "origen"); assert.equal(al[1].sym, "BRK-B");
});

// ---------- Etapa 17.1: niveles relativos al mercado (S&P 500 por defecto) ----------
const relState = () => {
  const st = state();
  // SPY: 700 el 01/09/2026, 756 el 01/09/2027 (+8 %), 630 el 01/03/2027 (−10 %)
  st.px = { SPY: { "2026-09-01": { p: 700 }, "2027-03-01": { p: 630 }, "2027-09-01": { p: 756 }, "2028-09-01": { p: 756 } }, SMH: { "2026-09-01": { p: 300 }, "2027-09-01": { p: 450 } } };
  st.origin.BRKB.series = { "2026-09-01": { p: 500 }, "2027-03-01": { p: 504 }, "2027-09-01": { p: 604.8 }, "2028-09-01": { p: 650 } };
  return st;
};
const sellRel = (rate, ref) => ({ assetId: "BRKB", levels: { sell: [{ mode: "rel", rate, kind: "venta", ref }] } });
const REF = { date: "2026-09-01", p: 500, m: 700, sym: "SPY" };

test("Contra el mercado es multiplicativo: (1 + activo) ÷ (1 + índice) − 1", () => {
  const st = relState();
  // al 01/09/2027: activo +20,96 %, S&P +8 % → +12 % contra el mercado
  const r = E.thesisLevels(st, sellRel(25, REF), { today: "2027-09-01" });
  close(r.rel.asset, 0.2096, 1e-9); close(r.rel.market, 0.08, 1e-9); close(r.rel.rel, 0.12, 1e-9);
  // con el mercado −10 %, alcanza +0,8 % para estar +12 % arriba
  const st2 = relState(); st2.origin.BRKB.series["2027-03-01"] = { p: 504 };
  const r2 = E.thesisLevels(st2, sellRel(25, REF), { today: "2027-03-01" });
  close(r2.rel.rel, (504 / 500) / 0.9 - 1, 1e-9); close(r2.rel.rel, 0.12, 1e-9);
});

test("Venta relativa: ritmo anual con mínimo acumulado; el disparo se mueve con el índice y con el tiempo", () => {
  const st = relState();
  // 1 año (365 días), meta 25 %/año: disparo ≈ 500 × 1,08 × 1,25 = 675 (el mínimo, 5 % por defecto, no manda)
  const Y1 = 365 / 365.25, T1 = 500 * 1.08 * Math.pow(1.25, Y1);
  let r = E.thesisLevels(st, sellRel(25, REF), { today: "2027-09-01" }).levels[0];
  close(r.p, T1, 1e-9); close(r.p, 675, 0.2); assert.equal(r.state, null); close(r.gap, (T1 - 604.8) / 604.8, 1e-12);
  // mínimo configurado en 15 %, 6 meses, meta 25 %/año: (1,25)^0,5 = 1,118 < 1,15 → manda el mínimo: 500 × 0,9 × 1,15 = 517,5
  r = E.thesisLevels(st, sellRel(25, REF), { today: "2027-03-01", minRel: 0.15 }).levels[0];
  close(r.p, 517.5, 1e-9); assert.equal(r.state, "cerca");      // 504 ≥ 517,5 × 0,9
  // mínimo por defecto: 5 % → 500 × 0,9 × 1,25^0,4955 (días/365,25); 1,118 > 1,05, manda el ritmo
  const yrs = 181 / 365.25;
  r = E.thesisLevels(st, sellRel(25, REF), { today: "2027-03-01" }).levels[0];
  assert.equal(E.thesisLevels(st, sellRel(25, REF), {}).minRel, 0.05);
  close(r.p, 500 * 0.9 * Math.pow(1.25, yrs), 1e-9);
  // 2 años: la meta sigue al mismo ritmo (1,25² = 1,5625) → 500 × 1,08 × 1,5625
  r = E.thesisLevels(st, sellRel(25, REF), { today: "2028-09-01" }).levels[0];
  close(r.p, 500 * 1.08 * Math.pow(1.25, 731 / 365.25), 1e-9); assert.equal(r.state, null);
  // mínimo en 15 %; superado: meta 5 %/año al año → max(1,05; 1,15) = 1,15 → 621; 604,8 está a < 10 % → cerca
  r = E.thesisLevels(st, sellRel(5, REF), { today: "2027-09-01", minRel: 0.15 }).levels[0];
  close(r.p, 621, 1e-9); assert.equal(r.state, "cerca");
  const stUp = relState(); stUp.origin.BRKB.series["2027-09-01"] = { p: 700 };
  r = E.thesisLevels(stUp, sellRel(2, REF), { today: "2027-09-01", minRel: 0.15 }).levels[0];
  // con el mínimo por defecto (5 %): max(1,02; 1,05) → 500 × 1,08 × 1,05
  close(E.thesisLevels(stUp, sellRel(2, REF), { today: "2027-09-01" }).levels[0].p, 500 * 1.08 * 1.05, 1e-9);
  close(r.p, 500 * 1.08 * 1.15, 1e-9); assert.equal(r.state, "superado");
});

test("Compra relativa: caída acumulada contra el índice, sin anualizar", () => {
  const st = relState();
  const t = { assetId: "BRKB", levels: { buy: [{ mode: "rel", pct: -20, ref: REF }] } };
  // al 01/03/2027 el índice cayó 10 %: disparo 500 × 0,9 × 0,8 = 360
  let r = E.thesisLevels(st, t, { today: "2027-03-01" }).levels[0];
  close(r.p, 360, 1e-9); assert.equal(r.state, null);
  const st2 = relState(); st2.origin.BRKB.series["2027-03-01"] = { p: 380 };
  r = E.thesisLevels(st2, t, { today: "2027-03-01" }).levels[0];
  assert.equal(r.state, "cerca");                                 // 380 ≤ 360 × 1,1
  const st3 = relState(); st3.origin.BRKB.series["2027-03-01"] = { p: 350 };
  assert.equal(E.thesisLevels(st3, t, { today: "2027-03-01" }).levels[0].state, "zona");
  // porcentaje de compra positivo o venta ≤ 0: se ignoran
  assert.equal(E.thesisLevels(st, { assetId: "BRKB", levels: { buy: [{ mode: "rel", pct: 10, ref: REF }], sell: [{ mode: "rel", rate: 0, ref: REF }] } }, {}).levels.length, 0);
});

test("Índice propio del activo, punto de partida y recorrido para el gráfico", () => {
  const st = relState(); st.assets.BRKB.benchmark = "SMH";
  const ref = E.levelRef(st, "BRKB", "2026-09-01");
  assert.deepEqual(ref, { date: "2026-09-01", p: 500, m: 300, sym: "SMH" });
  const r = E.thesisLevels(st, sellRel(10, ref), { today: "2027-09-01", minRel: 0.15 });
  assert.equal(r.bench, "SMH"); close(r.levels[0].p, 500 * 1.5 * 1.15, 1e-9);   // SMH +50 %: el disparo sube con su índice
  close(r.rel.rel, 1.2096 / 1.5 - 1, 1e-9);
  // sin dato del índice: no hay disparo ni alerta
  const st2 = relState(); delete st2.px;
  const r2 = E.thesisLevels(st2, sellRel(10, REF), { today: "2027-09-01" }).levels[0];
  assert.equal(r2.p, null); assert.equal(r2.state, null);
  assert.equal(E.levelRef(st2, "BRKB", "2027-09-01"), null);
  // recorrido: una fecha por cada dato del índice desde el punto de partida
  const path = E.levelPath(relState(), "BRKB", { mode: "rel", rate: 25, ref: REF }, "sell", "2026-01-01", "2027-09-01", { minRel: 0.15 });
  assert.deepEqual(path.map((x) => x.date), ["2026-09-01", "2027-03-01", "2027-09-01"]);
  close(path[0].p, 575, 1e-9); close(path[2].p, 500 * 1.08 * Math.pow(1.25, 365 / 365.25), 1e-9);
  // precio fijo: línea recta
  assert.deepEqual(E.levelPath(relState(), "BRKB", { p: 560 }, "sell", "2026-01-01", "2027-01-01"), [{ date: "2026-01-01", p: 560 }, { date: "2027-01-01", p: 560 }]);
});

test("Punto de partida: la fecha manda y los precios se releen de las series (un split no es una caída)", () => {
  const st = relState();
  // split 2×1 del activo después de fijar el nivel: la serie ajustada divide toda la historia por 2
  Object.keys(st.origin.BRKB.series).forEach((d) => { st.origin.BRKB.series[d] = { p: st.origin.BRKB.series[d].p / 2 }; });
  const r = E.thesisLevels(st, sellRel(25, REF), { today: "2027-09-01" });   // REF guardado con p: 500 (sin ajustar)
  close(r.levels[0].p, 250 * 1.08 * Math.pow(1.25, 365 / 365.25), 1e-9);     // usa 250 (ajustado), no 500
  close(r.rel.rel, 0.12, 1e-9);                                               // el movimiento contra el mercado no cambia
  // sin punto de partida guardado: se usa la fecha de la tesis
  const r2 = E.thesisLevels(relState(), { assetId: "BRKB", date: "2026-09-01", levels: { buy: [{ mode: "rel", pct: -20 }] } }, { today: "2027-03-01" });
  close(r2.levels[0].p, 500 * 0.9 * 0.8, 1e-9);
  // la línea del gráfico también usa el punto resuelto
  const path = E.levelPath(relState(), "BRKB", { mode: "rel", pct: -20 }, "buy", "2026-01-01", "2027-03-01", { thesisDate: "2026-09-01" });
  close(path[path.length - 1].p, 360, 1e-9);
});

test("Mínimo propio por nivel de venta: reemplaza al general (mayor o menor); sin él manda el general", () => {
  const st = relState();
  const lv = (extra) => ({ assetId: "BRKB", levels: { sell: [Object.assign({ mode: "rel", rate: 15, kind: "venta", ref: REF }, extra)] } });
  // 6 meses (181 días) con S&P −10 %: el ritmo de 15 % anual da 1,15^0,4955 ≈ 1,0717
  const yrs = 181 / 365.25, pace = Math.pow(1.15, yrs);
  // propio 15 % > general 5 %: manda el propio desde el primer día
  let r = E.thesisLevels(st, lv({ min: 15 }), { today: "2027-03-01", minRel: 0.05 }).levels[0];
  close(r.p, 500 * 0.9 * 1.15, 1e-9); assert.equal(r.min, 0.15); assert.equal(r.minOwn, true);
  // propio 2 % < general 15 %: también reemplaza (manda el ritmo, que es mayor que 2 %)
  r = E.thesisLevels(st, lv({ min: 2 }), { today: "2027-03-01", minRel: 0.15 }).levels[0];
  close(r.p, 500 * 0.9 * pace, 1e-9); assert.equal(r.min, 0.02);
  // propio 0 %: válido (no es "vacío")
  assert.equal(E.thesisLevels(st, lv({ min: 0 }), { today: "2027-03-01", minRel: 0.15 }).levels[0].min, 0);
  // sin mínimo, vacío o fuera de rango: usa el general
  for (const extra of [{}, { min: "" }, { min: null }, { min: 150 }, { min: -3 }]) {
    r = E.thesisLevels(st, lv(extra), { today: "2027-03-01", minRel: 0.05 }).levels[0];
    close(r.p, 500 * 0.9 * pace, 1e-9); assert.equal(r.min, 0.05); assert.equal(r.minOwn, false);
  }
  // mínimo como texto con número: se acepta
  assert.equal(E.thesisLevels(st, lv({ min: "15" }), { today: "2027-03-01" }).levels[0].min, 0.15);
  // la compra no tiene mínimo
  assert.equal(E.thesisLevels(st, { assetId: "BRKB", levels: { buy: [{ mode: "rel", pct: -20, ref: REF, min: 30 }] } }, { today: "2027-03-01" }).levels[0].min, undefined);
  // la línea del gráfico usa el mismo disparo
  const path = E.levelPath(relState(), "BRKB", { mode: "rel", rate: 15, ref: REF, min: 15 }, "sell", "2026-01-01", "2027-03-01", { minRel: 0.05 });
  close(path[0].p, 500 * 1.15, 1e-9); close(path[path.length - 1].p, 500 * 0.9 * 1.15, 1e-9);
  // y las alertas también
  const st2 = relState(); st2.origin.BRKB.series["2027-03-01"] = { p: 500 };
  const al = E.thesisAlerts(st2, { t: Object.assign({ status: "vigente" }, lv({ min: 15 })) }, { today: "2027-03-01", minRel: 0.05 });
  assert.equal(al.length, 1); assert.equal(al[0].state, "cerca"); close(al[0].gap, (517.5 - 500) / 500, 1e-9);   // disparo 517,5
  const al2 = E.thesisAlerts(st2, { t: Object.assign({ status: "vigente" }, lv({})) }, { today: "2027-03-01", minRel: 0.05 });
  assert.equal(al2[0].state, "superado");                       // con el general (5 %) el disparo es 482,3
});
