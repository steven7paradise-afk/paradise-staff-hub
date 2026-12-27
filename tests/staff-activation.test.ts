import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { activationVerifier, inviteEmployee, inviteDigest, validInvite, verifyFirstPassword } from "../lib/staff-activation";

test("gli inviti personali scadono dopo 48 ore e sono legati all'indirizzo", () => {
  const now = Date.now();
  const email = "test@example.invalid";
  const {token, digest} = inviteEmployee(email, now);
  assert.notEqual(inviteEmployee(email, now).digest, digest);
  assert.ok(validInvite(token, now));
  assert.ok(!validInvite(token, now + 48*3600000));
  assert.ok(!validInvite(token + "x", now));
  assert.equal(inviteDigest(email, token), digest);
  assert.notEqual(inviteDigest("wrong@example.invalid", token), digest);
  assert.ok(!bcrypt.compareSync(token, digest));
});

test("l’attivazione richiede la password iniziale e una nuova diversa", async () => {
  const initial = "example-test-only";
  const hash = await bcrypt.hash(initial, 12);
  assert.equal(activationVerifier(Buffer.from(hash).toString("base64url")),hash);
  assert.equal(activationVerifier("abc"), null);
  assert.ok(await verifyFirstPassword(initial,"example-password-2",hash));
  assert.ok(!await verifyFirstPassword("wrong","example-password-2",hash));
  assert.ok(!await verifyFirstPassword(initial,initial,hash));
  assert.ok(!await verifyFirstPassword(initial,"short",hash));
});
