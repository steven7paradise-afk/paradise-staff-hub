import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";

const lifetime = 48 * 60 * 60 * 1000;

export function activationVerifier(value = process.env.STAFF_ACTIVATION_VERIFIER) {
  const hash = Buffer.from(value ?? "", "base64url").toString();
  return /^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/.test(hash) ? hash : null;
}

// A pending account has no usable password. Its one-time proof is bound to the
// employee email and the expiry included in the random invitation.
export function inviteDigest(email: string, token: string) {
  return "invite:" + createHash("sha256").update(JSON.stringify([email, token])).digest("hex");
}

export function inviteEmployee(email: string, now = Date.now()) {
  const token = (now + lifetime) + "." + randomBytes(32).toString("base64url");
  return { token, digest: inviteDigest(email, token) };
}

export function validInvite(token: string, now = Date.now()) {
  if (!/^\d{13}\.[\w-]{43}$/.test(token)) return false;
  const remaining = Number(token.slice(0, 13)) - now;
  return remaining > 0 && remaining <= lifetime;
}

export async function verifyFirstPassword(password: string, next: string, verifier: string) {
  return next.length >= 8 && Buffer.byteLength(next) <= 72 && next !== password &&
    password.length > 0 && Buffer.byteLength(password) <= 72 && await bcrypt.compare(password, verifier);
}
