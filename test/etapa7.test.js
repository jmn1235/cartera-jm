// Etapa 7: programación del Actualizador (hora de Buenos Aires, UTC−3).
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../src/engine.js");
const D = (s) => new Date(s);

test("Cron por frecuencia y validación", () => {
  assert.equal(E.schedCron({ mode: "weekdays", time: "18:25" }), "CRON_TZ=America/Argentina/Buenos_Aires 25 18 * * 1-5");
  assert.equal(E.schedCron({ mode: "daily", time: "9:05" }), "CRON_TZ=America/Argentina/Buenos_Aires 5 9 * * *");
  assert.equal(E.schedCron({ mode: "weekly", time: "08:00", dow: 7 }), "CRON_TZ=America/Argentina/Buenos_Aires 0 8 * * 0"); // domingo = 0
  assert.equal(E.schedCron({ mode: "weekly", time: "08:00", dow: 5 }), "CRON_TZ=America/Argentina/Buenos_Aires 0 8 * * 5");
  assert.equal(E.schedCron({ mode: "off", time: "18:25" }), null);
  assert.match(E.schedValid({ mode: "daily", time: "25:00" }), /hora/);
  assert.match(E.schedValid({ mode: "weekly", time: "10:00" }), /día/);
  assert.equal(E.schedValid({ mode: "off" }), null);
});

test("Próxima y anterior corrida: días hábiles, desde el domingo 11/10/2026 15:25 en Buenos Aires", () => {
  const now = D("2026-10-11T18:25:00Z"); // domingo 15:25 ART
  const s = { mode: "weekdays", time: "18:25" };
  assert.equal(E.schedNext(s, now).toISOString(), "2026-10-12T21:25:00.000Z"); // lunes 18:25 ART
  assert.equal(E.schedPrev(s, now).toISOString(), "2026-10-09T21:25:00.000Z"); // viernes
  const w = { mode: "weekly", time: "10:00", dow: 3 };
  assert.equal(E.schedNext(w, now).toISOString(), "2026-10-14T13:00:00.000Z"); // miércoles 10:00 ART
  const d = { mode: "daily", time: "23:30" };
  assert.equal(E.schedNext(d, now).toISOString(), "2026-10-12T02:30:00.000Z"); // hoy 23:30 ART = 02:30 UTC del lunes
  assert.equal(E.schedOccurrences(s, D("2026-10-05T00:00:00Z"), D("2026-10-12T00:00:00Z")).length, 5);
});

test("Corrida programada sin registro", () => {
  const s = { mode: "weekdays", time: "18:25" }, now = D("2026-10-13T12:00:00Z"); // martes 9:00; la última fue el lunes 12 21:25Z
  assert.equal(E.schedMissed(s, [], now).at.toISOString(), "2026-10-12T21:25:00.000Z");
  assert.equal(E.schedMissed(s, [{ type: "prices", requestedAt: "2026-10-12T21:26:10Z", status: "done" }], now), null); // armó su pedido
  assert.equal(E.schedMissed(s, [{ type: "prices", requestedAt: "2026-10-12T20:00:00Z", finishedAt: "2026-10-12T20:06:00Z", status: "done" }], now), null); // no hacía falta
  assert.ok(E.schedMissed(s, [{ type: "prices", requestedAt: "2026-10-12T15:00:00Z", finishedAt: "2026-10-12T15:06:00Z", status: "done" }], now)); // hace más de 3 h: debía correr
  assert.equal(E.schedMissed(s, [], now, "2026-10-13T00:00:00Z"), null); // programada después de esa corrida
  assert.equal(E.schedMissed({ mode: "off" }, [], now), null);
});
