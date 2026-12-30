import test from "node:test";
import assert from "node:assert/strict";
import { serviceStartError } from "../lib/appointment-status-access";

const now = new Date("2026-12-30T15:00:00Z");
const visit = { scheduledAt: now, eligibleLocationIds: ["salon"], workers: [] };
const admin = { id: "operator", role: "ADMIN" };

test("admin dashboard and verified PIN can start today's service without an attendance record", async () => {
  for (const role of ["ADMIN", "SUPER_ADMIN", "ZERO"]) {
    assert.equal(await serviceStartError({ ...admin, role }, visit, now), null);
    assert.equal(await serviceStartError({ ...admin, role, isPC: true, hasVerifiedPcArrivalSession: true }, visit, now), null);
  }
});
test("admin cannot override the day, a missing location or arrival-only mode", async () => {
  assert.match(await serviceStartError(admin, visit, new Date("2026-12-30T23:05:00Z")) || "", /oggi/);
  assert.match(await serviceStartError(admin, {...visit, eligibleLocationIds: []}, now) || "", /sede/);
  assert.match(await serviceStartError({...admin, arrivalOnly:true}, visit, now) || "", /arrivi/);
});
test("ordinary PC selection and reception do not grant an administrative exception", async () => {
  assert.match(await serviceStartError({...admin, isPC:true}, visit, now) || "", /assegnata/);
  assert.match(await serviceStartError({...admin, role:"DIPENDENTE", mansione:"Receptionist"}, visit, now) || "", /assegnata/);
});
