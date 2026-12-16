import { google, type drive_v3 } from "googleapis";
import { Readable } from "node:stream";
import { getPrivateKey } from "./google-drive";

const MAX_PDF_BYTES = 15 * 1024 * 1024;
const FOLDER_MIME = "application/vnd.google-apps.folder";
const FOLDER_NAME = "Cedolini riservati Staff Hub";
const PAYROLL_MARKER = "v1";
const MAX_ANCESTOR_DEPTH = 8;
const PROVIDER_TIMEOUT_MS = 30_000;
const PRIVATE_STORAGE_ERROR = "Archivio cedolini riservati non disponibile. Verifica la cartella privata di Google Drive.";

type DriveFile = drive_v3.Schema$File;

function storageError() {
  // Never propagate provider errors, document contents or authentication data.
  return new Error(PRIVATE_STORAGE_ERROR);
}

function validFileId(value: string) {
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(value)) throw storageError();
  return value;
}

function rootFolderId() {
  const configured = process.env.GOOGLE_DRIVE_PAYROLL_FOLDER_ID?.trim()
    || process.env.GOOGLE_DRIVE_DOCUMENTS_FOLDER_ID?.trim()
    || "0ABkOsn4uZjSQUk9PVA";
  return validFileId(configured);
}

function client() {
  const email = process.env.DRIVE_SERVICE_ACCOUNT_EMAIL || process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = getPrivateKey();
  if (!email || !key) throw storageError();
  const auth = new google.auth.JWT({ email, key, scopes: ["https://www.googleapis.com/auth/drive"] });
  return google.drive({ version: "v3", auth });
}

async function fileMetadata(drive: drive_v3.Drive, id: string, allowTrashed = false): Promise<DriveFile> {
  const response = await drive.files.get({
    fileId: validFileId(id),
    fields: "id,mimeType,parents,trashed,appProperties,size",
    supportsAllDrives: true,
  }, { timeout: PROVIDER_TIMEOUT_MS });
  if (response.data.id !== id || (!allowTrashed && response.data.trashed)) throw storageError();
  return response.data;
}

async function requireRestrictedPermissions(drive: drive_v3.Drive, fileId: string) {
  let pageToken: string | undefined;
  const seenTokens = new Set<string>();
  do {
    const response = await drive.permissions.list({
      fileId,
      supportsAllDrives: true,
      pageSize: 100,
      pageToken,
      fields: "nextPageToken,permissions(type,role,deleted,permissionDetails(inherited,inheritedFrom))",
    }, { timeout: PROVIDER_TIMEOUT_MS });
    const permissions = response.data.permissions;
    if (!Array.isArray(permissions) || permissions.some(permission => !permission.deleted &&
      (!permission.type || permission.type === "anyone" || permission.type === "domain"))) {
      throw storageError();
    }
    pageToken = response.data.nextPageToken || undefined;
    if (pageToken && seenTokens.has(pageToken)) throw storageError();
    if (pageToken) seenTokens.add(pageToken);
  } while (pageToken);
}

/** Check every parent, including inherited broad access, without changing any ACL. */
async function requirePrivateTree(drive: drive_v3.Drive, fileId: string): Promise<DriveFile> {
  const visited = new Map<string, DriveFile>();
  const path = new Set<string>();
  async function visit(id: string, depth: number): Promise<DriveFile> {
    if (depth > MAX_ANCESTOR_DEPTH || path.has(id)) throw storageError();
    const known = visited.get(id);
    if (known) return known;
    path.add(id);
    const file = await fileMetadata(drive, id);
    await requireRestrictedPermissions(drive, id);
    for (const parent of file.parents ?? []) {
      const ancestor = await visit(parent, depth + 1);
      if (ancestor.mimeType !== FOLDER_MIME) throw storageError();
    }
    path.delete(id);
    visited.set(id, file);
    return file;
  }
  return visit(fileId, 0);
}

