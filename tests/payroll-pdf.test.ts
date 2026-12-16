import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { access, chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import test, { type TestContext } from "node:test";
import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream, PDFString, StandardFonts } from "pdf-lib";
import {
  analyzePayrollPdf, extractPayrollPdfPages, matchPayrollPdfPage,
  MAX_PDF_BYTES, MAX_PDF_PAGES, PayrollPdfError,
} from "../lib/payroll-pdf";

const run = promisify(execFile);
const workers = [
  { id: "fixture-anna", name: "Anna Rossi", fiscalCode: "RSSNNA90A41F205X" },
  { id: "fixture-bruno", name: "Bruno Bianchi", fiscalCode: "BNCBRN80B01F205Z" },
];

async function fixturePdf(texts = [
  "Cedolino novembre 2026 - ROSSI ANNA\nRSSNNA90A41F205X\nVoce esclusiva Anna pagina uno",
  "Cedolino novembre 2026 - Anna Rossi\nVoce esclusiva Anna pagina due",
  "Cedolino novembre 2026 - BIANCHI BRUNO\nBNCBRN80B01F205Z\nVoce esclusiva Bruno pagina uno",
  "Cedolino novembre 2026 - Bruno Bianchi\nVoce esclusiva Bruno pagina due",
]) {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (const text of texts) {
    const page = document.addPage([595, 842]);
    if (text) page.drawText(text, { x: 45, y: 760, size: 12, font, lineHeight: 20 });
  }
  return document;
}

function extractionCommand(t: TestContext) {
  const before = process.env.PAYROLL_PDFTOTEXT_BIN;
  const bundled = "/Users/socialparadise/.cache/codex-runtimes/codex-primary-runtime/dependencies/native/poppler/poppler/bin/pdftotext";
  const configured = before || (existsSync(bundled) ? bundled : "pdftotext");
  process.env.PAYROLL_PDFTOTEXT_BIN = configured;
  t.after(() => {
    if (before === undefined) delete process.env.PAYROLL_PDFTOTEXT_BIN;
    else process.env.PAYROLL_PDFTOTEXT_BIN = before;
  });
  return configured;
}

test("full names and exact fiscal codes yield suggestions without exposing document text", () => {
  assert.deepEqual(matchPayrollPdfPage("ROSSI, ANNA - paga", workers, 2), { page: 2, userId: workers[0].id, match: "name" });
  assert.equal(matchPayrollPdfPage("Ánna Róssi", workers).userId, workers[0].id);
  assert.equal(matchPayrollPdfPage("RSSNNA90A41F205X", workers).match, "fiscal_code");
  assert.equal(matchPayrollPdfPage("BRUNO BIANCHI RSSNNA90A41F205X", workers).userId, workers[0].id, "An exact personal code is the stronger identity signal");
  assert.equal(matchPayrollPdfPage("xRSSNNA90A41F205Xx", workers).match, "unmatched", "Code substrings must not authenticate identity");
  assert.deepEqual(matchPayrollPdfPage("Anna", workers), { page: 1, userId: null, match: "unmatched" });
  assert.equal(matchPayrollPdfPage("A Rossi", workers).userId, null);
  assert.equal(matchPayrollPdfPage("Rossi", [{ id: "one", name: "Rossi" }]).userId, null);
  assert.deepEqual(matchPayrollPdfPage(" \n\t", workers), { page: 1, userId: null, match: "no_text" });
});

test("ambiguous names, duplicate personal codes and multiple workers are never guessed", () => {
  for (const [text, roster] of [
    ["ANNA ROSSI BRUNO BIANCHI", workers],
    ["Anna Rossi", [workers[0], { id: "another-anna", name: "Anna Rossi" }]],
    ["RSSNNA90A41F205X", [workers[0], { ...workers[1], fiscalCode: workers[0].fiscalCode }]],
    ["RSSNNA90A41F205X BNCBRN80B01F205Z", workers],
  ] as const) {
    assert.deepEqual(matchPayrollPdfPage(text, [...roster]), { page: 1, userId: null, match: "ambiguous" });
  }
  assert.equal(matchPayrollPdfPage("Rossi A Anna", [{ id: "a", name: "Anna Anna Rossi" }]).userId, null, "Each repeated name token must actually occur twice");
});

