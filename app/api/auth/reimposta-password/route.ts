import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { resetAccountId, validReset } from "@/lib/employee-reset";
import { FORMER_EMPLOYEE_STATUS } from "@/lib/former-employee";
import { mobileLoginAllowed } from "@/lib/mobile-login-limit";

export async function POST(request: Request) {
  const invalid = () => Response.json({ error: "Link scaduto, non valido o già usato. Richiedine uno nuovo." }, { status: 400 });
  const body = await request.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : "";
  const id = resetAccountId(token);
  if (!id) return invalid();
  const where = { id, active: true, employee_status: { not: FORMER_EMPLOYEE_STATUS } };
  const account = await prisma.user.findFirst({ where, select: { id: true, email: true, password_hash: true } });
  if (!account || !validReset(account, token)) return invalid();
  const next = body.next;
  if (typeof next !== "string" || [...next].length < 8 || Buffer.byteLength(next) > 72) {
    return Response.json({ error: "Usa almeno 8 caratteri e al massimo 72 byte." }, { status: 400 });
  }
  if (!mobileLoginAllowed("reset:" + id)) return Response.json({ error: "Troppi tentativi. Riprova tra 15 minuti." }, { status: 429 });
  const hash = await bcrypt.hash(next, 12);
  const changed = await prisma.$transaction(async tx => {
    if (!validReset(account, token)) return false;
    const result = await tx.user.updateMany({
      where: { ...where, email: account.email, password_hash: account.password_hash },
      data: { password_hash: hash, must_change_password: false },
    });
    if (!result.count) return false;
    await tx.mobileSession.updateMany({ where: { user_id: id, revoked_at: null }, data: { revoked_at: new Date() } });
    return true;
  });
  return changed ? Response.json({ success: true }) : invalid();
}
