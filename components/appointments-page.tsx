import { repubblicaGlowUp } from "@/lib/glow-up";
import { appointmentsPcWorkerCookieName } from "@/lib/appointments-pc-auth";
import { CowlendarSyncButton } from "./cowlendar-sync-button";
import { noteAudience, noteManager, visibleNote } from "@/lib/note-audience";
import { noteWorkers } from "@/lib/note-workers";
import { canEditForUser } from "@/lib/roles";
import { appointmentCustomerPhone } from "@/lib/appointment-visits";
import { readAppointmentArchive, scheduleAppointmentArchive, scheduleTodayAppointmentRecovery } from "@/lib/appointment-archive";
import { agendaSalonScope, resolveAgendaAppointmentSalon } from "@/lib/appointment-booking-salon";
import { appointmentsRealtimeEnabled } from "@/lib/appointment-realtime";
import { readAppointmentRangeRevision } from "@/lib/appointment-range-revision";
import { AppointmentsLiveRefresh } from "@/components/appointments-live-refresh";
import { AppointmentArchiveStatus } from "@/components/appointment-archive-status";
import { AppointmentArchiveBrowser } from "@/components/appointment-archive-browser";
import { redirect } from "next/navigation";
import { canWorkAcrossAppointmentLocations, isAlwaysActiveAppointmentStaff, matchesAppointmentOwnerName } from "@/lib/appointment-staff-access";
import { cookies } from "next/headers";
import { after } from "next/server";
import { AppointmentsBrowser } from "@/components/appointments-browser";
import { isAppointmentOfficeLocation } from "@/lib/appointment-office-staff";
import { isAppointmentPinOnlyRole } from "@/lib/appointment-pin-entry";
import { AppShell } from "@/components/app-shell";
import { auth } from "@/lib/auth";
import { canManageAppointmentOfficeNotes } from "@/lib/appointment-office-note-access";
import { requiresBuenosAiresPcCassa } from "@/lib/pc-cassa-access";
import { canAccessSalonShiftModules } from "@/lib/salon-shift-access";
import { isRepubblicaReceptionist } from "@/lib/appointment-arrival-access";
import { hasCowlendarToken } from "@/lib/cowlendar";
import { prisma } from "@/lib/prisma";
import { canAccessForUser, type Role } from "@/lib/roles";
import { checkPCAuthorization, appointmentsPcCookieName } from "@/lib/appointments-pc-auth";
import { appointmentSalonSlugFromName, normalizeAppointmentAgendaSalon, repubblicaIncludesLegacyBuenosAires, type AppointmentSalonSlug } from "@/lib/appointment-salon-url";
import { appointmentDateKey, isAppointmentDateKey, appointmentMonthRange } from "@/lib/appointment-date";
import { resolveAgendaAppointmentStatus, savedAppointmentArrival } from "@/lib/appointment-status";
import { syncSystemazioneFasceTable } from "@/lib/systemazione-fasce-table";

const allowedRoles = new Set<Role>(["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE"]);

