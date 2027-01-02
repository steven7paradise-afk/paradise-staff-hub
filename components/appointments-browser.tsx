"use client";
import { glowUpLabel } from "@/lib/glow-up";
import { CowlendarSyncButton } from "./cowlendar-sync-button";
import { useVisitTimes } from "@/components/use-visit-times";
import { appointmentVisits, shopifyNotesForVisits } from "@/lib/appointment-visits";
import {
  normalizeAppointmentStatus,
  parseSavedAppointmentStatus,
  visibleAppointmentStatusChange,
  type AppointmentStatusChange,
  type AppointmentStatusValue,
} from "@/lib/appointment-status";
import { endAppointmentWorkerSession } from "@/lib/appointment-logout";
import { AppointmentsPinEntry } from "@/components/appointments-pin-entry";
import { canWorkAcrossAppointmentLocations, suggestEmployeeForAppointmentSalon, appointmentOperatorInSalon, isAvailableAppointmentServiceWorker, appointmentStaffDisplayName, isAlwaysActiveAppointmentStaff, matchesAppointmentOwnerName, matchAppointmentEmployeeIds } from "@/lib/appointment-staff-access";
import { restoreClientControlProducts } from "@/lib/client-control-products";
import { canDeleteServiceNote } from "@/lib/worker-service-sections";
import { WorkerServiceSections } from "@/components/worker-service-sections";
import { commitPendingDetails, combinedWorkerServiceNote, reconcileWorkerServices, orderedServiceStaff, restoreWorkerServices, type WorkerServiceSection } from "@/lib/worker-service-sections";
import { AppointmentWorkerConfirmation } from "@/components/appointment-worker-confirmation";
import { isPastCompletedAppointment, hasRecentWorkerConfirmation, rememberWorkerConfirmation, workerConfirmationSessionStorage } from "@/lib/appointment-worker-confirmation";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AppointmentsLiveRefresh } from "@/components/appointments-live-refresh";
import { AppointmentNoteDisclosure } from "@/components/appointment-note-disclosure";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Blend,
  Hourglass,
  CalendarCheck,
  CalendarDays,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CreditCard,
  Eye,
  EyeOff,
  Mail,
  MapPin,
  Building2, LogIn, Timer, NotebookPen, LockKeyhole, MessageSquare, MessageSquarePlus, MessageSquareText,
  MoreVertical,
  Phone,
  Search,
  Send,
  Sparkles,
  Trash,
  UserRound,
  UsersRound,
  MessageCircle,
  X,
  Loader2,
  RefreshCw,
  Cloud,
  ChevronDown,
  Receipt,
  User,
  ShoppingBag,
  Coins,
  Pencil,
  Ruler,
  Palette,
  FileText,
  Save,
  DollarSign,
  ExternalLink,
  History,
  GripVertical,
  LayoutGrid,
  List,
} from "lucide-react";
import { resolveDrivePhotoUrl } from "@/lib/photo-url";
import { appointmentSalonSlugFromName, appointmentSalonUrl, isCashierAppointmentSalon, normalizeAppointmentAgendaSalon } from "@/lib/appointment-salon-url";
import { appointmentDateKey, initialAppointmentDateFilter, isAppointmentDateKey } from "@/lib/appointment-date";
import { AppointmentSignModal } from "@/components/appointment-sign-modal";
import { GlobalFullscreenLayer } from "@/components/global-fullscreen-layer";
import { AppointmentPaymentNotice, AppointmentPaymentHistory } from "@/components/appointment-payment-notice";
import { clientControlParagraph, clientControlServiceSentence } from "@/lib/client-control-summary";
import serviceDetailsStyles from "@/components/service-details.module.css";
import canceledStyles from "@/components/appointments-canceled.module.css";
import { AppointmentsAdminUnlock } from "@/components/appointments-admin-unlock";
import { CLIENT_CONTROL_FIELD_IDS } from "@/lib/client-control-form";
import { isLikelySameCustomerEmail } from "@/lib/shopify-customer-match";
import { compareCanceledAppointmentsLast } from "@/lib/appointment-order";
import { overlappingAppointmentsByWorker } from "@/lib/appointment-overlap";
import { AgendaBrand } from "./agenda-brand";
import { RepubblicaAgendaToolbar } from "./repubblica-agenda-toolbar";
import { uniqueAppointmentPayment, appointmentDayPayments, canCorrectAppointmentClient } from "@/lib/appointment-payment-match";
import {
  allowsMissingFinalPaymentOrder,
  CLIENT_CONTROL_SERVICE_OPTIONS,
  type ClientControlService,
} from "@/lib/client-control-service-rules";

// PII Masking Utilities for Client Privacy (Phone & Email only)
function maskClientName(name?: string): string {
  if (!name || !name.trim()) return "Cliente non indicata";
  return name.trim();
}

function maskPhone(phone?: string): string {
  if (!phone || !phone.trim()) return "Telefono non disponibile";
  const cleaned = phone.trim();
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length < 6) return cleaned;
  const prefix = digits.slice(0, 3);
  const suffix = digits.slice(-3);
  const middle = "*".repeat(digits.length - 6);
  return `${prefix}${middle}${suffix}`;
}

function maskEmail(email?: string): string {
  if (!email || !email.trim() || !email.includes("@")) return email || "Email non disponibile";
  const [user, domain] = email.trim().split("@");
  if (user.length <= 3) return `${user[0]}***@${domain}`;
  const prefix = user.slice(0, 2);
  const suffix = user.slice(-2);
  return `${prefix}***${suffix}@${domain}`;
}

type ViewMode = "day" | "week" | "month";
type SalonFilter = "tutti" | "duomo" | "buenos-aires" | "repubblica";
type AppointmentDateFilterMode = "all" | "today" | "tomorrow" | "custom";
type BookingTeammate = {
  id: string;
  name: string;
  role?: string | null;
  locationName?: string | null;
  photoUrl?: string | null;
};

type TeamOption = BookingTeammate;

type ClientControlEmployee = {
  id: string;
  name: string;
  role?: string | null;
  photoUrl?: string | null;
  locationName?: string | null;
};

type ShopifyClientOrder = {
  id: string;
  customerId?: string | null;
  orderName: string;
  clientName: string;
  firstName?: string;
  lastName?: string;
  totalPrice: number;
  email: string;
  phone: string;
  addressLine?: string;
  city?: string;
  postalCode?: string;
  province?: string;
  country?: string;
  serviceTitle: string;
  note: string;
  createdAt: string;
  financialStatus?: string | null;
  sourceName?: string | null;
};

type ClientControlAppointmentForm = {
  primaryStaffId?: string;
  workerServices?: WorkerServiceSection[];
  salon: string;
  clientName: string;
  email: string;
  phone: string;
  serviceTitle: string;
  depositPaid: string;
  paid: string;
  staffIds: string[];
  shopifyOrder: string;
  secondShopifyOrder?: string;
  customNoteText: string;
  notes: boolean;
  beforeMedia: boolean;
  afterMedia: boolean;
  products: boolean;
  review: boolean;
  bookingId?: string | null;
};

function detectServiceDetails(serviceTitle?: string | null): string[] {
  const title = normalizeSearchValue(serviceTitle);
  const detected: string[] = [];
  const add = (service: ClientControlService) => {
    if (!detected.includes(service)) detected.push(service);
  };

  if (/riapplicazione|riapplica/.test(title)) add("Riapplicazione");
  else if (/applicazione|applica/.test(title)) add("Applicazione");
  if (/sistemazione\s+fasc(?:e|ia)/.test(title)) add("Sistemazione fasce");
  if (/rimozione|rimuovi|rimuovere/.test(title)) add("Rimozione");
  if (/piega|messa in piega/.test(title)) add("Piega");
  if (/taglio|spuntata/.test(title)) add("Taglio");
  if (/micro\s?cheratina/.test(title)) add("Microcheratina");
  if (/nanoplastia|nano\s?plastia/.test(title)) add("Nanoplastia");
  if (/colore|colorazione|tinta/.test(title)) add("Colore");
  if (/consulenz(?:a|e)/.test(title)) add("Consulenza");

  return detected;
}
function readStoredServiceDetails(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : String(value || "").split(/[,;|]+/);
  return raw
    .map((item) => String(item).trim())
    .filter((item) => CLIENT_CONTROL_SERVICE_OPTIONS.some((option) => option === item));
}

function detectDetailsFromOfficeNote(serviceTitle?: string | null, officeNote?: string | null) {
  const note = normalizeSearchValue(officeNote);
  const services = detectServiceDetails(`${serviceTitle || ""} ${officeNote || ""}`);
  if (/\bapp\.?\s*(?:\d|$)/.test(note) && !services.includes("Riapplicazione")) {
    services.push("Applicazione");
  }

  const gramsMatch = note.match(/\b(\d{2,3})\s*(?:grammi?|gr|g)\b/);
  const lengthMatch = note.match(/\b(\d{2,3})\s*cm\b/);
  const bandsMatch = note.match(/\b(\d{1,2})\s*fasc(?:e|ia)\b/);
  const attitude = ["Tranquilla", "Simpatica", "Esigente", "Pretenziosa"].find(
    (value) => note.includes(value.toLowerCase()),
  ) || "";

  return {
    services,
    grams: gramsMatch ? `${gramsMatch[1]}g` : "",
    length: lengthMatch ? `${lengthMatch[1]}cm` : "",
    bands: bandsMatch ? bandsMatch[1] : "",
    attitude,
  };
}

type ManualPaymentMethod = "CARTA" | "SHOPIFY" | "CONTANTI";

export function getShopifyAdminOrderUrl(orderNameOrId?: string | null, numericId?: string | number | null): string {
  const shopDomain = "c1uzax-u0";
  const numIdStr = numericId ? String(numericId).trim() : "";

  // 1. If numericId is a 10+ digit Shopify order ID (e.g. 8216417370458)
  if (numIdStr && /^\d{10,}$/.test(numIdStr)) {
    return `https://admin.shopify.com/store/${shopDomain}/orders/${numIdStr}`;
  }

  const nameStr = String(orderNameOrId || "").trim().replace(/^#/, "");
  if (!nameStr) return `https://admin.shopify.com/store/${shopDomain}/orders`;

  // 2. If nameStr itself is a 10+ digit numeric ID
  if (/^\d{10,}$/.test(nameStr)) {
    return `https://admin.shopify.com/store/${shopDomain}/orders/${nameStr}`;
  }

  // 3. Otherwise (e.g. "25311" or "#25311"), search directly by query "#25311"
  return `https://admin.shopify.com/store/${shopDomain}/orders?query=${encodeURIComponent("#" + nameStr)}`;
}

export function formatOrderDate(dateStr?: string | null): string {
  if (!dateStr) return "";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "";

    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const hours = String(d.getHours()).padStart(2, "0");
    const minutes = String(d.getMinutes()).padStart(2, "0");

    const now = new Date();
    const isToday =
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear();

    if (isToday) {
      return `Oggi ${hours}:${minutes}`;
    }

    return `${day}/${month}/${d.getFullYear()} ${hours}:${minutes}`;
  } catch {
    return "";
  }
}

function getOrderDayKey(dateStr?: string | null): string {
  if (!dateStr) return "data-sconosciuta";
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return "data-sconosciuta";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value || "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function formatOrderDay(dateStr?: string | null): string {
  if (!dateStr) return "Data non disponibile";
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return "Data non disponibile";
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(date);
}

function formatOrderTime(dateStr?: string | null): string {
  if (!dateStr) return "--:--";
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return "--:--";
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

type AppointmentRecord = {
  id: string;
  customerName: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  serviceTitle: string;
  serviceImageUrl?: string | null;
  bookingType?: string | null;
  shopifyOrderId?: string | null;
  bookingStr?: string | null;
  startDate: string;
  endDate?: string | null;
  dateKey: string;
  inferredSalon: SalonFilter | "altro";
  teammates: BookingTeammate[];
  priceAmount?: number | null;
  priceCurrency?: string | null;
  confirmationStatus?: string | null;
  financialStatus?: string | null;
  attendance?: string | null;
  isCanceled?: boolean;
  localStatus?: AppointmentStatusValue | string | null;
  statusUpdatedAt?: string | null;
  savedStatusUpdatedAt?: string | null;
  statusUpdatedBy?: string | null;
  arrivedAt?: string | null;
  statusStartedAt?: string | null;
  statusStoppedAt?: string | null;
  statusElapsedSeconds?: number | null;
  sheetMatched?: boolean;
  sheetNote?: string | null;
  customerUpdate?: {
    state?: "ON_THE_WAY" | "DELAYED";
    delayMinutes?: number | null;
    message?: string | null;
    updatedAt?: string;
  } | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  notesText?: string | null;
  paradiseNote?: string | null;
  glowUp?: { label: string; code: string | null } | null;
  noteSharing?: {readOnly: boolean; workers: {id:string; name:string}[]; version:string; recipientIds:string[]};
  noteLocked?: boolean;
  extraDetails?: Array<{ label: string; value: string }>;
};

type AppointmentComment = {
  stationOrder?: string | null;
  id: string;
  order_name: string;
  user_name: string;
  user_role: string;
  message: string;
  created_at: string;
};

function isClientControlAuditComment(comment: AppointmentComment) {
  const message = comment.message.trim().toUpperCase();
  return (
    message.startsWith("BOZZA CONTROLLO CLIENTE") ||
    message.startsWith("MODIFICA CONTROLLO CLIENTE") ||
    message.startsWith("CREAZIONE CONTROLLO CLIENTE") ||
    message.startsWith("CONTROLLO CLIENTE MODIFICATO") ||
    message.startsWith("CONTROLLO CLIENTE CREATO")
  );
}

type CustomerArrivalUpdate = NonNullable<AppointmentRecord["customerUpdate"]>;

function WhatsAppMark({ className = "size-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20.5 11.7a8.5 8.5 0 0 1-12.55 7.48L3.5 20.5l1.3-4.32A8.5 8.5 0 1 1 20.5 11.7Z" />
      <path d="M8.4 7.9c.2-.24.43-.26.66-.1l1.35 1.04c.25.2.3.45.15.72l-.57.96c.7 1.28 1.73 2.31 3.01 3.01l.96-.57c.27-.15.52-.1.72.15l1.04 1.35c.16.23.14.46-.1.66-.5.42-1.1.65-1.72.65-3.54 0-7.67-4.13-7.67-7.67 0-.62.23-1.22.65-1.72Z" />
    </svg>
  );
}

const salonOptions: Array<{ value: SalonFilter; label: string }> = [
  { value: "tutti", label: "Tutti" },
  { value: "duomo", label: "Duomo" },
  { value: "buenos-aires", label: "Buenos Aires" },
  { value: "repubblica", label: "Repubblica" },
];

const pcLinkManagerRoles = new Set(["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE"]);

const clientControlSalons = [
  { label: "Corso", value: "Salone Buenos Aires" },
  { label: "Repubblica", value: "Salone Repubblica" },
];

const clientControlNoteSuggestions = [
  "Cliente simpatica",
  "Cliente si e trovata bene",
  "Cliente poco collaborativa",
  "Cliente arrivata in ritardo",
  "Capelli molto sottili",
  "Capelli poco curati",
  "Cute sensibile",
  "Ha bisogno di consulenza colore",
  "Spiegata manutenzione a casa",
];

const extensionFormatOptions = [
  "100g 55cm",
  "150g 55cm",
  "200g 55cm",
  "100g 65cm",
  "150g 65cm",
  "200g 65cm",
];

const extensionColorOptions = [
  "1 - CAMY - NERO",
  "2 - ALY - CASTANO SCURO",
  "3 - GINY - CASTANO FONDENTE",
  "4 - ROXY - CASTANO",
  "4.A - ROXY - CASTANO",
  "4.B - ROXY - CASTANO",
  "5 - NOEMY - NOCCIOLA",
  "5.B - NOEMY - NOCCIOLA",
  "6 - FRANCY - CASTANO CHIARO",
  "6.B - FRANCY - CASTANO CHIARO",
  "7 - KARY - CARAMELLO",
  "8 MICHY - TOFFE MESCIATO",
  "8.A - MICHY - TOFFE MESCIATO",
  "8.B - MICHY - TOFFE MESCIATO",
  "9 - VERONICA - CASTANO & MIELE",
  "9.A - VERONICA - CASTANO & MIELE",
  "10 - GABY - BIONDO MIELE SFUMATO",
  "10.A - GABY - BIONDO MIELE SFUMATO",
  "10.B - GABY - BIONDO MIELE SFUMATO",
  "11 - EMY - BIONDO CENERE",
  "11.A - EMY - BIONDO CENERE",
  "12 - LISY - BIONDO RAMATO",
  "12.A - LISY - BIONDO RAMATO",
  "13 - LOLY - BIONDO & MIELE",
  "14 - PAMY - BIONDO MESCIATO",
  "14.A - PAMY - BIONDO MESCIATO",
  "15 - LEIDY - BIONDO NOCCIOLA",
];

const viewOptions: Array<{ value: ViewMode; label: string }> = [
  { value: "day", label: "Giorno" },
  { value: "week", label: "Settimana" },
  { value: "month", label: "Mese" },
];

const appointmentsPageSize = 25;
const agendaHours = Array.from({ length: 11 }, (_, index) => String(index + 9).padStart(2, "0"));
const appointmentHourFormatter = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  hour: "2-digit",
  hourCycle: "h23",
});

const appointmentStatusOptions: Array<{
  value: AppointmentStatusValue;
  label: string;
}> = [
  { value: "PRENOTATO", label: "Confermato" },
  { value: "NON_PRESENTATO", label: "Non presentato" },
  { value: "RIPROGRAMMATO", label: "Riprogrammato" },
  { value: "IN_ATTESA", label: "Arrivata" },
  { value: "INIZIATO", label: "In lavorazione" },
  { value: "COMPLETATO", label: "Completato" },
];

const agendaStatusOptions = [
  ...appointmentStatusOptions.filter(({ value }) => value !== "IN_ATTESA"),
  { value: "ARRIVATA", label: "Arrivata" },
  { value: "ANNULLATO", label: "Annullato" },
];

const cashierAgendaStatusOptions = [
  ...agendaStatusOptions,
  { value: "IN_ATTESA", label: "In attesa" },
];

const appointmentStatusLabels: Record<AppointmentStatusValue, string> = {
  PRENOTATO: "Confermato",
  RIPROGRAMMATO: "Riprogrammato",
  NON_PRESENTATO: "Non presentato",
  INIZIATO: "In lavorazione",
  IN_ATTESA: "Arrivata",
  COMPLETATO: "Completato",
  ARRIVATO_IN_RITARDO: "Arrivata",
  PAGATO: "Confermato",
};

const appointmentStatusClasses: Record<AppointmentStatusValue, string> = {
  PRENOTATO: "border-sky-100 bg-sky-50 text-sky-700",
  RIPROGRAMMATO: "border-violet-200 bg-violet-50 text-violet-800",
  NON_PRESENTATO: "border-red-100 bg-red-50 text-red-700",
  INIZIATO: "border-[#EAC4D6] bg-[#FBE8F0] text-[#843B5B]",
  IN_ATTESA: "border-amber-100 bg-amber-50 text-amber-700",
  COMPLETATO: "border-green-100 bg-green-50 text-green-700",
  ARRIVATO_IN_RITARDO: "border-orange-100 bg-orange-50 text-orange-700",
  PAGATO: "border-[#F1A7C3] bg-[#FFF1F6] text-[#B9476D]",
};

const weekDays = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];

function getInitials(value?: string | null) {
  return (value || "")
    .split(" ")
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .slice(0, 2)
    .map((chunk) => chunk[0]?.toUpperCase() || "")
    .join("");
}

function formatDateTime(value?: string | null) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("it-IT", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatDate(value?: string | null) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("it-IT", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

function getDateSearchValues(value?: string | null) {
  if (!value) return [];
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return [];
  return [
    localDateKey(date),
    new Intl.DateTimeFormat("it-IT", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(date),
    new Intl.DateTimeFormat("it-IT", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date),
    new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long" }).format(
      date,
    ),
    new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric" }).format(
      date,
    ),
    new Intl.DateTimeFormat("it-IT", { month: "long" }).format(date),
    formatDateTime(value),
  ];
}

function formatTime(value?: string | null) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatDuration(start?: string | null, end?: string | null) {
  if (!start || !end) return "-";
  const startDate = new Date(start);
  const endDate = new Date(end);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()))
    return "-";
  const minutes = Math.max(
    0,
    Math.round((endDate.getTime() - startDate.getTime()) / 60000),
  );
  return `${minutes} min`;
}

function formatMoney(amount?: number | null, currency?: string | null) {
  if (amount == null) return "-";
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: currency || "EUR",
  }).format(amount);
}

function normalizeSearchValue(value?: string | null) {
  return String(value || "")
    .toLowerCase()
    .replace(/#/g, "")
    .replace(/[^\p{L}\p{N}@.+\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function staffNamesReferToSamePerson(
  workerProfile: { id: string; name: string },
  assignedName?: string | null,
) {
  const normalizedWorker = normalizeSearchValue(workerProfile.name);
  const normalizedAssigned = normalizeSearchValue(assignedName);
  if (matchesAppointmentOwnerName(workerProfile, assignedName)) return true;
  const worker = normalizedWorker.split(" ").filter(Boolean);
  const assigned = normalizedAssigned.split(" ").filter(Boolean);
  if (!worker.length || !assigned.length) return false;
  if (worker.join(" ") === assigned.join(" ")) return true;
  if (worker[0] !== assigned[0] || assigned.length < 2 || worker.length < 2) {
    return false;
  }

  const assignedSurname = assigned[assigned.length - 1];
  const workerSurname = worker[worker.length - 1];
  return assignedSurname.length === 1
    ? workerSurname.startsWith(assignedSurname)
    : workerSurname === assignedSurname;
}

function formatOrderCode(value?: string | null) {
  const raw = String(value || "").trim();
  if (!raw) return "-";
  return raw.startsWith("#") ? raw : `#${raw}`;
}

function compactValue(value?: string | null, max = 96) {
  const cleaned = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned.length > max
    ? `${cleaned.slice(0, max - 1).trim()}...`
    : cleaned;
}

function getDetailValue(
  details: AppointmentRecord["extraDetails"],
  keywords: string[],
) {
  const normalizedKeywords = keywords.map((keyword) =>
    normalizeSearchValue(keyword),
  );
  return (
    details?.find((item) => {
      const label = normalizeSearchValue(item.label);
      return normalizedKeywords.some((keyword) => label.includes(keyword));
    })?.value || ""
  );
}

function getQuantityLabel(booking: AppointmentRecord) {
  return (
    compactValue(
      getDetailValue(booking.extraDetails, ["quantita", "qta", "quantity"]),
      18,
    ) || "1"
  );
}

function getCustomerContactLines(booking: AppointmentRecord) {
  const phone =
    booking.customerPhone ||
    getDetailValue(booking.extraDetails, [
      "numero telefono",
      "telefono",
      "phone",
    ]);
  const email =
    booking.customerEmail || getDetailValue(booking.extraDetails, ["email"]);
  const answers = (booking.extraDetails ?? [])
    .filter((item) => {
      const label = normalizeSearchValue(item.label);
      return (
        label.includes("dichiaro") ||
        label.includes("comprendo") ||
        label.includes("disponibile") ||
        label.includes("accett") ||
        label.includes("scelta") ||
        label.includes("ripr")
      );
    })
    .slice(0, 3);

  return {
    phone: compactValue(phone, 30),
    email: compactValue(email, 34),
    answers,
  };
}

type AppointmentNotePreview = {
  key: "shopify" | "office" | "booking" | "form";
  label: string;
  text: string;
  fullText: string;
};

function getBookingNotePreviews(
  booking: AppointmentRecord,
  officeNote?: string | null,
  completed = false,
  shopifyNote?: string | null,
) {
  const previews: AppointmentNotePreview[] = [];
  const seen = new Set<string>();
  const add = (key: AppointmentNotePreview["key"], label: string, value?: string | null) => {
    const text = compactValue(value, 260);
    const fullText = String(value || "").trim();
    const normalized = normalizeSearchValue(fullText);
    if (!text || !normalized || seen.has(normalized)) return;
    seen.add(normalized);
    previews.push({ key, label, text, fullText });
  };

  // La nota Shopify contiene il riepilogo operativo finale: deve diventare
  // visibile sulla board soltanto quando l'appuntamento è completato.
  add("shopify", "Nota Shopify", completed ? shopifyNote : null);
  add("office", completed ? "Nota completata" : "Nota ufficio", officeNote || booking.paradiseNote);
  add("booking", "Nota prenotazione", booking.notesText);
  const formNote = getDetailValue(booking.extraDetails, [
    "note",
    "nota",
    "comment",
    "memo",
  ]);
  add("form", "Nota modulo", formNote);
  return previews;
}

function AppointmentNotePreviews({
  notes,
  compact = false,
  expandable = false,
}: {
  notes: AppointmentNotePreview[];
  compact?: boolean;
  expandable?: boolean;
}) {
  if (!notes.length) return null;
  return (
    <div className={compact ? "mt-2 space-y-1" : "mt-2 space-y-1.5"}>
      {notes.map((note) => {
        const isCompleted = note.label === "Nota completata";
        const isShopify = note.key === "shopify";
        return (
        <div
          key={note.key}
          data-appointment-note={note.key}
          className={isShopify
            ? compact
              ? "appointment-note-preview rounded-lg border border-emerald-700 bg-emerald-50 px-2.5 py-2 text-[10px] font-bold leading-snug text-emerald-900 shadow-sm"
              : "appointment-note-preview rounded-xl border border-emerald-700 bg-emerald-50 px-3 py-2.5 text-xs font-black leading-relaxed text-emerald-900 shadow-sm"
            : isCompleted
            ? compact
              ? "appointment-note-preview rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-[9px] font-semibold leading-snug text-emerald-900"
              : "appointment-note-preview rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold leading-relaxed text-emerald-900"
            : compact
              ? "appointment-note-preview rounded-lg border border-[#F5DCE5] bg-[#FFF7FA] px-2.5 py-2 text-[9px] font-semibold leading-snug text-[#7E4353]"
              : "appointment-note-preview rounded-xl border border-[#F5DCE5] bg-[#FFF7FA] px-3 py-2 text-xs font-bold leading-relaxed text-[#7E4353]"}
        >
          <span className={`mb-0.5 flex items-center gap-1 text-[8px] font-black uppercase tracking-wider ${isShopify ? "text-emerald-800" : isCompleted ? "text-emerald-700" : "text-[#B9476D]"}`}>
            {isCompleted ? <Check className="size-3" /> : <MessageSquare className="size-3" />} {note.label}
          </span>
          {expandable ? (
            <AppointmentNoteDisclosure text={note.fullText} label={note.label} />
          ) : (
            <span className={compact ? "line-clamp-2" : "line-clamp-3"}>{note.text}</span>
          )}
        </div>
        );
      })}
    </div>
  );
}

function AppointmentInstantSearch({
  value,
  onSearchChange,
  plain = false,
}: {
  value: string;
  onSearchChange: (value: string) => void;
  plain?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  function updateSearch(nextValue: string) {
    setDraft(nextValue);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      onSearchChange(nextValue);
      timerRef.current = null;
    }, 60);
  }

  function clearSearch() {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setDraft("");
    onSearchChange("");
  }

  if (plain) return (
    <div className="relative flex items-center gap-2 rounded-[10px] border border-[#DAD6D3] bg-white px-3 focus-within:ring-2 focus-within:ring-[#2B6556] dark:border-white/20 dark:bg-[#202125]">
      <Search aria-hidden="true" className="size-4 shrink-0 text-[#6D6067] dark:text-white/65" />
      <label htmlFor="appointments-client-search" className="sr-only">Cerca cliente</label>
      <input
        id="appointments-client-search"
        type="search"
        value={draft}
        onChange={(event) => updateSearch(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Escape") clearSearch(); }}
        autoComplete="off"
        spellCheck={false}
        placeholder="Nome, telefono, email o numero ordine…"
        className="min-h-11 min-w-0 flex-1 appearance-none bg-transparent text-sm font-medium text-[#2B2429] outline-none dark:text-white [&::-webkit-search-cancel-button]:hidden"
      />
      {draft ? <button type="button" onClick={clearSearch} aria-label="Cancella ricerca" className="grid size-11 shrink-0 place-items-center rounded-lg text-[#6D6067] hover:bg-black/5 dark:text-white/65"><X className="size-4" /></button> : null}
    </div>
  );

  return (
    <div className="relative min-h-14 rounded-[18px] border border-white bg-white/95 shadow-[0_8px_24px_rgba(81,43,60,0.08)] transition focus-within:border-[#D86B9B] focus-within:ring-4 focus-within:ring-[#F7D9E7]">
      <span className="pointer-events-none absolute inset-y-0 left-0 z-10 grid w-14 place-items-center">
        <span className="grid size-9 place-items-center rounded-xl bg-[#FFF0F7] text-[#B44D79]">
          <Search className="size-5" strokeWidth={2.4} />
        </span>
      </span>
      <label htmlFor="appointments-client-search" className="pointer-events-none absolute left-14 top-1.5 text-[9px] font-black uppercase tracking-[0.16em] text-[#A93469]">
        Cerca cliente
      </label>
      <input
        id="appointments-client-search"
        type="search"
        value={draft}
        onChange={(event) => updateSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") clearSearch();
        }}
        autoComplete="off"
        spellCheck={false}
        placeholder="Nome, telefono, email o numero ordine…"
        className="h-14 w-full appearance-none rounded-[18px] bg-transparent pb-1 pl-14 pr-12 pt-4 text-sm font-bold text-[#24171D] outline-none placeholder:text-black/35 [&::-webkit-search-cancel-button]:hidden"
      />
      {draft ? (
        <button
          type="button"
          onClick={clearSearch}
          className="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-xl bg-[#F5EAF0] text-[#8E536F] transition hover:bg-[#F0D7E3] active:scale-95"
          aria-label="Cancella ricerca"
        >
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

function getOrderSearchVariants(value?: string | null) {
  const raw = String(value || "").trim();
  if (!raw) return [];
  const withoutHash = raw.replace(/^#/, "");
  return [...new Set([raw, withoutHash, `#${withoutHash}`].filter(Boolean))];
}

function getSalonLabel(value: AppointmentRecord["inferredSalon"]) {
  if (value === "duomo") return "Duomo";
  if (value === "repubblica") return "Repubblica";
  if (value === "buenos-aires") return "Buenos Aires";
  return "Altro";
}

function getDefaultAppointmentStatus(
  booking: AppointmentRecord,
): AppointmentStatusValue {
  return (
    normalizeAppointmentStatus(booking.localStatus) ||
    normalizeAppointmentStatus(booking.attendance) ||
    normalizeAppointmentStatus(booking.confirmationStatus) ||
    "PRENOTATO"
  );
}

function getPaymentLabel(booking: AppointmentRecord) {
  const financial = normalizeSearchValue(booking.financialStatus);
  if (financial.includes("partially paid") || financial.includes("partially_paid")) return "Acconto";
  if (financial.includes("paid") || financial.includes("pagato")) return "Pagamento registrato";
  return null;
}

function startOfWeek(date: Date) {
  const copy = new Date(date);
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function startOfCalendarMonth(date: Date) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  return startOfWeek(first);
}

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function addDays(date: Date, days: number) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function dateFromLocalKey(value?: string | null) {
  if (!value) return null;
  const [year, month, day] = value.split("-").map((part) => Number(part));
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

function getBookingDateKey(
  booking: Pick<AppointmentRecord, "startDate" | "dateKey">,
) {
  if ("dateKey" in booking && booking.dateKey) {
    return booking.dateKey;
  }

  return localDateKey(new Date(booking.startDate));
}

function getFirstVisibleBookingDate(bookings: AppointmentRecord[]) {
  const todayKey = localDateKey(new Date());
  const activeBookings = bookings.filter((booking) => !booking.isCanceled);
  const sorted = [...(activeBookings.length ? activeBookings : bookings)].sort(
    (a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime(),
  );
  const upcoming =
    sorted.find((booking) => getBookingDateKey(booking) >= todayKey) ||
    sorted[0];
  return dateFromLocalKey(upcoming?.dateKey) || new Date();
}

function getRangeLabel(view: ViewMode, anchorDate: Date) {
  if (view === "day") {
    return new Intl.DateTimeFormat("it-IT", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(anchorDate);
  }

  if (view === "week") {
    const start = startOfWeek(anchorDate);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return `${new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short" }).format(start)} - ${new Intl.DateTimeFormat(
      "it-IT",
      {
        day: "numeric",
        month: "short",
        year: "numeric",
      },
    ).format(end)}`;
  }

  return new Intl.DateTimeFormat("it-IT", {
    month: "long",
    year: "numeric",
  }).format(anchorDate);
}

function getPrevDate(view: ViewMode, date: Date) {
  const next = new Date(date);
  if (view === "day") next.setDate(next.getDate() - 1);
  else if (view === "week") next.setDate(next.getDate() - 7);
  else next.setMonth(next.getMonth() - 1);
  return next;
}

function getNextDate(view: ViewMode, date: Date) {
  const next = new Date(date);
  if (view === "day") next.setDate(next.getDate() + 1);
  else if (view === "week") next.setDate(next.getDate() + 7);
  else next.setMonth(next.getMonth() + 1);
  return next;
}

function Avatar({
  name,
  photoUrl,
  size = "size-10",
}: {
  name: string;
  photoUrl?: string | null;
  size?: string;
}) {
  if (photoUrl) {
    return (
      <div
        className={`overflow-hidden rounded-2xl border border-black/5 bg-[#F7DCE3] ${size}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={resolveDrivePhotoUrl(photoUrl)}
          alt={name}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`grid place-items-center rounded-2xl bg-[#F7DCE3] font-black text-[#171717] ${size}`}
    >
      {getInitials(name) || "?"}
    </div>
  );
}

function ServiceImage({
  title,
  imageUrl,
  compact = false,
}: {
  title: string;
  imageUrl?: string | null;
  compact?: boolean;
}) {
  const sizeClass = compact ? "size-12 shrink-0" : "h-36 w-full";

  if (imageUrl) {
    return (
      <div
        className={`overflow-hidden rounded-2xl border border-black/5 bg-[#FFF1F6] ${sizeClass}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageUrl}
          alt={title}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`grid place-items-center rounded-2xl border border-black/5 bg-[#FFF1F6] text-[#C66170] ${sizeClass}`}
    >
      <CalendarDays className={compact ? "size-5" : "size-8"} />
    </div>
  );
}

type ActivePcWorker = {
  id: string;
  name: string;
  photo_url?: string | null;
  locationName: string;
  status: "IN" | "BREAK" | string;
  alwaysActive?: boolean;
  clockedInAt?: string | null;
  breakStartedAt?: string | null;
  externalIds?: string[];
  arrivalOnly?: boolean;
};

function formatPcBreakTimer(startedAt: string, now: number) {
  const elapsedSeconds = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const hours = Math.floor(elapsedSeconds / 3600);
  const minutes = Math.floor((elapsedSeconds % 3600) / 60);
  const seconds = elapsedSeconds % 60;
  const parts = hours > 0 ? [hours, minutes, seconds] : [minutes, seconds];
  return parts.map((part) => String(part).padStart(2, "0")).join(":");
}

function LivePcWorkerTimer({ startedAt }: { startedAt: string }) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [startedAt]);

  return <>{formatPcBreakTimer(startedAt, now)}</>;
}

function formatAppointmentTimer(totalSeconds: number) {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  return [hours, minutes, seconds]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

function ServiceOverrun({until}:{until:number}) {
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    const interval=window.setInterval(()=>setNow(Date.now()),15000);
    return ()=>window.clearInterval(interval);
  },[]);
  const minutes=Math.floor((now-until)/60000);
  return minutes>0 ? <div className="visit-warning"><Timer size={14}/>+{minutes} min sul previsto</div> : null;
}

function LiveAppointmentTimer({
  startedAt,
  elapsedSeconds = 0,
}: {
  startedAt?: string | null;
  elapsedSeconds?: number;
}) {
  const calculateElapsed = () => {
    const startedAtMs = startedAt ? new Date(startedAt).getTime() : Number.NaN;
    return Number.isFinite(startedAtMs)
      ? Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000))
      : Math.max(0, Number(elapsedSeconds || 0));
  };
  const [currentElapsed, setCurrentElapsed] = useState(calculateElapsed);

  useEffect(() => {
    setCurrentElapsed(calculateElapsed());
    if (!startedAt || !Number.isFinite(new Date(startedAt).getTime())) return;

    const interval = window.setInterval(
      () => setCurrentElapsed(calculateElapsed()),
      1000,
    );
    return () => window.clearInterval(interval);
  }, [startedAt, elapsedSeconds]);

  const value = formatAppointmentTimer(currentElapsed);
  return <span className="running-time">{value.slice(0,-2)}<span key={value}>{value.slice(-2)}</span></span>;
}

function LiveAppointmentDelay({ startDate, dateKey, showWaitingWarning }: {
  startDate: string;
  dateKey: string;
  showWaitingWarning: boolean;
}) {
  const scheduledAt = Date.parse(startDate);
  const [delay, setDelay] = useState<{ startDate: string; minutes: number } | null>(null);

  useEffect(() => {
    if (!Number.isFinite(scheduledAt) || appointmentDateKey() !== dateKey) return;

    let timeout: number;
    const update = () => {
      const now = new Date();
      if (appointmentDateKey(now) !== dateKey) {
        setDelay(null);
        return;
      }
      const elapsedMs = now.getTime() - scheduledAt;
      setDelay({ startDate, minutes: Math.max(0, Math.floor(elapsedMs / 60000)) });
      // Count whole minutes from the scheduled start, even if the client arrived early.
      const nextMinute = elapsedMs < 0 ? 60000 - elapsedMs : 60000 - (elapsedMs % 60000);
      timeout = window.setTimeout(update, nextMinute);
    };

    update();
    return () => window.clearTimeout(timeout);
  }, [dateKey, scheduledAt, startDate]);

  if (!delay || delay.startDate !== startDate || delay.minutes === 0) return null;
  if (showWaitingWarning && delay.minutes >= 5) {
    return <span
      data-waiting-warning="true"
      className="inline-flex w-fit items-center gap-1 rounded-full border border-red-200 bg-red-100 px-2 py-0.5 font-bold text-red-900"
    >
      <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="sr-only">Cliente ancora in attesa. </span>
      Ritardo · {delay.minutes} min
    </span>;
  }
  return <span className="font-bold text-[#8A4B0F]">Ritardo · {delay.minutes} min</span>;
}

function AppointmentArrivalTiming({ arrivedAt, paidAt, unavailable, startDate, dateKey, waiting, showWaitingWarning }: {
  arrivedAt: string | null;
  paidAt?: string;
  unavailable: boolean;
  startDate: string;
  dateKey: string;
  waiting: boolean;
  showWaitingWarning: boolean;
}) {
  const delay = waiting
    ? <LiveAppointmentDelay startDate={startDate} dateKey={dateKey} showWaitingWarning={showWaitingWarning} />
    : null;
  if (!arrivedAt || !Number.isFinite(Date.parse(arrivedAt))) {
    return showWaitingWarning ? delay : null;
  }
  const early = Date.parse(arrivedAt) < Date.parse(startDate);
  if (paidAt && Date.parse(paidAt) >= Date.parse(arrivedAt)) {
    const minutes = Math.floor((Date.parse(paidAt)-Date.parse(arrivedAt))/60000);
    const duration = minutes < 1 ? "meno di 1 min" : [minutes >= 60 && Math.floor(minutes/60)+" h", minutes%60 > 0 && minutes%60+" min"].filter(Boolean).join(" ");
    return <span className="visit-receipt" title={"Arrivo alle "+formatTime(arrivedAt)}>

      <small className="receipt-info"><span title="Ora di arrivo"><LogIn size={13} aria-hidden="true"/><span className="time-label">Arrivo</span> <time dateTime={arrivedAt}>{formatTime(arrivedAt)}</time></span><span title="Durata della visita"><Timer size={13} aria-hidden="true"/><span className="time-label">Durata</span> {duration}</span></small>
      {early && <small>In anticipo</small>}{delay}
    </span>;
  }
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium tabular-nums text-[#594653]">
      <span className="inline-flex items-center gap-1">
        <LogIn aria-hidden="true" className="size-3.5" />
        Arrivo <time dateTime={arrivedAt}>{formatTime(arrivedAt)}</time>
      </span>
      {appointmentDateKey(new Date(arrivedAt)) === appointmentDateKey() ? (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#301D2B] px-2.5 py-1 font-semibold text-white" title="Dall’arrivo al pagamento, inclusa l’attesa">
          <span className="size-1.5 rounded-full bg-[#FFBADA]" /> <Timer size={13} aria-hidden="true"/><span>Dall’arrivo</span> <LiveAppointmentTimer startedAt={arrivedAt} />
          {unavailable && <span>· Pagamento da verificare</span>}
        </span>
      ) : <span>Pagamento non verificato</span>}
      {early ? <span className="rounded-full bg-[#DFF1E6] px-2 py-0.5 font-bold text-[#2B6248]">In anticipo</span> : null}
      {delay}
    </span>
  );
}

function PcStaffLockScreen({ salon, onUnlock, receptionMode = false }: { salon: SalonFilter; onUnlock: (worker: ActivePcWorker) => void; receptionMode?: boolean }) {
  return <GlobalFullscreenLayer><AppointmentsPinEntry salon={salon} receptionMode={receptionMode} onUnlock={worker => onUnlock(worker)} /></GlobalFullscreenLayer>;
}

export function AppointmentsBrowser({
  initialBookings,
  corsoTeamOptions,
  isPC = false,
  pcLocationId = "",
  isRepubblicaCashier = false,
  pcReceptionMode = false,
  repubblicaBoard = false,
  appointmentRevision = null,
  initialSalon = "tutti",
  initialPcWorkerName = "",
  initialView = "day",
  initialAnchorDate,
  initialRangeFrom,
  initialRangeTo,
  initialScopeAll = false,
  locations = [],
  navigationBasePath,
  pageTitle = "Appuntamenti",
  pageSubtitle = "Clienti, arrivi e servizi in un’unica vista operativa",
  canManageParadiseNotes: allowParadiseNotes = false,
  arrivalOnly = false,
}: {
  initialBookings: AppointmentRecord[];
  corsoTeamOptions: TeamOption[];
  isPC?: boolean;
  pcLocationId?: string;
  isRepubblicaCashier?: boolean;
  pcReceptionMode?: boolean;
  repubblicaBoard?: boolean;
  appointmentRevision?: string | null;
  initialSalon?: SalonFilter;
  initialPcWorkerName?: string;
  initialView?: ViewMode;
  initialAnchorDate?: string;
  initialRangeFrom?: string;
  initialRangeTo?: string;
  initialScopeAll?: boolean;
  locations?: Array<{ id: string; name: string }>;
  navigationBasePath?: string;
  pageTitle?: string;
  pageSubtitle?: string;
  canManageParadiseNotes?: boolean;
  arrivalOnly?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isRefreshing, startTransition] = useTransition();
  const [liveCustomerUpdates, setLiveCustomerUpdates] = useState<
    Record<string, CustomerArrivalUpdate>
  >(() =>
    Object.fromEntries(
      initialBookings
        .filter((booking) => booking.customerUpdate)
        .map((booking) => [booking.id, booking.customerUpdate as CustomerArrivalUpdate]),
    ),
  );

  useEffect(() => {
    if (repubblicaBoard) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let requestInProgress = false;

    const synchronizeCustomerUpdates = async () => {
      if (document.visibilityState === "hidden") {
        timer = setTimeout(synchronizeCustomerUpdates, 1500);
        return;
      }

      if (requestInProgress) return;
      requestInProgress = true;

      try {
        const response = await fetch("/api/appointments/customer-updates", {
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        if (response.ok) {
          const payload = (await response.json()) as {
            updates?: Record<string, CustomerArrivalUpdate>;
          };
          if (!stopped && payload.updates) {
            setLiveCustomerUpdates((current) => {
              const next = payload.updates as Record<string, CustomerArrivalUpdate>;
              return JSON.stringify(current) === JSON.stringify(next) ? current : next;
            });
          }
        }
      } catch {
        // A temporary network error must not interrupt appointment management.
      } finally {
        requestInProgress = false;
        if (!stopped) timer = setTimeout(synchronizeCustomerUpdates, 5000);
      }
    };

    const synchronizeWhenVisible = () => {
      if (document.visibilityState === "visible") {
        if (timer) clearTimeout(timer);
        void synchronizeCustomerUpdates();
      }
    };

    void synchronizeCustomerUpdates();
    document.addEventListener("visibilitychange", synchronizeWhenVisible);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", synchronizeWhenVisible);
    };
  }, [repubblicaBoard]);

  // Signature Modal states
  const [signModalOpen, setSignModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<{
    type: "status" | "team" | "comment";
    payload: any;
  } | null>(null);

  // PC Link Generation Modal states
  const [pcGenModalOpen, setPcGenModalOpen] = useState(false);
  const [genSedeId, setGenSedeId] = useState("");
  const [genPcName, setGenPcName] = useState("");
  const [genAccessMode, setGenAccessMode] = useState<"worker" | "reception">("worker");
  const generatedPcLinkField = useRef<HTMLInputElement>(null);
  const [generatedLink, setGeneratedLink] = useState("");
  const [generatingLink, setGeneratingLink] = useState(false);
  const [genError, setGenError] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!repubblicaBoard && searchParams.get("refresh") === "true") {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("refresh");
      const base = navigationBasePath || appointmentSalonUrl(initialSalon === "tutti" ? null : initialSalon);
      router.replace(params.size ? `${base}?${params.toString()}` : base, { scroll: false });
    }
  }, [initialSalon, navigationBasePath, repubblicaBoard, router, searchParams]);

  useEffect(() => {
    const salonFromUrl = normalizeAppointmentAgendaSalon(searchParams.get("salone") || searchParams.get("salon"));
    const hasFixedSalon = isPC || (repubblicaBoard && Boolean(navigationBasePath && navigationBasePath !== "/appointments"));
    setSalon(hasFixedSalon ? initialSalon : salonFromUrl || initialSalon);
  }, [initialSalon, isPC, navigationBasePath, repubblicaBoard, searchParams]);

  function updateSalonFilter(nextSalon: SalonFilter) {
    if (isPC) return;
    setSalon(nextSalon);
    navigateToAppointmentRange(view, anchorDate, {
      salonOverride: nextSalon,
      from: dateFilter.from,
      to: dateFilter.to,
      scopeAll: dateFilter.mode === "all",
      replace: true,
    });
  }

  const [view, setView] = useState<ViewMode>(initialView);
  const [layoutMode, setLayoutMode] = useState<"table" | "board">("board");
  const pcRepubblica = isPC && initialSalon === "repubblica";
  const agendaDefaultSalon = navigationBasePath === "/appointments" ? "tutti" : initialSalon;
  const hasSeparateCorsoLocation = locations.some((location) => appointmentSalonSlugFromName(location.name) === "buenos-aires");
  const legacyCorsoOnRepubblica = (repubblicaBoard || pcRepubblica) && !hasSeparateCorsoLocation;
  const boardSalonName = repubblicaBoard || pcRepubblica ? "Salone Repubblica" : "Salone Corso";
  const [boardRosterRevision, setBoardRosterRevision] = useState("initial");
  const [boardActiveStaff, setBoardActiveStaff] = useState<ActivePcWorker[]>([]);
  const [boardStaffLoading, setBoardStaffLoading] = useState(true);
  const [boardStaffRetry, setBoardStaffRetry] = useState(0);
  const [boardStaffError, setBoardStaffError] = useState("");
  const [draggedBoardBookingId, setDraggedBoardBookingId] = useState<string | null>(null);
  const [boardDropTargetId, setBoardDropTargetId] = useState<string | null>(null);
  const [boardWorkerOrder, setBoardWorkerOrder] = useState<string[]>([]);
  const [showEmptyBoardWorkers, setShowEmptyBoardWorkers] = useState(repubblicaBoard);
  const [draggedBoardWorkerId, setDraggedBoardWorkerId] = useState<string | null>(null);
  const [boardWorkerDropTarget, setBoardWorkerDropTarget] = useState<{ id: string; position: "before" | "after" } | null>(null);
  const [boardStatusMenu, setBoardStatusMenu] = useState<{
    bookingId: string;
    x: number;
    y: number;
    touch?: boolean;
  } | null>(null);
  const [quickNoteBookingId, setQuickNoteBookingId] = useState<string | null>(null);
  const [recipients, setRecipients] = useState<string[]>([]);
  const [savedShares, setSavedShares] = useState<Record<string,{recipientIds:string[]; version:string}>>({});
  const [quickNoteText, setQuickNoteText] = useState("");
  const [paradiseNotes, setParadiseNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(initialBookings.map((booking) => [booking.id, booking.paradiseNote || ""])),
  );
  function renderGlowUp(services: typeof initialBookings) {
    const promoService = services.find(item => !item.isCanceled && item.glowUp);
    const badge = promoService?.glowUp;
    const label = promoService?.noteLocked && badge ? badge.label : glowUpLabel(services, paradiseNotes);
    if (!label) return null;
    const paid = label === "Pagato tutto";
    const promo = label === "Promo";
    const title = "The Last Glow Up · " + (paid || promo ? label : "Saldo " + label) + (badge?.code ? " · " + badge.code : "");
    const color = paid ? "bg-emerald-100 text-emerald-900" : promo ? "bg-pink-100 text-pink-900" : "bg-orange-100 text-orange-900";
    return (
      <span role="img" aria-label={title} title={title}
        className={`mr-1 inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 py-0.5 align-middle text-xs font-bold tracking-normal ${color}`}>
        <Sparkles size={14} strokeWidth={2.4} aria-hidden="true" />
        {paid ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : !promo && label}
        {badge?.code && <span className="ml-0.5 text-[10px] font-semibold">{badge.code}</span>}
      </span>
    );
  }
  const [shopifyNotesByBooking, setShopifyNotesByBooking] = useState<Record<string, string>>({});
  const visitShopifyNotes = useMemo(
    () => shopifyNotesForVisits(initialBookings, shopifyNotesByBooking),
    [initialBookings, shopifyNotesByBooking],
  );
  const boardLongPressTimerRef = useRef<number | null>(null);
  const boardScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const boardLongPressStartRef = useRef<{
    bookingId: string;
    x: number;
    y: number;
  } | null>(null);
  const boardLongPressTriggeredRef = useRef<string | null>(null);
  const boardTouchPointersRef = useRef(
    new Map<number, { bookingId: string; x: number; y: number }>(),
  );
  const [touchDraggedBoardBookingId, setTouchDraggedBoardBookingId] = useState<string | null>(null);
  const touchDraggedBoardBookingIdRef = useRef<string | null>(null);
  const touchBoardDropTargetIdRef = useRef<string | null>(null);
  const [salon, setSalon] = useState<SalonFilter>(initialSalon);
  const [anchorDate, setAnchorDate] = useState(
    () => dateFromLocalKey(initialAnchorDate) || new Date(),
  );
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(
    null,
  );
  const [searchTerm, setSearchTerm] = useState("");
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [internalNotes, setInternalNotes] = useState<Record<string, string>>(
    {},
  );
  const [showCanceled, setShowCanceled] = useState(false);
  const [visibleCount, setVisibleCount] = useState(appointmentsPageSize);
  const pendingStatusSaves = useRef(new Set<string>());
  const [savingStatusIds, setSavingStatusIds] = useState<ReadonlySet<string>>(() => new Set());
  const [savedAgendaRevisions, setSavedAgendaRevisions] = useState<{
    base: string;
    changes: ReadonlyMap<string, string>;
  } | null>(null);
  const acknowledgedAgendaRevisions = useMemo(() => {
    const acknowledged = new Set<string>();
    if (!appointmentRevision || savedAgendaRevisions?.base !== appointmentRevision) return acknowledged;
    let revision = savedAgendaRevisions.changes.get(appointmentRevision);
    while (revision && !acknowledged.has(revision)) {
      acknowledged.add(revision);
      revision = savedAgendaRevisions.changes.get(revision);
    }
    return acknowledged;
  }, [appointmentRevision, savedAgendaRevisions]);
  const agendaRange = appointmentRevision && initialRangeFrom && initialRangeTo
    ? { from: initialRangeFrom, to: initialRangeTo }
    : undefined;

  // Acknowledge the saved edit without swallowing changes from other sessions.
  function acknowledgeAgendaRevision(value: unknown) {
    if (!appointmentRevision || !value || typeof value !== "object") return;
    const { before, after } = value as { before?: unknown; after?: unknown };
    if (typeof before !== "string" || typeof after !== "string" || before === after) return;
    setSavedAgendaRevisions((current) => {
      const changes = new Map(current?.base === appointmentRevision ? current.changes : undefined);
      changes.set(before, after);
      return { base: appointmentRevision, changes };
    });
  }

  const pendingTeamSaves = useRef(new Set<string>());
  const [savingTeamIds, setSavingTeamIds] = useState<ReadonlySet<string>>(() => new Set());
  const [teamByBooking, setTeamByBooking] = useState<
    Record<string, BookingTeammate[]>
  >(() =>
    Object.fromEntries(
      initialBookings.map((booking) => [booking.id, booking.teammates]),
    ),
  );
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [isStaffDropdownOpen, setIsStaffDropdownOpen] = useState(false);
  const [filterStaff, setFilterStaff] = useState<string>("all");
  const [filterPayment, setFilterPayment] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterHour, setFilterHour] = useState("");
  const [dateFilter, setDateFilter] = useState(() => initialAppointmentDateFilter({
    initialRangeFrom,
    initialRangeTo,
    initialScopeAll,
  }));

  useEffect(() => {
    if (!initialBookings.length) return;
    const bookingsWithShopifyOrder = initialBookings.filter((booking) => booking.shopifyOrderId);
    const controller = new AbortController();

    fetch("/api/appointments/shopify-notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderIds: bookingsWithShopifyOrder.map((booking) => booking.shopifyOrderId),
        appointments: initialBookings.map((booking) => ({
          bookingId: booking.id,
          orderId: booking.shopifyOrderId,
        })),
      }),
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (!payload?.notes || controller.signal.aborted) return;
        const notesByOrderId = payload.notes as Record<string, string>;
        const notesByBooking = (payload.notesByBooking || {}) as Record<string, string>;
        setShopifyNotesByBooking(Object.fromEntries(
          initialBookings
            .map((booking) => [
              booking.id,
              notesByBooking[booking.id] || notesByOrderId[String(booking.shopifyOrderId)] || "",
            ] as const)
            .filter((entry) => Boolean(entry[1])),
        ));
      })
      .catch(() => {
        // Shopify notes are supplementary: the appointments page remains usable.
      });

    return () => controller.abort();
  }, [initialBookings]);

  useEffect(() => {
    setView(initialView);
    setAnchorDate(dateFromLocalKey(initialAnchorDate) || new Date());
    setDateFilter(initialAppointmentDateFilter({
      initialRangeFrom,
      initialRangeTo,
      initialScopeAll,
    }));
    setVisibleCount(appointmentsPageSize);
  }, [initialAnchorDate, initialRangeFrom, initialRangeTo, initialScopeAll, initialView]);

  const boardStaffScope = repubblicaBoard && !pcRepubblica
    ? "scope=repubblica-board"
    : layoutMode === "board" || repubblicaBoard
      ? `salone=${pcRepubblica ? "repubblica" : "buenos-aires"}&scope=salon`
      : null;

  useEffect(() => {
    if (!boardStaffScope) return;
    let active = true;
    let request: AbortController | null = null;

    async function loadBoardStaff() {
      if (request) return;
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch(`/api/appointments/pc/active-staff?${boardStaffScope}`, {
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(data)) {
          throw new Error(data?.error || "Impossibile recuperare il personale del salone.");
        }
        if (!active) return;
        setBoardActiveStaff(data);
        setBoardStaffError("");
      } catch (error) {
        if (!active) return;
        setBoardStaffError(controller.signal.aborted
          ? "Il personale non si è aggiornato in tempo."
          : error instanceof Error ? error.message : "Impossibile recuperare il personale del salone.");
      } finally {
        window.clearTimeout(timeout);
        request = null;
        if (active) setBoardStaffLoading(false);
      }
    }

    void loadBoardStaff();
    const interval = repubblicaBoard ? undefined : window.setInterval(loadBoardStaff, 60_000);
    return () => {
      active = false;
      request?.abort();
      window.clearInterval(interval);
    };
  }, [boardRosterRevision, boardStaffRetry, boardStaffScope, repubblicaBoard]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("appointments_board_worker_order");
      const parsed = saved ? JSON.parse(saved) : [];
      if (Array.isArray(parsed)) setBoardWorkerOrder(parsed.filter((id) => typeof id === "string"));
    } catch {
      setBoardWorkerOrder([]);
    }
  }, []);

  useEffect(() => {
    if (!boardWorkerOrder.length) return;
    try {
      window.localStorage.setItem("appointments_board_worker_order", JSON.stringify(boardWorkerOrder));
    } catch {
      // The board remains usable when local storage is unavailable.
    }
  }, [boardWorkerOrder]);

  function openAgendaPeriod(nextView: ViewMode, date: Date) {
    const range = rangeForView(nextView, date);
    setIsDatePickerOpen(false);
    navigateToAppointmentRange(nextView, date, range);
  }

  function changeAgendaDate(direction: -1 | 1) {
    const nextDate = new Date(anchorDate);
    if (view === "month") {
      nextDate.setDate(1);
      nextDate.setMonth(nextDate.getMonth() + direction);
    } else {
      nextDate.setDate(nextDate.getDate() + direction * (view === "week" ? 7 : 1));
    }
    openAgendaPeriod(view, nextDate);
  }

  function rangeForView(nextView: ViewMode, date: Date) {
    const start = new Date(date);
    const end = new Date(date);
    if (nextView === "week") {
      const weekStart = startOfWeek(date);
      start.setTime(weekStart.getTime());
      end.setTime(weekStart.getTime());
      end.setDate(end.getDate() + 6);
    } else if (nextView === "month") {
      start.setFullYear(date.getFullYear(), date.getMonth(), 1);
      end.setFullYear(date.getFullYear(), date.getMonth() + 1, 0);
    }
    return { from: localDateKey(start), to: localDateKey(end) };
  }

  function navigateToAppointmentRange(
    nextView: ViewMode,
    nextAnchor: Date,
    options?: {
      salonOverride?: SalonFilter;
      from?: string;
      to?: string;
      scopeAll?: boolean;
      forceRefresh?: boolean;
      replace?: boolean;
    },
  ) {
    const targetSalon = options?.salonOverride ?? salon;
    const range = options?.from && options?.to
      ? { from: options.from, to: options.to }
      : rangeForView(nextView, nextAnchor);
    const selectedDay = nextView === "day" && !options?.scopeAll && range.from === range.to
      ? dateFromLocalKey(range.from)
      : null;
    const effectiveAnchor = selectedDay || nextAnchor;
    setAnchorDate(effectiveAnchor);
    const params = new URLSearchParams();
    params.set("view", nextView);
    params.set("focus", localDateKey(effectiveAnchor));
    if (options?.scopeAll) {
      params.set("scope", "all");
    } else {
      params.set("from", range.from);
      params.set("to", range.to);
    }
    const worker = searchParams.get("worker");
    if (worker) params.set("worker", worker);
    if (searchParams.has("work")) params.set("work", searchParams.get("work") || "");
    if (options?.forceRefresh) params.set("refresh", "true");

    if (navigationBasePath === "/appointments" && targetSalon !== "tutti") {
      params.set("salone", targetSalon);
    }
    const base = navigationBasePath || appointmentSalonUrl(targetSalon === "tutti" ? null : targetSalon);
    const target = `${base}?${params.toString()}`;
    if (repubblicaBoard && !options?.forceRefresh && target === `${window.location.pathname}${window.location.search}`) return;
    startTransition(() => {
      if (options?.replace) router.replace(target, { scroll: false });
      else router.push(target, { scroll: false });
    });
  }

  useEffect(() => {
    // Refresh data without resetting the operator's date, filters or open order.
    if (repubblicaBoard || selectedBookingId || isFilterModalOpen || isDatePickerOpen) return;
    const timer = window.setInterval(() => {
      if (document.hidden || document.querySelector('.agenda-client, dialog[open], [role="dialog"]')) return;
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && (focused.matches("input, textarea, select") || focused.isContentEditable)) return;
      router.refresh();
    }, 300_000);
    return () => window.clearInterval(timer);
  }, [selectedBookingId, isFilterModalOpen, isDatePickerOpen, repubblicaBoard, router]);

  const [statusByBooking, setStatusByBooking] = useState<Record<string, AppointmentStatusChange>>({});
  const lastAppliedBookings = useRef(initialBookings);
  useEffect(() => {
    if (!repubblicaBoard || lastAppliedBookings.current === initialBookings) return;
    lastAppliedBookings.current = initialBookings;
    setTeamByBooking((current) => Object.fromEntries(initialBookings.map((booking) => [
      booking.id,
      savingTeamIds.has(booking.id) && current[booking.id] ? current[booking.id] : booking.teammates,
    ])));
  }, [initialBookings, repubblicaBoard, savingTeamIds]);
  useEffect(() => {
    setSavedShares({});
    setParadiseNotes(Object.fromEntries(initialBookings.map((booking) => [booking.id, booking.paradiseNote || ""])));
  }, [initialBookings]);

  const normalizedSearch = normalizeSearchValue(searchTerm);
  function getBookingTeam(booking?: AppointmentRecord | null): BookingTeammate[] {
    if (!booking) return [];
    const team = teamByBooking[booking.id] || booking.teammates;
    return Array.isArray(team) ? team : [];
  }

  function normalizeSalonName(value?: string | null) {
    return String(value ?? "")
      .toLowerCase()
      .replace(/^salone\s+/, "")
      .replace(/^corso\s+/, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function salonNameForBooking(booking: AppointmentRecord) {
    if (booking.inferredSalon === "repubblica" || (legacyCorsoOnRepubblica && booking.inferredSalon === "buenos-aires")) return "Salone Repubblica";
    return booking.inferredSalon === "buenos-aires"
      ? "Salone Buenos Aires"
      : "Salone Duomo";
  }

  function matchEmployeeIdsForBooking(
    booking: AppointmentRecord,
    employees: ClientControlEmployee[],
  ) {
    return matchAppointmentEmployeeIds(getBookingTeam(booking), employees, salonNameForBooking(booking));
  }

  function matchEmployeeIdForTeammate(
    teammate: Pick<BookingTeammate, "id" | "name">,
    employees: ClientControlEmployee[],
  ) {
    const byId = employees.find(employee => employee.id === teammate.id);
    if (byId) return byId.id;
    const normalizedName = normalizeSearchValue(teammate.name);
    if (!normalizedName) return null;
    const exact = employees.find(
      (employee) => normalizeSearchValue(employee.name) === normalizedName,
    );
    if (exact) return exact.id;

    const nameParts = normalizedName.split(" ").filter(Boolean);
    const compatible = employees.filter((employee) => {
      const employeeName = normalizeSearchValue(employee.name);
      return nameParts.every((part) => employeeName.split(" ").includes(part));
    });
    return compatible.length === 1 ? compatible[0].id : null;
  }

  function matchEmployeeIdsForStoredStaff(
    storedStaff: unknown,
    employees: ClientControlEmployee[],
  ) {
    const names = (Array.isArray(storedStaff) ? storedStaff : [storedStaff])
      .flatMap((value) =>
        typeof value === "string" ? value.split(/[,;\n]+/) : [],
      )
      .map((name) => normalizeSearchValue(name))
      .filter(Boolean);

    return employees
      .filter((employee) =>
        names.includes(normalizeSearchValue(employee.name)),
      )
      .map((employee) => employee.id);
  }

  const [clientControlOpen, setClientControlOpen] = useState(false);
  const [workerConfirmationOpen, setWorkerConfirmationOpen] = useState(false);
  const [workerConfirmationContext, setWorkerConfirmationContext] = useState<{ id: string; name: string } | null>(null);
  const [confirmationAttendance, setConfirmationAttendance] = useState<ActivePcWorker[]>([]);
  const [confirmationAttendanceLoading, setConfirmationAttendanceLoading] = useState(false);
  const [officeStaffAccess, setOfficeStaffAccess] = useState<{ allowed: boolean; workers: ClientControlEmployee[] }>({ allowed: false, workers: [] });
  const [confirmationAttendanceError, setConfirmationAttendanceError] = useState("");
  const [clientControlEmployees, setClientControlEmployees] = useState<
    ClientControlEmployee[]
  >([]);
  const [clientControlLoading, setClientControlLoading] = useState(false);
  const [clientControlSubmitting, setClientControlSubmitting] = useState(false);
  const [clientControlLastSave, setClientControlLastSave] = useState<"draft" | "confirmed" | null>(null);
  const [clientControlLastVisitAt, setClientControlLastVisitAt] = useState<string | null>(null);
  const [clientControlHistoryLoaded, setClientControlHistoryLoaded] = useState(false);
  const [clientControlLoadError, setClientControlLoadError] = useState("");
  const [serviceDetailsModalOpen, setServiceDetailsModalOpen] = useState(false);
  const [editingClientIdentity, setEditingClientIdentity] = useState(false);
  const clientControlRequestRef = useRef<AbortController | null>(null);

  const closingPanel = useRef(false);
  async function closeClientControl() {
    if (closingPanel.current || clientControlSubmitting) return;
    closingPanel.current = true;
    const controller = clientControlRequestRef.current;
    flushClientControlDraft();
    await clientControlAutoSaveQueueRef.current;
    closingPanel.current = false;
    if (controller !== clientControlRequestRef.current) return;
    if (clientControlPendingSaveRef.current) return;
    if (failedDraft.current && !window.confirm(
      failedDraft.current + "\n\nLa bozza non è stata salvata. Chiudere e perdere le ultime modifiche?"
    )) return;
    const panel = document.querySelector<HTMLElement>(".agenda-client:has(.duo)");
    if (panel?.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      closingPanel.current = true;
      panel.inert = true;
      const exit = panel.animate([{opacity:1,transform:"none"},{opacity:0,transform:"translateY(9px) scale(.993)"}],{duration:145,easing:"ease-in",fill:"forwards"});
      await exit.finished.catch(()=>{});
      closingPanel.current = false;
    }
    clientControlRequestRef.current?.abort();
    clientControlRequestRef.current = null;
    paymentLookupSequence.current += 1;
    setClientControlOpen(false);
    setWorkerConfirmationOpen(false);
    setShowShopifyOrdersPanel(false);
    setShowTodayOrdersDropdown(false);
    setSelectedShopifyNoteOrder("");
    setShopifyNoteFallbackToDeposit(false);
    setIsStaffDropdownOpen(false);
    setServiceDetailsModalOpen(false);
    setEditingClientIdentity(false);
  }
  const [clientControlPolishing, setClientControlPolishing] = useState(false);
  const [clientControlMessage, setClientControlMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [clientControlAppointmentComments, setClientControlAppointmentComments] =
    useState<AppointmentComment[]>([]);
  const clientControlChangeComments = useMemo(
    () => clientControlAppointmentComments.filter(isClientControlAuditComment),
    [clientControlAppointmentComments],
  );
  const clientControlProcessComments = useMemo(
    () => clientControlAppointmentComments.filter((comment) => !isClientControlAuditComment(comment)),
    [clientControlAppointmentComments],
  );
  const [selectedGrammi, setSelectedGrammi] = useState("");
  const [customGrammiInput, setCustomGrammiInput] = useState("");
  const [selectedLunghezza, setSelectedLunghezza] = useState("");
  const [selectedFasce, setSelectedFasce] = useState("");
  const [customFasceInput, setCustomFasceInput] = useState("");
  const [selectedAtteggiamento, setSelectedAtteggiamento] = useState("");
  const [extraNoteText, setExtraNoteText] = useState("");
  const [selectedServiceDetails, setSelectedServiceDetails] = useState<string[]>([]);
  const [isDepositUnlockedManually, setIsDepositUnlockedManually] = useState(false);
  const [isSecondUnlockedManually, setIsSecondUnlockedManually] = useState(false);

  function updateShopifyNote(overrides?: {
    grammi?: string;
    lunghezza?: string;
    fasce?: string;
    atteggiamento?: string;
    extraNote?: string;
    services?: string[];
  }) {
    const rawG = overrides?.grammi !== undefined ? overrides.grammi : selectedGrammi;
    const g = rawG === "custom" ? customGrammiInput : rawG;

    const l = overrides?.lunghezza !== undefined ? overrides.lunghezza : selectedLunghezza;

    const rawF = overrides?.fasce !== undefined ? overrides.fasce : selectedFasce;
    const f = rawF === "custom" ? customFasceInput : rawF;

    const a = overrides?.atteggiamento !== undefined ? overrides.atteggiamento : selectedAtteggiamento;
    const n = overrides?.extraNote !== undefined ? overrides.extraNote : extraNoteText;
    const services = overrides?.services !== undefined ? overrides.services : selectedServiceDetails;

    const formatted = clientControlServiceSentence({ services, grammi: g, lunghezza: l, fasce: f, atteggiamento: a, extraNote: n });

    setClientControlForm((prev) => ({
      ...prev,
      customNoteText: formatted,
      notes: Boolean(formatted.trim()),
    }));
  }
  const [clientControlForm, setClientControlForm] =
    useState<ClientControlAppointmentForm>({
      salon: "Salone Buenos Aires",
      clientName: "",
      email: "",
      phone: "",
      serviceTitle: "",
      depositPaid: "",
      paid: "",
      staffIds: [],
      shopifyOrder: "",
      secondShopifyOrder: "",
      customNoteText: "",
      notes: false,
      beforeMedia: false,
      afterMedia: false,
      products: false,
      review: false,
      bookingId: null,
    });
  const [maskClientPrivacy, setMaskClientPrivacy] = useState(false);
  const finalPaymentOptional = allowsMissingFinalPaymentOrder([
    ...(clientControlForm.workerServices?.flatMap(section => section.services) ?? selectedServiceDetails),
    clientControlForm.serviceTitle,
  ]);
  const clientControlFormRef = useRef(clientControlForm);
  const clientControlAutoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clientControlAutoSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const clientControlPendingSaveRef = useRef<(() => Promise<void>) | null>(null);
  const [draftStatus, setDraftStatus] = useState("Auto");
  const draftRevision = useRef(0);
  const failedDraft = useRef("");
  const clientControlObservedDraftRef = useRef<string | null>(null);

  useEffect(() => {
    clientControlFormRef.current = clientControlForm;
  }, [clientControlForm]);

  useEffect(() => {
    if (!clientControlForm.bookingId || !clientControlEmployees.length) return;
    const booking = initialBookings.find(
      (item) => item.id === clientControlForm.bookingId,
    );
    if (!booking) return;
    const bookingStaffIds = matchEmployeeIdsForBooking(
      booking,
      clientControlEmployees,
    );
    if (!bookingStaffIds.length) return;

    setClientControlForm((current) => {
      if (current.bookingId !== booking.id) return current;
      const alreadySynchronized =
        current.staffIds.length === bookingStaffIds.length &&
        current.staffIds.every((id) => bookingStaffIds.includes(id));
      if (alreadySynchronized) return current;
      const synchronizedForm = { ...current, staffIds: bookingStaffIds };
      clientControlFormRef.current = synchronizedForm;
      return synchronizedForm;
    });
  }, [
    clientControlEmployees,
    clientControlForm.bookingId,
    initialBookings,
    teamByBooking,
  ]);

  useEffect(() => () => {
    flushClientControlDraft();
  }, []);

  const [selectedOrderDetails, setSelectedOrderDetails] = useState<{
    id?: string;
    orderName: string;
    clientName: string;
    totalPrice: number;
    email: string;
    phone: string;
    serviceTitle: string;
    note: string;
    createdAt?: string;
    financialStatus?: string | null;
    paymentGateways?: string[];
    paymentMethod?: "CARTA" | "CASHMATIC" | "CONTANTI" | "MISTO" | "DA_VERIFICARE";
    paymentReference?: string | null;
    transactionStatus?: string | null;
    transactionProcessedAt?: string | null;
  } | null>(null);

  const [secondOrderDetails, setSecondOrderDetails] = useState<{
    id?: string;
    orderName: string;
    clientName: string;
    totalPrice: number;
    email: string;
    phone: string;
    serviceTitle: string;
    note: string;
    createdAt?: string;
    financialStatus?: string | null;
    paymentGateways?: string[];
    paymentMethod?: "CARTA" | "CASHMATIC" | "CONTANTI" | "MISTO" | "DA_VERIFICARE";
    paymentReference?: string | null;
    transactionStatus?: string | null;
    transactionProcessedAt?: string | null;
  } | null>(null);

  const [toastNotification, setToastNotification] = useState<{
    show: boolean;
    title: string;
    message: string;
    type: "success" | "error";
  }>({
    show: false,
    title: "",
    message: "",
    type: "success",
  });
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);
  function showPushToast(title: string, message: string, type: "success" | "error" = "success") {
    setToastNotification({
      show: true,
      title,
      message,
      type,
    });

    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      try {
        new Notification(title, {
          body: message,
        });
      } catch (e) {
        // ignore push errors
      }
    }

    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      setToastNotification((prev) => ({ ...prev, show: false }));
    }, 4000);
  }

  const [shopifyLookupLoading, setShopifyLookupLoading] = useState(false);
  const [secondShopifyLookupLoading, setSecondShopifyLookupLoading] = useState(false);
  const [manualPaymentMethod, setManualPaymentMethod] = useState<ManualPaymentMethod | null>(null);
  const [paymentMethodPrompt, setPaymentMethodPrompt] = useState<{
    open: boolean;
    gateways: string[];
    resumeSubmit: boolean;
  }>({ open: false, gateways: [], resumeSubmit: false });
  const paymentMethodNeedsChoice = Boolean(
    clientControlOpen &&
    secondOrderDetails &&
    String(secondOrderDetails.financialStatus || "").toLowerCase() === "paid" &&
    !["CARTA", "CASHMATIC", "CONTANTI", "MISTO"].includes(String(secondOrderDetails.paymentMethod || "")) &&
    !manualPaymentMethod,
  );

  async function handleShopifyOrderLookup(queryOverride?: string, signal?: AbortSignal) {
    const query = (queryOverride ?? clientControlForm.shopifyOrder ?? clientControlForm.clientName ?? "").trim();
    if (!query) return;

    setShopifyLookupLoading(true);
    try {
      const res = await fetch(`/api/shopify-order-lookup?query=${encodeURIComponent(query)}`, { signal });
      const data = await res.json().catch(() => null);

      if (res.ok && data && !signal?.aborted) {
        setSelectedOrderDetails({
          id: data.id ? String(data.id) : undefined,
          orderName: data.orderName || query,
          clientName: data.clientName || clientControlForm.clientName,
          totalPrice: data.totalPrice || 0,
          email: data.email || "",
          phone: data.phone || "",
          serviceTitle: Array.isArray(data.lineItems) ? data.lineItems.map((i: any) => i.title).join(", ") : "",
          note: data.note || "",
          createdAt: data.createdAt || data.created_at || "",
        });
        setClientControlForm((prev) => {
          const newOrder = data.orderName ? data.orderName.replace(/^#/, "") : prev.shopifyOrder;
          const newDeposit = data.totalPrice != null ? String(data.totalPrice) : prev.depositPaid;
          const newEmail = prev.email.trim() ? prev.email : (data.email || "");
          const newPhone = prev.phone.trim() ? prev.phone : (data.phone || "");
          const newClientName = prev.clientName.trim() ? prev.clientName : (data.clientName || "");

          return {
            ...prev,
            shopifyOrder: newOrder,
            depositPaid: newDeposit,
            email: newEmail,
            phone: newPhone,
            clientName: newClientName,
          };
        });
      }
    } catch (err) {
      if (!signal?.aborted) console.error("Failed to lookup Shopify order:", err);
    } finally {
      if (!signal?.aborted) setShopifyLookupLoading(false);
    }
  }

  async function handleSecondShopifyOrderLookup(
    queryOverride?: string,
    signal = clientControlRequestRef.current?.signal,
  ) {
    const query = (queryOverride ?? clientControlForm.secondShopifyOrder ?? "").trim();
    if (!query) return;

    setManualPaymentMethod(null);
    setSecondShopifyLookupLoading(true);
    try {
      const res = await fetch(`/api/shopify-order-lookup?query=${encodeURIComponent(query)}`, { signal });
      const data = await res.json().catch(() => null);

      if (res.ok && data && !signal?.aborted) {
        setSecondOrderDetails({
          id: data.id ? String(data.id) : undefined,
          orderName: data.orderName || query,
          clientName: data.clientName || clientControlForm.clientName,
          totalPrice: data.totalPrice || 0,
          email: data.email || "",
          phone: data.phone || "",
          serviceTitle: Array.isArray(data.lineItems) ? data.lineItems.map((i: any) => i.title).join(", ") : "",
          note: data.note || "",
          createdAt: data.createdAt || data.created_at || "",
          financialStatus: data.financialStatus || null,
          paymentGateways: Array.isArray(data.paymentGateways) ? data.paymentGateways : [],
          paymentMethod: data.paymentMethod || "DA_VERIFICARE",
          paymentReference: data.paymentReference || null,
          transactionStatus: data.transactionStatus || null,
          transactionProcessedAt: data.transactionProcessedAt || null,
        });
        setClientControlForm((prev) => ({
          ...prev,
          secondShopifyOrder: data.orderName ? data.orderName.replace(/^#/, "") : prev.secondShopifyOrder,
          paid: data.totalPrice != null ? String(data.totalPrice) : prev.paid,
        }));
      }
    } catch (err) {
      if (!signal?.aborted) console.error("Failed to lookup second Shopify order:", err);
    } finally {
      if (!signal?.aborted) setSecondShopifyLookupLoading(false);
    }
  }

  const [showTodayOrdersDropdown, setShowTodayOrdersDropdown] = useState(false);
  const [showShopifyOrdersPanel, setShowShopifyOrdersPanel] = useState(false);
  const [todayOrdersList, setTodayOrdersList] = useState<ShopifyClientOrder[]>([]);
  const [loadingTodayOrders, setLoadingTodayOrders] = useState(false);
  const [selectedShopifyNoteOrder, setSelectedShopifyNoteOrder] = useState("");
  const [shopifyNoteFallbackToDeposit, setShopifyNoteFallbackToDeposit] = useState(false);
  const [showManualShopifyCorrection] = useState(false);

  const paymentRefreshRef = useRef(fetchTodayShopifyOrders);
  const paymentLookupSequence = useRef(0);
  const paymentInFlight = useRef<number | null>(null);
  useEffect(() => { paymentRefreshRef.current = fetchTodayShopifyOrders; });
  useEffect(() => {
    if (!clientControlOpen || !clientControlForm.bookingId) return;
    const events = new EventSource("/api/appointments/events");
    let lastRevision: string | undefined;
    const refresh = () => {
      if (document.hidden) return;
      const form = clientControlFormRef.current;
      void paymentRefreshRef.current({ clientName: form.clientName, email: form.email, phone: form.phone, shopifyOrder: form.shopifyOrder }, true);
    };
    events.addEventListener("payments.changed", (event) => {
      // Opening the form already starts the first lookup. SSE replays the
      // current revision on every connection, including reconnects.
      const revision = (event as MessageEvent<string>).data;
      if (lastRevision !== undefined && lastRevision !== revision) refresh();
      lastRevision = revision;
    });
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      events.close();
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(timer);
    };
  }, [clientControlOpen, clientControlForm.bookingId]);

  async function fetchTodayShopifyOrders(identity?: { clientName?: string; email?: string; phone?: string; shopifyOrder?: string }, background = false) {
    if (background && paymentInFlight.current === paymentLookupSequence.current) return;
    const sequence = ++paymentLookupSequence.current;
    paymentInFlight.current = sequence;
    const lookupBookingId = clientControlFormRef.current.bookingId;
    if (!background) setLoadingTodayOrders(true);
    try {
      const params = new URLSearchParams({
        mode: "client_orders",
        clientName: identity?.clientName ?? clientControlForm.clientName ?? "",
        email: identity?.email ?? clientControlForm.email ?? "",
        phone: identity?.phone ?? clientControlForm.phone ?? "",
      });
      let lastLookupError: unknown = null;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          const res = await fetch(`/api/shopify-order-lookup?${params.toString()}`, { cache: "no-store" });
          const data = await res.json().catch(() => null);
          if (sequence !== paymentLookupSequence.current || clientControlFormRef.current.bookingId !== lookupBookingId) return;
          if (res.ok && Array.isArray(data?.orders)) {
            if (!data.orders.length) {
              lastLookupError = null;
              break;
            }
            setTodayOrdersList(current => background && JSON.stringify(current) === JSON.stringify(data.orders) ? current : data.orders);
            setShopifyNoteFallbackToDeposit(false);
            return;
          }
          lastLookupError = new Error("Ordini Shopify non disponibili");
        } catch (error) {
          lastLookupError = error;
        }
      }

      if (background && lastLookupError) return;
      if (lastLookupError) console.error("Failed to fetch client's Shopify orders:", lastLookupError);
      if (sequence !== paymentLookupSequence.current || clientControlFormRef.current.bookingId !== lookupBookingId) return;
      setTodayOrdersList(current => current.length ? [] : current);
      const depositOrder = String(
        identity?.shopifyOrder || clientControlFormRef.current.shopifyOrder || "",
      ).trim().replace(/^#/, "");
      if (depositOrder) {
        setShopifyNoteFallbackToDeposit(true);
      }
    } catch (err) {
      console.error("Failed to prepare client's Shopify order search:", err);
      if (sequence !== paymentLookupSequence.current || clientControlFormRef.current.bookingId !== lookupBookingId) return;
      const depositOrder = String(
        identity?.shopifyOrder || clientControlFormRef.current.shopifyOrder || "",
      ).trim().replace(/^#/, "");
      if (depositOrder) {
        setShopifyNoteFallbackToDeposit(true);
      }
    } finally {
      if (paymentInFlight.current === sequence) paymentInFlight.current = null;
      if (!background && sequence === paymentLookupSequence.current && clientControlFormRef.current.bookingId === lookupBookingId) setLoadingTodayOrders(false);
    }
  }

  function selectShopifyOrderFromList(
    order: ShopifyClientOrder,
    forceTarget?: "first" | "second"
  ) {
    const cleanName = order.orderName ? order.orderName.replace(/^#/, "") : "";
    setSelectedShopifyNoteOrder(cleanName);
    setShopifyNoteFallbackToDeposit(false);
    const isSecond = forceTarget
      ? forceTarget === "second"
      : Boolean(clientControlForm.shopifyOrder && clientControlForm.shopifyOrder.trim() !== "");

    if (isSecond) {
      setSecondOrderDetails(order);
      setClientControlForm((prev) => {
        const orderPriceStr = order.totalPrice != null ? String(order.totalPrice) : "";
        return {
          ...prev,
          secondShopifyOrder: cleanName,
          paid: orderPriceStr || prev.paid,
          email: prev.email.trim() ? prev.email : (order.email || ""),
          phone: prev.phone.trim() ? prev.phone : (order.phone || ""),
          clientName: prev.clientName.trim() ? prev.clientName : (order.clientName || ""),
        };
      });
      void handleSecondShopifyOrderLookup(cleanName);
    } else {
      setSelectedOrderDetails(order);
      setClientControlForm((prev) => {
        const orderPriceStr = order.totalPrice != null ? String(order.totalPrice) : "";
        return {
          ...prev,
          shopifyOrder: cleanName,
          depositPaid: orderPriceStr || prev.depositPaid,
          email: prev.email.trim() ? prev.email : (order.email || ""),
          phone: prev.phone.trim() ? prev.phone : (order.phone || ""),
          clientName: prev.clientName.trim() ? prev.clientName : (order.clientName || ""),
        };
      });
    }
    setShowTodayOrdersDropdown(false);
    setShowShopifyOrdersPanel(false);
  }

  const sortedTodayOrdersList = useMemo(() => {
    if (!todayOrdersList.length) return [];
    if (!clientControlForm.clientName && !clientControlForm.email && !clientControlForm.phone) return todayOrdersList;

    const phoneDigits = (clientControlForm.phone || "").replace(/\D/g, "");
    const emailClean = (clientControlForm.email || "").trim().toLowerCase();
    const nameNorm = (clientControlForm.clientName || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
    const nameParts = nameNorm.split(/\s+/).filter((p) => p.length > 1);

    return [...todayOrdersList].sort((a, b) => {
      const aPhone = (a.phone || "").replace(/\D/g, "");
      const bPhone = (b.phone || "").replace(/\D/g, "");

      const aEmail = (a.email || "").trim().toLowerCase();
      const bEmail = (b.email || "").trim().toLowerCase();

      const aName = (a.clientName || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
      const bName = (b.clientName || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();

      // Phone match
      const phoneMatchA = phoneDigits && aPhone && (phoneDigits === aPhone || phoneDigits.endsWith(aPhone) || aPhone.endsWith(phoneDigits));
      const phoneMatchB = phoneDigits && bPhone && (phoneDigits === bPhone || phoneDigits.endsWith(bPhone) || bPhone.endsWith(phoneDigits));

      // Email match
      const emailMatchA = isLikelySameCustomerEmail(emailClean, aEmail);
      const emailMatchB = isLikelySameCustomerEmail(emailClean, bEmail);

      // Full Name match (both first and last)
      const nameMatchA = nameNorm && aName && (nameNorm === aName || (nameParts.length >= 2 && aName.includes(nameParts[0]) && aName.includes(nameParts[nameParts.length - 1])));
      const nameMatchB = nameNorm && bName && (nameNorm === bName || (nameParts.length >= 2 && bName.includes(nameParts[0]) && bName.includes(nameParts[nameParts.length - 1])));

      const isMatchA = Boolean(phoneMatchA || emailMatchA || nameMatchA);
      const isMatchB = Boolean(phoneMatchB || emailMatchB || nameMatchB);

      if (isMatchA && !isMatchB) return -1;
      if (!isMatchA && isMatchB) return 1;
      return 0;
    });
  }, [todayOrdersList, clientControlForm.clientName, clientControlForm.email, clientControlForm.phone]);

  const clientMatchingOrders = useMemo(() => {
    if (!todayOrdersList.length) return [];

    const phoneDigits = (clientControlForm.phone || "").replace(/\D/g, "");
    const emailClean = (clientControlForm.email || "").trim().toLowerCase();
    const nameNorm = (clientControlForm.clientName || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
    const nameParts = nameNorm.split(/\s+/).filter((p) => p.length > 1);

    return todayOrdersList.filter((order) => {
      const oPhone = (order.phone || "").replace(/\D/g, "");
      const oEmail = (order.email || "").trim().toLowerCase();
      const oName = (order.clientName || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();

      // 1. Match Phone
      if (phoneDigits && oPhone && (phoneDigits === oPhone || phoneDigits.endsWith(oPhone) || oPhone.endsWith(phoneDigits))) {
        return true;
      }
      // 2. Match Email
      if (isLikelySameCustomerEmail(emailClean, oEmail)) {
        return true;
      }
      // 3. Match Full Name
      if (nameNorm && oName) {
        if (nameNorm === oName) return true;
        if (nameParts.length >= 2 && oName.includes(nameParts[0]) && oName.includes(nameParts[nameParts.length - 1])) {
          return true;
        }
      }
      return false;
    });
  }, [clientControlForm.clientName, clientControlForm.email, clientControlForm.phone, todayOrdersList]);

  const latestClientPaymentOrder = useMemo(() => {
    const booking = initialBookings.find((item) => item.id === clientControlForm.bookingId);
    return uniqueAppointmentPayment(clientMatchingOrders, clientControlForm, booking?.startDate, clientControlForm.shopifyOrder);
  }, [clientMatchingOrders, initialBookings, clientControlForm.bookingId, clientControlForm.shopifyOrder, clientControlForm.email, clientControlForm.phone]);

  const dayClientPayments = useMemo(() => {
    const booking = initialBookings.find(item => item.id === clientControlForm.bookingId);
    return appointmentDayPayments(todayOrdersList, clientControlForm, booking?.startDate, booking?.bookingStr || "");
  }, [todayOrdersList, initialBookings, clientControlForm.bookingId, clientControlForm.email, clientControlForm.phone]);

  // Suggested 1° Ordine (Acconto)
  const suggestedAccontoOrder = useMemo(() => {
    if (!clientMatchingOrders.length) return null;
    const isAccontoKey = (title?: string) => /acconto|booking|prenotazione|cowlendar|deposit/i.test(title || "");
    const explicit = clientMatchingOrders.find(
      (order) => order.totalPrice < 60 && isAccontoKey(order.serviceTitle),
    );
    if (explicit) return explicit;
    return clientMatchingOrders.find((order) => order.totalPrice < 60) || null;
  }, [clientMatchingOrders]);

  // Suggested 2° Ordine (Saldo Finale)
  const suggestedSaldoOrder = useMemo(() => {
    return latestClientPaymentOrder;
  }, [latestClientPaymentOrder]);

  const clientPaymentOrders = useMemo(() => {
    const uniqueOrders = new Map<string, ShopifyClientOrder>();
    [
      ...clientMatchingOrders,
      ...(selectedOrderDetails ? [selectedOrderDetails as ShopifyClientOrder] : []),
      ...(secondOrderDetails ? [secondOrderDetails as ShopifyClientOrder] : []),
    ].forEach((order) => {
      if (!order) return;
      uniqueOrders.set(String(order.id || order.orderName), order);
    });
    return Array.from(uniqueOrders.values()).sort((a, b) => {
      const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return bTime - aTime;
    });
  }, [clientMatchingOrders, secondOrderDetails, selectedOrderDetails]);

  const clientShopifyNoteHistory = useMemo(() => {
    const uniqueOrders = new Map<string, ShopifyClientOrder>();
    [
      ...clientMatchingOrders,
      ...(selectedOrderDetails ? [selectedOrderDetails as ShopifyClientOrder] : []),
      ...(secondOrderDetails ? [secondOrderDetails as ShopifyClientOrder] : []),
    ].forEach((order) => {
      const note = String(order?.note || "").trim();
      if (!order || !note) return;
      const key = String(order.id || order.orderName || `${order.createdAt}-${order.serviceTitle}`);
      uniqueOrders.set(key, { ...order, note });
    });

    return Array.from(uniqueOrders.values()).sort((a, b) => {
      const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return bTime - aTime;
    });
  }, [clientMatchingOrders, secondOrderDetails, selectedOrderDetails]);

  const clientShopifyNoteGroups = useMemo(() => {
    const groups = new Map<
      string,
      { dayKey: string; label: string; orders: ShopifyClientOrder[] }
    >();

    clientShopifyNoteHistory.slice(0, 8).forEach((order) => {
      const dayKey = getOrderDayKey(order.createdAt);
      const current = groups.get(dayKey);
      if (current) {
        current.orders.push(order);
        return;
      }
      groups.set(dayKey, {
        dayKey,
        label: formatOrderDay(order.createdAt),
        orders: [order],
      });
    });

    return Array.from(groups.values());
  }, [clientShopifyNoteHistory]);

  // Discovery is automatic; + explicitly selects the verified order.
  // Never replace a saved/manual selection merely because a payment event arrives.

  const clientControlEmployeeOptions = useMemo(() => {
    const rawList: ClientControlEmployee[] = [...clientControlEmployees];
    corsoTeamOptions.forEach((employee) => {
      rawList.push({
        id: employee.id,
        name: employee.name,
        photoUrl: employee.photoUrl,
        role: employee.role,
        locationName: employee.locationName,
      });
    });

    // Keep every real identity, including office colleagues with the same first name.
    const byId = new Map<string, ClientControlEmployee>();
    [...rawList, ...officeStaffAccess.workers].forEach(employee => byId.set(employee.id, employee));
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "it"));
  }, [clientControlEmployees, corsoTeamOptions, officeStaffAccess.workers]);

  const filteredClientControlEmployees = useMemo(() => {
    const selectedSalon = normalizeSalonName(clientControlForm.salon);
    return clientControlEmployeeOptions.filter((employee) => {
      return suggestEmployeeForAppointmentSalon(employee, selectedSalon);
    });
  }, [clientControlEmployeeOptions, clientControlForm.salon]);

  function appendClientControlNote(text: string) {
    const value = text.trim();
    if (!value) return;
    setClientControlForm((prev) => {
      const current = prev.customNoteText.trim();
      return {
        ...prev,
        customNoteText: current ? `${current}\n${value}` : value,
        notes: true,
      };
    });
  }

  function selectedClientControlStaffNames() {
    return clientControlForm.staffIds
      .map(
        (id) =>
          clientControlEmployeeOptions.find((employee) => employee.id === id)?.name,
      )
      .filter((name): name is string => Boolean(name));
  }

  function hasClientControlNoteContext() {
    return Boolean(
      clientControlForm.customNoteText.trim() ||
      clientControlForm.clientName.trim() ||
      clientControlForm.shopifyOrder.trim() ||
      clientControlForm.serviceTitle.trim() ||
      clientControlForm.depositPaid ||
      clientControlForm.paid ||
      clientControlForm.staffIds.length ||
      clientControlForm.notes ||
      clientControlForm.beforeMedia ||
      clientControlForm.afterMedia ||
      clientControlForm.products ||
      clientControlForm.review,
    );
  }

  async function polishClientControlNote() {
    if (!hasClientControlNoteContext() || clientControlPolishing) return;
    setClientControlPolishing(true);
    setClientControlMessage(null);
    try {
      const response = await fetch("/api/client-control/polish-note", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          note: clientControlForm.customNoteText.trim(),
          clientName: clientControlForm.clientName,
          serviceTitle: clientControlForm.serviceTitle,
          orderNumber: clientControlForm.shopifyOrder,
          salon: clientControlForm.salon,
          depositPaid: clientControlForm.depositPaid,
          paid: clientControlForm.paid,
          staffNames: selectedClientControlStaffNames(),
          checks: {
            notes: clientControlForm.notes,
            beforeMedia: clientControlForm.beforeMedia,
            afterMedia: clientControlForm.afterMedia,
            products: clientControlForm.products,
            review: clientControlForm.review,
          },
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.note)
        throw new Error(data?.error || "Non riesco a sistemare la nota.");
      setClientControlForm((prev) => ({
        ...prev,
        customNoteText: data.note,
        notes: true,
      }));
    } catch (error) {
      setClientControlMessage({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Non riesco a sistemare la nota.",
      });
    } finally {
      setClientControlPolishing(false);
    }
  }

  async function loadClientControlEmployees(signal: AbortSignal) {
    if (clientControlEmployees.length) return clientControlEmployees;
    const response = await fetch("/api/client-control/analytics?scope=employees", {
      cache: "no-store",
      signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(data?.employees)) {
      throw new Error(data?.error || "Non riesco a caricare le collaboratrici.");
    }
    const employees = data.employees as ClientControlEmployee[];
    if (signal.aborted) throw signal.reason;
    setClientControlEmployees(employees);
    return employees;
  }

  async function openClientControlForBooking(
    booking: AppointmentRecord,
    preferredTeammate?: Pick<BookingTeammate, "id" | "name">,
    openServiceDetails = false,
    boardWorker?: { id: string; name: string },
  ) {
    if (isArrivalOnly) return;
    if (repubblicaBoard && booking.isCanceled) {
      setSelectedBookingId(booking.id);
      return;
    }
    clientControlRequestRef.current?.abort();
    const requestController = new AbortController();
    clientControlRequestRef.current = requestController;
    failedDraft.current = "";
    setClientControlMessage(null);
    setClientControlLastSave(null);
    setShowShopifyOrdersPanel(false);
    setShowTodayOrdersDropdown(false);
    setSelectedShopifyNoteOrder("");
    setSelectedOrderDetails(null);
    setShopifyLookupLoading(false);
    setSecondOrderDetails(null);
    setSecondShopifyLookupLoading(false);
    setTodayOrdersList([]);
    setIsStaffDropdownOpen(false);
    setClientControlLastVisitAt(null);
    setClientControlHistoryLoaded(false);
    setClientControlLoadError("");
    setClientControlLoading(true);
    const assignedTeam = getBookingTeam(booking);
    const questionWorker = boardWorker?.id !== "unassigned" && boardWorker
      ? boardWorker : assignedTeam.length === 1 ? assignedTeam[0] : null;
    setWorkerConfirmationContext(questionWorker);
    const confirmedRecently = assignedTeam.length === 1 &&
      (!questionWorker || questionWorker.id === assignedTeam[0].id) &&
      (!preferredTeammate || preferredTeammate.id === assignedTeam[0].id) &&
      hasRecentWorkerConfirmation(workerConfirmationSessionStorage(), {
        bookingId: booking.id,
        operatorId: confirmationOperatorKey,
        salon: salonNameForBooking(booking),
        workerId: assignedTeam[0].id,
      });
    setWorkerConfirmationOpen(
      !isPastCompletedAppointment(booking.startDate, getBookingStatus(booking)) &&
      assignedTeam.length < 2 && !confirmedRecently,
    );
    setServiceDetailsModalOpen(openServiceDetails);
    setClientControlAppointmentComments([]);
    setManualPaymentMethod(null);
    setPaymentMethodPrompt({ open: false, gateways: [], resumeSubmit: false });
    const officeNote = booking.inferredSalon === "buenos-aires"
      ? String(paradiseNotes[booking.id] || booking.paradiseNote || "").trim()
      : "";
    const inferredOfficeDetails = detectDetailsFromOfficeNote(
      booking.serviceTitle,
      officeNote,
    );
    const inferredGrammi = inferredOfficeDetails.grams;
    const inferredFasce = inferredOfficeDetails.bands;

    setSelectedGrammi(
      inferredGrammi
        ? ["100g", "150g", "200g"].includes(inferredGrammi)
          ? inferredGrammi
          : "custom"
        : "",
    );
    setCustomGrammiInput(
      inferredGrammi && !["100g", "150g", "200g"].includes(inferredGrammi)
        ? inferredGrammi
        : "",
    );
    setSelectedLunghezza(
      ["50cm", "55cm", "65cm", "75cm"].includes(inferredOfficeDetails.length)
        ? inferredOfficeDetails.length
        : "",
    );
    setSelectedFasce(
      inferredFasce
        ? ["1", "2", "3", "4", "5"].includes(inferredFasce)
          ? inferredFasce
          : "custom"
        : "",
    );
    setCustomFasceInput(
      inferredFasce && !["1", "2", "3", "4", "5"].includes(inferredFasce)
        ? inferredFasce
        : "",
    );
    setSelectedAtteggiamento(inferredOfficeDetails.attitude);
    setExtraNoteText("");
    const detectedServiceDetails = inferredOfficeDetails.services;
    setSelectedServiceDetails(detectedServiceDetails);
    setIsDepositUnlockedManually(false);
    setIsSecondUnlockedManually(false);
    try {
      const salonName = salonNameForBooking(booking);
      const baseForm: ClientControlAppointmentForm = {
        salon: clientControlSalons.some((option) => option.value === salonName)
          ? salonName
          : "Salone Buenos Aires",
        clientName: booking.customerName || "",
        email: booking.customerEmail || "",
        phone:
          booking.customerPhone ||
          getDetailValue(booking.extraDetails, [
            "numero telefono",
            "telefono",
            "phone",
          ]) ||
          "",
        serviceTitle: booking.serviceTitle || "",
        depositPaid:
          booking.bookingStr && booking.priceAmount != null
            ? String(booking.priceAmount)
            : "",
        paid: "",
        staffIds: preferredTeammate
          ? [matchEmployeeIdForTeammate(preferredTeammate, clientControlEmployees)].filter(
              (id): id is string => Boolean(id),
            )
          : matchEmployeeIdsForBooking(booking, clientControlEmployees),
        shopifyOrder: booking.bookingStr
          ? booking.bookingStr.replace(/^#/, "")
          : "",
        customNoteText: [
          detectedServiceDetails.length ? `Servizi: ${detectedServiceDetails.join(", ")}` : "",
          inferredGrammi ? `Grammi: ${inferredGrammi}` : "",
          inferredOfficeDetails.length ? `Lunghezza: ${inferredOfficeDetails.length}` : "",
          inferredFasce ? `Fasce: ${inferredFasce}` : "",
          inferredOfficeDetails.attitude ? `Cliente: ${inferredOfficeDetails.attitude}` : "",
        ].filter(Boolean).join(" • "),
        notes: Boolean(officeNote),
        beforeMedia: false,
        afterMedia: false,
        products: false,
        review: false,
        bookingId: booking.id,
      };

      clientControlFormRef.current = baseForm;
      setClientControlForm(baseForm);
      setClientControlOpen(true);

      // Start payment history independently of the customer record and employee list.
      void fetchTodayShopifyOrders({
        clientName: baseForm.clientName,
        email: baseForm.email,
        phone: baseForm.phone,
        shopifyOrder: baseForm.shopifyOrder,
      });
      if (booking.bookingStr || booking.customerName) {
        void handleShopifyOrderLookup(booking.bookingStr || booking.customerName, requestController.signal);
      }
    } catch (error) {
      console.error("Failed to open client control form:", error);
      setClientControlOpen(true);
      setClientControlMessage({
        type: "error",
        text: "Ho aperto il form, ma alcuni dati appuntamento non sono stati caricati.",
      });
    }

    const signal = requestController.signal;
    const timeout = window.setTimeout(() => requestController.abort("timeout"), 8000);
    const [employeesResult, bookingNotesResult] = await Promise.allSettled([
      loadClientControlEmployees(signal),
      fetch(
        `/api/appointments/comments?scope=client-control&bookingId=${encodeURIComponent(booking.id)}${booking.bookingStr ? `&orderName=${encodeURIComponent(booking.bookingStr)}` : ""}${booking.customerName ? `&clientName=${encodeURIComponent(booking.customerName)}` : ""}&appointmentDate=${encodeURIComponent(booking.startDate)}`,
        { signal, cache: "no-store" },
      ).then(async (response) => {
        const data = await response.json();
        if (!response.ok || !Array.isArray(data?.comments)) throw new Error("Storico non disponibile.");
        return data;
      }),
    ]);

    window.clearTimeout(timeout);
    if (clientControlRequestRef.current !== requestController) return;
    setClientControlLoading(false);
    if (signal.aborted || employeesResult.status === "rejected" || bookingNotesResult.status === "rejected") {
      setClientControlLoadError("Non riesco a caricare tutti i dati della scheda. Riprova.");
      setWorkerConfirmationOpen(false);
      return;
    }
    const employees = employeesResult.value;
    const bookingNotes = bookingNotesResult.value;

    const existingAnswers = bookingNotes?.existingControl?.answers as Record<string, any> | undefined;
    if (existingAnswers) {
      setSelectedShopifyNoteOrder(
        String(
          existingAnswers.shopify_note_scope === "day" ? "" : existingAnswers.shopify_note_order || "",
        ).replace(/^#/, ""),
      );
    }
    setClientControlLastVisitAt(
      typeof bookingNotes?.lastVisitAt === "string" ? bookingNotes.lastVisitAt : null,
    );
    setClientControlAppointmentComments(
      Array.isArray(bookingNotes?.comments) ? bookingNotes.comments : [],
    );
    const preferredEmployeeId = preferredTeammate
      ? matchEmployeeIdForTeammate(preferredTeammate, employees)
      : null;
    const storedStaffIds = existingAnswers
      ? matchEmployeeIdsForStoredStaff(
          existingAnswers[CLIENT_CONTROL_FIELD_IDS.serviceStaff],
          employees,
        )
      : [];
    const bookingStaffIds = matchEmployeeIdsForBooking(booking, employees);

    setClientControlForm((current) => {
      if (current.bookingId !== booking.id) return current;
      if (existingAnswers) {
        const storedControlNote = String(
          existingAnswers.client_control_notes_text || current.customNoteText || bookingNotes?.shopifyNote || "",
        ).trim();
        return {
          ...current,
          staffIds: preferredEmployeeId
            ? [preferredEmployeeId]
            : bookingStaffIds.length
            ? bookingStaffIds
            : storedStaffIds.length
            ? storedStaffIds
            : current.staffIds.length
            ? current.staffIds
            : [],
          secondShopifyOrder: String(existingAnswers.second_shopify_order || existingAnswers.secondShopifyOrder || ""),
          paid: existingAnswers[CLIENT_CONTROL_FIELD_IDS.paid] !== undefined && existingAnswers[CLIENT_CONTROL_FIELD_IDS.paid] !== null
            ? String(existingAnswers[CLIENT_CONTROL_FIELD_IDS.paid])
            : current.paid,
          depositPaid: existingAnswers[CLIENT_CONTROL_FIELD_IDS.depositPaid] !== undefined && existingAnswers[CLIENT_CONTROL_FIELD_IDS.depositPaid] !== null
            ? String(existingAnswers[CLIENT_CONTROL_FIELD_IDS.depositPaid])
            : current.depositPaid,
          shopifyOrder: String(existingAnswers[CLIENT_CONTROL_FIELD_IDS.shopifyOrder] || current.shopifyOrder || ""),
          customNoteText: storedControlNote,
          notes: Boolean(existingAnswers[CLIENT_CONTROL_FIELD_IDS.notes]) || Boolean(officeNote),
          beforeMedia: Boolean(existingAnswers[CLIENT_CONTROL_FIELD_IDS.beforeMedia]),
          afterMedia: Boolean(existingAnswers[CLIENT_CONTROL_FIELD_IDS.afterMedia]),
          products: restoreClientControlProducts(existingAnswers),
          review: Boolean(existingAnswers[CLIENT_CONTROL_FIELD_IDS.review]),
        };
      }
      return {
        ...current,
        staffIds: preferredEmployeeId
          ? [preferredEmployeeId]
          : bookingStaffIds.length
          ? bookingStaffIds
          : current.staffIds,
        customNoteText:
          current.customNoteText || bookingNotes?.shopifyNote || "",
      };
    });
    setClientControlForm(current => {
      if (current.bookingId !== booking.id) return current;
      const boardEmployeeId = questionWorker ? matchEmployeeIdForTeammate(questionWorker, employees) : null;
      const savedPrimary = typeof existingAnswers?.primary_staff_id === "string" ? existingAnswers.primary_staff_id : "";
      const primaryStaffId = current.staffIds.includes(savedPrimary) ? savedPrimary
        : boardEmployeeId && current.staffIds.includes(boardEmployeeId) ? boardEmployeeId : current.staffIds[0];
      const staffIds = orderedServiceStaff(current.staffIds, primaryStaffId);
      const workerServices = restoreWorkerServices(existingAnswers, staffIds, officeNote, {
        services: detectedServiceDetails, grammi: inferredGrammi || "", lunghezza: inferredOfficeDetails.length || "",
        fasce: inferredFasce || "", atteggiamento: inferredOfficeDetails.attitude || "",
      });
      return { ...current, staffIds, primaryStaffId, workerServices,
        customNoteText: combinedWorkerServiceNote(workerServices, employees, booking.startDate),
      };
    });
    setClientControlHistoryLoaded(true);

    if (preferredTeammate && !preferredEmployeeId) {
      setClientControlMessage({
        type: "error",
        text: `${preferredTeammate.name} non è collegata a un profilo interno. Puoi selezionarla manualmente nel Controllo Cliente.`,
      });
    }

    if (existingAnswers) {
      const secOrder = String(existingAnswers.second_shopify_order || existingAnswers.secondShopifyOrder || "").trim();
      if (secOrder) {
        void handleSecondShopifyOrderLookup(secOrder, signal);
      }
      if (existingAnswers.custom_grammi) {
        const g = String(existingAnswers.custom_grammi);
        if (["100g", "150g", "200g"].includes(g)) {
          setSelectedGrammi(g);
        } else {
          setSelectedGrammi("custom");
          setCustomGrammiInput(g);
        }
      }
      if (existingAnswers.custom_lunghezza) {
        setSelectedLunghezza(String(existingAnswers.custom_lunghezza));
      }
      if (existingAnswers.custom_fasce) {
        const f = String(existingAnswers.custom_fasce);
        if (["1", "2", "3", "4", "5"].includes(f)) {
          setSelectedFasce(f);
        } else {
          setSelectedFasce("custom");
          setCustomFasceInput(f);
        }
      }
      if (existingAnswers.custom_atteggiamento) {
        setSelectedAtteggiamento(String(existingAnswers.custom_atteggiamento));
      }
      if (existingAnswers.custom_extra_note) setExtraNoteText(String(existingAnswers.custom_extra_note));
      const storedServices = readStoredServiceDetails(existingAnswers.custom_services);
      const detectedServices = inferredOfficeDetails.services;
      const combinedServices = Array.from(new Set([...storedServices, ...detectedServices]));
      setSelectedServiceDetails(combinedServices);

    }
  }

  useEffect(() => {
    if (!clientControlOpen) return;
    if (clientControlForm.secondShopifyOrder) {
      const cleanSec = clientControlForm.secondShopifyOrder.trim().replace(/^#/, "");
      const currentLoaded = secondOrderDetails?.orderName ? secondOrderDetails.orderName.replace(/^#/, "") : "";
      if (cleanSec && cleanSec !== currentLoaded) {
        const timer = window.setTimeout(() => void handleSecondShopifyOrderLookup(cleanSec), 450);
        return () => window.clearTimeout(timer);
      }
    }
  }, [clientControlOpen, clientControlForm.secondShopifyOrder, secondOrderDetails]);

  async function submitClientControlForm(
    manualPaymentMethodOverride?: ManualPaymentMethod,
    saveAsDraft = false,
    formOverride?: ClientControlAppointmentForm,
    keepOpen = false,
    revision?: number,
  ) {
    const formToSubmit = formOverride ?? clientControlForm;
    if (formToSubmit.bookingId && !clientControlHistoryLoaded) return;
    if (!keepOpen) { setClientControlLastSave(null); setDraftStatus("Auto"); }
    // Never discard the last edit when confirmation fails payment validation.
    if (!keepOpen) flushClientControlDraft();
    if (!keepOpen) setClientControlMessage(null);
    if (
      !saveAsDraft &&
      !formToSubmit.clientName.trim()
    ) {
      setClientControlMessage({
        type: "error",
        text: "Inserisci il nome cliente per confermare. Puoi comunque salvare in bozza.",
      });
      return;
    }
    if (
      !saveAsDraft &&
      (!formToSubmit.salon || formToSubmit.staffIds.length === 0)
    ) {
      setClientControlMessage({
        type: "error",
        text: "Per confermare completa sede e collaboratrice. Puoi comunque salvare in bozza.",
      });
      return;
    }
    const submittedRevision = draftRevision.current;
    if (!keepOpen) setClientControlSubmitting(true);
    try {
      // A queued older draft must finish before the explicit confirmation.
      if (!keepOpen) await clientControlAutoSaveQueueRef.current.catch(() => undefined);
      const customGrammiVal = selectedGrammi === "custom" ? customGrammiInput : selectedGrammi;
      const customFasceVal = selectedFasce === "custom" ? customFasceInput : selectedFasce;

      const orderedStaffIds = orderedServiceStaff(formToSubmit.staffIds, formToSubmit.primaryStaffId);
      const sections = reconcileWorkerServices(formToSubmit.workerServices || [], orderedStaffIds);
      const workerServices = keepOpen ? sections : commitPendingDetails(sections);
      const structuredServices = formToSubmit.workerServices !== undefined;
      const primaryService = workerServices[0];
      const serviceNote = combinedWorkerServiceNote(workerServices, clientControlEmployeeOptions, initialBookings.find(booking => booking.id === formToSubmit.bookingId)?.startDate);
      const payload = {
        ...formToSubmit,
        staffIds: orderedStaffIds,
        primaryStaffId: orderedStaffIds[0],
        workerServices: structuredServices ? workerServices : undefined,
        fromAppointmentPc: isPC,
        customNoteText: structuredServices ? serviceNote : formToSubmit.customNoteText,
        notes: structuredServices ? Boolean(serviceNote) : formToSubmit.notes,
        shopifyNoteOrder: selectedShopifyNoteOrder,
        shopifyNoteScope: selectedShopifyNoteOrder ? "selected" : "day",
        appointmentStart: initialBookings.find(booking => booking.id === formToSubmit.bookingId)?.startDate,
        range: agendaRange,
        manualPaymentMethod: manualPaymentMethodOverride ?? manualPaymentMethod ?? undefined,
        secondShopifyOrder: formToSubmit.secondShopifyOrder || "",
        customGrammi: (structuredServices ? primaryService?.grammi : customGrammiVal) || "",
        customLunghezza: (structuredServices ? primaryService?.lunghezza : selectedLunghezza) || "",
        customFasce: (structuredServices ? primaryService?.fasce : customFasceVal) || "",
        customAtteggiamento: (structuredServices ? primaryService?.atteggiamento : selectedAtteggiamento) || "",
        customExtraNote: (structuredServices ? primaryService?.details.join("\n") : extraNoteText) || "",
        customServices: structuredServices ? [...new Set(workerServices.flatMap(section => section.services))] : selectedServiceDetails,
        saveAsDraft,
        autoSave: saveAsDraft && keepOpen,
      };

      const response = await fetch("/api/client-control/tablet-submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok && data?.code === "PAYMENT_METHOD_REQUIRED") {
        setPaymentMethodPrompt({
          open: true,
          gateways: Array.isArray(data?.paymentGateways) ? data.paymentGateways : [],
          resumeSubmit: true,
        });
        return;
      }
      if (!response.ok || data?.ok !== true || !data.id)
        throw new Error(data?.error || "Salvataggio non confermato. Riprova senza chiudere la scheda.");

      if (submittedRevision === draftRevision.current) {
        failedDraft.current = "";
        if (!keepOpen && structuredServices && sections.some((section, i) => section !== workerServices[i])) {
          // A warning may keep the panel open. Reflect the saved details without a second autosave.
          clientControlObservedDraftRef.current = null;
          setClientControlForm(current => current === formToSubmit
            ? { ...current, workerServices, customNoteText: serviceNote }
            : current);
        }
      }
      acknowledgeAgendaRevision(data?.agendaRevision);
      // A background draft must not reopen payment prompts or reload the history.
      if (keepOpen && revision !== draftRevision.current) return;
      if (keepOpen && !data?.warning) {
        setDraftStatus("Salvato");
        if (clientControlFormRef.current.bookingId === formToSubmit.bookingId) {
          setClientControlMessage(current => current?.type === "error" ? null : current);
        }
        return;
      }
      const savedOperation = data?.operation === "updated" ? "updated" : "created";
      const clientName = formToSubmit.clientName || "Cliente";
      const targetBookingId = formToSubmit.bookingId || selectedBooking?.id;
      const targetBooking = targetBookingId
        ? initialBookings.find((booking) => booking.id === targetBookingId)
        : null;
      const selectedStaff = orderedStaffIds.flatMap(id => clientControlEmployeeOptions.filter(employee => employee.id === id))
        .map((employee) => ({
          id: employee.id,
          name: employee.name,
          photoUrl:
            corsoTeamOptions.find((option) => option.id === employee.id)
              ?.photoUrl || null,
        }));

      let teamSyncWarning = typeof data?.warning === "string" ? data.warning : "";
      if (
        !saveAsDraft &&
        targetBookingId &&
        selectedStaff.length > 0 &&
        normalizeSalonName(formToSubmit.salon).includes("buenos aires")
      ) {
        const teamResponse = await fetch("/api/appointments/team", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookingId: targetBookingId,
            orderName:
              targetBooking?.bookingStr || formToSubmit.shopifyOrder,
            teammateIds: selectedStaff.map((employee) => employee.id),
            teammates: selectedStaff,
            range: agendaRange,
          }),
        });

        const teamResult = await teamResponse.json().catch(() => null);
        if (teamResponse.ok && teamResult?.success === true) {
          acknowledgeAgendaRevision(teamResult.agendaRevision);
          setTeamByBooking((current) => ({
            ...current,
            [targetBookingId]: selectedStaff,
          }));
        } else {
          teamSyncWarning = [teamSyncWarning,
            teamResult?.error ||
            "La scheda è salvata, ma la collaboratrice non è stata aggiornata nella lista appuntamenti."].filter(Boolean).join(" ");
        }
      }

      const savedAppointmentStatus = parseSavedAppointmentStatus(data?.appointmentStatus);
      if (targetBookingId && !saveAsDraft && savedAppointmentStatus) {
        rememberSavedStatus(targetBookingId, savedAppointmentStatus);
      }

      if (!keepOpen || teamSyncWarning) showPushToast(
        teamSyncWarning
          ? "Scheda salvata con avviso"
          : keepOpen
            ? "Verifiche salvate"
          : saveAsDraft
            ? "Bozza salvata"
            : "Cliente salvata",
        teamSyncWarning ||
          (keepOpen
            ? "Le spunte sono state salvate automaticamente."
            : saveAsDraft
            ? `Puoi riaprire ${clientName} e riprendere da dove hai lasciato.`
            : `Scheda controllo per ${clientName} registrata. Collaboratrice e stato aggiornati.`),
        teamSyncWarning ? "error" : undefined,
      );
      setClientControlMessage({
        type: teamSyncWarning ? "error" : "success",
        text:
          teamSyncWarning ||
          (keepOpen
            ? "Modifiche salvate automaticamente."
            : saveAsDraft
            ? "Bozza salvata. Puoi riprendere la compilazione in seguito."
            : savedOperation === "updated"
            ? "✓ Appuntamento modificato e salvato. Puoi continuare a fare altre modifiche."
            : "✓ Appuntamento salvato. Puoi continuare a modificarlo."),
      });
      if (!keepOpen) setClientControlLastSave(teamSyncWarning ? null : saveAsDraft ? "draft" : "confirmed");
      setPaymentMethodPrompt({ open: false, gateways: [], resumeSubmit: false });

      // Flusso cassa: dopo un salvataggio riuscito si torna subito alla lista.
      // La schermata resta aperta soltanto quando c'e un avviso da leggere.
      if (!teamSyncWarning && !keepOpen) {
        const controller = clientControlRequestRef.current;
        window.setTimeout(() => {
          if (controller === clientControlRequestRef.current && submittedRevision === draftRevision.current) void closeClientControl();
        }, 900);
        return;
      }

      if (!keepOpen && targetBookingId) {
        const historyResponse = await fetch(
          `/api/appointments/comments?bookingId=${encodeURIComponent(targetBookingId)}${targetBooking?.bookingStr ? `&orderName=${encodeURIComponent(targetBooking.bookingStr)}` : ""}${formToSubmit.clientName ? `&clientName=${encodeURIComponent(formToSubmit.clientName)}` : ""}`,
          { cache: "no-store" },
        ).catch(() => null);
        if (historyResponse?.ok) {
          const historyData = await historyResponse.json().catch(() => null);
          setClientControlAppointmentComments(
            Array.isArray(historyData?.comments) ? historyData.comments : [],
          );
        }
      }

    } catch (error) {
      const errMsg = error instanceof Error ? error.message : "Errore durante il salvataggio.";
      if (keepOpen && revision !== draftRevision.current) return;
      if (keepOpen) {
        failedDraft.current = errMsg;
        setDraftStatus("Non salvato");
      }
      showPushToast("❌ Errore di salvataggio", errMsg, "error");
      setClientControlMessage({
        type: "error",
        text: errMsg,
      });
    } finally {
      if (!keepOpen) setClientControlSubmitting(false);
    }
  }

  function scheduleClientControlDraft(nextForm = clientControlFormRef.current) {
    if (!nextForm.bookingId || clientControlLoading || !clientControlHistoryLoaded) return;
    if (clientControlAutoSaveTimerRef.current) {
      clearTimeout(clientControlAutoSaveTimerRef.current);
    }
    const revision = ++draftRevision.current;
    setDraftStatus("Salvo…");
    clientControlPendingSaveRef.current = () => submitClientControlForm(undefined, true, nextForm, true, revision);
    if (document.hidden) flushClientControlDraft();
    else clientControlAutoSaveTimerRef.current = setTimeout(flushClientControlDraft, 1000);
  }

  function flushClientControlDraft() {
    if (clientControlAutoSaveTimerRef.current) {
      clearTimeout(clientControlAutoSaveTimerRef.current);
      clientControlAutoSaveTimerRef.current = null;
    }
    const save = clientControlPendingSaveRef.current;
    clientControlPendingSaveRef.current = null;
    if (!save) return;
    clientControlAutoSaveQueueRef.current = clientControlAutoSaveQueueRef.current
      .catch(() => undefined)
      .then(save);
  }

  useEffect(() => {
    if (!clientControlOpen) return;
    const saveIfHidden = () => { if (document.hidden) flushClientControlDraft(); };
    document.addEventListener("visibilitychange", saveIfHidden);
    window.addEventListener("blur", flushClientControlDraft);
    window.addEventListener("pagehide", flushClientControlDraft);
    return () => {
      document.removeEventListener("visibilitychange", saveIfHidden);
      window.removeEventListener("blur", flushClientControlDraft);
      window.removeEventListener("pagehide", flushClientControlDraft);
    };
  }, [clientControlOpen]);

  // Observe the complete editable draft, not only checkbox clicks or field blur.
  useEffect(() => {
    if (!clientControlOpen || clientControlLoading || !clientControlHistoryLoaded) {
      draftRevision.current++;
      setDraftStatus("Auto");
      clientControlObservedDraftRef.current = null;
      return;
    }
    const signature = JSON.stringify({
      form: clientControlForm,
      selectedShopifyNoteOrder,
      manualPaymentMethod,
      selectedGrammi,
      customGrammiInput,
      selectedLunghezza,
      selectedFasce,
      customFasceInput,
      selectedAtteggiamento,
      extraNoteText,
      selectedServiceDetails,
    });
    const previous = clientControlObservedDraftRef.current;
    clientControlObservedDraftRef.current = signature;
    if (previous !== null && previous !== signature) {
      window.dispatchEvent(new Event("appointments:draft-edited"));
      scheduleClientControlDraft(clientControlForm);
    }
    // Saving/submission state must not restart or suppress an edited draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientControlOpen, clientControlLoading, clientControlHistoryLoaded,
    clientControlForm, selectedShopifyNoteOrder, manualPaymentMethod,
    selectedGrammi, customGrammiInput, selectedLunghezza, selectedFasce,
    customFasceInput, selectedAtteggiamento, extraNoteText, selectedServiceDetails]);

  function updateClientControlIdentity(
    field: "clientName" | "email" | "phone",
    value: string,
  ) {
    if (!canCorrectClientIdentity) return;
    const nextForm = {
      ...clientControlFormRef.current,
      [field]: value,
    };
    clientControlFormRef.current = nextForm;
    setClientControlForm(nextForm);
  }

  function saveClientIdentityAndSearchPayment() {
    if (!canCorrectClientIdentity) return;
    const nextForm = clientControlFormRef.current;
    setEditingClientIdentity(false);
    setShowShopifyOrdersPanel(false);
    setShowTodayOrdersDropdown(false);
    void fetchTodayShopifyOrders({
      clientName: nextForm.clientName,
      email: nextForm.email,
      phone: nextForm.phone,
      shopifyOrder: nextForm.shopifyOrder,
    });
  }

  const bookingHours = useMemo(() => {
    const hours = new Map<string, string>();
    if (!repubblicaBoard) return hours;

    for (const booking of initialBookings) {
      const startsAt = new Date(booking.startDate);
      if (Number.isFinite(startsAt.getTime())) hours.set(booking.id, appointmentHourFormatter.format(startsAt));
    }
    return hours;
  }, [initialBookings, repubblicaBoard]);

  const repubblicaWorkersByBooking = useMemo(() => {
    const matches = new Map<string, string[]>();
    if (!repubblicaBoard) return matches;

    const workersById = new Map(boardActiveStaff.map((worker) => [worker.id, worker]));
    const workersByExternalId = new Map(boardActiveStaff.flatMap((worker) =>
      (worker.externalIds || []).map((id) => [id, worker] as const),
    ));
    for (const booking of initialBookings) {
      const team = teamByBooking[booking.id] ?? booking.teammates;
      const allowNameMatch = ["repubblica", "buenos-aires", "altro"].includes(booking.inferredSalon);
      const ids = new Set<string>();
      for (const teammate of team) {
        const worker = workersById.get(teammate.id) || workersByExternalId.get(teammate.id);
        if (worker) ids.add(worker.id);
        else if (allowNameMatch) {
          const names = boardActiveStaff.filter((candidate) => staffNamesReferToSamePerson(candidate, teammate.name));
          if (names.length === 1) ids.add(names[0].id);
        }
      }
      matches.set(booking.id, [...ids]);
    }
    return matches;
  }, [boardActiveStaff, initialBookings, repubblicaBoard, teamByBooking]);

  const overlapsByWorker = useMemo(() => overlappingAppointmentsByWorker(
    repubblicaBoard ? initialBookings : [],
    (booking) => repubblicaWorkersByBooking.get(booking.id) || [],
  ), [initialBookings, repubblicaBoard, repubblicaWorkersByBooking]);
  const hourScopedBookings = filterHour
    ? initialBookings.filter((booking) => bookingHours.get(booking.id) === filterHour)
    : initialBookings;
  const activeBookingsCount = hourScopedBookings.filter((booking) => !booking.isCanceled).length;
  const canceledBookingsCount = hourScopedBookings.length - activeBookingsCount;
  const dateFilterLabel = useMemo(() => {
    if (dateFilter.mode === "all") return `Archivio · ${new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric" }).format(dateFromLocalKey(dateFilter.from) || anchorDate)}`;
    if (dateFilter.mode === "today") return "Oggi";
    if (dateFilter.mode === "tomorrow") return "Domani";
    const from = formatDate(dateFilter.from);
    const to = formatDate(dateFilter.to);
    return from === to ? from : `${from} - ${to}`;
  }, [dateFilter, anchorDate]);

  const availableStaffList = useMemo(() => {
    const set = new Set<string>();
    (initialBookings || []).forEach((b) => {
      getBookingTeam(b).forEach((mate) => {
        if (mate && mate.name) set.add(mate.name.trim());
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "it"));
  }, [initialBookings, teamByBooking]);

  const activeAdvancedFilterCount =
    (filterStaff !== "all" ? 1 : 0) +
    (filterPayment !== "all" ? 1 : 0) +
    (filterStatus !== "all" ? 1 : 0);

  const bookingSearchIndex = useMemo(() => {
    const index = new Map<string, string>();
    for (const booking of initialBookings || []) {
      const orderVariants = getOrderSearchVariants(booking.bookingStr);
      const liveOfficeNote = paradiseNotes[booking.id] || booking.paradiseNote;
      const bookingTeam = teamByBooking[booking.id] || booking.teammates || [];
      const searchableValues = [
        booking.customerName,
        booking.customerEmail,
        booking.customerPhone,
        booking.serviceTitle,
        booking.bookingStr,
        ...orderVariants,
        booking.bookingType,
        booking.dateKey,
        ...getDateSearchValues(booking.startDate),
        ...getDateSearchValues(booking.endDate),
        booking.notesText,
        visitShopifyNotes[booking.id],
        liveOfficeNote,
        booking.sheetNote,
        ...bookingTeam.map((mate) => mate.name),
        ...(booking.extraDetails ?? []).flatMap((item) => [item.label, item.value]),
      ];
      index.set(
        booking.id,
        searchableValues
          .filter(Boolean)
          .map((entry) => normalizeSearchValue(entry))
          .join(" "),
      );
    }
    return index;
  }, [initialBookings, paradiseNotes, visitShopifyNotes, teamByBooking]);

  const bookingsBeforeStatus = useMemo(() => {
    const bypassStatus = normalizedSearch && !repubblicaBoard;
    const base =
      salon === "tutti" || (bypassStatus && !pcRepubblica)
        ? initialBookings
        : initialBookings.filter((booking) => {
            if (booking.inferredSalon === salon || (legacyCorsoOnRepubblica && salon === "repubblica" && booking.inferredSalon === "buenos-aires")) return true;
            // Also include if assigned teammate belongs to current salon
            const team = getBookingTeam(booking);
            return team.some((mate) => {
              const matched = corsoTeamOptions.some(
                (opt) => opt.name.toLowerCase() === mate.name.toLowerCase()
              );
              return salon === "buenos-aires" ? matched : false;
            });
          });
    const dateScoped =
      dateFilter.mode === "all"
        ? base
        : base.filter((booking) => {
            const key = getBookingDateKey(booking);
            const from =
              dateFilter.from <= dateFilter.to
                ? dateFilter.from
                : dateFilter.to;
            const to =
              dateFilter.from <= dateFilter.to
                ? dateFilter.to
                : dateFilter.from;
            return key >= from && key <= to;
          });

    const staffScoped =
      filterStaff === "all"
        ? dateScoped
        : dateScoped.filter((booking) => {
            if (repubblicaBoard) return repubblicaWorkersByBooking.get(booking.id)?.includes(filterStaff);
            const team = getBookingTeam(booking);
            return team.some(
              (mate) =>
                mate &&
                mate.name &&
                mate.name.trim().toLowerCase() === filterStaff.toLowerCase(),
            );
          });

    const paymentScoped =
      filterPayment === "all"
        ? staffScoped
        : staffScoped.filter((booking) => {
            const financial = normalizeSearchValue(booking.financialStatus || "");
            const title = normalizeSearchValue(booking.serviceTitle || "");
            if (filterPayment === "pagato") return financial.includes("paid") || booking.financialStatus === "PAGATO";
            if (filterPayment === "acconto") return title.includes("acconto") || financial.includes("partially_paid");
            if (filterPayment === "prenotato") return !financial.includes("paid") && !title.includes("acconto");
            return true;
          });

    return normalizedSearch
      ? paymentScoped.filter((booking) =>
          (bookingSearchIndex.get(booking.id) || "").includes(normalizedSearch),
        )
      : paymentScoped;
  }, [
    bookingSearchIndex,
    corsoTeamOptions,
    dateFilter,
    filterStaff,
    filterPayment,
    initialBookings,
    legacyCorsoOnRepubblica,
    normalizedSearch,
    pcRepubblica,
    repubblicaBoard,
    repubblicaWorkersByBooking,
    salon,
    teamByBooking,
  ]);

  const [pcActiveWorker, setPcActiveWorker] = useState<ActivePcWorker | null>(
    initialPcWorkerName
      ? { id: "kiosk-selected-worker", name: initialPcWorkerName, locationName: "", status: "IN", arrivalOnly }
      : null,
  );
  const isArrivalOnly = isPC ? Boolean(pcActiveWorker?.arrivalOnly) : arrivalOnly;
  const arrivalOnlyToday = isArrivalOnly ? appointmentDateKey() : null;
  const canManageParadiseNotes = allowParadiseNotes && !isArrivalOnly;
  const visitTimes = useVisitTimes(initialBookings.flatMap((booking): [string,string][] => {
    const change = visibleAppointmentStatusChange(statusByBooking[booking.id], booking.savedStatusUpdatedAt);
    const start = change ? change.arrivedAt : booking.arrivedAt;
    return start && Number.isFinite(Date.parse(start)) && !booking.isCanceled ? [[booking.id,start]] : [];
  }));

  function verifiedPaymentTime(booking: AppointmentRecord) {
    const change = getBookingStatusChange(booking);
    const start = change ? change.arrivedAt : booking.arrivedAt;
    const end = visitTimes.ends[booking.id];
    return !booking.isCanceled && start && end?.arrivedAt === start && Date.parse(end.paidAt) >= Date.parse(start)
      ? end.paidAt : undefined;
  }

  const pendingReasons = useMemo(() => {
    const reasons = new Map<string,string>();
    for (const booking of bookingsBeforeStatus) {
      if (booking.isCanceled || getBookingStatus(booking)!=="COMPLETATO") continue;
      const note = (!booking.noteLocked && (canManageParadiseNotes || booking.noteSharing) &&
        (paradiseNotes[booking.id] ?? booking.paradiseNote)?.trim()) || visitShopifyNotes[booking.id]?.trim();
      const payment = verifiedPaymentTime(booking);
      if (!payment || !note) reasons.set(booking.id, !payment && !note ? "Nota e pagamento da verificare" : !payment ? "Pagamento da verificare" : "Nota mancante");
    }
    return reasons;
  },[bookingsBeforeStatus,visitTimes.ends,paradiseNotes,visitShopifyNotes,statusByBooking,canManageParadiseNotes]);
  const pendingCount = appointmentVisits(bookingsBeforeStatus.filter(b=>pendingReasons.has(b.id) &&
    (!filterHour || bookingHours.get(b.id)===filterHour))).length;

  const bookingsBeforeHour = useMemo(() => {
    if (normalizedSearch && !repubblicaBoard) return bookingsBeforeStatus;
    const bookingScope = showCanceled
      ? bookingsBeforeStatus.filter((booking) => booking.isCanceled)
      : filterStatus === "all"
        ? bookingsBeforeStatus
        : bookingsBeforeStatus.filter((booking) => !booking.isCanceled);
    if (filterStatus === "all") return bookingScope;

    return bookingScope.filter((booking) => {
      const status = getBookingStatus(booking);
      if (filterStatus === "DA_COMPLETARE") return pendingReasons.has(booking.id);
      if (filterStatus === "ANNULLATO") return booking.isCanceled;
      if (filterStatus === "ARRIVATA" || filterStatus === "IN_ATTESA") {
        return normalizeAppointmentStatus(status) === "IN_ATTESA";
      }
      return status === filterStatus || (repubblicaBoard && filterStatus === "PRENOTATO" && status === "PAGATO");
    });
  }, [pendingReasons, bookingsBeforeStatus, filterStatus, normalizedSearch, repubblicaBoard, showCanceled, statusByBooking]);

  const cashierVisits = useMemo(() => isRepubblicaCashier
    ? appointmentVisits(bookingsBeforeStatus.filter((booking) => !booking.isCanceled))
    : [], [bookingsBeforeStatus, isRepubblicaCashier]);
  const cashierWaitingCount = useMemo(() => cashierVisits.filter((visit) => visit.some((booking) =>
    (!filterHour || bookingHours.get(booking.id) === filterHour) &&
    normalizeAppointmentStatus(getBookingStatus(booking)) === "IN_ATTESA",
  )).length, [bookingHours, cashierVisits, filterHour, statusByBooking]);

  const { agendaHourOptions, totalAgendaHourCount } = useMemo(() => {
    if (!repubblicaBoard) return { agendaHourOptions: [], totalAgendaHourCount: 0 };
    const counts = new Map(agendaHours.map((hour) => [hour, 0]));
    for (const hour of bookingHours.values()) if (!counts.has(hour)) counts.set(hour, 0);
    if (filterHour && !counts.has(filterHour)) counts.set(filterHour, 0);

    let totalAgendaHourCount = 0;
    for (const booking of bookingsBeforeHour) {
      if (booking.isCanceled) continue;
      totalAgendaHourCount += 1;
      const hour = bookingHours.get(booking.id);
      if (hour) counts.set(hour, (counts.get(hour) ?? 0) + 1);
    }
    const agendaHourOptions = [...counts].sort(([left], [right]) => left.localeCompare(right))
      .map(([value, count]) => ({ value, count }));
    return { agendaHourOptions, totalAgendaHourCount };
  }, [bookingHours, bookingsBeforeHour, filterHour, repubblicaBoard]);

  const filteredBookings = useMemo(() => {
    const matching = filterHour
      ? bookingsBeforeHour.filter((booking) => bookingHours.get(booking.id) === filterHour)
      : bookingsBeforeHour;
    return [...matching].sort((a, b) => {
      const cancellationOrder = compareCanceledAppointmentsLast(a, b);
      if (cancellationOrder !== 0) return cancellationOrder;
      const aCompleted = getBookingStatus(a) === "COMPLETATO";
      const bCompleted = getBookingStatus(b) === "COMPLETATO";
      if (aCompleted !== bCompleted) return aCompleted ? 1 : -1;
      return new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
    });
  }, [bookingHours, bookingsBeforeHour, filterHour, statusByBooking]);

  const { agendaBookings, canceledAgendaBookings } = useMemo(() => {
    if (!repubblicaBoard) return { agendaBookings: filteredBookings, canceledAgendaBookings: [] };
    const agendaBookings: AppointmentRecord[] = [];
    const canceledAgendaBookings: AppointmentRecord[] = [];
    for (const booking of filteredBookings) {
      (booking.isCanceled ? canceledAgendaBookings : agendaBookings).push(booking);
    }
    return { agendaBookings, canceledAgendaBookings };
  }, [filteredBookings, repubblicaBoard]);

  useEffect(() => {
    setVisibleCount(appointmentsPageSize);
  }, [dateFilter, filterHour, filterPayment, filterStaff, filterStatus, normalizedSearch, salon, showCanceled, view, anchorDate]);

  const selectedBooking = useMemo(
    () =>
      filteredBookings.find((booking) => booking.id === selectedBookingId) ||
      initialBookings.find((booking) => booking.id === selectedBookingId) ||
      null,
    [filteredBookings, initialBookings, selectedBookingId],
  );

  useEffect(() => {
    const bookingFromUrl = searchParams.get("booking");
    const orderFromUrl = searchParams.get("order");
    const booking = bookingFromUrl
      ? initialBookings.find((item) => item.id === bookingFromUrl)
      : null;
    if (booking) {
      void openClientControlForBooking(booking);
    } else if (orderFromUrl) {
      setSearchTerm(orderFromUrl);
    }
  }, [initialBookings, searchParams]);

  useEffect(() => {
    if (!filteredBookings.length) {
      if (selectedBookingId !== null) setSelectedBookingId(null);
      return;
    }
    if (
      selectedBookingId &&
      !filteredBookings.some((booking) => booking.id === selectedBookingId)
    ) {
      setSelectedBookingId(null);
    }
  }, [filteredBookings, selectedBookingId]);

  const [dbComments, setDbComments] = useState<AppointmentComment[]>([]);
  const [shopifyNote, setShopifyNote] = useState<string | null>(null);
  const [cowlendarOrderNote, setCowlendarOrderNote] = useState<string | null>(
    null,
  );
  const [loadingComments, setLoadingComments] = useState(false);
  const [newCommentText, setNewCommentText] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [currentUser, setCurrentUser] = useState<{
    id?: string;
    name: string;
    role: string;
  } | null>(null);
  const [pcScreenLocked, setPcScreenLocked] = useState(isPC && !initialPcWorkerName);
  const effectivePcWorkerName = pcActiveWorker?.name || initialPcWorkerName;
  const confirmationOperator = isPC ? pcActiveWorker : currentUser;
  const confirmationOperatorKey = confirmationOperator
    ? `${isPC ? "pc" : "user"}:${confirmationOperator.id || ""}:${confirmationOperator.name}`
    : "";
  const confirmationIdentity = workerConfirmationContext || confirmationOperator;
  const matchedConfirmationSelf = appointmentOperatorInSalon(clientControlEmployeeOptions, confirmationIdentity, clientControlForm.salon);
  const confirmationSelf = matchedConfirmationSelf
    ? clientControlEmployeeOptions.find(employee => employee.id === matchedConfirmationSelf.id)
    : undefined;
  const confirmationWorkers = filteredClientControlEmployees.filter(employee =>
    isAvailableAppointmentServiceWorker(employee, confirmationAttendance, clientControlForm.salon),
  );
  useEffect(() => {
    if (!clientControlOpen) return;
    const controller = new AbortController();
    setOfficeStaffAccess({ allowed: false, workers: [] });
    fetch("/api/appointments/office-staff", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted) setOfficeStaffAccess({ allowed: data.allowed === true, workers: data.allowed === true && Array.isArray(data.workers) ? data.workers : [] });
      }).catch(() => {});
    return () => controller.abort();
  }, [clientControlOpen, confirmationOperatorKey]);
  useEffect(() => {
    if (!workerConfirmationOpen || !clientControlOpen) return;
    const controller = new AbortController();
    setConfirmationAttendance([]);
    setConfirmationAttendanceLoading(true);
    setConfirmationAttendanceError("");
    const salonName = normalizeSalonName(clientControlForm.salon);
    const salonSlug = salonName === "repubblica" ? "repubblica" : salonName.includes("duomo") ? "duomo" : "buenos-aires";
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    fetch(`/api/appointments/pc/active-staff?salone=${salonSlug}&scope=salon`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async response => {
        const data = await response.json();
        if (!response.ok || !Array.isArray(data)) throw new Error("Timbrature non disponibili");
        if (active) setConfirmationAttendance(data);
      }).catch(() => {
        if (active) setConfirmationAttendanceError("Non riesco a verificare le timbrature. Chiudi e riapri la scheda per riprovare.");
      })
      .finally(() => {
        window.clearTimeout(timeout);
        if (active) setConfirmationAttendanceLoading(false);
      });
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [workerConfirmationOpen, clientControlOpen, clientControlForm.bookingId, clientControlForm.salon]);
  const canManageAppointmentNotes = currentUser?.role !== "DIPENDENTE";
  const canCorrectClientIdentity = !isPC && canCorrectAppointmentClient(currentUser?.role);


  useEffect(() => {
    if (!isPC) return;
    const showProfileChoice = () => {
      void handlePcLogout();
    };
    window.addEventListener("appointments:choose-profile", showProfileChoice);
    return () => window.removeEventListener("appointments:choose-profile", showProfileChoice);
  }, [isPC]);

  function handlePcUnlock(worker: ActivePcWorker) {
    setPcActiveWorker(worker);
    setPcScreenLocked(false);
  }

  async function handlePcLogout() {
    try {
      const destination = await endAppointmentWorkerSession();
      window.location.replace(destination || `/appointments/${salon}?choose=1`);
    } catch (error) {
      showPushToast("Uscita non completata", error instanceof Error ? error.message : "Riprova.", "error");
    }
  }

  function handleExpiredPcWorker(response: Response) {
    if (!isPC || response.status !== 401) return false;
    setPcActiveWorker(null);
    setPcScreenLocked(true);
    return true;
  }

  useEffect(() => {
    fetch("/api/auth/session")
      .then((res) => res.json())
      .then((data) => {
        if (data?.user) {
          setCurrentUser({
            id: data.user.id,
            name: data.user.name || "",
            role: data.user.role || "",
          });
        }
      })
      .catch((err) => console.error("Failed to load session:", err));
  }, []);

  useEffect(() => {
    if (!selectedBooking) {
      setDbComments([]);
      setShopifyNote(null);
      setCowlendarOrderNote(null);
      return;
    }

    const currentBooking = selectedBooking;
    let active = true;
    async function load() {
      setLoadingComments(true);
      const orderName = currentBooking.bookingStr;
      const bookingId = currentBooking.id;

      const url = `/api/appointments/comments?bookingId=${encodeURIComponent(bookingId)}${
        orderName ? `&orderName=${encodeURIComponent(orderName)}` : ""
      }`;
      try {
        console.log("Fetching comments from:", url);
        const res = await fetch(url);
        if (res.ok && active) {
          const data = await res.json();
          console.log("Fetched comments data:", data);
          setDbComments(Array.isArray(data.comments) ? data.comments : []);
          setShopifyNote(data.shopifyNote || null);
          setCowlendarOrderNote(data.cowlendarOrderNote || null);
        } else if (active) {
          console.error("Failed to load comments. Status:", res.status);
          const errBody = await res.text().catch(() => "");
          console.error("Error body:", errBody);
        }
      } catch (err) {
        console.error("Failed to load comments exception:", err);
      } finally {
        if (active) setLoadingComments(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [selectedBooking]);

  const handleGeneratePcLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genSedeId || !genPcName.trim() || generatingLink) return;

    setGeneratingLink(true);
    setGenError("");
    setGeneratedLink("");
    setCopiedLink(false);

    try {
      const res = await fetch("/api/appointments/pc/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locationId: genSedeId, name: genPcName.trim(), accessMode: genAccessMode }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "Errore durante la generazione del link.");
      }

      const data = await res.json();
      if (!data?.link) {
        throw new Error("Il server non ha restituito un link valido.");
      }
      setGeneratedLink(data.link);
    } catch (err) {
      console.error(err);
      setGenError(err instanceof Error ? err.message : "Errore durante la generazione.");
    } finally {
      setGeneratingLink(false);
    }
  };

  const handleSignConfirm = (workerName: string) => {
    setSignModalOpen(false);
    if (!pendingAction) return;

    if (pendingAction.type === "status") {
      executeStatusChange(
        pendingAction.payload.bookingId,
        pendingAction.payload.nextStatus,
        workerName,
      );
    } else if (pendingAction.type === "team") {
      executeTeamChange(
        pendingAction.payload.booking,
        pendingAction.payload.teammateIds,
        workerName,
      );
    } else if (pendingAction.type === "comment") {
      executeAddComment(
        pendingAction.payload.orderName,
        pendingAction.payload.bookingId,
        pendingAction.payload.messageText,
        workerName,
      );
    }

    setPendingAction(null);
  };

  async function executeAddComment(
    orderName: string | null,
    bookingId: string,
    messageText: string,
    signedBy?: string,
  ) {
    setSubmittingComment(true);
    try {
      const res = await fetch("/api/appointments/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderName,
          bookingId,
          message: messageText,
          signedBy,
        }),
      });

      if (handleExpiredPcWorker(res)) return;

      if (res.ok) {
        const comment = await res.json();
        setDbComments((current) => [...current, comment]);
        setNewCommentText("");
        setShopifyNote((current) => {
          const author = comment.user_name ?? "Staff";
          const msg = comment.message ?? "";
          const newBlock = `Staff: ${author}\n${msg}`;
          return current && current.trim()
            ? `${current.trim()}\n\n${newBlock}`
            : newBlock;
        });
        setShopifyNotesByBooking((current) => {
          const author = comment.user_name ?? "Staff";
          const msg = comment.message ?? "";
          const newBlock = `Staff: ${author}\n${msg}`;
          const previous = current[bookingId]?.trim();
          return {
            ...current,
            [bookingId]: previous ? `${previous}\n\n${newBlock}` : newBlock,
          };
        });
        showPushToast("Nota salvata", "La nota interna è stata aggiunta all’appuntamento.");
      } else {
        showPushToast("Nota non salvata", "Errore durante l'aggiunta del commento.", "error");
      }
    } catch (err) {
      console.error("Failed to post comment", err);
      showPushToast("Nota non salvata", "Impossibile salvare il commento.", "error");
    } finally {
      setSubmittingComment(false);
    }
  }

  const quickNoteBooking = quickNoteBookingId
    ? initialBookings.find((booking) => booking.id === quickNoteBookingId) || null
    : null;

  function openQuickNote(booking: AppointmentRecord) {
    if (booking.noteLocked || (!canManageParadiseNotes && !booking.noteSharing)) return;
    setRecipients((savedShares[booking.id] ?? booking.noteSharing)?.recipientIds ?? []);
    setQuickNoteBookingId(booking.id);
    setQuickNoteText(paradiseNotes[booking.id] || booking.paradiseNote || "");
  }

  async function saveQuickNote() {
    if (!quickNoteBooking || !quickNoteText.trim() || submittingComment) return;
    const savedText = quickNoteText.trim();
    setSubmittingComment(true);
    try {
      const response = await fetch("/api/appointments/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: quickNoteBooking.id,
          ...(quickNoteBooking.noteSharing ? {recipientIds: recipients, previousVersion: (savedShares[quickNoteBooking.id] ?? quickNoteBooking.noteSharing).version, previousText: paradiseNotes[quickNoteBooking.id] ?? quickNoteBooking.paradiseNote ?? ""} : {}),
          text: savedText,
          range: agendaRange,
        }),
      });
      if (handleExpiredPcWorker(response)) return;
      const note = await response.json().catch(() => null);
      if (!response.ok || typeof note?.text !== "string") throw new Error(note?.error || "Nota non salvata");
      if (quickNoteBooking.noteSharing) setSavedShares(current=>({...current,[quickNoteBooking.id]:{version:note.version,recipientIds:recipients}}));
      setParadiseNotes((current) => ({ ...current, [quickNoteBooking.id]: note.text }));
      acknowledgeAgendaRevision(note.agendaRevision);
      setQuickNoteBookingId(null);
      setQuickNoteText("");
      showPushToast("Nota salvata", "La nota dell’ufficio è visibile sulla scheda.");
    } catch (error) {
      console.error("Failed to save quick appointment note", error);
      showPushToast(
        "Nota non salvata",
        error instanceof Error ? error.message : "Impossibile salvare la nota dell’ufficio.",
        "error",
      );
    } finally {
      setSubmittingComment(false);
    }
  }

  function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBooking || !newCommentText.trim() || submittingComment) return;

    const orderName = selectedBooking.bookingStr ?? null;
    const bookingId = selectedBooking.id;
    const messageText = newCommentText.trim();

    if (isPC) {
      if (!pcActiveWorker) {
        setPcScreenLocked(true);
        return;
      }
      executeAddComment(orderName, bookingId, messageText, pcActiveWorker.name);
    } else {
      executeAddComment(orderName, bookingId, messageText);
    }
  }

  async function handleDeleteComment(commentId: string) {
    if (!window.confirm("Sei sicuro di voler eliminare questo commento?"))
      return;
    try {
      const res = await fetch(`/api/appointments/comments?id=${commentId}`, {
        method: "DELETE",
      });
      if (handleExpiredPcWorker(res)) return;
      if (res.ok) {
        setDbComments((current) => current.filter((c) => c.id !== commentId));
        showPushToast("Modifica salvata", "La nota è stata eliminata.");
      } else {
        const data = await res.json();
        showPushToast("Modifica non salvata", data.error || "Impossibile eliminare il commento.", "error");
      }
    } catch (err) {
      console.error("Failed to delete comment", err);
      showPushToast("Modifica non salvata", "Errore durante l'eliminazione.", "error");
    }
  }

  function getBookingStatus(
    booking: AppointmentRecord,
  ): AppointmentStatusValue {
    return getBookingStatusChange(booking)?.status || getDefaultAppointmentStatus(booking);
  }

  function getBookingStatusChange(booking: AppointmentRecord) {
    return visibleAppointmentStatusChange(statusByBooking[booking.id], booking.savedStatusUpdatedAt);
  }

  function canSetStatus(booking: AppointmentRecord, nextStatus: AppointmentStatusValue) {
    if (!isArrivalOnly) return true;
    const currentStatus = normalizeAppointmentStatus(getBookingStatus(booking));
    return !booking.isCanceled && getBookingDateKey(booking) === arrivalOnlyToday &&
      (currentStatus === "PRENOTATO" || currentStatus === "IN_ATTESA") &&
      normalizeAppointmentStatus(nextStatus) === "IN_ATTESA";
  }

  function statusOptionsForSelect(booking: AppointmentRecord, current: AppointmentStatusValue) {
    return appointmentStatusOptions.filter(({ value }) => value === current || canSetStatus(booking, value));
  }

  function renderArrivalTiming(booking: AppointmentRecord) {
    if (booking.isCanceled) return null;
    const change = getBookingStatusChange(booking);
    const status = change?.status ?? getDefaultAppointmentStatus(booking);
    if (status === "NON_PRESENTATO" || status === "RIPROGRAMMATO") return null;
    const start = change ? change.arrivedAt : booking.arrivedAt ?? null;
    return <AppointmentArrivalTiming
      arrivedAt={start}
      paidAt={verifiedPaymentTime(booking)}
      unavailable={visitTimes.unavailable}
      startDate={booking.startDate}
      dateKey={getBookingDateKey(booking)}
      waiting={normalizeAppointmentStatus(status) === "IN_ATTESA"}
      showWaitingWarning={isRepubblicaCashier}
    />;
  }

  function renderStatusAudit(booking: AppointmentRecord, className: string) {
    const status = getBookingStatusChange(booking);
    const author = status?.updatedBy ?? booking.statusUpdatedBy;
    const timestamp = status?.updatedAt ?? booking.statusUpdatedAt;
    return author ? <p className={className}>
      Ultima modifica: {author}{timestamp ? ` · ${formatDateTime(timestamp)}` : ""}
    </p> : null;
  }

  function rememberSavedStatus(bookingId: string, saved: AppointmentStatusChange) {
    setStatusByBooking((current) => {
      const displayed = visibleAppointmentStatusChange(current[bookingId], saved.updatedAt);
      return displayed?.updatedAt ? current : { ...current, [bookingId]: saved };
    });
  }

  async function executeStatusChange(
    bookingId: string,
    nextStatus: AppointmentStatusValue,
    signedBy?: string,
  ) {
    const booking = initialBookings.find((item) => item.id === bookingId);
    if (!booking || booking.isCanceled || pendingStatusSaves.current.has(bookingId)) return;
    if (!canSetStatus(booking, nextStatus)) return;
    pendingStatusSaves.current.add(bookingId);
    setSavingStatusIds(new Set(pendingStatusSaves.current));

    const previousStatus = getBookingStatus(booking);
    const previousChange = statusByBooking[bookingId];
    let optimisticStatus: AppointmentStatusChange | undefined;

    try {
      const currentStatus = getBookingStatusChange(booking);
      const transitionAt = new Date();
      const pendingStatus: AppointmentStatusChange = {
        status: nextStatus,
        updatedAt: null,
        arrivedAt: currentStatus ? currentStatus.arrivedAt : booking.arrivedAt ?? null,
        startedAt: currentStatus ? currentStatus.startedAt : booking.statusStartedAt ?? null,
        stoppedAt: currentStatus ? currentStatus.stoppedAt : booking.statusStoppedAt ?? null,
        elapsedSeconds: currentStatus?.elapsedSeconds ?? Number(booking.statusElapsedSeconds || 0),
      };

      if (normalizeAppointmentStatus(nextStatus) === "IN_ATTESA" && !pendingStatus.arrivedAt) {
        pendingStatus.arrivedAt = transitionAt.toISOString();
      } else if (nextStatus === "PRENOTATO" || nextStatus === "RIPROGRAMMATO") {
        pendingStatus.arrivedAt = null;
      }

      if (nextStatus === "INIZIATO" && (previousStatus !== "INIZIATO" || !pendingStatus.startedAt)) {
        pendingStatus.startedAt = transitionAt.toISOString();
        pendingStatus.stoppedAt = null;
        pendingStatus.elapsedSeconds = 0;
      } else if (nextStatus !== "INIZIATO" && previousStatus === "INIZIATO" && pendingStatus.startedAt) {
        pendingStatus.stoppedAt = transitionAt.toISOString();
        pendingStatus.elapsedSeconds = Math.max(
          0,
          Math.floor((transitionAt.getTime() - new Date(pendingStatus.startedAt).getTime()) / 1000),
        );
      }
      if (nextStatus !== "COMPLETATO") {
        optimisticStatus = pendingStatus;
        setStatusByBooking((current) => ({ ...current, [bookingId]: pendingStatus }));
      }

      const response = await fetch("/api/appointments/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, status: nextStatus, signedBy,
          range: agendaRange,
        }),
      });

      if (handleExpiredPcWorker(response)) {
        throw new Error("PC_WORKER_EXPIRED");
      }

      const data = await response.json().catch(() => null);
      if (nextStatus === "COMPLETATO" && response.status === 409 && data?.code === "CLIENT_CONTROL_REQUIRED") {
        showPushToast("Controllo Cliente richiesto", data.error, "error");
        await openClientControlForBooking(booking);
        return;
      }
      const saved = parseSavedAppointmentStatus(data?.status);
      if (!response.ok || data?.success !== true || !saved || saved.status !== normalizeAppointmentStatus(nextStatus)) {
        throw new Error(data?.error || "Non sono riuscito a salvare lo stato.");
      }

      rememberSavedStatus(bookingId, saved);
      acknowledgeAgendaRevision(data.agendaRevision);
      if (data?.statusComment && selectedBooking?.id === bookingId) {
        setDbComments((current) => [...current, data.statusComment]);
      }
      const elapsedMessage =
        previousStatus === "INIZIATO" && nextStatus !== "INIZIATO"
          ? ` Tempo trascorso: ${formatAppointmentTimer(saved.elapsedSeconds)}.`
          : "";
      showPushToast(
        nextStatus === "COMPLETATO" ? "Cliente salvata" : "Modifica salvata",
        nextStatus === "COMPLETATO"
          ? `La scheda cliente è stata verificata e completata.${elapsedMessage}`
          : `Stato aggiornato: ${appointmentStatusLabels[nextStatus]}.${elapsedMessage}`,
      );
    } catch (error) {
      console.error("Failed to save appointment status:", error);
      if (optimisticStatus) {
        setStatusByBooking((current) => {
          if (current[bookingId] !== optimisticStatus) return current;
          const copy = { ...current };
          if (previousChange) copy[bookingId] = previousChange;
          else delete copy[bookingId];
          return copy;
        });
      }
      if (!(error instanceof Error && error.message === "PC_WORKER_EXPIRED")) {
        showPushToast(
          "Modifica non salvata",
          error instanceof Error
            ? error.message
            : "Non sono riuscito a salvare lo stato. Riprova.",
          "error",
        );
      }
    } finally {
      pendingStatusSaves.current.delete(bookingId);
      setSavingStatusIds(new Set(pendingStatusSaves.current));
    }
  }

  function handleStatusChange(
    bookingId: string,
    nextStatus: AppointmentStatusValue,
  ) {
    if (isPC) {
      if (!pcActiveWorker) {
        setPcScreenLocked(true);
        return;
      }
      executeStatusChange(bookingId, nextStatus, pcActiveWorker.name);
    } else {
      executeStatusChange(bookingId, nextStatus);
    }
  }

  async function executeTeamChange(
    booking: AppointmentRecord,
    teammateIds: string[],
    signedBy?: string,
  ) {
    if (isArrivalOnly) return false;
    if ((repubblicaBoard && booking.isCanceled) || pendingTeamSaves.current.has(booking.id)) return false;
    const previousTeam = getBookingTeam(booking);
    const previousClientControlStaffIds =
      clientControlFormRef.current.bookingId === booking.id
        ? [...clientControlFormRef.current.staffIds]
        : null;
    const assignableTeam = [...corsoTeamOptions, ...officeStaffAccess.workers.filter(worker => !corsoTeamOptions.some(option => option.id === worker.id))];
    const nextTeam = teammateIds.flatMap(id => assignableTeam.filter(option => option.id === id));

    if (
      !isCashierAppointmentSalon(booking.inferredSalon === "altro" || booking.inferredSalon === "tutti" ? null : booking.inferredSalon) &&
      !nextTeam.every((teammate) => (officeStaffAccess.allowed && officeStaffAccess.workers.some(worker => worker.id === teammate.id)) || canWorkAcrossAppointmentLocations(teammate.role) || isAlwaysActiveAppointmentStaff(teammate.name, teammate.id))
    ) {
      alert(
        "Il team si può modificare solo per gli appuntamenti del salone.",
      );
      return false;
    }

    if (!nextTeam.length) {
      alert(`Seleziona almeno una collaboratrice di ${boardSalonName}.`);
      return false;
    }

    setTeamByBooking((current) => ({ ...current, [booking.id]: nextTeam }));
    if (previousClientControlStaffIds) {
      const nextClientControlForm = {
        ...clientControlFormRef.current,
        staffIds: nextTeam.map((teammate) => teammate.id),
      };
      clientControlFormRef.current = nextClientControlForm;
      setClientControlForm(nextClientControlForm);
    }
    pendingTeamSaves.current.add(booking.id);
    setSavingTeamIds(new Set(pendingTeamSaves.current));

    try {
      const response = await fetch("/api/appointments/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: booking.id,
          orderName: booking.bookingStr,
          teammateIds,
          teammates: nextTeam,
          sourceTeammates: previousTeam,
          signedBy,
          range: agendaRange,
        }),
      });

      if (handleExpiredPcWorker(response)) {
        throw new Error("PC_WORKER_EXPIRED");
      }

      const data = await response.json().catch(() => null);
      if (!response.ok || data?.success !== true) {
        throw new Error(data?.error || "Non sono riuscito a salvare il team.");
      }
      acknowledgeAgendaRevision(data.agendaRevision);
      if (booking.bookingStr && data?.shopifyNoteSaved === false) {
        showPushToast(
          "Collaboratrice salvata",
          "Modifica salvata in Paradise; la nota Shopify non è stata aggiornata.",
          "error",
        );
      } else {
        showPushToast(
          "Modifica salvata",
          `Collaboratrice aggiornata: ${nextTeam.map((mate) => mate.name).join(", ")}.`,
        );
      }
      return true;
    } catch (error) {
      console.error("Failed to save appointment team:", error);
      setTeamByBooking((current) => ({
        ...current,
        [booking.id]: previousTeam,
      }));
      if (
        previousClientControlStaffIds &&
        clientControlFormRef.current.bookingId === booking.id
      ) {
        const restoredClientControlForm = {
          ...clientControlFormRef.current,
          staffIds: previousClientControlStaffIds,
        };
        clientControlFormRef.current = restoredClientControlForm;
        setClientControlForm(restoredClientControlForm);
      }
      if (!(error instanceof Error && error.message === "PC_WORKER_EXPIRED")) {
        showPushToast(
          "Modifica non salvata",
          error instanceof Error
            ? error.message
            : "Non sono riuscito a salvare il team. Riprova.",
          "error",
        );
      }
      return false;
    } finally {
      pendingTeamSaves.current.delete(booking.id);
      setSavingTeamIds(new Set(pendingTeamSaves.current));
    }
  }

  async function confirmServiceWorker(employee: { id: string; name: string }) {
    const form = clientControlFormRef.current;
    const booking = initialBookings.find(item => item.id === form.bookingId);
    if (!booking || !clientControlHistoryLoaded || clientControlLoading || savingTeamIds.has(booking.id)) return false;
    const officeAllowed = officeStaffAccess.allowed && officeStaffAccess.workers.some(item => item.id === employee.id);
    if (!officeAllowed && !filteredClientControlEmployees.some(item => item.id === employee.id)) return false;
    if (!officeAllowed && employee.id !== confirmationSelf?.id && !confirmationWorkers.some(item => item.id === employee.id)) return false;
    const rememberConfirmation = () => rememberWorkerConfirmation(workerConfirmationSessionStorage(), {
      bookingId: booking.id,
      operatorId: confirmationOperatorKey,
      salon: salonNameForBooking(booking),
      workerId: employee.id,
    });
    if (form.staffIds.length === 1 && form.staffIds[0] === employee.id &&
      getBookingTeam(booking).length === 1 && getBookingTeam(booking)[0].id === employee.id) {
      rememberConfirmation();
      setWorkerConfirmationOpen(false);
      return true;
    }
    // This question selects the service owner, rather than toggling an extra worker.
    const saved = await executeTeamChange(booking, [employee.id], confirmationOperator?.name);
    if (saved) {
      rememberConfirmation();
      setWorkerConfirmationOpen(false);
    }
    return saved;
  }

  async function toggleClientControlStaff(employeeId: string) {
    const currentForm = clientControlFormRef.current;
    const booking = currentForm.bookingId
      ? initialBookings.find((item) => item.id === currentForm.bookingId)
      : null;

    if (!booking) {
      showPushToast(
        "Appuntamento non trovato",
        "Chiudi e riapri la scheda prima di modificare la collaboratrice.",
        "error",
      );
      return;
    }
    if (savingTeamIds.has(booking.id)) return;

    if (employeeId === (currentForm.primaryStaffId || currentForm.staffIds[0])) {
      showPushToast("Lavoratrice principale", "La principale è quella della board. Per cambiarla, sposta l’appuntamento nella board corretta.", "error");
      return;
    }
    const isSelected = currentForm.staffIds.includes(employeeId);
    const nextEmployeeIds = isSelected
      ? currentForm.staffIds.filter((id) => id !== employeeId)
      : [...currentForm.staffIds, employeeId];

    if (!nextEmployeeIds.length) {
      showPushToast(
        "Collaboratrice richiesta",
        "Seleziona prima la nuova collaboratrice, poi puoi rimuovere quella precedente.",
        "error",
      );
      return;
    }

    const selectedEmployees = nextEmployeeIds.flatMap(id => clientControlEmployeeOptions.filter(employee => employee.id === id));
    const teammateIds = selectedEmployees
      .map((employee) => {
        const normalizedName = normalizeSearchValue(employee.name);
        return corsoTeamOptions.find(
          (option) =>
            option.id === employee.id ||
            normalizeSearchValue(option.name) === normalizedName,
        )?.id;
      })
      .filter((id): id is string => Boolean(id));

    if (teammateIds.length !== selectedEmployees.length) {
      showPushToast(
        "Profilo staff non collegato",
        `Una collaboratrice non è collegata al personale di ${boardSalonName}.`,
        "error",
      );
      return;
    }

    await executeTeamChange(
      booking,
      teammateIds,
      isPC ? pcActiveWorker?.name : undefined,
    );
  }

  async function selectCollaboratorAndOpenControl(
    booking: AppointmentRecord,
    teammate: Pick<BookingTeammate, "id" | "name" | "photoUrl">,
  ) {
    if (isPC && !pcActiveWorker) {
      setPcScreenLocked(true);
      return;
    }
    const saved = await executeTeamChange(
      booking,
      [teammate.id],
      isPC ? pcActiveWorker?.name : undefined,
    );
    if (!saved) return;
    await openClientControlForBooking(booking, teammate);
  }

  async function moveBoardBooking(bookingId: string, teammateId: string) {
    if (!bookingId || !teammateId || teammateId === "unassigned") return;
    const booking = initialBookings.find((item) => item.id === bookingId);
    if (!booking || (repubblicaBoard && booking.isCanceled)) return;
    if (isPC && !pcActiveWorker) {
      setPcScreenLocked(true);
      return;
    }

    await executeTeamChange(
      booking,
      [teammateId],
      isPC ? pcActiveWorker?.name : undefined,
    );
  }

  function reorderBoardWorker(workerId: string, targetId: string, position: "before" | "after") {
    if (!workerId || !targetId || workerId === targetId || workerId === "unassigned" || targetId === "unassigned") return;
    setBoardWorkerOrder((current) => {
      const visibleIds = appointmentBoardColumns
        .map((column) => column.id)
        .filter((id) => id !== "unassigned");
      const base = [...current.filter((id) => visibleIds.includes(id)), ...visibleIds.filter((id) => !current.includes(id))]
        .filter((id, index, items) => items.indexOf(id) === index && id !== workerId);
      const targetIndex = base.indexOf(targetId);
      if (targetIndex < 0) return current;
      base.splice(targetIndex + (position === "after" ? 1 : 0), 0, workerId);
      return base;
    });
  }

  function cancelBoardLongPress() {
    if (boardLongPressTimerRef.current !== null) {
      window.clearTimeout(boardLongPressTimerRef.current);
      boardLongPressTimerRef.current = null;
    }
    boardLongPressStartRef.current = null;
  }

  function openBoardStatusMenu(
    booking: AppointmentRecord,
    status: AppointmentStatusValue,
    x: number,
    y: number,
    touch = false,
  ) {
    if (booking.isCanceled || (isArrivalOnly && !canSetStatus(booking, "IN_ATTESA"))) return;
    setBoardStatusMenu({
      bookingId: booking.id,
      x: Math.min(x, window.innerWidth - 240),
      y: Math.min(y, window.innerHeight - 390),
      touch,
    });
  }

  function startBoardLongPress(
    event: React.PointerEvent<HTMLElement>,
    booking: AppointmentRecord,
    status: AppointmentStatusValue,
  ) {
    if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
    if (booking.isCanceled) return;
    cancelBoardLongPress();
    boardLongPressTriggeredRef.current = null;
    boardLongPressStartRef.current = {
      bookingId: booking.id,
      x: event.clientX,
      y: event.clientY,
    };
    boardLongPressTimerRef.current = window.setTimeout(() => {
      boardLongPressTimerRef.current = null;
      boardLongPressTriggeredRef.current = booking.id;
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate?.(30);
      }
      openBoardStatusMenu(booking, status, event.clientX, event.clientY, true);
    }, 600);
  }

  function moveBoardLongPress(event: React.PointerEvent<HTMLElement>) {
    const start = boardLongPressStartRef.current;
    if (!start) return;
    if (
      Math.abs(event.clientX - start.x) > 10 ||
      Math.abs(event.clientY - start.y) > 10
    ) {
      cancelBoardLongPress();
    }
  }

  function startBoardTouchGesture(
    event: React.PointerEvent<HTMLElement>,
    booking: AppointmentRecord,
    status: AppointmentStatusValue,
  ) {
    if (repubblicaBoard && booking.isCanceled) return;
    if (event.pointerType !== "touch" || isArrivalOnly) {
      startBoardLongPress(event, booking, status);
      return;
    }

    event.currentTarget.setPointerCapture?.(event.pointerId);
    boardTouchPointersRef.current.set(event.pointerId, {
      bookingId: booking.id,
      x: event.clientX,
      y: event.clientY,
    });
    const bookingPointers = [...boardTouchPointersRef.current.values()].filter(
      (pointer) => pointer.bookingId === booking.id,
    );

    if (bookingPointers.length >= 2) {
      cancelBoardLongPress();
      boardLongPressTriggeredRef.current = booking.id;
      touchDraggedBoardBookingIdRef.current = booking.id;
      touchBoardDropTargetIdRef.current = null;
      setTouchDraggedBoardBookingId(booking.id);
      setDraggedBoardBookingId(null);
      setBoardStatusMenu(null);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate?.([30, 25, 30]);
      }
      return;
    }

    startBoardLongPress(event, booking, status);
  }

  function moveBoardTouchGesture(event: React.PointerEvent<HTMLElement>) {
    const pointer = boardTouchPointersRef.current.get(event.pointerId);
    if (pointer) {
      boardTouchPointersRef.current.set(event.pointerId, {
        ...pointer,
        x: event.clientX,
        y: event.clientY,
      });
    }

    const draggedBookingId = touchDraggedBoardBookingIdRef.current;
    if (!draggedBookingId) {
      moveBoardLongPress(event);
      return;
    }

    event.preventDefault();
    const bookingPointers = [...boardTouchPointersRef.current.values()].filter(
      (item) => item.bookingId === draggedBookingId,
    );
    if (!bookingPointers.length) return;
    const centerX = bookingPointers.reduce((sum, item) => sum + item.x, 0) / bookingPointers.length;
    const centerY = bookingPointers.reduce((sum, item) => sum + item.y, 0) / bookingPointers.length;
    const target = document
      .elementFromPoint(centerX, centerY)
      ?.closest<HTMLElement>("[data-board-worker-id]");
    const targetId = target?.dataset.boardWorkerId || null;
    const allowedTargetId = targetId && targetId !== "unassigned" ? targetId : null;
    touchBoardDropTargetIdRef.current = allowedTargetId;
    setBoardDropTargetId(allowedTargetId);
  }

  function finishBoardTouchGesture(
    event: React.PointerEvent<HTMLElement>,
    canceled = false,
  ) {
    boardTouchPointersRef.current.delete(event.pointerId);
    const draggedBookingId = touchDraggedBoardBookingIdRef.current;
    if (!draggedBookingId) {
      cancelBoardLongPress();
      return;
    }

    const remainingPointers = [...boardTouchPointersRef.current.values()].filter(
      (item) => item.bookingId === draggedBookingId,
    );
    if (remainingPointers.length >= 2) return;

    const targetId = touchBoardDropTargetIdRef.current;
    touchDraggedBoardBookingIdRef.current = null;
    touchBoardDropTargetIdRef.current = null;
    setTouchDraggedBoardBookingId(null);
    setBoardDropTargetId(null);
    cancelBoardLongPress();
    if (!canceled && targetId) {
      void moveBoardBooking(draggedBookingId, targetId);
    }
  }

  function startBoardHandleDrag(
    event: React.PointerEvent<HTMLButtonElement>,
    bookingId: string,
  ) {
    event.stopPropagation();
    if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
    event.preventDefault();
    cancelBoardLongPress();
    boardTouchPointersRef.current.clear();
    boardTouchPointersRef.current.set(event.pointerId, {
      bookingId,
      x: event.clientX,
      y: event.clientY,
    });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    boardLongPressTriggeredRef.current = bookingId;
    touchDraggedBoardBookingIdRef.current = bookingId;
    touchBoardDropTargetIdRef.current = null;
    setTouchDraggedBoardBookingId(bookingId);
    setDraggedBoardBookingId(null);
    setBoardStatusMenu(null);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate?.(30);
    }
  }

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("appointments_internal_notes");
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, string>;
      setInternalNotes(parsed);
    } catch {
      setInternalNotes({});
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        "appointments_internal_notes",
        JSON.stringify(internalNotes),
      );
    } catch {
      // ignore local storage failures
    }
  }, [internalNotes]);

  const bookingsByDay = useMemo(() => {
    const map = new Map<string, AppointmentRecord[]>();
    for (const booking of filteredBookings) {
      const bookingDayKey = getBookingDateKey(booking);
      const current = map.get(bookingDayKey) ?? [];
      current.push(booking);
      map.set(bookingDayKey, current);
    }
    return map;
  }, [filteredBookings]);

  const monthGrid = useMemo(() => {
    const firstOfMonth = new Date(
      anchorDate.getFullYear(),
      anchorDate.getMonth(),
      1,
    );
    const firstWeekday = (firstOfMonth.getDay() + 6) % 7;
    const daysInMonth = new Date(
      anchorDate.getFullYear(),
      anchorDate.getMonth() + 1,
      0,
    ).getDate();
    const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;

    return Array.from({ length: totalCells }, (_, index) => {
      const dayNumber = index - firstWeekday + 1;
      if (dayNumber < 1 || dayNumber > daysInMonth) return null;
      return new Date(
        anchorDate.getFullYear(),
        anchorDate.getMonth(),
        dayNumber,
      );
    });
  }, [anchorDate]);

  const weekGrid = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) => {
        const date = new Date(startOfWeek(anchorDate));
        date.setDate(date.getDate() + index);
        return date;
      }),
    [anchorDate],
  );

  const dayBookings = useMemo(
    () =>
      filteredBookings.filter(
        (booking) => getBookingDateKey(booking) === localDateKey(anchorDate),
      ),
    [filteredBookings, anchorDate],
  );

  const recentBookings = useMemo(
    () =>
      [...filteredBookings].sort((a, b) => {
        const cancellationOrder = compareCanceledAppointmentsLast(a, b);
        if (cancellationOrder !== 0) return cancellationOrder;
        const aCompleted = getBookingStatus(a) === "COMPLETATO";
        const bCompleted = getBookingStatus(b) === "COMPLETATO";
        if (aCompleted !== bCompleted) return aCompleted ? 1 : -1;
        return new Date(b.startDate).getTime() - new Date(a.startDate).getTime();
      }),
    [filteredBookings],
  );

  const visibleRecentBookings = recentBookings.slice(0, visibleCount);

  const visitsByBooking = useMemo(() => {
    const result = new Map<string, AppointmentRecord[]>();
    for (const visit of appointmentVisits(filteredBookings)) {
      for (const booking of visit) result.set(booking.id, visit);
    }
    return result;
  }, [filteredBookings]);

  const appointmentBoardColumns = useMemo(() => {
    // While searching, the board is hidden. Avoid rebuilding all worker columns
    // so the compact results can appear without the cost of the full board.
    if (normalizedSearch) return [];
    const orderIndex = new Map(boardWorkerOrder.map((id, index) => [id, index]));
    const workers = boardActiveStaff
      .map((worker) => ({
        id: worker.id,
        name: worker.name,
        photoUrl: worker.photo_url || null,
        status: worker.status,
        alwaysActive: worker.alwaysActive ?? isAlwaysActiveAppointmentStaff(worker.name, worker.id),
        clockedInAt: worker.clockedInAt || null,
        breakStartedAt: worker.breakStartedAt || null,
        externalIds: Array.isArray(worker.externalIds) ? worker.externalIds : [],
      }))
      .sort((left, right) => {
        const leftOrder = orderIndex.get(left.id);
        const rightOrder = orderIndex.get(right.id);
        if (leftOrder !== undefined || rightOrder !== undefined) {
          if (leftOrder === undefined) return 1;
          if (rightOrder === undefined) return -1;
          return leftOrder - rightOrder;
        }
        return left.name.localeCompare(right.name, "it");
      });
    const workersById = new Map(workers.map((worker) => [worker.id, worker]));
    const workersByExternalId = new Map(
      workers.flatMap((worker) =>
        worker.externalIds.map((externalId) => [externalId, worker] as const),
      ),
    );
    const bookingsByWorker = new Map<string, AppointmentRecord[]>(
      workers.map((worker) => [worker.id, []]),
    );
    const otherBookings: AppointmentRecord[] = [];

    for (const booking of agendaBookings) {
      const belongsToCorso = booking.inferredSalon === "buenos-aires" || (pcRepubblica && booking.inferredSalon === "repubblica");
      const assignedWorkerIds = new Set<string>();

      if (repubblicaBoard) {
        const ids = repubblicaWorkersByBooking.get(booking.id) ?? [];
        for (const id of ids) bookingsByWorker.get(id)?.push(booking);
        if (!ids.length) otherBookings.push(booking);
        continue;
      }

      for (const teammate of getBookingTeam(booking)) {
        const worker =
          workersById.get(teammate.id) ||
          workersByExternalId.get(teammate.id) ||
          workers.find((candidate) => staffNamesReferToSamePerson(candidate, teammate.name));
        if (!worker || assignedWorkerIds.has(worker.id)) continue;
        assignedWorkerIds.add(worker.id);
        bookingsByWorker.get(worker.id)?.push(booking);
      }

      if (assignedWorkerIds.size === 0 && belongsToCorso) otherBookings.push(booking);
    }

    const durationHours = (bookings: AppointmentRecord[]) => bookings.reduce((sum, booking) => {
      const start = new Date(booking.startDate).getTime();
      const end = new Date(booking.endDate || "").getTime();
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return sum;
      return sum + Math.min(24, (end - start) / 3600000);
    }, 0);
    const sortBookings = (bookings: AppointmentRecord[]) => [...bookings].sort(
      (left, right) => (
        compareCanceledAppointmentsLast(left, right) ||
        new Date(left.startDate).getTime() - new Date(right.startDate).getTime()
      ),
    );

    const workerColumns = workers.map((worker) => {
      const bookings = sortBookings(bookingsByWorker.get(worker.id) || []);
      return {
        ...worker,
        bookings,
        hours: durationHours(bookings),
      };
    });

    const selectedWorkerName = normalizeSearchValue(effectivePcWorkerName);
    const staffNameMatches = selectedWorkerName
      ? workerColumns.filter((column) => staffNamesReferToSamePerson(column, effectivePcWorkerName))
      : [];
    const selectedWorkerColumn = staffNameMatches.find((column) => normalizeSearchValue(column.name) === selectedWorkerName) ??
      (staffNameMatches.length === 1 ? staffNameMatches[0] : null);
    const ownerColumn = repubblicaBoard
      ? workerColumns.find((column) => column.alwaysActive && column.id !== selectedWorkerColumn?.id)
      : null;
    const otherWorkerColumns = workerColumns.filter((column) => column.id !== selectedWorkerColumn?.id && column.id !== ownerColumn?.id);
    const bookedWorkerColumns = otherWorkerColumns.filter(
      (column) => column.bookings.length > 0,
    );
    const emptyWorkerColumns = otherWorkerColumns.filter(
      (column) => column.bookings.length === 0,
    );
    const unassignedColumn = otherBookings.length
      ? (() => {
          const bookings = sortBookings(otherBookings);
          return {
            id: "unassigned",
            name: repubblicaBoard ? "Altri appuntamenti" : "Non assegnati",
            photoUrl: null,
            status: "IN",
            alwaysActive: false,
            clockedInAt: null,
            breakStartedAt: null,
            externalIds: [],
            bookings,
            hours: durationHours(bookings),
          };
        })()
      : null;

    // Il profilo del PC viene prima della titolare. Le altre colonne vuote
    // restano in fondo e possono essere nascoste.
    const columns = effectivePcWorkerName
      ? [
          ...(selectedWorkerColumn ? [selectedWorkerColumn] : []),
          ...(ownerColumn ? [ownerColumn] : []),
          ...(unassignedColumn ? [unassignedColumn] : []),
          ...bookedWorkerColumns,
          ...emptyWorkerColumns,
        ]
      : [
          ...(ownerColumn ? [ownerColumn] : []),
          ...bookedWorkerColumns,
          ...(unassignedColumn ? [unassignedColumn] : []),
          ...emptyWorkerColumns,
        ];

    return columns;
  }, [boardActiveStaff, boardWorkerOrder, effectivePcWorkerName, agendaBookings, normalizedSearch, pcRepubblica, repubblicaBoard, repubblicaWorkersByBooking, teamByBooking]);
  const hiddenEmptyBoardWorkerCount = appointmentBoardColumns.filter(
    (column) =>
      column.id !== "unassigned" &&
      !column.alwaysActive &&
      column.bookings.length === 0 &&
      column.status !== "IN" &&
      column.status !== "BREAK" &&
      normalizeSearchValue(column.name) !== normalizeSearchValue(effectivePcWorkerName) &&
      !matchesAppointmentOwnerName(column, effectivePcWorkerName),
  ).length;
  const visibleAppointmentBoardColumns = useMemo(() => {
    if (repubblicaBoard && filterStaff !== "all") {
      return appointmentBoardColumns.filter((column) => column.id === filterStaff);
    }
    if (showEmptyBoardWorkers) return appointmentBoardColumns;
    const visibleColumns = appointmentBoardColumns.filter(
      (column) =>
        column.id === "unassigned" ||
        column.alwaysActive ||
        column.bookings.length > 0 ||
        column.status === "IN" ||
        column.status === "BREAK" ||
        normalizeSearchValue(column.name) === normalizeSearchValue(effectivePcWorkerName) ||
        matchesAppointmentOwnerName(column, effectivePcWorkerName),
    );
    return repubblicaBoard || visibleColumns.length ? visibleColumns : appointmentBoardColumns;
  }, [appointmentBoardColumns, effectivePcWorkerName, filterStaff, repubblicaBoard, showEmptyBoardWorkers]);
  const boardBookingCount = new Set(
    visibleAppointmentBoardColumns.flatMap((column) => column.bookings.map((booking) => booking.id)),
  ).size;
  const boardCanceledBookingCount = new Set(
    visibleAppointmentBoardColumns.flatMap((column) =>
      column.bookings.filter((booking) => booking.isCanceled).map((booking) => booking.id),
    ),
  ).size;
  const boardActiveBookingCount = boardBookingCount - boardCanceledBookingCount;

  const [workerRange, setWorkerRange] = useState({ first: 1, last: 1 });
  const workerCount = visibleAppointmentBoardColumns.length;
  const showWorkerNavigation = repubblicaBoard && layoutMode === "board" && !normalizedSearch &&
    filterStatus !== "ANNULLATO" && !boardStaffLoading && workerCount > 1;

  useEffect(() => {
    const board = boardScrollContainerRef.current;
    if (!showWorkerNavigation || !board) return;
    const updateRange = () => {
      const firstColumn = board.querySelector<HTMLElement>("[data-board-worker-id]");
      if (!firstColumn) return;
      const stride = firstColumn.getBoundingClientRect().width + parseFloat(getComputedStyle(firstColumn.parentElement!).columnGap);
      if (!stride) return;
      const first = Math.max(1, Math.round(board.scrollLeft / stride) + 1);
      const last = Math.min(workerCount, first + Math.round(board.clientWidth / stride) - 1);
      setWorkerRange(previous => previous.first === first && previous.last === last ? previous : { first, last });
    };
    const observer = new ResizeObserver(updateRange);
    observer.observe(board);
    board.addEventListener("scroll", updateRange, { passive: true });
    updateRange();
    return () => {
      observer.disconnect();
      board.removeEventListener("scroll", updateRange);
    };
  }, [showWorkerNavigation, workerCount]);

  const pan = useRef<{id:number,x:number,y:number,left:number,active:boolean}|null>(null);
  useEffect(() => {
    if (repubblicaBoard && boardScrollContainerRef.current) boardScrollContainerRef.current.scrollLeft = 0;
  }, [filterStaff, showEmptyBoardWorkers, repubblicaBoard]);

  function beginPan(e: React.PointerEvent<HTMLDivElement>) {
    if (!repubblicaBoard || e.pointerType !== "mouse" || e.button !== 0 ||
        (e.target as Element).closest("button,header,a,input,[draggable=true]")) return;
    pan.current = {id:e.pointerId,x:e.clientX,y:e.clientY,left:e.currentTarget.scrollLeft,active:false};
  }
  function movePan(e: React.PointerEvent<HTMLDivElement>) {
    const start = pan.current;
    if (!start || start.id !== e.pointerId || !(e.buttons & 1)) return;
    const dx = e.clientX-start.x;
    const board = e.currentTarget;
    if (!start.active) {
      if (Math.abs(dx)<6 || Math.abs(dx)<Math.abs(e.clientY-start.y)) return;
      cancelBoardLongPress();
      start.active = true;
      board.setPointerCapture(e.pointerId);
      board.dataset.panning = "true";
    }
    board.scrollLeft = start.left-dx;
  }
  function endPan(e: React.PointerEvent<HTMLDivElement>) {
    if (pan.current?.id !== e.pointerId) return;
    pan.current = null;
    delete e.currentTarget.dataset.panning;
  }

  function scrollAppointmentBoard(direction: "left" | "right") {
    const board = boardScrollContainerRef.current;
    if (!board) return;
    const distance = repubblicaBoard ? board.clientWidth : 580;
    board.scrollBy({
      left: direction === "left" ? -distance : distance,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  const detailEntries = useMemo(() => {
    if (!selectedBooking?.extraDetails?.length) {
      return {
        formFields: [] as Array<{ label: string; value: string }>,
        otherFields: [] as Array<{ label: string; value: string }>,
      };
    }

    const formFields = selectedBooking.extraDetails.filter((item) => {
      const label = String(item?.label || "").toLowerCase();
      return (
        label.startsWith("nome") ||
        label.startsWith("cognome") ||
        label.startsWith("email") ||
        label.startsWith("numero telefono") ||
        label.startsWith("ig tag") ||
        label.startsWith("ordine shopify") ||
        label.startsWith("quantita") ||
        label.includes("accettato") ||
        label.includes("scelta") ||
        label.includes("disponibile") ||
        label.includes("foto") ||
        label.includes("video") ||
        label.includes("pagato") ||
        label.includes("note") ||
        label.includes("prodot") ||
        label.includes("recension")
      );
    });

    const otherFields = selectedBooking.extraDetails.filter(
      (item) => !formFields.includes(item),
    );

    return { formFields, otherFields };
  }, [selectedBooking]);

  function renderStatusControl(
    booking: AppointmentRecord,
    compact = false,
  ) {
    if (booking.isCanceled) {
      return (
        <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-black ${repubblicaBoard ? canceledStyles.status : "border-red-100 bg-red-50 text-red-700"}`}>
          Annullato
        </span>
      );
    }

    const status = getBookingStatus(booking);
    const customerUpdate = repubblicaBoard ? booking.customerUpdate : liveCustomerUpdates[booking.id] || booking.customerUpdate;
    const timing = getBookingStatusChange(booking);
    const startedAt = timing ? timing.startedAt : booking.statusStartedAt;
    const elapsedSeconds = Math.max(0, Number(timing?.elapsedSeconds ?? booking.statusElapsedSeconds ?? 0));

    return (
      <div
        className="flex flex-col gap-1"
        onPointerDown={(event) => event.stopPropagation()}
        onPointerUp={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onTouchStart={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <select
          value={status}
          onChange={(event) => {
            event.stopPropagation();
            handleStatusChange(
              booking.id,
              event.target.value as AppointmentStatusValue,
            );
          }}
          disabled={savingStatusIds.has(booking.id) || (isArrivalOnly && !canSetStatus(booking, "IN_ATTESA"))}
          className={[
            "rounded-full border px-3 font-black outline-none transition focus:ring-2 focus:ring-[#FBE1EB]",
            compact ? "py-1 text-xs" : "py-2 text-sm",
            appointmentStatusClasses[status],
            savingStatusIds.has(booking.id) ? "opacity-60" : "",
          ].join(" ")}
        >
          {statusOptionsForSelect(booking, status).map((option) => (
            <option key={option.value} value={option.value} disabled={!canSetStatus(booking, option.value)}>
              {option.label}
            </option>
          ))}
        </select>
        {savingStatusIds.has(booking.id) ? (
          <span className="text-[10px] font-bold text-black/35">
            Salvataggio...
          </span>
        ) : null}
        {renderArrivalTiming(booking)}
        {!(timing ? timing.arrivedAt : booking.arrivedAt) && status === "INIZIATO" ? (
          <div className="mt-1 inline-flex w-fit items-center gap-2 rounded-[14px] border border-[#E5C1D4] bg-[linear-gradient(135deg,#211820,#38212F)] px-3 py-2 text-white shadow-[0_8px_20px_rgba(54,24,42,0.16)]">
            <span className="grid size-7 place-items-center rounded-full bg-white/10 text-[#FFB9D8]">
              <Clock3 className="size-4" />
            </span>
            <span>
              <span className="block text-[9px] font-black uppercase tracking-[0.14em] text-white/55">
                Tempo trascorso
              </span>
              <span className="block font-mono text-sm font-black tabular-nums tracking-[0.08em]">
                <LiveAppointmentTimer
                  startedAt={startedAt}
                  elapsedSeconds={elapsedSeconds}
                />
              </span>
            </span>
          </div>
        ) : null}
        {!(timing ? timing.arrivedAt : booking.arrivedAt) && status !== "INIZIATO" && elapsedSeconds > 0 ? (
          <span className="mt-1 inline-flex w-fit items-center gap-1.5 rounded-full border border-black/8 bg-white px-2.5 py-1 text-[10px] font-black text-black/55">
            <Clock3 className="size-3.5 text-[#B83D7F]" />
            Tempo trascorso {formatAppointmentTimer(elapsedSeconds)}
          </span>
        ) : null}
        {customerUpdate ? (
          <div
            role="status"
            aria-live="polite"
            title={customerUpdate.message || "Aggiornamento ricevuto via WhatsApp"}
            className="mt-1 flex max-w-[300px] items-start gap-2.5 rounded-[18px] border border-[#D5E9DD] bg-[linear-gradient(135deg,rgba(250,255,252,0.96),rgba(239,249,243,0.94))] px-3.5 py-3 text-left shadow-[0_8px_24px_rgba(24,92,55,0.07)] backdrop-blur-xl"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-full border border-[#B9DEC8] bg-white/90 text-[#16864A] shadow-[0_3px_10px_rgba(22,134,74,0.08)]">
              <WhatsAppMark className="size-[18px]" />
            </span>
            <span className="min-w-0">
              <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-[#3D7655]">
                Aggiornamento WhatsApp
              </span>
              <span className="mt-1 block text-xs font-semibold leading-4 text-[#173C27]">
                {customerUpdate.delayMinutes
                  ? `Sta arrivando · ${customerUpdate.delayMinutes} min di ritardo`
                  : "Sta arrivando"}
              </span>
              {customerUpdate.message ? (
                <span className="mt-1 block line-clamp-2 text-[11px] font-normal leading-4 text-[#52705E]">
                  “{customerUpdate.message}”
                </span>
              ) : null}
            </span>
          </div>
        ) : null}
      </div>
    );
  }

  function renderMarkArrived(booking: AppointmentRecord) {
    if (!isArrivalOnly || getBookingStatus(booking) !== "PRENOTATO" || !canSetStatus(booking, "IN_ATTESA")) return null;
    return (
      <button
        type="button"
        aria-label={`Segna Arrivata: ${booking.customerName}`}
        disabled={savingStatusIds.has(booking.id)}
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          handleStatusChange(booking.id, "IN_ATTESA");
        }}
        className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
      >
        <Check aria-hidden="true" className="size-4" />
        Segna Arrivata
      </button>
    );
  }

  const ClientControlStaffPicker = ({ booking }: { booking: AppointmentRecord }) => {
    const assignedIds = new Set(getBookingTeam(booking).map((mate) => mate.id));
    const candidates = corsoTeamOptions.map((option) => ({
      id: option.id,
      name: option.name,
      photoUrl: option.photoUrl,
    }));

    return (
      <div className="rounded-[24px] border border-[#F1D7E2] bg-[#FFF9FC] p-4">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[#FCE5F1] text-[#B83D7F]">
            <UsersRound className="size-5" />
          </span>
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.16em] text-[#B83D7F]">
              Controllo Cliente
            </p>
            <h4 className="text-lg font-black text-[#171717]">
              Seleziona la collaboratrice
            </h4>
            <p className="mt-1 text-xs font-semibold leading-5 text-black/50">
              La scelta viene salvata in Paradise Staff Hub, resta valida dopo ogni sincronizzazione e viene annotata sull’ordine Shopify.
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {candidates.map((mate) => (
            <button
              key={mate.id}
              type="button"
              disabled={savingTeamIds.has(booking.id)}
              onClick={() => void selectCollaboratorAndOpenControl(booking, mate)}
              className={[
                "group flex min-h-16 items-center gap-3 rounded-2xl border bg-white p-3 text-left shadow-sm transition hover:border-[#E88AC5] hover:bg-[#FFF1F8] active:scale-[0.99] disabled:pointer-events-none disabled:opacity-55",
                assignedIds.has(mate.id) ? "border-[#E88AC5] ring-2 ring-[#FCE5F1]" : "border-black/5",
              ].join(" ")}
            >
              <Avatar name={mate.name} photoUrl={mate.photoUrl} size="size-11" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-black text-[#171717]">
                  {mate.name}
                </span>
                <span className="mt-0.5 block text-[11px] font-bold text-black/40">
                  {assignedIds.has(mate.id) ? "Assegnata in Paradise" : "Assegna e apri controllo"}
                </span>
              </span>
              {savingTeamIds.has(booking.id) ? (
                <Loader2 className="size-4 shrink-0 animate-spin text-[#B83D7F]" />
              ) : assignedIds.has(mate.id) ? (
                <Check className="size-4 shrink-0 text-emerald-600" />
              ) : (
                <ChevronRight className="size-4 shrink-0 text-[#B83D7F] transition group-hover:translate-x-0.5" />
              )}
            </button>
          ))}
        </div>

        {!candidates.length ? (
          <button
            type="button"
            onClick={() => void openClientControlForBooking(booking)}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#B83D7F] px-4 py-3 text-sm font-black text-white"
          >
            <UserRound className="size-4" />
            Apri e scegli collaboratrice
          </button>
        ) : null}
      </div>
    );
  };

  const WhatsAppSheetNote = ({
    booking,
    compact = false,
    always = false,
  }: {
    booking: AppointmentRecord;
    compact?: boolean;
    always?: boolean;
  }) => {
    const message =
      booking.sheetNote ||
      (booking.sheetMatched
        ? "Conferma trovata, cella J vuota"
        : "Non trovato nel foglio conferme");
    if (!always && !booking.sheetNote) return null;
    const found = Boolean(booking.sheetMatched || booking.sheetNote);
    const noteBlocks = message
      .split(/\n\s*\n/g)
      .map((block) => block.trim())
      .filter(Boolean);
    return (
      <div
        className={[
          "group relative inline-flex max-w-full items-start gap-2 rounded-2xl border outline-none",
          found
            ? "border-emerald-100 bg-emerald-50 text-emerald-800"
            : "border-amber-100 bg-amber-50 text-amber-800",
          compact ? "px-2.5 py-1.5 text-[11px]" : "px-3 py-2 text-xs",
        ].join(" ")}
        tabIndex={0}
      >
        <MessageCircle
          className={
            compact ? "mt-0.5 size-3.5 shrink-0" : "mt-0.5 size-4 shrink-0"
          }
        />
        <span className="min-w-0">
          <span className="font-black">WhatsApp</span>
          <span className="ml-1 font-semibold">
            {compact ? compactValue(message, 42) : message}
          </span>
        </span>
        {message ? (
          <span
            role="tooltip"
            className="pointer-events-none absolute left-1/2 top-[calc(100%+8px)] z-[80] hidden w-[min(380px,calc(100vw-2rem))] -translate-x-1/2 space-y-2 rounded-2xl border border-black/10 bg-white p-3 text-left text-xs text-[#302B2D] shadow-[0_18px_50px_rgba(48,25,37,0.22)] group-hover:block group-focus:block"
          >
            {noteBlocks.map((block, index) => {
              const [firstLine, ...contentLines] = block.split("\n");
              const hasAuthor = /^staff\s*:/i.test(firstLine || "");
              return (
                <span
                  key={`${booking.id}-sheet-note-${index}`}
                  className="block rounded-xl bg-[#FFF8FB] px-3 py-2.5"
                >
                  {hasAuthor ? (
                    <span className="block font-black text-[#B83D7F]">
                      {firstLine}
                    </span>
                  ) : null}
                  <span className="mt-1 block whitespace-pre-wrap break-words font-semibold leading-5 text-[#4A4145]">
                    {(hasAuthor ? contentLines.join("\n") : block) || "Nota senza testo"}
                  </span>
                </span>
              );
            })}
          </span>
        ) : null}
      </div>
    );
  };

  const pcLinkLocations = locations.filter(({ name }) => isCashierAppointmentSalon(appointmentSalonSlugFromName(name)));
  function openPcLinkDialog() {
    const repubblica = pcLinkLocations.find(({ name }) => appointmentSalonSlugFromName(name) === "repubblica");
    setGenSedeId(repubblica?.id || pcLinkLocations[0]?.id || "");
    setGenPcName("");
    setGenAccessMode("worker");
    setGeneratedLink("");
    setGenError("");
    setCopiedLink(false);
    setPcGenModalOpen(true);
  }

  const tableBookings = agendaBookings.slice(0, visibleCount);
  const visibleVisitCount = repubblicaBoard
    ? new Set([...visitsByBooking.values()].filter((visit) => showCanceled || !visit[0].isCanceled)).size
    : 0;
  const agendaDateLabel = dateFilter.from === dateFilter.to
    ? dateFilter.from.split("-").reverse().join("/")
    : `${dateFilter.from.split("-").reverse().join("/")} – ${dateFilter.to.split("-").reverse().join("/")}`;
  const agendaDateHeading = dateFilter.from === dateFilter.to
    ? new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long" }).format(dateFromLocalKey(dateFilter.from) || anchorDate)
    : agendaDateLabel;
  const shiftToggle = repubblicaBoard && (
    <button className="shift-choice" type="button" aria-pressed={!showEmptyBoardWorkers}
      title="Mostra o nascondi il personale fuori turno senza appuntamenti"
      onClick={() => setShowEmptyBoardWorkers(value => !value)}>
      {showEmptyBoardWorkers ? <EyeOff size={17}/> : <Eye size={17}/>}
      <span>{showEmptyBoardWorkers ? "Nascondi" : "Mostra"}<br/> fuori turno</span>
    </button>
  );
  const agendaWorkerOptions = boardActiveStaff.map(({ id, name }) => ({ value: id, label: name }));
  const confirmedBookingsCount = hourScopedBookings.filter(
    (booking) => !booking.isCanceled && getBookingStatus(booking) === "PRENOTATO",
  ).length;
  const noShowBookingsCount = hourScopedBookings.filter(
    (booking) => !booking.isCanceled && getBookingStatus(booking) === "NON_PRESENTATO",
  ).length;
  const arrivedBookingsCount = hourScopedBookings.filter((booking) => {
    if (booking.isCanceled) return false;
    const status = getBookingStatus(booking);
    return normalizeAppointmentStatus(status) === "IN_ATTESA";
  }).length;
  const completedBookingsCount = hourScopedBookings.filter(
    (booking) => !booking.isCanceled && getBookingStatus(booking) === "COMPLETATO",
  ).length;
  const selectedStatus = selectedBooking
    ? getBookingStatus(selectedBooking)
    : "PRENOTATO";
  const selectedContacts = selectedBooking
    ? getCustomerContactLines(selectedBooking)
    : null;
  const clientControlBooking = clientControlForm.bookingId
    ? initialBookings.find(
        (booking) => booking.id === clientControlForm.bookingId,
      ) || null
    : null;
  const detailPaymentTime = clientControlBooking && verifiedPaymentTime(clientControlBooking);
  const clientControlBookingTeam = getBookingTeam(clientControlBooking);
  const clientControlBookingStatus = clientControlBooking
    ? getBookingStatus(clientControlBooking)
    : null;

  return (
    <div className="relative min-h-screen bg-transparent text-[#1C1C1C]">
      {repubblicaBoard && initialRangeFrom && initialRangeTo ? (
        <AppointmentsLiveRefresh
          key={`${initialRangeFrom}:${initialRangeTo}`}
          revision={appointmentRevision}
          cashier={pcRepubblica}
          acknowledgedRevisions={acknowledgedAgendaRevisions}
          onRosterChange={setBoardRosterRevision}
          from={initialRangeFrom}
          to={initialRangeTo}
          paused={Boolean(clientControlOpen || selectedBookingId || quickNoteBookingId ||
            isFilterModalOpen || isDatePickerOpen || savingStatusIds.size > 0 || savingTeamIds.size > 0 ||
            draggedBoardBookingId || touchDraggedBoardBookingId || draggedBoardWorkerId ||
            boardStatusMenu || signModalOpen || isRefreshing)}
        />
      ) : null}
      <AgendaActivity message={
        clientControlSubmitting ? "Salvataggio scheda…" :
        submittingComment ? "Salvataggio nota…" :
        savingTeamIds.size ? "Aggiornamento personale…" :
        savingStatusIds.size ? "Aggiornamento stato…" :
        clientControlOpen && clientControlLoading ? "Caricamento scheda cliente…" :
        selectedBooking && loadingComments ? "Caricamento note…" :
        isRefreshing ? "Aggiornamento agenda…" : ""
      } />
      {toastNotification.show && (
        <div
          role={toastNotification.type === "error" ? "alert" : "status"}
          aria-live={toastNotification.type === "error" ? "assertive" : "polite"}
          className={`agenda-result fixed right-4 top-4 z-[200] flex max-w-[calc(100vw-2rem)] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-white shadow-[0_14px_35px_rgba(0,0,0,0.22)] animate-in fade-in slide-in-from-top-3 duration-300 sm:right-6 ${
            toastNotification.type === "success"
              ? "border-[#57354a] bg-[#271b24]"
              : "border-red-400 bg-red-800"
          }`}
        >
          <div className="grid size-7 shrink-0 place-items-center rounded-lg bg-white/20">
            {toastNotification.type === "success" ? (
              <Check className="size-4 text-white" strokeWidth={3} />
            ) : (
              <X className="size-4 text-white" strokeWidth={3} />
            )}
          </div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.12em] text-white/90">
              {toastNotification.title}
            </p>
            <p className="text-xs font-bold text-white">
              {toastNotification.message}
            </p>
          </div>
        </div>
      )}

      {clientControlOpen ? (
        <div className="agenda-client fixed inset-0 z-[120] isolate bg-white text-[#171717]">
          <div
            className="duo client-scroll relative z-10 h-dvh w-full overflow-y-auto overscroll-contain"
          >
            {/* Scrollable Content */}
              <div className="client-layout mx-auto w-full max-w-[1480px]">
              {clientControlLoadError && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
                  <span>{clientControlLoadError}</span>
                  {clientControlBooking && <button type="button" className="underline" onClick={() => void openClientControlForBooking(clientControlBooking, undefined, serviceDetailsModalOpen, workerConfirmationContext ?? undefined)}>Riprova</button>}
                </div>
              )}
              {/* Riepilogo ordinato della card appuntamento (Compact Official View) */}
              <section className="agenda-summary overflow-hidden rounded-[22px] border border-[#DDE2E7] bg-white shadow-[0_8px_30px_rgba(15,23,42,0.06)]">
                <div className="client-identity">
                  <div className="client-profile" data-status={clientControlBookingStatus}>
                    <div className="client-avatar" aria-hidden="true">
                      {maskClientPrivacy || !clientControlForm.clientName ? <User className="size-6" /> : getInitials(clientControlForm.clientName)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        
                        {clientControlBookingStatus ? (
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${["INIZIATO", "PAGATO"].includes(clientControlBookingStatus) ? "border-slate-200 bg-slate-100 text-slate-700" : appointmentStatusClasses[clientControlBookingStatus]}`}
                          >
                            {appointmentStatusLabels[clientControlBookingStatus]}
                          </span>
                        ) : null}
                      </div>
                      {detailPaymentTime && <p className="detail-payment">Pagato alle <time dateTime={detailPaymentTime}>{formatTime(detailPaymentTime)}</time></p>}
                      <h3 className="mt-0.5 text-base font-semibold text-[#1F1F1F]">
                        {maskClientPrivacy ? maskClientName(clientControlForm.clientName) : (clientControlForm.clientName || "Cliente non indicata")}
                      </h3>
                      <p className="text-[11px] font-bold text-black/50">
                        {clientControlLastVisitAt
                          ? `Ultima visita: ${formatDate(clientControlLastVisitAt)}`
                          : clientControlHistoryLoaded
                            ? "Prima visita registrata"
                            : clientControlLoadError ? "Storico da caricare" : "Controllo storico visite…"}
                      </p>
                    </div>
                  </div>
                  <div className="client-tools">
                    {Boolean(
                      (clientControlForm.salon || "").toLowerCase().includes("ufficio"),
                    ) ? (
                      <button
                        type="button"
                        onClick={() => setMaskClientPrivacy((prev) => !prev)}
                        className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#DDE2E7] bg-white px-3 text-[11px] font-semibold uppercase tracking-wider text-[#334155] shadow-2xs transition hover:bg-[#F8FAFC]"
                        title={maskClientPrivacy ? "Mostra dati completi cliente" : "Censura dati cliente"}
                      >
                        {maskClientPrivacy ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                        <span>{maskClientPrivacy ? "Rivela dati" : "Censura dati"}</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={closeClientControl}
                      className={`${serviceDetailsStyles.softAction} inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3.5 transition active:scale-95`}
                      aria-label="Torna agli appuntamenti"
                    >
                      <X className="size-4" />
                      <span className="text-[11px] font-semibold uppercase tracking-[0.14em]">Chiudi</span>
                    </button>
                  </div>
                </div>

                <div className="client-facts">
                  <div className="bg-white p-3.5">
                    <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-black/40">
                      <Clock3 className="size-4 text-[#334155]" />
                      Data, ora e sede
                    </p>
                    <p className="mt-3 text-sm font-semibold text-[#1F1F1F]">
                      {clientControlBooking
                        ? formatDate(clientControlBooking.startDate)
                        : "Data non disponibile"}
                    </p>
                    <p className="mt-1 text-sm font-bold text-black/60">
                      {clientControlBooking
                        ? `${formatTime(clientControlBooking.startDate)} – ${formatTime(clientControlBooking.endDate)} · ${formatDuration(clientControlBooking.startDate, clientControlBooking.endDate)}`
                        : "Orario non disponibile"}
                    </p>
                    <p className="mt-2 flex items-center gap-1.5 text-xs font-bold text-[#475569]">
                      <MapPin className="size-3.5" />
                      {clientControlBooking
                        ? getSalonLabel(clientControlBooking.inferredSalon)
                        : clientControlForm.salon}
                    </p>
                  </div>

                  <div className="min-w-0 bg-white p-3 sm:p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-black/40">
                        <User className="size-3.5 text-[#334155]" />
                        Contatti
                      </p>
                      {canCorrectClientIdentity ? <button
                        type="button"
                        disabled={!clientControlHistoryLoaded}
                        onClick={() => setEditingClientIdentity((current) => !current)}
                        aria-expanded={editingClientIdentity}
                        aria-controls="client-control-identity-editor"
                        className="inline-flex min-h-7 items-center gap-1 rounded-md border border-[#DDE2E7] bg-[#F8FAFC] px-2 text-[9px] font-semibold uppercase tracking-wider text-[#334155] transition hover:bg-[#F1F5F9]"
                      >
                        <Pencil className="size-2.5" />
                        {editingClientIdentity ? "Chiudi" : "Correggi"}
                      </button> : null}
                    </div>
                    <p className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] font-bold text-black/55">
                      <Phone className="size-3 shrink-0 text-[#334155]" />
                      <span className="break-all">{maskClientPrivacy ? maskPhone(clientControlForm.phone) : (clientControlForm.phone || "Telefono non disponibile")}</span>
                    </p>
                    <p className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] font-bold text-black/55">
                      <Mail className="size-3 shrink-0 text-[#334155]" />
                      <span className="break-all">{maskClientPrivacy ? maskEmail(clientControlForm.email) : (clientControlForm.email || "Email non disponibile")}</span>
                    </p>
                  </div>

                  {editingClientIdentity && canCorrectClientIdentity ? (
                    <div id="client-control-identity-editor" className="order-last bg-[#F8FAFC] p-3.5 sm:col-span-2 ">
                      <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
                        <div className="grid min-w-0 flex-1 gap-2.5 sm:grid-cols-3">
                          <label className="block min-w-0">
                            <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-black/50">Nome cliente</span>
                            <input
                              value={clientControlForm.clientName}
                              onChange={(event) => updateClientControlIdentity("clientName", event.target.value)}
                              className="mt-1 h-9 w-full rounded-xl border border-[#DDE2E7] bg-white px-3 text-xs font-bold text-[#1F1F1F] outline-none transition focus:border-[#334155]"
                              placeholder="Nome e cognome"
                            />
                          </label>
                          <label className="block min-w-0">
                            <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-black/50">Email</span>
                            <input
                              type="email"
                              value={clientControlForm.email}
                              onChange={(event) => updateClientControlIdentity("email", event.target.value)}
                              className="mt-1 h-9 w-full rounded-xl border border-[#DDE2E7] bg-white px-3 text-xs font-bold text-[#1F1F1F] outline-none transition focus:border-[#334155]"
                              placeholder="email@esempio.com"
                            />
                          </label>
                          <label className="block min-w-0">
                            <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-black/50">Telefono</span>
                            <input
                              type="tel"
                              inputMode="tel"
                              value={clientControlForm.phone}
                              onChange={(event) => updateClientControlIdentity("phone", event.target.value)}
                              className="mt-1 h-9 w-full rounded-xl border border-[#DDE2E7] bg-white px-3 text-xs font-bold text-[#1F1F1F] outline-none transition focus:border-[#334155]"
                              placeholder="Numero di telefono"
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          onClick={saveClientIdentityAndSearchPayment}
                          disabled={loadingTodayOrders || (!clientControlForm.clientName.trim() && !clientControlForm.email.trim() && !clientControlForm.phone.trim())}
                          className={`${serviceDetailsStyles.softAction} inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition disabled:opacity-45`}
                        >
                          {loadingTodayOrders ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
                          Salva e cerca pagamento
                        </button>
                      </div>
                    </div>
                  ) : null}

                  <div className="min-w-0 bg-white p-3 sm:p-3.5">
                    <p className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-black/40">
                      <Sparkles className="size-3.5 text-[#334155]" />
                      Prenotazione
                    </p>
                    <p className="mt-0.5 text-[11px] font-bold text-black/50">
                      {clientControlBooking?.bookingType === "store-no-checkout" ? "Senza checkout online" : clientControlBooking?.bookingType || "Prenotazione regolare"}
                    </p>
                    <p className="mt-1 text-xs font-semibold text-[#334155]">
                      {clientControlBooking
                        ? formatMoney(
                            clientControlBooking.priceAmount,
                            clientControlBooking.priceCurrency,
                          )
                        : clientControlForm.depositPaid
                          ? `€ ${clientControlForm.depositPaid}`
                          : "Prezzo non disponibile"}
                    </p>
                    {clientControlForm.secondShopifyOrder ? (
                      <div className="mt-1 flex items-center gap-1 text-[11px] font-bold text-[#334155]">
                        <ShoppingBag className="size-3 shrink-0" />
                        <span>Saldo #{clientControlForm.secondShopifyOrder}</span>
                      </div>
                    ) : null}
                  </div>

                </div>
              <div className="client-payments" inert={!clientControlHistoryLoaded}>
                <AppointmentPaymentNotice
                  key={clientControlForm.bookingId || "client"}
                  payments={dayClientPayments} verifiedVisit={Boolean(detailPaymentTime)}
                  loading={loadingTodayOrders}
                  selectedOrder={selectedShopifyNoteOrder}
                  disabled={clientControlLoading || !clientControlHistoryLoaded || clientControlSubmitting}
                  onSelect={(payment) => selectShopifyOrderFromList(payment, "second")}
                  onRefresh={() => void fetchTodayShopifyOrders()}
                  onOpen={() => {
                    setShowShopifyOrdersPanel(true);
                    setShowTodayOrdersDropdown(true);
                    void fetchTodayShopifyOrders();
                  }}
                />

                {(selectedShopifyNoteOrder || dayClientPayments.length > 0) && <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <p>{selectedShopifyNoteOrder
                    ? `Alla conferma, nota sull’ordine #${selectedShopifyNoteOrder.replace(/^#/, "")}.`
                    : "Alla conferma, nota su tutti i pagamenti del giorno."}</p>
                  {selectedShopifyNoteOrder ? <button type="button"
                    disabled={clientControlSubmitting || clientControlLoading || !clientControlHistoryLoaded}
                    onClick={() => setSelectedShopifyNoteOrder("")}
                    className="min-h-10 rounded-lg border border-slate-200 px-3 font-semibold hover:bg-slate-50 disabled:opacity-50"
                  >Usa tutti i pagamenti del giorno</button> : null}
                </div>}

                {showShopifyOrdersPanel ? (
                <AppointmentPaymentHistory customer={maskClientPrivacy ? maskClientName(clientControlForm.clientName) : clientControlForm.clientName} onClose={() => { setShowShopifyOrdersPanel(false); setShowTodayOrdersDropdown(false); }}>
                <div id="client-control-shopify-orders" className="space-y-4 p-4 sm:p-6">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#341d2b]" aria-live="polite">
                        {loadingTodayOrders && !clientPaymentOrders.length ? "Ricerca ordini…" : `${clientPaymentOrders.length} ${clientPaymentOrders.length === 1 ? "ordine" : "ordini"}`}
                      </p>
                      <p className="mt-1 text-[13px] leading-snug text-[#695561]">Scegli l’ordine su cui salvare la nota Shopify.</p>
                    </div>
                    <button
                      type="button"
                      disabled={loadingTodayOrders}
                      onClick={() => {
                        setShowTodayOrdersDropdown(true);
                        void fetchTodayShopifyOrders();
                      }}
                      className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-[#fff1f7] px-3 text-[13px] font-semibold text-[#85345c] hover:bg-[#fbe1ed] disabled:opacity-70"
                    >
                      <RefreshCw className={`size-4 ${loadingTodayOrders ? "motion-safe:animate-spin" : ""}`} />
                      Aggiorna
                    </button>
                  </div>
                {showTodayOrdersDropdown && (
                  <div id="client-control-shopify-order-history" aria-busy={loadingTodayOrders}>
                    <div className="space-y-3">
                      {loadingTodayOrders && clientPaymentOrders.length === 0 ? (
                        <div className="flex items-center justify-center gap-2 p-5 text-xs font-bold text-black/45">
                          <Loader2 className="size-4 animate-spin text-[#334155]" />
                          Caricamento pagamenti…
                        </div>
                      ) : clientPaymentOrders.length > 0 ? (
                        clientPaymentOrders.map((order) => {
                          const orderCode = order.orderName.replace(/^#/, "");
                          const isSelected = selectedShopifyNoteOrder.replace(/^#/, "") === orderCode;
                          const isPaid = String(order.financialStatus || "").toLowerCase() === "paid";
                          return (
                            <div
                              key={order.id || order.orderName}
                              className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:p-4 ${
                                isSelected
                                  ? "border-emerald-300 bg-emerald-50 ring-1 ring-emerald-200"
                                  : "border-[#ebdce5] bg-white hover:border-[#de9abb]"
                              }`}
                            >
                              <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${isPaid ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                                {isPaid ? <Check className="size-5 stroke-[3]" /> : <Receipt className="size-5" />}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="break-all text-base font-bold text-[#281b24]">#{orderCode}</span>
                                  <span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${isPaid ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                                    {isPaid ? "Pagato" : "Da verificare"}
                                  </span>
                                </div>
                                <p className="mt-1 break-words text-[13px] leading-snug text-[#685a63]">
                                  {formatOrderDate(order.createdAt) || "Data non disponibile"}
                                  {order.serviceTitle ? ` · ${order.serviceTitle}` : ""}
                                </p>
                              </div>
                              <p className="text-right text-base font-bold tabular-nums tracking-tight text-[#281b24] sm:text-xl">
                                {formatMoney(order.totalPrice)}
                              </p>
                              <button
                                type="button"
                                onClick={() => selectShopifyOrderFromList(order, "second")}
                                aria-pressed={isSelected}
                                aria-label={`${isSelected ? "Selezionato" : "Seleziona"} ordine #${orderCode}`}
                                className={`col-span-full inline-flex min-h-11 items-center justify-center gap-1 rounded-xl px-4 text-sm font-semibold sm:col-span-1 ${
                                  isSelected
                                    ? "bg-emerald-800 text-white"
                                    : "bg-[#f6bed9] text-[#39192b] hover:bg-[#efa9cb]"
                                }`}
                              >
                                {isSelected ? <><Check size={16} /> Selezionato</> : "Seleziona"}
                              </button>
                            </div>
                          );
                        })
                      ) : (
                        <p className="p-5 text-center text-sm font-medium text-[#685a63]">
                          Nessun pagamento trovato per questa cliente.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {showManualShopifyCorrection ? <details className="group rounded-2xl border border-neutral-200 bg-[#FAFAFA]">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-xs font-semibold text-black/55 marker:content-none">
                    <span>Correzione manuale dei codici ordine</span>
                    <ChevronDown className="size-4 text-[#334155] transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="grid grid-cols-1 gap-3.5 border-t border-neutral-200 p-3 sm:grid-cols-2">
                  {/* Codice Ordine Acconto */}
                  <div className="rounded-2xl border border-neutral-200 bg-[#FAFAFA] p-3 shadow-2xs">
                    {(() => {
                      const isDepositLocked = Boolean(
                        (selectedBooking?.bookingStr || (clientControlForm.shopifyOrder && clientControlForm.shopifyOrder.trim() !== "")) &&
                          !isDepositUnlockedManually
                      );
                      return (
                        <>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[10px] font-semibold uppercase text-black/60 tracking-wider">
                              1° Codice Ordine (Acconto Booking)
                            </span>
                            {Boolean(selectedBooking?.bookingStr || clientControlForm.shopifyOrder) && (
                              <button
                                type="button"
                                onClick={() => setIsDepositUnlockedManually((prev) => !prev)}
                                className={`inline-flex items-center gap-1 text-[9px] font-semibold uppercase px-2 py-0.5 rounded-md border transition cursor-pointer hover:scale-105 active:scale-95 ${
                                  isDepositLocked
                                    ? "text-[#334155] bg-[#F8FAFC] border-[#DDE2E7]"
                                    : "text-emerald-700 bg-emerald-50 border-emerald-300 shadow-2xs"
                                }`}
                                title={isDepositLocked ? "Clicca per sbloccare e modificare il codice acconto" : "Clicca per ribloccare"}
                              >
                                {isDepositLocked ? "🔒 Bloccato" : "🔓 Sbloccato (Clicca per bloccare)"}
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            value={clientControlForm.shopifyOrder}
                            readOnly={isDepositLocked}
                            onChange={(event) => {
                              if (isDepositLocked) return;
                              setClientControlForm((prev) => ({
                                ...prev,
                                shopifyOrder: event.target.value,
                              }));
                            }}
                            className={`h-11 w-full rounded-xl border px-3.5 text-xs font-semibold outline-none transition shadow-2xs ${
                              isDepositLocked
                                ? "border-[#DDE2E7] bg-[#F8FAFC] text-black/70 cursor-not-allowed"
                                : "border-emerald-300 bg-white text-black/90 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                            }`}
                            placeholder="N° Acconto (es. 22831)"
                          />
                          {suggestedAccontoOrder && (
                            <button
                              type="button"
                              onClick={() => selectShopifyOrderFromList(suggestedAccontoOrder, "first")}
                              className="mt-2 flex w-full items-center justify-between rounded-xl border border-[#DDE2E7] bg-[#F8FAFC] px-3 py-1.5 text-[11px] font-semibold text-[#334155] hover:bg-[#F1F5F9] transition active:scale-95 shadow-2xs"
                              title="Clicca per inserire il codice dell'acconto booking"
                            >
                              <span className="flex items-center gap-1">
                                <Sparkles className="size-3.5 text-[#334155]" />
                                <span>Suggerito Acconto: #{suggestedAccontoOrder.orderName.replace(/^#/, "")}</span>
                              </span>
                              <span className="font-extrabold text-xs">€{suggestedAccontoOrder.totalPrice.toFixed(2)}</span>
                            </button>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  {/* Codice Ordine Finale (Pagamento Totale) */}
                  <div className="rounded-2xl border border-[#334155]/40 bg-white p-3 shadow-2xs ring-2 ring-[#334155]/10">
                    {(() => {
                      const isSecondLocked = Boolean(
                        secondOrderDetails &&
                        (clientControlForm.secondShopifyOrder && clientControlForm.secondShopifyOrder.trim() !== "") &&
                          !isSecondUnlockedManually
                      );
                      return (
                        <>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[10px] font-semibold uppercase text-[#334155] tracking-wider flex items-center gap-1">
                              ⭐ 2° Codice Ordine (Pagamento Totale Finale)
                            </span>
                            {Boolean(clientControlForm.secondShopifyOrder) ? (
                              <button
                                type="button"
                                onClick={() => setIsSecondUnlockedManually((prev) => !prev)}
                                className={`inline-flex items-center gap-1 text-[9px] font-semibold uppercase px-2 py-0.5 rounded-md border transition cursor-pointer hover:scale-105 active:scale-95 ${
                                  isSecondLocked
                                    ? "text-[#334155] bg-[#F8FAFC] border-[#DDE2E7]"
                                    : "text-emerald-700 bg-emerald-50 border-emerald-300 shadow-2xs"
                                }`}
                                title={isSecondLocked ? "Clicca per sbloccare e modificare il codice saldo" : "Clicca per ribloccare"}
                              >
                                {isSecondLocked ? "🔒 Bloccato" : "🔓 Sbloccato (Clicca per bloccare)"}
                              </button>
                            ) : (
                              <span className="text-[9px] font-extrabold text-[#334155] uppercase">
                                {finalPaymentOptional ? "Non richiesto per questo servizio" : "Obbligatorio"}
                              </span>
                            )}
                          </div>
                          <input
                            type="text"
                            value={clientControlForm.secondShopifyOrder || ""}
                            readOnly={isSecondLocked}
                            onChange={(event) => {
                              if (isSecondLocked) return;
                              setManualPaymentMethod(null);
                              setSecondOrderDetails(null);
                              setClientControlForm((prev) => ({
                                ...prev,
                                secondShopifyOrder: event.target.value,
                              }));
                            }}
                            onFocus={() => {
                              setShowTodayOrdersDropdown(true);
                              if (!showTodayOrdersDropdown) void fetchTodayShopifyOrders();
                            }}
                            className={`h-11 w-full rounded-xl border px-3.5 text-xs font-semibold outline-none transition shadow-2xs ${
                              isSecondLocked
                                ? "border-[#DDE2E7] bg-[#F8FAFC] text-black/70 cursor-not-allowed"
                                : "border-[#334155]/50 bg-white text-[#1F1F1F] focus:border-[#334155] focus:ring-2 focus:ring-[#334155]/30"
                            }`}
                            placeholder={finalPaymentOptional ? "Non richiesto per questo servizio" : "N° Ordine Finale Salone (es. 25344)"}
                          />
                          {secondShopifyLookupLoading ? (
                            <p className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-[#334155]">Verifica pagamento Shopify in corso...</p>
                          ) : null}
                          {suggestedSaldoOrder && (
                            <button
                              type="button"
                              onClick={() => selectShopifyOrderFromList(suggestedSaldoOrder, "second")}
                              className="mt-2 flex w-full items-center justify-between rounded-xl border border-[#334155] bg-[#F8FAFC] px-3 py-1.5 text-[11px] font-semibold text-[#334155] hover:bg-[#F1F5F9] transition active:scale-95 shadow-2xs"
                              title="Clicca per inserire il codice del saldo finale salone"
                            >
                              <span className="flex items-center gap-1">
                                <Sparkles className="size-3.5 text-[#334155]" />
                                <span>Suggerito Saldo: #{suggestedSaldoOrder.orderName.replace(/^#/, "")}</span>
                              </span>
                              <span className="font-extrabold text-xs">€{suggestedSaldoOrder.totalPrice.toFixed(2)}</span>
                            </button>
                          )}
                          {secondOrderDetails ? (
                            <>
                              <div className={`mt-2 rounded-xl border px-3 py-2 text-[10px] font-semibold uppercase tracking-wide ${
                                String(secondOrderDetails.financialStatus || "").toLowerCase() === "paid" &&
                                (secondOrderDetails.paymentMethod !== "DA_VERIFICARE" || manualPaymentMethod)
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                  : "border-amber-200 bg-amber-50 text-amber-800"
                              }`}>
                                {String(secondOrderDetails.financialStatus || "").toLowerCase() === "paid"
                                  ? manualPaymentMethod
                                    ? `Metodo dichiarato · ${manualPaymentMethod === "CARTA" ? "Carta" : manualPaymentMethod === "SHOPIFY" ? "Shopify" : "Contanti"}`
                                    : `Pagamento verificato · ${secondOrderDetails.paymentMethod === "MISTO" ? "Misto" : secondOrderDetails.paymentMethod === "CASHMATIC" ? "Contanti" : secondOrderDetails.paymentMethod === "CONTANTI" ? "Contanti" : secondOrderDetails.paymentMethod === "CARTA" ? "Carta" : "Metodo da verificare"}`
                                  : `Ordine non pagato · ${secondOrderDetails.financialStatus || "stato assente"}`}
                                {secondOrderDetails.paymentGateways?.length ? (
                                  <span className="ml-1 opacity-60">({secondOrderDetails.paymentGateways.join(", ")})</span>
                                ) : null}
                                {secondOrderDetails.paymentReference ? (
                                  <span className="mt-1 block normal-case tracking-normal opacity-60">ID pagamento: {secondOrderDetails.paymentReference}</span>
                                ) : null}
                              </div>

                              {String(secondOrderDetails.financialStatus || "").toLowerCase() === "paid" &&
                              !["CARTA", "CASHMATIC", "CONTANTI", "MISTO"].includes(String(secondOrderDetails.paymentMethod || "")) &&
                              !manualPaymentMethod ? (
                                <div className="mt-3 rounded-2xl border-2 border-[#334155] bg-[#F8FAFC] p-4 shadow-sm">
                                  <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#334155]">
                                    Metodo di pagamento obbligatorio
                                  </p>
                                  <p className="mt-1 text-sm font-semibold text-[#171717]">
                                    Come ha pagato la cliente?
                                  </p>
                                  <div className="mt-3 grid grid-cols-3 gap-2">
                                    {([
                                      { value: "CARTA" as const, label: "Carta", icon: CreditCard },
                                      { value: "SHOPIFY" as const, label: "Shopify", icon: ShoppingBag },
                                      { value: "CONTANTI" as const, label: "Contanti", icon: Coins },
                                    ]).map((option) => {
                                      const Icon = option.icon;
                                      return (
                                        <button
                                          key={option.value}
                                          type="button"
                                          onClick={() => setManualPaymentMethod(option.value)}
                                          className="flex min-h-20 flex-col items-center justify-center gap-2 rounded-xl border border-black/10 bg-white px-2 py-3 text-center text-[11px] font-semibold text-[#171717] transition hover:border-[#334155] hover:bg-[#F1F5F9] active:scale-[0.98]"
                                        >
                                          <Icon className="size-5 text-[#334155]" />
                                          <span>{option.label}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              ) : null}
                            </>
                          ) : null}
                        </>
                      );
                    })()}
                  </div>
                  </div>
                </details> : null}

                </div>
                </AppointmentPaymentHistory>
                ) : null}
              </div>

              </section>



              <div inert={!clientControlHistoryLoaded} className="client-work">
              <div className="visit-scroll">
              <div className="client-bar">
              <div className="duo-title">
                <span>Appuntamento</span>
                <h2>{clientControlForm.serviceTitle || "Servizio"}</h2>
              </div>
              {/* Collaboratrice */}
              <div className="client-team">
                <div className="relative block">
                  <button type="button" className="client-team-toggle"
                    onClick={() => setIsStaffDropdownOpen(prev => !prev)}
                    aria-expanded={isStaffDropdownOpen}>
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="flex shrink-0 -space-x-2">
                        {clientControlEmployeeOptions
                          .filter((employee) => clientControlForm.staffIds.includes(employee.id))
                          .slice(0, 3)
                          .map((employee) => (
                            <span
                              key={employee.id}
                              className="client-team-avatar"
                            >
                              {employee.photoUrl ? (
                                <img
                                  src={resolveDrivePhotoUrl(employee.photoUrl)}
                                  alt={employee.name}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                getInitials(employee.name) || "?"
                              )}
                            </span>
                          ))}
                        {!clientControlForm.staffIds.length ? (
                          <span className="grid size-11 place-items-center rounded-full bg-[#F8FAFC] text-[#334155]">
                            <User className="size-5" />
                          </span>
                        ) : null}
                      </span>
                      <span className="min-w-0">
                        <span className="client-bar-label">Operatore{clientControlForm.staffIds.length > 1 ? ` · ${clientControlForm.staffIds.length}` : ""}</span>
                        <strong className="block truncate text-sm">
                          {clientControlEmployeeOptions.filter(employee => clientControlForm.staffIds.includes(employee.id)).map(employee => employee.name).join(", ") || "Seleziona personale"}
                        </strong>
                      </span>
                    </span>
                    {savingTeamIds.has(clientControlForm.bookingId ?? "") ? (
                      <Loader2 className="size-5 shrink-0 animate-spin text-[#334155]" />
                    ) : (
                      <ChevronDown className={`size-5 shrink-0 text-[#334155] transition-transform ${isStaffDropdownOpen ? "rotate-180" : ""}`} />
                    )}
                  </button>

                  {/* Dropdown Popover */}
                  {isStaffDropdownOpen ? (
                    <div className="mt-2 border-t border-[#eadde4] bg-white pt-3">
                      <p className="px-3 pb-2 pt-1 text-xs font-semibold text-slate-600">Personale · {clientControlForm.salon}</p>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        {!filteredClientControlEmployees.length ? <p className="px-3 py-4 text-sm text-slate-500">Nessun collaboratore disponibile per questa sede.</p> : null}
                        {filteredClientControlEmployees.map((employee) => {
                          const selected = clientControlForm.staffIds.includes(employee.id);
                          return (
                            <button
                              key={employee.id}
                              type="button"
                              disabled={savingTeamIds.has(clientControlForm.bookingId ?? "")}
                              onClick={() => void toggleClientControlStaff(employee.id)}
                              className={[
                                "flex min-h-14 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition disabled:pointer-events-none disabled:opacity-55",
                                selected
                                  ? "bg-[#F1F5F9] text-[#334155] ring-1 ring-[#DDE2E7]"
                                  : "text-black/75 hover:bg-[#F8FAFC]",
                              ].join(" ")}
                            >
                              <span className="flex min-w-0 items-center gap-3">
                                <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-full border-2 border-white bg-[#E5E7EB] text-xs font-semibold text-[#334155] shadow-sm">
                                  {employee.photoUrl ? (
                                    <img
                                      src={resolveDrivePhotoUrl(employee.photoUrl)}
                                      alt={employee.name}
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    getInitials(employee.name) || "?"
                                  )}
                                </span>
                                <span className="min-w-0">
                                  <span className="block truncate text-xs font-semibold">{employee.name}</span>
                                  <span className="mt-0.5 block truncate text-[9px] font-bold uppercase tracking-wider text-black/40">
                                    {employee.locationName || "Personale"}
                                  </span>
                                </span>
                              </span>
                              <span
                                className={`grid size-6 shrink-0 place-items-center rounded-full border ${
                                  selected
                                    ? "border-[#334155] bg-[#334155] text-white"
                                    : "border-black/20 bg-white"
                                }`}
                              >
                                {selected && <Check className="size-3.5" strokeWidth={3} />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      <div
                        aria-live="polite"
                        className="mt-2 flex items-center gap-2 rounded-xl border border-[#DDE2E7] bg-[#F8FAFC] px-3 py-2 text-[10px] font-bold text-black/50"
                      >
                        {savingTeamIds.has(clientControlForm.bookingId ?? "") ? (
                          <>
                            <Loader2 className="size-3.5 animate-spin text-[#334155]" />
                            Salvataggio della collaboratrice…
                          </>
                        ) : (
                          <>
                            <Check className="size-3.5 text-emerald-600" />
                            Ogni modifica viene salvata automaticamente
                          </>
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

              </div>

              {/* Details for 1° Ordine (Acconto) if available */}
              {showManualShopifyCorrection && showShopifyOrdersPanel && selectedOrderDetails && (
                <div className="rounded-[24px] border border-[#DDE2E7] bg-gradient-to-r from-[#F8FAFC] to-[#F1F5F9] p-4 sm:p-5 shadow-2xs space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="rounded-xl bg-[#334155] px-3 py-1 text-xs font-semibold text-white uppercase tracking-wider shadow-2xs">
                        {selectedOrderDetails.orderName}
                      </span>
                      <span className="text-xs font-semibold text-[#1F1F1F]">
                        {selectedOrderDetails.clientName}
                      </span>
                    </div>
                    <a
                      href={getShopifyAdminOrderUrl(selectedOrderDetails.orderName, selectedOrderDetails.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#DDE2E7] px-4 py-1.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] shadow-2xs transition active:scale-95"
                    >
                      <span>Vedi su Shopify</span>
                      <ExternalLink className="size-3.5" />
                    </a>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs pt-1 border-t border-[#DDE2E7]/60">
                    <div>
                      <span className="text-black/50 text-[10px] font-bold block">DATA ORDINE</span>
                      <span className="font-extrabold text-[#1F1F1F] block text-xs">{formatOrderDate(selectedOrderDetails.createdAt) || "N/A"}</span>
                    </div>
                    <div>
                      <span className="text-black/50 text-[10px] font-bold block">SERVIZIO ACCONTO</span>
                      <span className="font-extrabold text-[#1F1F1F] block text-xs truncate max-w-[140px]">{selectedOrderDetails.serviceTitle || "Acconto Booking"}</span>
                    </div>
                    <div>
                      <span className="text-black/50 text-[10px] font-bold block">IMPORTO</span>
                      <span className="text-[#334155] font-semibold block text-xs">€{selectedOrderDetails.totalPrice.toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Details for 2° Ordine (Saldo Finale) if available */}
              {showManualShopifyCorrection && showShopifyOrdersPanel && secondOrderDetails && (
                <div className="rounded-[24px] border border-[#334155] bg-gradient-to-r from-[#F1F5F9] to-[#F8FAFC] p-4 sm:p-5 shadow-sm space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="rounded-xl bg-[#334155] px-3 py-1 text-xs font-semibold text-white uppercase tracking-wider shadow-2xs flex items-center gap-1">
                        ⭐ {secondOrderDetails.orderName} (Saldo Totale)
                      </span>
                      <span className="text-xs font-semibold text-[#1F1F1F]">
                        {secondOrderDetails.clientName}
                      </span>
                    </div>
                    <a
                      href={getShopifyAdminOrderUrl(secondOrderDetails.orderName, secondOrderDetails.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#334155]/40 px-4 py-1.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] shadow-2xs transition active:scale-95"
                    >
                      <span>Vedi su Shopify</span>
                      <ExternalLink className="size-3.5" />
                    </a>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs pt-1 border-t border-[#334155]/30">
                    <div>
                      <span className="text-black/50 text-[10px] font-bold block">DATA ORDINE</span>
                      <span className="font-extrabold text-[#1F1F1F] block text-xs">{formatOrderDate(secondOrderDetails.createdAt) || "N/A"}</span>
                    </div>
                    <div>
                      <span className="text-black/50 text-[10px] font-bold block">SERVIZIO SALONE</span>
                      <span className="font-extrabold text-[#1F1F1F] block text-xs truncate max-w-[140px]">{secondOrderDetails.serviceTitle || "Servizio Salone"}</span>
                    </div>
                    <div>
                      <span className="text-black/50 text-[10px] font-bold block">PAGATO IN SALONE</span>
                      <span className="text-[#334155] font-semibold block text-xs">€{secondOrderDetails.totalPrice.toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Sezione Dettagli del Servizio direttamente integrata nella schermata principale */}
              <section aria-labelledby="service-details-heading" className={serviceDetailsStyles.section}>
                <WorkerServiceSections
                  writerName={isPC ? effectivePcWorkerName : currentUser?.name}
                  saveStatus={<span role="status" className={`inline-flex items-center gap-1 text-xs font-semibold ${clientControlMessage?.type === "error" ? "text-red-700" : "text-neutral-600"}`}>
                    <Cloud className="size-4" />
                    {clientControlSubmitting ? "Salvo…" : clientControlMessage?.type === "error" ? "Da verificare" : draftStatus}
                  </span>}
                  teamShown
                  canDeleteNote={!isPC && canDeleteServiceNote(currentUser?.role)}
                  key={clientControlForm.bookingId}
                  serviceDate={initialBookings.find(booking => booking.id === clientControlForm.bookingId)?.startDate}
                  officeNote={String(paradiseNotes[clientControlForm.bookingId || ""] || initialBookings.find(booking => booking.id === clientControlForm.bookingId)?.paradiseNote || "")}
                  onEditOfficeNote={clientControlBooking && !clientControlBooking.noteLocked && (canManageParadiseNotes || clientControlBooking.noteSharing) ? () => openQuickNote(clientControlBooking) : undefined}
                  workers={clientControlEmployeeOptions}
                  sections={reconcileWorkerServices(clientControlForm.workerServices || [], orderedServiceStaff(clientControlForm.staffIds, clientControlForm.primaryStaffId))}
                  disabled={clientControlSubmitting || clientControlLoading || !clientControlHistoryLoaded || savingTeamIds.has(clientControlForm.bookingId ?? "")}
                  onChange={sections => setClientControlForm(current => ({ ...current,
                    workerServices: [...(current.workerServices || []).filter(section => !current.staffIds.includes(section.staffId)), ...sections],
                    primaryStaffId: sections[0]?.staffId,
                    customNoteText: combinedWorkerServiceNote(sections, clientControlEmployeeOptions, clientControlBooking?.startDate),
                    notes: sections.some(section => section.services.length || section.details.length),
                  }))}
                />

                {clientControlMessage && (
                  <p role={clientControlMessage.type === "error" ? "alert" : "status"} className={`mx-4 mb-3 rounded-xl px-4 py-3 text-sm font-semibold ${clientControlMessage.type === "error" ? "bg-red-50 text-red-800" : "bg-pink-50 text-pink-900"}`}>
                    {clientControlMessage.text}
                  </p>
                )}
              </section>
              </div>
                <footer className="client-actions">
                  <button type="button" onClick={closeClientControl} aria-label="Torna indietro">
                    <ChevronLeft size={18} /><span>Indietro</span>
                  </button>
                  <button type="button" onClick={() => void submitClientControlForm(undefined, true)}
                    disabled={clientControlSubmitting || clientControlLoading || !clientControlHistoryLoaded}>
                    <Save size={16} />
                    {clientControlLastSave === "draft" ? "Bozza salvata" : "Salva bozza"}
                  </button>
                  <button type="button" data-agenda-confirm onClick={() => void submitClientControlForm()}
                    disabled={clientControlSubmitting || clientControlLoading || !clientControlHistoryLoaded}
                    aria-label="Conferma controllo">
                    <Check size={17} />
                    {clientControlLastSave === "confirmed" ? "Salvato" : "Conferma"}
                  </button>
                </footer>

              </div>
              </div>
          </div>
        </div>
      ) : null}
      {clientControlOpen && workerConfirmationOpen && clientControlHistoryLoaded ? <AppointmentWorkerConfirmation
        key={clientControlForm.bookingId}
        name={confirmationSelf ? appointmentStaffDisplayName(confirmationSelf.name, confirmationSelf.id).split(" ")[0] : ""}
        self={confirmationSelf}
        workers={confirmationWorkers.map(employee => ({ ...employee, status: confirmationAttendance.find(worker => worker.id === employee.id)?.status }))}
        canChooseOfficeStaff={officeStaffAccess.allowed}
        officeWorkers={officeStaffAccess.workers}
        workersLoading={confirmationAttendanceLoading}
        workersError={confirmationAttendanceError}
        clientName={maskClientPrivacy ? maskClientName(clientControlForm.clientName) : clientControlForm.clientName}
        onAssign={confirmServiceWorker}
        onClose={closeClientControl}
      /> : null}
      {pcGenModalOpen && (
        <div role="dialog" aria-modal="true" aria-labelledby="pc-registration-title" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white border border-[#E8D8CF] rounded-[32px] max-w-md w-full p-8 shadow-2xl relative space-y-6">

            <button
              aria-label="Chiudi registrazione PC"
              onClick={() => setPcGenModalOpen(false)}
              className="absolute right-6 top-6 p-2 rounded-full hover:bg-neutral-100 transition text-neutral-400 hover:text-neutral-800"
            >
              <X size={18} />
            </button>

            <div className="space-y-1.5 text-center">
              <h2 id="pc-registration-title" className="text-xl font-serif font-light tracking-wide uppercase text-neutral-900">
                Registra PC
              </h2>
              <p className="text-xs text-neutral-500 max-w-xs mx-auto">
                Genera un link monouso per configurare un PC di cassa o reception.
              </p>
            </div>

            {generatedLink ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold text-center">
                  Link per {genAccessMode === "reception" ? "Reception" : "Lavoratori"} creato. Copialo e aprilo sul PC da autorizzare.
                </div>

                <div className="space-y-2">
                  <input
                    ref={generatedPcLinkField}
                    aria-label="Link di attivazione PC"
                    type="text"
                    readOnly
                    value={generatedLink}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    className="w-full text-xs bg-neutral-50 border border-neutral-200 rounded-xl p-3 text-neutral-700 outline-none font-mono"
                  />

                  <button
                    type="button"
                    onClick={async () => {
                      let success = false;
                      if (navigator.clipboard && window.isSecureContext) {
                        try {
                          await navigator.clipboard.writeText(generatedLink);
                          success = true;
                        } catch (err) {
                          console.error("Clipboard API failed, using fallback:", err);
                        }
                      }
                      if (!success) {
                        const textArea = document.createElement("textarea");
                        textArea.value = generatedLink;
                        textArea.style.top = "0";
                        textArea.style.left = "0";
                        textArea.style.position = "fixed";
                        document.body.appendChild(textArea);
                        textArea.focus();
                        textArea.select();
                        try {
                          success = document.execCommand("copy");
                        } catch (err) {
                          console.error("Fallback copy failed:", err);
                        }
                        document.body.removeChild(textArea);
                      }
                      if (success) {
                        setCopiedLink(true);
                        setTimeout(() => setCopiedLink(false), 2000);
                      } else {
                        generatedPcLinkField.current?.focus();
                        generatedPcLinkField.current?.select();
                        setGenError("Copia manualmente il link selezionato e aprilo sul PC da autorizzare.");
                      }
                    }}
                    className="w-full py-3.5 rounded-full bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-black uppercase tracking-wider transition"
                  >
                    {copiedLink ? "Copiato!" : "Copia Link"}
                  </button>
                  <p role="status" className="empty:hidden text-xs text-neutral-600">{genError}</p>
                </div>
              </div>
            ) : (
              <form onSubmit={handleGeneratePcLink} className="space-y-4">
                {genError && (
                  <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold">
                    {genError}
                  </div>
                )}

                <div className="space-y-1">
                  <label htmlFor="pc-link-salon" className="text-[10px] font-black uppercase tracking-wider text-neutral-400">
                    Sede Salone
                  </label>
                  <select
                    id="pc-link-salon"
                    value={genSedeId}
                    onChange={(e) => {
                      const locationId = e.target.value;
                      setGenSedeId(locationId);
                      if (appointmentSalonSlugFromName(locations.find(({ id }) => id === locationId)?.name) !== "repubblica") setGenAccessMode("worker");
                    }}
                    required
                    className="w-full h-12 rounded-xl border border-[#E8D8CF] bg-white px-3 text-sm font-bold text-[#4E382C] outline-none"
                  >
                    <option value="">Seleziona sede</option>
                    {pcLinkLocations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="pc-link-purpose" className="text-xs font-semibold text-neutral-700">Utilizzo del PC</label>
                  <select
                    id="pc-link-purpose"
                    value={genAccessMode}
                    onChange={(event) => setGenAccessMode(event.target.value as "worker" | "reception")}
                    className="h-12 w-full rounded-xl border border-[#E8D8CF] bg-white px-3 text-sm font-bold text-[#4E382C] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9f3f5b]"
                  >
                    <option value="worker">Lavoratori · PIN personale</option>
                    <option value="reception" disabled={appointmentSalonSlugFromName(locations.find(({ id }) => id === genSedeId)?.name) !== "repubblica"}>Reception · PIN una volta al giorno</option>
                  </select>
                  <p className="text-xs text-neutral-600">Reception è disponibile solo per Repubblica.</p>
                </div>

                <div className="space-y-1">
                  <label htmlFor="pc-link-name" className="text-[10px] font-black uppercase tracking-wider text-neutral-400">
                    Nome Dispositivo PC
                  </label>
                  <input
                    id="pc-link-name"
                    type="text"
                    required
                    value={genPcName}
                    onChange={(e) => setGenPcName(e.target.value)}
                    placeholder="Es: Cassa Repubblica"
                    className="w-full h-12 rounded-xl border border-[#E8D8CF] bg-white px-3 text-sm font-bold text-[#4E382C] outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={generatingLink || !genSedeId || !genPcName.trim()}
                  className="w-full py-3.5 rounded-full bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-black uppercase tracking-wider transition disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {generatingLink && <Loader2 className="size-4 animate-spin" />}
                  <span>{generatingLink ? "Generazione..." : "Genera Link Monouso"}</span>
                </button>
              </form>
            )}

            {!generatedLink && (
              <button
                type="button"
                onClick={() => setPcGenModalOpen(false)}
                className="w-full py-3 rounded-full border border-neutral-200 hover:border-neutral-400 text-neutral-500 hover:text-neutral-900 text-xs font-black uppercase tracking-wider transition"
              >
                Chiudi
              </button>
            )}

          </div>
        </div>
      )}
      <div className={`appointments-workspace w-full ${repubblicaBoard ? "repubblica-agenda" : ""}`}>
        {repubblicaBoard && <AgendaBrand />}
        <main className={repubblicaBoard
          ? "relative min-h-[calc(100dvh-4rem)] min-w-0 space-y-3 bg-transparent px-3 pt-3 sm:space-y-4 sm:px-5 sm:pt-4 lg:px-6"
          : "relative min-h-[calc(100dvh-4rem)] min-w-0 space-y-3 overflow-hidden rounded-[22px] border border-[#E7D9E0] bg-[#F6EEF2] p-1.5 sm:space-y-5 sm:rounded-[30px] sm:p-3 lg:p-4"
        }>
          {repubblicaBoard ? (
            <RepubblicaAgendaToolbar
              title={pageTitle}
              salonLabel={salon === "tutti" ? "Tutte le sedi" : salonOptions.find(option => option.value === salon)?.label}
              visitCount={visibleVisitCount}
              dateLabel={agendaDateHeading.charAt(0).toUpperCase()+agendaDateHeading.slice(1)}
              legend={layoutMode === "board" ? (<div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-[#6D6067]" aria-label="Legenda agenda">
                <span className="inline-flex items-center gap-2"><Blend size={15} aria-hidden="true" /> In contemporanea</span>
                <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="h-3.5 w-5 rounded-full border border-[#CCD9D1] bg-[#EBF1ED]" /> Etichetta · Stato</span>
                <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="grid size-4 place-items-center rounded-full border border-[#AE3741] font-bold text-[#AE3741]">!</span> Non presentato</span>
                <span className="inline-flex items-center gap-2"><span aria-hidden="true" className={`h-3.5 w-5 rounded-full border ${canceledStyles.status}`} /> Annullato</span>
              </div>
) : null}
              pager={!normalizedSearch && layoutMode === "board" && filterStatus !== "ANNULLATO" && showWorkerNavigation && workerRange.last - workerRange.first + 1 < workerCount ? (<div className="agenda-pager" role="group" aria-label="Scorri collaboratori">
                    <button type="button" disabled={workerRange.first <= 1} aria-label="Collaboratori precedenti" onClick={() => scrollAppointmentBoard("left")}>
                      <ChevronLeft className="size-5" />
                    </button>
                    <span aria-live="polite" aria-atomic="true">
                      {workerRange.first}{workerRange.last > workerRange.first ? "–" + workerRange.last : ""} di {workerCount}
                    </span>
                    <button type="button" disabled={workerRange.last >= workerCount} aria-label="Collaboratori successivi" onClick={() => scrollAppointmentBoard("right")}>
                      <ChevronRight className="size-5" />
                    </button>
                  </div>
) : null}
              dateFrom={dateFilter.from}
              dateTo={dateFilter.to}
              view={view}
              layoutMode={layoutMode}
              dateOpen={isDatePickerOpen}
              onDateOpenChange={setIsDatePickerOpen}
              onDateRangeChange={(from, to) => {
                const date = isAppointmentDateKey(from) && dateFromLocalKey(from);
                if (!date || !isAppointmentDateKey(to) || from > to) return;
                setIsDatePickerOpen(false);
                navigateToAppointmentRange(view, date, { from, to });
              }}
              onArchiveMonth={isPC ? undefined : (month) => {
                const day = `${month}-01`;
                const date = isAppointmentDateKey(day) && dateFromLocalKey(day);
                if (!date) return;
                setIsDatePickerOpen(false);
                navigateToAppointmentRange("month", date, { scopeAll: true });
              }}
              onPrevious={() => changeAgendaDate(-1)}
              onNext={() => changeAgendaDate(1)}
              onToday={() => openAgendaPeriod("day", dateFromLocalKey(appointmentDateKey()) ?? new Date())}
              onViewChange={(nextView) => openAgendaPeriod(nextView, anchorDate)}
              onLayoutChange={setLayoutMode}
              isRefreshing={isRefreshing}
              onRefresh={() => {
                setBoardStaffRetry((attempt) => attempt + 1);
                navigateToAppointmentRange(view, anchorDate, {
                  from: dateFilter.from,
                  to: dateFilter.to,
                  scopeAll: dateFilter.mode === "all",
                  forceRefresh: true,
                });
              }}
              searchOpen={searchPanelOpen}
              onSearchToggle={() => {
                setSearchPanelOpen(!searchPanelOpen);
                setIsDatePickerOpen(false);
                if (searchPanelOpen) setSearchTerm("");
                else requestAnimationFrame(() => document.getElementById("appointments-client-search")?.focus());
              }}
              showCashierClock={isRepubblicaCashier}
              operatorAction={isPC && pcActiveWorker ? { name: pcActiveWorker.name, onChange: () => { void handlePcLogout(); } } : undefined}
              searchField={searchPanelOpen ? <AppointmentInstantSearch value={searchTerm} onSearchChange={setSearchTerm} plain /> : null}
              workerValue={filterStaff}
              workerOptions={agendaWorkerOptions}
              onWorkerChange={setFilterStaff}
              statusValue={filterStatus}
              statusOptions={[...(isRepubblicaCashier ? cashierAgendaStatusOptions : agendaStatusOptions),{value:"DA_COMPLETARE",label:"Da completare"}]}
              pendingControl={layoutMode==="board" && !normalizedSearch ? <button className="pending-filter" type="button" aria-pressed={filterStatus==="DA_COMPLETARE"}
                title="Visite concluse senza nota o con pagamento da verificare" onClick={()=>{setShowCanceled(false);setFilterStatus(filterStatus==="DA_COMPLETARE"?"all":"DA_COMPLETARE")}}>
                Da completare <span>{pendingCount}</span></button> : null}
              onStatusChange={(value) => {
                setFilterStatus(value);
                setShowCanceled(value === "ANNULLATO");
              }}
              waitingFilter={isRepubblicaCashier ? {
                count: cashierWaitingCount,
                active: filterStatus === "IN_ATTESA",
                toggle: () => {
                  setFilterStatus(filterStatus === "IN_ATTESA" ? "all" : "IN_ATTESA");
                  setShowCanceled(false);
                },
              } : undefined}
              canReset={Boolean(activeAdvancedFilterCount || filterHour || searchTerm || (!isPC && salon !== agendaDefaultSalon))}
              onReset={() => {
                setFilterStaff("all");
                setFilterPayment("all");
                setFilterStatus("all");
                setShowCanceled(false);
                setFilterHour("");
                setSearchTerm("");
                if (!isPC && salon !== agendaDefaultSalon) updateSalonFilter(agendaDefaultSalon);
              }}
              hours={agendaHourOptions}
              totalHoursCount={totalAgendaHourCount}
              hourValue={filterHour}
              onHourChange={setFilterHour}
              onAdvancedOpenChange={setIsFilterModalOpen}
              onGeneratePcLink={!isPC && currentUser?.role && pcLinkManagerRoles.has(currentUser.role) ? openPcLinkDialog : undefined}
              advancedFilters={
                <>
                  {!isPC && navigationBasePath === "/appointments" ? <label className="grid gap-1 text-xs font-semibold text-[#6D6067]">
                    Salone
                    <select value={salon} onChange={(event) => updateSalonFilter(event.target.value as SalonFilter)} className="min-h-11 rounded-[10px] border border-[#DAD6D3] bg-white px-3 text-sm font-semibold text-[#2B2429]">
                      {salonOptions.filter((option) => !legacyCorsoOnRepubblica || option.value !== "buenos-aires").map((option) => <option key={option.value} value={option.value}>{option.value === "tutti" ? "Tutti i saloni" : option.label}</option>)}
                    </select>
                  </label> : null}
                  <label className="grid gap-1 text-xs font-semibold text-[#6D6067]">
                    Pagamento
                    <select value={filterPayment} onChange={(event) => setFilterPayment(event.target.value)} className="min-h-11 rounded-[10px] border border-[#DAD6D3] bg-white px-3 text-sm font-semibold text-[#2B2429]">
                      <option value="all">Tutti i pagamenti</option>
                      <option value="pagato">Pagato interamente</option>
                      <option value="acconto">Acconto</option>
                      <option value="prenotato">Da pagare</option>
                    </select>
                  </label>
                </>
              }
            />
          ) : (
          <section className={`relative overflow-visible rounded-[22px] border border-[#E7D9E0] bg-[#FBF7F9] p-3 shadow-[0_10px_30px_rgba(66,39,51,0.06)] sm:rounded-[28px] sm:p-4 ${isDatePickerOpen ? "z-40" : "z-10"}`}>
            <div>
              <div>
                <div className="flex flex-wrap items-start justify-between gap-2 sm:gap-4">
                  <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-[14px] border border-white bg-[linear-gradient(145deg,#FFD5E9,#F3E9FF)] text-[#B83D7F] shadow-[0_8px_20px_rgba(185,61,127,0.14)] sm:size-12 sm:rounded-[18px]">
                      <CalendarCheck className="size-5 sm:size-6" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5">
                        <h1 className="text-2xl font-black tracking-[-0.04em] text-[#171717] sm:text-2xl">
                          {pageTitle}
                        </h1>
                        <span className="rounded-full border border-[#F0C4D7] bg-[#FFF2F8] px-2 py-0.5 text-[10px] font-black tabular-nums text-[#A93469] sm:px-3 sm:py-1 sm:text-xs">
                          {activeBookingsCount} attivi
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-[11px] font-semibold text-black/48">
                        {pageSubtitle}
                      </p>
                    </div>
                    {isPC && pcActiveWorker ? (
                      <button
                        type="button"
                        onClick={() => { void handlePcLogout(); }}
                        className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-emerald-800 transition hover:bg-emerald-100"
                        title="Cambia profilo"
                      >
                        <span className="size-2 rounded-full bg-emerald-500" />
                        <span>{pcActiveWorker.name}</span>
                        <span className="text-emerald-700/70">Cambia</span>
                      </button>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    aria-expanded={searchPanelOpen}
                    aria-controls="appointments-search-panel"
                    onClick={() => {
                      setSearchPanelOpen(current => !current);
                      setIsDatePickerOpen(false);
                      setIsFilterModalOpen(false);
                      if (!searchPanelOpen) requestAnimationFrame(() => document.getElementById("appointments-client-search")?.focus());
                    }}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#E4B8CD] bg-white px-4 text-sm font-bold text-[#9E3262] transition hover:bg-[#FFF0F7]"
                  >
                    {searchPanelOpen ? <X className="size-4" /> : <Search className="size-4" />}
                    {searchPanelOpen ? "Chiudi ricerca" : "Cerca"}
                    {searchTerm.trim() || activeAdvancedFilterCount > 0 || salon !== "tutti" ? <span className="size-2 rounded-full bg-[#A93469]" aria-label="Filtri attivi" /> : null}
                  </button>

                  <div className="inline-flex rounded-xl border border-[#E7D9E0] bg-[#F1E8ED] p-1 shadow-inner" role="group" aria-label="Vista appuntamenti">
                    <button
                      type="button"
                      onClick={() => setLayoutMode("board")}
                      className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-[10px] font-black uppercase tracking-wider transition sm:px-4 ${
                        layoutMode === "board" ? "bg-white text-[#9E3262] shadow-sm" : "text-black/45 hover:text-black/70"
                      }`}
                    >
                      <LayoutGrid className="size-4" /> Board
                    </button>
                    <button
                      type="button"
                      onClick={() => setLayoutMode("table")}
                      className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-[10px] font-black uppercase tracking-wider transition sm:px-4 ${
                        layoutMode === "table" ? "bg-white text-[#9E3262] shadow-sm" : "text-black/45 hover:text-black/70"
                      }`}
                    >
                      <List className="size-4" /> Tabella
                    </button>
                  </div>

                  {!isPC && currentUser?.role && pcLinkManagerRoles.has(currentUser.role) && (
                    <button
                      type="button"
                      onClick={openPcLinkDialog}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8D8CF] bg-white px-3 py-2 text-[10px] font-black uppercase tracking-wider text-[#4E382C] transition shadow-2xs hover:bg-[#FFF7F3] hover:shadow-xs sm:gap-2 sm:px-4 sm:py-2.5 sm:text-xs"
                    >
                      <Sparkles size={13} className="text-[#A56A42]" />
                      <span>Genera link di attivazione</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <p className="mt-2 text-xs text-[#775565]">
              {dateFilterLabel} · {salon === "tutti" ? "Tutti i saloni" : salonOptions.find(option => option.value === salon)?.label}
              {searchTerm.trim() ? ` · Ricerca: ${searchTerm.trim()}` : ""}
              {filterStatus !== "all" ? ` · ${filterStatus === "ANNULLATO" ? "Annullato" : appointmentStatusOptions.find(option => option.value === filterStatus)?.label || filterStatus}` : ""}
              {filterStaff !== "all" ? ` · ${filterStaff}` : ""}
              {filterPayment !== "all" ? ` · ${filterPayment}` : ""}
              {filterHour ? ` · ${filterHour}:00–${filterHour}:59` : ""}
            </p>
            <div id="appointments-search-panel" hidden={!searchPanelOpen}>
            <div className="mt-4 overflow-x-auto rounded-[16px] border border-[#E7D9E0] bg-[#F1E8ED] p-1 sm:mt-7 sm:rounded-[20px] sm:p-1.5">
              <div className="flex min-w-max gap-1">
                {[
                  {
                    value: "all",
                    label: "Tutti",
                    count: hourScopedBookings.length,
                  },
                  {
                    value: "PRENOTATO",
                    label: "Confermato",
                    count: confirmedBookingsCount,
                  },
                  {
                    value: "NON_PRESENTATO",
                    label: "Non presentato",
                    count: noShowBookingsCount,
                  },
                  {
                    value: "RIPROGRAMMATO",
                    label: "Riprogrammato",
                    count: hourScopedBookings.filter(b=>!b.isCanceled&&getBookingStatus(b)==="RIPROGRAMMATO").length,
                  },
                  {
                    value: "ANNULLATO",
                    label: "Annullato",
                    count: canceledBookingsCount,
                  },
                  {
                    value: "ARRIVATA",
                    label: "Arrivata",
                    count: arrivedBookingsCount,
                  },
                  {
                    value: "COMPLETATO",
                    label: "Completate",
                    count: completedBookingsCount,
                  },
                ].map((tab) => {
                  const isDangerTab = tab.value === "NON_PRESENTATO" || tab.value === "ANNULLATO";
                  const isActive = filterStatus === tab.value;

                  return (
                    <button
                      key={tab.value}
                      type="button"
                      onClick={() => {
                        const isCanceledTab = tab.value === "ANNULLATO";
                        const isAlreadyActive = filterStatus === tab.value;
                        const nextValue = isAlreadyActive && tab.value !== "all" ? "all" : tab.value;
                        setShowCanceled(nextValue === "ANNULLATO" && isCanceledTab);
                        setFilterStatus(nextValue);
                      }}
                      aria-pressed={isActive}
                      className={[
                        "inline-flex min-h-9 items-center gap-1.5 rounded-[13px] border px-3 py-2 text-[11px] font-black transition sm:min-h-11 sm:gap-2.5 sm:rounded-[15px] sm:px-4 sm:py-3 sm:text-xs",
                        isDangerTab
                          ? isActive
                            ? "border-red-600 bg-red-600 text-white shadow-[0_6px_18px_rgba(220,38,38,0.24)]"
                            : "border-red-200 bg-red-50 text-red-700 hover:border-red-300 hover:bg-red-100"
                          : isActive
                            ? "border-white bg-white text-[#9E3262] shadow-[0_6px_18px_rgba(89,45,65,0.10)]"
                            : "border-transparent text-black/55 hover:bg-white/70 hover:text-black/75",
                      ].join(" ")}
                    >
                      {tab.label}
                      <span
                        className={[
                          "min-w-6 rounded-full px-2 py-0.5 text-center text-[10px]",
                          isDangerTab
                            ? isActive
                              ? "bg-white/20 text-white"
                              : "bg-red-200 text-red-800"
                            : "bg-[#F5D5E4] text-[#8D2E59]",
                        ].join(" ")}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-3 grid items-stretch gap-2 sm:mt-5 sm:gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_100px_130px]">
              <AppointmentInstantSearch value={searchTerm} onSearchChange={setSearchTerm} />
              <div className="relative h-11 sm:h-[52px]">
                <button
                  type="button"
                  onClick={() => setIsDatePickerOpen((current) => !current)}
                  className="flex h-11 w-full items-center justify-between rounded-[14px] border border-white bg-white/90 px-4 text-xs font-bold text-black shadow-[0_6px_18px_rgba(81,43,60,0.06)] transition hover:border-[#D86B9B] sm:h-[52px] sm:rounded-[17px] sm:text-sm"
                >
                  <span className="inline-flex min-w-0 items-center gap-2">
                    <CalendarDays className="size-4 shrink-0 text-[#A56A42]" />
                    <span className="truncate">{dateFilterLabel}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 rotate-90" />
                </button>
                {isDatePickerOpen ? (
                  <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 min-w-[260px] rounded-2xl border border-black/10 bg-white/95 p-3 shadow-[0_20px_60px_rgba(45,25,35,0.22)] backdrop-blur-xl">
                    <div className="grid gap-2">
                      {[
                        {
                          label: "Archivio del mese",
                          mode: "all" as AppointmentDateFilterMode,
                          from: dateFilter.from,
                          to: dateFilter.to,
                        },
                        {
                          label: "Oggi",
                          mode: "today" as AppointmentDateFilterMode,
                          from: localDateKey(new Date()),
                          to: localDateKey(new Date()),
                        },
                        {
                          label: "Domani",
                          mode: "tomorrow" as AppointmentDateFilterMode,
                          from: localDateKey(addDays(new Date(), 1)),
                          to: localDateKey(addDays(new Date(), 1)),
                        },
                      ].map((option) => (
                        <button
                          key={option.mode}
                          type="button"
                          onClick={() => {
                            const nextFilter = {
                              mode: option.mode,
                              from: option.from,
                              to: option.to,
                            };
                            setDateFilter(nextFilter);
                            setIsDatePickerOpen(false);
                            navigateToAppointmentRange(view, anchorDate, {
                              from: option.from,
                              to: option.to,
                              scopeAll: option.mode === "all",
                            });
                          }}
                          className={[
                            "rounded-xl px-3 py-2 text-left text-sm font-black transition",
                            dateFilter.mode === option.mode
                              ? "bg-[#FFF1F6] text-[#B9476D]"
                              : "text-[#4E382C] hover:bg-[#FFF7F3]",
                          ].join(" ")}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                    <label className="mt-3 grid gap-2 text-xs font-semibold text-[#4E382C]">
                      Cerca in un mese dello storico
                      <input
                        type="month"
                        aria-label="Mese dello storico appuntamenti"
                        value={dateFilter.from.slice(0, 7)}
                        className="w-full rounded-xl border border-black/10 bg-white px-3 py-2"
                        onChange={(event) => {
                          if (!/^\d{4}-\d{2}$/.test(event.target.value)) return;
                          const monthStart = dateFromLocalKey(`${event.target.value}-01`);
                          if (!monthStart) return;
                          setIsDatePickerOpen(false);
                          navigateToAppointmentRange("month", monthStart, { scopeAll: true });
                        }}
                      />
                      <span className="font-normal">Lo storico viene consultato un mese alla volta.</span>
                    </label>
                    <div className="mt-3 grid gap-2 border-t border-[#E8D8CF] pt-3">
                      <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#8D5E49]">
                        Da giorno a giorno
                      </p>
                      <input
                        type="date"
                        value={dateFilter.from}
                        onChange={(event) =>
                          setDateFilter((current) => ({
                            ...current,
                            mode: "custom",
                            from: event.target.value,
                          }))
                        }
                        className="h-11 rounded-xl border border-[#E8D8CF] bg-white px-3 text-sm font-bold text-[#4E382C] outline-none"
                      />
                      <input
                        type="date"
                        value={dateFilter.to}
                        onChange={(event) =>
                          setDateFilter((current) => ({
                            ...current,
                            mode: "custom",
                            to: event.target.value,
                          }))
                        }
                        className="h-11 rounded-xl border border-[#E8D8CF] bg-white px-3 text-sm font-bold text-[#4E382C] outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setIsDatePickerOpen(false);
                          navigateToAppointmentRange(view, anchorDate, {
                            from: dateFilter.from,
                            to: dateFilter.to,
                          });
                        }}
                        className="h-11 rounded-xl bg-[#1F1F1F] px-4 text-sm font-black text-white"
                      >
                        Applica periodo
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
              {!isPC && <select
                value={salon}
                onChange={(event) =>
                  updateSalonFilter(event.target.value as SalonFilter)
                }
                className="h-11 rounded-[14px] border border-white bg-white/90 px-4 text-xs font-bold text-black shadow-[0_6px_18px_rgba(81,43,60,0.06)] outline-none focus:border-[#D86B9B] focus:ring-4 focus:ring-[#F7D9E7] sm:h-[52px] sm:rounded-[17px] sm:text-sm"
              >
                {salonOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.value === "tutti" ? "Tutti i saloni" : option.label}
                  </option>
                ))}
              </select>}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsFilterModalOpen((current) => !current)}
                  className={`flex h-11 w-full items-center justify-center gap-2 rounded-[14px] border px-4 text-xs font-black transition sm:h-[52px] sm:rounded-[17px] sm:text-sm ${
                    activeAdvancedFilterCount > 0
                      ? "border-[#D86B9B] bg-[#FFF0F7] text-[#A93469]"
                      : "border-white bg-white/90 text-black shadow-[0_8px_24px_rgba(81,43,60,0.07)] hover:border-[#D86B9B]"
                  }`}
                >
                  <MoreVertical className={`size-4 rotate-90 ${activeAdvancedFilterCount > 0 ? "text-[#B9476D]" : "text-[#A56A42]"}`} />
                  <span>Filtri</span>
                  {activeAdvancedFilterCount > 0 ? (
                    <span className="grid size-5 place-items-center rounded-full bg-[#B9476D] text-[10px] font-black text-white">
                      {activeAdvancedFilterCount}
                    </span>
                  ) : null}
                </button>

                {isFilterModalOpen ? (
                  <div className="absolute right-0 top-14 z-40 w-80 rounded-2xl border border-[#E8D8CF] bg-white p-5 shadow-2xl space-y-4">
                    <div className="flex items-center justify-between border-b border-[#E8D8CF] pb-3">
                      <h4 className="font-serif text-lg font-bold text-[#1F1F1F]">
                        Filtri avanzati
                      </h4>
                      <button
                        type="button"
                        onClick={() => setIsFilterModalOpen(false)}
                        className="rounded-lg p-1 text-[#8D5E49] hover:bg-[#FFF7F3]"
                      >
                        <X className="size-4" />
                      </button>
                    </div>

                    <div>
                      <label className="block text-xs font-black uppercase tracking-wider text-[#8D5E49] mb-1.5">
                        Collaboratrice / Staff
                      </label>
                      <select
                        value={filterStaff}
                        onChange={(event) => setFilterStaff(event.target.value)}
                        className="h-10 w-full rounded-xl border border-[#E8D8CF] bg-white px-3 text-xs font-bold text-[#4E382C] outline-none"
                      >
                        <option value="all">Tutte le collaboratrici</option>
                        {availableStaffList.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-black uppercase tracking-wider text-[#8D5E49] mb-1.5">
                        Stato Pagamento
                      </label>
                      <select
                        value={filterPayment}
                        onChange={(event) => setFilterPayment(event.target.value)}
                        className="h-10 w-full rounded-xl border border-[#E8D8CF] bg-white px-3 text-xs font-bold text-[#4E382C] outline-none"
                      >
                        <option value="all">Tutti i pagamenti</option>
                        <option value="pagato">Pagato interamente</option>
                        <option value="acconto">Acconto / Pre-pagamento</option>
                        <option value="prenotato">Da pagare / In salone</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-black uppercase tracking-wider text-[#8D5E49] mb-1.5">
                        Stato Appuntamento
                      </label>
                      <select
                        value={filterStatus}
                        onChange={(event) => setFilterStatus(event.target.value)}
                        className="h-10 w-full rounded-xl border border-[#E8D8CF] bg-white px-3 text-xs font-bold text-[#4E382C] outline-none"
                      >
                        <option value="all">Tutti gli stati</option>
                        {appointmentStatusOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center justify-between border-t border-[#E8D8CF] pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setFilterStaff("all");
                          setFilterPayment("all");
                          setFilterStatus("all");
                          setFilterHour("");
                        }}
                        className="text-xs font-bold text-red-600 hover:underline"
                      >
                        Azzera filtri
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsFilterModalOpen(false)}
                        className="rounded-xl bg-[#1F1F1F] px-4 py-2 text-xs font-black text-white hover:bg-black"
                      >
                        Applica
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => {
                  navigateToAppointmentRange(view, anchorDate, {
                    from: dateFilter.from,
                    to: dateFilter.to,
                    scopeAll: dateFilter.mode === "all",
                    forceRefresh: true,
                  });
                }}
                className="flex h-11 items-center justify-center gap-2 rounded-[14px] border border-[#1C1820] bg-[#1C1820] px-5 text-xs font-black text-white shadow-[0_8px_20px_rgba(28,24,32,0.18)] transition hover:-translate-y-0.5 hover:bg-[#A93469] disabled:opacity-50 sm:h-[52px] sm:rounded-[17px]"
              >
                <RefreshCw className={`size-4 text-[#FFD8E9] ${isRefreshing ? "animate-spin" : ""}`} />
                <span>{isRefreshing ? "Sincronizzo..." : "Sincronizza"}</span>
              </button>
              <CowlendarSyncButton key={dateFilter.from + dateFilter.to} from={dateFilter.from} to={dateFilter.to} disabled={isRefreshing} />
            </div>
            </div>
          </section>

          )}

          {isArrivalOnly ? (
            <p className="rounded-xl border border-[#EBD58B] bg-[#FFF9E5] px-3 py-2 text-xs font-medium text-[#6B4810]">
              Puoi segnare gli arrivi. Per le altre operazioni, timbra l’entrata{isPC ? " e accedi di nuovo" : ""}.
            </p>
          ) : null}

          {normalizedSearch && (!repubblicaBoard || filterStatus !== "ANNULLATO" || agendaBookings.length > 0) ? (
            <section
              className="overflow-hidden rounded-[20px] border border-[#E2D5DB] bg-white shadow-[0_14px_36px_rgba(66,39,51,0.07)] sm:rounded-[28px]"
              aria-live="polite"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E9DCE2] bg-[#FFF8FB] px-4 py-4 sm:px-6">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.18em] text-[#A93469]">Risultato immediato</p>
                  <h2 className="mt-1 text-lg font-black text-[#211A1E]">
                    {filteredBookings.length === 1
                      ? "1 appuntamento trovato"
                      : `${filteredBookings.length} appuntamenti trovati`}
                  </h2>
                </div>
                <span className="rounded-full border border-[#F0C4D7] bg-white px-3 py-1.5 text-[10px] font-black text-[#9E3262]">
                  Ricerca: {searchTerm.trim()}
                </span>
              </div>

              {agendaBookings.length ? (
                <div className="grid gap-2 p-3 sm:grid-cols-2 sm:p-4 xl:grid-cols-3">
                  {appointmentVisits(agendaBookings).slice(0, 30).map(visit => <div key={visit[0].id} className={visit.length > 1 ? "rounded-2xl border-2 border-[#C979A0] bg-[#FFF5FA] p-2 sm:col-span-2" : ""}>
                    {visit.length > 1 && <header className="px-2 py-3"><h3 className="font-bold text-[#352a33]">{visit[0].customerName}</h3><p className="text-sm text-[#97335d]">Unica visita · {visit.length} servizi · {formatDate(visit[0].startDate)}</p></header>}
                    <div className={visit.length > 1 ? "grid gap-2 sm:grid-cols-2" : ""}>
                    {visit.map((booking) => {
                    const status = getBookingStatus(booking);
                    const selectableStatus =
                      status === "ARRIVATO_IN_RITARDO"
                        ? "IN_ATTESA"
                        : status === "PAGATO"
                          ? "PRENOTATO"
                          : status;
                    const officeNote = paradiseNotes[booking.id] || booking.paradiseNote || "";
                    const notePreviews = getBookingNotePreviews(
                      booking,
                      officeNote,
                      status === "COMPLETATO",
                      visitShopifyNotes[booking.id],
                    );
                    return (
                      <article
                        key={`instant-${booking.id}`}
                        className="rounded-2xl border border-[#E8DCE2] bg-white p-4 text-left shadow-sm transition hover:border-[#D86B9B] hover:shadow-md"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-base font-black text-[#211A1E]">{renderGlowUp([booking])}{booking.customerName}</p>
                            <p className="mt-1 text-xs font-bold tabular-nums text-[#6F5662]">
                              {formatDate(booking.startDate)} · {formatTime(booking.startDate)}–{formatTime(booking.endDate)}
                            </p>
                          </div>
                          <span className={`shrink-0 rounded-full border px-2 py-1 text-[8px] font-black uppercase ${booking.isCanceled ? "border-red-200 bg-red-50 text-red-700" : appointmentStatusClasses[status]}`}>
                            {booking.isCanceled ? "Annullato" : appointmentStatusLabels[status]}
                          </span>
                        </div>
                        <p className="mt-3 line-clamp-2 text-xs font-bold uppercase leading-relaxed text-[#493C43]">{booking.serviceTitle}</p>
                        {renderArrivalTiming(booking)}
                        <div className="mt-2 flex flex-wrap gap-2 text-[10px] font-bold text-[#806774]">
                          <span>{getSalonLabel(booking.inferredSalon)}</span>
                          {booking.bookingStr ? <span>Ordine {formatOrderCode(booking.bookingStr)}</span> : null}
                          {booking.customerPhone ? <span>{booking.customerPhone}</span> : null}
                        </div>
                        <AppointmentNotePreviews notes={notePreviews} expandable />
                        <div className="mt-4 flex flex-col gap-3 border-t border-[#F0E5EA] pt-3 sm:flex-row sm:items-end sm:justify-between">
                          <label className="min-w-0 flex-1">
                            <span className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.15em] text-[#806774]">
                              Stato cliente
                            </span>
                            <span className="relative block">
                              <select
                                aria-label={`Cambia stato di ${booking.customerName}`}
                                value={selectableStatus}
                                disabled={booking.isCanceled || savingStatusIds.has(booking.id) || (isArrivalOnly && !canSetStatus(booking, "IN_ATTESA"))}
                                onChange={(event) =>
                                  handleStatusChange(
                                    booking.id,
                                    event.target.value as AppointmentStatusValue,
                                  )
                                }
                                className={`h-11 w-full appearance-none rounded-xl border px-3 pr-10 text-xs font-black outline-none transition focus:ring-4 focus:ring-[#F7D9E7] disabled:cursor-not-allowed disabled:opacity-60 ${
                                  booking.isCanceled
                                    ? "border-red-100 bg-red-50 text-red-700"
                                    : appointmentStatusClasses[status]
                                }`}
                              >
                                {booking.isCanceled ? (
                                  <option value={selectableStatus}>Annullato</option>
                                ) : (
                                  statusOptionsForSelect(booking, selectableStatus).map((option) => (
                                    <option key={option.value} value={option.value} disabled={!canSetStatus(booking, option.value)}>
                                      {option.label}
                                    </option>
                                  ))
                                )}
                              </select>
                              {savingStatusIds.has(booking.id) ? (
                                <Loader2
                                  aria-hidden="true"
                                  className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin"
                                />
                              ) : (
                                <ChevronDown
                                  aria-hidden="true"
                                  className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2"
                                />
                              )}
                            </span>
                          </label>
                          {!isArrivalOnly ? <button
                            type="button"
                            onClick={() => void openClientControlForBooking(booking)}
                            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#211A1E] px-4 text-xs font-black text-white transition hover:bg-[#A93469] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#F7D9E7]"
                          >
                            Apri scheda
                            <ChevronRight aria-hidden="true" className="size-4" />
                          </button> : null}
                        </div>
                      </article>
                    );
                  })}</div></div>)}
                </div>
              ) : canceledAgendaBookings.length ? null : (
                <div className="p-8 text-center">
                  <Search className="mx-auto size-7 text-[#CFA8BA]" />
                  <p className="mt-3 text-sm font-black text-[#33252C]">Nessun appuntamento trovato</p>
                  <p className="mt-1 text-xs font-semibold text-black/45">Prova con nome, telefono, email o numero ordine.</p>
                </div>
              )}

              {agendaBookings.length > 30 ? (
                <p className="border-t border-[#EEE2E8] px-5 py-3 text-center text-[10px] font-bold text-black/45">
                  Mostro i primi 30 risultati. Aggiungi qualche lettera per restringere la ricerca.
                </p>
              ) : null}
            </section>
          ) : null}

          {!normalizedSearch && layoutMode === "board" && (!repubblicaBoard || filterStatus !== "ANNULLATO") ? (
            <section className={repubblicaBoard ? "min-w-0 bg-transparent" : "overflow-hidden rounded-[24px] border border-[#E7DDE2] bg-white shadow-[0_16px_45px_rgba(72,45,58,0.08)]"}>
              <div className={repubblicaBoard ? "hidden" : "flex flex-wrap items-center justify-between gap-4 border-b border-[#EEE4E9] bg-[linear-gradient(110deg,#FFF7FB_0%,#FFFFFF_56%,#F8F5FA_100%)] px-4 py-5 sm:px-6"}>
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.2em] text-[#7D8590]">Appuntamenti · {boardSalonName}</p>
                  <div>
                    <h2 className="mt-1 text-xl font-black tracking-[-0.03em] text-[#261C22]">Agenda dello staff</h2>
                    <p className="mt-1 text-[11px] font-semibold text-[#76656E]">Ogni colonna mostra la giornata di una lavoratrice. Gli annullati restano sempre in fondo.</p>
                    <p className="mt-1 text-[10px] font-bold text-[#9E3262] lg:hidden">Un dito premuto: cambia stato · Due dita: sposta</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {hiddenEmptyBoardWorkerCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowEmptyBoardWorkers((current) => !current)}
                      className="inline-flex min-h-10 items-center rounded-lg border border-[#DFE2E7] bg-white px-3 text-[10px] font-black text-[#505F79] transition hover:border-[#9E3262] hover:text-[#9E3262]"
                    >
                      {showEmptyBoardWorkers
                        ? "Nascondi personale non in turno"
                        : `Mostra personale non in turno (${hiddenEmptyBoardWorkerCount})`}
                    </button>
                  ) : null}
                  <div className="hidden items-center -space-x-2 xl:flex">
                    {visibleAppointmentBoardColumns.filter((column) => column.id !== "unassigned").slice(0, 5).map((column) => (
                      <span key={column.id} className="rounded-full border-2 border-white bg-white">
                        <Avatar name={column.name} photoUrl={column.photoUrl} size="size-7" />
                      </span>
                    ))}
                    {visibleAppointmentBoardColumns.filter((column) => column.id !== "unassigned").length > 5 ? (
                      <span className="grid size-7 place-items-center rounded-full border-2 border-white bg-[#E9ECF2] text-[9px] font-black text-[#505F79]">
                        +{visibleAppointmentBoardColumns.filter((column) => column.id !== "unassigned").length - 5}
                      </span>
                    ) : null}
                  </div>
                  <div className="hidden items-center gap-2 sm:flex" aria-label="Riepilogo appuntamenti">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#CFE8D7] bg-[#EDF8F1] px-3 py-1.5 text-[10px] font-black text-[#237A45]">
                      <span className="size-1.5 rounded-full bg-[#36A866]" /> {boardActiveBookingCount} attivi
                    </span>
                    {boardCanceledBookingCount > 0 ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F2CED2] bg-[#FFF1F2] px-3 py-1.5 text-[10px] font-black text-[#B83B49]">
                        <span className="size-1.5 rounded-full bg-[#E05A67]" /> {boardCanceledBookingCount} annullati
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1" role="group" aria-label="Scorri la board">
                    <button
                      type="button"
                      onClick={() => scrollAppointmentBoard("left")}
                      className="grid size-10 place-items-center rounded-lg border border-[#DFE2E7] bg-white text-[#42526E] transition hover:border-[#9E3262] hover:text-[#9E3262]"
                      aria-label="Scorri a sinistra"
                    >
                      <ChevronLeft className="size-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollAppointmentBoard("right")}
                      className="grid size-10 place-items-center rounded-lg border border-[#DFE2E7] bg-white text-[#42526E] transition hover:border-[#9E3262] hover:text-[#9E3262]"
                      aria-label="Scorri a destra"
                    >
                      <ChevronRight className="size-5" />
                    </button>
                  </div>
                </div>
              </div>

              {boardStaffError && visibleAppointmentBoardColumns.length > 0 ? (
                <div role="status" className="flex items-center justify-between gap-3 border-b border-[#EEE4E9] px-4 py-3 text-xs font-semibold text-[#76656E]">
                  <span>{boardStaffError}</span>
                  <button type="button" className="shrink-0 underline" onClick={() => setBoardStaffRetry((attempt) => attempt + 1)}>Riprova</button>
                </div>
              ) : null}
              {boardStaffLoading ? (
                <div
                  role="status"
                  aria-busy="true"
                  className={`appointments-board-scroll overflow-hidden ${repubblicaBoard ? "agenda-track pb-4" : "bg-[#FBFAFB] p-3 sm:p-5"}`}
                >
                  <span className="sr-only">Carico il personale del {boardSalonName}…</span>
                  <div aria-hidden="true" className={repubblicaBoard ? "agenda-flow" : "flex min-h-[520px] min-w-max items-stretch gap-4"}>
                    {[0, 1, 2].map((column) => (
                      <div
                        key={column}
                        className={`appointments-board-column flex shrink-0 flex-col border p-3 ${repubblicaBoard ? "min-w-0 rounded-[19px] border-[#E7DFE2] bg-white/60" : "w-[294px] rounded-[22px] border-[#E2E4E8] bg-[#F5F6F8]"}`}
                      >
                        <div className="appointments-board-worker mb-3 rounded-2xl bg-white px-3 py-3">
                          <div className="flex items-center gap-3">
                            <span className="size-10 shrink-0 rounded-full bg-black/[0.06] dark:bg-white/10" />
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="h-3 w-28 rounded bg-black/[0.06] dark:bg-white/10" />
                              <div className="h-2.5 w-20 rounded bg-black/[0.04] dark:bg-white/[0.06]" />
                            </div>
                          </div>
                          <div className="mt-3 h-2.5 w-24 rounded bg-black/[0.04] dark:bg-white/[0.06]" />
                        </div>
                        {[0, 1].map((card) => (
                          <div key={card} className="appointments-board-card mb-2.5 space-y-3 rounded-2xl border border-black/5 bg-white p-3.5">
                            <div className="h-3 w-16 rounded bg-black/[0.06] dark:bg-white/10" />
                            <div className="h-3.5 w-36 rounded bg-black/[0.06] dark:bg-white/10" />
                            <div className="h-2.5 w-28 rounded bg-black/[0.04] dark:bg-white/[0.06]" />
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              ) : visibleAppointmentBoardColumns.length ? (
                <div
                  ref={boardScrollContainerRef}
                  onPointerDownCapture={beginPan}
                  onPointerMoveCapture={movePan}
                  onPointerUpCapture={endPan}
                  onPointerCancelCapture={endPan}
                  onLostPointerCapture={endPan}
                  className={`appointments-board-scroll ${repubblicaBoard ? "agenda-track pb-4" : "overflow-x-auto scroll-smooth bg-[#FBFAFB] p-3 sm:p-5"}`}
                  tabIndex={0}
                  aria-label="Colonne degli appuntamenti"
                >
                  <div style={repubblicaBoard ? {"--workers":workerCount} as React.CSSProperties : undefined} className={repubblicaBoard ? "agenda-flow" : "flex min-h-[520px] min-w-max items-stretch gap-4"}>
                    {visibleAppointmentBoardColumns.map((column) => (
                      <article
                        key={column.id}
                        data-board-worker-id={column.id}
                        onDragOver={(event) => {
                          if (draggedBoardWorkerId && column.id !== "unassigned" && draggedBoardWorkerId !== column.id) {
                            event.preventDefault();
                            event.dataTransfer.dropEffect = "move";
                            const bounds = event.currentTarget.getBoundingClientRect();
                            setBoardWorkerDropTarget({
                              id: column.id,
                              position: event.clientX >= bounds.left + bounds.width / 2 ? "after" : "before",
                            });
                            return;
                          }
                          if (column.id === "unassigned" || !draggedBoardBookingId) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = "move";
                          setBoardDropTargetId(column.id);
                        }}
                        onDragLeave={(event) => {
                          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                          setBoardDropTargetId((current) => current === column.id ? null : current);
                          setBoardWorkerDropTarget((current) => current?.id === column.id ? null : current);
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          if (draggedBoardWorkerId && boardWorkerDropTarget?.id === column.id) {
                            reorderBoardWorker(draggedBoardWorkerId, column.id, boardWorkerDropTarget.position);
                            setDraggedBoardWorkerId(null);
                            setBoardWorkerDropTarget(null);
                            return;
                          }
                          const bookingId = event.dataTransfer.getData("text/plain") || draggedBoardBookingId || "";
                          setBoardDropTargetId(null);
                          setDraggedBoardBookingId(null);
                          if (column.id !== "unassigned") void moveBoardBooking(bookingId, column.id);
                        }}
                        className={`appointments-board-column flex shrink-0 flex-col border p-3 transition ${repubblicaBoard ? "min-w-0 rounded-[19px]" : "w-[294px] rounded-[22px]"} ${
                          boardDropTargetId === column.id
                            ? "border-[#7CB5F5] bg-[#EDF6FF] ring-2 ring-[#4C9AFF] ring-offset-2"
                            : boardWorkerDropTarget?.id === column.id
                              ? boardWorkerDropTarget.position === "before"
                                ? "border-[#DDE1E7] bg-[#F5F6F8] shadow-[-5px_0_0_#4C9AFF]"
                                : "border-[#DDE1E7] bg-[#F5F6F8] shadow-[5px_0_0_#4C9AFF]"
                              : repubblicaBoard ? "border-[#E7DFE2] bg-white/60" : "border-[#E2E4E8] bg-[#F5F6F8] shadow-[0_6px_18px_rgba(35,43,54,0.05)]"
                        }`}
                      >
                        <header
                          draggable={column.id !== "unassigned"}
                          onDragStart={(event) => {
                            if (column.id === "unassigned") return;
                            event.stopPropagation();
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData("application/x-paradise-worker", column.id);
                            setDraggedBoardWorkerId(column.id);
                            setDraggedBoardBookingId(null);
                          }}
                          onDragEnd={() => {
                            setDraggedBoardWorkerId(null);
                            setBoardWorkerDropTarget(null);
                          }}
                          className={`appointments-board-worker mb-3 rounded-2xl border border-white bg-white px-3 py-3 shadow-sm ${repubblicaBoard ? "repubblica-worker-heading" : ""} ${column.id !== "unassigned" ? "cursor-grab active:cursor-grabbing" : ""}`}
                          title={column.id !== "unassigned" ? "Tieni premuto e trascina per riordinare" : undefined}
                        >
                          <div className="flex items-center gap-2.5">
                            <Avatar name={column.name} photoUrl={column.photoUrl} size="size-10" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <p className={`truncate text-[#25202A] ${repubblicaBoard ? "text-sm font-semibold" : "text-[13px] font-black"}`} title={column.name}>{column.name}</p>
                              </div>
                              <p data-worker-attendance={column.status || "off"} className={`mt-1 inline-flex items-center gap-1.5 ${repubblicaBoard ? "repubblica-worker-attendance rounded-full px-2 py-0.5 text-[11px] font-semibold" : "text-[8px] font-black uppercase tracking-wider"} ${column.status === "BREAK" ? "text-amber-600" : column.status === "IN" ? "text-emerald-600" : "text-slate-500"}`}>
                                <span className={`size-1.5 rounded-full ${column.status === "BREAK" ? "bg-amber-500" : column.status === "IN" ? "bg-emerald-500" : "bg-slate-400"}`} />
                                {column.id === "unassigned"
                                  ? (repubblicaBoard ? "Senza colonna staff" : "Da assegnare")
                                  : column.alwaysActive
                                    ? "Sempre disponibile"
                                  : column.status === "BREAK"
                                    ? "In pausa"
                                    : column.status === "IN"
                                      ? "Attivo"
                                      : column.clockedInAt
                                        ? "Turno terminato"
                                        : "Non timbrato"}
                              </p>
                              {column.id !== "unassigned" && (column.status === "BREAK" || column.status === "IN") && (column.status === "BREAK" ? column.breakStartedAt : column.clockedInAt) ? (
                                <p className="mt-0.5 text-[10px] font-medium tabular-nums text-[#6B778C]">
                                  Tempo trascorso <LivePcWorkerTimer startedAt={(column.status === "BREAK" ? column.breakStartedAt : column.clockedInAt) as string} />
                                </p>
                              ) : null}
                            </div>
                          </div>
                        </header>


                        <div className={repubblicaBoard ? "agenda-visits" : "flex-1 space-y-2.5"}>
                          {column.bookings.length ? column.bookings.map((booking, bookingIndex) => {
                            const visit = visitsByBooking.get(booking.id) || [booking];
                            if (column.bookings.slice(0, bookingIndex).some(previous => visit.some(item => item.id === previous.id))) return null;
                            const visitEnd = visit.reduce((latest, item) => Date.parse(item.endDate || item.startDate) > Date.parse(latest) ? (item.endDate || item.startDate) : latest, visit[0].endDate || visit[0].startDate);
                            const status = getBookingStatus(booking);
                            const cardStatus = repubblicaBoard && status === "PRENOTATO" &&
                              visit.some((service) => normalizeAppointmentStatus(getBookingStatus(service)) === "IN_ATTESA") ? "IN_ATTESA" : status;
                            const waiting = !booking.isCanceled && normalizeAppointmentStatus(cardStatus) === "IN_ATTESA";
                            const overlappingIds = overlapsByWorker.get(column.id);
                            const overlaps = visit.some((item) => overlappingIds?.has(item.id));
                            const overlapIcon = overlaps ? (
                              <span title="Appuntamenti in contemporanea" aria-hidden="true" className="ml-1 inline-flex align-middle">
                                <Blend size={14} strokeWidth={2.2} />
                              </span>
                            ) : null;
                            const paradiseNote = (paradiseNotes[booking.id] ?? booking.paradiseNote ?? "").trim();
                            const canEditOffice = !booking.noteLocked && (canManageParadiseNotes || booking.noteSharing);
                            const completedAndPaid = cardStatus === "COMPLETATO" && !!verifiedPaymentTime(booking)
                              && !!((canEditOffice && paradiseNote) || visitShopifyNotes[booking.id]?.trim());
                            const noteAction = !paradiseNote ? "Aggiungi nota ufficio" : status === "COMPLETATO" ? "Nota completata" : "Nota ufficio";
                            const otherNotePreviews = getBookingNotePreviews(
                              booking,
                              paradiseNote,
                              status === "COMPLETATO",
                              visitShopifyNotes[booking.id],
                            ).filter((note) => note.key !== "office");
                            return (
                              <div key={booking.id} className="space-y-2.5">
                              {booking.isCanceled && (bookingIndex === 0 || !column.bookings[bookingIndex - 1]?.isCanceled) ? (
                                <div className="flex items-center gap-2 px-1 pt-2 text-[9px] font-bold uppercase tracking-[0.14em] text-[#B85561]">
                                  <span aria-hidden="true" className="h-px flex-1 bg-[#E9C7CC]" />
                                  Annullati
                                  <span aria-hidden="true" className="h-px flex-1 bg-[#E9C7CC]" />
                                </div>
                              ) : null}
                              <div
                                data-appointment-state={booking.isCanceled ? "canceled" : waiting ? "in_attesa" : cardStatus.toLowerCase()}
                                aria-describedby={overlaps ? `overlap-${column.id}-${booking.id}` : undefined}
                                role={isArrivalOnly ? undefined : "button"}
                                tabIndex={isArrivalOnly ? undefined : 0}
                                onPointerDown={(event) => startBoardTouchGesture(event, booking, status)}
                                onPointerMove={moveBoardTouchGesture}
                                onPointerUp={(event) => finishBoardTouchGesture(event)}
                                onPointerCancel={(event) => finishBoardTouchGesture(event, true)}
                                onPointerLeave={(event) => {
                                  if (
                                    (event.pointerType === "touch" || event.pointerType === "pen") &&
                                    !touchDraggedBoardBookingIdRef.current
                                  ) {
                                    cancelBoardLongPress();
                                  }
                                }}
                                onClick={(event) => {
                                  if (boardLongPressTriggeredRef.current === booking.id) {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    boardLongPressTriggeredRef.current = null;
                                    return;
                                  }
                                  void openClientControlForBooking(booking, undefined, false, column);
                                }}
                                onKeyDown={(event) => {
                                  if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                                    event.preventDefault();
                                    void openClientControlForBooking(booking, undefined, false, column);
                                  }
                                }}
                                onContextMenu={(event) => {
                                  if (booking.isCanceled) return;
                                  event.preventDefault();
                                  event.stopPropagation();
                                  const isTouchPress =
                                    boardLongPressStartRef.current?.bookingId === booking.id ||
                                    boardLongPressTriggeredRef.current === booking.id;
                                  if (isTouchPress) {
                                    cancelBoardLongPress();
                                    boardLongPressTriggeredRef.current = booking.id;
                                  }
                                  openBoardStatusMenu(
                                    booking,
                                    status,
                                    event.clientX,
                                    event.clientY,
                                    isTouchPress,
                                  );
                                }}
                                className={`appointments-board-card w-full touch-[pan-x_pan-y] select-none rounded-2xl border border-l-4 p-3.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9f3f5b] ${repubblicaBoard ? "cursor-pointer shadow-[0_2px_6px_rgba(61,29,43,0.04)] transition-shadow hover:shadow-[0_4px_14px_rgba(61,29,43,0.12)]" : "shadow-[0_3px_10px_rgba(40,32,36,0.07)] transition hover:-translate-y-0.5 hover:border-[#B35680] hover:shadow-[0_8px_18px_rgba(40,32,36,0.11)]"} ${
                                  booking.isCanceled || cardStatus === "NON_PRESENTATO"
                                    ? "border-red-200 border-l-[#DB5968] bg-[#FFF5F5]"
                                    : cardStatus === "RIPROGRAMMATO"
                                    ? "border-violet-200 border-l-violet-500 bg-violet-50"
                                    : cardStatus === "COMPLETATO"
                                    ? "border-[#B9DFC5] border-l-[#45A96A] bg-[#F1FAF4]"
                                    : cardStatus === "INIZIATO"
                                      ? "border-[#EDD2DF] border-l-[#C8799E] bg-[#FFF0F6]"
                                    : cardStatus === "IN_ATTESA"
                                      ? "border-[#EBD58B] border-l-[#D6A52D] bg-[#FFF9E5]"
                                    : "border-[#E1E3E7] border-l-[#D45B91] bg-white"
                                } ${
                                  draggedBoardBookingId === booking.id || touchDraggedBoardBookingId === booking.id
                                    ? "scale-[0.98] opacity-45 ring-2 ring-[#4C9AFF]"
                                    : ""
                                }`}
                              >
                                {repubblicaBoard && <span aria-hidden="true" key={booking.isCanceled ? 'canceled' : cardStatus} className="state-track"><span /></span>}
                                {overlaps ? <span id={`overlap-${column.id}-${booking.id}`} className="sr-only">Appuntamenti in contemporanea</span> : null}
                                <div className="visit-time flex items-start justify-between gap-2">
                                  {repubblicaBoard ? (
                                    <div className="min-w-0">
                                      <p className="text-base font-semibold leading-tight tracking-tight tabular-nums text-[#241D21]">{formatTime(visit[0].startDate)} – {formatTime(visitEnd)}{overlapIcon}</p>
                                      <p className="mt-1 flex flex-wrap gap-x-1 text-[10px] font-medium text-[#6F6269]">
                                        {dateFilter.from !== dateFilter.to && <><span>{formatDate(booking.startDate)}</span><span aria-hidden="true">·</span></>}<span>{formatDuration(visit[0].startDate, visitEnd)}</span>
                                      </p>
                                    </div>
                                  ) : (
                                    <div>
                                      <p className="text-[9px] font-black uppercase tracking-wider text-[#7B6872]">{formatDate(booking.startDate)}</p>
                                      <p className="mt-1 text-sm font-black tabular-nums text-[#241D21]">{formatTime(visit[0].startDate)} – {formatTime(visitEnd)}{overlapIcon}</p>
                                      <p className="mt-1 text-[9px] font-bold uppercase tracking-wider text-[#8A7E84]">{formatDuration(visit[0].startDate, visitEnd)}</p>
                                    </div>
                                  )}
                                  <div className="flex items-center gap-1.5">
                                    <span className={`inline-flex items-center gap-1 rounded-full border ${repubblicaBoard ? "max-w-[7rem] px-2 py-1 text-center text-[10px] font-semibold leading-tight" : "px-2.5 py-1.5 text-[8px] font-black uppercase shadow-sm"} appointments-board-status ${booking.isCanceled ? "border-red-200 bg-white text-red-700" : appointmentStatusClasses[cardStatus]}`}>
                                      {waiting && <Hourglass size={12} strokeWidth={2.4} aria-hidden="true" />}
                                      {cardStatus === "COMPLETATO" && !booking.isCanceled && <Check size={12} strokeWidth={3} className="status-check" aria-hidden="true"/>}
                                      {visit.some((service) => savingStatusIds.has(service.id)) ? (
                                        <span role="status" aria-label="Salvataggio dello stato">
                                          <Loader2 aria-hidden="true" className="size-3 motion-safe:animate-spin" />
                                        </span>
                                      ) : null}
                                      {!repubblicaBoard && visit.length > 1 ? `${visit.length} servizi` : booking.isCanceled ? "Annullato" : appointmentStatusLabels[cardStatus]}
                                      {completedAndPaid && <span className="paid-euro" role="img" aria-label="Pagato" title="Pagamento verificato">€</span>}
                                    </span>
                                    {!isArrivalOnly ? <button
                                      type="button"
                                      draggable={!savingTeamIds.has(booking.id)}
                                      onDragStart={(event) => {
                                        event.stopPropagation();
                                        cancelBoardLongPress();
                                        event.dataTransfer.effectAllowed = "move";
                                        event.dataTransfer.setData("text/plain", booking.id);
                                        setDraggedBoardBookingId(booking.id);
                                      }}
                                      onDragEnd={(event) => {
                                        event.stopPropagation();
                                        setDraggedBoardBookingId(null);
                                        setBoardDropTargetId(null);
                                      }}
                                      onPointerDown={(event) => startBoardHandleDrag(event, booking.id)}
                                      onPointerMove={(event) => {
                                        event.stopPropagation();
                                        if (event.pointerType === "touch" || event.pointerType === "pen") {
                                          moveBoardTouchGesture(event);
                                        }
                                      }}
                                      onPointerUp={(event) => {
                                        event.stopPropagation();
                                        if (event.pointerType === "touch" || event.pointerType === "pen") {
                                          finishBoardTouchGesture(event);
                                        }
                                      }}
                                      onPointerCancel={(event) => {
                                        event.stopPropagation();
                                        if (event.pointerType === "touch" || event.pointerType === "pen") {
                                          finishBoardTouchGesture(event, true);
                                        }
                                      }}
                                      onClick={(event) => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                      }}
                                      className={`grid size-10 shrink-0 touch-none cursor-grab place-items-center rounded-xl text-[#71666D] transition-colors hover:text-[#9E3262] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#9f3f5b] active:cursor-grabbing ${repubblicaBoard ? "repubblica-card-grip hover:bg-white/75" : "border border-[#DDD6DA] bg-white shadow-sm hover:border-[#B35680] active:scale-95"}`}
                                      aria-label={`Sposta appuntamento di ${booking.customerName}`}
                                      title="Trascina per spostare"
                                    >
                                      <GripVertical className="size-5" strokeWidth={2.5} />
                                    </button> : null}
                                  </div>
                                </div>
                                <div className="customer-line">
                                <p className={`visit-name mt-3 text-[#241D21] ${repubblicaBoard ? "text-[17px] font-bold leading-tight" : "truncate text-sm font-black"}`} title={booking.customerName}>{renderGlowUp(visit)}{booking.customerName}</p>
                                {(paradiseNote || canEditOffice) && <button type="button" className="office-trigger" data-note={paradiseNote ? status==="COMPLETATO" ? "done" : "filled" : "empty"}
                                  title={noteAction} aria-label={noteAction+" · "+booking.customerName}
                                  onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}
                                  onClick={e=>{e.stopPropagation(); if(canEditOffice) openQuickNote(booking); else void openClientControlForBooking(booking,undefined,true,column)}}>
                                  {paradiseNote ? <MessageSquareText size={17}/> : <MessageSquarePlus size={17}/>}
                                  {paradiseNote && status==="COMPLETATO" && <Check size={12}/>}
                                </button>}
                                </div>
                                {visit.length > 1 ? <div className="visit-services mt-2 space-y-2" aria-label={`Servizi della visita di ${booking.customerName}`}>
                                  <p className="text-xs font-semibold text-[#97335d]">Unica visita · {visit.length} servizi</p>
                                  {visit.map(service => <div key={service.id} className="rounded-lg border border-[#E2CED8] bg-white p-2">
                                    <button type="button" disabled={isArrivalOnly} className="block w-full text-left text-xs text-[#352a33]" onPointerDown={event => event.stopPropagation()} onClick={event => {event.stopPropagation(); void openClientControlForBooking(service, undefined, false);}} onKeyDown={event => event.stopPropagation()}>
                                      <span className="block font-semibold">{formatTime(service.startDate)} · {service.serviceTitle}</span>
                                      <span className="mt-1 block text-[11px] text-[#71656d]">{getBookingTeam(service).map(worker => worker.name).join(", ")} · {appointmentStatusLabels[getBookingStatus(service)]}</span>
                                      {renderArrivalTiming(service)}
                                    </button>
                                    {renderMarkArrived(service)}
                                  </div>)}
                                </div> : <p className={`visit-service mt-1 leading-snug text-[#6F6269] ${repubblicaBoard ? "text-sm font-medium" : "line-clamp-2 text-[10px] font-bold"}`}>{booking.serviceTitle}</p>}
                                {paradiseNote && canEditOffice && <button type="button" className="office-excerpt"
                                  aria-label={"Leggi nota ufficio di "+booking.customerName}
                                  onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}
                                  onClick={e=>{e.stopPropagation();openQuickNote(booking)}}>
                                  <Building2 size={14} aria-hidden="true"/><span>{paradiseNote}</span>
                                </button>}
                                {visit.length === 1 ? renderArrivalTiming(booking) : null}
                                {visit.length === 1 ? renderMarkArrived(booking) : null}
                                {filterStatus==="DA_COMPLETARE" && pendingReasons.has(booking.id) && <div className="visit-warning"><AlertTriangle size={13}/>{pendingReasons.get(booking.id)}</div>}
                                {visit.map(item=> {
                                  if(getBookingStatus(item)!=="INIZIATO" || verifiedPaymentTime(item))return null;
                                  const timing=getBookingStatusChange(item);
                                  const started=timing ? timing.startedAt : item.statusStartedAt;
                                  const planned=Date.parse(item.endDate||"")-Date.parse(item.startDate);
                                  return started && planned>0 ? <ServiceOverrun key={item.id} until={Date.parse(started)+planned}/> : null;
                                })}
                                <AppointmentNotePreviews notes={otherNotePreviews} compact />
                              </div>
                              </div>
                            );
                          }) : (
                            <div className={`grid min-h-32 place-items-center border border-dashed bg-white/40 px-4 text-center ${repubblicaBoard ? "repubblica-agenda-empty rounded-2xl border-[#DED3D8]" : "rounded-[5px] border-[#C1C7D0]"}`}>
                              <div>
                                <CalendarDays className="mx-auto size-5 text-black/20" />
                                <p className={`mt-2 ${repubblicaBoard ? "text-xs font-medium text-[#6F6269]" : "text-[10px] font-black uppercase tracking-wider text-black/35"}`}>Nessun appuntamento</p>
                              </div>
                            </div>
                          )}
                        </div>
                      </article>
                    ))}
                    {repubblicaBoard && <aside className="shift-card" aria-label="Visibilità fuori turno">{shiftToggle}</aside>}
                  </div>
                </div>
              ) : (
                <div className="grid min-h-64 place-items-center px-6 py-10 text-center">
                  <div>
                    <UsersRound className="mx-auto size-7 text-[#CDA7B9]" />
                    <p className="mt-3 text-sm font-black text-[#33252C]">{repubblicaBoard && !showEmptyBoardWorkers ? "Nessuna colonna da mostrare" : `Nessun dipendente disponibile al ${boardSalonName}`}</p>
                    <p className="mt-1 text-xs font-semibold text-black/55">{boardStaffError || (repubblicaBoard && !showEmptyBoardWorkers ? "Puoi mostrare anche il personale fuori turno." : "Controlla che il personale sia attivo e assegnato al salone.")}</p>
                    {shiftToggle}
                    {boardStaffError ? <button type="button" className="mt-3 text-xs font-semibold underline" onClick={() => setBoardStaffRetry((attempt) => attempt + 1)}>Riprova</button> : null}
                  </div>
                </div>
              )}
            </section>
          ) : null}

          {!normalizedSearch && layoutMode === "table" && (!repubblicaBoard || filterStatus !== "ANNULLATO") ? (
          <section className={`overflow-hidden rounded-[20px] border border-[#E2D5DB] bg-white shadow-[0_14px_36px_rgba(66,39,51,0.07)] sm:rounded-[28px] ${repubblicaBoard ? "bg-white/85" : ""}`}>
            <div className="hidden grid-cols-[1.05fr_0.92fr_1.35fr_0.86fr_0.5fr_0.9fr_48px] gap-5 border-b border-[#E6D9DF] bg-[#F8F2F5] px-6 py-4 text-[10px] font-black uppercase tracking-[0.12em] text-[#765866] xl:grid">
              <span>Appuntamento</span>
              <span>Cliente</span>
              <span>Servizio</span>
              <span>Collaboratrice</span>
              <span>Prezzo</span>
              <span>Stato</span>
              <span />
            </div>

            <div className="divide-y divide-[#F0E4EA]">
              {tableBookings.length ? (
                tableBookings.map((booking) => {
                  const status = getBookingStatus(booking);
                  const contacts = getCustomerContactLines(booking);
                  const isSelected = selectedBooking?.id === booking.id;
                  const assignedTeam = getBookingTeam(booking);

                  return (
                    <div
                      key={booking.id}
                      role="button"
                      tabIndex={0}
                      onClick={(event) => {
                        const target = event.target as HTMLElement;
                        if (
                          target.closest(
                            "button, select, option, input, textarea, a, [role='menu'], [role='listbox']",
                          )
                        ) {
                          return;
                        }
                        void openClientControlForBooking(booking);
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" && event.key !== " ") return;
                        event.preventDefault();
                        void openClientControlForBooking(booking);
                      }}
                      className={[
                        "group grid w-full cursor-pointer grid-cols-2 gap-x-3 gap-y-2.5 px-3 py-3 text-left transition duration-200 sm:px-4 sm:py-4 xl:grid-cols-[1.05fr_0.92fr_1.35fr_0.86fr_0.5fr_0.9fr_48px] xl:items-center xl:gap-5 xl:px-5 xl:py-5",
                        isSelected
                          ? "bg-[linear-gradient(90deg,#FFF0F7,#FBF8FF)] shadow-[inset_4px_0_0_#D93B8F]"
                          : "bg-white hover:bg-[#FCF7F9] hover:shadow-[inset_4px_0_0_#E9A9C7]",
                      ].join(" ")}
                    >
                      <div className="flex min-w-0 gap-2 xl:gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-[12px] border border-white bg-[linear-gradient(145deg,#FFE1EF,#F1E9FF)] text-[#A93469] shadow-sm xl:size-12 xl:rounded-[17px]">
                          <CalendarDays className="size-4 xl:size-5" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[11px] font-black text-[#211A1E] xl:text-sm">
                            {formatDate(booking.startDate)}
                          </p>
                          <p className="mt-0.5 text-xs font-black tabular-nums text-[#211A1E] xl:mt-1 xl:text-sm">
                            {formatTime(booking.startDate)} -{" "}
                            {formatTime(booking.endDate)}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 truncate text-[9px] font-semibold uppercase text-[#7A5B4B] xl:mt-1 xl:text-xs">
                            <MapPin className="size-3.5" />
                            {getSalonLabel(booking.inferredSalon)}
                          </p>
                        </div>
                      </div>

                      <div className="min-w-0 space-y-0.5 xl:space-y-1">
                        <p className="truncate text-xs font-black text-[#1F1F1F] xl:text-sm xl:font-semibold">
                          {renderGlowUp([booking])}{booking.customerName}
                        </p>
                        <p className="flex items-center gap-1 truncate text-[10px] font-medium text-[#6F625C] xl:text-xs">
                          <Phone className="size-3.5 text-[#A56A42]" />
                          {contacts.phone || "Nessun telefono"}
                        </p>
                        <p className="flex items-center gap-1 truncate text-[10px] font-medium text-[#6F625C] xl:text-xs">
                          <Mail className="size-3.5 text-[#A56A42]" />
                          {contacts.email || "Email non disponibile"}
                        </p>
                      </div>

                      <div className="col-span-2 min-w-0 rounded-xl bg-white/70 p-2 xl:col-auto xl:bg-transparent xl:p-0">
                        <div className="flex items-center gap-3">
                          <ServiceImage
                            title={booking.serviceTitle}
                            imageUrl={booking.serviceImageUrl}
                            compact
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold uppercase text-[#1F1F1F]">
                              {booking.serviceTitle}
                            </p>
                            <p className="mt-1 truncate text-xs font-medium text-[#6F625C]">
                              {booking.bookingType || "Regular booking"}
                            </p>
                            <span className="mt-2 inline-flex rounded-lg border border-[#E8D8CF] bg-[#FFF9F6] px-2 py-1 text-xs font-bold text-[#7A5B4B]">
                              {formatDuration(
                                booking.startDate,
                                booking.endDate,
                              )}
                            </span>
                          </div>
                        </div>
                        <AppointmentNotePreviews
                          notes={getBookingNotePreviews(
                            booking,
                            paradiseNotes[booking.id] || booking.paradiseNote,
                            status === "COMPLETATO",
                            visitShopifyNotes[booking.id],
                          )}
                          compact
                        />
                      </div>

                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          void openClientControlForBooking(booking);
                        }}
                        className="group/staff col-span-2 min-w-0 rounded-[14px] border border-[#F3E8ED] bg-[#FFFBFD] p-2 text-left transition hover:border-[#E88AC5] hover:bg-[#FFF1F8] xl:col-auto xl:rounded-[18px] xl:border-transparent xl:bg-transparent xl:p-2"
                        title="Cambia collaboratrice"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {assignedTeam.slice(0, 2).map((mate) => (
                            <Avatar
                              key={mate.id}
                              name={mate.name}
                              photoUrl={mate.photoUrl}
                              size="size-7 xl:size-8"
                            />
                          ))}
                          {!assignedTeam.length ? (
                            <UsersRound className="size-4 shrink-0 text-[#C95B75]" />
                          ) : null}
                          <span className="truncate text-xs font-semibold text-[#1F1F1F] xl:text-sm">
                            {assignedTeam.map((mate) => mate.name).join(", ") ||
                              "Non assegnato"}
                          </span>
                          <span className="ml-auto shrink-0 text-[10px] font-black uppercase tracking-[0.08em] text-[#B83D7F] opacity-0 transition group-hover/staff:opacity-100">
                            Cambia
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[10px] font-medium text-[#7A5B4B] xl:mt-1 xl:text-xs">
                          {getSalonLabel(booking.inferredSalon)}
                        </p>
                      </button>

                      <div className="min-w-0">
                        <p className="text-xs font-black text-[#1F1F1F] xl:text-sm xl:font-semibold">
                          {formatMoney(
                            booking.priceAmount,
                            booking.priceCurrency,
                          )}
                        </p>
                        <p className="mt-0.5 text-[10px] font-medium text-[#6F625C] xl:mt-1 xl:text-xs">
                          Qta: {getQuantityLabel(booking)}
                        </p>
                        {getPaymentLabel(booking) ? (
                          <span className="mt-1 inline-flex rounded-full border border-[#F1A7C3] bg-[#FFF1F6] px-2 py-0.5 text-[9px] font-black text-[#B9476D] xl:mt-2 xl:px-2.5 xl:py-1 xl:text-[10px]">
                            {getPaymentLabel(booking)}
                          </span>
                        ) : null}
                      </div>

                      <div
                        className="min-w-0 space-y-1 xl:space-y-1.5"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {renderStatusControl(booking, true)}
                        {booking.isCanceled ? (
                          <span className="inline-flex rounded-full border border-red-100 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">
                            Annullato
                          </span>
                        ) : null}
                        <WhatsAppSheetNote booking={booking} compact />
                      </div>

                      <button
                        type="button"
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          void openClientControlForBooking(booking);
                        }}
                        onClick={(event) => event.stopPropagation()}
                        className="hidden size-11 place-items-center rounded-[15px] border border-[#EAD8E1] bg-white text-[#A14770] shadow-sm transition group-hover:border-[#E88AC5] group-hover:bg-[#FFF1F8] hover:scale-105 xl:grid"
                        title="Compila controllo cliente"
                      >
                        <ChevronRight className="size-5" />
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="p-8 text-sm font-semibold text-[#8A7266]">
                  Nessun appuntamento disponibile con questi filtri.
                </div>
              )}
            </div>

            {agendaBookings.length > tableBookings.length ? (
              <div className="grid gap-3 border-t border-[#E8D8CF] p-5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() =>
                    setVisibleCount((current) => current + appointmentsPageSize)
                  }
                  className="w-full rounded-2xl border border-[#E8D8CF] bg-white px-4 py-3 text-sm font-black text-[#4E382C] transition hover:bg-[#FFF7F3]"
                >
                  Carica altri {Math.min(appointmentsPageSize, agendaBookings.length - tableBookings.length)}
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleCount(agendaBookings.length)}
                  className="w-full rounded-2xl bg-[#171717] px-4 py-3 text-sm font-black text-white transition hover:bg-[#D93B8F]"
                >
                  Mostra tutti ({agendaBookings.length})
                </button>
              </div>
            ) : null}
          </section>
          ) : null}
          {repubblicaBoard && (canceledAgendaBookings.length > 0 || filterStatus === "ANNULLATO") ? (
            <section aria-labelledby="agenda-canceled-heading" className={canceledStyles.section}>
              <header className="flex items-center gap-2 px-1 pb-3">
                <h2 id="agenda-canceled-heading" className="text-base font-semibold">Appuntamenti annullati</h2>
                <span className={`rounded-full border px-2 py-0.5 text-xs tabular-nums ${canceledStyles.status}`}>
                  {canceledAgendaBookings.length}
                </span>
              </header>
              {canceledAgendaBookings.length ? (
                <ul className="grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
                  {canceledAgendaBookings.map((booking) => (
                    <li key={booking.id}>
                      <button
                        type="button"
                        data-appointment-state="canceled"
                        className={`flex min-h-16 w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left ${canceledStyles.entry}`}
                        onClick={() => { void openClientControlForBooking(booking); }}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold" title={booking.customerName}>{booking.customerName}</span>
                          <span className={`block text-xs ${canceledStyles.secondary}`}>
                            {formatDate(booking.startDate)} · {formatTime(booking.startDate)} · {booking.serviceTitle}
                          </span>
                          {getBookingTeam(booking).length ? (
                            <span className={`block truncate text-xs ${canceledStyles.secondary}`}>
                              {getBookingTeam(booking).map((worker) => worker.name).join(", ")}
                            </span>
                          ) : null}
                        </span>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs ${canceledStyles.status}`}>Annullato</span>
                        <ChevronRight aria-hidden="true" className={`size-4 shrink-0 ${canceledStyles.secondary}`} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className={`px-1 py-2 text-sm ${canceledStyles.secondary}`}>Nessun appuntamento annullato con questi filtri.</p>}
            </section>
          ) : null}
        </main>

        {boardStatusMenu ? (
          <div
            className="fixed inset-0 z-[190]"
            onClick={() => setBoardStatusMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault();
              setBoardStatusMenu(null);
            }}
          >
            <div
              className={boardStatusMenu.touch
                ? "fixed inset-x-3 bottom-3 max-h-[calc(100dvh-24px)] overflow-y-auto rounded-[28px] border border-[#E3D9DE] bg-white p-3 shadow-[0_20px_55px_rgba(52,35,43,0.28)] sm:inset-x-auto sm:left-1/2 sm:w-[420px] sm:-translate-x-1/2"
                : "fixed w-56 overflow-hidden rounded-2xl border border-[#E3D9DE] bg-white p-2 shadow-[0_20px_55px_rgba(52,35,43,0.24)]"
              }
              style={boardStatusMenu.touch ? undefined : {
                left: Math.max(8, boardStatusMenu.x),
                top: Math.max(8, boardStatusMenu.y),
              }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-center justify-between px-3 pb-2 pt-1">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.18em] text-black/40">Cambia stato</p>
                  {boardStatusMenu.touch ? <p className="mt-1 text-xs font-bold text-black/60">Seleziona il nuovo stato dell’appuntamento</p> : null}
                </div>
                {boardStatusMenu.touch ? (
                  <button
                    type="button"
                    onClick={() => setBoardStatusMenu(null)}
                    className="grid size-11 place-items-center rounded-full bg-black/5 text-black/55 active:scale-95"
                    aria-label="Chiudi cambio stato"
                  >
                    <X className="size-5" />
                  </button>
                ) : null}
              </div>
              <div className="space-y-1">
                {appointmentStatusOptions.map((option) => {
                  const booking = initialBookings.find(
                    (item) => item.id === boardStatusMenu.bookingId,
                  );
                  if (!booking || !canSetStatus(booking, option.value)) return null;
                  const selected = getBookingStatus(booking) === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      disabled={savingStatusIds.has(boardStatusMenu.bookingId)}
                      onClick={() => {
                        handleStatusChange(boardStatusMenu.bookingId, option.value);
                        setBoardStatusMenu(null);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl border px-3 text-left font-black transition hover:brightness-[0.98] active:scale-[0.99] ${boardStatusMenu.touch ? "min-h-14 text-sm" : "py-2 text-xs"} ${appointmentStatusClasses[option.value]}`}
                    >
                      <span>{option.label}</span>
                      {selected ? <Check className="size-4" strokeWidth={3} /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {quickNoteBooking ? (
          <div role="dialog" aria-modal="true" aria-labelledby="office-note-title" onKeyDown={e=>{if(e.key==="Escape" && !submittingComment) setQuickNoteBookingId(null)}} className="fixed inset-0 z-[210] grid place-items-center bg-black/45 p-4 backdrop-blur-sm">
            <button
              type="button"
              className="absolute inset-0 cursor-default"
              onClick={() => {
                if (submittingComment) return;
                setQuickNoteBookingId(null);
                setQuickNoteText("");
              }}
              aria-label="Chiudi nota"
            />
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void saveQuickNote();
              }}
              className="office-sheet"
            >
              <header>
                <div id="office-note-title"><NotebookPen size={19}/>Nota ufficio</div>
                <button type="button" aria-label="Chiudi" disabled={submittingComment} onClick={()=>setQuickNoteBookingId(null)}><X size={19}/></button>
              </header>
              <section className="office-body">
                <div className="office-identity">
                  <span aria-hidden="true">{quickNoteBooking.customerName.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase()}</span>
                  <div><h3>{quickNoteBooking.customerName}</h3>
                    <p>{quickNoteBooking.serviceTitle}</p></div>
                </div>
                <div className="office-when"><CalendarDays size={16}/>{formatDate(quickNoteBooking.startDate)}<Clock3 size={16}/>{formatTime(quickNoteBooking.startDate)} – {formatTime(quickNoteBooking.endDate)}</div>
                <div className="office-paper">
                  <textarea id="quick-appointment-note" aria-label="Testo della nota" readOnly={quickNoteBooking.noteSharing?.readOnly || submittingComment}
                    autoFocus rows={5} maxLength={1000} value={quickNoteText} onChange={event=>setQuickNoteText(event.target.value)}
                    placeholder="Scrivi le indicazioni per la visita…"/>
                  <output>{quickNoteText.length} / 1000</output>
                </div>
                {!quickNoteBooking.noteSharing && <div className="office-access"><LockKeyhole size={15}/>Solo amministrazione e responsabili</div>}
                {quickNoteBooking.noteSharing && <fieldset disabled={submittingComment} className="mt-4 rounded-2xl bg-pink-50 p-4 text-sm text-neutral-900">
                  <legend className="font-bold">Visibilità in salone</legend>
                  {!quickNoteBooking.noteSharing.version && !savedShares[quickNoteBooking.id] && quickNoteBooking.paradiseNote && <p className="mb-2">Nota precedente. Fino al salvataggio resta visibile come prima.</p>}
                  <p className="mb-2">{recipients.length ? "Condivisa con le persone selezionate" : "Solo amministrazione e responsabili autorizzati"}</p>
                  <div className="max-h-40 overflow-auto">
                    {quickNoteBooking.noteSharing.workers.map(person => <label key={person.id} className="flex min-h-11 items-center gap-3">
                      <input type="checkbox" className="size-5 accent-pink-700" checked={recipients.includes(person.id)}
                        onChange={e=>setRecipients(e.target.checked ? [...recipients,person.id] : recipients.filter(id=>id!==person.id))}/>
                      {person.name}
                    </label>)}
                    {!quickNoteBooking.noteSharing.workers.length && <span>Nessun lavoratore collegato all’appuntamento.</span>}
                  </div>
                </fieldset>}
              </section>
              <footer>
                <button type="button" disabled={submittingComment} onClick={()=>setQuickNoteBookingId(null)}>Annulla</button>
                {!quickNoteBooking.noteSharing?.readOnly && <button type="submit" disabled={submittingComment || !quickNoteText.trim()}>
                  {submittingComment ? <Loader2 className="size-4 animate-spin"/> : <Check size={18}/>}Salva nota
                </button>}
              </footer>
            </form>
          </div>
        ) : null}

        {selectedBooking ? (
          <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs transition-opacity animate-in fade-in duration-200">
            <div
              className="fixed inset-0"
              onClick={() => setSelectedBookingId(null)}
            />
            <aside className="agenda-detail relative z-10 flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl transition-transform animate-in slide-in-from-right duration-200 motion-reduce:animate-none">
              <div className="flex items-start justify-between border-b border-[#E8D8CF] bg-[#FFFBF8] p-6">
                <div>
                  <h2 className="text-2xl font-bold tracking-tight text-[#281b23]">
                    Dettaglio prenotazione
                  </h2>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex rounded-xl border px-3 py-1.5 text-sm font-semibold ${repubblicaBoard && selectedBooking.isCanceled ? canceledStyles.status : selectedBooking.isCanceled ? "border-red-100 bg-red-50 text-red-700" : appointmentStatusClasses[selectedStatus]}`}
                    >
                      {selectedBooking.isCanceled
                        ? "Annullato"
                        : appointmentStatusLabels[selectedStatus]}
                    </span>
                    <WhatsAppSheetNote booking={selectedBooking} compact />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBookingId(null);
                  }}
                  className="grid size-11 place-items-center rounded-xl border border-[#E8D8CF] bg-white text-[#5B4235] transition hover:bg-[#FFF7F3]"
                  aria-label="Chiudi dettaglio"
                >
                  <X className="size-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-6 p-6">
                <section>
                  <h3 className="font-serif text-3xl font-semibold text-[#1F1F1F]">
                    {selectedBooking.customerName}
                  </h3>
                  <div className="mt-4 space-y-2 text-sm font-medium text-[#6F625C]">
                    <p className="flex items-center gap-2">
                      <Phone className="size-4 text-[#A56A42]" />
                      {selectedContacts?.phone || "Nessun telefono"}
                    </p>
                    <p className="flex items-center gap-2 break-all">
                      <Mail className="size-4 text-[#A56A42]" />
                      {selectedContacts?.email || "Email non disponibile"}
                    </p>
                  </div>
                  <div className="mt-4">
                    <WhatsAppSheetNote booking={selectedBooking} always />
                  </div>
                  {(!repubblicaBoard || !selectedBooking.isCanceled) && <button
                    type="button"
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      void openClientControlForBooking(selectedBooking);
                    }}
                    onClick={(event) => event.stopPropagation()}
                    className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#E88AC5] px-4 py-3 text-sm font-black text-white shadow-sm transition hover:bg-[#D96DB1] active:scale-[0.99]"
                  >
                    <ChevronRight className="size-4" />
                    Compila controllo cliente
                  </button>}
                </section>

                <section className="border-t border-[#E8D8CF] pt-5">
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-[#8D5E49]">
                    Appuntamento
                  </p>
                  <div className="mt-4 space-y-3 text-sm font-medium text-[#3A2A23]">
                    <p className="flex gap-2">
                      <CalendarDays className="mt-0.5 size-4 shrink-0 text-[#A56A42]" />
                      {formatDate(selectedBooking.startDate)}
                    </p>
                    <p className="flex gap-2">
                      <Clock3 className="mt-0.5 size-4 shrink-0 text-[#A56A42]" />
                      {formatTime(selectedBooking.startDate)} -{" "}
                      {formatTime(selectedBooking.endDate)} (
                      {formatDuration(
                        selectedBooking.startDate,
                        selectedBooking.endDate,
                      )}
                      )
                    </p>
                    <p className="flex gap-2">
                      <MapPin className="mt-0.5 size-4 shrink-0 text-[#A56A42]" />
                      {getSalonLabel(selectedBooking.inferredSalon)}
                    </p>
                    <p className="flex gap-2">
                      <UsersRound className="mt-0.5 size-4 shrink-0 text-[#A56A42]" />
                      <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
                        {getBookingTeam(selectedBooking)
                          .slice(0, 2)
                          .map((mate) => (
                            <Avatar
                              key={mate.id}
                              name={mate.name}
                              photoUrl={mate.photoUrl}
                              size="size-7"
                            />
                          ))}
                        <span>
                          {getBookingTeam(selectedBooking)
                            .map((mate) => mate.name)
                            .join(", ") || "Non assegnato"}
                        </span>
                      </span>
                    </p>
                  </div>
                </section>

                <section className="border-t border-[#E8D8CF] pt-5">
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-[#8D5E49]">
                    Servizio
                  </p>
                  <div className="mt-4 flex gap-3">
                    <ServiceImage
                      title={selectedBooking.serviceTitle}
                      imageUrl={selectedBooking.serviceImageUrl}
                      compact
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold uppercase text-[#1F1F1F]">
                        {selectedBooking.serviceTitle}
                      </p>
                      <p className="mt-1 text-sm font-medium text-[#6F625C]">
                        {selectedBooking.bookingType || "Regular booking"}
                      </p>
                      {selectedBooking.bookingStr ? (
                        <p className="mt-2 text-xs font-semibold text-[#A56A42]">
                          Ordine {formatOrderCode(selectedBooking.bookingStr)}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </section>

                <section className="border-t border-[#E8D8CF] pt-5">
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-[#8D5E49]">
                    Prezzo
                  </p>
                  <div className="mt-4 flex items-center justify-between text-sm">
                    <span className="font-medium text-[#6F625C]">Totale</span>
                    <span className="font-semibold text-[#1F1F1F]">
                      {formatMoney(
                        selectedBooking.priceAmount,
                        selectedBooking.priceCurrency,
                      )}
                    </span>
                  </div>
                </section>

                <section className="border-t border-[#E8D8CF] pt-5">
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-[#8D5E49]">
                    Stato
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    {renderStatusControl(selectedBooking!)}
                    <WhatsAppSheetNote booking={selectedBooking} />
                  </div>
                  {renderStatusAudit(selectedBooking, "mt-3 text-xs font-medium text-[#8A7266]")}
                  {selectedBooking.sheetNote ? (
                    <div className="mt-4 rounded-2xl border border-[#F0D9D3] bg-[#FFF6F7] p-4">
                      <p className="text-[11px] font-black uppercase tracking-[0.14em] text-[#A15062]">
                        Nota conferma
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-sm font-medium leading-relaxed text-[#5D4A42]">
                        {selectedBooking.sheetNote}
                      </p>
                    </div>
                  ) : null}
                </section>

                <section className="border-t border-[#E8D8CF] pt-5">
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-[#8D5E49]">
                    Note
                  </p>
                  <div className="mt-4 grid gap-3">
                    <div className="rounded-2xl border border-[#F0D9D3] bg-[#FFF6F7] p-4">
                      <p className="text-[11px] font-black uppercase tracking-[0.14em] text-[#A15062]">
                        Note Cowlendar
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-sm font-medium leading-relaxed text-[#5D4A42]">
                        {selectedBooking.notesText?.trim() ||
                          cowlendarOrderNote?.trim() ||
                          "Nessuna nota presente in Cowlendar."}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-[#F1DDC9] bg-[#FFF7F2] p-4">
                      <p className="text-[11px] font-black uppercase tracking-[0.14em] text-[#B46125]">
                        Note Shopify
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-sm font-medium leading-relaxed text-[#7C3E14]">
                        {selectedBooking.bookingStr
                          ? shopifyNote?.trim() ||
                            "Nessuna nota presente su Shopify."
                          : "Nessun ordine Shopify collegato."}
                      </p>
                    </div>
                  </div>
                </section>

                {selectedContacts?.answers.length ? (
                  <section className="border-t border-[#E8D8CF] pt-5">
                    <p className="text-xs font-black uppercase tracking-[0.16em] text-[#8D5E49]">
                      Risposte cliente
                    </p>
                    <div className="mt-4 space-y-3">
                      {selectedContacts.answers.map((item, index) => (
                        <div
                          key={`${selectedBooking.id}-side-answer-${index}`}
                          className="rounded-2xl border border-[#E8D8CF] bg-[#FFFDFC] p-3"
                        >
                          <p className="text-xs font-black uppercase tracking-[0.12em] text-[#8D5E49]">
                            {item.label}
                          </p>
                          <p className="mt-1 text-sm font-medium text-[#3A2A23]">
                            {item.value}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}

                {(!repubblicaBoard || !selectedBooking.isCanceled) && <section className="border-t border-[#E8D8CF] pt-5">
                  <ClientControlStaffPicker booking={selectedBooking} />
                </section>}
              </div>
            </aside>
          </div>
        ) : null}
      </div>
    </div>
  );

  const selectedBookingForView = selectedBooking as AppointmentRecord;
  const clientControlMessageForView = clientControlMessage as NonNullable<typeof clientControlMessage>;

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <section className="rounded-[28px] border border-black/5 bg-white p-5 shadow-sm">
        <div className="mb-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowCanceled(false)}
            className={[
              "inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-black transition",
              !showCanceled
                ? "border-[#171717] bg-[#171717] text-white"
                : "border-black/8 bg-white text-black/55 hover:border-black/20 hover:text-black",
            ].join(" ")}
          >
            <CalendarCheck className="size-4" />
            Prenotazioni{" "}
            <span className="ml-2 opacity-70">{activeBookingsCount}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCanceled(true)}
            className={[
              "inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-black transition",
              showCanceled
                ? "border-red-200 bg-red-50 text-red-700"
                : "border-black/8 bg-white text-black/55 hover:border-red-200 hover:text-red-700",
            ].join(" ")}
          >
            <X className="size-4" />
            Annullato{" "}
            <span className="ml-2 opacity-70">{canceledBookingsCount}</span>
          </button>
        </div>

        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          {!isPC && <div className="flex flex-wrap gap-2">
            {salonOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => updateSalonFilter(option.value)}
                className={[
                  "rounded-full border px-4 py-2 text-sm font-bold transition",
                  salon === option.value
                    ? "border-[#F1A7C3] bg-[#FCE6EF] text-[#B9476D]"
                    : "border-black/8 bg-white text-black/55 hover:border-[#F1A7C3] hover:text-[#B9476D]",
                ].join(" ")}
              >
                {option.label}
              </button>
            ))}
          </div>}

          <div className="flex flex-wrap items-center gap-2">
            {viewOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  setView(option.value);
                  const range = rangeForView(option.value, anchorDate);
                  setDateFilter({ mode: "custom", ...range });
                  navigateToAppointmentRange(option.value, anchorDate, range);
                }}
                className={[
                  "rounded-full border px-4 py-2 text-sm font-bold transition",
                  view === option.value
                    ? "border-[#171717] bg-[#171717] text-white"
                    : "border-black/8 bg-white text-black/55 hover:border-black/20 hover:text-black",
                ].join(" ")}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-4 border-t border-black/5 pt-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-center gap-2 self-start rounded-full border border-black/5 bg-[#FCFCFC] p-1">
            <button
              type="button"
              onClick={() => {
                const nextDate = getPrevDate(view, anchorDate);
                const range = rangeForView(view, nextDate);
                setAnchorDate(nextDate);
                setDateFilter({ mode: "custom", ...range });
                navigateToAppointmentRange(view, nextDate, range);
              }}
              className="grid size-10 place-items-center rounded-full text-black/60 transition hover:bg-white hover:text-black"
            >
              <ChevronLeft className="size-4" />
            </button>
            <div className="min-w-[180px] px-3 text-center text-sm font-black capitalize text-[#171717]">
              {getRangeLabel(view, anchorDate)}
            </div>
            <button
              type="button"
              onClick={() => {
                const nextDate = getNextDate(view, anchorDate);
                const range = rangeForView(view, nextDate);
                setAnchorDate(nextDate);
                setDateFilter({ mode: "custom", ...range });
                navigateToAppointmentRange(view, nextDate, range);
              }}
              className="grid size-10 place-items-center rounded-full text-black/60 transition hover:bg-white hover:text-black"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm text-black/45">
            <span className="rounded-full bg-[#FFF1F5] px-3 py-1 font-bold text-[#C66170]">
              {filteredBookings.length} appuntamenti
            </span>
            <span>Nome + ora nel calendario, dettaglio completo al click.</span>
          </div>
        </div>

        <div className="relative mt-4">
          <label className="sr-only" htmlFor="appointments-search">
            Cerca appuntamenti
          </label>
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-black/35" />
          <input
            id="appointments-search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Cerca per nome, cognome, telefono, email, numero ordine Shopify..."
            className="w-full rounded-[18px] border border-black/8 bg-white py-3 pl-12 pr-4 text-sm font-bold text-[#171717] outline-none transition placeholder:font-bold placeholder:text-black/35 focus:border-[#EAA1BB] focus:ring-2 focus:ring-[#FBE1EB]"
          />
        </div>
      </section>

      <section className="rounded-[28px] border border-black/5 bg-white p-5 shadow-sm">
        {view === "month" ? (
          <div className="overflow-x-auto">
            <div className="min-w-[980px]">
              <div className="grid grid-cols-7 rounded-t-[22px] border border-black/5 bg-[#FFF8FA]">
                {weekDays.map((day) => (
                  <div
                    key={day}
                    className="border-r border-black/5 px-4 py-3 text-center text-[11px] font-black uppercase tracking-[0.16em] text-black/45 last:border-r-0"
                  >
                    {day}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 border-x border-b border-black/5">
                {monthGrid.map((date, index) => {
                  if (!date) {
                    return (
                      <div
                        key={`empty-${index}`}
                        className="min-h-[188px] border-r border-b border-black/5 bg-black/[0.02] p-3 last:border-r-0"
                      />
                    );
                  }

                  const items = bookingsByDay.get(localDateKey(date)) ?? [];
                  const isToday =
                    localDateKey(date) === localDateKey(new Date());

                  return (
                    <div
                      key={date.toISOString()}
                      className="min-h-[188px] border-r border-b border-black/5 bg-white p-3 last:border-r-0"
                    >
                      <div className="mb-3 flex items-center justify-between">
                        <span
                          className={`grid size-8 place-items-center rounded-full text-sm font-black ${isToday ? "bg-[#F4A9C6] text-white" : "text-[#171717]"}`}
                        >
                          {date.getDate()}
                        </span>
                        {items.length ? (
                          <span className="rounded-full bg-[#FFF1F5] px-2 py-1 text-[10px] font-black text-[#C66170]">
                            {items.length}
                          </span>
                        ) : null}
                      </div>

                      <div className="space-y-2">
                        {items.slice(0, 4).map((booking) => (
                          <button
                            key={booking.id}
                            type="button"
                            onClick={() => void openClientControlForBooking(booking)}
                            className="w-full rounded-[16px] border border-[#F0DCE3] bg-[#FFF9FB] px-2.5 py-2 text-left transition hover:border-[#EAA1BB] hover:bg-[#FFF1F6]"
                            title={`${booking.customerName}${booking.bookingStr ? ` - Ordine ${formatOrderCode(booking.bookingStr)}` : ""}`}
                          >
                            <p className="truncate text-[11px] font-black text-[#171717]">
                              {formatTime(booking.startDate)} ·{" "}
                              {renderGlowUp([booking])}{booking.customerName}
                            </p>
                            {booking.bookingStr ? (
                              <p className="mt-1 truncate text-[10px] font-bold text-[#C66170]">
                                Ordine {formatOrderCode(booking.bookingStr)}
                              </p>
                            ) : null}
                            <AppointmentNotePreviews
                              notes={getBookingNotePreviews(
                                booking,
                                paradiseNotes[booking.id] || booking.paradiseNote,
                                getBookingStatus(booking) === "COMPLETATO",
                                visitShopifyNotes[booking.id],
                              )}
                              compact
                            />
                          </button>
                        ))}
                        {items.length > 4 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAnchorDate(date);
                              setView("day");
                              const range = rangeForView("day", date);
                              setDateFilter({ mode: "custom", ...range });
                              navigateToAppointmentRange("day", date, range);
                            }}
                            className="w-full rounded-[14px] bg-black/[0.04] px-2.5 py-2 text-left text-[11px] font-bold text-black/45 transition hover:bg-black/[0.07]"
                          >
                            + {items.length - 4} altri
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {view === "week" ? (
          <div className="grid gap-4 lg:grid-cols-7">
            {weekGrid.map((date) => {
              const items = bookingsByDay.get(localDateKey(date)) ?? [];
              return (
                <div
                  key={date.toISOString()}
                  className="rounded-[22px] border border-black/5 bg-[#FFFCFD] p-4"
                >
                  <p className="text-[11px] font-black uppercase tracking-[0.16em] text-black/45">
                    {weekDays[(date.getDay() + 6) % 7]}
                  </p>
                  <p className="mt-1 text-lg font-black text-[#171717]">
                    {date.getDate()}
                  </p>
                  <div className="mt-4 space-y-2">
                    {items.length ? (
                      items.map((booking) => (
                        <button
                          key={booking.id}
                          type="button"
                          onClick={() => void openClientControlForBooking(booking)}
                          className="w-full rounded-[16px] border border-[#F0DCE3] bg-white px-3 py-2 text-left transition hover:border-[#EAA1BB] hover:bg-[#FFF8FB]"
                        >
                          <p className="truncate text-xs font-black text-[#171717]">
                            {formatTime(booking.startDate)} ·{" "}
                            {renderGlowUp([booking])}{booking.customerName}
                          </p>
                          <AppointmentNotePreviews
                            notes={getBookingNotePreviews(
                              booking,
                              paradiseNotes[booking.id] || booking.paradiseNote,
                              getBookingStatus(booking) === "COMPLETATO",
                              visitShopifyNotes[booking.id],
                            )}
                            compact
                          />
                        </button>
                      ))
                    ) : (
                      <p className="text-xs text-black/35">
                        Nessun appuntamento.
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {view === "day" ? (
          <div className="space-y-3">
            {!dayBookings.length ? (
              <div className="rounded-[22px] border border-dashed border-[#F1D7DD] bg-[#FFF8FB] p-4 text-sm font-bold text-[#A15062]">
                Nessun appuntamento nel giorno selezionato. Ti mostro i primi
                appuntamenti disponibili con questi filtri.
              </div>
            ) : null}
            {(dayBookings.length
              ? dayBookings
              : recentBookings.slice(0, appointmentsPageSize)
            ).length ? (
              (dayBookings.length
                ? dayBookings
                : recentBookings.slice(0, appointmentsPageSize)
              ).map((booking) => {
                const customerLines = getCustomerContactLines(booking);
                const status = getBookingStatus(booking);
                const notePreviews = getBookingNotePreviews(
                  booking,
                  paradiseNotes[booking.id] || booking.paradiseNote,
                  status === "COMPLETATO",
                  visitShopifyNotes[booking.id],
                );

                return (
                  <div
                    key={booking.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => void openClientControlForBooking(booking)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ")
                        void openClientControlForBooking(booking);
                    }}
                    className="grid w-full gap-4 rounded-[22px] border border-black/5 bg-[#FFFDFD] px-4 py-4 text-left transition hover:border-[#EAA1BB] hover:bg-[#FFF8FB] lg:grid-cols-[2fr_0.75fr_1.35fr_1.15fr_0.95fr] lg:items-center"
                  >
                    <div className="flex min-w-0 gap-4">
                      <div className="shrink-0">
                        <ServiceImage
                          title={booking.serviceTitle}
                          imageUrl={booking.serviceImageUrl}
                          compact
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-lg font-black text-[#171717]">
                          {renderGlowUp([booking])}{booking.customerName}
                        </p>
                        <p className="mt-1 truncate text-sm font-black uppercase text-[#C66170]">
                          {formatTime(booking.startDate)} ·{" "}
                          {booking.serviceTitle}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-bold text-black/50">
                          <span className="inline-flex items-center gap-1">
                            <CalendarDays className="size-3.5 text-[#C66170]" />
                            {formatDateTime(booking.startDate)}
                          </span>
                          {booking.bookingStr ? (
                            <span>
                              Ordine {formatOrderCode(booking.bookingStr)}
                            </span>
                          ) : null}
                          <span>
                            {booking.bookingType || "Regular booking"}
                          </span>
                        </div>
                        <AppointmentNotePreviews notes={notePreviews} />
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[#FAFAFA] p-3 lg:bg-transparent lg:p-0">
                      <p className="flex items-center gap-1 text-sm font-black text-[#171717]">
                        <CreditCard className="size-4 text-[#C66170]" />
                        {formatMoney(
                          booking.priceAmount,
                          booking.priceCurrency,
                        )}
                      </p>
                      <p className="mt-1 text-xs font-bold text-black/45">
                        Qta: {getQuantityLabel(booking)}
                      </p>
                    </div>

                    <div className="rounded-2xl bg-[#FAFAFA] p-3 lg:bg-transparent lg:p-0">
                      <p className="flex items-center gap-1 text-sm font-black text-[#171717]">
                        <UserRound className="size-4 text-[#C66170]" />
                        {renderGlowUp([booking])}{booking.customerName}
                      </p>
                      <p className="mt-1 flex items-center gap-1 truncate text-xs font-bold text-black/50">
                        <Phone className="size-3.5 text-black/35" />
                        <span className="truncate">
                          {customerLines.phone || "Nessun telefono"}
                        </span>
                      </p>
                      <p className="mt-1 flex items-center gap-1 truncate text-xs font-bold text-black/50">
                        <Mail className="size-3.5 text-black/35" />
                        <span className="truncate">
                          {customerLines.email || "Email non disponibile"}
                        </span>
                      </p>
                      {customerLines.answers.slice(0, 2).map((item, index) => (
                        <p
                          key={`${booking.id}-day-answer-${index}`}
                          className="mt-1 line-clamp-1 text-xs font-bold text-black/45"
                        >
                          {item.label}: {compactValue(item.value, 44)}
                        </p>
                      ))}
                    </div>

                    <div className="rounded-2xl bg-[#FAFAFA] p-3 lg:bg-transparent lg:p-0">
                      <p className="flex items-center gap-1 text-sm font-black text-[#171717]">
                        <UsersRound className="size-4 text-[#C66170]" />
                        {getBookingTeam(booking)
                          .map((mate) => mate.name)
                          .join(", ") || "Non assegnato"}
                      </p>
                      <p className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-black/45">
                        <MapPin className="size-3.5" />
                        {getSalonLabel(booking.inferredSalon)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                      {renderStatusControl(booking, true)}
                      {!booking.isCanceled ? (
                        <span
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-black ${appointmentStatusClasses[status]}`}
                        >
                          {appointmentStatusLabels[status]}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="rounded-[22px] border border-dashed border-black/10 bg-[#FFFCFD] p-5 text-sm font-bold text-black/45">
                Nessun appuntamento disponibile.
              </div>
            )}
          </div>
        ) : null}
      </section>

      <section className="overflow-hidden rounded-[28px] border border-black/5 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-black/5 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="grid size-12 place-items-center rounded-2xl bg-[#FFF1F6] text-[#C66170]">
              <CalendarCheck className="size-5" />
            </span>
            <div>
              <p className="text-[11px] font-black uppercase tracking-[0.2em] text-[#C66170]">
                {showCanceled ? "Annullati" : "Prenotazioni"}
              </p>
              <h3 className="mt-1 text-2xl font-black text-[#171717]">
                Lista appuntamenti
              </h3>
            </div>
          </div>
          <span className="rounded-full bg-[#F7F7F7] px-3 py-1 text-xs font-black text-black/55">
            {Math.min(visibleCount, recentBookings.length)} di{" "}
            {recentBookings.length}
          </span>
        </div>

        <div className="hidden grid-cols-[2.1fr_0.8fr_1.35fr_1.25fr_1fr_40px] gap-4 border-b border-black/5 bg-[#FBFBFB] px-5 py-3 text-[11px] font-black uppercase tracking-[0.16em] text-black/40 lg:grid">
          <span>Informazioni sulla prenotazione</span>
          <span>Prezzo e qta</span>
          <span>Cliente</span>
          <span>Compagno di squadra</span>
          <span>Stato</span>
          <span />
        </div>

        <div>
          {recentBookings.length ? (
            <div className="divide-y divide-black/5">
              {visibleRecentBookings.map((booking) => {
                const status = getBookingStatus(booking);
                const customerLines = getCustomerContactLines(booking);
                const notePreviews = getBookingNotePreviews(
                  booking,
                  paradiseNotes[booking.id] || booking.paradiseNote,
                  status === "COMPLETATO",
                  visitShopifyNotes[booking.id],
                );
                return (
                  <div
                    key={booking.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => void openClientControlForBooking(booking)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ")
                        void openClientControlForBooking(booking);
                    }}
                    className="grid w-full gap-4 px-5 py-5 text-left transition hover:bg-[#FFF8FB] lg:grid-cols-[2.1fr_0.8fr_1.35fr_1.25fr_1fr_40px] lg:items-center"
                  >
                    <div className="flex min-w-0 gap-4">
                      <div className="shrink-0">
                        <ServiceImage
                          title={booking.serviceTitle}
                          imageUrl={booking.serviceImageUrl}
                          compact
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-black uppercase text-[#171717]">
                          {booking.serviceTitle}
                        </p>
                        <p className="mt-1 truncate text-sm font-bold text-black/55">
                          {booking.bookingType || "Regular booking"}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-bold text-black/50">
                          <span className="inline-flex items-center gap-1">
                            <CalendarDays className="size-3.5" />
                            {formatDateTime(booking.startDate)}
                          </span>
                          {booking.bookingStr ? (
                            <span>
                              Ordine {formatOrderCode(booking.bookingStr)}
                            </span>
                          ) : null}
                        </div>
                        <AppointmentNotePreviews notes={notePreviews} />
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[#FAFAFA] p-3 lg:bg-transparent lg:p-0">
                      <p className="flex items-center gap-1 text-sm font-black text-[#171717]">
                        <CreditCard className="size-4 text-black/35" />
                        {formatMoney(
                          booking.priceAmount,
                          booking.priceCurrency,
                        )}
                      </p>
                      <p className="mt-1 text-xs font-bold text-black/45">
                        Qta: {getQuantityLabel(booking)}
                      </p>
                      {getPaymentLabel(booking) ? (
                        <span className="mt-2 inline-flex rounded-full border border-[#F1A7C3] bg-[#FFF1F6] px-2.5 py-1 text-[10px] font-black text-[#B9476D]">
                          {getPaymentLabel(booking)}
                        </span>
                      ) : null}
                      <p className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                        <CalendarCheck className="size-3.5" />
                        Prenotato
                      </p>
                    </div>

                    <div className="rounded-2xl bg-[#FAFAFA] p-3 lg:bg-transparent lg:p-0">
                      <p className="flex items-center gap-1 text-sm font-black text-[#171717]">
                        <UserRound className="size-4 text-black/35" />
                        {renderGlowUp([booking])}{booking.customerName}
                      </p>
                      <div className="mt-2 space-y-1 text-xs font-bold text-black/50">
                        <p className="flex items-center gap-1">
                          <Phone className="size-3.5 text-black/35" />
                          <span className="truncate">
                            {customerLines.phone || "Nessun telefono"}
                          </span>
                        </p>
                        <p className="flex items-center gap-1">
                          <Mail className="size-3.5 text-black/35" />
                          <span className="truncate">
                            {customerLines.email || "Email non disponibile"}
                          </span>
                        </p>
                        {customerLines.answers.map((item, index) => (
                          <p
                            key={`${booking.id}-answer-${index}`}
                            className="flex items-start gap-1"
                          >
                            <span className="mt-1 grid size-3.5 shrink-0 place-items-center rounded-full border border-black/10 text-[9px] text-black/45">
                              i
                            </span>
                            <span className="line-clamp-1">
                              {item.label}: {compactValue(item.value, 46)}
                            </span>
                          </p>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[#FAFAFA] p-3 lg:bg-transparent lg:p-0">
                      <p className="flex items-center gap-1 text-sm font-black text-[#171717]">
                        <UsersRound className="size-4 text-black/35" />
                        {getBookingTeam(booking)
                          .map((mate) => mate.name)
                          .join(", ") || "Non assegnato"}
                      </p>
                      <p className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-black/45">
                        <MapPin className="size-3.5" />
                        {getSalonLabel(booking.inferredSalon)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {renderStatusControl(booking, true)}
                      {!booking.isCanceled ? (
                        <span
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-black ${appointmentStatusClasses[status]}`}
                        >
                          {appointmentStatusLabels[status]}
                        </span>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        void openClientControlForBooking(booking);
                      }}
                      className="grid size-10 place-items-center rounded-full border border-black/5 bg-white text-black/45 transition hover:border-[#F1A7C3] hover:text-[#C66170]"
                      aria-label="Apri controllo cliente"
                    >
                      <MoreVertical className="size-5" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-5 text-sm font-bold text-black/45">
              Nessun appuntamento disponibile.
            </div>
          )}
        </div>
        {recentBookings.length > visibleRecentBookings.length ? (
          <div className="grid gap-3 border-t border-black/5 p-5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() =>
                setVisibleCount((current) => current + appointmentsPageSize)
              }
              className="w-full rounded-[18px] border border-black/8 bg-white px-4 py-3 text-sm font-black text-[#171717] transition hover:border-[#F1A7C3] hover:bg-[#FFF8FB]"
            >
              Carica altri {Math.min(appointmentsPageSize, recentBookings.length - visibleRecentBookings.length)}
            </button>
            <button
              type="button"
              onClick={() => setVisibleCount(recentBookings.length)}
              className="w-full rounded-[18px] bg-[#171717] px-4 py-3 text-sm font-black text-white transition hover:bg-[#D93B8F]"
            >
              Mostra tutti ({recentBookings.length})
            </button>
          </div>
        ) : null}
      </section>

      {false && clientControlOpen ? (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-5">
          <div className="flex max-h-[94vh] w-full max-w-[1500px] flex-col overflow-hidden rounded-[26px] border border-black/15 bg-[#FAFAFA] shadow-[0_30px_90px_rgba(0,0,0,0.35)]">
            <div className="flex items-start justify-between gap-4 border-b border-black/10 px-5 py-5 sm:px-7">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#E88AC5]">
                  Store manager
                </p>
                <h2 className="mt-1 text-2xl font-black text-[#171717] sm:text-3xl">
                  Appuntamenti e controllo cliente
                </h2>
                <p className="mt-1 text-xs font-semibold text-black/45">
                  Compila il controllo partendo dai dati dell'appuntamento.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <span className="rounded-full bg-[#171717] px-4 py-2 text-xs font-black text-white">
                    Crea appuntamento
                  </span>
                  <span className="rounded-full bg-black/5 px-4 py-2 text-xs font-black text-black/45">
                    Analytics
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={closeClientControl}
                className="grid size-11 shrink-0 place-items-center rounded-full border border-black/10 bg-white text-black shadow-sm transition hover:bg-black/[0.02] active:scale-95"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-7">
              <div className="rounded-[26px] border border-black/10 bg-white p-4 shadow-sm sm:p-5">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.18em] text-black/40">
                    Sede *
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {clientControlSalons.map((salon) => (
                      <button
                        key={salon.value}
                        type="button"
                        onClick={() =>
                          setClientControlForm((prev) => ({
                            ...prev,
                            salon: salon.value,
                            staffIds: [],
                          }))
                        }
                        className={[
                          "rounded-full border px-3 py-2 text-xs font-black transition",
                          clientControlForm.salon === salon.value
                            ? "border-[#E88AC5] bg-[#FCE5F3] text-[#B83D7F]"
                            : "border-black/10 bg-white text-black/55 hover:bg-black/[0.02]",
                        ].join(" ")}
                      >
                        {salon.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-5 grid gap-3 md:grid-cols-2">
                  <label className="block">
                    <span className="text-[10px] font-black uppercase tracking-[0.18em] text-black/40">
                      Nome cliente *
                    </span>
                    <input
                      value={clientControlForm.clientName}
                      onChange={(event) =>
                        setClientControlForm((prev) => ({
                          ...prev,
                          clientName: event.target.value,
                        }))
                      }
                      className="mt-1 h-12 w-full rounded-2xl border border-black/10 px-4 text-sm font-bold outline-none focus:border-[#E88AC5]"
                      placeholder="Nome cliente"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] font-black uppercase tracking-[0.18em] text-black/40">
                      Email cliente
                    </span>
                    <input
                      value={clientControlForm.email}
                      onChange={(event) =>
                        setClientControlForm((prev) => ({
                          ...prev,
                          email: event.target.value,
                        }))
                      }
                      className="mt-1 h-12 w-full rounded-2xl border border-black/10 px-4 text-sm font-bold outline-none focus:border-[#E88AC5]"
                      placeholder="email@esempio.com"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] font-black uppercase tracking-[0.18em] text-black/40">
                      Telefono cliente
                    </span>
                    <input
                      value={clientControlForm.phone}
                      onChange={(event) =>
                        setClientControlForm((prev) => ({
                          ...prev,
                          phone: event.target.value,
                        }))
                      }
                      className="mt-1 h-12 w-full rounded-2xl border border-black/10 px-4 text-sm font-bold outline-none focus:border-[#E88AC5]"
                      placeholder=""
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] font-black uppercase tracking-[0.18em] text-black/40">
                      Servizio prenotato
                    </span>
                    <input
                      value={clientControlForm.serviceTitle}
                      readOnly
                      className="mt-1 h-12 w-full rounded-2xl border border-black/10 bg-black/[0.02] px-4 text-sm font-bold text-black/60 outline-none"
                      placeholder="Servizio"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] font-black uppercase tracking-[0.18em] text-black/40">
                      Ordine Shopify
                    </span>
                    <input
                      value={clientControlForm.shopifyOrder}
                      onChange={(event) =>
                        setClientControlForm((prev) => ({
                          ...prev,
                          shopifyOrder: event.target.value,
                        }))
                      }
                      className="mt-1 h-12 w-full rounded-2xl border border-black/10 px-4 text-sm font-bold outline-none focus:border-[#E88AC5]"
                      placeholder="Numero ordine"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] font-black uppercase tracking-[0.18em] text-black/40">
                      Acconto pagato (€)
                    </span>
                    <input
                      inputMode="decimal"
                      value={clientControlForm.depositPaid}
                      readOnly
                      aria-readonly="true"
                      title="Importo acquisito automaticamente dall'ordine acconto"
                      className="mt-1 h-12 w-full cursor-not-allowed rounded-2xl border border-[#F4D3E2] bg-[#FFF0F6] px-4 text-sm font-black outline-none"
                      placeholder="Importato dall'ordine acconto"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] font-black uppercase tracking-[0.18em] text-black/40">
                      Pagato (€)
                    </span>
                    <input
                      inputMode="decimal"
                      value={clientControlForm.paid}
                      readOnly
                      className="mt-1 h-12 w-full cursor-not-allowed rounded-2xl border border-[#F4D3E2] bg-[#FFF0F6] px-4 text-sm font-black outline-none"
                      placeholder="Importato dal 2° ordine"
                    />
                  </label>
                  <label className="block md:col-span-2">
                    <span className="text-[10px] font-black uppercase tracking-[0.18em] text-black/40">
                      Testo nota Shopify
                    </span>
                    <textarea
                      value={clientControlForm.customNoteText}
                      onChange={(event) =>
                        setClientControlForm((prev) => ({
                          ...prev,
                          customNoteText: event.target.value,
                        }))
                      }
                      className="mt-1 min-h-24 w-full rounded-2xl border border-[#F3B5D4] bg-[#FFF8FC] p-3 text-sm font-semibold outline-none focus:border-[#E88AC5]"
                      placeholder="Scrivi qui la nota Shopify"
                    />
                  </label>
                </div>

                <div className="mt-5">
                  <p className="text-[10px] font-black uppercase tracking-[0.18em] text-black/40">
                    Collaboratrice del salone *
                  </p>
                  <div className="mt-2 grid max-h-44 gap-2 overflow-y-auto rounded-2xl border border-black/10 bg-black/[0.02] p-2 sm:grid-cols-2 md:grid-cols-4">
                    {clientControlLoading ? (
                      <p className="col-span-full p-3 text-center text-sm font-bold text-black/40">
                        Carico collaboratrici...
                      </p>
                    ) : filteredClientControlEmployees.length ? (
                      filteredClientControlEmployees.map((employee) => {
                        const selected = clientControlForm.staffIds.includes(
                          employee.id,
                        );
                        return (
                          <button
                            key={employee.id}
                            type="button"
                            onClick={() =>
                              setClientControlForm((prev) => ({
                                ...prev,
                                staffIds: selected ? [] : [employee.id],
                              }))
                            }
                            className={[
                              "rounded-xl border px-3 py-2 text-left text-xs font-black transition",
                              selected
                                ? "border-[#E88AC5] bg-[#FCE5F3] text-[#B83D7F]"
                                : "border-black/10 bg-white text-black/60 hover:bg-black/[0.02]",
                            ].join(" ")}
                          >
                            {employee.name}
                          </button>
                        );
                      })
                    ) : (
                      <p className="col-span-full p-3 text-center text-sm font-bold text-black/40">
                        Nessuna collaboratrice trovata per questa sede.
                      </p>
                    )}
                  </div>
                </div>

                {clientControlMessageForView ? (
                  <p
                    className={`mt-5 rounded-2xl px-4 py-3 text-sm font-black ${clientControlMessageForView.type === "success" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}
                  >
                    {clientControlMessageForView.text}
                  </p>
                ) : null}

                <button
                  type="button"
                  onClick={() => void submitClientControlForm()}
                  disabled={clientControlSubmitting || clientControlLoading || !clientControlHistoryLoaded}
                  className={`mt-5 h-13 w-full rounded-2xl px-5 py-4 text-sm font-black text-white shadow-lg transition active:scale-[0.99] disabled:opacity-60 ${clientControlLastSave === "confirmed" ? "bg-emerald-600 shadow-emerald-200" : "bg-[#E88AC5] shadow-pink-200"}`}
                >
                  {clientControlSubmitting
                    ? "Salvataggio..."
                    : clientControlLastSave === "confirmed"
                      ? "Salvato ✓"
                      : "Salva appuntamento"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {paymentMethodPrompt.open || paymentMethodNeedsChoice ? (
        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/60 p-4 backdrop-blur-md">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-method-title"
            className="w-full max-w-xl overflow-hidden rounded-[28px] border border-[#F1BED8] bg-white shadow-2xl"
          >
            <div className="border-b border-black/5 bg-[#FFF5FA] px-6 py-6 sm:px-8">
              <div className="flex items-start justify-between gap-5">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.22em] text-[#C05282]">
                    Metodo non rilevato
                  </p>
                  <h3 id="payment-method-title" className="mt-2 text-2xl font-black text-[#171717] sm:text-3xl">
                    Come ha pagato la cliente?
                  </h3>
                  <p className="mt-2 text-sm font-semibold leading-relaxed text-black/55">
                    Shopify non ha indicato chiaramente il metodo. Scegli quello effettivamente utilizzato per completare il controllo.
                  </p>
                </div>
                {!paymentMethodNeedsChoice ? (
                  <button
                    type="button"
                    onClick={() => setPaymentMethodPrompt({ open: false, gateways: [], resumeSubmit: false })}
                    className="grid size-10 shrink-0 place-items-center rounded-full border border-black/10 bg-white text-black/60 transition hover:bg-black/5 active:scale-95"
                    aria-label="Chiudi scelta metodo pagamento"
                  >
                    <X className="size-5" />
                  </button>
                ) : null}
              </div>
              {(paymentMethodPrompt.gateways.length
                ? paymentMethodPrompt.gateways
                : secondOrderDetails?.paymentGateways || []).length ? (
                <p className="mt-4 rounded-xl border border-[#F1BED8] bg-white px-4 py-3 text-xs font-bold text-black/55">
                  Informazione ricevuta da Shopify: {(paymentMethodPrompt.gateways.length
                    ? paymentMethodPrompt.gateways
                    : secondOrderDetails?.paymentGateways || []).join(", ")}
                </p>
              ) : null}
            </div>

            <div className="grid gap-3 p-6 sm:grid-cols-3 sm:p-8">
              {([
                { value: "CARTA" as const, label: "Carta", detail: "POS o carta", icon: CreditCard },
                { value: "SHOPIFY" as const, label: "Shopify", detail: "Pagamento online", icon: ShoppingBag },
                { value: "CONTANTI" as const, label: "Contanti", detail: "Pagamento cash", icon: Coins },
              ]).map((option) => {
                const Icon = option.icon;
                return (
                  <button
                    key={option.value}
                    type="button"
                    disabled={clientControlSubmitting}
                    onClick={() => {
                      const shouldResumeSubmit = paymentMethodPrompt.resumeSubmit;
                      setManualPaymentMethod(option.value);
                      setPaymentMethodPrompt({ open: false, gateways: [], resumeSubmit: false });
                      if (shouldResumeSubmit) void submitClientControlForm(option.value);
                    }}
                    className="group flex min-h-32 flex-col items-center justify-center rounded-2xl border border-black/10 bg-white px-4 py-5 text-center transition hover:border-[#D96B94] hover:bg-[#FFF5FA] active:scale-[0.98] disabled:opacity-50"
                  >
                    <span className="grid size-11 place-items-center rounded-full bg-[#FCE5F1] text-[#B83D7F] transition group-hover:bg-[#D96B94] group-hover:text-white">
                      <Icon className="size-5" />
                    </span>
                    <span className="mt-3 text-sm font-black text-[#171717]">{option.label}</span>
                    <span className="mt-1 text-[11px] font-bold text-black/45">{option.detail}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {selectedBookingForView ? (
        <div className="fixed inset-0 z-[90] bg-black/45 p-4 backdrop-blur-sm">
          <div className="mx-auto flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-[32px] bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-black/5 px-5 py-5">
              <div className="min-w-0">
                <p className="text-[11px] font-black uppercase tracking-[0.2em] text-[#C66170]">
                  Dettaglio appuntamento
                </p>
                <h3 className="mt-2 text-3xl font-black text-[#171717]">
                  {selectedBookingForView.customerName}
                </h3>
                <p className="mt-2 text-sm text-black/55">
                  {selectedBookingForView.serviceTitle}
                </p>
                <div className="mt-3">
                  <WhatsAppSheetNote booking={selectedBookingForView} always />
                </div>
                {selectedBookingForView.bookingStr ? (
                  <p className="mt-3 inline-flex rounded-full bg-[#FFF1F5] px-3 py-1 text-xs font-black text-[#C66170]">
                    Ordine Shopify {formatOrderCode(selectedBookingForView.bookingStr)}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setSelectedBookingId(null)}
                className="grid size-12 place-items-center rounded-full border border-black/5 bg-white text-black/60 transition hover:text-black"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="grid flex-1 gap-6 overflow-auto p-5 lg:grid-cols-[1.15fr_0.85fr] min-h-0">
              <div className="space-y-5">
                <ServiceImage
                  title={selectedBookingForView.serviceTitle}
                  imageUrl={selectedBookingForView.serviceImageUrl}
                />

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-[24px] border border-[#FFE2EC] bg-[#FFF7FA] p-4">
                    <p className="text-[11px] font-black uppercase tracking-[0.16em] text-[#C66170]">
                      Note Cowlendar
                    </p>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm font-semibold leading-6 text-[#5D4A42]">
                      {selectedBookingForView!.notesText?.trim() ||
                        cowlendarOrderNote?.trim() ||
                        "Nessuna nota presente in questo appuntamento."}
                    </p>
                  </div>
                  <div className="rounded-[24px] border border-[#FFE7D6] bg-[#FFF7F2] p-4">
                    <p className="text-[11px] font-black uppercase tracking-[0.16em] text-[#C67035]">
                      Note Shopify
                    </p>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm font-semibold leading-6 text-[#7C3E14]">
                      {selectedBookingForView!.bookingStr
                        ? shopifyNote?.trim() ||
                          "Nessuna nota presente su Shopify."
                        : "Nessun ordine Shopify collegato."}
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-[24px] border border-black/5 bg-[#FFFCFD] p-4">
                    <p className="text-[11px] font-black uppercase tracking-[0.16em] text-black/40">
                      Data e ora
                    </p>
                    <p className="mt-2 text-lg font-black text-[#171717]">
                      {formatDateTime(selectedBookingForView.startDate)}
                    </p>
                    <p className="mt-1 text-sm text-black/55">
                      Fine: {formatDateTime(selectedBookingForView.endDate)}
                    </p>
                  </div>
                  <div className="rounded-[24px] border border-black/5 bg-[#FFFCFD] p-4">
                    <p className="text-[11px] font-black uppercase tracking-[0.16em] text-black/40">
                      Salone / stato
                    </p>
                    <p className="mt-2 text-lg font-black text-[#171717]">
                      {getSalonLabel(selectedBookingForView.inferredSalon)}
                    </p>
                    <div className="mt-3">
                      {renderStatusControl(selectedBookingForView!)}
                    </div>
                    <div className="mt-3">
                      <WhatsAppSheetNote booking={selectedBookingForView} />
                    </div>
                    {renderStatusAudit(selectedBookingForView, "mt-2 text-xs font-bold text-black/40")}
                    {selectedBookingForView.sheetNote ? (
                      <div className="mt-3 rounded-2xl border border-black/5 bg-[#FFF6F7] p-3">
                        <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[#A15062]">
                          Nota conferma
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-xs font-semibold leading-5 text-[#5D4A42]">
                          {selectedBookingForView.sheetNote}
                        </p>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-[24px] border border-black/5 bg-white p-4">
                  <p className="text-[11px] font-black uppercase tracking-[0.16em] text-black/40">
                    Cliente
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-2xl bg-[#FAFAFA] p-3">
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-black/40">
                        Nome
                      </p>
                      <p className="mt-2 text-sm font-bold text-[#171717]">
                        {selectedBookingForView.customerName}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#FAFAFA] p-3">
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-black/40">
                        Telefono
                      </p>
                      <p className="mt-2 text-sm font-bold text-[#171717]">
                        {selectedBookingForView.customerPhone || "-"}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#FAFAFA] p-3 sm:col-span-2">
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-black/40">
                        Email
                      </p>
                      <p className="mt-2 break-all text-sm font-bold text-[#171717]">
                        {selectedBookingForView.customerEmail || "-"}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-[24px] border border-black/5 bg-white p-4">
                  <p className="text-[11px] font-black uppercase tracking-[0.16em] text-black/40">
                    Dettagli prenotazione
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-2xl bg-[#FAFAFA] p-3">
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-black/40">
                        Servizio
                      </p>
                      <p className="mt-2 text-sm font-bold text-[#171717]">
                        {selectedBookingForView.serviceTitle}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#FAFAFA] p-3">
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-black/40">
                        Importo
                      </p>
                      <p className="mt-2 text-sm font-bold text-[#171717]">
                        {formatMoney(
                          selectedBookingForView.priceAmount,
                          selectedBookingForView.priceCurrency,
                        )}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#FAFAFA] p-3">
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-black/40">
                        Tipo booking
                      </p>
                      <p className="mt-2 text-sm font-bold text-[#171717]">
                        {selectedBookingForView.bookingType || "-"}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#FAFAFA] p-3">
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-black/40">
                        Ordine Shopify
                      </p>
                      <p className="mt-2 text-sm font-bold text-[#171717]">
                        {formatOrderCode(selectedBookingForView.bookingStr)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-[24px] border border-black/5 bg-white p-4">
                  <p className="text-[11px] font-black uppercase tracking-[0.16em] text-black/40">
                    Note interne
                  </p>
                  <div className="mt-3 space-y-3">
                    <div className="rounded-2xl bg-[#FAFAFA] p-3">
                      <div className="flex items-center gap-2 mb-2">
                        <MessageSquare className="size-4 text-paradise-pink" />
                        <span className="text-xs font-black uppercase tracking-[0.16em] text-black/40">
                          Note e Commenti Condivisi
                        </span>
                      </div>

                      {loadingComments ? (
                        <div className="flex items-center gap-2 py-4 text-xs font-semibold text-black/40">
                          <Loader2 className="size-4 animate-spin text-paradise-pink" />
                          Caricamento commenti...
                        </div>
                      ) : (
                        <div className="space-y-3 max-h-60 overflow-y-auto pr-1 mb-4">
                          {(Array.isArray(dbComments) ? dbComments : []).map(
                            (c) => {
                              const isManager = c.user_role !== "DIPENDENTE";
                              const dateVal = c.created_at
                                ? new Date(c.created_at)
                                : new Date();
                              const isAdmin =
                                currentUser?.role === "ZERO" ||
                                currentUser?.role === "SUPER_ADMIN" ||
                                currentUser?.role === "ADMIN";
                              const isAuthor =
                                c.user_name === currentUser?.name;
                              const canDelete =
                                canManageAppointmentNotes &&
                                (isAdmin || isAuthor);

                              return (
                                <div
                                  key={c.id}
                                  className={`rounded-2xl p-3 text-xs leading-relaxed max-w-[85%] ${
                                    isManager
                                      ? "bg-paradise-softPink border border-paradise-pink/15 mr-auto text-left"
                                      : "bg-black/5 border border-black/5 ml-auto text-left"
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-3 mb-1">
                                    <div className="flex items-center gap-1 min-w-0">
                                      <span className="font-bold text-black truncate">
                                        {c.user_name} (
                                        {isManager ? "Direzione" : "Staff"})
                                      </span>
                                      {canDelete && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleDeleteComment(c.id)
                                          }
                                          className="p-1 text-black/30 hover:text-red-600 transition shrink-0"
                                          title="Elimina commento"
                                        >
                                          <Trash className="size-3" />
                                        </button>
                                      )}
                                    </div>
                                    <span className="text-[10px] text-black/40 shrink-0">
                                      {dateVal.toLocaleString("it-IT", {
                                        day: "numeric",
                                        month: "short",
                                        hour: "2-digit",
                                        minute: "2-digit",
                                      })}
                                    </span>
                                  </div>
                                  <p className="text-black/85 whitespace-pre-line">
                                    {c.stationOrder !== undefined && (
                                      <strong className="block mb-1">
                                        {c.stationOrder ? "Nota salone · Shopify " + c.stationOrder : "Nota salone · Collegamento Shopify da verificare"}
                                      </strong>
                                    )}
                                    {c.message}
                                  </p>
                                </div>
                              );
                            },
                          )}

                          {(!dbComments || dbComments.length === 0) && (
                            <p className="text-xs text-black/45 italic py-2">
                              Nessun commento condiviso. Scrivi una nota o
                              risposta qui sotto.
                            </p>
                          )}
                        </div>
                      )}

                      {canManageAppointmentNotes ? (
                        <form
                          onSubmit={handleAddComment}
                          className="flex gap-2"
                        >
                          <input
                            type="text"
                            value={newCommentText}
                            onChange={(e) => setNewCommentText(e.target.value)}
                            placeholder="Scrivi una nota condivisa..."
                            className="flex-1 h-9 rounded-xl border border-black/10 px-3 text-xs focus:border-paradise-pink bg-white text-black outline-none"
                            disabled={submittingComment}
                          />
                          <button
                            type="submit"
                            disabled={
                              submittingComment || !newCommentText.trim()
                            }
                            className="grid size-9 place-items-center rounded-xl bg-paradise-pink text-white hover:scale-105 active:scale-95 transition disabled:opacity-40"
                          >
                            {submittingComment ? (
                              <Loader2 className="size-4 animate-spin text-white" />
                            ) : (
                              <Send className="size-4" />
                            )}
                          </button>
                        </form>
                      ) : null}
                    </div>
                  </div>
                </div>

                {selectedBookingForView.extraDetails?.length ? (
                  <div className="rounded-[24px] border border-black/5 bg-white p-4">
                    <p className="text-[11px] font-black uppercase tracking-[0.16em] text-black/40">
                      Dati modulo Cowlendar
                    </p>
                    <div className="mt-3 space-y-4">
                      {detailEntries.formFields.length ? (
                        <div className="grid gap-3 sm:grid-cols-2">
                          {detailEntries.formFields.map((item, index) => (
                            <div
                              key={`${item.label}-${index}`}
                              className="rounded-2xl bg-[#FAFAFA] p-3"
                            >
                              <p className="text-xs font-black uppercase tracking-[0.16em] text-black/40">
                                {item.label}
                              </p>
                              <p className="mt-2 whitespace-pre-wrap break-words text-sm font-bold text-[#171717]">
                                {item.value}
                              </p>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {detailEntries.otherFields.length ? (
                        <details className="rounded-2xl border border-black/5 bg-[#FCFCFC] p-3">
                          <summary className="cursor-pointer text-sm font-black text-[#171717]">
                            Altri dettagli tecnici
                          </summary>
                          <div className="mt-3 grid gap-3 sm:grid-cols-2">
                            {detailEntries.otherFields.map((item, index) => (
                              <div
                                key={`${item.label}-${index}`}
                                className="rounded-2xl bg-white p-3"
                              >
                                <p className="text-xs font-black uppercase tracking-[0.16em] text-black/40">
                                  {item.label}
                                </p>
                                <p className="mt-2 whitespace-pre-wrap break-words text-sm font-bold text-[#171717]">
                                  {item.value}
                                </p>
                              </div>
                            ))}
                          </div>
                        </details>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="space-y-5">
                <div className="rounded-[24px] border border-black/5 bg-white p-4">
                  <div className="flex items-center gap-3">
                    <span className="grid size-11 place-items-center rounded-2xl bg-[#EAF7F1] text-[#2A8C69]">
                      <UsersRound className="size-5" />
                    </span>
                    <div>
                      <p className="text-[11px] font-black uppercase tracking-[0.16em] text-black/40">
                        Collaboratori
                      </p>
                      <h4 className="text-lg font-black text-[#171717]">
                        Assegnati a questo appuntamento
                      </h4>
                    </div>
                  </div>
                  <div className="mt-4 space-y-3">
                    {getBookingTeam(selectedBookingForView!).length ? (
                      getBookingTeam(selectedBookingForView!).map((mate) => (
                        <div
                          key={mate.id}
                          className="flex items-center gap-3 rounded-2xl border border-black/5 bg-[#FFFCFD] p-3"
                        >
                          <Avatar
                            name={mate.name}
                            photoUrl={mate.photoUrl}
                            size="size-12"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-black text-[#171717]">
                              {mate.name}
                            </p>
                            <p className="text-xs text-black/45">
                              {getSalonLabel(selectedBookingForView!.inferredSalon)}
                            </p>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="rounded-2xl border border-dashed border-black/10 p-4 text-sm text-black/45">
                        Nessun collaboratore assegnato.
                      </div>
                    )}
                  </div>
                  <div className="mt-4">
                    <ClientControlStaffPicker booking={selectedBookingForView!} />
                  </div>
                </div>

                <div className="rounded-[24px] border border-black/5 bg-white p-4">
                  <div className="flex items-center gap-3">
                    <span className="grid size-11 place-items-center rounded-2xl bg-[#FFF3E9] text-[#B77929]">
                      <CalendarDays className="size-5" />
                    </span>
                    <div>
                      <p className="text-[11px] font-black uppercase tracking-[0.16em] text-black/40">
                        Tracciamento
                      </p>
                      <h4 className="text-lg font-black text-[#171717]">
                        Creazione e aggiornamento
                      </h4>
                    </div>
                  </div>
                  <div className="mt-4 space-y-3">
                    <div className="rounded-2xl bg-[#FAFAFA] p-3">
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-black/40">
                        Creato
                      </p>
                      <p className="mt-2 text-sm font-bold text-[#171717]">
                        {formatDateTime(selectedBookingForView.createdAt)}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#FAFAFA] p-3">
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-black/40">
                        Aggiornato
                      </p>
                      <p className="mt-2 text-sm font-bold text-[#171717]">
                        {formatDateTime(selectedBookingForView.updatedAt)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-[24px] border border-black/5 bg-white p-4">
                  <div className="flex items-center gap-3">
                    <span className="grid size-11 place-items-center rounded-2xl bg-[#FFF1F5] text-[#C66170]">
                      <Clock3 className="size-5" />
                    </span>
                    <div>
                      <p className="text-[11px] font-black uppercase tracking-[0.16em] text-black/40">
                        Contatti rapidi
                      </p>
                      <h4 className="text-lg font-black text-[#171717]">
                        Informazioni utili
                      </h4>
                    </div>
                  </div>
                  <div className="mt-4 space-y-3">
                    <div className="flex items-center gap-3 rounded-2xl border border-black/5 bg-[#FFFCFD] p-3 text-sm text-[#171717]">
                      <Mail className="size-4 text-[#C66170]" />
                      <span className="break-all">
                        {selectedBookingForView.customerEmail ||
                          "Email non disponibile"}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 rounded-2xl border border-black/5 bg-[#FFFCFD] p-3 text-sm text-[#171717]">
                      <Phone className="size-4 text-[#C66170]" />
                      <span>
                        {selectedBookingForView.customerPhone ||
                          "Telefono non disponibile"}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {isPC && pcScreenLocked ? (
        <PcStaffLockScreen salon={salon} receptionMode={pcReceptionMode} onUnlock={handlePcUnlock} />
      ) : null}

      <AppointmentSignModal
        isOpen={signModalOpen}
        onClose={() => {
          setSignModalOpen(false);
          setPendingAction(null);
        }}
        onSign={handleSignConfirm}
        fallbackWorkers={corsoTeamOptions}
      />

    </div>
  );
}

function AgendaActivity({ message }: { message: string }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!message) { setVisible(false); return; }
    const timer = window.setTimeout(() => setVisible(true), 220);
    return () => window.clearTimeout(timer);
  }, [message]);
  if (!visible || !message) return null;
  return <div className="agenda-activity" role="status">
    <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />{message}
  </div>;
}
