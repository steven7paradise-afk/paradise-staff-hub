import { verify, createPublicKey } from "node:crypto";
import { editMusic } from "@/lib/salon-music-store";
import { allowed, approved } from "@/lib/salon-music";
// Only the Paradise audio relay holds the signing key. Never send staff data to it.
const key = createPublicKey({
  type: "spki",
  format: "der",
  key: Buffer.from(
    "MCowBQYDK2VwAyEAAW6+aiJqnPtVb50voWCKTNt/CnYbEv4WK/6kF9rxquE=",
    "base64",
  ),
});
export async function POST(r: Request) {
  const sig = r.headers.get("x-audio-signature");
  if (
    !sig ||
    sig.length !== 88 ||
    Number(r.headers.get("content-length")) > 5000
  )
    return new Response(null, { status: 403 });
  const raw = await r.text();
  if (
    raw.length > 5000 ||
    !verify(null, Buffer.from(raw), key, Buffer.from(sig, "base64"))
  )
    return new Response(null, { status: 403 });
  const b = JSON.parse(raw);
  if (!Number.isSafeInteger(b.time) || Math.abs(Date.now() - b.time) > 10000)
    return new Response(null, { status: 400 });
  return editMusic(async (s) => {
    if ((s.seen ?? 0) >= b.time) return new Response(null, { status: 409 });
    s.seen = b.time;
    s.reading = b.reading;
    const c = s.command;
    if (c && c.claimed && b.result?.nonce === c.nonce) {
      s.result = { nonce: c.nonce, ok: b.result.ok === true };
      delete s.command;
    } else if (c && c.until < Date.now()) {
      s.result = { nonce: c.nonce, ok: false };
      delete s.command;
    } else if (
      c &&
      !c.claimed &&
      b.reading?.online &&
      allowed(approved(s.requests), c.action, c.id)
    ) {
      c.claimed = true;
      return Response.json({ command: c });
    }
    return Response.json({});
  });
}
