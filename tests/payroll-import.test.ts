import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { PayrollPdfError } from "../lib/payroll-pdf";

const ACTOR = "fixture-admin";
const ID = "11111111-2222-4333-8444-555555555555";
const KEY = `payroll_pdf_import:${ID}`;
const source = new TextEncoder().encode("%PDF-fixture-source");
const workers = [
  { id: "anna", name: "Anna Esempio", active: true, fiscal_code: "NNAEMP00A00F000X", location: { id: "repubblica", name: "Salone Repubblica" } },
  { id: "luca", name: "Luca Fittizio", active: false, fiscal_code: null, location: { id: "duomo", name: "Salone Duomo" } },
];

async function fixture(nodeEnv = "production") {
  const world = {
    settings: new Map<string, any>(), docs: [] as any[], notifications: [] as any[], deliveries: [] as any[],
    uploads: [] as { bytes: number[]; filename: string }[], trashed: [] as string[], extractedPages: [] as number[][],
    actorActive: true, actorRole: "ADMIN", uploadFailsAt: 0, notificationFails: false,
    downloads: 0, transactionQueue: Promise.resolve(),
  };
  const prisma: any = {
    user: {
      async findUnique({ where }: any) { return where.id === ACTOR ? { id: ACTOR, role: world.actorRole, active: world.actorActive } : workers.find(worker => worker.id === where.id); },
      async findMany() { return workers; },
    },
    location: { async findUnique({ where }: any) { return ["repubblica", "duomo"].includes(where.id) ? { id: where.id } : null; } },
    document: {
      async findMany({ where }: any) { return world.docs.filter(doc => doc.month === where.month && doc.year === where.year && doc.type === where.type); },
      async findFirst({ where }: any) { return world.docs.find(doc => doc.user_id === where.user_id && doc.month === where.month && doc.year === where.year && doc.type === where.type) ?? null; },
      async create({ data }: any) { assert.ok(!world.docs.some(doc => doc.id === data.id)); world.docs.push(data); return data; },
    },
    notification: { async create({ data }: any) { if (world.notificationFails) throw new Error("fixture_notification_failed"); world.notifications.push(data); return data; } },
    setting: {
      async findUnique({ where }: any) { const value = world.settings.get(where.key); return value ? { value: structuredClone(value) } : null; },
      async findMany() { return [...world.settings].map(([key, value]) => ({ key, value: structuredClone(value) })); },
      async create({ data }: any) { assert.ok(!world.settings.has(data.key)); world.settings.set(data.key, structuredClone(data.value)); return data; },
      async update({ where, data }: any) { world.settings.set(where.key, structuredClone(data.value)); return data; },
    },
    async $queryRaw(strings: TemplateStringsArray, ...values: any[]) {
      if (strings.join("").includes("pg_advisory_xact_lock")) return [];
      return world.settings.has(values[0]) ? [{ value: structuredClone(world.settings.get(values[0])) }] : [];
    },
    async $transaction(callback: (tx: any) => Promise<any>) {
      const task = world.transactionQueue.then(async () => {
        const before = { docs: structuredClone(world.docs), notifications: structuredClone(world.notifications), settings: structuredClone(world.settings) };
        try { return await callback(prisma); }
        catch (error) { world.docs = before.docs; world.notifications = before.notifications; world.settings = before.settings; throw error; }
      });
      world.transactionQueue = task.then(() => undefined, () => undefined);
      return task;
    },
  };
  const pdf = {
    MAX_PDF_BYTES: 15 * 1024 * 1024,
    async analyzePayrollPdf(_bytes: unknown, roster: any[]) {
      assert.equal(roster[0].fiscalCode, workers[0].fiscal_code);
      return { pageCount: 3, pages: [{ page: 1, userId: "anna", match: "fiscal_code" }, { page: 2, userId: "anna", match: "name" }, { page: 3, userId: "luca", match: "name" }] };
    },
    async extractPayrollPdfPages(_bytes: unknown, pages: number[]) { world.extractedPages.push(pages); return new Uint8Array([37, 80, 68, 70, 45, ...pages]); },
  };
  const storage = {
    async uploadPayrollPrivatePdf(bytes: Uint8Array, filename: string) {
      world.uploads.push({ bytes: [...bytes], filename });
      if (world.uploadFailsAt === world.uploads.length) throw new Error("provider error with confidential details");
      const id = `private-${world.uploads.length}`;
      return { id, url: `https://drive.example.test/${id}` };
    },
    async downloadPayrollPrivatePdf() { world.downloads++; return source; },
    async trashPayrollPrivatePdf(id: string) { world.trashed.push(id); },
  };
  const result = await build({
    absWorkingDir: fileURLToPath(new URL("..", import.meta.url)), entryPoints: ["lib/payroll-import.ts"],
    bundle: true, platform: "node", format: "cjs", packages: "external", write: false,
    define: { "process.env.NODE_ENV": JSON.stringify(nodeEnv) },
    plugins: [{ name: "payroll-import-fixture", setup(bundle) {
      bundle.onResolve({ filter: /^\.\/(prisma|payroll-pdf|payroll-private-storage)$/ }, ({ path }) => ({ path, namespace: "fixture" }));
      bundle.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({ contents: path === "./prisma" ? "export const prisma = fixture.prisma;" : path === "./payroll-pdf" ? "export const {MAX_PDF_BYTES,analyzePayrollPdf,extractPayrollPdfPages}=fixture.pdf;" : "export const {uploadPayrollPrivatePdf,downloadPayrollPrivatePdf,trashPayrollPrivatePdf}=fixture.storage;", loader: "js" }));
    } }],
  });
  const mod = { exports: {} as typeof import("../lib/payroll-import") };
  new Function("require", "module", "exports", "fixture", result.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports, { prisma, pdf, storage });
  const draft = {
    version: 1, ownerId: ACTOR, filename: "cedolini.pdf", month: 11, year: 2026, salonId: "",
    sourceId: "original-private", sourceDigest: createHash("sha256").update(source).digest("hex"),
    pages: (await pdf.analyzePayrollPdf(null, workers.map(worker => ({ ...worker, fiscalCode: worker.fiscal_code })))).pages,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(), completed: false, results: [],
  };
  world.settings.set(KEY, draft);
  return { api: mod.exports, world, draft, assignments: [{ page: 1, userId: "anna" }, { page: 2, userId: "anna" }, { page: 3, userId: "luca" }] };
}

