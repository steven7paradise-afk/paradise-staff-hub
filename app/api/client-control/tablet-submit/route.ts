import { appendClientControlChecks } from "@/lib/client-control-checks-note";
import { clientControlProductSelection } from "@/lib/client-control-products";
import { canAssignAppointmentOfficeStaff } from "@/lib/appointment-office-staff";
import { visibleAgendaRange, type AppointmentAgendaRevision } from "@/lib/appointment-range-revision";
import { saveAppointmentStatus, type AppointmentStatusEntry } from "@/lib/appointment-status-store";
import { isAlwaysActiveAppointmentStaff } from "@/lib/appointment-staff-access";
import { signServiceNotes, canDeleteServiceNote, removesServiceNote, combinedWorkerServiceNote, reconcileWorkerServices, orderedServiceStaff, parseWorkerServices, type WorkerServiceSection } from "@/lib/worker-service-sections";
import { NextRequest, NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { CLIENT_CONTROL_FIELD_IDS, ensureClientControlForm } from "@/lib/client-control-form";
import { authorizedTablet, requestIp, tabletCookieName, tabletDeviceCookieName } from "@/lib/tablet-auth";
import { appendShopifyOrderNote, updateShopifyOrderMetafields, extractShopifyOrderCodes, isFuzzyNameMatch } from "@/lib/shopify";
import { getOperationalUser } from "@/lib/operational-session";
import { formatShopifyStaffNames } from "@/lib/shopify-staff-label";
import { allowsMissingFinalPaymentOrder } from "@/lib/client-control-service-rules";
import { canManageAppointmentOfficeNotes } from "@/lib/appointment-office-note-access";
import { getCowlendarBookingsForRange } from "@/lib/cowlendar";
import { getShopifyAppointmentDayPayments } from "@/lib/shopify";
import { syncClientControlNotes } from "@/lib/client-control-note-sync";

export const dynamic = "force-dynamic";

function moneyValue(value: unknown) {
  const text = String(value ?? "").replace(",", ".").trim();
  const number = Number(text);
  return Number.isFinite(number) && number >= 0 ? number : 0;
}

function textValue(value: unknown) {
  return String(value ?? "").trim();
}

function boolValue(value: unknown) {
  return value === true;
}

function sameSalon(a?: string | null, b?: string | null) {
  const normalize = (value?: string | null) =>
    String(value ?? "")
      .toLowerCase()
      .replace(/^salone\s+/, "")
      .replace(/^corso\s+/, "")
      .replace(/\s+/g, " ")
      .trim();
  return normalize(a) === normalize(b);
}

function isFranci(value?: string | null) {
  return String(value || "").trim().toLocaleLowerCase("it") === "franci";
}

type AuditValueKind = "text" | "money" | "boolean" | "list";

function normalizedAuditValue(value: unknown, kind: AuditValueKind) {
  if (kind === "boolean") return value === true;
  if (kind === "money") return moneyValue(value);
  if (kind === "list") {
    return (Array.isArray(value) ? value : value ? [value] : [])
      .map((item) => textValue(item))
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, "it"));
  }
  return textValue(value);
}

function auditValuesAreEqual(previous: unknown, next: unknown, kind: AuditValueKind) {
  return JSON.stringify(normalizedAuditValue(previous, kind)) === JSON.stringify(normalizedAuditValue(next, kind));
}

function displayAuditValue(value: unknown, kind: AuditValueKind) {
  const normalized = normalizedAuditValue(value, kind);
  if (kind === "boolean") return normalized ? "Sì" : "No";
  if (kind === "money") {
    return `${Number(normalized).toFixed(2).replace(".", ",")} €`;
  }
  if (kind === "list") {
    return Array.isArray(normalized) && normalized.length ? normalized.join(", ") : "Nessuno";
  }
  return String(normalized || "Non indicato");
}

function clientControlChangeSummary(
  previousAnswers: Record<string, unknown>,
  nextAnswers: Record<string, unknown>,
) {
  const fields: Array<{ key: string; label: string; kind: AuditValueKind }> = [
    { key: CLIENT_CONTROL_FIELD_IDS.location, label: "Sede", kind: "text" },
    { key: CLIENT_CONTROL_FIELD_IDS.clientName, label: "Cliente", kind: "text" },
    { key: CLIENT_CONTROL_FIELD_IDS.email, label: "Email", kind: "text" },
    { key: CLIENT_CONTROL_FIELD_IDS.phone, label: "Telefono", kind: "text" },
    { key: CLIENT_CONTROL_FIELD_IDS.discoverySource, label: "Come ci ha conosciuti", kind: "text" },
    { key: CLIENT_CONTROL_FIELD_IDS.discoveryOther, label: "Altra provenienza", kind: "text" },
    { key: CLIENT_CONTROL_FIELD_IDS.depositPaid, label: "Acconto", kind: "money" },
    { key: CLIENT_CONTROL_FIELD_IDS.paid, label: "Totale pagato", kind: "money" },
    { key: CLIENT_CONTROL_FIELD_IDS.paymentMethod, label: "Metodo di pagamento", kind: "text" },
    { key: CLIENT_CONTROL_FIELD_IDS.serviceStaff, label: "Collaboratrici", kind: "list" },
    { key: CLIENT_CONTROL_FIELD_IDS.shopifyOrder, label: "Ordine acconto", kind: "text" },
    { key: "second_shopify_order", label: "Ordine saldo", kind: "text" },
    { key: CLIENT_CONTROL_FIELD_IDS.instagramTag, label: "Profilo Instagram", kind: "text" },
    { key: CLIENT_CONTROL_FIELD_IDS.notes, label: "Note Shopify completate", kind: "boolean" },
    { key: CLIENT_CONTROL_FIELD_IDS.beforeMedia, label: "Foto/video prima", kind: "boolean" },
    { key: CLIENT_CONTROL_FIELD_IDS.afterMedia, label: "Foto/video dopo", kind: "boolean" },
    { key: CLIENT_CONTROL_FIELD_IDS.products, label: "Prodotti", kind: "boolean" },
    { key: CLIENT_CONTROL_FIELD_IDS.review, label: "Recensione", kind: "boolean" },
    { key: "custom_services", label: "Servizi eseguiti", kind: "list" },
    { key: "custom_grammi", label: "Grammi", kind: "text" },
    { key: "custom_lunghezza", label: "Lunghezza", kind: "text" },
    { key: "custom_fasce", label: "Fasce", kind: "text" },
    { key: "custom_atteggiamento", label: "Atteggiamento cliente", kind: "text" },
  ];

  return fields.flatMap(({ key, label, kind }) => {
    const previous = previousAnswers[key];
    const next = nextAnswers[key];
    if (auditValuesAreEqual(previous, next, kind)) return [];
    return [`${label}: ${displayAuditValue(previous, kind)} → ${displayAuditValue(next, kind)}`];
  });
}