test("a real multi-worker PDF is analyzed page-by-page, including repeated pages for one worker", async t => {
  extractionCommand(t);
  const document = await fixturePdf();
  const result = await analyzePayrollPdf(await document.save(), workers);
  assert.equal(result.pageCount, 4);
  assert.deepEqual(result.pages.map(page => [page.page, page.userId, page.match]), [
    [1, workers[0].id, "fiscal_code"], [2, workers[0].id, "name"],
    [3, workers[1].id, "fiscal_code"], [4, workers[1].id, "name"],
  ]);
  assert.ok(result.pages.every(page => Object.keys(page).sort().join(",") === "match,page,userId"));
});

test("image-only/blank pages remain unassigned and do not inherit their neighbour", async t => {
  extractionCommand(t);
  const document = await fixturePdf(["Anna Rossi", "", "Bruno Bianchi", ""]);
  const result = await analyzePayrollPdf(await document.save(), workers);
  assert.deepEqual(result.pages.map(page => page.userId), [workers[0].id, null, workers[1].id, null]);
  assert.deepEqual(result.pages.filter(page => !page.userId).map(page => page.match), ["no_text", "no_text"]);
});

test("splitting keeps only selected pages in original order and drops cross-page annotations and metadata", async t => {
  const command = extractionCommand(t);
  const directory = await mkdtemp(join(tmpdir(), "payroll-engine-fixture-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = await fixturePdf();
  source.setTitle("Collettivo - dati riservati di altri lavoratori");
  const link = source.context.obj({
    Type: "Annot", Subtype: "Link", Rect: [0, 0, 10, 10],
    Dest: [source.getPage(2).ref, "Fit"],
    Contents: PDFString.of("Annotazione di Bruno da non distribuire ad Anna"),
  });
  source.getPage(0).node.set(PDFName.of("Annots"), source.context.obj([source.context.register(link)]));
  // Some producers share a complete XObject dictionary between pages. Copying
  // a page alone must not leave the unpainted content of another payslip inside.
  const unusedPayslip = source.context.register(source.context.flateStream("PRIVATE_OTHER_WORKER_PAY", {
    Type: "XObject", Subtype: "Form", BBox: [0, 0, 500, 500], Resources: {},
  }));
  const resources = source.getPage(0).node.Resources();
  assert.ok(resources);
  resources.set(PDFName.of("XObject"), source.context.obj({ UnusedPrivatePayslip: unusedPayslip }));
  const result = await extractPayrollPdfPages(await source.save(), [2, 1]);
  const output = await PDFDocument.load(result);
  assert.equal(output.getPageCount(), 2);
  assert.equal(output.getTitle(), undefined);
  assert.equal(output.catalog.get(PDFName.of("AcroForm")), undefined);
  assert.ok(output.getPages().every(page => page.node.get(PDFName.of("Annots")) === undefined));
  const path = join(directory, "anna-only.pdf");
  await writeFile(path, result);
  const text = (await run(command, ["-q", "-layout", path, "-"])).stdout;
  assert.match(text, /Voce esclusiva Anna pagina uno/);
  assert.match(text, /Voce esclusiva Anna pagina due/);
  assert.ok(text.indexOf("pagina uno") < text.indexOf("pagina due"));
  assert.doesNotMatch(text, /Bruno|BNCBRN80B01F205Z|Annotazione/);
  // No non-page object can retain the omitted page or an annotation destination.
  const allObjects = output.context.enumerateIndirectObjects().map(([, object]) => object.toString()).join("\n");
  assert.doesNotMatch(allObjects, /Annotazione di Bruno/);
  assert.doesNotMatch(allObjects, /UnusedPrivatePayslip/);
  const allStreams = output.context.enumerateIndirectObjects().flatMap(([, object]) => object instanceof PDFRawStream
    ? [Buffer.from(decodePDFRawStream(object).decode()).toString("latin1")] : []).join("\n");
  assert.doesNotMatch(allStreams, /PRIVATE_OTHER_WORKER_PAY/);
});

test("page validation rejects empty, repeated, noninteger and out-of-range assignments", async () => {
  const bytes = await (await fixturePdf()).save();
  for (const pages of [[], [0], [-1], [1, 1], [1.5], [5], [Number.NaN], [Number.POSITIVE_INFINITY]]) {
    await assert.rejects(extractPayrollPdfPages(bytes, pages), error => error instanceof PayrollPdfError && error.code === "INVALID_PAGES");
  }
});

test("invalid, oversized, encrypted and interactive PDFs fail closed with static safe errors", async () => {
  await assert.rejects(analyzePayrollPdf(new Uint8Array(), workers), (error: unknown) => error instanceof PayrollPdfError && error.code === "INVALID_PDF");
  await assert.rejects(analyzePayrollPdf(new TextEncoder().encode("not a PDF; private input"), workers), (error: unknown) => error instanceof PayrollPdfError && !error.message.includes("private input"));
  await assert.rejects(analyzePayrollPdf(new Uint8Array(MAX_PDF_BYTES + 1), workers), (error: unknown) => error instanceof PayrollPdfError && error.code === "TOO_LARGE");
  const tooMany = await PDFDocument.create();
  for (let index = 0; index <= MAX_PDF_PAGES; index++) tooMany.addPage([20, 20]);
  await assert.rejects(analyzePayrollPdf(await tooMany.save(), workers), (error: unknown) => error instanceof PayrollPdfError && error.code === "TOO_MANY_PAGES");

  const protectedPdf = await fixturePdf(["Anna Rossi"]);
  protectedPdf.context.trailerInfo.Encrypt = protectedPdf.context.register(protectedPdf.context.obj({ Filter: "Standard", V: 1, R: 2, Length: 40 }));
  await assert.rejects(analyzePayrollPdf(await protectedPdf.save(), workers), (error: unknown) => error instanceof PayrollPdfError && error.code === "ENCRYPTED_PDF");

  const interactive = await fixturePdf(["Anna Rossi"]);
  const field = interactive.getForm().createTextField("private-field");
  field.setText("Another employee's pay");
  field.addToPage(interactive.getPage(0));
  await assert.rejects(extractPayrollPdfPages(await interactive.save(), [1]), (error: unknown) => error instanceof PayrollPdfError && error.code === "INVALID_PDF");
});

test("subprocess failure never exposes PDF content and deletes its restricted temporary files", async t => {
  extractionCommand(t);
  const directory = await mkdtemp(join(tmpdir(), "payroll-command-fixture-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const record = join(directory, "record.json");
  const command = join(directory, "fail-extraction");
  await writeFile(command, `#!${process.execPath}\nconst fs=require('node:fs');const source=process.argv[6];fs.writeFileSync(${JSON.stringify(record)},JSON.stringify({source,dir:require('node:path').dirname(source),mode:fs.statSync(source).mode&511,directoryMode:fs.statSync(require('node:path').dirname(source)).mode&511}));process.stderr.write('synthetic private document text');process.exit(1);\n`);
  await chmod(command, 0o700);
  process.env.PAYROLL_PDFTOTEXT_BIN = command;
  const bytes = await (await fixturePdf(["Anna Rossi"])).save();
  await assert.rejects(analyzePayrollPdf(bytes, workers), (error: unknown) => error instanceof PayrollPdfError && error.code === "TEXT_UNAVAILABLE" && !error.message.includes("synthetic private"));
  const metadata = JSON.parse(await readFile(record, "utf8"));
  assert.equal(metadata.mode, 0o600);
  assert.equal(metadata.directoryMode, 0o700);
  await assert.rejects(access(metadata.source));
  await assert.rejects(access(metadata.dir));
});

test("missing text engine is reported clearly, and inconsistent page boundaries never shift ownership", async t => {
  extractionCommand(t);
  const bytes = await (await fixturePdf()).save();
  process.env.PAYROLL_PDFTOTEXT_BIN = "/nonexistent/payroll-pdf-engine";
  await assert.rejects(analyzePayrollPdf(bytes, workers), (error: unknown) => error instanceof PayrollPdfError && error.code === "TEXT_UNAVAILABLE");
  const directory = await mkdtemp(join(tmpdir(), "payroll-command-fixture-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const command = join(directory, "partial-extraction");
  await writeFile(command, "#!/bin/sh\nprintf 'Anna Rossi\\fBruno Bianchi\\f'\n");
  await chmod(command, 0o700);
  process.env.PAYROLL_PDFTOTEXT_BIN = command;
  const result = await analyzePayrollPdf(bytes, workers);
  assert.equal(result.pages.length, 4);
  assert.ok(result.pages.every(page => page.userId === null && page.match === "no_text"));
});
