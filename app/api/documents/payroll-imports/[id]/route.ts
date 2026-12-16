import { auth } from "@/lib/auth";
import { discardPayrollImport, payrollActor, PayrollImportError, payrollImportResponse, payrollPreview, requirePayrollOrigin } from "@/lib/payroll-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user?.id) return payrollImportResponse({ error: "Non autorizzato." }, 401);
    const actorId = await payrollActor(session.user.id, session.user.role);
    return payrollImportResponse(await payrollPreview((await params).id, actorId));
  } catch (error) {
    return payrollImportResponse({ error: error instanceof PayrollImportError ? error.message : "Revisione non disponibile. Riprova." }, error instanceof PayrollImportError ? error.status : 503);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requirePayrollOrigin(request);
    const session = await auth();
    if (!session?.user?.id) return payrollImportResponse({ error: "Non autorizzato." }, 401);
    const actorId = await payrollActor(session.user.id, session.user.role);
    await discardPayrollImport((await params).id, actorId);
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return payrollImportResponse({ error: error instanceof PayrollImportError ? error.message : "Impossibile chiudere la revisione. Riprova." }, error instanceof PayrollImportError ? error.status : 503);
  }
}
