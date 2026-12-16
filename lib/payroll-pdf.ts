import { execFile } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PDFDocument, PDFName } from "pdf-lib";

export const MAX_PDF_BYTES = 15 * 1024 * 1024;
export const MAX_PDF_PAGES = 120;
const MAX_EXTRACTED_TEXT_BYTES = 4 * 1024 * 1024;
const EXTRACTION_TIMEOUT_MS = 25_000;

export type PayrollPdfWorker = { id: string; name: string; fiscalCode?: string | null };
export type PayrollPdfPage = {
  page: number;
  userId: string | null;
  match: "fiscal_code" | "name" | "ambiguous" | "unmatched" | "no_text";
};

export class PayrollPdfError extends Error {
  constructor(public readonly code: "INVALID_PDF" | "TOO_LARGE" | "TOO_MANY_PAGES" | "ENCRYPTED_PDF" | "TEXT_UNAVAILABLE" | "INVALID_PAGES" | "SEPARATION_UNAVAILABLE") {
    const messages = {
      INVALID_PDF: "Il file PDF non è valido. Esporta nuovamente il documento e riprova.",
      TOO_LARGE: "Il PDF supera 15 MB. Carica un documento più piccolo.",
      TOO_MANY_PAGES: "Il PDF può contenere al massimo 120 pagine.",
      ENCRYPTED_PDF: "Il PDF è protetto da password. Carica una copia non protetta.",
      TEXT_UNAVAILABLE: "L’analisi del PDF non è disponibile. Riprova tra poco o usa il caricamento singolo.",
      INVALID_PAGES: "Controlla le pagine assegnate: devono esistere nel PDF e non essere ripetute.",
      SEPARATION_UNAVAILABLE: "La separazione del PDF non è riuscita. Riprova tra poco o usa il caricamento singolo.",
    };
    super(messages[code]);
    this.name = "PayrollPdfError";
  }
}

function normalizedNameParts(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleUpperCase("it").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/).filter(Boolean);
}

/** Suggestions only: unresolved or ambiguous pages must be reviewed manually. */
export function matchPayrollPdfPage(text: string, workers: PayrollPdfWorker[], page = 1): PayrollPdfPage {
  const parts = normalizedNameParts(text);
  const base = { page, userId: null };
  if (!parts.length) return { ...base, match: "no_text" };

  const textTokens = new Set(parts);
  const byFiscalCode = workers.filter(worker => {
    const code = worker.fiscalCode?.trim().toUpperCase();
    return Boolean(code && /^[A-Z0-9]{16}$/.test(code) && textTokens.has(code));
  });
  if (byFiscalCode.length) return byFiscalCode.length === 1
    ? { page, userId: byFiscalCode[0].id, match: "fiscal_code" }
    : { ...base, match: "ambiguous" };

  const byName = workers.filter(worker => {
    const name = normalizedNameParts(worker.name);
    // A first name, a nickname or initials alone cannot establish identity.
    if (name.length < 2 || name.every(part => part.length === 1)) return false;
    const remaining = [...parts];
    return name.every(part => {
      const index = remaining.indexOf(part);
      if (index < 0) return false;
      remaining.splice(index, 1);
      return true;
    });
  });
  return byName.length === 1
    ? { page, userId: byName[0].id, match: "name" }
    : { ...base, match: byName.length > 1 ? "ambiguous" : "unmatched" };
}

async function loadPayrollPdf(bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) throw new PayrollPdfError("INVALID_PDF");
  if (bytes.byteLength > MAX_PDF_BYTES) throw new PayrollPdfError("TOO_LARGE");
  if (Buffer.from(bytes.subarray(0, 5)).toString("ascii") !== "%PDF-") throw new PayrollPdfError("INVALID_PDF");
  try {
    // Do not repair invalid objects or alter the donor's metadata on load.
    // Read the encryption flag ourselves: pdf-lib's ES5 error subclasses do not
    // preserve their class identity reliably. No encrypted content is accepted.
    const document = await PDFDocument.load(bytes, { ignoreEncryption: true, throwOnInvalidObject: true, updateMetadata: false });
    if (document.isEncrypted) throw new PayrollPdfError("ENCRYPTED_PDF");
    const pageCount = document.getPageCount();
    if (pageCount === 0) throw new PayrollPdfError("INVALID_PDF");
    if (pageCount > MAX_PDF_PAGES) throw new PayrollPdfError("TOO_MANY_PAGES");
    // Interactive fields carry appearance/data dependencies outside a page.
    // Failing closed avoids silently dropping values or copying another payslip.
    const acroForm = document.catalog.get(PDFName.of("AcroForm"));
    if (acroForm && document.getForm().getFields().length) throw new PayrollPdfError("INVALID_PDF");
    return document;
  } catch (error) {
    if (error instanceof PayrollPdfError) throw error;
    throw new PayrollPdfError("INVALID_PDF");
  }
}

