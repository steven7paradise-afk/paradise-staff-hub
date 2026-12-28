import test from "node:test";
import assert from "node:assert/strict";
import { scheduleAgendaRefresh } from "../lib/agenda-idle-refresh";

test("agenda waits for scrolling and editing, then refreshes just once", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let editing = true;
  const page = Object.assign(new EventTarget(), { hidden: false, activeElement: { matches: () => editing } });
  let calls = 0;
  scheduleAgendaRefresh(() => calls++, page as unknown as Document);
  t.mock.timers.tick(1000);
  assert.equal(calls, 0);
  editing = false;
  page.dispatchEvent(new Event("focusout"));
  t.mock.timers.tick(700);
  page.dispatchEvent(new Event("scroll"));
  t.mock.timers.tick(500);
  assert.equal(calls, 0);
  t.mock.timers.tick(500);
  page.dispatchEvent(new Event("keydown"));
  t.mock.timers.tick(1000);
  assert.equal(calls, 1);
});

test("hidden agenda waits and superseded updates are cancelled", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = Object.assign(new EventTarget(), { hidden: true });
  const calls: string[] = [];
  const cancel = scheduleAgendaRefresh(() => calls.push("old"), page as unknown as Document);
  t.mock.timers.tick(1000);
  assert.equal(calls.length, 0);
  page.hidden = false;
  page.dispatchEvent(new Event("visibilitychange"));
  cancel();
  scheduleAgendaRefresh(() => calls.push("latest"), page as unknown as Document);
  t.mock.timers.tick(1000);
  assert.deepEqual(calls, ["latest"]);
});
