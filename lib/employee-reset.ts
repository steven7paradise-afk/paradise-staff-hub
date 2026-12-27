import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

type Account = { id: string; email: string; password_hash: string };
const ttl = 30 * 60_000;

function signature(account: Account, body: string) {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("Missing auth secret");
  return createHmac("sha256", secret)
    .update(JSON.stringify(["staff-reset-v1", body, account.id, account.email, account.password_hash]))
    .digest("base64url");
}

export function resetToken(account: Account, now = Date.now()) {
  const body = [account.id, now + ttl, randomBytes(24).toString("base64url")].join(".");
  return body + "." + signature(account, body);
}

export function resetAccountId(token: string, now = Date.now()) {
  if (!/^[\w-]{1,128}\.\d{13}\.[\w-]{32}\.[\w-]{43}$/.test(token)) return null;
  const [id, expires] = token.split(".");
  const remaining = Number(expires) - now;
  return remaining > 0 && remaining <= ttl ? id : null;
}

export function validReset(account: Account, token: string, now = Date.now()) {
  if (resetAccountId(token, now) !== account.id) return false;
  const body = token.slice(0, -44);
  return timingSafeEqual(Buffer.from(signature(account, body)), Buffer.from(token.slice(-43)));
}

export function resetMessage(account: Account) {
  const url = "https://www.staff-paradise.tech/reimposta-password#" + resetToken(account);
  return {
    to: account.email,
    subject: "Reimposta la password di My Paradise",
    html: `<div style="font-family:Arial,sans-serif;color:#291c25;max-width:520px;margin:auto;padding:28px">
      <strong>Paradise Staff Hub</strong><h1>Reimposta la password</h1>
      <p>Apri il link sul tuo iPhone per scegliere una nuova password in My Paradise. Puoi farlo anche dal browser.</p>
      <p><a href="${url}" style="display:inline-block;background:#f6bed9;color:#291c25;padding:16px 24px;border-radius:20px;text-decoration:none;font-weight:bold">Reimposta password</a></p>
      <p>Il link è personale e vale 30 minuti. Dopo il cambio password non potrai più usarlo.</p>
      <p>Se non hai richiesto il cambio, ignora questa email e avvisa la direzione.</p></div>`,
  };
}