function normalizeName(value?: string | null) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function cleanTeamName(value?: string | null) {
  return (value || "")
    .replace(/\|.*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isUnassignedTeamName(value?: string | null) {
  const normalized = normalizeName(cleanTeamName(value));
  return normalized === "staff disponibile" ||
    normalized === "staff assente paradise" ||
    normalized === "non assegnato" ||
    normalized === "non assegnati";
}

function matchUserByTeamName<T extends { id: string; name: string }>(users: T[], teamName: string) {
  const normalizedTeamName = normalizeName(teamName);
  if (!normalizedTeamName) return null;

  const exact = users.find((user) => normalizeName(user.name) === normalizedTeamName);
  if (exact) return exact;
  const owner = users.find((user) => matchesAppointmentOwnerName(user, normalizedTeamName));
  if (owner) return owner;

  const teamParts = normalizedTeamName.split(" ").filter(Boolean);
  if (teamParts.length === 1) {
    const firstNameMatches = users.filter((user) => normalizeName(user.name).split(" ")[0] === teamParts[0]);
    if (firstNameMatches.length === 1) return firstNameMatches[0];
  }

  const containsMatches = users.filter((user) => {
    const userName = normalizeName(user.name);
    return teamParts.every((part) => userName.split(" ").includes(part));
  });
  return containsMatches.length === 1 ? containsMatches[0] : null;
}

function parseLocalDateParam(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  return isAppointmentDateKey(raw) ? raw : null;
}

function resolveAppointmentsRange(params: { [key: string]: string | string[] | undefined }) {
  const today = appointmentDateKey();
  if (params.scope === "all") {
    return appointmentMonthRange(parseLocalDateParam(params.focus) || today);
  }
  const requestedStart = parseLocalDateParam(params.from);
  const requestedEnd = parseLocalDateParam(params.to);
  const start = requestedStart || today;
  const end = requestedEnd || requestedStart || today;

  return start <= end
    ? { start, end }
    : { start: end, end: start };
}

function dedupeDetails(items: Array<{ label: string; value: string }>) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${normalizeName(item.label)}::${item.value.trim()}`;
    if (!item.value.trim() || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isCorsoLocation(value?: string | null) {
  const source = normalizeName(value);
  return source.includes("buenos") || source.includes("corso");
}

function flattenBookingEntries(value: unknown, prefix = ""): Array<{ key: string; value: string }> {
  if (value == null || value === "") return [];

  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return [{ key: prefix || "value", value: String(value) }];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item, index) => flattenBookingEntries(item, prefix ? `${prefix} ${index + 1}` : `item ${index + 1}`));
  }

  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, nested]) =>
      flattenBookingEntries(nested, prefix ? `${prefix} ${key}` : key),
    );
  }

  return [];
}

function findImageUrl(value: unknown): string | null {
  if (!value) return null;

  if (typeof value === "string") {
    const trimmed = value.trim();
    return /^https?:\/\/.+\.(png|jpe?g|webp|gif|avif)(\?.*)?$/i.test(trimmed) ? trimmed : null;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findImageUrl(item);
      if (found) return found;
    }
    return null;
  }

  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const preferredKeys = ["image_url", "imageUrl", "thumbnail", "photo", "photo_url", "url", "src"];

    for (const key of preferredKeys) {
      const found = findImageUrl(record[key]);
      if (found) return found;
    }

    for (const [key, nested] of Object.entries(record)) {
      if (!/image|photo|thumb|picture|media/i.test(key)) continue;
      const found = findImageUrl(nested);
      if (found) return found;
    }
  }

  return null;
}

function prettifyBookingLabel(value: string) {
  return value
    .replace(/^form data /i, "")
    .replace(/^quantity details \d+ /i, "")
    .replace(/^unit quantity$/i, "Quantita unita")
    .replace(/^quantity$/i, "Quantita")
    .replace(/^order id$/i, "Ordine Shopify")
    .replace(/^booking str$/i, "Codice prenotazione")
    .replace(/^numero telefono$/i, "Numero telefono")
    .replace(/^firstname$/i, "Nome")
    .replace(/^lastname$/i, "Cognome")
    .replace(/^email$/i, "Email")
    .replace(/^ig tag$/i, "IG tag")
    .replace(/^name$/i, "Nome")
    .replace(/\s+/g, " ")
    .trim();
}

function isCowlendarNoteField(label: string) {
  const normalized = normalizeName(label);
  return [
    "note",
    "nota",
    "memo",
    "comment",
    "commento",
    "messaggio",
    "message",
    "osservazione",
    "osservazioni",
    "richiesta",
    "richieste",
    "preferenza",
    "preferenze",
    "indicazione",
    "indicazioni",
  ].some((keyword) => normalized.includes(keyword));
}

function isUsefulBookingDetailField(key: string) {
  const normalized = normalizeName(key.replace(/_/g, " "));
  return (
    normalized === "form data" ||
    normalized.includes("quantity") ||
    normalized.includes("quantita") ||
    normalized.includes("product") ||
    normalized.includes("prodot") ||
    normalized.includes("photo") ||
    normalized.includes("foto") ||
    normalized.includes("video") ||
    normalized.includes("note") ||
    normalized.includes("comment") ||
    normalized.includes("message") ||
    normalized.includes("telefono") ||
    normalized.includes("phone") ||
    normalized.includes("email") ||
    normalized.includes("instagram") ||
    normalized.includes("ig tag")
  );
}

export default async function AppointmentsPage({
  searchParams,
  forcePcSalon,
  pcArrivalOnly = false,
  officeAgenda = false,
  repubblicaBoard = false,
  navigationBasePath,
  pageTitle = "Appuntamenti",
  pageSubtitle = "Clienti, arrivi e servizi in un’unica vista operativa",
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
  forcePcSalon?: AppointmentSalonSlug;
  pcArrivalOnly?: boolean;
  officeAgenda?: boolean;
  repubblicaBoard?: boolean;
  navigationBasePath?: string;
  pageTitle?: string;
  pageSubtitle?: string;
}) {
  const session = await auth();
  const resolvedSearchParams = await searchParams;
  const requestedSalon = normalizeAppointmentAgendaSalon(resolvedSearchParams?.salone || resolvedSearchParams?.salon);
  const remoteTarget = typeof resolvedSearchParams?.remoteTarget === "string" ? resolvedSearchParams.remoteTarget.trim() : "";
  const isAdminRemoteController = Boolean(remoteTarget && session?.user?.id && ["ZERO", "SUPER_ADMIN", "ADMIN"].includes(session.user.role));

  let sessionUser = session?.user;
  let isPC = false;
  let pcLocationId = "";

  const cookieStore = await cookies();
  const pcToken = cookieStore.get(appointmentsPcCookieName)?.value;
  const hasAdministratorSession = Boolean(
    session?.user?.id && ["ZERO", "SUPER_ADMIN", "ADMIN"].includes(session.user.role),
  );
  const pcAuth = !hasAdministratorSession || forcePcSalon ? await checkPCAuthorization(pcToken) : null;
  if (pcAuth) {
    isPC = true;
    pcLocationId = pcAuth.locationId;
    sessionUser = {
      id: "PC_CASSA",
      name: pcAuth.name,
      email: "cassa@paradise.tech",
      role: "RESPONSABILE",
      sedeId: pcAuth.locationId,
    } as any;
  }

  const forcedPcSalon = isAdminRemoteController ? requestedSalon || "buenos-aires" : null;
  if (forcedPcSalon && !pcAuth) {
    const forcedLocation = await prisma.location.findFirst({
      where: {
        active: true,
        OR: forcedPcSalon === "buenos-aires"
          ? [{ name: { contains: "Buenos", mode: "insensitive" } }, { name: { contains: "Corso", mode: "insensitive" } }]
          : [{ name: { contains: forcedPcSalon, mode: "insensitive" } }],
      },
      select: { id: true },
    });

    if (forcedLocation) {
      isPC = true;
      pcLocationId = forcedLocation.id;
      sessionUser = {
        id: "PC_CASSA",
        name: "PC Cassa",
        email: "cassa@paradise.tech",
        role: "RESPONSABILE",
        sedeId: forcedLocation.id,
      } as any;
    }
  }

  if (!sessionUser) redirect("/login");

  const forceRefresh = resolvedSearchParams?.refresh === "true";
  const requestedView = resolvedSearchParams?.view;
  const initialView = requestedView === "week" || requestedView === "month" ? requestedView : "day";
  const requestedFocus = parseLocalDateParam(resolvedSearchParams?.focus);
  const kioskWorkerName = typeof resolvedSearchParams?.worker === "string" ? resolvedSearchParams.worker.trim() : "";

  const role = sessionUser.role as Role;

  const accessUser = session?.user
    ? await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { id: true, role: true, mansione: true, access_list: true, location: { select: { name: true, active: true } } },
      })
    : null;

  const outsideShift = !isPC && accessUser ? !(await canAccessSalonShiftModules(accessUser)) : false;
  const arrivalOnly = pcArrivalOnly || Boolean(outsideShift && accessUser && isRepubblicaReceptionist(accessUser));
  if (outsideShift && !arrivalOnly) redirect("/dashboard?accesso=fuori-turno");
  if (
    !isPC &&
    accessUser?.role !== "DIPENDENTE" &&
    accessUser &&
    requiresBuenosAiresPcCassa(accessUser.role, accessUser.location?.name)
  ) {
    redirect("/pc-non-autorizzato");
  }

  let canView = isPC || (accessUser
    ? await canAccessForUser(prisma, "/appointments", accessUser)
    : allowedRoles.has(role));
  if (!isPC && !canView && role === "DIPENDENTE" && accessUser?.mansione && accessUser.mansione.toLowerCase().includes("assistenza")) {
    canView = true;
  }

  if (!canView) redirect("/dashboard");

  const locationsPromise = prisma.location.findMany({
    where: { active: true },
    select: { id: true, name: true, active: true },
  });
  const locations = isPC ? await locationsPromise : null;
  const pcSalon = isPC
    ? appointmentSalonSlugFromName(locations?.find((location) => location.id === pcLocationId)?.name)
    : null;
  const isRepubblicaPc = pcSalon === "repubblica";
  const allowLegacyBuenosAires = Boolean(isRepubblicaPc && locations && repubblicaIncludesLegacyBuenosAires(locations, pcLocationId));
  const isArchive = resolvedSearchParams.scope === "all" && !isRepubblicaPc && !arrivalOnly;
  const appointmentRange = resolveAppointmentsRange(isRepubblicaPc ? { ...resolvedSearchParams, scope: undefined } : resolvedSearchParams);
  // The generic /appointments entry can also be opened from a salon PC.
  const selectedPcId = cookieStore.get(appointmentsPcWorkerCookieName)?.value;
  const useRepubblicaBoard = repubblicaBoard && (!isPC || isRepubblicaPc);
  const updateOnChange = useRepubblicaBoard && appointmentsRealtimeEnabled();
  const [agenda, localUsers, activeLocations] = await Promise.all([
    (async () => {
      // A revision newer than the rendered archive can hide a booking saved during this request.
      const revision = updateOnChange
        ? await readAppointmentRangeRevision(appointmentRange.start, appointmentRange.end)
        : null;
      const archive = await readAppointmentArchive(appointmentRange.start, appointmentRange.end, {
        ...(isArchive ? { page: Math.max(1, Number(resolvedSearchParams.page) || 1), search: String(resolvedSearchParams.q || "") } : {}),
      });
      return { revision, archive };
    })(),
    prisma.user.findMany({
      where: { active: true },
      select: { id: true, name: true, role: true, photo_url: true, mansione: true, sede_id: true, location: { select: { active: true, name: true } } },
    }),
    locations ?? locationsPromise,
  ]);
  const { revision: appointmentRevision, archive } = agenda;
  if (hasCowlendarToken()) after(async () => {
    const today = appointmentDateKey();
    if (appointmentRange.start <= today && today <= appointmentRange.end) {
      const recovery = await scheduleTodayAppointmentRecovery();
      if (recovery.status === "rate-limited") return;
    }
    for (const month of archive.months) await scheduleAppointmentArchive(month, forceRefresh);
  });

  const initialSalon = arrivalOnly ? "repubblica" : normalizeAppointmentAgendaSalon(pcSalon) || requestedSalon || "tutti";
  const bookingSalonScope = useRepubblicaBoard
    ? agendaSalonScope(activeLocations)
    : { mergeLegacyCorso: false, defaultToRepubblica: false };

  const safeBookings = archive.bookings;

  const corsoUsers = localUsers.filter((user) => isAlwaysActiveAppointmentStaff(user.name, user.id) || (isRepubblicaPc
    ? user.sede_id === pcLocationId || (allowLegacyBuenosAires && user.location?.active === false && isCorsoLocation(user.location.name))
    : isCorsoLocation(user.location?.name) || appointmentSalonSlugFromName(user.location?.name) === "repubblica" || canWorkAcrossAppointmentLocations(user.role)));
  const teamLocationName = (user: (typeof localUsers)[number]) => isRepubblicaPc && user.sede_id !== pcLocationId && user.location?.active === false && isCorsoLocation(user.location.name)
    ? "Salone Repubblica"
    : user.location?.name;
  const pcDisplayUser = (isPC || isAdminRemoteController) && kioskWorkerName
    ? matchUserByTeamName(localUsers, kioskWorkerName)
    : null;

  const selectedPcUser = isRepubblicaPc && !forcePcSalon && selectedPcId
    ? localUsers.find(user => user.id === selectedPcId) : null;
  const agendaOnly = arrivalOnly || officeAgenda || Boolean(selectedPcUser &&
    !isAppointmentPinOnlyRole(selectedPcUser.role) && isAppointmentOfficeLocation(selectedPcUser.location?.name));
  const cowlendarTeamOptionsByName = new Map<string, { id: string; name: string; role: string; locationName?: string | null; photoUrl?: string | null }>();
  const cowlendarTeammates = safeBookings.flatMap((booking) => booking.teammates ?? []);

  for (const mate of cowlendarTeammates) {
    const name = cleanTeamName(`${mate.firstname ?? ""} ${mate.lastname ?? ""}`.trim());
    const matchedUser = matchUserByTeamName(corsoUsers, name);
    if (!mate.id || !name || !matchedUser) continue;
    cowlendarTeamOptionsByName.set(normalizeName(matchedUser.name), {
      id: matchedUser.id,
      name: matchedUser.name,
      role: matchedUser.role,
      locationName: teamLocationName(matchedUser),
      photoUrl: matchedUser.photo_url || mate.thumbnail || null,
    });
  }

  for (const user of corsoUsers) {
    const key = normalizeName(user.name);
    if (!key || cowlendarTeamOptionsByName.has(key)) continue;
    cowlendarTeamOptionsByName.set(key, {
      id: user.id,
      name: user.name,
      role: user.role,
      locationName: teamLocationName(user),
      photoUrl: user.photo_url || null,
    });
  }

  const corsoTeamOptions = [...cowlendarTeamOptionsByName.values()].sort((a, b) => a.name.localeCompare(b.name, "it"));

  const shopifyOrderNames = new Map(safeBookings.filter(b => b.order_id && b.archiveOrderName).map(b => [String(b.order_id), String(b.archiveOrderName)] as const));
  const rawSheetStatusOverrides = archive.sheets;
  const [overrides, officeNoteSettings] = await Promise.all([
    prisma.setting.findMany({
      where: { key: { in: ["appointment_status_overrides", "appointment_bot_updates", "appointment_team_overrides"] } },
      select: { key: true, value: true },
    }),
    prisma.setting.findMany({
      where: {
        key: {
          in: safeBookings.map((booking) => `appointment_office_note:${booking.id}`),
        },
      },
      select: { key: true, value: true },
    }).catch(() => []),
  ]);

  const statusSetting = overrides.find(row => row.key === "appointment_status_overrides");
  const botUpdateSetting = overrides.find(row => row.key === "appointment_bot_updates");
  const teamOverrideSetting = overrides.find(row => row.key === "appointment_team_overrides");
  const noteValues = new Map(officeNoteSettings.map(row => [row.key, row.value]));
  const viewer = !isPC && !arrivalOnly ? accessUser : null;
  const mayEdit = !!viewer && await canEditForUser(prisma, "/appointments", viewer);
  const candidatesFor = await noteWorkers(safeBookings);


  const statusOverrides =
    statusSetting?.value && typeof statusSetting.value === "object" && !Array.isArray(statusSetting.value)
      ? (statusSetting.value as Record<string, {
          status?: string;
          updatedAt?: string;
          updatedBy?: string;
          arrivedAt?: string | null;
          startedAt?: string | null;
          stoppedAt?: string | null;
          elapsedSeconds?: number;
        }>)
      : {};
  const botUpdates =
    botUpdateSetting?.value && typeof botUpdateSetting.value === "object" && !Array.isArray(botUpdateSetting.value)
      ? (botUpdateSetting.value as Record<string, {
          state?: "ON_THE_WAY" | "DELAYED";
          delayMinutes?: number | null;
          message?: string | null;
          updatedAt?: string;
        }>)
      : {};
  const teamOverrides =
    teamOverrideSetting?.value && typeof teamOverrideSetting.value === "object" && !Array.isArray(teamOverrideSetting.value)
      ? (teamOverrideSetting.value as Record<string, {
          teammates?: Array<{ id?: string; name?: string; photoUrl?: string | null }>;
          updatedAt?: string;
          updatedBy?: string;
        }>)
      : {};
  const sheetStatusOverrides = rawSheetStatusOverrides as Record<string, {
    status?: string;
    sheetNote?: string;
    updatedAt: string;
    updatedBy: string;
  }>;

  const serializedBookings = safeBookings
    .map((booking) => {
      const bookingDate = new Date(booking.start_date);
      const noteValue = noteValues.get("appointment_office_note:" + booking.id);
      const audience = noteAudience(noteValue);
      const manager = noteManager(viewer?.role, viewer?.location?.name, booking);
      const eligible = candidatesFor(booking.id);
      const canShare = manager && (mayEdit || (viewer?.role === "RESPONSABILE" && !!audience.text.trim()));

      const cowlendarBookingTeammates = (booking.teammates ?? [])
        .flatMap((mate) => {
          const rawName = `${mate.firstname ?? ""} ${mate.lastname ?? ""}`.trim();
          const cleanedName = cleanTeamName(rawName);
          if (isUnassignedTeamName(cleanedName)) return [];
          const matchedUser = matchUserByTeamName(localUsers, cleanedName);

          return [{
            id: matchedUser?.id || mate.id,
            name: matchedUser?.name || cleanedName,
            photoUrl: matchedUser?.photo_url || mate.thumbnail || null,
          }];
        })
        .filter((mate) => mate.name);
      const overrideTeammates = teamOverrides[String(booking.id)]?.teammates;
      const storedTeammates = Array.isArray(overrideTeammates)
        ? overrideTeammates
            .map((mate) => ({
              id: String(mate.id || "").trim(),
              name: String(mate.name || "").trim(),
              photoUrl: mate.photoUrl || null,
            }))
            .filter((mate) => mate.id && mate.name)
        : [];
      const teammates = storedTeammates.length ? storedTeammates : cowlendarBookingTeammates;

      const inferredSalon = resolveAgendaAppointmentSalon(
        booking,
        teammates.map(mate => matchUserByTeamName(localUsers, mate.name)?.location?.name),
        bookingSalonScope,
        useRepubblicaBoard,
      );
      if ((isRepubblicaPc || arrivalOnly) && inferredSalon !== "repubblica" && !(allowLegacyBuenosAires && inferredSalon === "buenos-aires")) {
        return null;
      }

      const usedKeys = new Set([
        "id",
        "booking_str",
        "booking_type",
        "order_id",
        "start_date",
        "end_date",
        "timezone",
        "service",
        "customer",
        "teammates",
        "price",
        "confirmation_status",
        "attendance",
        "financial_status",
        "notes",
        "note",
        "internal_note",
        "customer_note",
        "is_canceled",
        "created_at",
        "updated_at",
      ]);

      const extraDetails = dedupeDetails(
        Object.entries(booking)
        .filter(
          ([key, value]) =>
            !usedKeys.has(key) &&
            isUsefulBookingDetailField(key) &&
            value != null &&
            value !== "",
        )
        .flatMap(([key, value]) => flattenBookingEntries(value, key))
        .map((item) => ({
          label: prettifyBookingLabel(item.key.replace(/_/g, " ")),
          value: item.value,
        })),
      );

      const noteCandidates = [
        booking.notes,
        booking.note,
        booking.internal_note,
        booking.customer_note,
        ...extraDetails
          .filter((item) => isCowlendarNoteField(item.label))
          .map((item) => `${item.label}: ${item.value}`),
      ]
        .flatMap((value) => (Array.isArray(value) ? value : [value]))
        .map((value) => String(value || "").trim())
        .filter(Boolean);

      const notesText = [...new Set(noteCandidates)].join("\n\n");

      const customerFullName =
        booking.customer?.name?.trim() ||
        [booking.form_data?.firstname, booking.form_data?.lastname]
          .map((value) => String(value || "").trim())
          .filter(Boolean)
          .join(" ") ||
        booking.booking_str ||
        "Cliente";

      const savedStatus = statusOverrides[String(booking.id)];
      const sheetStatus = sheetStatusOverrides[String(booking.id)];
      const currentStatus = resolveAgendaAppointmentStatus(savedStatus, sheetStatus, useRepubblicaBoard);

      return {
        id: booking.id,
        customerName: customerFullName,
        customerEmail: booking.customer?.email || null,
        customerPhone: appointmentCustomerPhone(booking.customer?.phone, booking.form_data),
        serviceTitle: booking.service?.title || "Servizio",
        serviceImageUrl: findImageUrl(booking.service) || findImageUrl(booking),
        bookingType: booking.booking_type || null,
        shopifyOrderId: booking.order_id ? String(booking.order_id) : null,
        bookingStr: booking.order_id 
          ? (shopifyOrderNames.get(String(booking.order_id)) || `#${booking.order_id}`) 
          : null,
        startDate: booking.start_date,
        endDate: booking.end_date || null,
        dateKey: appointmentDateKey(bookingDate),
        inferredSalon,
        teammates,
        priceAmount: booking.price?.amount ?? null,
        priceCurrency: booking.price?.currency || "EUR",
        confirmationStatus: booking.confirmation_status || null,
        financialStatus: booking.financial_status || null,
        attendance: booking.attendance || null,
        isCanceled: Boolean(booking.is_canceled),
        localStatus: currentStatus?.status ?? null,
        statusUpdatedAt: currentStatus?.updatedAt ?? null,
        savedStatusUpdatedAt: savedStatus?.updatedAt ?? null,
        statusUpdatedBy: currentStatus?.updatedBy ?? null,
        arrivedAt: savedAppointmentArrival(savedStatus),
        statusStartedAt: savedStatus?.startedAt ?? null,
        statusStoppedAt: savedStatus?.stoppedAt ?? null,
        statusElapsedSeconds: savedStatus?.elapsedSeconds ?? 0,
        sheetMatched: Boolean(sheetStatusOverrides[String(booking.id)]),
        sheetNote: sheetStatusOverrides[String(booking.id)]?.sheetNote ?? null,
        customerUpdate: botUpdates[String(booking.id)] ?? null,
        createdAt: booking.created_at || null,
        updatedAt: booking.updated_at || null,
        notesText: notesText || null,
        glowUp: useRepubblicaBoard && !arrivalOnly && !booking.is_canceled &&
          ((pcAuth && forcePcSalon === "repubblica" && isRepubblicaPc) || manager)
          ? repubblicaGlowUp(audience.text, shopifyOrderNames.get(String(booking.order_id)))
          : null,
        paradiseNote: visibleNote(noteValue, manager, eligible.find(x => x.id === viewer?.id)?.id) || null,
        noteSharing: canShare ? { readOnly: !mayEdit, workers: eligible, version: audience.version, recipientIds: eligible.filter(x=>audience.recipientIds.includes(x.id)).map(x=>x.id) } : undefined,
        noteLocked: audience.restricted && !canShare,
        extraDetails,
      };
    })
    .filter((booking) => booking !== null)
    .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());

  if (!isArchive) after(async () => {
    try {
      await syncSystemazioneFasceTable(serializedBookings);
    } catch (error) {
      console.error("Sincronizzazione tabella Sistemazione fasce non riuscita", error);
    }
  });

  const waitingForArchive = !archive.ready && !safeBookings.length;

  return (
    <AppShell
      title="Appuntamenti"
      subtitle="Agenda interna appuntamenti."
      role={role}
      hideHeader
      agendaMenu={agendaOnly ? "agenda" : useRepubblicaBoard && !isPC && hasAdministratorSession ? "salon" : undefined}
      hideDesktopControls={useRepubblicaBoard}
      edgeToEdgeMain={useRepubblicaBoard}
      pcMode={isPC}
      pcArrivalOnly={pcArrivalOnly}
      pcSalon={useRepubblicaBoard ? "repubblica" : pcSalon}
      pcDisplayUser={pcDisplayUser ? { name: pcDisplayUser.name, photo_url: pcDisplayUser.photo_url } : kioskWorkerName ? { name: kioskWorkerName, photo_url: null } : null}
      remoteController={isAdminRemoteController}
      pcProfileChooserHrefOverride={isAdminRemoteController ? `/appointments/${requestedSalon || "buenos-aires"}?choose=1&remoteTarget=${encodeURIComponent(remoteTarget)}` : undefined}
    >
      {!hasCowlendarToken() ? (
        <div className="p-4 sm:p-6 lg:p-8">
          <section className="rounded-[28px] border border-[#F1D7DD] bg-[#FFF7F9] px-5 py-6 text-sm text-[#A15062] shadow-sm">
            Manca `COWLENDAR_API_TOKEN` nell&apos;ambiente del progetto.
          </section>
        </div>
      ) : null}

      <AppointmentArchiveStatus ready={archive.ready} failed={archive.failed} rateLimited={archive.rateLimited} updatedAt={archive.updatedAt} stale={updateOnChange ? archive.invalidated : archive.stale} updateOnChange={updateOnChange} />
      {updateOnChange && (isArchive || waitingForArchive) ? (
        <AppointmentsLiveRefresh key={`${appointmentRange.start}:${appointmentRange.end}`} revision={appointmentRevision} cashier={isRepubblicaPc} from={appointmentRange.start} to={appointmentRange.end} />
      ) : null}
      {isArchive ? <AppointmentArchiveBrowser
        month={appointmentRange.start.slice(0, 7)} query={String(resolvedSearchParams.q || "")}
        page={archive.page} count={archive.count} ready={archive.ready}
        rows={safeBookings.map(b => ({ id: b.id, startDate: b.start_date,
          customerName: b.customer?.name || [b.form_data?.firstname, b.form_data?.lastname].filter(Boolean).join(" ") || b.booking_str || "Cliente",
          service: b.service?.title || "", orderName: String(b.archiveOrderName || ""),
        }))}
      /> : !archive.ready && !safeBookings.length ? <div className="m-4 rounded-2xl bg-white p-6 text-sm">{archive.failed ? "Il recupero degli appuntamenti non è riuscito. Riprova tra un minuto." : "Sto preparando l’agenda. Gli appuntamenti compariranno automaticamente al termine dell’importazione."}
        <div className="mt-3"><CowlendarSyncButton from={appointmentRange.start} to={appointmentRange.end} /></div>
      </div> : <AppointmentsBrowser
        initialBookings={serializedBookings}
        corsoTeamOptions={corsoTeamOptions}
        isPC={isPC}
        pcReceptionMode={pcAuth?.accessMode === "reception"}
        arrivalOnly={arrivalOnly}
        pcLocationId={pcLocationId}
        isRepubblicaCashier={Boolean(pcAuth && isRepubblicaPc)}
        repubblicaBoard={useRepubblicaBoard}
        appointmentRevision={appointmentRevision}
        initialSalon={initialSalon}
        initialPcWorkerName={kioskWorkerName}
        initialView={initialView}
        initialAnchorDate={requestedFocus || appointmentDateKey()}
        initialRangeFrom={appointmentRange.start}
        initialRangeTo={appointmentRange.end}
        initialScopeAll={isArchive}
        locations={activeLocations}
        navigationBasePath={navigationBasePath}
        pageTitle={pageTitle}
        pageSubtitle={pageSubtitle}
        canManageParadiseNotes={!arrivalOnly && canManageAppointmentOfficeNotes({
          role: pcDisplayUser?.role || role,
          mansione: pcDisplayUser?.mansione || accessUser?.mansione,
          locationName: pcDisplayUser?.location?.name || accessUser?.location?.name,
          isPC,
        })}
      />}
    </AppShell>
  );
}