test("preparation stores only a private source and preview metadata, without delivery; salon scope hides other recipients", async () => {
  const { api, world } = await fixture();
  const data = new FormData();
  data.set("file", new File([source], "cedolini.pdf", { type: "application/pdf" }));
  data.set("month", "11"); data.set("year", "2026"); data.set("salonId", "repubblica");
  const preview = await api.preparePayrollImport(ACTOR, data);
  assert.equal(preview.pageCount, 3);
  assert.deepEqual(preview.workers.map(worker => worker.id), ["anna"]);
  assert.equal(preview.pages[2].userId, null);
  assert.ok(!JSON.stringify(preview).includes(workers[0].fiscal_code!));
  assert.ok(!("sourceId" in preview));
  assert.equal(world.docs.length, 0); assert.equal(world.notifications.length, 0);
  assert.equal(world.uploads.length, 1);
});

test("only the active authorized uploader can see or publish a review; expired and foreign reviews fail", async () => {
  const { api, world, draft } = await fixture();
  assert.equal(await api.payrollActor(ACTOR, "ADMIN"), ACTOR);
  world.actorActive = false;
  await assert.rejects(api.payrollActor(ACTOR, "ADMIN"), { status: 403 });
  world.actorActive = true; world.actorRole = "DIPENDENTE";
  await assert.rejects(api.payrollActor(ACTOR, "ADMIN"), { status: 403 });
  await assert.rejects(api.payrollActor(ACTOR, "DIPENDENTE"), { status: 403 });
  await assert.rejects(api.readPayrollImport(ID, "another-admin"), { status: 404 });
  world.settings.set(KEY, { ...draft, expiresAt: new Date(0).toISOString() });
  await assert.rejects(api.readPayrollImport(ID, ACTOR), { status: 410 });
});

test("review requires a complete non-overlapping partition, eligible recipients and matching fiscal identity", async () => {
  const { api, draft, assignments } = await fixture();
  for (const invalid of [assignments.slice(0, 2), [...assignments.slice(0, 2), assignments[0]], [...assignments.slice(0, 2), { page: 3, userId: "outsider" }], [{ page: 1, userId: "luca" }, ...assignments.slice(1)]]) {
    assert.throws(() => api.payrollAssignmentGroups(invalid, draft as any, ["anna", "luca"]));
  }
  const plan = api.payrollAssignmentGroups([assignments[0], assignments[1], { page: 3, userId: null }], draft as any, ["anna"]);
  assert.deepEqual(plan.groups, [{ userId: "anna", pages: [1, 2] }]);
  assert.throws(() => api.requirePayrollOrigin(new Request("https://staff.example.test/upload", { headers: { origin: "https://evil.example.test" } })), { status: 403 });
});

