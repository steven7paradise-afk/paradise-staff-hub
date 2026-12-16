import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { DocumentUpload } from "@/components/document-upload";
import { PayrollPdfImport } from "@/components/payroll-pdf-import";
import { DocumentsViewer, type DocumentRecord } from "@/components/documents-viewer";
import { auth } from "@/lib/auth";
import { attendanceMonthsFromDates } from "@/lib/payroll-status";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const allowedRoles = new Set(["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE"]);

export default async function CedoliniPage({
  searchParams,
}: {
  searchParams: Promise<{ employee?: string; type?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  
  if (!allowedRoles.has(session.user.role)) {
    redirect("/dashboard");
  }

  const params = await searchParams;

  const [documents, workers, activeLocations] = await Promise.all([
    prisma.document.findMany({
      include: { user: true },
      orderBy: { created_at: "desc" },
    }),
    prisma.user.findMany({
      where: { role: { notIn: ["ZERO", "SUPER_ADMIN"] } },
      select: {
        id: true,
        active: true,
        location: { select: { id: true, name: true } },
        name: true,
        role: true,
        mansione: true,
        photo_url: true,
        email: true,
        contract_start: true,
        contract_end: true,
        attendance_logs: {
          where: { type: "ENTRATA" },
          select: { date: true },
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.location.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const payrollLocations = Array.from(new Map([
    ...workers.flatMap(worker => worker.location ? [[worker.location.id, worker.location] as const] : []),
    ...activeLocations.map(location => [location.id, location] as const),
  ]).values()).sort((a, b) => a.name.localeCompare(b.name, "it"));

  const workerItems = workers.map(({
    attendance_logs: attendanceLogs,
    contract_start: contractStart,
    contract_end: contractEnd,
    ...worker
  }) => ({
    ...worker,
    contractStart: contractStart?.toISOString() ?? null,
    contractEnd: contractEnd?.toISOString() ?? null,
    workedMonths: attendanceMonthsFromDates(attendanceLogs.map((log) => log.date)),
  }));

  const documentItems: DocumentRecord[] = documents.map((document) => ({
    id: document.id,
    title: document.title,
    type: document.type,
    month: document.month,
    year: document.year,
    file_url: document.file_url,
    storage_path: document.storage_path,
    created_at: document.created_at.toISOString(),
    document_date: document.document_date?.toISOString() ?? null,
    user: {
      id: document.user.id,
      name: document.user.name,
      email: document.user.email,
      photo_url: document.user.photo_url ?? null,
    },
  }));

  return (
    <AppShell 
      title="Cedolini" 
      subtitle="Carica e gestisci i cedolini, contratti e documenti HR di tutti i collaboratori."
      hidePageHeaderOnMobile
    >
      <div className="administrative-night-page">
      <PayrollPdfImport locations={payrollLocations} />
      <div className="mb-6">
        <DocumentUpload workers={workerItems.filter(worker => worker.active)} />
      </div>
      
      <DocumentsViewer
        documents={documentItems}
        employeeView={false}
        workers={workerItems}
        initialWorkerId={params.employee ?? ""}
        initialType={params.type ?? "ALL"}
      />
      </div>
    </AppShell>
  );
}
