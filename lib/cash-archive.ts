import type { CashClosing, Prisma } from "@prisma/client";

export const archivePrefix = (date: string) => `cash_closing_archive:${date}:`;
export const isCashAdmin = (role?: string | null) => ["ZERO", "SUPER_ADMIN", "ADMIN"].includes(role ?? "");

type Snapshot = Omit<CashClosing, "date" | "signed_at" | "created_at" | "updated_at"> & {
  date: string; signed_at: string; created_at: string; updated_at: string;
};

type Archive = {
  record: Snapshot;
  location: string;
  remaining: string;
  actor: string;
  actorId: string;
  reason: string;
  archivedAt: string;
  restoredAt?: string;
};

export function readArchive(value: Prisma.JsonValue): Archive | null {
  if (!value || typeof value !== "object" || Array.isArray(value) || !value.record || value.restoredAt) return null;
  return value as unknown as Archive;
}

export type CashSubmission = {
  id: string;
  locationId: string;
  location: string;
  signer: string;
  amount: number;
  created: string;
  updated: string;
  archive?: { key: string; actor: string; reason: string; remaining: string };
};

export function submission(row: CashClosing | Snapshot, location: string): CashSubmission {
  return {
    id: row.id, locationId: row.location_id, location, signer: row.signature_name, amount: row.withdrawn,
    created: new Date(row.created_at).toISOString(), updated: new Date(row.updated_at).toISOString(),
  };
}

export function version(rows: CashSubmission[]) {
  return JSON.stringify(rows.map(row => [row.id, row.updated]).sort(([a],[b]) => a.localeCompare(b)));
}

export function countedSubmission(rows: CashSubmission[]) {
  return rows.reduce<CashSubmission | undefined>((latest, row) =>
    !latest || row.created > latest.created || (row.created === latest.created && row.id > latest.id) ? row : latest, undefined);
}
