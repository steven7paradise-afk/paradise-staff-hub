import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { auth } from "@/lib/auth";
import {
  appointmentSalonForPC,
  appointmentsPcCookieName,
  appointmentsPcWorkerCookieName,
  checkPCAuthorization,
  findAppointmentPcWorker,
} from "@/lib/appointments-pc-auth";
import { appointmentPcReceptionCookieName } from "@/lib/appointment-pc-reception-session";
import { findAppointmentPcReceptionOperator } from "@/lib/appointment-pc-reception-operator";
import { hairStock } from "@/lib/hair-stock-server";
import StockFinder from "./stock-finder";

export const dynamic = "force-dynamic";
export const metadata = { title: "Magazzino · Repubblica" };
export default async function Page({
  params,
}: {
  params: Promise<{ salone: string }>;
}) {
  if ((await params).salone !== "repubblica") notFound();
  const [session, jar] = await Promise.all([auth(), cookies()]);
  const admin = Boolean(
    session?.user?.id &&
    ["ZERO", "SUPER_ADMIN", "ADMIN"].includes(session.user.role),
  );
  let display = null;
  if (!admin) {
    const token = jar.get(appointmentsPcCookieName)?.value;
    const pc = await checkPCAuthorization(token);
    if (!pc || (await appointmentSalonForPC(pc.locationId)) !== "repubblica")
      redirect("/appointments/repubblica");
    const operator =
      pc.accessMode === "reception"
        ? await findAppointmentPcReceptionOperator(
            pc,
            token,
            jar.get(appointmentPcReceptionCookieName)?.value,
          )
        : await findAppointmentPcWorker(
            pc.locationId,
            "repubblica",
            jar.get(appointmentsPcWorkerCookieName)?.value,
          );
    if (!operator || ("arrivalOnly" in operator && operator.arrivalOnly) || ("office" in operator && operator.office))
      redirect("/appointments/repubblica");
    display = { name: operator.name || "Staff", photo_url: null };
  }
  const stock = await hairStock().catch(() => null);
  return (
    <AppShell
      title="Magazzino"
      agendaMenu={admin ? "salon" : undefined}
      hideDesktopControls
      edgeToEdgeMain
      pcMode={!admin}
      pcSalon="repubblica"
      pcDisplayUser={display}
      hideHeader
    >
      <StockFinder stock={stock} />
    </AppShell>
  );
}
