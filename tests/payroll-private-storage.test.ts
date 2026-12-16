import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "esbuild";

const ROOT = "fixture-private-root";
const FOLDER = "fixture-payroll-folder";
const FILE = "fixture-payroll-file";
const PDF = Buffer.from("%PDF-1.7\nSynthetic private payroll fixture\n%%EOF");
const folderMime = "application/vnd.google-apps.folder";

type Metadata = {
  id: string;
  mimeType: string;
  parents?: string[];
  appProperties?: Record<string, string>;
  size?: string;
  trashed?: boolean;
};
type Permission = { type?: string; role?: string; deleted?: boolean; permissionDetails?: Array<{ inherited: boolean; inheritedFrom: string }> };
type StorageModule = {
  uploadPayrollPrivatePdf(bytes: Uint8Array, name: string): Promise<{ id: string; url: string }>;
  downloadPayrollPrivatePdf(id: string): Promise<Uint8Array>;
  trashPayrollPrivatePdf(id: string): Promise<void>;
};

async function fixture() {
  const metadata = new Map<string, Metadata>([
    [ROOT, { id: ROOT, mimeType: folderMime, parents: [] }],
    [FOLDER, { id: FOLDER, mimeType: folderMime, parents: [ROOT] }],
    [FILE, { id: FILE, mimeType: "application/pdf", parents: [FOLDER], appProperties: { staffPayroll: "v1" }, size: String(PDF.length) }],
  ]);
  const permissions = new Map<string, Permission[][]>();
  const calls = { get: [] as string[], permissionList: [] as string[], create: [] as Array<Record<string, unknown>>, update: [] as Array<Record<string, unknown>>, media: 0, permissionCreate: 0 };
  const state = {
    metadata, permissions, calls,
    env: { GOOGLE_DRIVE_PAYROLL_FOLDER_ID: ROOT, DRIVE_SERVICE_ACCOUNT_EMAIL: "fixture@example.invalid" } as Record<string, string>,
    folderExists: true,
    fileListPages: undefined as string[][] | undefined,
    mediaBytes: PDF as Uint8Array,
    failPermissionList: false,
    makeCreatedFilePublic: false,
    google: {} as Record<string, unknown>,
  };
  function providerOptions(options: { timeout?: number; responseType?: string }) {
    assert.equal(options?.timeout, 30_000, "Every provider request must have a bounded timeout");
  }
  const drive = {
    files: {
      async get({ fileId, alt }: { fileId: string; alt?: string }, options: { timeout?: number; responseType?: string }) {
        providerOptions(options);
        calls.get.push(fileId);
        if (alt === "media") { assert.equal(options.responseType, "stream"); calls.media++; return { data: Readable.from([state.mediaBytes]) }; }
        const file = metadata.get(fileId);
        if (!file) throw new Error("Synthetic provider detail must not escape");
        return { data: { ...file } };
      },
      async list({ pageToken, q }: { pageToken?: string; q: string }, options: { timeout?: number }) {
        providerOptions(options);
        assert.ok(q.includes(`'${state.env.GOOGLE_DRIVE_PAYROLL_FOLDER_ID || state.env.GOOGLE_DRIVE_DOCUMENTS_FOLDER_ID || "0ABkOsn4uZjSQUk9PVA"}' in parents`));
        const pages = state.fileListPages ?? [state.folderExists ? [FOLDER] : []];
        const index = Number(pageToken ?? 0);
        return { data: { files: pages[index].map(id => ({ id })), ...(index + 1 < pages.length ? { nextPageToken: String(index + 1) } : {}) } };
      },
      async create(request: { requestBody: Record<string, unknown>; media?: { body: Readable } }, options: { timeout?: number }) {
        providerOptions(options);
        calls.create.push(request.requestBody);
        if (request.requestBody.mimeType === folderMime) {
          metadata.set(FOLDER, { id: FOLDER, mimeType: folderMime, parents: request.requestBody.parents as string[] });
          state.folderExists = true;
          return { data: { id: FOLDER } };
        }
        assert.ok(request.media);
        const chunks = [];
        for await (const chunk of request.media.body) chunks.push(Buffer.from(chunk));
        const bytes = Buffer.concat(chunks);
        assert.deepEqual(bytes, PDF);
        metadata.set(FILE, { id: FILE, mimeType: "application/pdf", parents: request.requestBody.parents as string[], appProperties: request.requestBody.appProperties as Record<string, string>, size: String(bytes.length) });
        if (state.makeCreatedFilePublic) permissions.set(FILE, [[{ type: "anyone", role: "reader" }]]);
        return { data: { id: FILE } };
      },
      async update(request: { fileId: string; requestBody: Record<string, unknown> }, options: { timeout?: number }) {
        providerOptions(options);
        calls.update.push(request);
        Object.assign(metadata.get(request.fileId)!, request.requestBody);
        return { data: { id: request.fileId } };
      },
    },
    permissions: {
      async list({ fileId, pageToken }: { fileId: string; pageToken?: string }, options: { timeout?: number }) {
        providerOptions(options);
        calls.permissionList.push(fileId);
        if (state.failPermissionList) throw new Error("Synthetic permission-service exception");
        const pages = permissions.get(fileId) ?? [[{ type: "user", role: "owner" }]];
        const index = Number(pageToken ?? 0);
        return { data: { permissions: pages[index], ...(index + 1 < pages.length ? { nextPageToken: String(index + 1) } : {}) } };
      },
      async create() { calls.permissionCreate++; throw new Error("Permission creation is forbidden"); },
    },
  };
  state.google = { auth: { JWT: class {} }, drive: () => drive };
  const result = await build({
    absWorkingDir: fileURLToPath(new URL("..", import.meta.url)),
    entryPoints: ["lib/payroll-private-storage.ts"],
    bundle: true, platform: "node", format: "cjs", packages: "external", write: false,
    plugins: [{ name: "private-payroll-storage-fixture", setup(bundle) {
      bundle.onResolve({ filter: /^(googleapis|\.\/google-drive)$/ }, ({ path }) => ({ path, namespace: "fixture" }));
      bundle.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
        contents: path === "googleapis" ? "export const google = fixture.google;" : "export const getPrivateKey = () => 'synthetic-fixture-key';",
        loader: "js",
      }));
    } }],
  });
  const loaded = { exports: {} as StorageModule };
  new Function("require", "module", "exports", "fixture", "process", result.outputFiles[0].text)(createRequire(import.meta.url), loaded, loaded.exports, state, { env: state.env });
  return { ...state, api: loaded.exports, state, drive };
}

