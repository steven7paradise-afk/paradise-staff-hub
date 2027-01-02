import test from "node:test";
import assert from "node:assert/strict";
import { glowUpLabel } from "../lib/glow-up";

test("agenda promo follows visible notes and grouped services", () => {
  const visit = [{ id: "1" }, { id: "2", paradiseNote: "🟢 Pagato tutto · ✨ The Last Glow Up" }];
  assert.equal(glowUpLabel(visit, {}), "Pagato tutto");
  assert.equal(glowUpLabel(visit, { "2": "🟠 Saldo 300 € · ✨ The Last Glow Up · Caparra pagata 50 €" }), "300 €");
  assert.equal(glowUpLabel(visit, { "2": "" }), null);
  assert.equal(glowUpLabel(visit, { "2": "Pagato tutto" }), null);
  assert.equal(glowUpLabel([{ ...visit[1], isCanceled: true }], {}), null);
  assert.equal(glowUpLabel(visit, { "2": "The Last Glow Up" }), "Promo");
});
