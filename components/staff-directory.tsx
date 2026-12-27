"use client";
import { WorkforceFields, exportWorkforceExcel, type WorkforceData } from "./staff-workforce";
import { ResetPasswordEmail } from "./reset-password-email";
import { EmployeeInvite } from "./employee-invite";
import { departments } from "@/lib/mcp/schemas";
import "./contract-history.css";
import { PROFESSIONAL_LEVELS, readProfessionalLevel, type ProfessionalLevel } from "@/lib/professional-level";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { 
  Search, X, User, Phone, Mail, Calendar, Briefcase, 
  MapPin, ClipboardList, CheckCircle, Award, SlidersHorizontal, 
  Sparkles, Key, Shield, ToggleLeft, ToggleRight, ListCheck,
  Archive, Plus, Trash2, UserPlus, Printer, ExternalLink, Pencil,
  ChevronLeft, Copy, Check, HeartPulse, AlarmClock, Clock3, Umbrella, AlertTriangle
} from "lucide-react";
import { Badge, Button, Card, Field, Select } from "@/components/ui";
import { resolveDrivePhotoUrl } from "@/lib/photo-url";
import { cn } from "@/lib/utils";
import { EmployeeContractDocuments, type EmployeeContractDocument } from "@/components/employee-contract-documents";
import { calendarDaysBetween, shouldShowContractRenewalPopup } from "@/lib/contract-renewal-reminders";

type Employee = {
  workforceData?: WorkforceData;
  id: string;
  name: string;
  email: string;
  role: string;
  sedeId: string | null;
  location: string;
  active: boolean;
  hasPin: boolean;
  birthDate: string;
  fiscalCode: string;
  contractStart: string;
  contractEnd: string;
  photoUrl: string;
  whatsappPhone: string;
  mansione: string;
  department_key?: string | null;
  mcp_excluded?: boolean;
  professionalLevel?: ProfessionalLevel;
  employeeStatus: string;
  managerId: string | null;
  managerName: string;
  hrNotes: string;
  accessList: string[];
  iban?: string;
  contractType?: string;
  contractRenewalStatus?: string;
  contractHistory?: ContractHistoryItem[] | null;
  documents?: EmployeeContractDocument[];
  sicknessStats?: {
    totalDays: number;
    justifiedDays: number;
    unjustifiedDays: number;
  };
  lastEditedByName?: string | null;
  lastEditedAt?: string | null;
  attendanceToday?: {
    status: "PRESENTE" | "IN_PAUSA" | "USCITO" | "ASSENTE" | "ATTESO" | "RIPOSO" | "GIUSTIFICATO" | "NESSUN_TURNO" | "RITARDO_DA_APPROVARE" | "RITARDO_RIFIUTATO";
    absent: boolean;
    lateApprovalStatus?: "PENDING" | "REJECTED" | null;
    plannedStart: string | null;
    plannedEnd: string | null;
    firstEntry: string | null;
    elapsedMinutes: number;
  };
};

type ContractHistoryItem = {
  tipo?: string;
  startDate?: string;
  endDate?: string;
  status?: string;
  renewedAt?: string;
  note?: string;
  documentId?: string;
  documentTitle?: string;
  documentUrl?: string;
};

type ContractRow = {
  tipo: string;
  inizio: string;
  fine: string;
  stato: string;
  rinnovatoIl: string;
  scadenza: string;
  note: string;
  documentTitle?: string;
  documentUrl?: string;
  historyIndex?: number;
};

type ContractRenewalReminder = {
  employee: Employee;
  contractEnd: string;
  daysLeft: number;
  id: string;
};

function latestContractEnd(employee: Employee) {
  const dates = [
    employee.contractEnd,
    ...(employee.contractHistory ?? []).map((item) => item.endDate || ""),
  ].filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value));
  return dates.sort().at(-1) || "";
}

function romeTodayKey() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

type EmploymentHistoryEvent = {
  id: string;
  occurredAt: string;
  type: string;
  status: string;
  note: string;
  timeKnown?: boolean;
};

type EmploymentHistoryFilter = "ALL" | "CONTRACTS" | "REQUESTS" | "SICKNESS" | "ATTENDANCE" | "OTHER";

function matchesEmploymentHistoryFilter(event: EmploymentHistoryEvent, filter: EmploymentHistoryFilter) {
  if (filter === "ALL") return true;
  const type = event.type.toLowerCase();
  const status = event.status.toLowerCase();
  const isContract = type.includes("contratto") || type.includes("rinnovo");
  const isRequest = type.includes("richiesta") || type.includes("permesso") || type.includes("ferie") || type.includes("riposo");
  const isSickness = type.includes("malattia") || status.includes("giustificata");
  const isAttendance = type.includes("ritardo") || type.includes("timbratura") || status.includes("assente") || status.includes("ritardo");

  if (filter === "CONTRACTS") return isContract;
  if (filter === "REQUESTS") return isRequest;
  if (filter === "SICKNESS") return isSickness;
  if (filter === "ATTENDANCE") return isAttendance;
  return !isContract && !isRequest && !isSickness && !isAttendance;
}

function employmentHistoryBadgeClass(event: EmploymentHistoryEvent) {
  const status = event.status.toUpperCase();
  const type = event.type.toLowerCase();

  if (status.includes("APPROVATA")) {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (status.includes("NON GIUSTIFICATA")) {
    return "border-yellow-300 bg-yellow-100 text-yellow-800";
  }
  if (status.includes("GIUSTIFICATA")) {
    return "border-violet-300 bg-violet-100 text-violet-800";
  }
  if (type.includes("rientro pausa in ritardo")) {
    return "border-orange-300 bg-orange-100 text-orange-800";
  }
  if (status.includes("ASSENTE") || status.includes("RIFIUTATA") || status.includes("RITARDO")) {
    return "border-red-300 bg-red-100 text-red-700";
  }
  if (type.includes("contratto") || type.includes("rinnovo")) {
    return "border-pink-300 bg-pink-100 text-pink-800";
  }
  if (type.includes("richiesta")) {
    return "border-blue-200 bg-blue-50 text-blue-700";
  }
  if (status.includes("ATTIVO")) {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  return "border-slate-200 bg-slate-50 text-slate-700";
}

type Location = { id: string; name: string };
type Manager = { id: string; name: string; role: string };
type MonthlyStaffOverview = {
  monthLabel: string;
  absences: string[];
  holidays: string[];
  sickness: string[];
  late: string[];
  records: MonthlyOverviewRecord[];
};
type MonthlyOverviewMode = "ABSENCES" | "HOLIDAYS" | "SICKNESS" | "LATE";
type MonthlyOverviewRecord = {
  id: string;
  userId: string;
  personName: string;
  category: MonthlyOverviewMode;
  dateLabel: string;
  timeLabel: string;
  eventLabel: string;
  status: "GIUSTIFICATA" | "NON GIUSTIFICATA" | "IN ATTESA";
  note: string;
};

async function readJsonResponse(response: Response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { error: text };
  }
}

class SafetyErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; error: Error | null }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("ErrorBoundary caught an error", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 bg-rose-50 dark:bg-rose-950/20 text-rose-800 dark:text-rose-200 rounded-3xl border border-rose-200 dark:border-rose-900 space-y-4">
          <h3 className="text-lg font-bold">Si è verificato un errore nel modulo di modifica:</h3>
          <p className="text-sm font-semibold font-mono">{this.state.error?.toString()}</p>
          <pre className="text-xs font-mono whitespace-pre-wrap max-h-60 overflow-y-auto p-4 bg-black/5 dark:bg-black/40 rounded-xl">
            {this.state.error?.stack}
          </pre>
          <button 
            onClick={() => this.setState({ hasError: false, error: null })}
            className="px-4 py-2 bg-rose-600 text-white rounded-xl font-bold text-xs"
          >
            Riprova
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

const STATUS_OPTIONS = ["Attivo", "In prova", "Sospeso", "Ex dipendente"];
const ROLE_OPTIONS = [
  { value: "DIPENDENTE", label: "Dipendente" },
  { value: "MAGAZZINO", label: "Magazzino" },
  { value: "RESPONSABILE", label: "Responsabile" },
  { value: "ADMIN", label: "Admin" }
];
const ACCESS_PRESETS = [
  "/dashboard",
  "/profile",
  "/my-shifts",
  "/tasks",
  "/schedules",
  "/orders",
  "/appointments",
  "/cash",
  "/service-forms",
  "/documents",
  "/requests",
  "/malattie",
  "/notifications",
  "/social-calendar",
  "/client-control",
  "/attendance",
  "/work-hours",
  "/cedolini",
  "/invoices",
  "/refunds",
  "/tables",
];

const ACCESS_LABELS: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/profile": "Profilo",
  "/my-shifts": "I miei turni",
  "/tasks": "Task",
  "/schedules": "Planning",
  "/orders": "Ordini",
  "/appointments": "Appuntamenti",
  "/cash": "Cassa & transazioni",
  "/service-forms": "Moduli operativi",
  "/documents": "Documenti",
  "/requests": "Ferie e permessi",
  "/malattie": "Malattie",
  "/notifications": "Comunicazioni",
  "/social-calendar": "Programmazione Social",
  "/client-control": "Controllo Cliente",
  "/attendance": "Timbrature",
  "/work-hours": "Ore staff",
  "/cedolini": "Cedolini",
  "/invoices": "Fatture",
  "/refunds": "Rimborsi",
  "/tables": "Tabelle",
};

const DEFAULT_MANSIONI = [
  "Amministratore",
  "Assistenza",
  "Collaboratore",
  "Magazzino",
  "Parrucchiera",
  "Responsabile salone",
  "Sarta",
  "Social",
  "Vice responsabile salone"
];

const CONTRACT_TYPE_OPTIONS = [
  "Tempo indeterminato",
  "Tempo determinato",
  "Apprendistato",
  "Tirocinio / Stage",
  "Somministrazione",
  "Collaborazione / Partita IVA",
  "Altro",
];

