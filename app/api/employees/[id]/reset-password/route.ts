import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canEditForUser } from "@/lib/roles";
import { FORMER_EMPLOYEE_STATUS } from "@/lib/former-employee";
import { sendStaffInvite } from "@/lib/email";
import { resetMessage } from "@/lib/employee-reset";
import { mobileLoginAllowed } from "@/lib/mobile-login-limit";

export async function POST(request: Request, context: { params: Promise<{id: string}> }) {
  const error = (error: string, status: number) => Response.json({ error }, { status });
  const session = await auth();
  if (!session?.user?.id || request.headers.get("x-staff-action") !== "reset-password") return error("Accesso negato.", 403);
  const admin = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, active: true, role: true, mansione: true, employee_status: true },
  });
  if (!admin?.active || admin.employee_status === FORMER_EMPLOYEE_STATUS ||
      !["ZERO", "SUPER_ADMIN", "ADMIN"].includes(admin.role) || !await canEditForUser(prisma, "/staff", admin)) {
    return error("Accesso negato.", 403);
  }
  const { id } = await context.params;
  const account = await prisma.user.findFirst({
    where: { id, active: true, employee_status: { not: FORMER_EMPLOYEE_STATUS },
      role: { notIn: admin.role === "ZERO" ? ["ZERO"] : ["ZERO", "SUPER_ADMIN"] } },
    select: { id: true, email: true, password_hash: true },
  });
  if (!account) return error("Account non disponibile.", 404);
  if (account.password_hash.startsWith("invite:")) return error("Primo accesso da completare con l’invito personale.", 409);
  const body = await request.json().catch(() => null);
  if (!account.email || account.email !== body?.email) return error("Verifica l’email salvata e aggiorna la scheda.", 409);
  if (!mobileLoginAllowed("reset-mail:" + id)) return error("Troppi invii. Riprova tra 15 minuti.", 429);
  try {
    const result = await sendStaffInvite(resetMessage(account));
    if (result.skipped) return error("Servizio email non configurato. Nessuna email inviata.", 503);
    return Response.json({ success: true });
  } catch {
    return error("Invio non riuscito. Verifica il servizio email.", 502);
  }
}