async function privatePayrollFolder(drive: drive_v3.Drive) {
  const rootId = rootFolderId();
  const root = await requirePrivateTree(drive, rootId);
  if (root.mimeType !== FOLDER_MIME) throw storageError();

  const candidates: DriveFile[] = [];
  let pageToken: string | undefined;
  const seenTokens = new Set<string>();
  do {
    const result = await drive.files.list({
      q: `'${rootId}' in parents and name = '${FOLDER_NAME}' and mimeType = '${FOLDER_MIME}' and trashed = false`,
      fields: "nextPageToken,files(id)",
      pageSize: 100,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    }, { timeout: PROVIDER_TIMEOUT_MS });
    if (!Array.isArray(result.data.files)) throw storageError();
    candidates.push(...result.data.files);
    if (candidates.length > 1) throw storageError();
    pageToken = result.data.nextPageToken || undefined;
    if (pageToken && seenTokens.has(pageToken)) throw storageError();
    if (pageToken) seenTokens.add(pageToken);
  } while (pageToken);

  let folderId = candidates[0]?.id;
  if (!folderId) {
    const created = await drive.files.create({
      requestBody: {
        name: FOLDER_NAME,
        mimeType: FOLDER_MIME,
        parents: [rootId],
        appProperties: { staffPayrollFolder: PAYROLL_MARKER },
      },
      fields: "id",
      supportsAllDrives: true,
    }, { timeout: PROVIDER_TIMEOUT_MS });
    folderId = created.data.id;
  }
  if (!folderId) throw storageError();
  const folder = await requirePrivateTree(drive, folderId);
  if (folder.mimeType !== FOLDER_MIME || folder.parents?.length !== 1 || folder.parents[0] !== rootId) throw storageError();
  return folderId;
}

function pdfBytes(bytes: Uint8Array) {
  if (!bytes.byteLength || bytes.byteLength > MAX_PDF_BYTES || Buffer.from(bytes.subarray(0, 5)).toString("ascii") !== "%PDF-") {
    throw new Error("Carica un PDF valido fino a 15 MB.");
  }
}

function pdfFileName(filename: string) {
  const name = filename.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
  const stem = name.replace(/\.pdf$/i, "").trim();
  return `${stem || "Cedolino"}.pdf`;
}

function requirePayrollFile(file: DriveFile) {
  if (file.mimeType !== "application/pdf" || file.appProperties?.staffPayroll !== PAYROLL_MARKER) throw storageError();
}

export async function uploadPayrollPrivatePdf(bytes: Uint8Array, filename: string): Promise<{ id: string; url: string }> {
  pdfBytes(bytes);
  try {
    const drive = client();
    const folderId = await privatePayrollFolder(drive);
    const response = await drive.files.create({
      requestBody: {
        name: pdfFileName(filename),
        parents: [folderId],
        appProperties: { staffPayroll: PAYROLL_MARKER },
      },
      media: { mimeType: "application/pdf", body: Readable.from([bytes]) },
      fields: "id",
      supportsAllDrives: true,
    }, { timeout: PROVIDER_TIMEOUT_MS });
    const fileId = response.data.id;
    if (!fileId) throw storageError();
    try {
      const file = await requirePrivateTree(drive, fileId);
      requirePayrollFile(file);
      if (file.parents?.length !== 1 || file.parents[0] !== folderId) throw storageError();
    } catch {
      // Only this newly created artifact is moved to recoverable trash.
      await trashOwnedPayrollFile(drive, fileId).catch(() => undefined);
      throw storageError();
    }
    return { id: fileId, url: `https://drive.google.com/file/d/${fileId}/view` };
  } catch {
    throw storageError();
  }
}

export async function downloadPayrollPrivatePdf(fileId: string): Promise<Uint8Array> {
  try {
    const drive = client();
    const file = await requirePrivateTree(drive, validFileId(fileId));
    requirePayrollFile(file);
    const size = Number(file.size);
    if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_PDF_BYTES) throw storageError();
    const response = await drive.files.get({ fileId, alt: "media", supportsAllDrives: true }, { responseType: "stream", timeout: PROVIDER_TIMEOUT_MS });
    const stream = response.data;
    const deadline = setTimeout(() => stream.destroy(storageError()), PROVIDER_TIMEOUT_MS);
    const chunks: Buffer[] = [];
    let length = 0;
    try {
      for await (const chunk of stream) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        length += bytes.byteLength;
        if (length > MAX_PDF_BYTES) throw storageError();
        chunks.push(bytes);
      }
    } finally {
      clearTimeout(deadline);
      stream.destroy();
    }
    const bytes = Buffer.concat(chunks);
    if (bytes.byteLength !== size) throw storageError();
    pdfBytes(bytes);
    return bytes;
  } catch {
    throw storageError();
  }
}

async function trashOwnedPayrollFile(drive: drive_v3.Drive, fileId: string) {
  const file = await fileMetadata(drive, validFileId(fileId), true);
  requirePayrollFile(file);
  if (file.trashed) return;
  await drive.files.update({ fileId, requestBody: { trashed: true }, fields: "id", supportsAllDrives: true }, { timeout: PROVIDER_TIMEOUT_MS });
}

export async function trashPayrollPrivatePdf(fileId: string): Promise<void> {
  try {
    await trashOwnedPayrollFile(client(), fileId);
  } catch {
    throw storageError();
  }
}
