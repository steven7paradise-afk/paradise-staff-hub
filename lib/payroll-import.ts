import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { analyzePayrollPdf, extractPayrollPdfPages, MAX_PDF_BYTES } from "./payroll-pdf";
import { uploadPayrollPrivatePdf, downloadPayrollPrivatePdf, trashPayrollPrivatePdf } from "./payroll-private-storage";
import type { PayrollImportAssignment, PayrollImportEvent, PayrollImportPage, PayrollImportPreview, PayrollImportWorker } from "./payroll-import-types";

const PREFIX = "payroll_pdf_import:";
const DRAFT_TTL = 60 * 60 * 1_000;
const LOCK_TTL = 10 * 60 * 1_000;
const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
type SavedResult = { userId: string; name: string; status: "saved" | "already_present"; documentId: string };
type Draft = {
  version: 1; ownerId: string; filename: string; month: number; year: number; salonId: string;
  sourceId: string | null; sourceDigest: string; pages: PayrollImportPage[]; expiresAt: string;
  completed: boolean; results: SavedResult[]; assignmentDigest?: string; lockToken?: string; lockedUntil?: number;
};

export class PayrollImportError extends Error {
  constructor(message: string, public readonly status = 400) { super(message); }
}

export function payrollImportResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

export function requirePayrollOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (origin === null) return;
  // Next can see the container's internal URL behind Coolify. Trust only the
  // public HTTPS origins, never a client-supplied Host or forwarded header.
  if (origin === "https://staff-paradise.tech" || origin === "https://www.staff-paradise.tech") return;
  if (process.env.NODE_ENV !== "production") {
    try {
      const local = new URL(request.url);
      if (["localhost", "127.0.0.1", "[::1]"].includes(local.hostname)
        && ["http:", "https:"].includes(local.protocol) && origin === local.origin) return;
    } catch { /* Invalid origins fail closed below. */ }
  }
  throw new PayrollImportError("Richiesta non autorizzata.", 403);
}

export async function boundedPayrollForm(request: Request) {
  const max = MAX_PDF_BYTES + 128 * 1024;
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data;")) throw new PayrollImportError("Seleziona un file PDF.");
  if (Number(request.headers.get("content-length")) > max) throw new PayrollImportError("Il PDF deve essere di massimo 15 MB.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new PayrollImportError("Seleziona un file PDF.");
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => { void reader.cancel().catch(() => {}); reject(new PayrollImportError("Caricamento interrotto. Riprova.", 408)); }, 30_000);
  });
  const read = async () => {
    let length = 0;
    const chunks: Uint8Array[] = [];
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > max) { void reader.cancel().catch(() => {}); throw new PayrollImportError("Il PDF deve essere di massimo 15 MB.", 413); }
        chunks.push(value);
      }
      return await new Response(Buffer.concat(chunks), { headers: { "Content-Type": request.headers.get("content-type")! } }).formData();
    } finally { reader.releaseLock(); }
  };
  try { return await Promise.race([read(), deadline]); }
  finally { clearTimeout(timeout); }
}

export async function payrollActor(userId: string, role: string) {
  if (!["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE"].includes(role)) throw new PayrollImportError("Non autorizzato.", 403);
  const actor = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, active: true } });
  if (!actor?.active || !["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE"].includes(actor.role)) throw new PayrollImportError("Non autorizzato.", 403);
  return actor.id;
}

function parseDraft(value: unknown): Draft {
  const draft = value as Draft;
  if (!draft || draft.version !== 1 || !Array.isArray(draft.pages) || !Array.isArray(draft.results)) throw new PayrollImportError("Caricamento non disponibile. Seleziona nuovamente il PDF.", 404);
  return draft;
}

function validId(id: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id)) throw new PayrollImportError("Caricamento non disponibile.", 404);
  return `${PREFIX}${id}`;
}

