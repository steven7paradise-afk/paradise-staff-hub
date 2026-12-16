import { auth } from "@/lib/auth";
import { after } from "next/server";
import { boundedPayrollForm, cleanExpiredPayrollSources, payrollActor, PayrollImportError, payrollImportResponse, preparePayrollImport, requirePayrollOrigin } from "@/lib/payroll-import";
import { PayrollPdfError } from "@/lib/payroll-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    requirePayrollOrigin(request);
    const session = await auth();
    if (!session?.user?.id) return payrollImportResponse({ error: "Non autorizzato." }, 401);
    const actorId = await payrollActor(session.user.id, session.user.role);
    const preview = await preparePayrollImport(actorId, await boundedPayrollForm(request));
    after(async () => { await cleanExpiredPayrollSources().catch(() => {}); });
    return payrollImportResponse(preview);
  } catch (error) {
    const known = error instanceof PayrollImportError || error instanceof PayrollPdfError;
    return payrollImportResponse({ error: known ? error.message : "Impossibile preparare la revisione. Verifica l’archivio privato e riprova." }, error instanceof PayrollImportError ? error.status : error instanceof PayrollPdfError ? 400 : 503);
  }
}
