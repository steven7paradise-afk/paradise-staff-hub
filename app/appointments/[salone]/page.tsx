import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import AppointmentsPage from "@/components/appointments-page";
import { appointmentSalonUrl, normalizeAppointmentSalonSlug } from "@/lib/appointment-salon-url";
import { appointmentSalonForPC, appointmentsPcCookieName, appointmentsPcWorkerCookieName, checkPCAuthorization, findAppointmentPcWorker } from "@/lib/appointments-pc-auth";
import { AppointmentsKioskEntry } from "@/components/appointments-kiosk-entry";
import { auth } from "@/lib/auth";
import { appointmentStaffDisplayName } from "@/lib/appointment-staff-access";
import { appointmentPcArrivalCookieName } from "@/lib/appointment-pc-arrival-session";
import { findAppointmentPcArrivalOperator } from "@/lib/appointment-pc-arrival-operator";
import { appointmentPcReceptionCookieName } from "@/lib/appointment-pc-reception-session";
import { findAppointmentPcReceptionOperator } from "@/lib/appointment-pc-reception-operator";

export const dynamic = "force-dynamic";

export default async function SalonAppointmentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ salone?: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const resolvedParams = await params;
  const salone = normalizeAppointmentSalonSlug(resolvedParams.salone);
  if (!salone) notFound();

  const resolvedSearchParams = await searchParams;
  if (salone === "ufficio") {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(resolvedSearchParams)) {
      if (key === "salon" || key === "salone" || value === undefined) continue;
      for (const entry of Array.isArray(value) ? value : [value]) query.append(key, entry);
    }
    redirect(query.size ? `/appointments?${query}` : "/appointments");
  }
  const cookieStore = await cookies();
  const pcToken = cookieStore.get(appointmentsPcCookieName)?.value;
  const pcAuth = await checkPCAuthorization(pcToken);
  const session = await auth();
  const remoteTarget = typeof resolvedSearchParams.remoteTarget === "string" ? resolvedSearchParams.remoteTarget : "";
  const isAdministratorSession = Boolean(
    session?.user?.id && ["ZERO", "SUPER_ADMIN", "ADMIN"].includes(session.user.role),
  );
  const isAdminRemote = Boolean(remoteTarget && session?.user?.id && ["ZERO", "SUPER_ADMIN", "ADMIN"].includes(session.user.role));
  const pcSalon = pcAuth && !isAdminRemote ? await appointmentSalonForPC(pcAuth.locationId) : null;
  const forceProfileChoice = resolvedSearchParams.choose === "1";
  const requestedWorker = typeof resolvedSearchParams.worker === "string"
    ? resolvedSearchParams.worker.trim()
    : "";

  // A valid admin session owns the plain agenda URL even if an older worker cookie survives.
  const isPcNavigation = Boolean(pcAuth && (forceProfileChoice || requestedWorker));
  if (isAdministratorSession && !remoteTarget && !isPcNavigation) {
    return await AppointmentsPage({
      searchParams: Promise.resolve({ ...resolvedSearchParams, salone }),
      repubblicaBoard: salone === "repubblica",
      navigationBasePath: salone === "repubblica" ? appointmentSalonUrl(salone) : undefined,
    });
  }

  const selectedWorker = cookieStore.get(appointmentsPcWorkerCookieName)?.value;
  const receptionMode = pcAuth?.accessMode === "reception" && !isAdminRemote;
  const receptionOperator = receptionMode && pcAuth
    ? await findAppointmentPcReceptionOperator(pcAuth, pcToken, cookieStore.get(appointmentPcReceptionCookieName)?.value)
    : null;
  const arrivalOperator = !receptionMode && pcAuth && pcSalon === "repubblica"
    ? await findAppointmentPcArrivalOperator(pcAuth.locationId, pcToken, cookieStore.get(appointmentPcArrivalCookieName)?.value)
    : null;
  const arrivalOnly = !selectedWorker && arrivalOperator?.arrivalOnly === true;
  const selectedWorkerRecord = arrivalOperator?.office && arrivalOperator.id === selectedWorker ? arrivalOperator : pcAuth
    ? await findAppointmentPcWorker(pcAuth.locationId, pcSalon, selectedWorker).catch(() => null)
    : null;

  // A PIN operator retains only this authorized PC's salon, including admins.
  if (pcAuth && !isAdminRemote) {
    if (!pcSalon) notFound();
    if (salone !== pcSalon) redirect(`${appointmentSalonUrl(pcSalon)}${forceProfileChoice ? "?choose=1" : ""}`);
  }

  if (!pcAuth && !isAdminRemote) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#FCE6EF] p-6 text-center text-neutral-900">
        <section className="w-full max-w-md rounded-[28px] border border-[#F4C9D9] bg-white p-8 shadow-2xl">
          <div className="mx-auto grid size-14 place-items-center rounded-full bg-[#FADBEA] font-serif text-lg font-black text-[#F12D83]">
            P
          </div>
          <h1 className="mt-6 font-serif text-2xl font-semibold text-neutral-950">
            PC non autorizzato
          </h1>
          <p className="mt-3 text-sm font-semibold leading-relaxed text-neutral-500">
            Questo computer deve essere prima attivato con un link monouso del salone.
          </p>
        </section>
      </main>
    );
  }

  if (isAdminRemote && forceProfileChoice) {
    return <AppointmentsKioskEntry salone={salone} pcName="Controllo remoto Admin" remoteTarget={remoteTarget} />;
  }

  if (pcAuth && !selectedWorkerRecord && !arrivalOnly && !forceProfileChoice && requestedWorker && !remoteTarget) {
    redirect(appointmentSalonUrl(salone));
  }

  const operator = receptionMode ? receptionOperator : arrivalOnly ? arrivalOperator : selectedWorkerRecord;
  if (!operator || (forceProfileChoice && !receptionMode)) {
    return <AppointmentsKioskEntry salone={salone} pcName={pcAuth?.name} receptionMode={receptionMode} />;
  }

  return await AppointmentsPage({
    searchParams: Promise.resolve({
      ...resolvedSearchParams,
      salone,
      unlocked: "1",
      worker: appointmentStaffDisplayName(operator.name, operator.id),
    }),
    forcePcSalon: salone,
    officeAgenda: "office" in operator && operator.office === true,
    pcArrivalOnly: receptionMode ? Boolean(receptionOperator?.arrivalOnly) : arrivalOnly,
    repubblicaBoard: salone === "repubblica" && !isAdminRemote,
  });
}
