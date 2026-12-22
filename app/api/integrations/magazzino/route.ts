import { createHmac, createPublicKey, verify } from "node:crypto";
import bcrypt from "bcryptjs";
import { pinLookup, isPinValidForUser } from "@/lib/pin";
import { prisma } from "@/lib/prisma";
import { FORMER_EMPLOYEE_STATUS } from "@/lib/former-employee";
import {
  mobileLoginAllowed,
  clearMobileLoginAttempts,
} from "@/lib/mobile-login-limit";

export const runtime = "nodejs";
function reply(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: Request) {
  const key = createPublicKey({
    type: "spki",
    format: "der",
    key: Buffer.from(
      "MCowBQYDK2VwAyEA3IRHMZXwNvMAq6RyK5HgvPVs8MjtStEizuXetCfRBxI=",
      "base64",
    ),
  });
  const signature = request.headers.get("x-staff-signature") ?? "";
  if (
    signature.length !== 88 ||
    Number(request.headers.get("content-length")) > 1024
  )
    return reply({}, 403);
  const raw = await request.text();
  if (
    raw.length > 1024 ||
    !verify(null, Buffer.from(raw), key, Buffer.from(signature, "base64"))
  )
    return reply({}, 403);
  const input = JSON.parse(raw);
  if (
    input.aud !== "magazzino-sync-v1" ||
    !Number.isSafeInteger(input.time) ||
    Math.abs(Date.now() - input.time) > 30000
  )
    return reply({}, 403);
  const start = new Date("2026-12-22T16:23:25Z");
  const active = { active: true, employee_status: { not: FORMER_EMPLOYEE_STATUS } };
  const where = { ...active, created_at: { gte: start } };
  try {
    // Older clients must only receive new hires to avoid creating duplicate accounts.
    if (input?.op === "directory") {
      const rows = await prisma.user.findMany({
        where: active,
        select: { id: true, name: true, photo_url: true, created_at: true, pin_hash: true, pin_lookup: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      });
      return reply({ people: rows.map(({id, name, photo_url, created_at, pin_hash, pin_lookup}) => ({
        id, name, photo_url, manual: created_at < start, hasPin: !!(pin_hash || pin_lookup),
      })) });
    }
    if (input?.op === "list") {
      const people = await prisma.user.findMany({
        where,
        select: { id: true, name: true, photo_url: true },
        orderBy: [{ created_at: "asc" }, { id: "asc" }],
      });
      return reply({ people });
    }
    if (input.op === "capabilities") return reply({identify:true});
    if (input.op === "identify") {
      if (typeof input.pin !== "string" || !/^\d{4,6}$/.test(input.pin)) return reply({},400);
      const candidates = await prisma.user.findMany({
        where: {...active, OR:[{pin_lookup:pinLookup(input.pin)}, {pin_lookup:null, pin_hash:{not:null}}]},
        select:{id:true,pin_hash:true,pin_lookup:true},
      });
      const ids:string[]=[];
      for (const candidate of candidates) {
        if (candidate.pin_hash && await bcrypt.compare(input.pin,candidate.pin_hash)) ids.push(candidate.id);
      }
      return reply({ids});
    }
    const tablet = input.op === "tablet";
    const checking = !tablet || input.pin !== undefined;
    if (
      (!tablet && input.op !== "verify") ||
      typeof input.id !== "string" || !input.id || input.id.length > 128 ||
      (tablet && (typeof input.scope !== "string" || !/^[a-f0-9]{48}$/.test(input.scope))) ||
      (checking && (typeof input.pin !== "string" || !/^\d{4,6}$/.test(input.pin)))
    ) return reply({}, 400);
    const k = "warehouse:" + input.id;
    if (checking && !mobileLoginAllowed(k)) return reply({}, 429);
    const person = await prisma.user.findFirst({
      where: { ...active, id: input.id },
      select: { pin_hash: true, pin_lookup: true },
    });
    if (!person?.pin_hash && !person?.pin_lookup) return reply({ok:false});
    const ok = !checking || await isPinValidForUser(input.id, input.pin, person.pin_hash, person.pin_lookup);
    if (ok && checking) clearMobileLoginAttempts(k);
    if (tablet && ok) {
      const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
      if (!secret) return reply({}, 503);
      const tag = createHmac("sha256",secret)
        .update(JSON.stringify(["warehouse-tablet-v1",input.id,input.scope,person.pin_hash ?? person.pin_lookup]))
        .digest("hex");
      return reply({tag, verified:checking, validator:"attendance"});
    }
    return reply({ ok });
  } catch {
    return reply({}, 503);
  }
}