test("private upload checks root, folder and created PDF without granting public permissions", async () => {
  const { api, calls } = await fixture();
  assert.deepEqual(await api.uploadPayrollPrivatePdf(PDF, "Cedolino.pdf"), { id: FILE, url: `https://drive.google.com/file/d/${FILE}/view` });
  assert.ok(calls.permissionList.includes(ROOT));
  assert.ok(calls.permissionList.includes(FOLDER));
  assert.ok(calls.permissionList.includes(FILE));
  assert.equal(calls.permissionCreate, 0);
  assert.equal(calls.create.length, 1);
  assert.deepEqual(calls.create[0].appProperties, { staffPayroll: "v1" });
  assert.deepEqual(calls.create[0].parents, [FOLDER]);
});

test("a dedicated private folder is created without ACL changes and verified before uploading", async () => {
  const { api, state, calls } = await fixture();
  state.folderExists = false;
  await api.uploadPayrollPrivatePdf(PDF, "Cedolino.pdf");
  assert.equal(calls.create.length, 2);
  assert.equal(calls.create[0].name, "Cedolini riservati Staff Hub");
  assert.equal(calls.create[0].mimeType, folderMime);
  assert.deepEqual(calls.create[0].parents, [ROOT]);
  assert.equal(calls.permissionCreate, 0);
});

test("broad root, ancestor and paginated inherited permissions fail before any write", async () => {
  for (const type of ["anyone", "domain"]) {
    const { api, metadata, permissions, calls } = await fixture();
    const ancestor = "fixture-root-ancestor";
    metadata.get(ROOT)!.parents = [ancestor];
    metadata.set(ancestor, { id: ancestor, mimeType: folderMime, parents: [] });
    permissions.set(ancestor, [[{ type: "user", role: "writer" }], [{ type, role: "reader", permissionDetails: [{ inherited: true, inheritedFrom: "fixture-parent-ancestor" }] }]]);
    await assert.rejects(api.uploadPayrollPrivatePdf(PDF, "Cedolino.pdf"), /Archivio cedolini riservati/);
    assert.equal(calls.create.length, 0);
    assert.equal(calls.permissionList.filter(id => id === ancestor).length, 2);
  }
});

test("an existing broad folder is rejected and public created artifacts are put in recoverable trash", async () => {
  const unsafe = await fixture();
  unsafe.permissions.set(FOLDER, [[{ type: "anyone", role: "reader" }]]);
  await assert.rejects(unsafe.api.uploadPayrollPrivatePdf(PDF, "Cedolino.pdf"));
  assert.equal(unsafe.calls.create.length, 0);
  const raced = await fixture();
  raced.state.makeCreatedFilePublic = true;
  await assert.rejects(raced.api.uploadPayrollPrivatePdf(PDF, "Cedolino.pdf"));
  assert.equal(raced.calls.update.length, 1);
  assert.deepEqual(raced.calls.update[0], { fileId: FILE, requestBody: { trashed: true }, fields: "id", supportsAllDrives: true });
});

