import { auth } from "@/lib/auth";
import { payrollActor, PayrollImportError, payrollImportResponse, readPayrollImport } from "@/lib/payroll-import";
import { downloadPayrollPrivatePdf } from "@/lib/payroll-private-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user?.id) return payrollImportResponse({ error: "Non autorizzato." }, 401);
    const actorId = await payrollActor(session.user.id, session.user.role);
    const draft = await readPayrollImport((await params).id, actorId);
    if (!draft.sourceId) return payrollImportResponse({ error: "Anteprima non più disponibile." }, 410);
    return new Response(Buffer.from(await downloadPayrollPrivatePdf(draft.sourceId)), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": "inline; filename=cedolini-revisione.pdf", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "frame-ancestors 'self'" },
    });
  } catch (error) {
    return payrollImportResponse({ error: error instanceof PayrollImportError ? error.message : "Anteprima non disponibile. Riprova." }, error instanceof PayrollImportError ? error.status : 503);
  }
}
