import test from "node:test";
import assert from "node:assert/strict";
import { AppointmentIdleSession, appointmentSessionRemainingSeconds } from "../lib/appointment-idle-session";

test("locks at five minutes without interaction", () => {
  const session = new AppointmentIdleSession(1000);
  assert.equal(session.expired(300999), false);
  assert.equal(session.expired(301000), true);
});
test("interaction renews for five minutes, checking/polling does not", () => {
  const session = new AppointmentIdleSession(0);
  assert.equal(session.interact(240000), true);
  assert.equal(session.expired(539999), false);
  assert.equal(session.expired(540000), true);
  assert.equal(session.interact(540000), false);
});
test("renewal preserves actual last interaction and rejects invalid ages", () => {
  assert.equal(appointmentSessionRemainingSeconds(0), 300);
  assert.equal(appointmentSessionRemainingSeconds(10000), 290);
  for (const age of [300000, 400000, -1, NaN, Infinity, undefined, "0"]) {
    assert.equal(appointmentSessionRemainingSeconds(age), 0);
  }
});
test("clock rollback does not reopen a session", () => {
  assert.equal(new AppointmentIdleSession(1000).interact(999), false);
});

test("passive consultation expires after one minute, real edits keep their full window", () => {
  const view = new AppointmentIdleSession(0, 60000);
  assert.equal(view.interact(60000, true), false);
  const session = new AppointmentIdleSession(0, 60000);
  assert.ok(session.interact(50000, true));
  assert.ok(session.interact(120000));
  assert.ok(session.interact(349999, true));
  assert.equal(session.expired(649998), false);
  assert.equal(session.expired(649999), true);
});

test("sharing activity and reloading do not reset inactivity or extend midnight", () => {
  const session = new AppointmentIdleSession(0, 60000);
  session.interact(20000, true);
  const other = new AppointmentIdleSession(90000, 60000, 180000);
  other.restore(session.snapshot(), 90000);
  assert.equal(other.expired(179999), false);
  assert.equal(other.expired(180000), true);
  const reload = new AppointmentIdleSession(330000, 60000);
  reload.restore(session.snapshot(), 330000);
  assert.equal(reload.interact(330000), false);
});
