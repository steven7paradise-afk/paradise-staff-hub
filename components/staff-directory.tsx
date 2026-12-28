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
import ui from "./team.module.css";
import { MessageCircle, UserCheck, UserMinus, FileClock, FileText, ChevronRight, ArrowUpRight, LayoutGrid, List, Users, Download, Camera } from "lucide-react";
import { resolveAuthenticatedPhotoUrl } from "@/lib/photo-url";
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
  const [todayFilter,setTodayFilter] = useState<"PRESENTE" | "ASSENTE" | "">("");
  const [list, setList] = useState(true);
  const [previewId, setPreviewId] = useState("");
  const [mobileProfile, setMobileProfile] = useState(false);
  const [wide, setWide] = useState(false);
  const directory = React.useRef<HTMLDivElement>(null);
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [archiveMode, setArchiveMode] = useState(false);
  const [expiryMode, setExpiryMode] = useState(false);
  const [monthlyOverviewMode, setMonthlyOverviewMode] = useState<MonthlyOverviewMode | null>(null);
  
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  
  const [isEditing, setIsEditing] = useState(false);
  const [fileTab,setFileTab] = useState<"Contratti"|"Documenti"|"Cronologia">("Contratti");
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
  const hireDialog = React.useRef<HTMLDialogElement>(null);
  const [hireStep,setHireStep] = useState(0);
  const createOpen = showCreateModal && Boolean(newEmployeeForm);
  const hireSteps = [
    ["Persona","Dati personali","Inserisci i dati e i contatti del dipendente. I campi con * sono obbligatori."],
    ["Ruolo","Ruolo e sede","Indica dove lavorerà e chi sarà il suo responsabile."],
    ["Contratto","Contratto e amministrazione","Inserisci le date del rapporto e i dati amministrativi disponibili."],
    ["Accessi","Accesso a My Paradise","Lascia vuoti entrambi i campi per generare il PIN automaticamente."],
  ];
  function changeStep(index:number) {
    setErrorMsg("");
    setHireStep(index);
  }
  function cancelHire() {
    setShowCreateModal(false);
    setNewEmployeeForm(null);
    setErrorMsg("");
    setPinInput("");
    setPinConfirmInput("");
  }
  useEffect(()=>{
    const modal = hireDialog.current;
    if(!createOpen || !modal) return;
    const previous = document.body.style.overflow;
    modal.showModal();
    document.body.style.overflow = "hidden";
    return ()=>{modal.close();document.body.style.overflow = previous};
  },[createOpen]);
  useEffect(()=>{
    if(createOpen) hireDialog.current?.querySelector("h3")?.focus({preventScroll:true});
  },[createOpen,hireStep]);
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
      let active = true;
      setLoadingStats(true);
      fetch(`/api/employees/${selectedEmployee.id}/stats`)
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (active) setStats(data);
        })
        .catch(err => console.error("Error loading stats:", err))
        .finally(() => { if (active) setLoadingStats(false); });
      return () => {active=false};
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
    setStats(null);
    setEmploymentHistory([]);
    setFileTab("Contratti");
    setShowFullForm(false);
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
    setTodayFilter("");
    setSearchQuery("");
    setFilterLocation("");
    setFilterRole("");
    setFilterManager("");
    setArchiveMode(mode === "former");
    setExpiryMode(mode === "expiring");
    setMonthlyOverviewMode(null);
    setFilterStatus("");
  };

  const monthDialog = React.useRef<HTMLDialogElement>(null);
  const monthlySections = [
    ["ABSENCES", "Assenze", monthlyOverview.absences, Calendar],
    ["HOLIDAYS", "Ferie", monthlyOverview.holidays, Umbrella],
    ["SICKNESS", "Malattie", monthlyOverview.sickness, HeartPulse],
    ["LATE", "Ritardi", monthlyOverview.late, AlarmClock],
  ] as const;
  const monthOpen = monthlyOverviewMode !== null;
  useEffect(() => {
    const element = monthDialog.current;
    if (!monthOpen || !element) return;
    element.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [monthOpen]);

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
    if (todayFilter && emp.attendanceToday?.status !== todayFilter) return false;
    if (expiryMode && !isUpcomingContractExpiry(emp)) return false;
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
  const inDirectory = !(selectedEmployee && isEditing && editForm);
  useEffect(() => {
    if (!directory.current) return;
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 900));
    observer.observe(directory.current);
    return () => observer.disconnect();
  }, [inDirectory]);
  const selectedProfile = filteredStaff.find(person => person.id === previewId);
  const preview = wide ? selectedProfile ?? filteredStaff[0] : mobileProfile ? selectedProfile : undefined;
  useEffect(() => {
    if (!wide && preview && inDirectory && !dialog.current?.open) dialog.current?.showModal();
  }, [wide, preview, inDirectory]);
  const currentTeam = staff.filter(person => !isArchivedEmployee(person));
  const statsToday = [
    ["active", "Dipendenti", currentTeam.length, Users],
    ["PRESENTE", "Presenti ora", currentTeam.filter(person=>person.attendanceToday?.status==="PRESENTE").length, UserCheck],
    ["ASSENTE", "Assenti oggi", currentTeam.filter(person=>person.attendanceToday?.status==="ASSENTE").length, UserMinus],
    ["expiring", "Scadenze entro 30 gg", currentTeam.filter(isUpcomingContractExpiry).length, FileClock],
  ] as const;
  const hasActiveDirectoryFilters = Boolean(
    todayFilter || searchQuery || filterLocation || filterStatus || filterRole || filterManager || expiryMode
  );
  const clearDirectoryFilters = () => {
    setTodayFilter("");
    setSearchQuery("");
    setFilterLocation("");
    setFilterStatus("");
    setFilterRole("");
    setFilterManager("");
    setExpiryMode(false);
    setMonthlyOverviewMode(null);
  };
  const openEmployeeProfile = (employee: Employee) => {
    setStats(null);
    setEmploymentHistory([]);
    setFileTab("Contratti");
    setShowFullForm(false);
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

    if (pinInput !== pinConfirmInput) {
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


    const dismissEdit = () => {
      if (selectedEmployee) setEditForm({...selectedEmployee});
      setShowFullForm(false);
      setErrorMsg("");
      setPinInput("");
      setPinConfirmInput("");
      setPasswordInput("");
    };
    return (
      <div className={cn(ui.page,ui.employee)}>
        <button className={ui.back} onClick={()=>{
          dismissEdit();
          setIsEditing(false);
          setSelectedEmployee(null);
          resetRenewalForm();
        }}><ChevronLeft/>Torna all'elenco</button>
        <div className={ui.employeeHero}>
          <svg className={ui.silk} viewBox="0 0 1000 185" preserveAspectRatio="none" aria-hidden="true">
            {Array.from({length:36},(_,i)=><path key={i} d={`M-12 ${200+i} C390 ${-100+i*9} 470 ${325-i*6} 760 ${129-i*4} S970 ${113+i*6} 1050 ${-50+i*3}`} stroke="#ffc7e0" opacity=".28" fill="none" strokeWidth=".8"/>)}
          </svg>
          <div className={ui.face}>
            <Portrait person={editForm}/>
            <label className={ui.camera} title="Carica foto">
              {photoUploadingId===editForm.id ? "…" : <Camera/>}
              <input aria-label="Carica foto" className="sr-only" type="file" accept="image/*" disabled={photoUploadingId===editForm.id}
                onChange={e=>{void handleStaffPhotoUpload(editForm.id,e.currentTarget.files?.[0]);e.currentTarget.value=""}}/>
            </label>
          </div>
          <div className={ui.bio}>
            <div><h1>{editForm.name}</h1><span data-active={editForm.active}>{editForm.active?"Attivo":"Disattivato"}</span></div>
            <p>{editForm.mansione || "Mansione non specificata"}</p>
            <div>
              {editForm.email && <a href={`mailto:${editForm.email}`}><Mail/>{editForm.email}</a>}
              {editForm.whatsappPhone && <a href={`tel:${editForm.whatsappPhone}`}><Phone/>{editForm.whatsappPhone}</a>}
            </div>
          </div>
          <button type="button" className={ui.primary} aria-expanded={showFullForm} onClick={()=>showFullForm ? dismissEdit() : setShowFullForm(true)}>
            {showFullForm ? <><X/>Chiudi modifica</> : <><Pencil/>Modifica dipendente</>}
          </button>
        </div>
        <dl className={ui.jobFacts}>
          <div><dt><MapPin/>Sede</dt><dd>{editForm.location}</dd></div>
          <div><dt><Calendar/>Data di assunzione</dt><dd>{profileDate(editForm.contractStart)}</dd></div>
          <div><dt><Briefcase/>Contratto</dt><dd>{editForm.contractType || "Non specificato"}</dd></div>
        </dl>
        <div className={ui.metrics} aria-busy={loadingStats}>
          {([
            ["Lavori completati", stats?.jobs, "", CheckCircle],
            ["Ore lavorate", stats?.hours, " h", Clock3],
            ["Turni effettuati", stats?.shifts, "", Calendar],
            ["Malattia · anno", editForm.sicknessStats && {count:editForm.sicknessStats.totalDays,growth:null}, " gg", HeartPulse],
          ] as const).map(([label,metric,unit,Icon])=>(
            <div key={label}>
              <span><Icon/>{label}</span>
              <strong>{metric ? metric.count.toLocaleString("it-IT")+unit : loadingStats ? "…" : "—"}</strong>
              {metric && metric.growth!==null && metric.growth!==0 && <small data-up={metric.growth>0} title="Rispetto al mese precedente">{metric.growth>0?"+":""}{metric.growth}%</small>}
            </div>
          ))}
        </div>
        <p className={ui.period}>{!stats && !loadingStats ? "Statistiche mensili non disponibili" : monthlyOverview.monthLabel+" · Variazione rispetto al mese precedente"}</p>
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

        {showFullForm ? (
          <form onSubmit={handleSaveEmployee} className={ui.editArea}>
              <div className="space-y-6 animate-in fade-in duration-200">
                <div className="rounded-2xl border border-[#F3B5D4] bg-[#FFF8FC] p-4 text-xs font-bold text-[#B83D7F] flex items-center justify-between">
                  <span>Modifica completa dati dipendente attiva</span>
                  <button
                    type="button"
                    onClick={dismissEdit}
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
                    onClick={dismissEdit}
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

          </form>
        ) : <>
          <div className={ui.fileTabs}>
            {([["Contratti",Briefcase],["Documenti",FileText],["Cronologia",Clock3]] as const).map(([label,Icon])=>(
              <button key={label} aria-pressed={fileTab===label} onClick={()=>setFileTab(label)}><Icon/>{label}</button>
            ))}
          </div>
          <section hidden={fileTab!=="Contratti"}>
            <div className={ui.fileTitle}>
              <h2>Contratti e rinnovi</h2>
              <button type="button" className={ui.primary} onClick={openRenewalForm}><Plus/>Aggiungi proroga o rinnovo</button>
            </div>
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

            <div className={ui.contracts}>
              {!contracts.length && <p>Nessuna data di contratto registrata.</p>}
              {contracts.map((c,index)=>(
                <article key={index}>
                  <div className={ui.contractType}><ClipboardList/><div><h3>{c.tipo}</h3>
                    <span data-current={c.stato==="Attivo"}>{c.stato}</span></div>
                  </div>
                  <div><small>Inizio</small>{c.inizio}</div>
                  <div><small>Fine</small>{c.fine}</div>
                  <div className={ui.contractNotes}>
                    {c.rinnovatoIl!=="—" && <span>Rinnovato il {c.rinnovatoIl}</span>}
                    {c.scadenza!=="—" && <span>{c.scadenza}</span>}
                    {c.note && <span>{c.note}</span>}
                    {c.documentUrl && <a href={c.documentUrl} target="_blank" rel="noopener noreferrer"><ExternalLink/>{c.documentTitle || "Apri PDF"}</a>}
                  </div>
                  {c.historyIndex!==undefined && <div className={ui.rowActions}>
                    <button type="button" aria-label="Modifica proroga o rinnovo" onClick={()=>openRenewalEditForm(c.historyIndex!)}><Pencil/></button>
                    <button type="button" aria-label="Elimina rinnovo" onClick={()=>deleteContractRenewal(c.historyIndex!)}><Trash2/></button>
                  </div>}
                </article>
              ))}
            </div>
          </section>
          <section hidden={fileTab!=="Documenti"} className={ui.documents}>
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

          </section>
          <section hidden={fileTab!=="Cronologia"}>
            <div className={ui.fileTitle}>
              <h2>Storico lavorativo</h2>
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
            {loadingEmploymentHistory ? <p>Caricamento storico…</p> :
              !visibleEmploymentHistory.length ? <p>Nessun evento lavorativo registrato.</p> :
              <ol className={ui.events}>
                {visibleEmploymentHistory.map(event=>(
                  <li key={event.id}>
                    <time>{profileDate(event.occurredAt)} {event.timeKnown!==false && new Date(event.occurredAt).toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Rome"})}</time>
                    <div><strong>{event.type}</strong><p>{event.note}</p></div>
                    <span className={employmentHistoryBadgeClass(event)}>{event.status}</span>
                  </li>
                ))}
              </ol>}
          </section>
        </>}
      </div>
    );
  };

  if (selectedEmployee && isEditing && editForm) {
    return renderFullscreenEditor();
  }

  const profile = preview && (
        <div key={preview.id} className={ui.profile}>
          <div className={ui.cover} style={{backgroundPosition: `${(preview.name.charCodeAt(0)%5)*25}% center`}}>
            <svg viewBox="0 0 360 128" preserveAspectRatio="none" aria-hidden="true">
              {Array.from({length:31},(_,i)=><path key={i} d={`M-12 ${58+i*3} C120 ${-60+i*6} 205 ${220-i*6} 380 ${14+i*2}`} stroke="white" opacity=".34" fill="none" strokeWidth=".65"/>)}
            </svg>
          </div>
          <div className={ui.face}><Portrait person={preview}/>
            {isAuthorizedToEdit && <label title="Cambia foto" className={ui.camera}>{photoUploadingId===preview.id ? "…" : <Camera/>}
              <input aria-label="Cambia foto" type="file" accept="image/*,.heic,.heif" className="sr-only" disabled={photoUploadingId===preview.id}
                onChange={e=>{void handleStaffPhotoUpload(preview.id,e.currentTarget.files?.[0]);e.currentTarget.value=""}}/>
            </label>}
          </div>
          <h2 id="team-name">{preview.name}</h2>
          <p>{preview.mansione || "Collaboratore"} · {preview.employeeStatus}</p>
          <TeamDetails person={preview} admin={isAuthorizedToEdit}
            edit={(modify=false)=>{setMobileProfile(false);openEmployeeProfile(preview);setShowFullForm(modify)}}/>
          {errorMsg && <p role="alert">{errorMsg}</p>}
        </div>
  );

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

      <div ref={directory} className={ui.page}>
        <div className={ui.top}>
          <h1>Il team</h1>
          <div className={ui.actions}>
            {canManageContractRenewals && <Link href="/staff/riepilogo"><Calendar/>Presenze</Link>}
            <button onClick={printStaffListPdf} aria-label="Stampa elenco" title="Stampa elenco"><Printer/></button>
            {isAuthorizedToEdit && <>
              <button onClick={() => exportWorkforceExcel(staff)} aria-label="Esporta personale attivo in Excel" title="Excel forza lavoro"><Download/></button>
              <button className={ui.primary} onClick={() => {
                  setHireStep(0);
                  setCustomMansioneCreate(false);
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
                }}>
                <Plus/>Nuovo dipendente
              </button>
            </>}
          </div>
        </div>
        <div className={ui.pulse} aria-label="Situazione di oggi">
          <svg className={ui.waves} viewBox="0 0 1100 126" preserveAspectRatio="none" aria-hidden="true">
            {Array.from({length:34},(_,i)=><path key={i} d={`M-12 ${110+i} C250 ${-60+i*7} 320 ${252-i*3} 590 ${84+i*4} S910 ${184-i*5} 1120 ${-26+i*4}`} stroke="#ffd0e7" opacity=".21" fill="none" strokeWidth=".7"/>)}
          </svg>
          {statsToday.map(([mode,title,value,Icon]) => (
            <button key={mode} aria-pressed={mode==="expiring" ? expiryMode : mode==="active" ? !archiveMode && !expiryMode && !todayFilter : todayFilter===mode}
              onClick={()=>{
                selectOverview(mode==="expiring" && !expiryMode ? "expiring" : "active");
                if(mode==="PRESENTE" || mode==="ASSENTE") setTodayFilter(todayFilter===mode ? "" : mode);
              }}>
              <Icon/><span>{title}</span><strong>{value}</strong>
            </button>
          ))}
        </div>
        <div className={ui.summary}>
          <h2><Calendar/><span>{monthlyOverview.monthLabel}</span></h2>
          {monthlySections.map(([mode,label,ids,Icon]) => (
            <button key={mode} onClick={() => setMonthlyOverviewMode(mode)} aria-haspopup="dialog" aria-expanded={monthlyOverviewMode === mode}>
              <Icon/><span>{label}<strong>{ids.length}</strong></span>
            </button>
          ))}
        </div>
        {monthlyOverviewMode && (
          <dialog ref={monthDialog} className={ui.month} aria-labelledby="monthly-title"
            onClose={()=>setMonthlyOverviewMode(null)}>
            <div className={ui.monthTop}>
              <div>
                <span><Calendar/>{monthlyOverview.monthLabel}</span>
                <h2 id="monthly-title">{monthlySections.find(([mode])=>mode===monthlyOverviewMode)?.[1]}
                  <small>{visibleMonthlyRecords.length} {visibleMonthlyRecords.length===1 ? "evento" : "eventi"}</small>
                </h2>
              </div>
              <button aria-label="Chiudi dettaglio" onClick={()=>monthDialog.current?.close()}><X/></button>
            </div>
            <div className={ui.monthSwitch}>
              {monthlySections.map(([mode,label,ids,Icon])=>(
                <button key={mode} aria-pressed={mode===monthlyOverviewMode} onClick={()=>setMonthlyOverviewMode(mode)}>
                  <Icon/>{label}<b>{ids.length}</b>
                </button>
              ))}
            </div>
            <div key={monthlyOverviewMode} className={ui.monthRows} aria-live="polite">
              {visibleMonthlyRecords.length===0 && <p>Nessun evento registrato nel mese.</p>}
              {visibleMonthlyRecords.map(record=>{
                const person = staff.find(emp=>emp.id===record.userId);
                return <article key={record.id} className={ui.monthRow}>
                  <div className={ui.monthPerson}>
                    {person && <Portrait person={person}/>}
                    <div><h3>{record.personName}</h3>{person && <p>{person.location}</p>}</div>
                  </div>
                  <span className={ui.result} data-status={record.status}>
                    {record.status==="GIUSTIFICATA" ? <CheckCircle/> : record.status==="IN ATTESA" ? <Clock3/> : <AlertTriangle/>}
                    {record.status.slice(0,1)+record.status.slice(1).toLowerCase()}
                  </span>
                  <div className={ui.when}>
                    <span><Calendar/>{record.dateLabel}</span>
                    <span><Clock3/>{record.timeLabel}</span>
                  </div>
                  <div className={ui.reason}><strong>{record.eventLabel}</strong>{record.note && <p>{record.note}</p>}</div>
                  {person && <button className={ui.visit} onClick={()=>{
                    monthDialog.current?.close();
                    selectOverview(isArchivedEmployee(person) ? "former" : "active");
                    setPreviewId(person.id);
                    setMobileProfile(!wide);
                    if (wide) requestAnimationFrame(()=>directory.current?.querySelector("aside")?.scrollIntoView({block:"nearest"}));
                  }}>Vedi profilo <ArrowUpRight/></button>}
                </article>;
              })}
            </div>
          </dialog>
        )}

      {successMsg && (
        <div className="p-3.5 text-xs font-semibold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/20 rounded-2xl border border-emerald-200 dark:border-emerald-900">
          {successMsg}
        </div>
      )}

      {errorMsg && !selectedEmployee && !createOpen && (
        <div className="p-3.5 text-xs font-semibold text-rose-700 bg-rose-50 dark:bg-rose-950/20 rounded-2xl border border-rose-200 dark:border-rose-900">
          {errorMsg}
        </div>
      )}


        <div className={ui.workspace}>
        <div className={ui.directory}>
        <div className={ui.tabs}>
          <button aria-pressed={!archiveMode} onClick={() => selectOverview("active")}><Users/>Team <b>{staff.length-archivedCount}</b></button>

          <button aria-pressed={archiveMode} onClick={() => selectOverview("former")}><Archive/>Archivio <b>{archivedCount}</b></button>
        </div>
        <div className={ui.tools}>
          <label><Search/><input type="search" aria-label="Cerca nel personale" placeholder="Nome, email o mansione" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)}/></label>
          <button aria-expanded={showFilters} aria-pressed={showFilters || !!(filterLocation || filterRole || filterStatus || filterManager)} onClick={()=>setShowFilters(!showFilters)}><SlidersHorizontal/>Filtri</button>
          <div>
            <button aria-label="Schede" aria-pressed={!list} onClick={()=>setList(false)}><LayoutGrid/></button>
            <button aria-label="Elenco" aria-pressed={list} onClick={()=>setList(true)}><List/></button>
          </div>
        </div>
        {showFilters && <div className={ui.filters}>
            <select value={filterLocation} onChange={(event) => setFilterLocation(event.target.value)} aria-label="Sede">
              <option value="">Tutti i saloni</option>
              {locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
            </select>
            <select value={filterRole} onChange={(event) => setFilterRole(event.target.value)} aria-label="Ruolo">
              <option value="">Tutti i ruoli</option>
              {ROLE_OPTIONS.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
            </select>
            <select value={filterStatus} onChange={(event) => setFilterStatus(event.target.value)} aria-label="Stato">
              <option value="">Tutti gli stati</option>
              {STATUS_OPTIONS.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
            <select value={filterManager} onChange={(event) => setFilterManager(event.target.value)} aria-label="Responsabile">
              <option value="">Tutti i responsabili</option>
              {managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
            </select>
        </div>}
        <div className={ui.count}>
          <span aria-live="polite">{filteredStaff.length} {filteredStaff.length === 1 ? "profilo" : "profili"}{expiryMode && " · Scadenze entro 30 giorni"}{todayFilter==="PRESENTE" && " · Presenti ora"}{todayFilter==="ASSENTE" && " · Assenti oggi"}</span>
          {hasActiveDirectoryFilters && <button onClick={clearDirectoryFilters}>Azzera filtri <X/></button>}
        </div>
        {!filteredStaff.length && <p className={ui.empty}>Nessun profilo trovato.</p>}
        <div className={list ? ui.list : ui.grid}>
          {list && filteredStaff.length>0 && <div className={ui.columns}><span>Dipendente</span><span>Sede</span><span>Turno di oggi</span><span>Presenza</span></div>}
          {filteredStaff.map(emp=>(
            <button className={ui.person} aria-pressed={preview?.id===emp.id} key={emp.id} onClick={()=>{setPreviewId(emp.id);setMobileProfile(!wide)}} aria-label={`Apri la scheda di ${emp.name}`}>
              <span className={ui.identity}><span className={ui.headshot} data-online={emp.attendanceToday?.status==="PRESENTE" && emp.active}><Portrait person={emp}/></span><span><strong>{emp.name}</strong><small>{emp.mansione || "Collaboratore"}</small></span></span>
              <span className={ui.site}><MapPin/>{emp.location}</span>
              <span className={ui.shift}><Clock3/>{shiftTime(emp)}</span><Presence person={emp}/><ChevronRight/>
            </button>
          ))}
        </div>
        </div>
        {wide ? (preview && <aside key={preview.id} aria-label="Scheda dipendente" className={ui.side}>{profile}</aside>) :
          (preview && <dialog aria-labelledby="team-name" ref={dialog} className={ui.dialog} onClose={()=>setMobileProfile(false)}>
            <button className={ui.close} aria-label="Chiudi" onClick={()=>dialog.current?.close()}><X/></button>
            {profile}
          </dialog>)}
        </div>
      </div>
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

      {createOpen && newEmployeeForm && (
        <dialog ref={hireDialog} className={ui.hire} aria-labelledby="hire-title"
          onCancel={event=>{event.preventDefault();if(!submitting) cancelHire()}}>
          <div className={ui.hireTitle}>
            <svg className={ui.hireWaves} viewBox="0 0 550 120" preserveAspectRatio="none" aria-hidden="true">
              {Array.from({length:32},(_,i)=><path key={i} d={`M0 ${126+i} C210 ${-98+i*6} 290 ${223-i*7} 560 ${24+i*3}`} stroke="#ffc5e3" opacity=".38" fill="none" strokeWidth=".75"/>)}
            </svg>
            <UserPlus/>
            <div><p>Staff Paradise</p><h2 id="hire-title">Nuovo dipendente</h2></div>
            <button type="button" disabled={submitting} aria-label="Chiudi" onClick={cancelHire}><X/></button>
          </div>
          <div className={ui.hireSteps}>
            {hireSteps.map(([title],index)=>(
              <button key={title} type="button" aria-current={index===hireStep?"step":undefined}
                disabled={index>=hireStep || submitting} onClick={()=>changeStep(index)}>
                <span>{index<hireStep ? <Check/> : index+1}</span>{title}
              </button>
            ))}
          </div>
          <form onSubmit={e=>{
            e.preventDefault();
            if(submitting) return;
            if(hireStep<hireSteps.length-1) changeStep(hireStep+1);
            else void handleCreateEmployee(e);
          }}>
            <div key={hireStep} className={ui.hireBody}>
              <h3 tabIndex={-1}>{hireSteps[hireStep][1]}</h3>
              <p>{hireSteps[hireStep][2]}</p>
              {hireStep===0 && <div className={ui.hireFields}>
                  <label>
                    <span>Nome e cognome <b>*</b></span>
                    <Field required autoComplete="name" value={newEmployeeForm.name || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, name: e.target.value } : null)} placeholder="Es. Angela Bianchi" />
                  </label>
                  <label>
                    <span>Email aziendale <b>*</b></span>
                    <Field required type="email" autoComplete="email" value={newEmployeeForm.email || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, email: e.target.value } : null)} placeholder="nome@paradisebeauty.it" />
                  </label>
                  <label>
                    <span>Numero WhatsApp</span>
                    <Field inputMode="tel" autoComplete="tel" value={newEmployeeForm.whatsappPhone || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, whatsappPhone: e.target.value } : null)} placeholder="+39 333 000 0000" />
                  </label>
                  <label>
                    <span>Foto profilo</span>
                    <Field type="url" value={newEmployeeForm.photoUrl || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, photoUrl: e.target.value } : null)} placeholder="Incolla il link della foto" />
                  </label>
                  <label>
                    <span>Data di nascita</span>
                    <Field type="date" value={newEmployeeForm.birthDate || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, birthDate: e.target.value } : null)} />
                  </label>
                  <label>
                    <span>Codice fiscale</span>
                    <Field value={newEmployeeForm.fiscalCode || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, fiscalCode: e.target.value.toUpperCase() } : null)} placeholder="Codice fiscale" />
                  </label>
              </div>}
              {hireStep===1 && <div className={ui.hireFields}>
                  <label><span>Reparto *</span><Select required aria-label="Reparto" value={newEmployeeForm.department_key || ""} onChange={e=>setNewEmployeeForm(prev=>prev?{...prev,department_key:e.target.value}:null)}><option value="">Seleziona un reparto</option>{departments.map(d=><option key={d.key} value={d.key}>{d.name}</option>)}</Select></label>
                  <label>
                    <span>Mansione <b>*</b></span>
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
                    {customMansioneCreate && <Field required maxLength={100} value={newEmployeeForm.mansione || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, mansione: e.target.value } : null)} placeholder="Scrivi la nuova mansione" />}
                  </label>
                  <label>
                    <span>Livello professionale</span>
                    <Select value={newEmployeeForm.professionalLevel || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, professionalLevel: e.target.value as ProfessionalLevel } : null)}>
                      <option value="">Non specificato</option>
                      {PROFESSIONAL_LEVELS.map(level => <option key={level} value={level}>{level}</option>)}
                    </Select>
                  </label>
                  <label>
                    <span>Salone <b>*</b></span>
                    <Select required value={newEmployeeForm.sedeId || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, sedeId: e.target.value } : null)}>
                      {locations.map((loc) => <option key={loc.id} value={loc.id}>{loc.name}</option>)}
                    </Select>
                  </label>
                  <label>
                    <span>Responsabile</span>
                    <Select value={newEmployeeForm.managerId || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, managerId: e.target.value } : null)}>
                      <option value="">Nessuno</option>
                      {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </Select>
                  </label>
                  <label>
                    <span>Stato <b>*</b></span>
                    <Select value={newEmployeeForm.employeeStatus || "Attivo"} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, employeeStatus: e.target.value } : null)}>
                      {STATUS_OPTIONS.map((status) => <option key={status} value={status}>{status}</option>)}
                    </Select>
                  </label>
                  <label>
                    <span>Ruolo sistema <b>*</b></span>
                    <Select value={newEmployeeForm.role || "DIPENDENTE"} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, role: e.target.value } : null)}>
                      {createRoleOptions.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
                    </Select>
                  </label>
                  <label className={ui.exclude}><input type="checkbox" checked={newEmployeeForm.mcp_excluded === true} onChange={e=>setNewEmployeeForm(prev=>prev?{...prev,mcp_excluded:e.target.checked}:null)} />Escludi dai connettori MCP</label>
              </div>}
              {hireStep===2 && <div className={ui.hireFields}>
                  <label>
                    <span>Inizio rapporto <b>*</b></span>
                    <Field required type="date" value={newEmployeeForm.contractStart || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, contractStart: e.target.value } : null)} />
                  </label>
                  <label>
                    <span>Fine contratto</span>
                    <Field type="date" min={newEmployeeForm.contractStart} value={newEmployeeForm.contractEnd || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, contractEnd: e.target.value } : null)} />
                  </label>
                  <label>
                    <span>IBAN</span>
                    <Field value={newEmployeeForm.iban || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, iban: e.target.value.toUpperCase() } : null)} placeholder="IT00 0000 0000 0000 0000 0000 000" />
                  </label>
                  <label>
                    <span>Note amministrazione HR</span>
                    <textarea value={newEmployeeForm.hrNotes || ""} onChange={(e) => setNewEmployeeForm(prev => prev ? { ...prev, hrNotes: e.target.value } : null)} placeholder="Aggiungi informazioni interne sul contratto o sul dipendente…" rows={2} />
                  </label>
                  <WorkforceFields value={newEmployeeForm.workforceData}
                    onChange={workforceData => setNewEmployeeForm(prev => prev ? { ...prev, workforceData } : prev)} />
              </div>}
              {hireStep===3 && <>
                <div className={ui.hireFields}>
                  <label>
                    <span>PIN (4–6 cifre)</span>
                    <Field type="password" inputMode="numeric" autoComplete="off" value={pinInput} onChange={(e) => setPinInput(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="Genera automaticamente" maxLength={6} />
                  </label>
                  <label>
                    <span>Conferma PIN</span>
                    <Field type="password" inputMode="numeric" autoComplete="off" value={pinConfirmInput} onChange={(e) => setPinConfirmInput(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="Ripeti il PIN" maxLength={6} />
                  </label>
                </div>
                <h4>Accessi abilitati</h4>
                <p>Seleziona le aree visibili al dipendente.</p>
                <div className={ui.permissions}>
                  {ACCESS_PRESETS.map(access=>{
                    const active = newEmployeeForm.accessList?.includes(access) ?? false;
                    return <button key={access} aria-pressed={active} type="button" onClick={()=>toggleAccessInCreate(access)}>
                      {active && <Check/>}{ACCESS_LABELS[access] || access}
                    </button>;
                  })}
                </div>
                <div className={ui.invitation}><Mail/><p>Invito personale per <strong>{newEmployeeForm.email}</strong>. Al primo accesso sarà necessario cambiare la password provvisoria.</p></div>
              </>}
            </div>
            {errorMsg && <p role="alert" className={ui.hireError}>{errorMsg}</p>}
            <div className={ui.hireFooter}>
              <button type="button" disabled={submitting} onClick={()=>hireStep ? changeStep(hireStep-1) : cancelHire()}>
                {hireStep ? <><ChevronLeft/>Indietro</> : "Annulla"}
              </button>
              <span>{hireStep+1} di {hireSteps.length}</span>
              <button type="submit" disabled={submitting}>{hireStep<3 ? <>Continua<ChevronRight/></> : submitting ? "Salvataggio…" : "Salva dipendente"}</button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}

function Portrait({person}: {person: Employee}) {
  const src = resolveAuthenticatedPhotoUrl(person.photoUrl);
  const [broken,setBroken] = useState("");
  const parts = person.name.trim().split(/\s+/);
  return <span className={ui.avatar} aria-hidden="true">
    {src && broken !== src ? <img loading="lazy" src={src} alt="" onError={()=>setBroken(src)}/> :
      (parts[0].slice(0,1)+(parts.length>1 ? parts[parts.length-1].slice(0,1) : "")).toUpperCase()}
  </span>;
}

function shiftTime(person: Employee) {
  const a = person.attendanceToday;
  return a?.plannedStart ? [a.plannedStart,a.plannedEnd].filter(Boolean).join(" – ") : "Senza turno";
}

function Presence({person}: {person: Employee}) {
  const a = person.attendanceToday;
  const labels = {
    PRESENTE:"Presente", IN_PAUSA:"In pausa", USCITO:"Uscito", ASSENTE:"Assente",
    ATTESO:"Atteso", RIPOSO:"Riposo", GIUSTIFICATO:"Giustificato", NESSUN_TURNO:person.employeeStatus,
    RITARDO_DA_APPROVARE:"Ritardo da confermare", RITARDO_RIFIUTATO:"Ritardo rifiutato"
  };
  const status = !person.active ? null : a?.lateApprovalStatus==="PENDING" ? "RITARDO_DA_APPROVARE" : a?.absent ? "ASSENTE" : a?.status;
  return <span className={ui.presence} data-state={status}>{status ? labels[status] : person.employeeStatus}</span>;
}

const detailSections = ["Anagrafica","Presenze","Contratti","Documenti","Permessi","Cronologia"] as const;
function profileDate(value?: string | null) {
  if (!value || Number.isNaN(Date.parse(value))) return "—";
  return new Date(value).toLocaleDateString("it-IT",{day:"numeric",month:"short",year:"numeric",timeZone:"Europe/Rome"});
}

function TeamDetails({person,admin,edit}:{person:Employee;admin:boolean;edit:(modify?:boolean)=>void}) {
  const [section,setSection] = useState<typeof detailSections[number] | "Password">("Anagrafica");
  const [events,setEvents] = useState<EmploymentHistoryEvent[] | null>(null);
  const [failed,setFailed] = useState(false);
  const needsHistory = section==="Cronologia" || section==="Permessi" || section==="Presenze";
  useEffect(()=>{
    if (!needsHistory || events || failed) return;
    const controller = new AbortController();
    fetch(`/api/employees/${encodeURIComponent(person.id)}/history`,{cache:"no-store",signal:controller.signal})
      .then(async response=>{
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!Array.isArray(data.events)) throw Error();
        if (!controller.signal.aborted) setEvents(data.events);
      }).catch(()=>{if (!controller.signal.aborted) setFailed(true)});
    return ()=>controller.abort();
  },[person.id,needsHistory,events,failed]);

  const history = [...(events ?? [])];
  if (person.lastEditedAt) history.push({
    id:"latest-edit",type:"Ultima modifica anagrafica",status:person.lastEditedByName || "",
    occurredAt:person.lastEditedAt,note:""
  });
  const visible = history.filter(e=>section==="Cronologia" ||
    (section==="Permessi" ? /ferie|permesso|riposo/i.test(e.type) : matchesEmploymentHistoryFilter(e,"ATTENDANCE")))
    .sort((a,b)=>Date.parse(b.occurredAt)-Date.parse(a.occurredAt));
  const digits = person.whatsappPhone?.replace(/\D/g,"").replace(/^00/,"");
  const number = /^3\d{9}$/.test(digits) ? "39"+digits : digits;
  const today = person.attendanceToday;
  return <>
    <div className={ui.quick}>
      {number && <a href={`https://wa.me/${number}`} target="_blank" rel="noopener noreferrer"><MessageCircle/>WhatsApp</a>}
      {person.email && <a href={`mailto:${person.email}`}><Mail/>Email</a>}
      {admin && <button onClick={()=>edit(true)}><Pencil/>Modifica</button>}
      {admin && person.role!=="ZERO" && <button aria-pressed={section==="Password"} onClick={()=>setSection(section==="Password"?"Anagrafica":"Password")}><Key/>Password</button>}
    </div>
    <div className={ui.sections} aria-label="Sezioni profilo">
      {detailSections.map(label=><button key={label} aria-pressed={section===label} onClick={()=>setSection(label)}>{label}</button>)}
    </div>
    <div className={ui.panel} key={section}>
      {section==="Password" && admin && person.role!=="ZERO" &&
        <ResetPasswordEmail id={person.id} enabled={person.active} email={person.email}/>}
      {section==="Anagrafica" && <>
        <span><MapPin/>{person.location}</span>
        <span><Clock3/>{shiftTime(person)}<Presence person={person}/></span>
        {person.managerName && <span><User/>Responsabile · {person.managerName}</span>}
        {person.whatsappPhone && <a href={`tel:${person.whatsappPhone}`}><Phone/>{person.whatsappPhone}</a>}
        {person.email && <a href={`mailto:${person.email}`}><Mail/>{person.email}</a>}
        {person.contractStart && <span><Briefcase/>Nel team dal {profileDate(person.contractStart)}</span>}
      </>}
      {section==="Presenze" && <>
        <span><Clock3/>{shiftTime(person)}<Presence person={person}/></span>
        {today?.firstEntry && <span>Entrata alle {today.firstEntry}</span>}
        {today?.status==="ASSENTE" && <span>Nessuna timbratura · {today.elapsedMinutes} min oltre il limite</span>}
        <h3>Ritardi e mancate timbrature</h3>
      </>}
      {section==="Contratti" && <>
        {person.contractStart || person.contractEnd || person.contractType ?
          <article><strong>{person.contractType || "Contratto"}</strong>
          <p>Inizio · {profileDate(person.contractStart)}</p>
          <p>Scadenza · {profileDate(person.contractEnd)}</p></article> : <p>Contratto non registrato.</p>}
        {person.contractHistory?.map((row,i)=><article key={i}><strong>{row.tipo || "Rinnovo"}</strong>
          <p>{profileDate(row.startDate)} – {profileDate(row.endDate)}</p><p>{row.status}</p></article>)}
      </>}
      {section==="Documenti" && (person.documents?.length ? person.documents.map(doc=>(
        <a key={doc.id} href={`/api/documents/${encodeURIComponent(doc.id)}/download`} target="_blank" rel="noreferrer">
          <FileText/><span>{doc.title}<small>{profileDate(doc.documentDate || doc.createdAt)}</small></span><ExternalLink/>
        </a>)) : <p>Nessun documento disponibile.</p>)}
      {section==="Permessi" && <h3>Ferie, permessi e riposi</h3>}
      {needsHistory && (failed ? <button onClick={()=>setFailed(false)}>Storico non disponibile. Riprova</button> :
        !events ? <p role="status">Caricamento…</p> : visible.length ?
          <ol>{visible.map(event=><li key={event.id}><small>{profileDate(event.occurredAt)} · {event.status}</small>
            <strong>{event.type}</strong>{event.note && <p>{event.note}</p>}</li>)}</ol>
        : <p>Nessun evento registrato.</p>)}
    </div>
    <button className={ui.primary} onClick={()=>edit()}>Profilo completo <ArrowUpRight/></button>
  </>;
}