test("payroll mutations accept both public HTTPS origins behind Coolify and reject forged or malformed origins", async () => {
  const { api } = await fixture();
  const internalUrl = "http://0.0.0.0:80/api/documents/payroll-imports";
  for (const origin of ["https://staff-paradise.tech", "https://www.staff-paradise.tech"]) {
    assert.doesNotThrow(() => api.requirePayrollOrigin(new Request(internalUrl, { headers: { origin } })));
  }
  for (const origin of ["https://evil.example.test", "http://staff-paradise.tech", "https://staff-paradise.tech.evil.test", "https://staff-paradise.tech:444", "https://staff-paradise.tech/", "https://evil@staff-paradise.tech", "null", "", "not-a-url", "http://localhost:3000"]) {
    const request = new Request(internalUrl, { headers: { origin, host: new URL(internalUrl).host, "x-forwarded-host": "staff-paradise.tech", "x-forwarded-proto": "https" } });
    assert.throws(() => api.requirePayrollOrigin(request), { status: 403 }, origin);
  }
  assert.throws(() => api.requirePayrollOrigin(new Request("https://evil.example.test/upload", { headers: { origin: "https://evil.example.test" } })), { status: 403 });
  assert.throws(() => api.requirePayrollOrigin(new Request("http://localhost:3000/upload", { headers: { origin: "http://localhost:3000" } })), { status: 403 });
  assert.doesNotThrow(() => api.requirePayrollOrigin(new Request(internalUrl)));
});

test("local development accepts only the exact loopback origin, including its scheme and port", async () => {
  const { api } = await fixture("development");
  for (const origin of ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"]) {
    assert.doesNotThrow(() => api.requirePayrollOrigin(new Request(`${origin}/upload`, { headers: { origin } })));
  }
  for (const origin of ["http://localhost:3001", "https://localhost:3000", "http://evil.example.test:3000"]) {
    assert.throws(() => api.requirePayrollOrigin(new Request("http://localhost:3000/upload", { headers: { origin } })), { status: 403 });
  }
});

test("publication splits recipients, commits their document and notification together, then retries without duplicates", async () => {
  const { api, world, assignments } = await fixture();
  await assert.rejects(api.startPayrollPublication(ID, ACTOR, assignments, false));
  const publication = await api.startPayrollPublication(ID, ACTOR, assignments, true);
  await assert.rejects(api.startPayrollPublication(ID, ACTOR, assignments, true), { status: 409 });
  const events: any[] = [];
  await api.runPayrollPublication(ID, ACTOR, publication, event => events.push(event), () => false, notification => world.deliveries.push(notification));
  assert.deepEqual(world.extractedPages, [[1, 2], [3]]);
  assert.deepEqual(world.docs.map(doc => doc.user_id), ["anna", "luca"]);
  assert.equal(world.notifications.length, 2); assert.equal(world.deliveries.length, 2);
  assert.equal(events.at(-1)?.type, "complete");
  assert.equal(world.settings.get(KEY).sourceId, null);
  assert.ok(world.trashed.includes("original-private"));
  const retry = await api.startPayrollPublication(ID, ACTOR, assignments, true);
  await api.runPayrollPublication(ID, ACTOR, retry, () => {}, () => false, notification => world.deliveries.push(notification));
  assert.equal(world.docs.length, 2); assert.equal(world.notifications.length, 2); assert.equal(world.deliveries.length, 2);
  assert.equal(world.downloads, 1);
});

test("partial failure preserves saved recipients and retries only the missing worker with no raw provider errors", async () => {
  const { api, world, assignments } = await fixture();
  world.uploadFailsAt = 2;
  const events: any[] = [];
  await api.runPayrollPublication(ID, ACTOR, await api.startPayrollPublication(ID, ACTOR, assignments, true), event => events.push(event), () => false, () => {});
  assert.equal(world.docs.length, 1); assert.equal(events.at(-1)?.type, "error");
  assert.ok(!JSON.stringify(events).includes("confidential"));
  const changed = [assignments[0], { page: 2, userId: "luca" }, assignments[2]];
  await assert.rejects(api.startPayrollPublication(ID, ACTOR, changed, true), { status: 409 });
  world.uploadFailsAt = 0;
  await api.runPayrollPublication(ID, ACTOR, await api.startPayrollPublication(ID, ACTOR, assignments, true), () => {}, () => false, () => {});
  assert.equal(world.docs.length, 2); assert.equal(world.notifications.length, 2);
});

