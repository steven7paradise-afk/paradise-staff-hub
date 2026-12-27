import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { activationVerifier, inviteDigest, validInvite, verifyFirstPassword } from "@/lib/staff-activation";
import { mobileLoginAllowed } from "@/lib/mobile-login-limit";
import { FORMER_EMPLOYEE_STATUS } from "@/lib/former-employee";

export async function POST(request: Request) {
  const error = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
  const verifier = activationVerifier();
  if (!verifier) return error("Attivazione non disponibile. Contatta la direzione.", 503);
  const body = await request.json().catch(() => null);
  const token = String(body?.token ?? "");
  const email = String(body?.email ?? "").trim().toLowerCase();
  const invalid = () => error("Verifica email e invito. Il link può essere scaduto o già utilizzato.");
  if (!validInvite(token) || !email || email.length > 320) return invalid();
  const where = {
    email, active: true, must_change_password: true, password_hash: inviteDigest(email, token),
    employee_status: { not: FORMER_EMPLOYEE_STATUS },
  };
  const employee = await prisma.user.findFirst({ where, select: { id: true } });
  if (!employee) return invalid();
  if (!mobileLoginAllowed("activate:" + employee.id)) return error("Troppi tentativi. Riprova tra 15 minuti.", 429);
  const next = String(body?.next ?? "");
  if (!await verifyFirstPassword(String(body?.password ?? ""), next, verifier)) {
    return error("Verifica la password provvisoria e scegli una password diversa di almeno 8 caratteri.");
  }
  const hash = await bcrypt.hash(next, 12);
  if (!validInvite(token)) return invalid();
  const result = await prisma.user.updateMany({
    where: { ...where, id: employee.id },
    data: { password_hash: hash, must_change_password: false },
  });
  return result.count === 1 ? NextResponse.json({ success: true }) : invalid();
}