export async function POST(request: NextRequest) {
  const session = await auth();
  const operationalUser = await getOperationalUser(request, { preferAuthenticatedAdmin: true });
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const requestedDevice = cookieStore.get(tabletDeviceCookieName)?.value ?? "";
  const tabletDevice = requestedDevice
    ? await authorizedTablet(requestedDevice, cookieStore.get(tabletCookieName)?.value, requestIp(headerStore)).catch(() => null)
    : null;
  const canSubmitFromDashboard = ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE"].includes(String(session?.user?.role ?? ""));
  const noteAccessUser = operationalUser?.id && operationalUser.id !== "PC_CASSA"
    ? await prisma.user.findUnique({
        where: { id: operationalUser.id },
        select: { role: true, mansione: true, location: { select: { name: true } } },
      }).catch(() => null)
    : null;
  const canSubmitAppointmentNote = Boolean(
    operationalUser?.id &&
    canManageAppointmentOfficeNotes({
      role: operationalUser.role,
      mansione: noteAccessUser?.mansione,
      locationName: noteAccessUser?.location?.name,
      isPC: operationalUser.isPC,
    }),
  );
  // Il PC cassa è già protetto dal link monouso della sede. Il salvataggio non
  // deve fallire se il cookie del profilo operatore tarda ad aggiornarsi o se
  // il nome della collaboratrice non coincide perfettamente con il database.
  const canSubmitFromAuthorizedPc = Boolean(operationalUser?.isPC);

  if (!tabletDevice && !canSubmitFromDashboard && !canSubmitFromAuthorizedPc && !canSubmitAppointmentNote) {
    return NextResponse.json({ error: "Tablet non autorizzato" }, { status: 401 });
  }

  const body = await request.json().catch(() => null) as {
    fromAppointmentPc?: boolean;
    salon?: string;
    clientName?: string;
    email?: string;
    phone?: string;
    discoverySource?: string;
    discoveryOther?: string;
    serviceTitle?: string;
    depositPaid?: string | number;
    paid?: string | number;
    staffIds?: string[];
    primaryStaffId?: string;
    workerServices?: unknown;
    shopifyOrder?: string;
    secondShopifyOrder?: string;
    shopifyNoteOrder?: string;
    shopifyNoteScope?: "day" | "selected";
    appointmentStart?: string;
    range?: unknown;
    instagramTag?: string;
    notes?: boolean;
    customNoteText?: string;
    beforeMedia?: boolean;
    afterMedia?: boolean;
    products?: boolean;
    review?: boolean;
    bookingId?: string | null;
    isFinito?: boolean;
    isNoShow?: boolean;
    clientPhoto?: string | null;
    photoPrimaFronte?: string | null;
    photoPrimaDietro?: string | null;
    photoDopoFronte?: string | null;
    photoDopoDietro?: string | null;
    customGrammi?: string;
    customLunghezza?: string;
    customFasce?: string;
    customAtteggiamento?: string;
    customExtraNote?: string;
    customServices?: string[];
    manualPaymentMethod?: "CARTA" | "SHOPIFY" | "CONTANTI";
    saveAsDraft?: boolean;
    autoSave?: boolean;
  } | null;

  const isFinito = !!body?.isFinito;
  const isDraft = !!body?.saveAsDraft;
  const salonName = textValue(body?.salon || tabletDevice?.location?.name);
  const clientName = textValue(body?.clientName);
  const staffIds = orderedServiceStaff(Array.isArray(body?.staffIds) ? body.staffIds.filter(id => typeof id === "string" && id) : [], body?.primaryStaffId);
  let workerServices: WorkerServiceSection[] | undefined;
  if (body?.workerServices !== undefined) {
    try {
      workerServices = parseWorkerServices(body.workerServices, staffIds);
      workerServices = reconcileWorkerServices(workerServices, staffIds);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Servizi non validi." }, { status: 400 });
    }
  }

  const bookingIdFromBody = textValue(body?.bookingId);
  if (
    !isFinito &&
    (!salonName ||
      (!clientName && !(isDraft && bookingIdFromBody)) ||
      (!isDraft && staffIds.length === 0))
  ) {
    return NextResponse.json({ error: "Completa sede, nome cliente e collaboratore." }, { status: 400 });
  }
  if (
    !isDraft &&
    textValue(body?.discoverySource).toLowerCase() === "altro" &&
    !textValue(body?.discoveryOther)
  ) {
    return NextResponse.json({ error: "Specifica come la cliente ci ha conosciuti." }, { status: 400 });
  }

  const location =
    await prisma.location.findFirst({ where: { name: salonName, active: true } }) ??
    await prisma.location.findFirst({ where: { active: true, name: { contains: salonName.replace(/^Salone\s+/i, ""), mode: "insensitive" } } }) ??
    tabletDevice?.location ??
    await prisma.location.findFirst({ where: { active: true }, orderBy: { name: "asc" } });

  if (!location) {
    return NextResponse.json({ error: "Sede non trovata." }, { status: 400 });
  }

  let staffForSalon: any[] = [];
  if (!isFinito && staffIds.length > 0) {
    const selectedStaff = await prisma.user.findMany({
      where: {
        id: { in: staffIds },
        active: true,
      },
      select: {
        id: true,
        name: true,
        role: true,
        sede_id: true,
        location: { select: { name: true } },
      },
      orderBy: { name: "asc" },
    });

    staffForSalon = selectedStaff.filter((employee) =>
      canAssignAppointmentOfficeStaff(noteAccessUser?.location?.name, employee.location?.name) ||
      isAlwaysActiveAppointmentStaff(employee.name, employee.id) ||
      (!["ZERO", "SUPER_ADMIN"].includes(employee.role) && sameSalon(employee.location?.name, location.name))
    );
    if (!isDraft && staffForSalon.length === 0) {
      return NextResponse.json({ error: "Nessun collaboratore attivo per questa sede." }, { status: 400 });
    }
  }

  if (workerServices && staffForSalon.length !== staffIds.length) {
    return NextResponse.json({ error: "Verifica le collaboratrici dei servizi: una persona non è più disponibile per questa sede." }, { status: 400 });
  }
  staffForSalon = staffIds.flatMap(id => staffForSalon.filter(person => person.id === id));
  if (workerServices && body) {
    const primary = workerServices[0];
    body.customServices = [...new Set(workerServices.flatMap(section => section.services))];
    body.customNoteText = combinedWorkerServiceNote(workerServices, staffForSalon, body.appointmentStart);
    body.customGrammi = primary?.grammi || "";
    body.customLunghezza = primary?.lunghezza || "";
    body.customFasce = primary?.fasce || "";
    body.customAtteggiamento = primary?.atteggiamento || "";
    body.customExtraNote = primary?.details.join("\n") || "";
  }
  const staffNames = staffForSalon.map((s) => s.name);
  const activeSalonStaff = await prisma.user.findMany({
    where: {
      active: true,
      OR: [
        { role: { notIn: ["ZERO", "SUPER_ADMIN"] } },
        { name: { equals: "Franci", mode: "insensitive" } },
      ],
    },
    select: { name: true, location: { select: { name: true } } },
  });
  const shopifyStaffNames = formatShopifyStaffNames(
    staffNames,
    activeSalonStaff
      .filter((employee) => sameSalon(employee.location?.name, location.name) || isFranci(employee.name))
      .map((employee) => employee.name),
  );

  const submitter = operationalUser?.id && operationalUser.id !== "PC_CASSA"
    ? { id: operationalUser.id }
    : await prisma.user.findFirst({
        where: {
          active: true,
          role: { in: ["ZERO", "SUPER_ADMIN", "ADMIN"] },
        },
        orderBy: { created_at: "asc" },
        select: { id: true },
      });

  if (!submitter) {
    return NextResponse.json({ error: "Nessun admin disponibile per registrare il modulo tablet." }, { status: 400 });
  }

  const form = await ensureClientControlForm(submitter.id);
  const shopifyOrder = textValue(body?.shopifyOrder);
  let secondShopifyOrder = textValue(body?.secondShopifyOrder);
  const shopifyNoteOrder = textValue(body?.shopifyNoteOrder);
  const useDayPayments = body?.shopifyNoteScope === "day" && !shopifyNoteOrder && !body?.isNoShow && !isFinito;
  let dayNoteOrders: string[] = [];
  if (useDayPayments && !isDraft) {
    try {
      const requestedStart = new Date(textValue(body?.appointmentStart));
      if (!bookingIdFromBody || !Number.isFinite(requestedStart.getTime())) {
        throw new Error("Riapri l’appuntamento per verificare i pagamenti della giornata.");
      }
      const bookings = await getCowlendarBookingsForRange({
        startDate: new Date(requestedStart.getTime() - 86400000).toISOString(),
        endDate: new Date(requestedStart.getTime() + 86400000).toISOString(),
      });
      const booking = bookings.find(item => item.id === bookingIdFromBody);
      if (!booking) throw new Error("Appuntamento non verificabile. Riapri la scheda e riprova.");
      const payments = await getShopifyAppointmentDayPayments(
        String(booking.order_id || booking.booking_str || ""), booking.start_date, booking.customer || {},
      );
      dayNoteOrders = payments.map(payment => payment.orderName.replace(/^#/, ""));
      // Keep the final-payment validation, but no manual '+' is required.
      if (dayNoteOrders.length) secondShopifyOrder = dayNoteOrders[0];
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Verifica pagamenti non riuscita. Riprova." }, { status: 422 });
    }
  }
  const finalPaymentOptional = allowsMissingFinalPaymentOrder([
    ...(body?.customServices ?? []),
    body?.serviceTitle,
  ]);
  const isNoShow = !!body?.isNoShow;
  if (body && !isNoShow && !isFinito) {
    body.customNoteText = appendClientControlChecks(textValue(body.customNoteText), {
      beforeMedia: boolValue(body.beforeMedia),
      afterMedia: boolValue(body.afterMedia),
      products: boolValue(body.products),
      review: boolValue(body.review),
    });
  }
  let productsListStr = "";
  let shopifyClientName: string | null = null;
  let shopifyTotalPrice: number | null = null;
  let shopifyOrderNote = "";

  // Una bozza deve salvarsi immediatamente: le verifiche Shopify vengono
  // eseguite soltanto quando il controllo viene confermato.
  if (shopifyOrder && !isDraft) {
    const { getShopifyOrderDetails } = await import("@/lib/shopify");
    const details = await getShopifyOrderDetails(shopifyOrder).catch(() => null);
    if (details) {
      if (details.lineItems.length > 0) {
        productsListStr = details.lineItems.map((item: any) => item.quantity > 1 ? `${item.title} (x${item.quantity})` : item.title).join(", ");
      }
      shopifyClientName = details.clientName;
      shopifyTotalPrice = details.totalPrice;
      shopifyOrderNote = details.note || "";
    }
  }

  const secondOrderDetails = secondShopifyOrder && !isDraft
    ? await import("@/lib/shopify").then(({ getShopifyOrderDetails }) =>
        getShopifyOrderDetails(secondShopifyOrder).catch(() => null)
      )
    : null;
  const detectedPaymentMethod = secondOrderDetails?.paymentMethod ?? "DA_VERIFICARE";
  const isZeroTotalFinalOrder = Boolean(
    secondOrderDetails && Number(secondOrderDetails.totalPrice) === 0,
  );
  const submittedManualPaymentMethod = textValue(body?.manualPaymentMethod).toUpperCase();
  const manualPaymentMethod = (["CARTA", "SHOPIFY", "CONTANTI"] as const).find(
    (method) => method === submittedManualPaymentMethod,
  );
  const verifiedPaymentMethod = detectedPaymentMethod === "DA_VERIFICARE"
    ? isZeroTotalFinalOrder
      ? "SHOPIFY"
      : manualPaymentMethod ?? "DA_VERIFICARE"
    : detectedPaymentMethod;
  const verifiedPaymentStatus = String(secondOrderDetails?.financialStatus ?? "").toLowerCase();
  const submittedEmail = textValue(body?.email).toLowerCase();
  const submittedPhone = textValue(body?.phone).replace(/\D/g, "");
  const orderEmail = textValue(secondOrderDetails?.email).toLowerCase();
  const orderPhone = textValue(secondOrderDetails?.phone).replace(/\D/g, "");
  const identityChecks = [
    Boolean(submittedEmail && orderEmail && submittedEmail === orderEmail),
    Boolean(submittedPhone && orderPhone && (submittedPhone.endsWith(orderPhone) || orderPhone.endsWith(submittedPhone))),
    Boolean(clientName && secondOrderDetails?.clientName && isFuzzyNameMatch(secondOrderDetails.clientName, clientName)),
  ];
  const hasComparableIdentity = Boolean(
    (submittedEmail && orderEmail) ||
    (submittedPhone && orderPhone) ||
    (clientName && secondOrderDetails?.clientName)
  );
  const finalOrderMatchesClient = hasComparableIdentity && identityChecks.some(Boolean);
  const isFinalPaymentVerified = Boolean(
    secondOrderDetails &&
    verifiedPaymentStatus === "paid" &&
    verifiedPaymentMethod !== "DA_VERIFICARE"
  );
  // Gli importi collegati agli ordini non sono valori dichiarati dall'operatrice:
  // quando Shopify è disponibile, il server usa sempre il totale verificato.
  const trustedDepositPaid = !isDraft && shopifyTotalPrice != null
    ? shopifyTotalPrice
    : moneyValue(body?.depositPaid);
  const trustedPaid = secondOrderDetails?.totalPrice
    ?? (moneyValue(body?.paid) || shopifyTotalPrice);

  if (!isFinito && !isNoShow && !isDraft && !finalPaymentOptional) {
    if (!secondShopifyOrder) {
      return NextResponse.json({ error: "Inserisci il 2° codice ordine del pagamento finale." }, { status: 400 });
    }
    if (!secondOrderDetails) {
      return NextResponse.json({ error: `Ordine finale ${secondShopifyOrder} non trovato su Shopify.` }, { status: 400 });
    }
    if (verifiedPaymentStatus !== "paid") {
      return NextResponse.json({ error: "Il secondo ordine Shopify non risulta pagato. Il controllo non può essere completato." }, { status: 400 });
    }
    if (verifiedPaymentMethod === "DA_VERIFICARE" && !isZeroTotalFinalOrder) {
      return NextResponse.json({
        code: "PAYMENT_METHOD_REQUIRED",
        error: "Shopify non ha indicato chiaramente il metodo di pagamento. Seleziona il metodo usato dalla cliente.",
        paymentGateways: secondOrderDetails.paymentGateways,
      }, { status: 422 });
    }
  }

  // Auto-mark as "Da controllare" if there's a payment mismatch
  let correctnessVal = isNoShow ? "No Show" : isFinito ? "Finito" : isDraft ? "Bozza" : "Controllato";

  // Upload helper for Google Drive
  const uploadToDriveHelper = async (base64String: string, suffix: string) => {
    const { uploadFileToGoogleDrive } = await import("@/lib/google-drive");
    const mimeType = base64String.split(";")[0].split(":")[1];
    const extension = mimeType.split("/")[1] || "png";
    const base64Data = base64String.split(",")[1];
    const buffer = Buffer.from(base64Data, "base64");
    
    const orderPart = shopifyOrder ? shopifyOrder.replace(/#/g, "").trim() : "SENZA-ORDINE";
    const namePart = (clientName || shopifyClientName || "CLIENTE").trim().replace(/[\s\t\n\/\\]+/g, "-");
    const cleanNamePart = namePart.replace(/[^a-zA-Z0-9-]/g, "");
    const fileName = `1-${orderPart}-${cleanNamePart}-${suffix}.${extension}`;
    
    const driveFile = await uploadFileToGoogleDrive(buffer, fileName, mimeType);
    
    return {
      driveFileId: driveFile.id,
      driveFileUrl: `/api/drive-image?id=${encodeURIComponent(driveFile.id)}`,
      webViewLink: driveFile.webViewLink,
      webContentLink: driveFile.webContentLink,
      name: fileName,
      type: mimeType,
    };
  };

  let uploadedPhotoAnswer = null;
  let answerPhotoPrimaFronte = null;
  let answerPhotoPrimaDietro = null;
  let answerPhotoDopoFronte = null;
  let answerPhotoDopoDietro = null;

  // Upload Photo Prima Fronte
  if (body?.photoPrimaFronte && body.photoPrimaFronte.startsWith("data:image/")) {
    try {
      answerPhotoPrimaFronte = await uploadToDriveHelper(body.photoPrimaFronte, "PRIMA-FRONTE");
    } catch (err: any) {
      console.error("Failed to upload photoPrimaFronte to Google Drive:", err);
      return NextResponse.json({ error: `Caricamento Prima Fronte fallito: ${err.message}` }, { status: 500 });
    }
  }

  // Upload Photo Prima Dietro
  if (body?.photoPrimaDietro && body.photoPrimaDietro.startsWith("data:image/")) {
    try {
      answerPhotoPrimaDietro = await uploadToDriveHelper(body.photoPrimaDietro, "PRIMA-DIETRO");
    } catch (err: any) {
      console.error("Failed to upload photoPrimaDietro to Google Drive:", err);
      return NextResponse.json({ error: `Caricamento Prima Dietro fallito: ${err.message}` }, { status: 500 });
    }
  }

  // Upload Photo Dopo Fronte
  if (body?.photoDopoFronte && body.photoDopoFronte.startsWith("data:image/")) {
    try {
      answerPhotoDopoFronte = await uploadToDriveHelper(body.photoDopoFronte, "DOPO-FRONTE");
    } catch (err: any) {
      console.error("Failed to upload photoDopoFronte to Google Drive:", err);
      return NextResponse.json({ error: `Caricamento Dopo Fronte fallito: ${err.message}` }, { status: 500 });
    }
  }

  // Upload Photo Dopo Dietro
  if (body?.photoDopoDietro && body.photoDopoDietro.startsWith("data:image/")) {
    try {
      answerPhotoDopoDietro = await uploadToDriveHelper(body.photoDopoDietro, "DOPO-DIETRO");
    } catch (err: any) {
      console.error("Failed to upload photoDopoDietro to Google Drive:", err);
      return NextResponse.json({ error: `Caricamento Dopo Dietro fallito: ${err.message}` }, { status: 500 });
    }
  }

  // Fallback for single photo if sent by older client software
  if (body?.clientPhoto && body.clientPhoto.startsWith("data:image/")) {
    try {
      uploadedPhotoAnswer = await uploadToDriveHelper(body.clientPhoto, "FOTO-VOLTO");
    } catch (err: any) {
      console.error("Failed to upload fallback clientPhoto to Google Drive:", err);
      return NextResponse.json({ error: `Caricamento foto volto fallito: ${err.message}` }, { status: 500 });
    }
  }

  // Use prima fronte as standard clientPhoto fallback if standard wasn't provided
  const mainPhotoValue = uploadedPhotoAnswer || answerPhotoPrimaFronte || undefined;

  const paymentGatewayAnswer = detectedPaymentMethod === "DA_VERIFICARE" && manualPaymentMethod
    ? `Dichiarato manualmente: ${manualPaymentMethod}${secondOrderDetails?.paymentGateways.length ? ` · Shopify: ${secondOrderDetails.paymentGateways.join(", ")}` : ""}`
    : secondOrderDetails?.paymentGateways.join(", ") || "";

  const answers = isFinito ? {
    [CLIENT_CONTROL_FIELD_IDS.location]: location.name,
    [CLIENT_CONTROL_FIELD_IDS.clientName]: clientName || shopifyClientName || (isNoShow ? "No Show" : "Finito"),
    [CLIENT_CONTROL_FIELD_IDS.email]: textValue(body?.email),
    [CLIENT_CONTROL_FIELD_IDS.phone]: textValue(body?.phone),
    client_control_service_title: textValue(body?.serviceTitle),
    [CLIENT_CONTROL_FIELD_IDS.depositPaid]: trustedDepositPaid,
    [CLIENT_CONTROL_FIELD_IDS.paid]: trustedPaid,
    [CLIENT_CONTROL_FIELD_IDS.paymentMethod]: verifiedPaymentMethod,
    [CLIENT_CONTROL_FIELD_IDS.paymentGateway]: paymentGatewayAnswer,
    [CLIENT_CONTROL_FIELD_IDS.paymentStatus]: secondOrderDetails?.financialStatus || "",
    [CLIENT_CONTROL_FIELD_IDS.paymentVerified]: isFinalPaymentVerified,
    [CLIENT_CONTROL_FIELD_IDS.paymentReference]: secondOrderDetails?.paymentReference || "",
    [CLIENT_CONTROL_FIELD_IDS.paymentProcessedAt]: secondOrderDetails?.transactionProcessedAt || "",
    client_control_payment_breakdown: secondOrderDetails?.paymentBreakdown || [],
    [CLIENT_CONTROL_FIELD_IDS.shopifyOrder]: shopifyOrder,
    ...(typeof body?.products === "boolean" ? clientControlProductSelection(body.products) : {}),
    [CLIENT_CONTROL_FIELD_IDS.productsList]: productsListStr,
    [CLIENT_CONTROL_FIELD_IDS.correctness]: correctnessVal,
    [CLIENT_CONTROL_FIELD_IDS.serviceOwner]: isNoShow ? "NO SHOW" : undefined,
    [CLIENT_CONTROL_FIELD_IDS.serviceStaff]: isNoShow ? ["NO SHOW"] : undefined,
    [CLIENT_CONTROL_FIELD_IDS.clientPhoto]: mainPhotoValue,
    photo_prima_fronte: answerPhotoPrimaFronte || undefined,
    photo_prima_dietro: answerPhotoPrimaDietro || undefined,
    photo_dopo_fronte: answerPhotoDopoFronte || undefined,
    photo_dopo_dietro: answerPhotoDopoDietro || undefined,
    booking_id: textValue(body?.bookingId),
    second_shopify_order: secondShopifyOrder,
    shopify_note_order: shopifyNoteOrder,
    shopify_note_scope: body?.shopifyNoteScope || "selected",
    shopify_note_orders: dayNoteOrders,
    client_control_created_from: isNoShow ? "Tablet Clock No Show" : "Tablet Clock Finito",
    client_control_notes_text: isNoShow ? "Cliente non si è presentata (No Show)" : undefined,
    client_control_shopify_order_note: shopifyOrderNote || "",
    client_control_shopify_expected_paid: shopifyTotalPrice,
    client_control_declared_paid: moneyValue(body?.paid),
    client_control_declared_payment_method: manualPaymentMethod,
  } : {
    [CLIENT_CONTROL_FIELD_IDS.location]: location.name,
    [CLIENT_CONTROL_FIELD_IDS.clientName]: clientName || shopifyClientName || (isDraft ? "Cliente da completare" : ""),
    [CLIENT_CONTROL_FIELD_IDS.email]: textValue(body?.email),
    [CLIENT_CONTROL_FIELD_IDS.phone]: textValue(body?.phone),
    [CLIENT_CONTROL_FIELD_IDS.discoverySource]: body?.discoverySource === undefined ? undefined : textValue(body.discoverySource),
    [CLIENT_CONTROL_FIELD_IDS.discoveryOther]: body?.discoveryOther === undefined ? undefined : textValue(body.discoveryOther),
    client_control_service_title: textValue(body?.serviceTitle),
    [CLIENT_CONTROL_FIELD_IDS.depositPaid]: trustedDepositPaid,
    [CLIENT_CONTROL_FIELD_IDS.paid]: trustedPaid,
    [CLIENT_CONTROL_FIELD_IDS.paymentMethod]: verifiedPaymentMethod,
    [CLIENT_CONTROL_FIELD_IDS.paymentGateway]: paymentGatewayAnswer,
    [CLIENT_CONTROL_FIELD_IDS.paymentStatus]: secondOrderDetails?.financialStatus || "",
    [CLIENT_CONTROL_FIELD_IDS.paymentVerified]: isFinalPaymentVerified,
    [CLIENT_CONTROL_FIELD_IDS.paymentReference]: secondOrderDetails?.paymentReference || "",
    [CLIENT_CONTROL_FIELD_IDS.paymentProcessedAt]: secondOrderDetails?.transactionProcessedAt || "",
    client_control_payment_breakdown: secondOrderDetails?.paymentBreakdown || [],
    // In bozza la collaboratrice può essere ancora da scegliere: non cancellare
    // quella già salvata quando il campo non è stato compilato.
    [CLIENT_CONTROL_FIELD_IDS.serviceOwner]: staffNames[0] || undefined,
    [CLIENT_CONTROL_FIELD_IDS.serviceStaff]: staffNames.length ? staffNames : undefined,
    [CLIENT_CONTROL_FIELD_IDS.shopifyOrder]: shopifyOrder,
    [CLIENT_CONTROL_FIELD_IDS.instagramTag]: body?.instagramTag === undefined ? undefined : textValue(body.instagramTag),
    [CLIENT_CONTROL_FIELD_IDS.notes]: boolValue(body?.notes),
    client_control_notes_text: textValue(body?.customNoteText),
    worker_service_sections: workerServices,
    primary_staff_id: workerServices ? staffIds[0] : undefined,
    booking_id: textValue(body?.bookingId),
    [CLIENT_CONTROL_FIELD_IDS.beforeMedia]: boolValue(body?.beforeMedia),
    [CLIENT_CONTROL_FIELD_IDS.afterMedia]: boolValue(body?.afterMedia),
    ...clientControlProductSelection(boolValue(body?.products)),
    [CLIENT_CONTROL_FIELD_IDS.productsList]: productsListStr,
    [CLIENT_CONTROL_FIELD_IDS.review]: boolValue(body?.review),
    [CLIENT_CONTROL_FIELD_IDS.correctness]: correctnessVal,
    [CLIENT_CONTROL_FIELD_IDS.clientPhoto]: mainPhotoValue,
    photo_prima_fronte: answerPhotoPrimaFronte || undefined,
    photo_prima_dietro: answerPhotoPrimaDietro || undefined,
    photo_dopo_fronte: answerPhotoDopoFronte || undefined,
    photo_dopo_dietro: answerPhotoDopoDietro || undefined,
    second_shopify_order: secondShopifyOrder,
    shopify_note_order: shopifyNoteOrder,
    shopify_note_scope: body?.shopifyNoteScope || "selected",
    shopify_note_orders: isDraft ? undefined : dayNoteOrders,
    custom_services: Array.isArray(body?.customServices)
      ? body.customServices.map((value: unknown) => textValue(value)).filter(Boolean)
      : [],
    custom_grammi: textValue(body?.customGrammi),
    custom_lunghezza: textValue(body?.customLunghezza),
    custom_fasce: textValue(body?.customFasce),
    custom_atteggiamento: textValue(body?.customAtteggiamento),
    custom_extra_note: textValue(body?.customExtraNote),
    client_control_is_draft: isDraft,
    client_control_created_from: "Tablet Clock",
    client_control_shopify_order_note: shopifyOrderNote || "",
    client_control_shopify_expected_paid: shopifyTotalPrice,
    client_control_declared_paid: moneyValue(body?.paid),
    client_control_declared_payment_method: manualPaymentMethod,
  };

  const cleanAnswers = Object.fromEntries(
    Object.entries(answers).filter(([, value]) => value !== undefined),
  ) as Record<string, any>;

  const bookingId = textValue(body?.bookingId);
  const cleanOrder = shopifyOrder ? shopifyOrder.replace(/#/g, "").trim() : "";
  const cleanName = (clientName || shopifyClientName || "").trim().toLowerCase();

  let existingResponse = null;
  if (bookingId) {
    existingResponse = await prisma.serviceFormResponse.findFirst({
      where: {
        form_id: form.id,
        answers: { path: ["booking_id"], equals: bookingId },
      },
      orderBy: { created_at: "desc" },
    });
  }

  if (!existingResponse && (cleanOrder || cleanName)) {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const candidates = await prisma.serviceFormResponse.findMany({
      where: {
        form_id: form.id,
        created_at: { gte: todayStart },
      },
      orderBy: { created_at: "desc" },
    });

    existingResponse = candidates.find((r) => {
      const ans = (r.answers || {}) as Record<string, any>;
      const rOrder = String(ans[CLIENT_CONTROL_FIELD_IDS.shopifyOrder] || "").replace(/#/g, "").trim();
      const rName = String(ans[CLIENT_CONTROL_FIELD_IDS.clientName] || "").trim().toLowerCase();
      if (cleanOrder && rOrder === cleanOrder) return true;
      if (cleanName && rName === cleanName) return true;
      return false;
    }) || null;
  }

  const operation = existingResponse ? "updated" : "created";
  const previousAnswers = existingResponse
    ? ((existingResponse.answers || {}) as Record<string, unknown>)
    : null;
  if (workerServices && cleanAnswers.worker_service_sections) {
    const writer = body?.fromAppointmentPc === true && !operationalUser?.isPC
      ? await getOperationalUser(request, { requirePcWorker: true })
      : operationalUser;
    cleanAnswers.worker_service_sections = signServiceNotes(
      workerServices, previousAnswers?.worker_service_sections,
      writer?.id && writer.id !== "PC_CASSA" ? writer.name : null,
    );
  }
  if (!isDraft && !isFinito && !isNoShow) {
    // Keep the first completion date: editing a receipt tomorrow must not count it twice.
    cleanAnswers.client_control_completed_at = previousAnswers?.client_control_completed_at
      || (previousAnswers?.client_control_correctness === "Controllato" && previousAnswers?.client_control_is_draft !== true
        ? existingResponse!.created_at.toISOString() : new Date().toISOString());
  }
  let response: { id: string; created_at: Date };

  if (existingResponse) {
    if (workerServices && removesServiceNote(previousAnswers?.worker_service_sections, workerServices)) {
      if (operationalUser?.isPC || !canDeleteServiceNote(noteAccessUser?.role)) {
        return NextResponse.json({ error: "Solo un amministratore può eliminare una nota. Riapri la scheda per verificare le modifiche." }, { status: 403 });
      }
      if (!bookingId || previousAnswers?.booking_id !== bookingId) {
        return NextResponse.json({ error: "Verifica l’appuntamento prima di eliminare una nota." }, { status: 409 });
      }
    }
    // Editing a confirmed card automatically must not turn it back into a draft.
    if (body?.autoSave && previousAnswers?.client_control_is_draft === false) {
      cleanAnswers.client_control_is_draft = false;
      cleanAnswers[CLIENT_CONTROL_FIELD_IDS.correctness] = previousAnswers[CLIENT_CONTROL_FIELD_IDS.correctness];
    }
    const updatedAnswers = {
      ...(existingResponse.answers as Record<string, any>),
      ...cleanAnswers,
    };
    response = await prisma.serviceFormResponse.update({
      where: { id: existingResponse.id },
      data: {
        answers: updatedAnswers,
        updated_at: new Date(),
      },
      select: { id: true, created_at: true },
    });
  } else {
    response = await prisma.serviceFormResponse.create({
      data: {
        form_id: form.id,
        user_id: submitter.id,
        user_role: "TABLET",
        user_location_id: location.id,
        user_location_name: location.name,
        answers: cleanAnswers,
        status: "NEW",
        priority: "MEDIA",
        activity_log: [
          {
            type: "CREATED_FROM_TABLET",
            text: `Appuntamento creato dal tablet ${tabletDevice?.device_name || "Web"}`,
            at: new Date().toISOString(),
          },
        ],
      },
      select: { id: true, created_at: true },
    });
  }

  if (bookingId) {
    const auditAuthor = operationalUser?.name || operationalUser?.email || "Staff";
    const changes = previousAnswers
      ? clientControlChangeSummary(previousAnswers, { ...previousAnswers, ...cleanAnswers })
      : [];
    try {
      if (isDraft || operation === "created" || changes.length > 0) {
        await prisma.shopifyOrderComment.create({
          data: {
            order_name: bookingId,
            user_name: auditAuthor,
            user_role: operationalUser?.role || "DIPENDENTE",
            message:
              isDraft
                ? `BOZZA CONTROLLO CLIENTE SALVATA${changes.length ? ` · ${changes.join("; ")}` : ""}`
                : operation === "updated"
                ? `MODIFICA CONTROLLO CLIENTE · ${changes.join("; ")}`
                : `CREAZIONE CONTROLLO CLIENTE · Collaboratrici: ${staffNames.join(", ") || "non assegnate"}`,
          },
        });
      }
    } catch (auditError) {
      console.error("Impossibile registrare la cronologia del Controllo Cliente:", auditError);
    }
  }

  const customNote = isNoShow ? "Cliente non si è presentata (No Show)" : textValue(body?.customNoteText);
  const targetOrders = useDayPayments ? dayNoteOrders : shopifyNoteOrder
    ? extractShopifyOrderCodes(shopifyNoteOrder)
    : extractShopifyOrderCodes(body?.shopifyOrder);

  let noteSync = { succeeded: [] as string[], failed: [] as string[] };
  if (!isDraft && targetOrders.length > 0) {
    const writerName = isNoShow ? "NO SHOW" : (shopifyStaffNames.join(" e ") || "Staff");
    const collaboratorName = isNoShow ? "NO SHOW" : (shopifyStaffNames.join(", ") || "");

    noteSync = await syncClientControlNotes(targetOrders,
      singleOrder => appendShopifyOrderNote(singleOrder, writerName, customNote || "Stato cambiato", workerServices && !isNoShow ? { receiptKey: bookingId || response.id } : undefined),
      singleOrder => updateShopifyOrderMetafields(
        singleOrder,
        isNoShow ? "No Show" : "Controllato",
        customNote || "",
        collaboratorName
      ),
    );
  }

  let appointmentStatus: AppointmentStatusEntry | null = null;
  let agendaRevision: AppointmentAgendaRevision | undefined;
  if (bookingId && !isDraft) {
    try {
      const saved = await saveAppointmentStatus(bookingId, {
        status: isNoShow ? "NON_PRESENTATO" : "COMPLETATO",
        updatedBy: "Controllo Cliente",
        agendaRange: visibleAgendaRange(body?.range),
      });
      appointmentStatus = saved.entry;
      agendaRevision = saved.agendaRevision;
    } catch (err) {
      console.error("Failed to auto-set appointment status:", err);
    }
  }

  const warning = noteSync.failed.length
    ? `Scheda salvata, ma la nota non è stata completata sugli ordini ${noteSync.failed.map(order => `#${order}`).join(", ")}. Premi di nuovo Conferma controllo per riprovare.`
    : !isDraft && !targetOrders.length && (useDayPayments || customNote)
      ? useDayPayments
        ? "Scheda salvata. Nessun pagamento del giorno verificato: la nota non è stata inviata a Shopify."
        : "Scheda salvata. Nessun numero d’ordine Shopify valido per inviare la nota."
      : undefined;
  const statusWarning = bookingId && !isDraft && !appointmentStatus
    ? "Scheda salvata, ma lo stato dell’appuntamento non è stato aggiornato. Riprova a confermare."
    : undefined;

  return NextResponse.json({
    ok: true,
    id: response.id,
    operation,
    draft: isDraft,
    noteSync,
    appointmentStatus,
    agendaRevision,
    warning: [warning, statusWarning].filter(Boolean).join(" ") || undefined,
    createdAt: response.created_at.toISOString(),
  });
}
