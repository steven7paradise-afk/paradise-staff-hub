import { AppShell } from "@/components/app-shell";
import { MonthlySchedulePlanner } from "@/components/monthly-schedule-planner";
import { auth } from "@/lib/auth";
import { canEditPlanning, canViewPlanning, normalizePlanningAccess, PLANNING_ACCESS_KEY } from "@/lib/planning-access";
import { prisma } from "@/lib/prisma";
import { canAccessForUser, canEditForUser, type Role } from "@/lib/roles";
import { planningMonthWindow } from "@/lib/schedule-visibility";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function SchedulesPage({ searchParams }: { searchParams: Promise<{ month?: string; location?: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const role = session.user.role as Role;

  const accessUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, role: true, mansione: true, access_list: true },
  });
  const accessSetting = await prisma.setting.findUnique({ where: { key: PLANNING_ACCESS_KEY } });
  const planningAccess = normalizePlanningAccess(accessSetting?.value);
  const canViewByPagePermission = accessUser ? await canAccessForUser(prisma, "/schedules", accessUser) : false;
  if (!canViewByPagePermission && !canViewPlanning(role, session.user.id, planningAccess)) redirect("/dashboard");

  const userCanEditPlanning = canEditPlanning(role) || (accessUser ? await canEditForUser(prisma, "/schedules", accessUser) : false);
  const isEmployee = role === "DIPENDENTE";
  const params = await searchParams;
  const planning = planningMonthWindow(
    typeof params.month === "string" ? params.month : undefined,
    new Date(),
    isEmployee ? planningAccess.nextMonthVisible : undefined,
  );
  const [employees, locations, categories, entries, workerOverrides, workersOrderSetting] = await Promise.all([
    prisma.user.findMany({
      where: {
        active: true,
        NOT: {
          OR: [
            {
              mansione: {
                in: ["exdipendenti", "ex dipendente", "ex dipendenti", "ex-dipendente", "ex-dipendenti"],
                mode: "insensitive"
              }
            },
            {
              employee_status: {
                in: ["ex dipendente", "exdipendenti", "ex dipendenti", "ex-dipendente", "ex-dipendenti"],
                mode: "insensitive"
              }
            }
          ]
        }
      },
      orderBy: { name: "asc" },
    }),
    prisma.location.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
    }),
    prisma.scheduleCategory.findMany({
      where: { active: true },
      orderBy: { created_at: "asc" },
    }),
    prisma.scheduleEntry.findMany({
      where: {
        date: { gte: planning.start, lt: planning.end },
      },
    }),
    prisma.scheduleWorkerOverride.findMany(),
    prisma.setting.findUnique({ where: { key: "schedules_workers_order" } }),
  ]);

  return (
    <AppShell
      title="Planning turni"
      subtitle="Crea e controlla i turni dello staff, salone per salone."
    >
      <MonthlySchedulePlanner
        initialWorkersOrder={Array.isArray(workersOrderSetting?.value) ? (workersOrderSetting.value as string[]) : []}
        employees={employees.map((employee) => ({
          id: employee.id,
          name: employee.name,
          active: employee.active,
          role: employee.role,
          locationId: employee.sede_id,
        }))}
        locations={locations.map((location) => ({
          id: location.id,
          name: location.name,
          active: location.active,
        }))}
        savedCategories={categories.map((category) => ({
          id: category.id,
          name: category.name,
          code: category.code,
          color: category.color,
          textColor: category.text_color,
          startTime: category.start_time ?? undefined,
          endTime: category.end_time ?? undefined,
          editableTime: category.editable_time,
          locationId: category.location_id,
        }))}
        entries={entries.map((entry) => ({
          userId: entry.user_id,
          locationId: entry.location_id,
          categoryId: entry.category_id,
          date: entry.date.toISOString(),
          startTime: entry.start_time ?? undefined,
          endTime: entry.end_time ?? undefined,
        }))}
        savedExtraWorkers={workerOverrides.map((override) => ({
          locationId: override.location_id,
          userId: override.user_id,
        }))}
        canManageCategories={userCanEditPlanning}
        canEditPlanning={userCanEditPlanning}
        key={planning.start.toISOString()}
        initialMonth={planning.month}
        initialYear={planning.year}
        initialLocation={locations.find((location) => location.id === params.location)?.id}
        allowedMonths={planning.allowedMonths}
      />
    </AppShell>
  );
}