test("an existing payslip for this period is skipped without uploading or notifying again", async () => {
  const { api, world, assignments } = await fixture();
  world.docs.push({ id: "existing-anna", user_id: "anna", type: "BUSTA_PAGA", month: 11, year: 2026 });
  const events: any[] = [];
  await api.runPayrollPublication(ID, ACTOR, await api.startPayrollPublication(ID, ACTOR, assignments, true), event => events.push(event), () => false, () => {});
  assert.equal(world.uploads.length, 1);
  assert.deepEqual(world.extractedPages, [[3]]);
  assert.equal(world.notifications.length, 1);
  assert.equal(events[0].status, "already_present");
});

test("notification persistence failure rolls back the document and does not report delivery", async () => {
  const { api, world, assignments } = await fixture();
  world.notificationFails = true;
  const events: any[] = [];
  await api.runPayrollPublication(ID, ACTOR, await api.startPayrollPublication(ID, ACTOR, assignments, true), event => events.push(event), () => false, notification => world.deliveries.push(notification));
  assert.equal(world.docs.length, 0); assert.equal(world.notifications.length, 0); assert.equal(world.deliveries.length, 0);
  assert.equal(events.at(-1)?.type, "error");
  assert.ok(world.trashed.includes("private-1"));
});

test("closing a draft discards only its private original and never deletes delivered documents", async () => {
  const { api, world } = await fixture();
  await api.discardPayrollImport(ID, ACTOR);
  assert.deepEqual(world.trashed, ["original-private"]);
  assert.equal(world.settings.get(KEY).sourceId, null);
  assert.equal(world.docs.length, 0);
});

async function routeFixture(entry: string, context: Awaited<ReturnType<typeof fixture>>, session: unknown) {
  const result = await build({
    absWorkingDir: fileURLToPath(new URL("..", import.meta.url)), entryPoints: [entry],
    bundle: true, platform: "node", format: "cjs", packages: "external", write: false,
    plugins: [{ name: "payroll-api-fixture", setup(bundle) {
      bundle.onResolve({ filter: /^(?:@\/lib\/(?:auth|payroll-import|payroll-pdf|payroll-private-storage|notifications)|next\/server)$/ }, ({ path }) => ({ path, namespace: "fixture" }));
      bundle.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => {
        const content: Record<string, string> = {
          "@/lib/auth": "export const auth=async()=>fixture.session;",
          "@/lib/payroll-import": "export const {boundedPayrollForm,cleanExpiredPayrollSources,payrollActor,PayrollImportError,payrollImportResponse,preparePayrollImport,requirePayrollOrigin,discardPayrollImport,payrollPreview,readPayrollImport,runPayrollPublication,startPayrollPublication}=fixture.api;",
          "@/lib/payroll-pdf": "export const PayrollPdfError=fixture.PayrollPdfError;",
          "@/lib/payroll-private-storage": "export const downloadPayrollPrivatePdf=async()=>fixture.source;",
          "@/lib/notifications": "export const deliverExistingNotification=async(n)=>fixture.world.deliveries.push(n);",
          "next/server": "export const after=(fn)=>fixture.after.push(fn);",
        };
        return { contents: content[path], loader: "js" };
      });
    } }],
  });
  const value = { api: context.api, session, source, world: context.world, PayrollPdfError, after: [] as Array<() => Promise<void>> };
  const mod = { exports: {} as { GET: (r: Request, c: any) => Promise<Response>; POST: (r: Request, c: any) => Promise<Response>; DELETE: (r: Request, c: any) => Promise<Response> } };
  new Function("require", "module", "exports", "fixture", result.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports, value);
  return { route: mod.exports, after: value.after };
}

