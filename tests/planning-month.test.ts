import assert from "node:assert/strict";
import test from "node:test";
import { planningMonthWindow, schedulePeriod } from "../lib/schedule-visibility";

const december = new Date("2026-12-27T12:00Z");

test("da dicembre si apre gennaio con tutti e soli i giorni del mese", () => {
  const period = schedulePeriod(planningMonthWindow(undefined, december), 1);
  assert.equal(period, "2027-01");
  const january = planningMonthWindow(period, december);
  assert.equal(january.start.toISOString(), "2027-01-01T00:00:00.000Z");
  assert.equal(january.end.toISOString(), "2027-02-01T00:00:00.000Z");
  assert.equal(schedulePeriod(january, -1), "2026-12");
});

test("rispetta la pubblicazione del mese successivo e limita i link diretti dei dipendenti", () => {
  assert.equal(schedulePeriod(planningMonthWindow("2027-01", december, true)), "2027-01");
  assert.equal(schedulePeriod(planningMonthWindow("2027-01", december, false)), "2026-12");
  assert.equal(schedulePeriod(planningMonthWindow("2027-02", december, true)), "2026-12");
  assert.equal(schedulePeriod(planningMonthWindow("2027-02", december)), "2027-02");
});

test("il mese predefinito segue la mezzanotte italiana anche al cambio di anno", () => {
  const midnight = new Date("2027-12-31T23:00Z");
  assert.equal(schedulePeriod(planningMonthWindow(undefined, midnight)), "2028-01");
  assert.equal(schedulePeriod(planningMonthWindow("2027-13", midnight)), "2028-01");
  assert.equal(planningMonthWindow("2028-02", midnight).end.toISOString(), "2028-03-01T00:00:00.000Z");
});
