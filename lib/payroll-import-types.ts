export type PayrollImportWorker = {
  id: string;
  name: string;
  active: boolean;
  location: { id: string; name: string } | null;
  alreadyUploaded: boolean;
};

export type PayrollImportPage = {
  page: number;
  userId: string | null;
  match: "fiscal_code" | "name" | "ambiguous" | "unmatched" | "no_text";
};

export type PayrollImportPreview = {
  id: string;
  filename: string;
  month: number;
  year: number;
  salonId: string;
  pageCount: number;
  pages: PayrollImportPage[];
  workers: PayrollImportWorker[];
  expiresAt: string;
  completed: boolean;
};

export type PayrollImportAssignment = { page: number; userId: string | null };

export type PayrollImportEvent =
  | { type: "progress"; userId: string; name: string; status: "saved" | "already_present"; documentId: string; done: number; total: number }
  | { type: "complete"; saved: number; alreadyPresent: number; total: number }
  | { type: "error"; message: string };