test("the actual API routes reject anonymous and employee access, and source reads remain uploader-only", async () => {
  const context = await fixture();
  const routePaths = ["app/api/documents/payroll-imports/route.ts", "app/api/documents/payroll-imports/[id]/publish/route.ts", "app/api/documents/payroll-imports/[id]/source/route.ts"];
  for (const [session, status] of [[null, 401], [{ user: { id: ACTOR, role: "DIPENDENTE" } }, 403]] as const) {
    for (const path of routePaths) {
      const { route } = await routeFixture(path, context, session);
      const response = path.includes("source")
        ? await route.GET(new Request("https://staff.example.test/source"), { params: Promise.resolve({ id: ID }) })
        : await route.POST(new Request("https://staff.example.test/upload", { method: "POST" }), { params: Promise.resolve({ id: ID }) });
      assert.equal(response.status, status);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
    }
  }
  const original = context.world.settings.get(KEY);
  context.world.settings.set(KEY, { ...original, ownerId: "another-admin" });
  const { route } = await routeFixture(routePaths[2], context, { user: { id: ACTOR, role: "ADMIN" } });
  assert.equal((await route.GET(new Request("https://staff.example.test/source"), { params: Promise.resolve({ id: ID }) })).status, 404);
  assert.equal(context.world.docs.length, 0);
});

test("the actual publication route streams progress and schedules delivery only after atomic saves", async () => {
  const context = await fixture();
  const { route, after } = await routeFixture("app/api/documents/payroll-imports/[id]/publish/route.ts", context, { user: { id: ACTOR, role: "ADMIN" } });
  const response = await route.POST(new Request("http://0.0.0.0:80/api/documents/payroll-imports/publish", {
    method: "POST", headers: { "content-type": "application/json", origin: "https://staff-paradise.tech" },
    body: JSON.stringify({ assignments: context.assignments, confirmReviewed: true }),
  }), { params: Promise.resolve({ id: ID }) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/x-ndjson");
  const events = (await response.text()).trim().split("\n").map(line => JSON.parse(line));
  assert.deepEqual(events.map(event => event.type), ["progress", "progress", "complete"]);
  assert.equal(context.world.docs.length, 2);
  assert.equal(context.world.notifications.length, 2);
  assert.equal(context.world.deliveries.length, 0);
  for (const delivery of after) await delivery();
  assert.equal(context.world.deliveries.length, 2);
});

test("multipart upload is bounded before parsing and the analysis route never delivers the original", async () => {
  const context = await fixture();
  const { route } = await routeFixture("app/api/documents/payroll-imports/route.ts", context, { user: { id: ACTOR, role: "ADMIN" } });
  const huge = new Request("https://staff.example.test/upload", { method: "POST", headers: { "content-type": "multipart/form-data; boundary=fixture", "content-length": String(16 * 1024 * 1024) }, body: "unused" });
  assert.equal((await route.POST(huge, {})).status, 413);
  const data = new FormData();
  data.set("file", new File([source], "cedolini.pdf", { type: "application/pdf" }));
  data.set("month", "11"); data.set("year", "2026"); data.set("salonId", "duomo");
  const response = await route.POST(new Request("http://0.0.0.0:80/api/documents/payroll-imports", {
    method: "POST", headers: { origin: "https://www.staff-paradise.tech" }, body: data,
  }), {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.workers.map((worker: any) => worker.id), ["luca"]);
  assert.equal(body.pages[0].userId, null);
  assert.equal(context.world.docs.length, 0);
  assert.equal(context.world.notifications.length, 0);
});

test("all payroll mutation routes reject cross-site requests before changing a draft or delivering anything", async () => {
  const context = await fixture();
  for (const path of ["app/api/documents/payroll-imports/route.ts", "app/api/documents/payroll-imports/[id]/publish/route.ts", "app/api/documents/payroll-imports/[id]/route.ts"]) {
    const { route } = await routeFixture(path, context, { user: { id: ACTOR, role: "ADMIN" } });
    const request = new Request("http://0.0.0.0:80/api/documents/payroll-imports", {
      method: path.endsWith("/[id]/route.ts") ? "DELETE" : "POST", headers: { origin: "https://evil.example.test" },
    });
    const response = await (request.method === "DELETE" ? route.DELETE : route.POST)(request, { params: Promise.resolve({ id: ID }) });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, "Richiesta non autorizzata.");
  }
  assert.equal(context.world.docs.length, 0);
  assert.equal(context.world.notifications.length, 0);
  assert.equal(context.world.uploads.length, 0);
  assert.deepEqual(context.world.trashed, []);
  assert.equal(context.world.settings.get(KEY).sourceId, "original-private");
});