export function StaffDirectory({
  initialStaff,
  locations,
  managers,
  userRole,
  focusEmployeeId,
  monthlyOverview,
}: {
  initialStaff: Employee[];
  locations: Location[];
  managers: Manager[];
  userRole: string;
  focusEmployeeId?: string | null;
  monthlyOverview: MonthlyStaffOverview;
}) {
  const router = useRouter();
  const canManageContractRenewals = userRole === "ZERO" || userRole === "SUPER_ADMIN" || userRole === "ADMIN";
  const createRoleOptions = userRole === "ADMIN"
    ? ROLE_OPTIONS.filter((option) => option.value !== "ADMIN")
    : ROLE_OPTIONS;
  const [staff, setStaff] = useState<Employee[]>(initialStaff);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterLocation, setFilterLocation] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterRole, setFilterRole] = useState("");
  const [filterManager, setFilterManager] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [archiveMode, setArchiveMode] = useState(false);
  const [expiryMode, setExpiryMode] = useState(false);
  const [monthlyOverviewMode, setMonthlyOverviewMode] = useState<MonthlyOverviewMode | null>(null);
  
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  
  const [isEditing, setIsEditing] = useState(false);
  const [showFullForm, setShowFullForm] = useState(false);
  const [editForm, setEditForm] = useState<Employee | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [pinConfirmInput, setPinConfirmInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [showRenewalForm, setShowRenewalForm] = useState(false);
  const [editingRenewalIndex, setEditingRenewalIndex] = useState<number | null>(null);
  const [renewalDraft, setRenewalDraft] = useState({ tipo: "Proroga", startDate: "", endDate: "", note: "", documentId: "" });
  const [stats, setStats] = useState<{
    jobs: { count: number; growth: number };
    hours: { count: number; growth: number };
    shifts: { count: number; growth: number };
  } | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [employmentHistory, setEmploymentHistory] = useState<EmploymentHistoryEvent[]>([]);
  const [loadingEmploymentHistory, setLoadingEmploymentHistory] = useState(false);
  const [employmentHistoryExpanded, setEmploymentHistoryExpanded] = useState(false);
  const [employmentHistoryFilter, setEmploymentHistoryFilter] = useState<EmploymentHistoryFilter>("ALL");
  const [copiedPhotoUrl, setCopiedPhotoUrl] = useState(false);
  const [teammateErrors, setTeammateErrors] = useState<Set<string>>(new Set());
  const [handledContractReminderIds, setHandledContractReminderIds] = useState<Set<string>>(new Set());
  const [contractRemindersReady, setContractRemindersReady] = useState(false);
  const [contractDecisionEmployeeId, setContractDecisionEmployeeId] = useState<string | null>(null);
  const [contractDecisionError, setContractDecisionError] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newEmployeeForm, setNewEmployeeForm] = useState<Partial<Employee> | null>(null);
  const [inviteUrl, setInviteUrl] = useState("");
  const [creationMessage, setCreationMessage] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [photoUploadingId, setPhotoUploadingId] = useState<string | null>(null);

  const todayKey = romeTodayKey();
  const contractRenewalReminders = staff.flatMap((employee): ContractRenewalReminder[] => {
    const contractEnd = latestContractEnd(employee);
    const daysLeft = contractEnd ? calendarDaysBetween(todayKey, contractEnd) : null;
    if (!shouldShowContractRenewalPopup({
      active: employee.active && employee.employeeStatus !== "Ex dipendente",
      daysLeft,
      renewalStatus: employee.contractRenewalStatus,
    }) || daysLeft === null) return [];
    return [{ employee, contractEnd, daysLeft, id: `${employee.id}:${contractEnd}` }];
  });
  const currentContractReminder = contractRemindersReady
    ? contractRenewalReminders.find((reminder) => !handledContractReminderIds.has(reminder.id)) || null
    : null;
  const contractPopupOpen = canManageContractRenewals && Boolean(currentContractReminder);

  useEffect(() => {
    const dismissed = new Set<string>();
    for (const reminder of contractRenewalReminders) {
      if (reminder.daysLeft <= 0) continue;
      const storageKey = `paradise:contract-renewal-popup:${reminder.id}:${todayKey}`;
      if (window.localStorage.getItem(storageKey) === "dismissed") dismissed.add(reminder.id);
    }
    setHandledContractReminderIds((current) => new Set([...current, ...dismissed]));
    setContractRemindersReady(true);
  // The reminder list is refreshed by server data; the date is intentionally fixed to the Rome calendar day.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff, todayKey]);

  useEffect(() => {
    if (!contractPopupOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [contractPopupOpen]);

  useEffect(() => {
    if (!isEditing && !showCreateModal) setStaff(initialStaff);
  }, [initialStaff, isEditing, showCreateModal]);


  useEffect(() => {
    if (isEditing && selectedEmployee?.id) {
      setLoadingStats(true);
      fetch(`/api/employees/${selectedEmployee.id}/stats`)
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (data) setStats(data);
        })
        .catch(err => console.error("Error loading stats:", err))
        .finally(() => setLoadingStats(false));
    }
  }, [isEditing, selectedEmployee?.id]);

  useEffect(() => {
    setEmploymentHistoryExpanded(false);
    setEmploymentHistoryFilter("ALL");
  }, [selectedEmployee?.id]);

  useEffect(() => {
    if (!isEditing || !selectedEmployee?.id) return;
    let active = true;
    setLoadingEmploymentHistory(true);
    fetch(`/api/employees/${selectedEmployee.id}/history`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Storico non disponibile.");
        return Array.isArray(data.events) ? data.events as EmploymentHistoryEvent[] : [];
      })
      .then((events) => {
        if (active) setEmploymentHistory(events);
      })
      .catch((error) => {
        console.error("Error loading employee history:", error);
        if (active) setEmploymentHistory([]);
      })
      .finally(() => {
        if (active) setLoadingEmploymentHistory(false);
      });
    return () => { active = false; };
  }, [isEditing, selectedEmployee?.id]);
  
  function syncRenewalDocumentInHistory(document: EmployeeContractDocument) {
    setEmploymentHistory((current) => {
      const withoutDocument = current.filter((event) => event.id !== `document-renewal-${document.id}`);
      const normalizedType = document.type.toUpperCase();
      if (!["CONTRATTO", "PROROGA", "RINNOVO"].includes(normalizedType)) return withoutDocument;
      const occurredAt = document.documentDate
        ? new Date(`${document.documentDate}T12:00:00.000Z`).toISOString()
        : document.createdAt;
      const event: EmploymentHistoryEvent = {
        id: `document-renewal-${document.id}`,
        occurredAt,
        type: normalizedType === "PROROGA" ? "Proroga contratto" : normalizedType === "CONTRATTO" ? "Contratto caricato" : "Rinnovo contratto",
        status: "REGISTRATA",
        note: `${document.title} · documento presente nell'archivio del dipendente.`,
        timeKnown: !document.documentDate,
      };
      return [...withoutDocument, event].sort((left, right) => new Date(right.occurredAt).getTime() - new Date(left.occurredAt).getTime());
    });
  }

  useEffect(() => {
    if (!focusEmployeeId) return;
    const employee = initialStaff.find((item) => item.id === focusEmployeeId);
    if (!employee) return;
    setSelectedEmployee(employee);
    setEditForm({ ...employee });
    setIsEditing(true);
  }, [focusEmployeeId, initialStaff]);

  const [mansioniList, setMansioniList] = useState<string[]>(DEFAULT_MANSIONI);
  const [customMansioneEdit, setCustomMansioneEdit] = useState(false);
  const [customMansioneCreate, setCustomMansioneCreate] = useState(false);

  useEffect(() => {
    fetch("/api/settings/roles/mansioni")
      .then(res => res.json())
      .then(data => {
        if (data && data.mansioni) {
          const fetched = Object.keys(data.mansioni).map(m => {
            return m.split(" ").map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(" ");
          });
          const merged = Array.from(new Set([...DEFAULT_MANSIONI, ...fetched])).sort();
          setMansioniList(merged);
        }
      })
      .catch(err => console.error("Error fetching mansioni:", err));
  }, []);

  useEffect(() => {
    if (!isEditing) {
      setCustomMansioneEdit(false);
    }
  }, [isEditing]);

  useEffect(() => {
    const editorOpen = Boolean(selectedEmployee && isEditing && editForm);
    document.documentElement.classList.toggle("staff-directory-editor-open", editorOpen);

    return () => {
      document.documentElement.classList.remove("staff-directory-editor-open");
    };
  }, [selectedEmployee, isEditing, editForm]);

  useEffect(() => {
    if (!showCreateModal) {
      setCustomMansioneCreate(false);
    }
  }, [showCreateModal]);

  const isAuthorizedToEdit = userRole === "ZERO" || userRole === "SUPER_ADMIN" || userRole === "ADMIN";
  const isArchivedEmployee = (emp: Employee) => !emp.active || emp.employeeStatus === "Ex dipendente";
  const archivedCount = staff.filter(isArchivedEmployee).length;
  const isUpcomingContractExpiry = (employee: Employee) => {
    if (isArchivedEmployee(employee) || !employee.contractEnd || employee.contractRenewalStatus === "RINNOVATO") return false;
    const end = new Date(`${employee.contractEnd}T23:59:59`);
    if (Number.isNaN(end.getTime())) return false;
    const now = new Date();
    const limit = new Date(now);
    limit.setDate(limit.getDate() + 30);
    return end.getTime() >= now.getTime() && end.getTime() <= limit.getTime();
  };

  const selectOverview = (mode: "active" | "former" | "expiring") => {
    setSearchQuery("");
    setFilterLocation("");
    setFilterRole("");
    setFilterManager("");
    setArchiveMode(mode === "former");
    setExpiryMode(mode === "expiring");
    setMonthlyOverviewMode(null);
    setFilterStatus(mode === "former" ? "Ex dipendente" : "");
  };

  const selectMonthlyOverview = (mode: MonthlyOverviewMode) => {
    setSearchQuery("");
    setFilterLocation("");
    setFilterRole("");
    setFilterManager("");
    setFilterStatus("");
    setArchiveMode(false);
    setExpiryMode(false);
    setMonthlyOverviewMode((current) => current === mode ? null : mode);
  };

  const dismissContractReminder = (reminder: ContractRenewalReminder) => {
    if (reminder.daysLeft > 0) {
      window.localStorage.setItem(`paradise:contract-renewal-popup:${reminder.id}:${todayKey}`, "dismissed");
    }
    setHandledContractReminderIds((current) => new Set(current).add(reminder.id));
    setContractDecisionError("");
  };

  const saveContractRenewalDecision = async (status: "RINNOVATO" | "NON_RINNOVATO") => {
    if (!currentContractReminder) return;
    const reminder = currentContractReminder;
    const employeeId = reminder.employee.id;
    setContractDecisionEmployeeId(employeeId);
    setContractDecisionError("");
    try {
      const response = await fetch(`/api/employees/${employeeId}/contract-renewal-status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || "Decisione sul rinnovo non salvata.");
      setStaff((current) => current.map((employee) => employee.id === employeeId
        ? { ...employee, contractRenewalStatus: status }
        : employee));
      setHandledContractReminderIds((current) => new Set(current).add(reminder.id));
      setSuccessMsg(status === "RINNOVATO"
        ? `Hai indicato che il contratto di ${reminder.employee.name} verrà rinnovato.`
        : `Hai indicato che il contratto di ${reminder.employee.name} non verrà rinnovato.`);
      window.setTimeout(() => setSuccessMsg(""), 4000);
    } catch (error) {
      setContractDecisionError(error instanceof Error ? error.message : "Decisione sul rinnovo non salvata.");
    } finally {
      setContractDecisionEmployeeId(null);
    }
  };

  // Filters
  const filteredStaff = staff.filter((emp) => {
    const archived = isArchivedEmployee(emp);
    if (archiveMode ? !archived : archived) return false;
    if (expiryMode && !isUpcomingContractExpiry(emp)) return false;
    const monthlyIds = monthlyOverviewMode === "ABSENCES"
      ? monthlyOverview.absences
      : monthlyOverviewMode === "HOLIDAYS"
        ? monthlyOverview.holidays
        : monthlyOverviewMode === "SICKNESS"
          ? monthlyOverview.sickness
          : monthlyOverviewMode === "LATE"
            ? monthlyOverview.late
            : null;
    if (monthlyIds && !monthlyIds.includes(emp.id)) return false;

    const fullName = emp.name.toLowerCase();
    const query = searchQuery.toLowerCase();
    
    const matchesSearch = fullName.includes(query) || 
      emp.email.toLowerCase().includes(query) || 
      emp.mansione.toLowerCase().includes(query);

    const matchesLocation = !filterLocation || emp.sedeId === filterLocation;
    const matchesStatus = !filterStatus || emp.employeeStatus === filterStatus;
    const matchesRole = !filterRole || emp.role === filterRole;
    const matchesManager = !filterManager || emp.managerId === filterManager;

    return matchesSearch && matchesLocation && matchesStatus && matchesRole && matchesManager;
  });
  const hasActiveDirectoryFilters = Boolean(
    searchQuery || filterLocation || filterStatus || filterRole || filterManager || expiryMode || monthlyOverviewMode
  );
  const clearDirectoryFilters = () => {
    setSearchQuery("");
    setFilterLocation("");
    setFilterStatus("");
    setFilterRole("");
    setFilterManager("");
    setExpiryMode(false);
    setMonthlyOverviewMode(null);
  };
  const openEmployeeProfile = (employee: Employee) => {
    setSelectedEmployee(employee);
    setIsEditing(true);
    setEditForm({ ...employee });
    resetRenewalForm();
    setPinInput("");
    setPinConfirmInput("");
    setPasswordInput("");
    setErrorMsg("");
    const isCustomRole = employee.mansione
      && !mansioniList.some((role) => role.toLowerCase() === employee.mansione.toLowerCase());
    setCustomMansioneEdit(Boolean(isCustomRole));
  };
  const visibleMonthlyRecords = monthlyOverviewMode
    ? monthlyOverview.records.filter((record) => record.category === monthlyOverviewMode)
    : [];

  async function printStaffListPdf() {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const rows = staff
      .filter((emp) => archiveMode ? isArchivedEmployee(emp) : !isArchivedEmployee(emp))
      .sort((a, b) => a.name.localeCompare(b.name));
    const generatedAt = new Intl.DateTimeFormat("it-IT", {
      day: "2-digit",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date());

    const columns = [
      { label: "Nome", x: 12, width: 42 },
      { label: "Mansione", x: 56, width: 32 },
      { label: "Salone", x: 90, width: 38 },
      { label: "Ruolo", x: 130, width: 28 },
      { label: "Telefono", x: 160, width: 32 },
      { label: "Email", x: 194, width: 48 },
      { label: "PIN", x: 244, width: 34 },
    ];

    function drawHeader(page: number) {
      doc.setFillColor(255, 214, 234);
      doc.rect(0, 0, 297, 22, "F");
      doc.setTextColor(31, 31, 31);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      doc.text("Paradise Staff Hub - Lista lavoratori", 12, 12);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(`${archiveMode ? "Archivio staff" : "Personale attivo"} - Generato ${generatedAt}`, 12, 18);
      doc.text(`Pagina ${page}`, 274, 18);
    }

    function cellText(value: string, width: number) {
      return doc.splitTextToSize(value || "-", width);
    }

    let page = 1;
    let y = 34;
    drawHeader(page);

    const drawTableHead = () => {
      doc.setFillColor(248, 239, 244);
      doc.rect(10, y - 6, 274, 9, "F");
      doc.setTextColor(120, 55, 80);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      columns.forEach((column) => doc.text(column.label.toUpperCase(), column.x, y));
      y += 8;
      doc.setTextColor(31, 31, 31);
      doc.setFont("helvetica", "normal");
    };

    drawTableHead();
    rows.forEach((emp, index) => {
      const pinInfo = emp.hasPin ? "Configurato" : "Da impostare";
      const values = [
        emp.name,
        emp.mansione || "Collaboratore",
        emp.location,
        emp.role.replace("_", " "),
        emp.whatsappPhone || "-",
        emp.email,
        pinInfo,
      ];
      const wrapped = values.map((value, valueIndex) => cellText(value, columns[valueIndex].width));
      const rowHeight = Math.max(8, ...wrapped.map((line) => line.length * 4.2));

      if (y + rowHeight > 194) {
        doc.addPage();
        page += 1;
        y = 34;
        drawHeader(page);
        drawTableHead();
      }

      if (index % 2 === 0) {
        doc.setFillColor(252, 249, 251);
        doc.rect(10, y - 5, 274, rowHeight, "F");
      }

      doc.setFontSize(8);
      wrapped.forEach((lines, valueIndex) => {
        doc.text(lines, columns[valueIndex].x, y, { maxWidth: columns[valueIndex].width });
      });
      y += rowHeight;
    });

    if (rows.length === 0) {
      doc.setFontSize(11);
      doc.text("Nessun lavoratore da stampare.", 12, y + 4);
    }

    doc.setProperties({ title: "Lista lavoratori Paradise" });
    doc.save(`paradise-lista-lavoratori-${archiveMode ? "archivio" : "attivi"}.pdf`);
  }

  // Handle Save Update
  async function handleSaveEmployee(e: React.FormEvent) {
    e.preventDefault();
    if (!editForm) return;
    setErrorMsg("");
    setSuccessMsg("");
    setSubmitting(true);

    if (pinInput && !/^\d{4,6}$/.test(pinInput)) {
      setErrorMsg("Il PIN deve essere composto da 4 a 6 numeri.");
      setSubmitting(false);
      return;
    }

    if (pinInput && pinInput !== pinConfirmInput) {
      setErrorMsg("La conferma PIN non corrisponde.");
      setSubmitting(false);
      return;
    }

    if (passwordInput && passwordInput.length < 8) {
      setErrorMsg("La password deve contenere almeno 8 caratteri.");
      setSubmitting(false);
      return;
    }

    try {
      const savedWorkforce = staff.find(person => person.id === editForm.id)?.workforceData;
      const changes = Object.entries(editForm.workforceData ?? {}).filter(
        ([key, value]) => savedWorkforce?.[key as keyof WorkforceData] !== value
      );
      const response = await fetch(`/api/employees/${editForm.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editForm.name,
          email: editForm.email,
          role: editForm.role,
          sedeId: editForm.sedeId,
          birthDate: editForm.birthDate || undefined,
          fiscalCode: editForm.fiscalCode || undefined,
          contractStart: editForm.contractStart || undefined,
          contractEnd: editForm.contractEnd || undefined,
          photoUrl: editForm.photoUrl || undefined,
          whatsappPhone: editForm.whatsappPhone || undefined,
          mansione: editForm.mansione || undefined,
          department_key: editForm.department_key,
          mcp_excluded: editForm.mcp_excluded,
          workforceData: changes.length ? Object.fromEntries(changes) : undefined,
          professionalLevel: editForm.professionalLevel || "",
          active: editForm.active,
          employeeStatus: editForm.employeeStatus,
          managerId: editForm.managerId || null,
          accessList: editForm.accessList,
          hrNotes: editForm.hrNotes || undefined,
          iban: editForm.iban || undefined,
          contractHistory: getContractHistory(editForm),
          contractType: editForm.contractType || "",
          contractRenewalStatus: editForm.contractRenewalStatus || "DA_VALUTARE",
          pin: pinInput || undefined,
          password: passwordInput || undefined
        })
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Errore durante il salvataggio.");
      }

      // Find location name
      const locName = locations.find((l) => l.id === data.sede_id)?.name ?? "Nessuna sede";
      const mgrName = managers.find((m) => m.id === data.manager_id)?.name ?? "";

      const updated: Employee = {
        ...editForm,
        id: data.id,
        name: data.name,
        email: data.email,
        role: data.role,
        sedeId: data.sede_id,
        location: locName,
        active: data.active,
        hasPin: Boolean(data.pinConfigured),
        birthDate: data.birth_date ? String(data.birth_date).slice(0, 10) : "",
        fiscalCode: data.fiscal_code ?? "",
        contractStart: data.contract_start ? String(data.contract_start).slice(0, 10) : "",
        contractEnd: data.contract_end ? String(data.contract_end).slice(0, 10) : "",
        photoUrl: data.photo_url ?? "",
        whatsappPhone: data.whatsapp_phone ?? "",
        mansione: data.mansione ?? "",
        department_key: data.department_key,
        mcp_excluded: data.mcp_excluded,
        professionalLevel: readProfessionalLevel(data.workforce_data),
        employeeStatus: data.employee_status,
        managerId: data.manager_id,
        managerName: mgrName,
        hrNotes: data.hr_notes ?? "",
        accessList: (data.access_list as string[]) ?? [],
        iban: data.iban ?? "",
        contractHistory: Array.isArray(data.contract_history) ? data.contract_history : [],
        contractType: data.workforce_data?.contractType ?? editForm.contractType ?? "",
        contractRenewalStatus: data.workforce_data?.contractRenewalStatus ?? editForm.contractRenewalStatus ?? "DA_VALUTARE",
        documents: editForm.documents ?? [],
        sicknessStats: editForm.sicknessStats,
      };

      setStaff((prev) => prev.map((emp) => emp.id === updated.id ? updated : emp));
      setSelectedEmployee(updated);
      setEditForm(updated);
      resetRenewalForm();
      setPinInput("");
      setPinConfirmInput("");
      setPasswordInput("");
      setSuccessMsg("Profilo dipendente aggiornato con successo!");
      setTimeout(() => setSuccessMsg(""), 3000);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const toggleAccessInEdit = (access: string) => {
    if (!editForm) return;
    setEditForm(prev => {
      if (!prev) return prev;
      const current = Array.isArray(prev.accessList) ? prev.accessList : [];
      const updated = current.includes(access)
        ? current.filter(a => a !== access)
        : [...current, access];
      return { ...prev, accessList: updated };
    });
  };

  const resetRenewalForm = () => {
    setShowRenewalForm(false);
    setEditingRenewalIndex(null);
    setRenewalDraft({ tipo: "Proroga", startDate: "", endDate: "", note: "", documentId: "" });
  };

  const getStatusTone = (status: string) => {
    switch (status) {
      case "Attivo": return "green";
      case "In prova": return "gold";
      case "Sospeso": return "pink";
      default: return "dark";
    }
  };

  async function handleCreateEmployee(e: React.FormEvent) {
    e.preventDefault();
    if (!newEmployeeForm) return;
    setErrorMsg("");
    setCreationMessage("");
    setSubmitting(true);

    if (pinInput && !/^\d{4,6}$/.test(pinInput)) {
      setErrorMsg("Il PIN deve essere composto da 4 a 6 numeri.");
      setSubmitting(false);
      return;
    }

    if (pinInput && pinInput !== pinConfirmInput) {
      setErrorMsg("La conferma PIN non corrisponde.");
      setSubmitting(false);
      return;
    }

    try {
      const response = await fetch("/api/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newEmployeeForm.name,
          email: newEmployeeForm.email,
          role: newEmployeeForm.role,
          sedeId: newEmployeeForm.sedeId || null,
          birthDate: newEmployeeForm.birthDate || undefined,
          fiscalCode: newEmployeeForm.fiscalCode || undefined,
          contractStart: newEmployeeForm.contractStart || undefined,
          contractEnd: newEmployeeForm.contractEnd || undefined,
          photoUrl: newEmployeeForm.photoUrl || undefined,
          whatsappPhone: newEmployeeForm.whatsappPhone || undefined,
          mansione: newEmployeeForm.mansione || undefined,
          department_key: newEmployeeForm.department_key,
          mcp_excluded: newEmployeeForm.mcp_excluded,
          workforceData: newEmployeeForm.workforceData,
          professionalLevel: newEmployeeForm.professionalLevel || "",
          active: newEmployeeForm.active !== false,
          employeeStatus: newEmployeeForm.employeeStatus || "Attivo",
          managerId: newEmployeeForm.managerId || null,
          accessList: newEmployeeForm.accessList || [],
          hrNotes: newEmployeeForm.hrNotes || undefined,
          iban: newEmployeeForm.iban || undefined,
          pin: pinInput || undefined,
        })
      });

      const data = await readJsonResponse(response);
      if (!response.ok || !data) {
        throw new Error(data?.error || "Errore durante la creazione del dipendente.");
      }

      const locName = locations.find((l) => l.id === data.sede_id)?.name ?? "Nessuna sede";
      const mgrName = managers.find((m) => m.id === data.manager_id)?.name ?? "";

      const created: Employee = {
        workforceData: newEmployeeForm.workforceData,
        id: data.id,
        name: data.name,
        email: data.email,
        role: data.role,
        sedeId: data.sede_id,
        location: locName,
        active: data.active,
        hasPin: Boolean(data.pinConfigured),
        birthDate: data.birth_date ? String(data.birth_date).slice(0, 10) : "",
        fiscalCode: data.fiscal_code ?? "",
        contractStart: data.contract_start ? String(data.contract_start).slice(0, 10) : "",
        contractEnd: data.contract_end ? String(data.contract_end).slice(0, 10) : "",
        photoUrl: data.photo_url ?? "",
        whatsappPhone: data.whatsapp_phone ?? "",
        mansione: data.mansione ?? "",
        department_key: data.department_key,
        mcp_excluded: data.mcp_excluded,
        professionalLevel: readProfessionalLevel(data.workforce_data),
        employeeStatus: data.employee_status || "Attivo",
        managerId: data.manager_id,
        managerName: mgrName,
        hrNotes: data.hr_notes ?? "",
        accessList: (data.access_list as string[]) ?? [],
        iban: data.iban ?? "",
        sicknessStats: { totalDays: 0, justifiedDays: 0, unjustifiedDays: 0 },
      };

      setStaff((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      
      const emailText = data.emailStatus?.skipped
        ? "Email non inviata. " + (data.generatedPin ? "PIN personale per il tablet " + data.generatedPin : "")
        : "Invito personale inviato via email.";
      setInviteUrl(data.activationUrl || "");
      setCreationMessage(emailText);
      setNewEmployeeForm(null);
      setPinInput("");
      setPinConfirmInput("");
      setPasswordInput("");
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const toggleAccessInCreate = (access: string) => {
    if (!newEmployeeForm) return;
    setNewEmployeeForm(prev => {
      if (!prev) return prev;
      const current = Array.isArray(prev.accessList) ? prev.accessList : [];
      const updated = current.includes(access)
        ? current.filter(a => a !== access)
        : [...current, access];
      return { ...prev, accessList: updated };
    });
  };

  async function handleStaffPhotoUpload(employeeId: string, file?: File) {
    if (!file) return;

    setErrorMsg("");
    setSuccessMsg("");
    setPhotoUploadingId(employeeId);

    try {
      const formData = new FormData();
      formData.append("photo", file);
      const response = await fetch(`/api/staff/${employeeId}/photo`, {
        method: "POST",
        body: formData,
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Caricamento foto non riuscito.");
      }

      const photoUrl = data.photoUrl || "";
      setStaff((prev) => prev.map((emp) => emp.id === employeeId ? { ...emp, photoUrl } : emp));
      setSelectedEmployee((prev) => prev?.id === employeeId ? { ...prev, photoUrl } : prev);
      setEditForm((prev) => prev?.id === employeeId ? { ...prev, photoUrl } : prev);
      setSuccessMsg("Foto lavoratore caricata su Google Drive e collegata al profilo.");
      setTimeout(() => setSuccessMsg(""), 3500);
    } catch (err: any) {
      setErrorMsg(err.message || "Caricamento foto non riuscito.");
    } finally {
      setPhotoUploadingId(null);
    }
  }

  const Toggle = ({ checked, onChange }: { checked: boolean; onChange: () => void }) => (
    <button
      type="button"
      onClick={onChange}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none",
        checked ? "bg-[#d946ef]" : "bg-zinc-200"
      )}
    >
      <span
        className={cn(
          "pointer-events-none inline-block size-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out",
          checked ? "translate-x-5" : "translate-x-0"
        )}
      />
    </button>
  );

  const formatContractDate = (date: Date | string) => {
    const parsed = date instanceof Date ? date : new Date(date);
    return isNaN(parsed.getTime()) ? "—" : parsed.toLocaleDateString("it-IT");
  };

  const formatDateInput = (date: Date) => date.toISOString().slice(0, 10);

  const getDaysLabel = (date: Date) => {
    const days = Math.ceil((date.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    if (days < 0) return "—";
    if (days === 0) return "Oggi";
    return `Tra ${days} giorni`;
  };

  const getContractHistory = (employee: Employee | null) => {
    return Array.isArray(employee?.contractHistory) ? employee.contractHistory : [];
  };

  const buildContractsList = (startStr?: string, endStr?: string, history: ContractHistoryItem[] = [], documents: EmployeeContractDocument[] = []): ContractRow[] => {
    if (!startStr) return [];
    const start = new Date(startStr);
    const end = endStr ? new Date(endStr) : null;
    if (isNaN(start.getTime())) return [];

    const list: ContractRow[] = [];
    const daysLeft = end ? Math.ceil((end.getTime() - Date.now()) / (1000 * 60 * 60 * 24)) : null;

    list.push({
      tipo: "Assunzione iniziale",
      inizio: formatContractDate(start),
      fine: end ? formatContractDate(end) : "Indeterminato",
      stato: daysLeft === null || daysLeft >= 0 ? "Attivo" : "Completato",
      rinnovatoIl: "—",
      scadenza: daysLeft === null ? "—" : daysLeft < 0 ? "—" : daysLeft === 0 ? "Scade oggi" : `Tra ${daysLeft} giorni`,
      note: "Contratto corrente"
    });

    history.forEach((item, historyIndex) => {
      const renewalEnd = item.endDate ? new Date(item.endDate) : null;
      const linkedDocument = documents.find((document) => document.id === item.documentId);
      list.push({
        tipo: item.tipo || "Rinnovo",
        inizio: item.startDate ? formatContractDate(item.startDate) : "—",
        fine: item.endDate ? formatContractDate(item.endDate) : "—",
        stato: item.status || "Pianificato",
        rinnovatoIl: item.renewedAt ? formatContractDate(item.renewedAt) : "—",
        scadenza: renewalEnd && !isNaN(renewalEnd.getTime()) ? getDaysLabel(renewalEnd) : "—",
        note: item.note || "Da confermare",
        documentTitle: linkedDocument?.title || item.documentTitle,
        documentUrl: linkedDocument?.fileUrl || item.documentUrl,
        historyIndex
      });
    });

    return list;
  };

  const getSuggestedRenewalDates = (employee: Employee) => {
    const history = getContractHistory(employee);
    const lastEnd = history.length > 0 ? history[history.length - 1].endDate : employee.contractEnd;

    if (!lastEnd) return { startDate: "", endDate: "" };

    const nextStart = new Date(lastEnd);
    if (isNaN(nextStart.getTime())) return { startDate: "", endDate: "" };

    nextStart.setDate(nextStart.getDate() + 1);
    const nextEnd = new Date(nextStart);
    nextEnd.setFullYear(nextStart.getFullYear() + 1);
    nextEnd.setDate(nextEnd.getDate() - 1);

    return {
      startDate: formatDateInput(nextStart),
      endDate: formatDateInput(nextEnd)
    };
  };

  const openRenewalForm = () => {
    if (!editForm) return;
    const suggested = getSuggestedRenewalDates(editForm);
    setRenewalDraft({
      tipo: "Proroga",
      startDate: suggested.startDate,
      endDate: suggested.endDate,
      note: "Da confermare",
      documentId: "",
    });
    setShowRenewalForm(true);
    setEditingRenewalIndex(null);
    setErrorMsg("");
  };

  const openRenewalEditForm = (historyIndex: number) => {
    if (!editForm) return;
    const item = getContractHistory(editForm)[historyIndex];
    if (!item) return;
    setRenewalDraft({
      tipo: item.tipo || "Proroga",
      startDate: item.startDate || "",
      endDate: item.endDate || "",
      note: item.note || "",
      documentId: item.documentId || "",
    });
    setEditingRenewalIndex(historyIndex);
    setShowRenewalForm(true);
    setErrorMsg("");
    setSuccessMsg("");
  };

  const planContractRenewal = async () => {
    if (!editForm) return;
    if (!renewalDraft.startDate || !renewalDraft.endDate) {
      setErrorMsg("Inserisci data inizio e data fine del rinnovo.");
      return;
    }

    const nextStart = new Date(renewalDraft.startDate);
    const nextEnd = new Date(renewalDraft.endDate);
    if (isNaN(nextStart.getTime()) || isNaN(nextEnd.getTime())) {
      setErrorMsg("Le date del rinnovo non sono valide.");
      return;
    }

    if (nextEnd < nextStart) {
      setErrorMsg("La data fine rinnovo deve essere successiva alla data inizio.");
      return;
    }
    const linkedDocument = (editForm.documents ?? []).find((document) => document.id === renewalDraft.documentId);
    if (!linkedDocument) {
      setErrorMsg("Seleziona il documento della proroga o del rinnovo.");
      return;
    }

    const historyItem: ContractHistoryItem = {
      tipo: renewalDraft.tipo,
      startDate: renewalDraft.startDate,
      endDate: renewalDraft.endDate,
      status: "Registrata",
      renewedAt: editingRenewalIndex === null
        ? new Date().toISOString()
        : getContractHistory(editForm)[editingRenewalIndex]?.renewedAt || new Date().toISOString(),
      note: renewalDraft.note.trim() || "Documento collegato",
      documentId: linkedDocument.id,
      documentTitle: linkedDocument.title,
      documentUrl: linkedDocument.fileUrl,
    };
    const currentHistory = getContractHistory(editForm);
    const historyIndex = editingRenewalIndex ?? currentHistory.length;
    const nextHistory: ContractHistoryItem[] = editingRenewalIndex === null
      ? [...currentHistory, historyItem]
      : currentHistory.map((item, index) => index === editingRenewalIndex ? historyItem : item);
    const nextEmployee = { ...editForm, contractHistory: nextHistory, contractRenewalStatus: "DA_VALUTARE" };
    setSubmitting(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const response = await fetch(`/api/employees/${editForm.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: nextEmployee.name,
          email: nextEmployee.email,
          role: nextEmployee.role,
          sedeId: nextEmployee.sedeId,
          birthDate: nextEmployee.birthDate || undefined,
          fiscalCode: nextEmployee.fiscalCode || undefined,
          contractStart: nextEmployee.contractStart || undefined,
          contractEnd: nextEmployee.contractEnd || undefined,
          photoUrl: nextEmployee.photoUrl || undefined,
          whatsappPhone: nextEmployee.whatsappPhone || undefined,
          mansione: nextEmployee.mansione || undefined,
          department_key: nextEmployee.department_key,
          mcp_excluded: nextEmployee.mcp_excluded,
          active: nextEmployee.active,
          employeeStatus: nextEmployee.employeeStatus,
          managerId: nextEmployee.managerId || null,
          accessList: nextEmployee.accessList,
          hrNotes: nextEmployee.hrNotes || undefined,
          iban: nextEmployee.iban || undefined,
          contractHistory: nextHistory,
          contractType: nextEmployee.contractType || "",
          contractRenewalStatus: "DA_VALUTARE",
        }),
      });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || "Proroga non salvata.");
      setEditForm(nextEmployee);
      setSelectedEmployee(nextEmployee);
      setStaff((current) => current.map((employee) => employee.id === nextEmployee.id ? nextEmployee : employee));
      setEmploymentHistory((current) => {
        const eventId = `contract-renewal-${historyIndex}`;
        const withoutPrevious = current.filter((event) => event.id !== eventId && event.id !== `document-renewal-${linkedDocument.id}`);
        const event: EmploymentHistoryEvent = {
          id: eventId,
          occurredAt: new Date(`${renewalDraft.startDate}T12:00:00.000Z`).toISOString(),
          type: renewalDraft.tipo === "Proroga" ? "Proroga contratto" : renewalDraft.tipo === "Contratto" ? "Nuovo contratto" : "Rinnovo contratto",
          status: "REGISTRATA",
          note: renewalDraft.note.trim() || `Documento collegato: ${linkedDocument.title}.`,
          timeKnown: false,
        };
        return [...withoutPrevious, event].sort((left, right) => new Date(right.occurredAt).getTime() - new Date(left.occurredAt).getTime());
      });
      setShowRenewalForm(false);
      setEditingRenewalIndex(null);
      setRenewalDraft({ tipo: "Proroga", startDate: "", endDate: "", note: "", documentId: "" });
      setSuccessMsg(`${renewalDraft.tipo} ${editingRenewalIndex === null ? "salvata" : "modificata"} e collegata al documento ${linkedDocument.title}.`);
      setTimeout(() => setSuccessMsg(""), 4000);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "Proroga non salvata.");
    } finally {
      setSubmitting(false);
    }
  };

  const deleteContractRenewal = (historyIndex: number) => {
    const confirmed = window.confirm("Vuoi eliminare questo rinnovo pianificato?");
    if (!confirmed) return;

    setEditForm((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        contractHistory: getContractHistory(prev).filter((_, index) => index !== historyIndex)
      };
    });
  };

  const renderFullscreenEditor = () => {
    if (!editForm) return null;

    const contracts = buildContractsList(editForm.contractStart, editForm.contractEnd, getContractHistory(editForm), editForm.documents ?? []);
    const currentContractEvent = employmentHistory.find((event) => {
      const type = event.type.toLowerCase();
      return type.includes("contratto") || type.includes("proroga") || type.includes("rinnovo");
    }) ?? null;
    const compactEmploymentHistory = [
      ...(currentContractEvent ? [currentContractEvent] : []),
      ...employmentHistory.filter((event) => event.id !== currentContractEvent?.id).slice(0, 3),
    ];
    const filteredEmploymentHistory = employmentHistory.filter((event) => matchesEmploymentHistoryFilter(event, employmentHistoryFilter));
    const visibleEmploymentHistory = employmentHistoryExpanded ? filteredEmploymentHistory : compactEmploymentHistory;

    const PLATFORMS = [
      { key: "dashboard", label: "Dashboard", val: "/dashboard" },
      { key: "profile", label: "Profilo", val: "/profile" },
      { key: "my-shifts", label: "I miei turni", val: "/my-shifts" },
      { key: "tasks", label: "Task", val: "/tasks" },
      { key: "schedules", label: "Planning", val: "/schedules" },
      { key: "orders", label: "Ordini", val: "/orders" },
      { key: "appointments", label: "Appuntamenti", val: "/appointments" },
      { key: "cash", label: "Cassa & transazioni", val: "/cash" },
      { key: "service-forms", label: "Moduli operativi", val: "/service-forms" },
      { key: "documents", label: "Documenti", val: "/documents" },
      { key: "requests", label: "Ferie e permessi", val: "/requests" },
      { key: "malattie", label: "Malattie", val: "/malattie" },
      { key: "notifications", label: "Notifiche", val: "/notifications" },
      { key: "social-calendar", label: "Programmazione Social", val: "/social-calendar" },
      { key: "client-control", label: "Controllo Cliente", val: "/client-control" },
      { key: "attendance", label: "Timbrature", val: "/attendance" },
      { key: "work-hours", label: "Ore staff", val: "/work-hours" },
      { key: "cedolini", label: "Cedolini", val: "/cedolini" },
      { key: "invoices", label: "Fatture", val: "/invoices" },
      { key: "refunds", label: "Rimborsi", val: "/refunds" },
      { key: "tables", label: "Tabelle", val: "/tables" },
    ];

    const copyPhotoUrl = () => {
      if (editForm.photoUrl) {
        navigator.clipboard.writeText(editForm.photoUrl);
        setCopiedPhotoUrl(true);
        setTimeout(() => setCopiedPhotoUrl(false), 2000);
      }
    };

    return (
      <div className="staff-profile-editor w-full min-h-screen bg-[linear-gradient(135deg,#fff8fc_0%,#f8f3f6_48%,#fff_100%)] text-[#171717] pb-12 animate-in fade-in duration-200">
        <style dangerouslySetInnerHTML={{__html: `
          .staff-directory-editor-open main > header {
            display: none !important;
          }
          .staff-directory-editor-open main > div:first-child {
            margin-bottom: 0.25rem !important;
          }
          .staff-directory-editor-open main {
            padding-top: 0 !important;
          }
          .staff-directory-editor-open .staff-profile-editor {
            background: transparent !important;
          }
        `}} />
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pt-1">
          <button
            type="button"
            onClick={() => {
              setIsEditing(false);
              setSelectedEmployee(null);
              resetRenewalForm();
            }}
            className="group inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-neutral-400 hover:text-black transition duration-200"
          >
            <ChevronLeft className="size-4 shrink-0 transition-transform group-hover:-translate-x-1" />
            Torna all'elenco
          </button>
        </div>

        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-8 mt-3 w-full min-w-0 overflow-hidden">
          <div className="grid min-w-0 w-full gap-5 rounded-[24px] border border-[#F4E3EA] bg-white p-4 shadow-[0_14px_40px_rgba(104,62,79,0.07)] sm:p-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.75fr)_auto] lg:items-center">
            <div className="flex min-w-0 flex-col items-center gap-4 text-center sm:flex-row sm:items-start sm:text-left">
              <div className="relative size-20 sm:size-24 rounded-[22px] overflow-hidden border-2 border-[#e6dcd4] bg-neutral-100 flex items-center justify-center text-2xl font-black text-neutral-800 shadow-md group shrink-0">
                {editForm.photoUrl ? (
                  <img src={resolveDrivePhotoUrl(editForm.photoUrl)} alt={editForm.name} className="size-full object-cover" />
                ) : (
                  editForm.name.slice(0, 2).toUpperCase()
                )}
                <label className="absolute inset-0 bg-black/45 flex items-center justify-center text-white text-[9px] font-black uppercase tracking-wider opacity-0 group-hover:opacity-100 transition duration-200 cursor-pointer text-center px-1">
                  <span>{photoUploadingId === editForm.id ? "Carico..." : "Carica foto"}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={photoUploadingId === editForm.id}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleStaffPhotoUpload(editForm.id, file);
                    }}
                  />
                </label>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-neutral-900 break-words">{editForm.name}</h1>
                  <span className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shadow-2xs",
                    editForm.active ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-red-50 text-red-800 border border-red-200"
                  )}>
                    <span className={cn("size-1.5 rounded-full", editForm.active ? "bg-emerald-500 animate-pulse" : "bg-red-500")} />
                    {editForm.active ? "Attivo" : "Disattivato"}
                  </span>
                </div>

                <p className="mt-0.5 text-sm font-semibold capitalize text-neutral-500">{editForm.mansione || "Nessuna mansione specificata"}</p>

                <div className="mt-3 grid gap-2 text-left text-xs font-semibold text-neutral-600 sm:grid-cols-2">
                  {editForm.email && (
                    <span className="flex min-w-0 items-center gap-2 rounded-xl bg-neutral-50 px-3 py-2">
                      <Mail className="size-3.5 shrink-0 text-neutral-400" />
                      <span className="truncate">{editForm.email}</span>
                    </span>
                  )}
                  {editForm.whatsappPhone && (
                    <span className="flex items-center gap-2 rounded-xl bg-neutral-50 px-3 py-2">
                      <Phone className="size-3.5 shrink-0 text-neutral-400" />
                      {editForm.whatsappPhone}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="grid gap-2 rounded-[18px] border border-[#F4E3EA] bg-[#FCFAFB] p-3 text-xs">
              <div className="flex items-start gap-3 rounded-xl bg-white px-3 py-2.5">
                <Calendar className="mt-0.5 size-4 shrink-0 text-[#D96B94]" />
                <div>
                  <p className="text-[9px] font-black uppercase tracking-wider text-neutral-400">Data di assunzione</p>
                  <p className="mt-0.5 font-extrabold text-neutral-800">{editForm.contractStart ? formatContractDate(editForm.contractStart) : "Non impostata"}</p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl bg-white px-3 py-2.5">
                <MapPin className="mt-0.5 size-4 shrink-0 text-[#D96B94]" />
                <div>
                  <p className="text-[9px] font-black uppercase tracking-wider text-neutral-400">Sede / salone</p>
                  <p className="mt-0.5 font-extrabold text-neutral-800">{editForm.location}</p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl bg-white px-3 py-2.5">
                <Briefcase className="mt-0.5 size-4 shrink-0 text-[#D96B94]" />
                <div>
                  <p className="text-[9px] font-black uppercase tracking-wider text-neutral-400">Tipologia contratto</p>
                  <p className="mt-0.5 font-extrabold text-neutral-800">{editForm.contractType || "Non specificata"}</p>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 justify-center lg:justify-end">
              <button
                type="button"
                onClick={() => setShowFullForm(!showFullForm)}
                className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-[#D96B94] px-5 py-3 text-xs font-bold text-white shadow-sm transition hover:bg-[#C85982] active:scale-95"
              >
                <SlidersHorizontal className="size-3.5" />
                {showFullForm ? "Chiudi modifica" : "Modifica dipendente"}
              </button>
            </div>
          </div>
        </div>

        {/* STATS KEY INDICATORS BANNER */}
        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-8 mt-4 w-full min-w-0 overflow-hidden">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 w-full">
            {[
              { title: "Lavori completati", count: stats?.jobs.count ?? 0, growth: stats?.jobs.growth ?? 0, unit: "" },
              { title: "Ore lavorate", count: stats?.hours.count ?? 0, growth: stats?.hours.growth ?? 0, unit: "h" },
              { title: "Turni effettuati", count: stats?.shifts.count ?? 0, growth: stats?.shifts.growth ?? 0, unit: "" },
              { title: "Malattie Anno", count: editForm.sicknessStats?.totalDays ?? 0, growth: 0, unit: " gg" },
            ].map((card, idx) => (
              <div key={idx} className="bg-white border border-[#F4E3EA] p-3 rounded-[22px] shadow-2xs flex flex-col justify-between min-h-[85px] min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-neutral-400 leading-tight truncate">{card.title}</p>
                {loadingStats ? (
                  <div className="h-5 w-12 bg-neutral-200 animate-pulse rounded-md mt-2" />
                ) : (
                  <div className="flex flex-wrap items-baseline justify-between gap-1 mt-1.5 min-w-0">
                    <span className="text-lg sm:text-xl font-extrabold tracking-tight text-[#1F1F1F] truncate">{card.count.toLocaleString("it-IT")}{card.unit}</span>
                    {idx < 3 && (
                      <span className={cn(
                        "text-[9px] font-extrabold rounded-full px-1.5 py-0.5 shrink-0",
                        card.growth >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                      )}>
                        {card.growth >= 0 ? `+${card.growth}%` : `${card.growth}%`}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-8 mt-4 w-full min-w-0 overflow-hidden">
          <form onSubmit={handleSaveEmployee} className="space-y-4">
            {successMsg && (
              <div className="p-4 text-sm font-semibold text-emerald-800 bg-emerald-50 rounded-2xl border border-emerald-200 animate-in fade-in" role="status">
                {successMsg}
              </div>
            )}
            {errorMsg && (
              <div className="p-4 text-sm font-semibold text-rose-800 bg-rose-50 rounded-2xl border border-rose-200 animate-in fade-in" role="alert">
                {errorMsg}
              </div>
            )}

            {/* FULL EDITING FORM - TOGGLEABLE */}
            {showFullForm && (
              <div className="space-y-6 animate-in fade-in duration-200">
                <div className="rounded-2xl border border-[#F3B5D4] bg-[#FFF8FC] p-4 text-xs font-bold text-[#B83D7F] flex items-center justify-between">
                  <span>Modifica completa dati dipendente attiva</span>
                  <button
                    type="button"
                    onClick={() => setShowFullForm(false)}
                    className="text-[10px] uppercase tracking-wider underline hover:text-black"
                  >
                    Chiudi modifica
                  </button>
                </div>

                {/* Malattie Dettaglio */}
                <div className="bg-white rounded-[28px] border border-[#F4E3EA] p-6 shadow-sm">
                  <div className="flex items-center justify-between gap-3 border-b border-black/5 pb-4">
                    <div className="flex items-center gap-3">
                      <div className="grid size-9 place-items-center rounded-full bg-[#FCE5F3] text-[#D96B94]">
                        <HeartPulse className="size-4" />
                      </div>
                      <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#1F1F1F]">Malattie Anno Corrente</h2>
                    </div>
                    <Badge tone={(editForm.sicknessStats?.unjustifiedDays ?? 0) > 0 ? "pink" : "green"}>
                      {(editForm.sicknessStats?.unjustifiedDays ?? 0) > 0 ? "Da controllare" : "Ok"}
                    </Badge>
                  </div>
                  <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="rounded-2xl border border-black/5 bg-[#FAF7F6] p-4">
                      <p className="text-[10px] font-black uppercase tracking-wider text-black/40">Totale Giorni</p>
                      <p className="mt-1 text-2xl font-black text-[#1F1F1F]">{editForm.sicknessStats?.totalDays ?? 0}</p>
                    </div>
                    <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4">
                      <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700/70">Giustificate</p>
                      <p className="mt-1 text-2xl font-black text-emerald-800">{editForm.sicknessStats?.justifiedDays ?? 0}</p>
                    </div>
                    <div className="rounded-2xl border border-rose-100 bg-rose-50/70 p-4">
                      <p className="text-[10px] font-black uppercase tracking-wider text-rose-700/70">Mancanti / Da verificare</p>
                      <p className="mt-1 text-2xl font-black text-rose-800">{editForm.sicknessStats?.unjustifiedDays ?? 0}</p>
                    </div>
                  </div>
                </div>

                {/* Profilo Personale, Posizione Lavorativa, Account e Sicurezza */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <div className="bg-white rounded-[28px] border border-[#F4E3EA] p-6 shadow-sm space-y-4">
                    <div className="flex items-center gap-3 border-b border-black/5 pb-4">
                      <div className="grid size-9 place-items-center rounded-full bg-[#FCE5F3] text-[#D96B94]">
                        <User className="size-4" />
                      </div>
                      <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#1F1F1F]">Profilo Personale</h2>
                    </div>

                    <div className="space-y-3.5 mt-4">
                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Nome e cognome</span>
                        <Field
                          required
                          value={editForm.name}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, name: e.target.value } : null)}
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Email di accesso</span>
                        <Field
                          required
                          type="email"
                          value={editForm.email}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, email: e.target.value } : null)}
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">URL foto profilo</span>
                        <div className="relative">
                          <Field
                            value={editForm.photoUrl || ""}
                            onChange={(e) => setEditForm(prev => prev ? { ...prev, photoUrl: e.target.value } : null)}
                            placeholder="https://..."
                            className="pr-12"
                          />
                          {editForm.photoUrl && (
                            <button
                              type="button"
                              onClick={copyPhotoUrl}
                              className="absolute right-2.5 top-2.5 grid size-7 place-items-center bg-black/5 hover:bg-black/10 active:scale-95 rounded-lg text-neutral-500 transition-all"
                              title="Copia link"
                            >
                              {copiedPhotoUrl ? <Check className="size-3.5 text-emerald-600 animate-in zoom-in" /> : <Copy className="size-3.5" />}
                            </button>
                          )}
                        </div>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Numero WhatsApp</span>
                        <Field
                          value={editForm.whatsappPhone || ""}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, whatsappPhone: e.target.value } : null)}
                          placeholder="+39..."
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Data di nascita</span>
                        <Field
                          type="date"
                          value={editForm.birthDate || ""}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, birthDate: e.target.value } : null)}
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Codice fiscale</span>
                        <Field
                          value={editForm.fiscalCode || ""}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, fiscalCode: e.target.value.toUpperCase() } : null)}
                          placeholder="Codice fiscale..."
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">IBAN</span>
                        <Field
                          value={editForm.iban || ""}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, iban: e.target.value.toUpperCase() } : null)}
                          placeholder="IT..."
                        />
                      </label>
                    </div>
                  </div>

                  <div className="bg-white rounded-[28px] border border-[#F4E3EA] p-6 shadow-sm space-y-4">
                    <div className="flex items-center gap-3 border-b border-black/5 pb-4">
                      <div className="grid size-9 place-items-center rounded-full bg-[#FCE5F3] text-[#D96B94]">
                        <Briefcase className="size-4" />
                      </div>
                      <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#1F1F1F]">Posizione Lavorativa</h2>
                    </div>

                    <div className="space-y-3.5 mt-4">
                      <label className="block space-y-1"><span className="text-sm font-semibold">Reparto *</span><Select required aria-label="Reparto" value={editForm.department_key || ""} onChange={e=>setEditForm(prev=>prev?{...prev,department_key:e.target.value}:null)}><option value="">Seleziona un reparto</option>{departments.map(d=><option key={d.key} value={d.key}>{d.name}</option>)}</Select></label>
                      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={editForm.mcp_excluded === true} onChange={e=>setEditForm(prev=>prev?{...prev,mcp_excluded:e.target.checked}:null)} />Escludi dai connettori MCP</label>
                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Mansione / Ruolo</span>
                        <Select required
                          value={customMansioneEdit ? "custom" : (editForm.mansione || "").toLowerCase()}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === "custom") {
                              setCustomMansioneEdit(true);
                              setEditForm(prev => prev ? { ...prev, mansione: "" } : null);
                            } else {
                              setCustomMansioneEdit(false);
                              setEditForm(prev => prev ? { ...prev, mansione: val } : null);
                            }
                          }}
                        >
                          <option value="">Seleziona mansione...</option>
                          {mansioniList.map((m) => (
                            <option key={m} value={m.toLowerCase()}>{m}</option>
                          ))}
                          <option value="custom">+ Aggiungi altra mansione...</option>
                        </Select>
                        {customMansioneEdit && (
                          <Field
                            required
                            value={editForm.mansione || ""}
                            onChange={(e) => setEditForm(prev => prev ? { ...prev, mansione: e.target.value } : null)}
                            placeholder="Inserisci nuova mansione..."
                            className="mt-2 animate-in fade-in slide-in-from-top-1 duration-200"
                          />
                        )}
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Livello professionale</span>
                        <Select value={editForm.professionalLevel || ""} onChange={(e) => setEditForm(prev => prev ? { ...prev, professionalLevel: e.target.value as ProfessionalLevel } : null)}>
                          <option value="">Non specificato</option>
                          {PROFESSIONAL_LEVELS.map(level => <option key={level} value={level}>{level}</option>)}
                        </Select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Stato Dipendente</span>
                        <Select
                          value={editForm.employeeStatus}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, employeeStatus: e.target.value } : null)}
                        >
                          {STATUS_OPTIONS.map((status) => (
                            <option key={status} value={status}>{status}</option>
                          ))}
                        </Select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Livello sistema</span>
                        <Select
                          value={editForm.role}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, role: e.target.value } : null)}
                        >
                          {ROLE_OPTIONS.map((role) => (
                            <option key={role.value} value={role.value}>{role.label}</option>
                          ))}
                        </Select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Salone sede</span>
                        <Select
                          value={editForm.sedeId || ""}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, sedeId: e.target.value || null } : null)}
                        >
                          <option value="">Nessuna sede</option>
                          {locations.map((loc) => (
                            <option key={loc.id} value={loc.id}>{loc.name}</option>
                          ))}
                        </Select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Responsabile diretto</span>
                        <Select
                          value={editForm.managerId || ""}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, managerId: e.target.value || null } : null)}
                        >
                          <option value="">Nessun manager</option>
                          {managers.map((m) => (
                            <option key={m.id} value={m.id}>{m.name}</option>
                          ))}
                        </Select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Tipologia di contratto</span>
                        <Select
                          value={editForm.contractType || ""}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, contractType: e.target.value } : null)}
                        >
                          <option value="">Non specificata</option>
                          {CONTRACT_TYPE_OPTIONS.map((type) => <option key={type} value={type}>{type}</option>)}
                        </Select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Stato rinnovo</span>
                        <Select
                          value={editForm.contractRenewalStatus || "DA_VALUTARE"}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, contractRenewalStatus: e.target.value } : null)}
                        >
                          <option value="DA_VALUTARE">Da valutare — avvisi 7, 3, 2, 1 giorni e alla scadenza</option>
                          <option value="NON_RINNOVATO">Non verrà rinnovato</option>
                          <option value="RINNOVATO">Verrà rinnovato — ferma gli avvisi</option>
                        </Select>
                      </label>

                      <div className="grid grid-cols-2 gap-3">
                        <label className="block space-y-1">
                          <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Inizio contratto</span>
                          <Field
                            type="date"
                            value={editForm.contractStart || ""}
                            onChange={(e) => setEditForm(prev => prev ? { ...prev, contractStart: e.target.value } : null)}
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Fine contratto</span>
                          <Field
                            type="date"
                            value={editForm.contractEnd || ""}
                            onChange={(e) => setEditForm(prev => prev ? { ...prev, contractEnd: e.target.value } : null)}
                          />
                        </label>
                      </div>
                    </div>
                  </div>

                  <div className="bg-white rounded-[28px] border border-[#F4E3EA] p-6 shadow-sm space-y-4">
                    <div className="flex items-center gap-3 border-b border-black/5 pb-4">
                      <div className="grid size-9 place-items-center rounded-full bg-[#FCE5F3] text-[#D96B94]">
                        <Shield className="size-4" />
                      </div>
                      <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#1F1F1F]">Account e Sicurezza</h2>
                    </div>

                    <div className="space-y-4 mt-4">
                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Stato account</span>
                        <Select
                          value={editForm.active ? "true" : "false"}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, active: e.target.value === "true" } : null)}
                        >
                          <option value="true">Attivo / Abilitato</option>
                          <option value="false">Disattivato / Bloccato</option>
                        </Select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#B85B68]">Cambia PIN (4-6 cifre)</span>
                        <Field
                          value={pinInput}
                          onChange={(e) => setPinInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
                          placeholder="Nuovo PIN"
                          maxLength={6}
                          type="password"
                          autoComplete="new-password"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#B85B68]">Conferma PIN</span>
                        <Field
                          value={pinConfirmInput}
                          onChange={(e) => setPinConfirmInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
                          placeholder="Conferma PIN"
                          maxLength={6}
                          type="password"
                          autoComplete="new-password"
                        />
                      </label>

                      {isAuthorizedToEdit && editForm.role !== "ZERO" && (
                        <ResetPasswordEmail key={editForm.id + editForm.email} id={editForm.id}
                          email={editForm.email} enabled={editForm.active && staff.some(person =>
                            person.id === editForm.id && person.active && person.email === editForm.email)} />
                      )}
                      <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800">
                        Il PIN viene aggiornato quando premi Salva modifiche.
                      </div>
                    </div>
                  </div>
                </div>

                <WorkforceFields value={editForm.workforceData}
                  onChange={workforceData => setEditForm(prev => prev ? { ...prev, workforceData } : prev)} />

                <div className="bg-white rounded-[28px] border border-[#F4E3EA] p-6 shadow-sm flex flex-col">
                  <div className="flex items-center gap-3 border-b border-black/5 pb-4">
                    <div className="grid size-9 place-items-center rounded-full bg-[#FCE5F3] text-[#D96B94]">
                      <SlidersHorizontal className="size-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#1F1F1F]">Note HR (interne)</h2>
                      <p className="text-[10px] text-neutral-400 font-semibold">Visibili solo ad HR ed amministratori</p>
                    </div>
                  </div>

                  <div className="flex-1 flex flex-col justify-between mt-4">
                    <textarea
                      value={editForm.hrNotes || ""}
                      onChange={(e) => {
                        const text = e.target.value.slice(0, 1000);
                        setEditForm(prev => prev ? { ...prev, hrNotes: text } : null);
                      }}
                      placeholder="Scrivi qui la nota interna per l'amministrazione HR..."
                      rows={4}
                      className="w-full flex-1 rounded-2xl border border-black/10 bg-[#FAF7F6] p-3.5 text-sm outline-none transition focus:border-[#D96B94] resize-none font-medium text-[#1F1F1F]"
                    />
                    <div className="text-[10px] text-neutral-400 font-bold text-right mt-2">
                      {(editForm.hrNotes || "").length}/1000 caratteri
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-6 border-t border-black/5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowFullForm(false);
                      setErrorMsg("");
                    }}
                    className="rounded-2xl bg-[#F8EEF3] px-7 py-3 text-sm font-bold text-black/70 transition hover:bg-[#F2E0EA] active:scale-95"
                  >
                    Annulla
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-2xl bg-[#D96B94] px-8 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-[#C85982] active:scale-95 disabled:opacity-60"
                  >
                    {submitting ? "Salvataggio..." : "Salva modifiche"}
                  </button>
                </div>
              </div>
            )}

            {/* STORICO CONTRATTI E RINNOVI (SEMPRE VISIBILE) */}
            <div className="bg-white rounded-[22px] border border-[#F4E3EA] p-4 sm:p-5 shadow-[0_10px_30px_rgba(104,62,79,0.05)]">
              <div className="flex flex-col gap-3 border-b border-black/5 pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div className="grid size-9 place-items-center rounded-full bg-[#FCE5F3] text-[#D96B94]">
                    <ClipboardList className="size-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#1F1F1F]">Contratti, rinnovi e documenti fiscali</h2>
                    <p className="mt-1 text-[10px] font-bold text-[#B83D7F]">{editForm.contractType || "Tipologia contratto non specificata"}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={openRenewalForm}
                  className="inline-flex min-h-9 items-center justify-center gap-2 rounded-full bg-[#FCE5F3] px-4 text-xs font-bold text-[#B83D7F] transition hover:bg-[#F9D4E8] active:scale-[0.98]"
                >
                  <Plus className="size-4" />
                  Aggiungi proroga / rinnovo
                </button>
              </div>

              <div className="grid gap-4">

              {showRenewalForm && (
                <div className="mt-4 rounded-[20px] border border-[#F3B5D4] bg-[#FFF8FC] p-4 shadow-sm">
                  <p className="mb-3 text-xs font-extrabold text-[#B83D7F]">
                    {editingRenewalIndex === null ? "Nuova proroga o rinnovo" : "Modifica proroga o rinnovo"}
                  </p>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
                    <label className="space-y-1">
                      <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Tipo</span>
                      <Select
                        value={renewalDraft.tipo}
                        onChange={(e) => setRenewalDraft((prev) => ({ ...prev, tipo: e.target.value }))}
                      >
                        <option value="Proroga">Proroga</option>
                        <option value="Rinnovo">Rinnovo</option>
                        <option value="Contratto">Nuovo contratto</option>
                      </Select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Data inizio rinnovo</span>
                      <Field
                        type="date"
                        value={renewalDraft.startDate}
                        onChange={(e) => setRenewalDraft((prev) => ({ ...prev, startDate: e.target.value }))}
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Data fine rinnovo</span>
                      <Field
                        type="date"
                        value={renewalDraft.endDate}
                        onChange={(e) => setRenewalDraft((prev) => ({ ...prev, endDate: e.target.value }))}
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Note</span>
                      <Field
                        value={renewalDraft.note}
                        onChange={(e) => setRenewalDraft((prev) => ({ ...prev, note: e.target.value }))}
                        placeholder="Da confermare"
                      />
                    </label>
                    <label className="space-y-1 md:col-span-2 xl:col-span-1">
                      <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Documento collegato *</span>
                      <Select
                        required
                        value={renewalDraft.documentId}
                        onChange={(e) => setRenewalDraft((prev) => ({ ...prev, documentId: e.target.value }))}
                      >
                        <option value="">Seleziona documento...</option>
                        {(editForm.documents ?? []).map((document) => (
                          <option key={document.id} value={document.id}>
                            {document.title} · {document.type}{document.documentDate ? ` · ${formatContractDate(document.documentDate)}` : ""}
                          </option>
                        ))}
                      </Select>
                    </label>
                  </div>
                  {(editForm.documents ?? []).length === 0 ? (
                    <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                      Prima carica il documento qui sotto, poi selezionalo per collegarlo alla proroga o al rinnovo.
                    </p>
                  ) : null}
                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        resetRenewalForm();
                        setErrorMsg("");
                      }}
                      className="inline-flex min-h-9 items-center justify-center rounded-2xl border border-black/10 bg-white px-4 text-xs font-bold text-neutral-600 transition hover:bg-black/[0.03]"
                    >
                      Annulla
                    </button>
                    <button
                      type="button"
                      onClick={planContractRenewal}
                      disabled={submitting || (editForm.documents ?? []).length === 0}
                      className="inline-flex min-h-9 items-center justify-center rounded-2xl bg-[#D96B94] px-4 text-xs font-bold text-white shadow-sm transition hover:bg-[#C85982] active:scale-[0.98]"
                    >
                      {submitting ? "Salvataggio..." : editingRenewalIndex === null ? `Aggiungi ${renewalDraft.tipo.toLowerCase()}` : "Salva modifiche"}
                    </button>
                  </div>
                </div>
              )}

              <div className="contract-history mt-4">
                <table className="min-w-full divide-y divide-black/5 text-left text-xs">
                  <thead>
                    <tr className="text-[9px] font-black uppercase tracking-wider text-neutral-400">
                      <th className="py-2.5">Tipo</th>
                      <th className="py-2.5">Data Inizio</th>
                      <th className="py-2.5">Data Fine</th>
                      <th className="py-2.5">Stato</th>
                      <th className="py-2.5">Rinnovato il</th>
                      <th className="py-2.5">Scadenza tra</th>
                      <th className="py-2.5">Note</th>
                      <th className="py-2.5">Documento</th>
                      <th className="py-2.5 text-right">Azioni</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/5 font-semibold text-neutral-700">
                    {contracts.length > 0 ? (
                      contracts.map((c, idx) => (
                        <tr key={idx} className="hover:bg-neutral-50/50 transition">
                          <td data-label="Tipo" className="py-3 font-extrabold text-neutral-900">{c.tipo}</td>
                          <td data-label="Data inizio" className="py-3">{c.inizio}</td>
                          <td data-label="Data fine" className="py-3">{c.fine}</td>
                          <td data-label="Stato" className="py-3">
                            <span className={cn(
                              "px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wide",
                              c.stato === "Attivo" && "bg-emerald-50 text-emerald-700 border border-emerald-100",
                              c.stato === "Completato" && "bg-neutral-100 text-neutral-600",
                              c.stato === "Pianificato" && "bg-blue-50 text-blue-700 border border-blue-100",
                              c.stato === "Registrata" && "bg-pink-100 text-pink-800 border border-pink-200"
                            )}>
                              {c.stato}
                            </span>
                          </td>
                          <td data-label="Rinnovato il" className="py-3 text-neutral-500">{c.rinnovatoIl}</td>
                          <td data-label="Scadenza" className="py-3 text-[#D96B94] font-bold">{c.scadenza}</td>
                          <td data-label="Note" className="py-3 text-neutral-400 text-[11px] font-normal italic">{c.note}</td>
                          <td data-label="Documento" className="py-3">
                            {c.documentUrl ? (
                              <a
                                href={c.documentUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-xl border border-pink-200 bg-pink-50 px-2.5 py-1.5 text-[10px] font-extrabold text-pink-700 transition hover:bg-pink-100"
                                title={c.documentTitle || "Apri documento collegato"}
                              >
                                <ExternalLink className="size-3" /> Apri PDF
                              </a>
                            ) : <span className="text-neutral-300">—</span>}
                          </td>
                          <td data-label="Azioni" className="py-3 text-right">
                            {c.historyIndex !== undefined ? (
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openRenewalEditForm(c.historyIndex!)}
                                  className="inline-flex size-8 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-blue-700 transition hover:bg-blue-100 active:scale-95"
                                  title="Modifica proroga o rinnovo"
                                >
                                  <Pencil className="size-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteContractRenewal(c.historyIndex!)}
                                  className="inline-flex size-8 items-center justify-center rounded-xl border border-rose-100 bg-rose-50 text-rose-600 transition hover:bg-rose-100 active:scale-95"
                                  title="Elimina rinnovo"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-neutral-300">—</span>
                            )}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={9} className="py-6 text-center text-neutral-400 italic">
                          Nessuna data di contratto configurata per questo dipendente.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              </div>

              <EmployeeContractDocuments
                embedded
                employeeId={editForm.id}
                employeeName={editForm.name}
                documents={editForm.documents ?? []}
                onUploaded={(document) => {
                  syncRenewalDocumentInHistory(document);
                  setEditForm((prev) => prev ? { ...prev, documents: [document, ...(prev.documents ?? [])] } : prev);
                  setSelectedEmployee((prev) => prev ? { ...prev, documents: [document, ...(prev.documents ?? [])] } : prev);
                  setStaff((prev) => prev.map((employee) => employee.id === editForm.id
                    ? { ...employee, documents: [document, ...(employee.documents ?? [])] }
                    : employee));
                }}
                onUpdated={(document) => {
                  syncRenewalDocumentInHistory(document);
                  const replaceDocument = (items: EmployeeContractDocument[] | undefined) => (items ?? []).map((item) => item.id === document.id ? document : item);
                  setEditForm((prev) => prev ? { ...prev, documents: replaceDocument(prev.documents) } : prev);
                  setSelectedEmployee((prev) => prev ? { ...prev, documents: replaceDocument(prev.documents) } : prev);
                  setStaff((prev) => prev.map((employee) => employee.id === editForm.id
                    ? { ...employee, documents: replaceDocument(employee.documents) }
                    : employee));
                }}
              />
            </div>

            <div className="rounded-[22px] border border-[#F4E3EA] bg-white p-4 sm:p-5 shadow-[0_10px_30px_rgba(104,62,79,0.05)]">
              <div className="flex flex-col gap-3 border-b border-black/5 pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div className="grid size-9 place-items-center rounded-full bg-[#FCE5F3] text-[#D96B94]">
                    <ListCheck className="size-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#1F1F1F]">Storico lavorativo</h2>
                    <p className="mt-1 text-[10px] font-semibold text-neutral-400">Contratti, richieste, giustificazioni e confronto turni/timbrature</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {employmentHistoryExpanded ? (
                    <Select
                      value={employmentHistoryFilter}
                      onChange={(event) => setEmploymentHistoryFilter(event.target.value as EmploymentHistoryFilter)}
                      className="min-h-9 w-auto min-w-44 text-xs"
                      aria-label="Filtra storico lavorativo"
                    >
                      <option value="ALL">Tutti gli eventi</option>
                      <option value="CONTRACTS">Contratti e rinnovi</option>
                      <option value="REQUESTS">Richieste</option>
                      <option value="SICKNESS">Malattie</option>
                      <option value="ATTENDANCE">Ritardi e assenze</option>
                      <option value="OTHER">Altri eventi</option>
                    </Select>
                  ) : null}
                  <Badge tone="pink">
                    {employmentHistoryExpanded ? `${filteredEmploymentHistory.length} eventi` : `${compactEmploymentHistory.length} di ${employmentHistory.length}`}
                  </Badge>
                  <Button
                    type="button"
                    variant="soft"
                    onClick={() => {
                      setEmploymentHistoryExpanded((current) => !current);
                      setEmploymentHistoryFilter("ALL");
                    }}
                    className="min-h-9 rounded-xl bg-[#FFF0F7] px-3 text-xs font-extrabold text-[#B83D7F]"
                  >
                    {employmentHistoryExpanded ? "Mostra meno" : "Vedi tutto"}
                  </Button>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="min-w-[820px] w-full divide-y divide-black/5 text-left text-xs">
                  <thead>
                    <tr className="text-[9px] font-black uppercase tracking-wider text-neutral-400">
                      <th className="py-2.5 pr-4">Data</th>
                      <th className="py-2.5 pr-4">Ora</th>
                      <th className="py-2.5 pr-4">Tipo</th>
                      <th className="py-2.5 pr-4">Stato</th>
                      <th className="py-2.5">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/5 font-semibold text-neutral-700">
                    {loadingEmploymentHistory ? (
                      <tr><td colSpan={5} className="py-8 text-center text-neutral-400">Caricamento storico...</td></tr>
                    ) : visibleEmploymentHistory.length === 0 ? (
                      <tr><td colSpan={5} className="py-8 text-center text-neutral-400">Nessun evento lavorativo registrato.</td></tr>
                    ) : visibleEmploymentHistory.map((event) => {
                      const occurredAt = new Date(event.occurredAt);
                      return (
                        <tr key={event.id} className="align-top transition hover:bg-neutral-50/60">
                          <td className="whitespace-nowrap py-3 pr-4 font-extrabold text-neutral-900">{new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Rome" }).format(occurredAt)}</td>
                          <td className="whitespace-nowrap py-3 pr-4">{event.timeKnown === false ? "—" : new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" }).format(occurredAt)}</td>
                          <td className="py-3 pr-4 font-extrabold text-neutral-900">{event.type}</td>
                          <td className="py-3 pr-4">
                            <span className={cn("inline-flex rounded-full border px-2.5 py-1 text-[9px] font-black uppercase tracking-wide", employmentHistoryBadgeClass(event))}>
                              {event.status}
                            </span>
                          </td>
                          <td className="max-w-xl py-3 font-normal leading-5 text-neutral-500">{event.note || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

          </form>
        </div>
      </div>
    );
  };

  if (selectedEmployee && isEditing && editForm) {
    return renderFullscreenEditor();
  }

  return (
    <div className="w-full space-y-6">
      {canManageContractRenewals && currentContractReminder ? (
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/55 px-3 py-6 backdrop-blur-[2px] sm:px-8" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="contract-renewal-popup-title"
            aria-describedby="contract-renewal-popup-description"
            className="relative w-full max-w-6xl overflow-hidden border-y-[10px] border-white bg-[linear-gradient(145deg,#202020_0%,#090909_55%,#171717_100%)] text-white shadow-[0_30px_100px_rgba(0,0,0,0.60)]"
          >
            <div className="max-h-[88vh] overflow-y-auto px-6 py-7 sm:px-12 sm:py-10 lg:px-16">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-lg font-black tracking-[0.36em] sm:text-2xl">PARADISE</p>
                  <p className="mt-2 text-[10px] font-black uppercase tracking-[0.2em] text-white/55">Avviso contratti</p>
                </div>
                <button
                  type="button"
                  onClick={() => dismissContractReminder(currentContractReminder)}
                  className="min-h-11 self-start px-2 text-sm font-semibold text-white/75 underline underline-offset-4 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  Prosegui senza decidere
                </button>
              </div>

              <div className="mt-8 grid gap-6 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start">
                <span className={cn(
                  "grid size-14 place-items-center rounded-full border",
                  currentContractReminder.daysLeft <= 0
                    ? "border-white/50 bg-white/15 text-white"
                    : "border-white/25 bg-white/[0.08] text-white/80",
                )}>
                  <AlertTriangle className="size-6" aria-hidden="true" />
                </span>
                <div>
                  <h2 id="contract-renewal-popup-title" className="text-2xl font-black tracking-tight sm:text-3xl">
                    {currentContractReminder.daysLeft < 0
                      ? "Contratto scaduto"
                      : currentContractReminder.daysLeft === 0
                        ? "Il contratto scade oggi"
                        : "Contratto in scadenza"}
                  </h2>
                  <p id="contract-renewal-popup-description" className="mt-3 max-w-3xl text-sm font-medium leading-6 text-white/65 sm:text-base">
                    Indica se il contratto di <strong className="text-white">{currentContractReminder.employee.name}</strong> verrà rinnovato. Se il contratto è già scaduto, questo avviso ricomparirà a ogni ingresso nella pagina Staff finché non sarà dichiarato il rinnovo.
                  </p>
                  <div className="mt-6 grid gap-3 border-y border-white/10 py-5 sm:grid-cols-3">
                    <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-4"><p className="text-[9px] font-black uppercase tracking-wider text-white/40">Dipendente</p><p className="mt-1 font-black text-white">{currentContractReminder.employee.name}</p></div>
                    <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-4"><p className="text-[9px] font-black uppercase tracking-wider text-white/40">Sede</p><p className="mt-1 font-black text-white">{currentContractReminder.employee.location}</p></div>
                    <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-4"><p className="text-[9px] font-black uppercase tracking-wider text-white/40">Scadenza</p><p className="mt-1 font-black text-white">{formatContractDate(currentContractReminder.contractEnd)}</p></div>
                  </div>
                  <p className={cn("mt-4 text-sm font-black", currentContractReminder.daysLeft <= 0 ? "text-white" : "text-white/70") }>
                    {currentContractReminder.daysLeft < 0
                      ? `Scaduto da ${Math.abs(currentContractReminder.daysLeft)} ${Math.abs(currentContractReminder.daysLeft) === 1 ? "giorno" : "giorni"}`
                      : currentContractReminder.daysLeft === 0
                        ? "Scade oggi"
                        : currentContractReminder.daysLeft === 1
                          ? "Manca 1 giorno"
                          : `Mancano ${currentContractReminder.daysLeft} giorni`}
                  </p>
                </div>
              </div>

              {contractDecisionError ? <p className="mt-5 border border-white/30 bg-white/10 px-4 py-3 text-sm font-bold text-white" role="alert">{contractDecisionError}</p> : null}

              <div className="mt-8 flex flex-col justify-end gap-3 sm:flex-row">
                <button
                  type="button"
                  disabled={contractDecisionEmployeeId === currentContractReminder.employee.id}
                  onClick={() => void saveContractRenewalDecision("NON_RINNOVATO")}
                  className="min-h-14 border border-white/35 bg-white/[0.07] px-6 text-sm font-black uppercase tracking-wide text-white transition hover:border-white hover:bg-white/15 disabled:cursor-wait disabled:opacity-50"
                >
                  Non verrà rinnovato
                </button>
                <button
                  type="button"
                  disabled={contractDecisionEmployeeId === currentContractReminder.employee.id}
                  onClick={() => void saveContractRenewalDecision("RINNOVATO")}
                  className="min-h-14 bg-white px-8 text-sm font-black uppercase tracking-wide text-black shadow-[0_10px_30px_rgba(255,255,255,0.12)] transition hover:bg-neutral-200 disabled:cursor-wait disabled:opacity-50"
                >
                  {contractDecisionEmployeeId === currentContractReminder.employee.id ? "Salvataggio..." : "Verrà rinnovato"}
                </button>
              </div>
            </div>
          </section>
        </div>
      ) : null}

      <section className="overflow-hidden rounded-[24px] border border-[#eadde4] bg-white shadow-[0_12px_35px_rgba(104,62,79,0.06)] dark:border-white/10 dark:bg-neutral-900">
        <div className="flex flex-col gap-4 p-4 sm:p-5 xl:flex-row xl:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
            <Field
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Cerca per nome, email o mansione"
              aria-label="Cerca nel personale"
              className="min-h-12 rounded-2xl border-neutral-200 bg-[#fcfafb] pl-11 pr-4 text-sm shadow-none focus:bg-white dark:border-white/10 dark:bg-neutral-950"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap xl:justify-end">
            {isAuthorizedToEdit ? (
              <Button
                onClick={() => {
                  setShowCreateModal(true);
                  setNewEmployeeForm({
                    name: "",
                    email: "",
                    role: "DIPENDENTE",
                    sedeId: locations[0]?.id ?? "",
                    birthDate: "",
                    fiscalCode: "",
                    contractStart: new Date().toISOString().slice(0, 10),
                    contractEnd: "",
                    photoUrl: "",
                    whatsappPhone: "",
                    mansione: "",
                    department_key: "",
                    mcp_excluded: false,
                    employeeStatus: "Attivo",
                    managerId: "",
                    hrNotes: "",
                    accessList: [],
                    iban: "",
                  });
                  setCreationMessage("");
                  setErrorMsg("");
                  setPinInput("");
                  setPinConfirmInput("");
                  setPasswordInput("");
                }}
                className="col-span-2 min-h-11 rounded-2xl bg-[#171717] px-5 text-white shadow-sm transition hover:bg-[#343434] sm:col-span-1"
              >
                <Plus className="size-4" /> Nuovo dipendente
              </Button>
            ) : null}
            <button
              type="button"
              onClick={() => setShowFilters((current) => !current)}
              aria-expanded={showFilters}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-[#eadde4] bg-white px-4 text-xs font-bold text-neutral-700 transition hover:border-[#d96b94] hover:text-[#a73568] lg:hidden dark:border-white/10 dark:bg-neutral-900 dark:text-white"
            >
              <SlidersHorizontal className="size-4" /> Filtri
            </button>
            {canManageContractRenewals ? <Link href="/staff/riepilogo" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-[#eadde4] bg-white px-4 text-xs font-bold text-neutral-700 hover:text-[#a73568] dark:border-white/10 dark:bg-neutral-900 dark:text-white"><ClipboardList className="size-4" /> Riepilogo presenze</Link> : null}
            <Button
              type="button"
              variant={archiveMode ? "dark" : "soft"}
              onClick={() => {
                setArchiveMode((current) => !current);
                setExpiryMode(false);
                setMonthlyOverviewMode(null);
                setFilterStatus("");
              }}
              className={cn(
                "min-h-11 rounded-2xl px-4 text-xs",
                archiveMode ? "bg-neutral-900 text-white hover:bg-neutral-800" : "border border-[#eadde4] bg-white text-neutral-700"
              )}
            >
              <Archive className="size-4" /> Archivio {archivedCount > 0 ? `(${archivedCount})` : ""}
            </Button>
            <Button
              type="button"
              variant="soft"
              onClick={printStaffListPdf}
              className="min-h-11 rounded-2xl border border-[#eadde4] bg-white px-4 text-xs text-neutral-700"
            >
              <Printer className="size-4" /> Stampa
            </Button>
            {isAuthorizedToEdit && (
              <Button type="button" variant="soft" className="min-h-11 rounded-2xl px-4 text-xs"
                onClick={() => exportWorkforceExcel(staff)} title="Scarica i dati di tutto il personale attivo">
                Excel forza lavoro
              </Button>
            )}
          </div>
        </div>

        <div className={cn(
          "border-t border-[#f1e7ec] bg-[#fcfafb] px-4 py-4 sm:px-5",
          showFilters ? "block" : "hidden lg:block",
        )}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Select value={filterLocation} onChange={(event) => setFilterLocation(event.target.value)} className="min-h-10 bg-white text-xs">
              <option value="">Tutti i saloni</option>
              {locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
            </Select>
            <Select value={filterRole} onChange={(event) => setFilterRole(event.target.value)} className="min-h-10 bg-white text-xs">
              <option value="">Tutti i ruoli</option>
              {ROLE_OPTIONS.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
            </Select>
            <Select value={filterStatus} onChange={(event) => setFilterStatus(event.target.value)} className="min-h-10 bg-white text-xs">
              <option value="">Tutti gli stati</option>
              {STATUS_OPTIONS.map((status) => <option key={status} value={status}>{status}</option>)}
            </Select>
            <Select value={filterManager} onChange={(event) => setFilterManager(event.target.value)} className="min-h-10 bg-white text-xs">
              <option value="">Tutti i responsabili</option>
              {managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
            </Select>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-neutral-500">
              <strong className="text-neutral-900 dark:text-white">{filteredStaff.length}</strong> {filteredStaff.length === 1 ? "persona trovata" : "persone trovate"}
            </p>
            {hasActiveDirectoryFilters ? (
              <button type="button" onClick={clearDirectoryFilters} className="inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-[#a73568] transition hover:bg-[#f8e8f0]">
                <X className="size-3.5" /> Azzera filtri
              </button>
            ) : null}
          </div>
        </div>
      </section>

      <section aria-label={`Riepilogo presenze di ${monthlyOverview.monthLabel}`} className="grid grid-cols-2 overflow-hidden rounded-[22px] border border-[#eadde4] bg-white shadow-sm lg:grid-cols-4 dark:border-white/10 dark:bg-neutral-900">
        <button type="button" onClick={() => selectMonthlyOverview("ABSENCES")} aria-pressed={monthlyOverviewMode === "ABSENCES"} className={cn("group flex min-h-24 items-center justify-between border-b border-r border-[#f1e7ec] p-4 text-left transition hover:bg-orange-50/50 lg:border-b-0", monthlyOverviewMode === "ABSENCES" && "bg-orange-50")}>
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-orange-500">Assenze</p>
            <p className="mt-1 text-2xl font-black text-neutral-900">{monthlyOverview.absences.length}</p>
            <p className="mt-0.5 hidden text-[11px] font-semibold text-neutral-500 sm:block">Persone assenti · {monthlyOverview.monthLabel}</p>
          </div>
          <span className="grid size-11 place-items-center rounded-2xl bg-orange-50 text-orange-700"><AlarmClock className="size-5" /></span>
        </button>

        <button
          type="button"
          onClick={() => selectMonthlyOverview("HOLIDAYS")}
          className={cn(
            "group flex min-h-24 items-center justify-between border-b border-[#f1e7ec] p-4 text-left transition hover:bg-amber-50/50 lg:border-b-0 lg:border-r",
            monthlyOverviewMode === "HOLIDAYS" && "bg-amber-50",
          )}
          aria-pressed={monthlyOverviewMode === "HOLIDAYS"}
        >
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-amber-600">Ferie</p>
            <p className="mt-1 text-2xl font-black text-neutral-900">{monthlyOverview.holidays.length}</p>
            <p className="mt-0.5 hidden text-[11px] font-semibold text-neutral-500 sm:block">Persone in ferie · {monthlyOverview.monthLabel}</p>
          </div>
          <span className="grid size-11 place-items-center rounded-2xl bg-amber-50 text-amber-700"><Umbrella className="size-5" /></span>
        </button>

        <button type="button" onClick={() => selectMonthlyOverview("SICKNESS")} aria-pressed={monthlyOverviewMode === "SICKNESS"} className={cn("group flex min-h-24 items-center justify-between border-r border-[#f1e7ec] p-4 text-left transition hover:bg-violet-50/50", monthlyOverviewMode === "SICKNESS" && "bg-violet-50")}>
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-violet-500">Malattie</p>
            <p className="mt-1 text-2xl font-black text-neutral-900">{monthlyOverview.sickness.length}</p>
            <p className="mt-0.5 hidden text-[11px] font-semibold text-neutral-500 sm:block">Persone in malattia · {monthlyOverview.monthLabel}</p>
          </div>
          <span className="grid size-11 place-items-center rounded-2xl bg-violet-50 text-violet-700"><HeartPulse className="size-5" /></span>
        </button>

        <button type="button" onClick={() => selectMonthlyOverview("LATE")} aria-pressed={monthlyOverviewMode === "LATE"} className={cn("group flex min-h-24 items-center justify-between p-4 text-left transition hover:bg-rose-50/50", monthlyOverviewMode === "LATE" && "bg-rose-50")}>
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-rose-500">Ritardi</p>
            <p className="mt-1 text-2xl font-black text-neutral-900">{monthlyOverview.late.length}</p>
            <p className="mt-0.5 hidden text-[11px] font-semibold text-neutral-500 sm:block">Entrate e rientri · {monthlyOverview.monthLabel}</p>
          </div>
          <span className="grid size-11 place-items-center rounded-2xl bg-rose-50 text-rose-700"><Clock3 className="size-5" /></span>
        </button>

      </section>

      {monthlyOverviewMode ? (
        <section className="overflow-hidden rounded-[24px] border border-[#F4E3EA] bg-white shadow-[0_10px_30px_rgba(104,62,79,0.05)]">
          <div className="flex flex-col gap-3 border-b border-black/5 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[#D96B94]">Dettaglio mensile</p>
              <h2 className="mt-1 text-lg font-black text-neutral-900">
                {monthlyOverviewMode === "ABSENCES" ? "Assenze" : monthlyOverviewMode === "HOLIDAYS" ? "Ferie" : monthlyOverviewMode === "SICKNESS" ? "Malattie" : "Ritardi"} · {monthlyOverview.monthLabel}
              </h2>
            </div>
            <button type="button" onClick={() => setMonthlyOverviewMode(null)} className="inline-flex min-h-9 items-center justify-center gap-2 rounded-full border border-[#F3B5D4] bg-white px-4 text-xs font-extrabold text-[#B83D7F]">
              <X className="size-4" /> Chiudi dettaglio
            </button>
          </div>
          <div className="overflow-x-auto px-5 pb-5">
            <table className="mt-2 min-w-[880px] w-full divide-y divide-black/5 text-left text-xs">
              <thead>
                <tr className="text-[9px] font-black uppercase tracking-wider text-neutral-400">
                  <th className="py-3 pr-4">Persona</th>
                  <th className="py-3 pr-4">Giorno</th>
                  <th className="py-3 pr-4">Ora / turno</th>
                  <th className="py-3 pr-4">Evento</th>
                  <th className="py-3 pr-4">Stato</th>
                  <th className="py-3">Dettagli</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5 text-neutral-700">
                {visibleMonthlyRecords.length ? visibleMonthlyRecords.map((record) => (
                  <tr key={record.id} className="align-top hover:bg-neutral-50/60">
                    <td className="py-3 pr-4 font-extrabold text-neutral-900">{record.personName}</td>
                    <td className="whitespace-nowrap py-3 pr-4 font-semibold">{record.dateLabel}</td>
                    <td className="whitespace-nowrap py-3 pr-4 font-semibold">{record.timeLabel}</td>
                    <td className="py-3 pr-4 font-bold">{record.eventLabel}</td>
                    <td className="py-3 pr-4">
                      <span className={cn(
                        "inline-flex rounded-full border px-2.5 py-1 text-[9px] font-black uppercase tracking-wide",
                        record.status === "GIUSTIFICATA" && "border-emerald-200 bg-emerald-50 text-emerald-700",
                        record.status === "NON GIUSTIFICATA" && "border-red-200 bg-red-50 text-red-700",
                        record.status === "IN ATTESA" && "border-amber-200 bg-amber-50 text-amber-800",
                      )}>{record.status}</span>
                    </td>
                    <td className="max-w-md py-3 text-neutral-500">{record.note}</td>
                  </tr>
                )) : (
                  <tr><td colSpan={6} className="py-8 text-center font-semibold text-neutral-400">Nessun evento registrato nel mese.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {successMsg && (
        <div className="p-3.5 text-xs font-semibold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/20 rounded-2xl border border-emerald-200 dark:border-emerald-900">
          {successMsg}
        </div>
      )}

      {errorMsg && !selectedEmployee && (
        <div className="p-3.5 text-xs font-semibold text-rose-700 bg-rose-50 dark:bg-rose-950/20 rounded-2xl border border-rose-200 dark:border-rose-900">
          {errorMsg}
        </div>
      )}

      {archiveMode ? (
        <div className="rounded-3xl border border-violet-200 bg-violet-50 p-5 text-sm text-violet-800 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-100">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-500">Archivio staff</p>
              <h2 className="mt-1 text-lg font-black">Account bloccati ed ex dipendenti</h2>
              <p className="mt-1 text-xs opacity-75">Qui trovi solo profili disattivati o segnati come ex dipendente.</p>
            </div>
              <Button type="button" variant="soft" onClick={() => selectOverview("active")} className="bg-white">
              Torna allo staff attivo
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#b54e7c]">
            {archiveMode ? "Archivio" : "Directory"}
          </p>
          <h2 className="mt-1 text-xl font-black tracking-tight text-neutral-900 dark:text-white">
            {archiveMode ? "Personale archiviato" : "Personale attivo"}
          </h2>
        </div>
        <span className="rounded-full border border-[#eadde4] bg-white px-3 py-1.5 text-xs font-bold text-neutral-600 shadow-sm dark:border-white/10 dark:bg-neutral-900 dark:text-neutral-300">
          {filteredStaff.length} {filteredStaff.length === 1 ? "profilo" : "profili"}
        </span>
      </div>

      {filteredStaff.length === 0 ? (
        <div className="rounded-[24px] border border-dashed border-[#ddcbd4] bg-white px-5 py-14 text-center dark:border-white/10 dark:bg-neutral-900">
          <div className="mx-auto grid size-11 place-items-center rounded-2xl bg-[#f8e8f0] text-[#a73568]"><Search className="size-5" /></div>
          <p className="mt-4 font-bold text-neutral-800 dark:text-white">Nessun dipendente trovato</p>
          <p className="mt-1 text-sm text-neutral-500">Modifica la ricerca oppure rimuovi i filtri applicati.</p>
          {hasActiveDirectoryFilters ? (
            <button type="button" onClick={clearDirectoryFilters} className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-neutral-900 px-4 text-xs font-bold text-white transition hover:bg-neutral-700">
              <X className="size-4" /> Azzera filtri
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {filteredStaff.map((emp) => (
            <Card
              key={emp.id}
              role="button"
              tabIndex={0}
              aria-label={`Apri la scheda di ${emp.name}`}
              onClick={() => openEmployeeProfile(emp)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  openEmployeeProfile(emp);
                }
              }}
              className="group flex min-h-[280px] cursor-pointer flex-col justify-between overflow-hidden rounded-[22px] border-[#eadde4] bg-white p-0 shadow-[0_8px_24px_rgba(104,62,79,0.05)] transition duration-200 hover:border-[#dca8bf] hover:shadow-[0_14px_32px_rgba(104,62,79,0.11)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d96b94] focus-visible:ring-offset-2 dark:border-white/10 dark:bg-neutral-900"
            >
              <div className="p-5">
                <div className="flex items-start gap-3.5">
                  <div className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#eadde4] bg-[#f8e8f0] text-lg font-bold text-paradise-noir shadow-sm">
                    {emp.photoUrl ? (
                      <img src={resolveDrivePhotoUrl(emp.photoUrl)} alt={emp.name} className="size-full object-cover" />
                    ) : (
                      emp.name.slice(0, 2).toUpperCase()
                    )}
                    {isAuthorizedToEdit && (
                      <label
                        className="absolute inset-x-1 bottom-1 flex cursor-pointer items-center justify-center rounded-lg bg-black/65 px-1 py-0.5 text-[8px] font-black uppercase tracking-[0.08em] text-white opacity-0 transition group-hover:opacity-100"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {photoUploadingId === emp.id ? "..." : "Foto"}
                        <input
                          type="file"
                          accept="image/*,.heic,.heif"
                          className="hidden"
                          disabled={photoUploadingId === emp.id}
                          onChange={(event) => {
                            const file = event.currentTarget.files?.[0];
                            event.currentTarget.value = "";
                            void handleStaffPhotoUpload(emp.id, file);
                          }}
                        />
                      </label>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="min-w-0 text-[15px] font-extrabold leading-5 text-paradise-noir transition-colors group-hover:text-[#a73568] dark:text-white">
                      {emp.name}
                      </h3>
                      <Badge tone={getStatusTone(emp.employeeStatus)}>{emp.employeeStatus}</Badge>
                    </div>
                    <p className="mt-1 truncate text-xs font-semibold text-neutral-500">{emp.mansione || "Collaboratore"}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {emp.attendanceToday?.absent ? <Badge tone="pink">Assente oggi</Badge> : null}
                      {emp.attendanceToday?.lateApprovalStatus === "PENDING" ? <Badge tone="gold">Ritardo da confermare</Badge> : null}
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-2.5 border-t border-[#f1e7ec] pt-4 text-xs text-neutral-500 dark:border-white/10 dark:text-neutral-400">
                  {emp.attendanceToday?.plannedStart ? (
                    <div className={cn("flex items-start gap-2 rounded-xl border px-3 py-2.5 font-semibold", emp.attendanceToday.absent ? "border-rose-100 bg-rose-50 text-rose-700" : "border-emerald-100 bg-emerald-50 text-emerald-700")}>
                      <AlarmClock className="mt-0.5 size-3.5 shrink-0" />
                      <span className="leading-4">
                        Turno {emp.attendanceToday.plannedStart}{emp.attendanceToday.plannedEnd ? `–${emp.attendanceToday.plannedEnd}` : ""} · {emp.attendanceToday.lateApprovalStatus
                          ? `entrata ${emp.attendanceToday.firstEntry ?? "registrata"} · ritardo da confermare`
                          : emp.attendanceToday.absent
                          ? `nessuna timbratura (+${emp.attendanceToday.elapsedMinutes} min oltre il limite)`
                          : emp.attendanceToday.firstEntry
                            ? `entrata ${emp.attendanceToday.firstEntry}`
                            : emp.attendanceToday.status === "GIUSTIFICATO"
                              ? "assenza giustificata"
                              : emp.attendanceToday.status === "RIPOSO"
                                ? "riposo"
                                : "in attesa dell’orario"}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex min-w-0 items-center gap-2">
                    <MapPin className="size-3.5 shrink-0 text-neutral-400" />
                    <span className="truncate font-semibold text-neutral-700 dark:text-neutral-200">{emp.location}</span>
                  </div>
                  {emp.whatsappPhone && (
                    <div className="flex min-w-0 items-center gap-2">
                      <Phone className="size-3.5 shrink-0 text-neutral-400" />
                      <span className="truncate">{emp.whatsappPhone}</span>
                    </div>
                  )}
                  <div className="flex min-w-0 items-center gap-2">
                    <Mail className="size-3.5 shrink-0 text-neutral-400" />
                    <span className="truncate">{emp.email}</span>
                  </div>
                  {emp.managerName && (
                    <div className="flex min-w-0 items-center gap-2">
                      <User className="size-3.5 shrink-0 text-neutral-400" />
                      <span className="truncate">Resp. <strong className="text-neutral-700 dark:text-neutral-200">{emp.managerName}</strong></span>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-auto flex items-center justify-between border-t border-[#f1e7ec] bg-[#fcfafb] px-5 py-3.5 text-xs font-bold text-[#a73568] transition-colors group-hover:bg-[#fff7fb] dark:border-white/10 dark:bg-neutral-950/40">
                <span>Apri scheda</span>
                <ExternalLink className="size-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* SUCCESS CREATION BANNER */}
      {creationMessage && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-md animate-in fade-in duration-200">
          <Card className="max-h-[92dvh] overflow-y-auto w-full max-w-md p-6 border border-emerald-100 dark:border-emerald-900 bg-white dark:bg-neutral-900 shadow-luxury text-center space-y-4 rounded-[30px]">
            <div className="size-12 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto text-emerald-500">
              <CheckCircle className="size-6" />
            </div>
            <h3 className="text-lg font-bold text-neutral-800 dark:text-white">Dipendente Creato!</h3>
            <p className="text-sm text-neutral-600 dark:text-neutral-300">{creationMessage}</p>
            {inviteUrl && <EmployeeInvite url={inviteUrl} />}
            <Button onClick={() => { setCreationMessage(""); setInviteUrl(""); }} className="bg-neutral-800 text-white w-full">
              Chiudi
            </Button>
          </Card>
        </div>
      )}

      {/* FULLSCREEN: CREATE MANUALLY NEW EMPLOYEE */}
      {showCreateModal && newEmployeeForm && (
        <div className="fixed inset-0 z-50 bg-[#f4edf1] animate-in fade-in duration-200 dark:bg-neutral-950">
          <Card className="flex h-[100dvh] w-full max-w-none flex-col overflow-hidden rounded-none border-0 bg-[#fbf8fa] p-0 shadow-none dark:bg-neutral-950">
            <div className="flex shrink-0 items-center justify-between border-b border-[#eadde4] bg-white px-4 py-4 dark:border-white/10 dark:bg-neutral-900 sm:px-7 sm:py-5 lg:px-12 2xl:px-20">
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#f8d7e7] to-[#ffeaf3] text-[#b83d7f] shadow-sm">
                  <UserPlus className="size-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#b83d7f]">Anagrafica staff</p>
                  <h2 className="truncate text-xl font-extrabold text-paradise-noir dark:text-white sm:text-2xl">Aggiungi nuovo dipendente</h2>
                  <p className="mt-0.5 hidden text-xs font-medium text-neutral-500 sm:block">Inserisci i dati essenziali: le credenziali possono essere generate automaticamente.</p>
                </div>
              </div>
              <button 
                type="button"
                aria-label="Chiudi"
                className="grid size-10 shrink-0 place-items-center rounded-2xl border border-black/10 bg-white text-neutral-600 shadow-sm transition hover:border-[#e9a9c8] hover:bg-[#fff3f8] hover:text-[#b83d7f] active:scale-95 dark:border-white/10 dark:bg-neutral-800 dark:text-white/70"
                onClick={() => setShowCreateModal(false)}
              >
                <X className="size-5" />
              </button>
            </div>

            {errorMsg && (
              <div className="mx-4 mt-4 shrink-0 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800 sm:mx-7 lg:mx-12 2xl:mx-20" role="alert">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleCreateEmployee} className="flex min-h-0 flex-1 flex-col">
              <div className="luxury-scroll flex-1 space-y-5 overflow-y-auto p-4 sm:p-6 lg:px-12 lg:py-8 2xl:px-20">
                <section className="rounded-[22px] border border-[#eadde4] bg-white p-4 shadow-sm dark:border-white/10 dark:bg-neutral-900 sm:p-5">
                  <div className="mb-4 flex items-center gap-3">
                    <div className="grid size-9 place-items-center rounded-xl bg-[#fff0f6] text-[#b83d7f]"><User className="size-4" /></div>
                    <div>
                      <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">Dati personali</h3>
                      <p className="text-[11px] font-medium text-neutral-500">Identità e contatti del dipendente</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="space-y-1.5">
                      <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Nome e cognome <b className="text-[#c23878]">*</b></span>
                      <Field required autoComplete="name" value={newEmployeeForm.name || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, name: e.target.value } : null)} placeholder="Es. Angela Bianchi" />
                    </label>
                    <label className="space-y-1.5">
                      <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Email aziendale <b className="text-[#c23878]">*</b></span>
                      <Field required type="email" autoComplete="email" value={newEmployeeForm.email || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, email: e.target.value } : null)} placeholder="nome@paradisebeauty.it" />
                    </label>
                    <label className="space-y-1.5">
                      <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Numero WhatsApp</span>
                      <Field inputMode="tel" autoComplete="tel" value={newEmployeeForm.whatsappPhone || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, whatsappPhone: e.target.value } : null)} placeholder="+39 333 000 0000" />
                    </label>
                    <label className="space-y-1.5">
                      <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Foto profilo</span>
                      <Field type="url" value={newEmployeeForm.photoUrl || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, photoUrl: e.target.value } : null)} placeholder="Incolla il link della foto" />
                    </label>
                  </div>
                </section>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <section className="rounded-[22px] border border-[#eadde4] bg-white p-4 shadow-sm dark:border-white/10 dark:bg-neutral-900 sm:p-5">
                    <div className="mb-4 flex items-center gap-3">
                      <div className="grid size-9 place-items-center rounded-xl bg-[#fff0f6] text-[#b83d7f]"><Briefcase className="size-4" /></div>
                      <div>
                        <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">Ruolo e sede</h3>
                        <p className="text-[11px] font-medium text-neutral-500">Assegnazione operativa</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="block space-y-1"><span className="text-sm font-semibold">Reparto *</span><Select required aria-label="Reparto" value={newEmployeeForm.department_key || ""} onChange={e=>setNewEmployeeForm(prev=>prev?{...prev,department_key:e.target.value}:null)}><option value="">Seleziona un reparto</option>{departments.map(d=><option key={d.key} value={d.key}>{d.name}</option>)}</Select></label>
                      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={newEmployeeForm.mcp_excluded === true} onChange={e=>setNewEmployeeForm(prev=>prev?{...prev,mcp_excluded:e.target.checked}:null)} />Escludi dai connettori MCP</label>
                      <label className="space-y-1.5 sm:col-span-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Mansione <b className="text-[#c23878]">*</b></span>
                        <Select required value={customMansioneCreate ? "custom" : (newEmployeeForm.mansione || "").toLowerCase()} onChange={(e) => {
                          const val = e.target.value;
                          if (val === "custom") {
                            setCustomMansioneCreate(true);
                            setNewEmployeeForm(prev => prev ? { ...prev, mansione: "" } : null);
                          } else {
                            setCustomMansioneCreate(false);
                            setNewEmployeeForm(prev => prev ? { ...prev, mansione: val } : null);
                          }
                        }}>
                          <option value="">Seleziona la mansione</option>
                          {mansioniList.map((m) => <option key={m} value={m.toLowerCase()}>{m}</option>)}
                          <option value="custom">+ Aggiungi altra mansione</option>
                        </Select>
                        {customMansioneCreate && <Field required maxLength={100} value={newEmployeeForm.mansione || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, mansione: e.target.value } : null)} placeholder="Scrivi la nuova mansione" className="mt-2 animate-in fade-in slide-in-from-top-1 duration-200" />}
                      </label>
                      <label className="space-y-1.5 sm:col-span-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Livello professionale</span>
                        <Select value={newEmployeeForm.professionalLevel || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, professionalLevel: e.target.value as ProfessionalLevel } : null)}>
                          <option value="">Non specificato</option>
                          {PROFESSIONAL_LEVELS.map(level => <option key={level} value={level}>{level}</option>)}
                        </Select>
                      </label>
                      <label className="space-y-1.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Salone <b className="text-[#c23878]">*</b></span>
                        <Select value={newEmployeeForm.sedeId || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, sedeId: e.target.value } : null)}>
                          {locations.map((loc) => <option key={loc.id} value={loc.id}>{loc.name}</option>)}
                        </Select>
                      </label>
                      <label className="space-y-1.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Responsabile</span>
                        <Select value={newEmployeeForm.managerId || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, managerId: e.target.value } : null)}>
                          <option value="">Nessuno</option>
                          {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </Select>
                      </label>
                      <label className="space-y-1.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Stato <b className="text-[#c23878]">*</b></span>
                        <Select value={newEmployeeForm.employeeStatus || "Attivo"} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, employeeStatus: e.target.value } : null)}>
                          {STATUS_OPTIONS.map((status) => <option key={status} value={status}>{status}</option>)}
                        </Select>
                      </label>
                      <label className="space-y-1.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Ruolo sistema <b className="text-[#c23878]">*</b></span>
                        <Select value={newEmployeeForm.role || "DIPENDENTE"} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, role: e.target.value } : null)}>
                          {createRoleOptions.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
                        </Select>
                      </label>
                    </div>
                  </section>

                  <section className="rounded-[22px] border border-[#eadde4] bg-white p-4 shadow-sm dark:border-white/10 dark:bg-neutral-900 sm:p-5">
                    <div className="mb-4 flex items-center gap-3">
                      <div className="grid size-9 place-items-center rounded-xl bg-[#fff0f6] text-[#b83d7f]"><ClipboardList className="size-4" /></div>
                      <div>
                        <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">Contratto</h3>
                        <p className="text-[11px] font-medium text-neutral-500">Dati amministrativi e durata</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="space-y-1.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Inizio rapporto <b className="text-[#c23878]">*</b></span>
                        <Field required type="date" value={newEmployeeForm.contractStart || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, contractStart: e.target.value } : null)} />
                      </label>
                      <label className="space-y-1.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Fine contratto</span>
                        <Field type="date" value={newEmployeeForm.contractEnd || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, contractEnd: e.target.value } : null)} />
                      </label>
                      <label className="space-y-1.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Data di nascita</span>
                        <Field type="date" value={newEmployeeForm.birthDate || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, birthDate: e.target.value } : null)} />
                      </label>
                      <label className="space-y-1.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Codice fiscale</span>
                        <Field value={newEmployeeForm.fiscalCode || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, fiscalCode: e.target.value.toUpperCase() } : null)} placeholder="Codice fiscale" />
                      </label>
                      <label className="space-y-1.5 sm:col-span-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">IBAN</span>
                        <Field value={newEmployeeForm.iban || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, iban: e.target.value.toUpperCase() } : null)} placeholder="IT00 0000 0000 0000 0000 0000 000" />
                      </label>
                    </div>
                  </section>
                </div>

                <WorkforceFields value={newEmployeeForm.workforceData}
                  onChange={workforceData => setNewEmployeeForm(prev => prev ? { ...prev, workforceData } : prev)} />

                <section className="rounded-[22px] border border-[#efc5d9] bg-gradient-to-br from-[#fff7fa] to-[#fff] p-4 shadow-sm dark:border-[#6c3152] dark:from-[#25151f] dark:to-neutral-900 sm:p-5">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="grid size-9 place-items-center rounded-xl bg-[#b83d7f] text-white shadow-sm"><Key className="size-4" /></div>
                      <div>
                        <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">Credenziali di accesso</h3>
                        <p className="text-[11px] font-medium text-neutral-500">Lascia vuoto per generarle automaticamente</p>
                      </div>
                    </div>
                    <span className="hidden rounded-full bg-emerald-50 px-3 py-1 text-[10px] font-extrabold text-emerald-700 sm:inline-flex">Invio via email</span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="space-y-1.5">
                      <span className="text-[10px] font-extrabold uppercase tracking-wide text-[#a33a70]">PIN (4–6 cifre)</span>
                      <Field inputMode="numeric" autoComplete="off" value={pinInput} onChange={(e) => setPinInput(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="Genera automaticamente" maxLength={6} />
                    </label>
                    <label className="space-y-1.5">
                      <span className="text-[10px] font-extrabold uppercase tracking-wide text-[#a33a70]">Conferma PIN</span>
                      <Field inputMode="numeric" autoComplete="off" value={pinConfirmInput} onChange={(e) => setPinConfirmInput(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="Ripeti il PIN" maxLength={6} />
                    </label>
                    <p className="text-sm text-neutral-600 dark:text-neutral-300">Il primo accesso richiede l’invito personale e il cambio della password provvisoria.</p>
                  </div>
                </section>

                <section className="rounded-[22px] border border-[#eadde4] bg-white p-4 shadow-sm dark:border-white/10 dark:bg-neutral-900 sm:p-5">
                  <div className="mb-4 flex items-center gap-3">
                    <div className="grid size-9 place-items-center rounded-xl bg-[#fff0f6] text-[#b83d7f]"><Shield className="size-4" /></div>
                    <div>
                      <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">Accessi abilitati</h3>
                      <p className="text-[11px] font-medium text-neutral-500">Seleziona le aree visibili al dipendente</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {ACCESS_PRESETS.map((access) => {
                      const active = Array.isArray(newEmployeeForm.accessList) ? newEmployeeForm.accessList.includes(access) : false;
                      return (
                        <button key={access} type="button" onClick={() => toggleAccessInCreate(access)} className={cn(
                          "inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all active:scale-95",
                          active ? "border-[#c23878] bg-[#c23878] text-white shadow-sm" : "border-black/10 bg-[#fbf8fa] text-neutral-600 hover:border-[#e6a7c5] hover:bg-[#fff3f8] dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-300"
                        )}>
                          {active && <Check className="size-3.5" />}
                          {ACCESS_LABELS[access] || access}
                        </button>
                      );
                    })}
                  </div>
                </section>

                <label className="block rounded-[22px] border border-[#eadde4] bg-white p-4 shadow-sm dark:border-white/10 dark:bg-neutral-900 sm:p-5">
                  <span className="text-[10px] font-extrabold uppercase tracking-wide text-neutral-500">Note amministrazione HR</span>
                  <textarea value={newEmployeeForm.hrNotes || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, hrNotes: e.target.value } : null)} placeholder="Aggiungi informazioni interne sul contratto o sul dipendente…" rows={2} className="mt-2 w-full resize-none rounded-2xl border border-black/10 bg-[#fbf8fa] p-3 text-sm outline-none transition focus:border-paradise-pink focus:ring-4 focus:ring-paradise-pink/15 dark:border-white/10 dark:bg-white/5 dark:text-white" />
                </label>
              </div>

              <div className="flex shrink-0 flex-col-reverse gap-3 border-t border-[#eadde4] bg-white px-4 py-4 shadow-[0_-10px_30px_rgba(91,49,73,0.06)] dark:border-white/10 dark:bg-neutral-900 sm:flex-row sm:items-center sm:justify-between sm:px-7 lg:px-12 2xl:px-20">
                <p className="text-[11px] font-semibold text-neutral-500"><span className="text-[#c23878]">*</span> Campi obbligatori</p>
                <div className="flex gap-3">
                <Button type="button" variant="soft" onClick={() => setShowCreateModal(false)}>
                  Annulla
                </Button>
                <Button 
                  type="submit" 
                  disabled={submitting}
                  className="min-w-44 bg-gradient-to-r from-[#c23878] to-[#e16fa5] font-extrabold text-white shadow-lg shadow-[#c23878]/20"
                >
                  {submitting ? "Salvataggio…" : "Salva dipendente"}
                </Button>
                </div>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}
