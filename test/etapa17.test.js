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