async function extractText(bytes: Uint8Array) {
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), "staff-payroll-pdf-"));
    await chmod(directory, 0o700);
    const sourcePath = join(directory, "source.pdf");
    await writeFile(sourcePath, bytes, { mode: 0o600 });
    const command = process.env.PAYROLL_PDFTOTEXT_BIN || "pdftotext";
    return await new Promise<string>((resolve, reject) => {
      execFile(command, ["-q", "-layout", "-enc", "UTF-8", sourcePath, "-"], {
        timeout: EXTRACTION_TIMEOUT_MS,
        maxBuffer: MAX_EXTRACTED_TEXT_BYTES,
        encoding: "utf8",
        windowsHide: true,
        killSignal: "SIGKILL",
      }, (error, stdout) => {
        // Never propagate subprocess output, file contents or original errors.
        if (error) reject(new PayrollPdfError("TEXT_UNAVAILABLE"));
        else resolve(stdout);
      });
    });
  } catch (error) {
    if (error instanceof PayrollPdfError) throw error;
    throw new PayrollPdfError("TEXT_UNAVAILABLE");
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function analyzePayrollPdf(bytes: Uint8Array, workers: PayrollPdfWorker[]): Promise<{ pageCount: number; pages: PayrollPdfPage[] }> {
  const document = await loadPayrollPdf(bytes);
  const pageCount = document.getPageCount();
  const text = await extractText(bytes);
  const texts = text.split("\f");
  // Poppler emits one trailing form-feed per page. Do not shift page ownership
  // when its output cannot be mapped one-to-one to the actual page tree.
  if (texts.length === pageCount + 1 && !texts[texts.length - 1].trim()) texts.pop();
  const exactPageBoundaries = texts.length === pageCount;
  return {
    pageCount,
    pages: Array.from({ length: pageCount }, (_, index) => matchPayrollPdfPage(exactPageBoundaries ? texts[index] : "", workers, index + 1)),
  };
}

/** Rebuild visible page content, excluding unused shared donor resources. */
async function rebuildVisiblePages(bytes: Uint8Array, pageCount: number) {
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), "staff-payroll-pdf-"));
    await chmod(directory, 0o700);
    const sourcePath = join(directory, "selected-pages.pdf");
    await writeFile(sourcePath, bytes, { mode: 0o600 });
    const textCommand = process.env.PAYROLL_PDFTOTEXT_BIN;
    const command = process.env.PAYROLL_PDFTOCAIRO_BIN || (textCommand?.includes("/")
      ? join(dirname(textCommand), "pdftocairo") : "pdftocairo");
    const rebuilt = await new Promise<Buffer>((resolve, reject) => {
      execFile(command, ["-q", "-pdf", sourcePath, "-"], {
        timeout: EXTRACTION_TIMEOUT_MS,
        maxBuffer: MAX_PDF_BYTES,
        encoding: "buffer",
        windowsHide: true,
        killSignal: "SIGKILL",
      }, (error, stdout) => {
        if (error) reject(new PayrollPdfError("SEPARATION_UNAVAILABLE"));
        else resolve(stdout);
      });
    });
    const checked = await loadPayrollPdf(rebuilt);
    if (checked.getPageCount() !== pageCount) throw new PayrollPdfError("SEPARATION_UNAVAILABLE");
    return new Uint8Array(rebuilt);
  } catch (error) {
    if (error instanceof PayrollPdfError) throw error;
    throw new PayrollPdfError("SEPARATION_UNAVAILABLE");
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function extractPayrollPdfPages(bytes: Uint8Array, pages: number[]): Promise<Uint8Array> {
  const source = await loadPayrollPdf(bytes);
  if (!Array.isArray(pages) || pages.length === 0 || pages.length > MAX_PDF_PAGES ||
    new Set(pages).size !== pages.length || pages.some(page => !Number.isInteger(page) || page < 1 || page > source.getPageCount())) {
    throw new PayrollPdfError("INVALID_PAGES");
  }
  try {
    // Remove references which can pull another page, attachments or private
    // document metadata into a copied page. Preserve its visible page content.
    for (const page of source.getPages()) {
      for (const key of ["Annots", "AA", "AF", "Metadata", "PieceInfo", "B", "PresSteps"]) page.node.delete(PDFName.of(key));
    }
    const output = await PDFDocument.create({ updateMetadata: false });
    const copies = await output.copyPages(source, [...pages].sort((a, b) => a - b).map(page => page - 1));
    for (const page of copies) output.addPage(page);
    return await rebuildVisiblePages(await output.save({ addDefaultPage: false }), copies.length);
  } catch (error) {
    if (error instanceof PayrollPdfError) throw error;
    throw new PayrollPdfError("INVALID_PDF");
  }
}
