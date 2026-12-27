import test from "node:test";
import assert from "node:assert/strict";
import { sendEmail, sendStaffInvite } from "../lib/email";

test("la chiave Brevo degli inviti resta isolata dalle altre email", async t => {
  const env = process.env;
  t.after(() => { process.env = env; });
  process.env = { ...env, EMAIL_PROVIDER: "", EMAIL_API_KEY: "", STAFF_INVITE_BREVO_KEY: "test", STAFF_INVITE_FROM: "Staff <staff@example.invalid>" };
  const payload = { to: "new@example.invalid", subject: "Attiva", html: "Invito" };
  const calls = t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, "https://api.brevo.com/v3/smtp/email");
    assert.equal(new Headers(options.headers).get("api-key"), "test");
    const body = JSON.parse(String(options.body));
    assert.deepEqual(body.to, [{ email: payload.to }]);
    assert.equal(body.sender.email, "staff@example.invalid");
    return new Response("{}", {status: 201});
  });
  assert.equal((await sendEmail(payload)).skipped, true);
  assert.equal((await sendStaffInvite(payload)).skipped, false);
  assert.equal(calls.mock.callCount(), 1);
  calls.mock.mockImplementation(async () => new Response(null, {status: 401}));
  await assert.rejects(sendStaffInvite(payload), /401/);
  delete process.env.STAFF_INVITE_BREVO_KEY;
  assert.equal((await sendStaffInvite(payload)).skipped, true);
});