test("missing permission visibility, ancestry cycles and an ancestry beyond eight levels fail closed", async () => {
  const unavailable = await fixture();
  unavailable.state.failPermissionList = true;
  await assert.rejects(unavailable.api.uploadPayrollPrivatePdf(PDF, "Cedolino.pdf"), error => error instanceof Error && !error.message.includes("Synthetic"));
  assert.equal(unavailable.calls.create.length, 0);
  const cycle = await fixture();
  cycle.metadata.get(ROOT)!.parents = [ROOT];
  await assert.rejects(cycle.api.uploadPayrollPrivatePdf(PDF, "Cedolino.pdf"));
  assert.equal(cycle.calls.create.length, 0);
  const deep = await fixture();
  let parent = ROOT;
  for (let index = 0; index < 9; index++) {
    const id = `fixture-ancestor-${index}`;
    deep.metadata.get(parent)!.parents = [id];
    deep.metadata.set(id, { id, mimeType: folderMime, parents: [] });
    parent = id;
  }
  await assert.rejects(deep.api.uploadPayrollPrivatePdf(PDF, "Cedolino.pdf"));
  assert.equal(deep.calls.create.length, 0);
});

test("upload validates PDF size before transport and honors the explicit private root", async () => {
  const { api, calls, state } = await fixture();
  await assert.rejects(api.uploadPayrollPrivatePdf(Buffer.from("not a PDF"), "file.pdf"));
  await assert.rejects(api.uploadPayrollPrivatePdf(new Uint8Array(15 * 1024 * 1024 + 1), "file.pdf"));
  assert.equal(calls.get.length, 0);
  state.env.GOOGLE_DRIVE_PAYROLL_FOLDER_ID = "https://example.invalid/unsafe-folder";
  await assert.rejects(api.uploadPayrollPrivatePdf(PDF, "file.pdf"));
  assert.equal(calls.create.length, 0);
});

test("download requires the payroll marker, restricted ancestry and a bounded matching PDF stream", async () => {
  const good = await fixture();
  assert.deepEqual(Buffer.from(await good.api.downloadPayrollPrivatePdf(FILE)), PDF);
  assert.equal(good.calls.media, 1);
  const other = await fixture();
  other.metadata.get(FILE)!.appProperties = {};
  await assert.rejects(other.api.downloadPayrollPrivatePdf(FILE));
  assert.equal(other.calls.media, 0);
  const publicParent = await fixture();
  publicParent.permissions.set(ROOT, [[{ type: "domain", role: "reader" }]]);
  await assert.rejects(publicParent.api.downloadPayrollPrivatePdf(FILE));
  assert.equal(publicParent.calls.media, 0);
  const oversize = await fixture();
  oversize.state.mediaBytes = new Uint8Array(15 * 1024 * 1024 + 1);
  await assert.rejects(oversize.api.downloadPayrollPrivatePdf(FILE));
  const mismatch = await fixture();
  mismatch.metadata.get(FILE)!.size = String(PDF.length + 1);
  await assert.rejects(mismatch.api.downloadPayrollPrivatePdf(FILE));
});

test("trash only accepts owned payroll PDFs and never deletes an arbitrary Drive file", async () => {
  const { api, metadata, calls } = await fixture();
  await api.trashPayrollPrivatePdf(FILE);
  assert.equal(calls.update.length, 1);
  metadata.get(FILE)!.appProperties = {};
  await assert.rejects(api.trashPayrollPrivatePdf(FILE));
  await assert.rejects(api.trashPayrollPrivatePdf("invalid/url"));
  assert.equal(calls.update.length, 1);
});

test("retrying trash is idempotent for a marked payroll PDF while an unmarked trashed file remains denied", async () => {
  const { api, metadata, calls } = await fixture();
  await api.trashPayrollPrivatePdf(FILE);
  assert.equal(metadata.get(FILE)?.trashed, true);
  await api.trashPayrollPrivatePdf(FILE);
  assert.equal(calls.update.length, 1, "A retry must not fail or repeat the remote mutation");
  await assert.rejects(api.downloadPayrollPrivatePdf(FILE), "A trashed payroll PDF must not become readable");
  metadata.get(FILE)!.appProperties = {};
  await assert.rejects(api.trashPayrollPrivatePdf(FILE), "Existing trash state cannot bypass ownership checks");
  assert.equal(calls.update.length, 1);
});
