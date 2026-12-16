import { after } from "next/server";
import type { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { deliverExistingNotification } from "@/lib/notifications";
import { payrollActor, PayrollImportError, payrollImportResponse, requirePayrollOrigin, runPayrollPublication, startPayrollPublication } from "@/lib/payroll-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function boundedReview(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new PayrollImportError("Controlla gli abbinamenti prima della consegna.");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { void reader.cancel().catch(() => {}); reject(new PayrollImportError("Richiesta interrotta. Riprova.", 408)); }, 30_000);
  });
  const parts: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await Promise.race([reader.read(), deadline]);
      if (done) break;
      length += value.byteLength;
      if (length > 32_768) { void reader.cancel().catch(() => {}); throw new PayrollImportError("Riepilogo non valido.", 413); }
      parts.push(value);
    }
    return JSON.parse(Buffer.concat(parts).toString("utf8")) as { assignments?: unknown; confirmReviewed?: unknown };
  } catch (error) {
    if (error instanceof PayrollImportError) throw error;
    throw new PayrollImportError("Controlla gli abbinamenti prima della consegna.");
  } finally { clearTimeout(timer); reader.releaseLock(); }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requirePayrollOrigin(request);
    const session = await auth();
    if (!session?.user?.id) return payrollImportResponse({ error: "Non autorizzato." }, 401);
    const actorId = await payrollActor(session.user.id, session.user.role);
    const id = (await params).id;
    const body = await boundedReview(request);
    const publication = await startPayrollPublication(id, actorId, body?.assignments, body?.confirmReviewed);
    const notifications: Prisma.NotificationCreateManyInput[] = [];
    after(async () => {
      for (const notification of notifications) await deliverExistingNotification(notification).catch(() => {});
    });
    let cancelled = false;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (event: unknown) => {
          if (!cancelled) {
            try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); }
            catch { cancelled = true; }
          }
        };
        await runPayrollPublication(id, actorId, publication, emit, () => cancelled || request.signal.aborted, notification => notifications.push(notification));
        if (!cancelled) controller.close();
      },
      cancel() { cancelled = true; },
    });
    return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "private, no-store", "X-Accel-Buffering": "no", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    return payrollImportResponse({ error: error instanceof PayrollImportError ? error.message : "Consegna non avviata. Riprova." }, error instanceof PayrollImportError ? error.status : 503);
  }
}
