import test from "node:test";
import assert from "node:assert/strict";
import { glowUpLabel, repubblicaGlowUp } from "../lib/glow-up";

test("agenda promo follows visible notes and grouped services", () => {
  const visit = [{ id: "1" }, { id: "2", paradiseNote: "🟢 Pagato tutto · ✨ The Last Glow Up" }];
  assert.equal(glowUpLabel(visit, {}), "Pagato tutto");
  assert.equal(glowUpLabel(visit, { "2": "🟠 Saldo 300 € · ✨ The Last Glow Up · Caparra pagata 50 €" }), "300 €");
  assert.equal(glowUpLabel(visit, { "2": "" }), null);
  assert.equal(glowUpLabel(visit, { "2": "Pagato tutto" }), null);
  assert.equal(glowUpLabel([{ ...visit[1], isCanceled: true }], {}), null);
  assert.equal(glowUpLabel(visit, { "2": "The Last Glow Up" }), "Promo");
});

test("Repubblica PIN badge includes the short order number and no private text", () => {
  assert.deepEqual(repubblicaGlowUp("🟠 Saldo 330 € · ✨ The Last Glow Up · riservato", "#12345"),
    { label: "330 €", code: "#12345" });
  assert.deepEqual(repubblicaGlowUp("🟢 Pagato tutto · ✨ The Last Glow Up", "12345"),
    { label: "Pagato tutto", code: "#12345" });
  assert.equal(repubblicaGlowUp("Nota su The Last Glow Up", "#12345"), null);
  assert.equal(repubblicaGlowUp("🟢 Pagato tutto · ✨ The Last Glow Up", "1234567890123")?.code, null);
});

test("every agenda profile sees the promo with private office notes hidden", () => {
  for (const [prefix, label] of [["🟠 Saldo 330 €", "330 €"], ["🟢 Pagato tutto", "Pagato tutto"]]) {
    const text = prefix + " · ✨ The Last Glow Up · riservato";
    const glowUp = repubblicaGlowUp(text, "#12345");
    const booking = { id: "1", glowUp, paradiseNote: null };
    assert.equal(glowUpLabel([booking], { "1": "" }), label);
    assert.equal(glowUpLabel([{ ...booking, paradiseNote: text }], {}), label);
    assert.equal(glowUpLabel([{ ...booking, isCanceled: true }], {}), null);
    assert.equal(glowUpLabel([{ ...booking, paradiseNote: text }], { "1": "Altra nota" }), null);
    assert.equal(JSON.stringify(glowUp).includes("riservato"), false);
  }
});