async function roster(month: number, year: number, salonId: string) {
  if (salonId && salonId !== "unassigned" && !await prisma.location.findUnique({ where: { id: salonId }, select: { id: true } })) {
    throw new PayrollImportError("Salone non disponibile. Selezionalo nuovamente.");
  }
  const [workers, documents] = await Promise.all([
    prisma.user.findMany({
      where: { role: { notIn: ["ZERO", "SUPER_ADMIN"] } },
      select: { id: true, name: true, active: true, fiscal_code: true, location: { select: { id: true, name: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.document.findMany({ where: { type: "BUSTA_PAGA", month, year }, select: { user_id: true } }),
  ]);
  const uploaded = new Set(documents.map(doc => doc.user_id));
  const selected: PayrollImportWorker[] = workers.filter(worker => !salonId || (salonId === "unassigned" ? !worker.location : worker.location?.id === salonId))
    .map(worker => ({ id: worker.id, name: worker.name, active: worker.active, location: worker.location, alreadyUploaded: uploaded.has(worker.id) }));
  return { all: workers, selected };
}

export async function readPayrollImport(id: string, actorId: string): Promise<Draft> {
  const record = await prisma.setting.findUnique({ where: { key: validId(id) }, select: { value: true } });
  if (!record) throw new PayrollImportError("Caricamento non disponibile. Seleziona nuovamente il PDF.", 404);
  const draft = parseDraft(record.value);
  if (draft.ownerId !== actorId) throw new PayrollImportError("Caricamento non disponibile.", 404);
  if (Date.parse(draft.expiresAt) <= Date.now() && !draft.completed) throw new PayrollImportError("La revisione è scaduta. Seleziona nuovamente il PDF.", 410);
  return draft;
}

export async function cleanExpiredPayrollSources() {
  const now = new Date().toISOString();
  const records = await prisma.$queryRaw<{ key: string; value: unknown }[]>`
    SELECT key, value FROM settings
    WHERE key LIKE 'payroll_pdf_import:%'
      AND value->>'sourceId' IS NOT NULL
      AND (value->>'completed' = 'true' OR value->>'expiresAt' <= ${now})
    ORDER BY key LIMIT 3
  `;
  for (const record of records) {
    const draft = parseDraft(record.value);
    if (!draft.sourceId || (draft.lockedUntil ?? 0) > Date.now() || (!draft.completed && Date.parse(draft.expiresAt) > Date.now())) continue;
    await discardPayrollImport(record.key.slice(PREFIX.length), draft.ownerId);
  }
}

export async function preparePayrollImport(actorId: string, data: FormData): Promise<PayrollImportPreview> {
  const file = data.get("file");
  const month = Number(data.get("month")), year = Number(data.get("year"));
  const salonId = String(data.get("salonId") ?? "");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".pdf") || !file.size || file.size > MAX_PDF_BYTES) throw new PayrollImportError("Seleziona un unico PDF di massimo 15 MB.");
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2020 || year > 2100) throw new PayrollImportError("Seleziona il mese e l’anno dei cedolini.");
  const { all, selected } = await roster(month, year, salonId);
  if (!selected.length) throw new PayrollImportError("Nessun lavoratore per il salone selezionato.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const analysis = await analyzePayrollPdf(bytes, all.map(worker => ({ id: worker.id, name: worker.name, fiscalCode: worker.fiscal_code })));
  const id = randomUUID();
  const source = await uploadPayrollPrivatePdf(bytes, `originale-${id}.pdf`);
  const draft: Draft = {
    version: 1, ownerId: actorId, filename: file.name.slice(0, 200), month, year, salonId,
    sourceId: source.id, sourceDigest: createHash("sha256").update(bytes).digest("hex"),
    pages: analysis.pages, expiresAt: new Date(Date.now() + DRAFT_TTL).toISOString(), completed: false, results: [],
  };
  try {
    await prisma.setting.create({ data: { key: `${PREFIX}${id}`, value: draft as unknown as Prisma.InputJsonValue } });
  } catch {
    await trashPayrollPrivatePdf(source.id).catch(() => {});
    throw new PayrollImportError("Impossibile preparare la revisione. Riprova.", 503);
  }
  return publicPreview(id, draft, selected);
}

function publicPreview(id: string, draft: Draft, workers: PayrollImportWorker[]): PayrollImportPreview {
  const eligible = new Set(workers.map(worker => worker.id));
  return {
    id, filename: draft.filename, month: draft.month, year: draft.year, salonId: draft.salonId,
    pageCount: draft.pages.length, pages: draft.pages.map(page => page.userId && !eligible.has(page.userId) ? { page: page.page, userId: null, match: "unmatched" } : page),
    workers, expiresAt: draft.expiresAt, completed: draft.completed,
  };
}

export async function payrollPreview(id: string, actorId: string) {
  const draft = await readPayrollImport(id, actorId);
  const { selected } = await roster(draft.month, draft.year, draft.salonId);
  return publicPreview(id, draft, selected);
}

export function payrollAssignmentGroups(assignments: unknown, draft: Pick<Draft, "pages">, eligibleIds: string[]) {
  if (!Array.isArray(assignments) || assignments.length !== draft.pages.length) throw new PayrollImportError("Assegna o escludi esplicitamente tutte le pagine.");
  const eligible = new Set(eligibleIds), seen = new Set<number>();
  const groups = new Map<string, number[]>();
  const normalized: PayrollImportAssignment[] = [];
  for (const value of assignments) {
    const item = value as PayrollImportAssignment;
    if (!item || !Number.isInteger(item.page) || item.page < 1 || item.page > draft.pages.length || seen.has(item.page) || (item.userId !== null && (typeof item.userId !== "string" || !eligible.has(item.userId)))) throw new PayrollImportError("Controlla pagine e destinatari prima della consegna.");
    seen.add(item.page);
    const detected = draft.pages.find(page => page.page === item.page);
    if (item.userId && detected?.match === "fiscal_code" && detected.userId && detected.userId !== item.userId) throw new PayrollImportError(`La pagina ${item.page} appartiene a un altro lavoratore. Controlla il destinatario.`);
    normalized.push({ page: item.page, userId: item.userId });
    if (item.userId) groups.set(item.userId, [...(groups.get(item.userId) ?? []), item.page]);
  }
  if (!groups.size) throw new PayrollImportError("Assegna almeno un cedolino a un lavoratore.");
  normalized.sort((a, b) => a.page - b.page);
  return { groups: [...groups].map(([userId, pages]) => ({ userId, pages: pages.sort((a, b) => a - b) })), digest: createHash("sha256").update(JSON.stringify(normalized)).digest("hex") };
}

async function lockedDraft(tx: Prisma.TransactionClient, id: string, actorId: string) {
  const rows = await tx.$queryRaw<{ value: unknown }[]>`SELECT value FROM settings WHERE key=${validId(id)} FOR UPDATE`;
  const draft = parseDraft(rows[0]?.value);
  if (draft.ownerId !== actorId) throw new PayrollImportError("Caricamento non disponibile.", 404);
  return draft;
}

export async function startPayrollPublication(id: string, actorId: string, assignments: unknown, confirmed: unknown) {
  if (confirmed !== true) throw new PayrollImportError("Conferma di aver verificato pagine e destinatari.");
  const draft = await readPayrollImport(id, actorId);
  const { selected: workers } = await roster(draft.month, draft.year, draft.salonId);
  const plan = payrollAssignmentGroups(assignments, draft, workers.map(worker => worker.id));
  const lockToken = randomUUID();
  const current = await prisma.$transaction(async tx => {
    const current = await lockedDraft(tx, id, actorId);
    if ((current.lockedUntil ?? 0) > Date.now()) throw new PayrollImportError("La consegna è già in corso. Attendi prima di riprovare.", 409);
    if (current.assignmentDigest && current.assignmentDigest !== plan.digest) throw new PayrollImportError("Questo invio è già stato avviato. Riprova con gli stessi abbinamenti.", 409);
    if (!current.completed && Date.parse(current.expiresAt) <= Date.now()) throw new PayrollImportError("La revisione è scaduta. Seleziona nuovamente il PDF.", 410);
    const next = { ...current, lockToken, lockedUntil: Date.now() + LOCK_TTL, assignmentDigest: plan.digest };
    await tx.setting.update({ where: { key: validId(id) }, data: { value: next as unknown as Prisma.InputJsonValue } });
    return next;
  });
  return { draft: current, workers, groups: plan.groups, lockToken };
}

export async function runPayrollPublication(
  id: string, actorId: string, publication: Awaited<ReturnType<typeof startPayrollPublication>>,
  emit: (event: PayrollImportEvent) => void, isCancelled: () => boolean,
  deliver: (notification: Prisma.NotificationCreateManyInput) => void,
) {
  const { groups, workers, lockToken } = publication;
  let source: Uint8Array | undefined;
  try {
    if (!publication.draft.completed) {
      if (!publication.draft.sourceId) throw new PayrollImportError("PDF originale non disponibile. Selezionalo nuovamente.", 410);
      source = await downloadPayrollPrivatePdf(publication.draft.sourceId);
      if (createHash("sha256").update(source).digest("hex") !== publication.draft.sourceDigest) throw new PayrollImportError("PDF originale non valido. Selezionalo nuovamente.", 409);
    }
    const results: SavedResult[] = [];
    for (const group of groups) {
      if (isCancelled()) return;
      const previous = publication.draft.results.find(result => result.userId === group.userId);
      let result = previous;
      if (!result) {
        const worker = workers.find(worker => worker.id === group.userId)!;
        const docId = `payroll_${createHash("sha256").update(`${id}:${group.userId}`).digest("hex")}`;
        const existing = await prisma.document.findFirst({ where: { user_id: group.userId, type: "BUSTA_PAGA", month: publication.draft.month, year: publication.draft.year }, select: { id: true } });
        let file: Awaited<ReturnType<typeof uploadPayrollPrivatePdf>> | undefined;
        const title = `Cedolino ${MONTHS[publication.draft.month - 1]} ${publication.draft.year}`;
        if (!existing) file = await uploadPayrollPrivatePdf(await extractPayrollPdfPages(source!, group.pages), `${docId}.pdf`);
        let usedFile = false;
        let notification: Prisma.NotificationCreateManyInput | undefined;
        try {
          result = await prisma.$transaction(async tx => {
            // Serialize new imports for the same recipient/period, including two
            // different PDFs. The current single-file flow is unchanged.
            await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`payroll:${group.userId}:${publication.draft.year}:${publication.draft.month}`}))::text`;
            const current = await lockedDraft(tx, id, actorId);
            if (current.lockToken !== lockToken) throw new PayrollImportError("Consegna interrotta. Riprova.", 409);
            const alreadySaved = current.results.find(item => item.userId === group.userId);
            if (alreadySaved) return alreadySaved;
            const duplicate = await tx.document.findFirst({ where: { user_id: group.userId, type: "BUSTA_PAGA", month: current.month, year: current.year }, select: { id: true } });
            const next: SavedResult = { userId: group.userId, name: worker.name, status: duplicate ? "already_present" : "saved", documentId: duplicate?.id ?? docId };
            if (!duplicate) {
              if (!file) throw new PayrollImportError("Archivio modificato durante la consegna. Riprova.", 409);
              await tx.document.create({ data: {
                id: docId, user_id: group.userId, title, type: "BUSTA_PAGA", month: current.month, year: current.year,
                uploaded_by: actorId, file_url: file.url, storage_path: null,
                notes: `Caricato da PDF unico. Pagine: ${group.pages.join(", ")}.`,
              } });
              notification = { id: `${docId}_notification`, user_id: group.userId, title: "Nuovo cedolino disponibile", message: `${title} disponibile nella sezione Documenti.`, type: "DOCUMENTO", action_url: "/documents", read: false };
              await tx.notification.create({ data: notification });
            }
            await tx.setting.update({ where: { key: validId(id) }, data: { value: { ...current, results: [...current.results, next], lockedUntil: Date.now() + LOCK_TTL } as unknown as Prisma.InputJsonValue } });
            usedFile = !duplicate;
            return next;
          }, { timeout: 15_000 });
          if (notification && result.status === "saved") deliver(notification);
        } finally {
          if (file && !usedFile) await trashPayrollPrivatePdf(file.id).catch(() => {});
        }
      }
      results.push(result);
      emit({ type: "progress", ...result, done: results.length, total: groups.length });
    }
    await prisma.$transaction(async tx => {
      const current = await lockedDraft(tx, id, actorId);
      if (current.lockToken !== lockToken) throw new PayrollImportError("Consegna interrotta. Riprova.", 409);
      await tx.setting.update({ where: { key: validId(id) }, data: { value: { ...current, completed: true, lockedUntil: 0 } as unknown as Prisma.InputJsonValue } });
    });
    if (publication.draft.sourceId) {
      await trashPayrollPrivatePdf(publication.draft.sourceId).then(async () => {
        const current = await readPayrollImport(id, actorId);
        await prisma.setting.update({ where: { key: validId(id) }, data: { value: { ...current, sourceId: null } as unknown as Prisma.InputJsonValue } });
      }).catch(() => {});
    }
    emit({ type: "complete", saved: results.filter(item => item.status === "saved").length, alreadyPresent: results.filter(item => item.status === "already_present").length, total: results.length });
  } catch (error) {
    emit({ type: "error", message: error instanceof PayrollImportError ? error.message : "Consegna interrotta. I cedolini già salvati restano disponibili: riprova per completare senza duplicarli." });
  } finally {
    source = undefined;
    await prisma.$transaction(async tx => {
      const current = await lockedDraft(tx, id, actorId);
      if (current.lockToken === lockToken) await tx.setting.update({ where: { key: validId(id) }, data: { value: { ...current, lockedUntil: 0 } as unknown as Prisma.InputJsonValue } });
    }).catch(() => {});
  }
}

export async function discardPayrollImport(id: string, actorId: string) {
  const token = randomUUID();
  const sourceId = await prisma.$transaction(async tx => {
    const draft = await lockedDraft(tx, id, actorId);
    if ((draft.lockedUntil ?? 0) > Date.now()) throw new PayrollImportError("Attendi il completamento della consegna.", 409);
    await tx.setting.update({ where: { key: validId(id) }, data: { value: { ...draft, expiresAt: new Date(0).toISOString(), lockToken: token, lockedUntil: Date.now() + LOCK_TTL } as unknown as Prisma.InputJsonValue } });
    return draft.sourceId;
  });
  let removed = !sourceId;
  try { if (sourceId) await trashPayrollPrivatePdf(sourceId); removed = true; }
  finally {
    await prisma.$transaction(async tx => {
      const current = await lockedDraft(tx, id, actorId);
      if (current.lockToken === token) await tx.setting.update({ where: { key: validId(id) }, data: { value: { ...current, sourceId: removed ? null : current.sourceId, lockedUntil: 0 } as unknown as Prisma.InputJsonValue } });
    });
  }
}
