import test from "node:test";
import assert from "node:assert/strict";
import { cashPeriod, cashDayHref } from "../lib/cash-navigation";

test("Il giorno richiesto prevale sul primo del mese", () => {
  assert.equal(cashPeriod("2026-04-04", "2024-02", "2024-02-29").selectedDayKey, "2024-02-29");
  assert.equal(cashPeriod("2026-04-04", "2026-02", "2026-02-29").selectedDayKey, "2026-02-01");
  assert.equal(cashPeriod("2026-04-04", "2026-13", "2026-03-31").selectedDayKey, "2026-04-03");
});

test("Ieri attraversa il cambio di anno mantenendo i filtri", () => {
  const period = cashPeriod("2026-01-01");
  assert.equal(period.selectedDayKey, "2026-01-01");
  assert.equal(cashDayHref(period.yesterdayKey, "&movements=pending&vault=all"),
    "/cash?month=2025-12&day=2025-12-31&movements=pending&vault=all#dettaglio-giorno");
});
