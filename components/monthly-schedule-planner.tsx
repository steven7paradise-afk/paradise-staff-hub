"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Eye,
  Info,
  MapPin,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  WandSparkles,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { schedulePeriod } from "@/lib/schedule-visibility";
import { ScheduleHistory } from "@/components/schedule-history";
import { Button, Field } from "@/components/ui";

type ScheduleCategory = {
  id: string;
  name: string;
  code: string;
  color: string;
  textColor: string;
  locationId?: string | null;
  startTime?: string;
  endTime?: string;
  editableTime?: boolean;
};

type ScheduleWorker = {
  id: string;
  name: string;
  active: boolean;
  role: string;
  locationId: string | null;
};

type ScheduleLocation = { id: string; name: string; active: boolean };
type SavedExtraWorker = { locationId: string; userId: string };
type AllowedScheduleMonth = { month: number; year: number };
type ScheduleEntry = {
  userId: string;
  locationId?: string | null;
  categoryId: string;
  date: string;
  startTime?: string | null;
  endTime?: string | null;
};
type Assignment = { categoryId: string; startTime?: string | null; endTime?: string | null; locationId?: string | null };
type AssignmentMap = Record<string, Assignment>;
type CellEditor = {
  workerId: string;
  day: number;
  categoryId: string;
  startTime: string;
  endTime: string;
};

type CategoryForm = {
  name: string;
  code: string;
  color: string;
  textColor: string;
  startTime: string;
  endTime: string;
  editableTime: boolean;
};

type CategoryMenu = {
  categoryId: string;
  x: number;
  y: number;
} | null;

type DragCell = {
  workerIndex: number;
  day: number;
};

const monthNames = [
  "GENNAIO",
  "FEBBRAIO",
  "MARZO",
  "APRILE",
  "MAGGIO",
  "GIUGNO",
  "LUGLIO",
  "AGOSTO",
  "SETTEMBRE",
  "OTTOBRE",
  "NOVEMBRE",
  "DICEMBRE",
];

const weekdayShort = ["D", "L", "M", "M", "G", "V", "S"];
const weekdayLong = ["Domenica", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"];
const emptyCategoryForm: CategoryForm = {
  name: "",
  code: "",
  color: "#FFA8DD",
  textColor: "#1F1F1F",
  startTime: "",
  endTime: "",
  editableTime: false,
};

function daysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate();
}

function assignmentKey(workerId: string, day: number) {
  return `${workerId}-${day}`;
}

function createAssignmentsFromEntries(entries: ScheduleEntry[], year: number, month: number, workerIds: string[], locationId?: string, externalWorkerIds: string[] = []) {
  const assignments: AssignmentMap = {};
  const allowed = new Set(workerIds);
  const external = new Set(externalWorkerIds);
  entries.forEach((entry) => {
    const date = new Date(entry.date);
    if (!allowed.has(entry.userId) || date.getUTCFullYear() !== year || date.getUTCMonth() !== month) return;
    const key = assignmentKey(entry.userId, date.getUTCDate());
    const isSelectedLocation = !locationId || entry.locationId === locationId;
    const isExternalOriginal = external.has(entry.userId);
    if (isSelectedLocation || (isExternalOriginal && !assignments[key])) {
      assignments[key] = {
        categoryId: entry.categoryId,
        startTime: entry.startTime,
        endTime: entry.endTime,
        locationId: entry.locationId,
      };
    }
  });
  return assignments;
}

function sameScheduleDay(left: string, right: string) {
  const leftDate = new Date(left);
  const rightDate = new Date(right);
  return (
    leftDate.getUTCFullYear() === rightDate.getUTCFullYear() &&
    leftDate.getUTCMonth() === rightDate.getUTCMonth() &&
    leftDate.getUTCDate() === rightDate.getUTCDate()
  );
}

function replaceScheduleEntry(current: ScheduleEntry[], next: ScheduleEntry) {
  return [
    ...current.filter((entry) => !(entry.userId === next.userId && sameScheduleDay(entry.date, next.date))),
    next,
  ];
}

function removeScheduleEntry(current: ScheduleEntry[], userId: string, date: string, locationId?: string | null) {
  return current.filter((entry) => {
    if (entry.userId !== userId || !sameScheduleDay(entry.date, date)) return true;
    if (locationId && entry.locationId && entry.locationId !== locationId) return true;
    return false;
  });
}

function scheduleEntryFromApi(value: any, fallback: ScheduleEntry): ScheduleEntry {
  return {
    userId: String(value?.user_id ?? value?.userId ?? fallback.userId),
    locationId: value?.location_id ?? value?.locationId ?? fallback.locationId ?? null,
    categoryId: String(value?.category_id ?? value?.categoryId ?? fallback.categoryId),
    date: String(value?.date ?? fallback.date),
    startTime: value?.start_time ?? value?.startTime ?? fallback.startTime ?? null,
    endTime: value?.end_time ?? value?.endTime ?? fallback.endTime ?? null,
  };
}

function minutesBetween(startTime?: string | null, endTime?: string | null) {
  if (!startTime || !endTime) return 0;
  const [startHours, startMinutes] = startTime.split(":").map(Number);
  const [endHours, endMinutes] = endTime.split(":").map(Number);
  if ([startHours, startMinutes, endHours, endMinutes].some((value) => Number.isNaN(value))) return 0;
  return Math.max(0, endHours * 60 + endMinutes - (startHours * 60 + startMinutes));
}

function formatHours(totalMinutes: number) {
  if (!totalMinutes) return "0";
  const hours = totalMinutes / 60;
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(1).replace(".", ",");
}

function categoryAllowsTimeEdit(category?: ScheduleCategory) {
  if (!category) return false;
  const nameLower = category.name.toLowerCase();
  const codeUpper = category.code.toUpperCase();
  return (
    Boolean(category.editableTime) ||
    codeUpper === "P" ||
    codeUpper === "PE" ||
    codeUpper === "F" ||
    codeUpper === "FE" ||
    codeUpper === "M" ||
    codeUpper === "MA" ||
    codeUpper === "ML" ||
    codeUpper === "A" ||
    nameLower.includes("permesso") ||
    nameLower.includes("ferie") ||
    nameLower.includes("malattia") ||
    nameLower.includes("assenza") ||
    nameLower.includes("altro")
  );
}

export function MonthlySchedulePlanner({
  employees,
  locations,
  savedCategories,
  entries,
  savedExtraWorkers,
  canManageCategories,
  canEditPlanning,
  initialWorkersOrder = [],
  initialLocation,
  initialMonth: month,
  initialYear: year,
  allowedMonths,
}: {
  employees: ScheduleWorker[];
  locations: ScheduleLocation[];
  savedCategories: ScheduleCategory[];
  entries: ScheduleEntry[];
  savedExtraWorkers: SavedExtraWorker[];
  canManageCategories: boolean;
  canEditPlanning: boolean;
  initialWorkersOrder?: string[];
  initialLocation?: string;
  initialMonth: number;
  initialYear: number;
  allowedMonths?: AllowedScheduleMonth[];
}) {
  const today = new Date();
  const router = useRouter();
  const [loadingMonth, startTransition] = useTransition();
  const initialLocationId = initialLocation ?? locations[0]?.id ?? "";
  const [selectedLocationId, setSelectedLocationId] = useState(initialLocationId);
  const [secondPrintLocationId, setSecondPrintLocationId] = useState("");
  const tableRef = useRef<HTMLDivElement>(null);
  const [exporting, setExporting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  async function requestSync() {
    setSyncing(true);
    try {
      const response = await fetch("/api/schedules/sync", { method: "POST", headers: { "X-Planning-Sync": "1" } });
      if (response.status !== 202) throw new Error();
      setPlannerMessage("Sincronizzazione richiesta per le sedi attive. Ricarica il planning tra un minuto per vedere gli aggiornamenti.");
    } catch {
      setPlannerMessage("Richiesta di sincronizzazione non riuscita. Riprova.");
    } finally {
      setSyncing(false);
    }
  }
  const [plannerMessage, setPlannerMessage] = useState("");
  const [extraWorkerIdsByLocation, setExtraWorkerIdsByLocation] = useState<Record<string, string[]>>(() =>
    savedExtraWorkers.reduce<Record<string, string[]>>((accumulator, item) => {
      accumulator[item.locationId] = [...(accumulator[item.locationId] ?? []), item.userId];
      return accumulator;
    }, {}),
  );
  const [categories, setCategories] = useState(savedCategories);
  const [scheduleEntries, setScheduleEntries] = useState(entries);
  const [activeCategoryId, setActiveCategoryId] = useState(
    savedCategories.find((category) => !category.locationId || category.locationId === initialLocationId)?.id ?? "",
  );
  const [assignments, setAssignments] = useState<AssignmentMap>(() =>
    createAssignmentsFromEntries(
      scheduleEntries,
      year,
      month,
      employees.filter((employee) => employee.active && !["ZERO", "SUPER_ADMIN"].includes(employee.role)).map((employee) => employee.id),
      initialLocationId,
      savedExtraWorkers.filter((item) => item.locationId === initialLocationId).map((item) => item.userId),
    ),
  );
  const [cellEditor, setCellEditor] = useState<CellEditor | null>(null);
  const [categoryFormOpen, setCategoryFormOpen] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [categoryMenu, setCategoryMenu] = useState<CategoryMenu>(null);
  const [newCategory, setNewCategory] = useState<CategoryForm>(emptyCategoryForm);
  const [workersOrderList, setWorkersOrderList] = useState<string[]>(initialWorkersOrder);
  const [cellSaveStates, setCellSaveStates] = useState<Record<string, "saving" | "error">>({});
  const [dragSelection, setDragSelection] = useState<Set<string>>(() => new Set());
  const [selectionSaving, setSelectionSaving] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const dragStartRef = useRef<DragCell | null>(null);
  const dragSelectionRef = useRef<Set<string>>(new Set());
  const dragMovedRef = useRef(false);
  const suppressCellClickRef = useRef(false);
  const [selectedDay, setSelectedDay] = useState(
    today.getFullYear() === year && today.getMonth() === month ? today.getDate() : 1,
  );

  const saveWorkersOrder = async (newOrder: string[]) => {
    try {
      await fetch("/api/settings/workers-order", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newOrder),
      });
    } catch (err) {
      console.error("Errore nel salvataggio dell'ordine:", err);
    }
  };

  const handleMoveWorker = async (workerId: string, direction: "up" | "down") => {
    const currentActiveIds = activeWorkers.map((w) => w.id);
    const index = currentActiveIds.indexOf(workerId);
    if (index === -1) return;

    let targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= currentActiveIds.length) return;

    const otherId = currentActiveIds[targetIndex];

    const allEmployeeIds = employees.map((e) => e.id);
    const mergedOrder = [...workersOrderList];

    // Ensure all employees are populated in the custom order list
    allEmployeeIds.forEach((id) => {
      if (!mergedOrder.includes(id)) {
        mergedOrder.push(id);
      }
    });

    const idxA = mergedOrder.indexOf(workerId);
    const idxB = mergedOrder.indexOf(otherId);
    if (idxA !== -1 && idxB !== -1) {
      mergedOrder[idxA] = otherId;
      mergedOrder[idxB] = workerId;
    }

    setWorkersOrderList(mergedOrder);
    await saveWorkersOrder(mergedOrder);
  };

  const [bulkWorkerId, setBulkWorkerId] = useState("all");
  const [bulkDaysMode, setBulkDaysMode] = useState("mon-sat");
  const [bulkOverwriteMode, setBulkOverwriteMode] = useState("empty");

  const days = daysInMonth(year, month);
  const monthDays = useMemo(() => Array.from({ length: days }, (_, index) => index + 1), [days]);
  const selectedLocation = locations.find((location) => location.id === selectedLocationId);
  const activeLocations = locations.filter((location) => location.active);
  const visibleCategories = useMemo(
    () => categories.filter((category) => !category.locationId || category.locationId === selectedLocationId),
    [categories, selectedLocationId],
  );
  const activeCategory = visibleCategories.find((category) => category.id === activeCategoryId);
  const selectedExtraWorkerIds = useMemo(() => extraWorkerIdsByLocation[selectedLocationId] ?? [], [extraWorkerIdsByLocation, selectedLocationId]);
  const activeWorkers = useMemo(() => {
    const base = employees.filter((employee) => employee.active && !["ZERO", "SUPER_ADMIN"].includes(employee.role) && employee.locationId === selectedLocationId);
    const plannedExternalIds = new Set(
      scheduleEntries
        .filter((entry) => {
          const date = new Date(entry.date);
          return entry.locationId === selectedLocationId && date.getUTCFullYear() === year && date.getUTCMonth() === month;
        })
        .map((entry) => entry.userId),
    );
    const extraIds = new Set([...selectedExtraWorkerIds, ...plannedExternalIds]);
    const extra = employees.filter((employee) => employee.active && !["ZERO", "SUPER_ADMIN"].includes(employee.role) && employee.locationId !== selectedLocationId && extraIds.has(employee.id));
    
    const combined = [...base, ...extra];
    return combined.sort((a, b) => {
      const idxA = workersOrderList.indexOf(a.id);
      const idxB = workersOrderList.indexOf(b.id);
      if (idxA === -1 && idxB === -1) return a.name.localeCompare(b.name);
      if (idxA === -1) return 1;
      if (idxB === -1) return -1;
      return idxA - idxB;
    });
  }, [employees, scheduleEntries, month, selectedExtraWorkerIds, selectedLocationId, year, workersOrderList]);
  const availableExternalWorkers = useMemo(
    () =>
      employees
        .filter((employee) => employee.active && !["ZERO", "SUPER_ADMIN"].includes(employee.role) && employee.locationId !== selectedLocationId && !activeWorkers.some((worker) => worker.id === employee.id))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [activeWorkers, employees, selectedLocationId],
  );


  const editingEnabled = canEditPlanning && editMode && !loadingMonth;

  function setPlanningEditMode(enabled: boolean) {
    setEditMode(enabled);
    setDragSelection(new Set());
    setCellEditor(null);
    setCategoryFormOpen(false);
    setCategoryMenu(null);
    if (!enabled) setPlannerMessage("Modalità solo visualizzazione attiva.");
    else setPlannerMessage("Modifica attiva: puoi trascinare, cambiare o eliminare i turni.");
  }

  const period = schedulePeriod({ month, year });
  const periods = allowedMonths ?? [year - 1, year, year + 1]
    .filter((y) => y >= 1900 && y <= 2099)
    .flatMap((y) => monthNames.map((_, m) => ({ year: y, month: m })));
  const previous = schedulePeriod({ month, year }, -1);
  const next = schedulePeriod({ month, year }, 1);
  const canNavigate = (value: string) => periods.some((item) => schedulePeriod(item) === value);
  const busy = loadingMonth || selectionSaving || Object.values(cellSaveStates).includes("saving");

  function setScheduleMonth(value: string) {
    if (busy || !canNavigate(value)) return;
    const params = new URLSearchParams({ month: value, location: selectedLocationId });
    startTransition(() => router.push(`/schedules?${params}`, { scroll: false }));
  }

  function setScheduleLocation(locationId: string) {
    setSelectedLocationId(locationId);
    setDragSelection(new Set());
    const locationWorkers = employees.filter((employee) => employee.active && !["ZERO", "SUPER_ADMIN"].includes(employee.role));
    const locationExtraWorkerIds = extraWorkerIdsByLocation[locationId] ?? [];
    setAssignments(createAssignmentsFromEntries(scheduleEntries, year, month, locationWorkers.map((worker) => worker.id), locationId, locationExtraWorkerIds));
    const firstCategory = categories.find((category) => !category.locationId || category.locationId === locationId);
    setActiveCategoryId(firstCategory?.id ?? "");
  }

  async function openCellEditor(workerId: string, day: number) {
    if (!editingEnabled) {
      setPlannerMessage(canEditPlanning ? "Attiva Modifica per cambiare questo turno." : "Vista sola lettura: puoi consultare il planning, ma non modificarlo.");
      return;
    }
    if (!activeCategoryId || !activeCategory) {
      setPlannerMessage("Seleziona o crea una categoria per questo salone.");
      return;
    }
    setDragSelection(new Set());
    const key = assignmentKey(workerId, day);
    const previous = assignments[key];
    const previousCategory = categories.find((item) => item.id === previous?.categoryId);
    const isExternalCommitment = Boolean(previous?.locationId && previous.locationId !== selectedLocationId);
    if (isExternalCommitment) {
      const category = previousCategory ?? activeCategory;
      setCellEditor({
        workerId,
        day,
        categoryId: category.id,
        startTime: previous?.startTime ?? category.startTime ?? "",
        endTime: previous?.endTime ?? category.endTime ?? "",
      });
      return;
    }

    if (!categoryAllowsTimeEdit(activeCategory)) {
      if (previous?.categoryId === activeCategory.id) {
        setCellEditor({
          workerId,
          day,
          categoryId: activeCategory.id,
          startTime: previous?.startTime ?? activeCategory.startTime ?? "",
          endTime: previous?.endTime ?? activeCategory.endTime ?? "",
        });
        return;
      }
      await saveCellAssignment({
        workerId,
        day,
        categoryId: activeCategory.id,
        startTime: activeCategory.startTime ?? "",
        endTime: activeCategory.endTime ?? "",
      });
      return;
    }

    const categoryId = previousCategory && visibleCategories.some((item) => item.id === previousCategory.id) ? previousCategory.id : activeCategoryId;
    const category = previousCategory ?? activeCategory;
    setCellEditor({
      workerId,
      day,
      categoryId,
      startTime: previous?.startTime ?? category.startTime ?? "",
      endTime: previous?.endTime ?? category.endTime ?? "",
    });
  }

  async function saveCellAssignment(next: CellEditor) {
    if (!editingEnabled) return;
    const category = visibleCategories.find((item) => item.id === next.categoryId);
    if (!category) {
      setPlannerMessage("Categoria non valida per questo salone.");
      return;
    }
    const key = assignmentKey(next.workerId, next.day);
    const previous = assignments[key];
    const useCellTime = categoryAllowsTimeEdit(category);
    const startTime = useCellTime ? (next.startTime || category.startTime || "") : (category.startTime || "");
    const endTime = useCellTime ? (next.endTime || category.endTime || "") : (category.endTime || "");
    setCellSaveStates((current) => ({ ...current, [key]: "saving" }));
    setAssignments((current) => ({
      ...current,
      [key]: { categoryId: next.categoryId, startTime, endTime, locationId: selectedLocationId },
    }));
    const date = new Date(Date.UTC(year, month, next.day));
    try {
      const response = await fetch("/api/schedules/entries", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: next.workerId, locationId: selectedLocationId, categoryId: next.categoryId, date: date.toISOString(), startTime, endTime }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        // Gli errori di validazione sono certi e ripristinano il valore prima
        // della modifica. Sugli errori temporanei manteniamo invece il turno
        // visibile, così la compilazione non "cancella" ciò che l'utente ha
        // appena inserito e può essere ritentato dalla stessa cella.
        if (response.status < 500) {
          setAssignments((current) => {
            const copy = { ...current };
            if (previous) copy[key] = previous;
            else delete copy[key];
            return copy;
          });
        }
        setCellSaveStates((current) => ({ ...current, [key]: "error" }));
        setPlannerMessage(data.error ?? "Turno non confermato. Tocca di nuovo la cella per riprovare.");
        return;
      }
      const savedEntry = await response.json();
      const normalizedEntry = scheduleEntryFromApi(savedEntry, {
        userId: next.workerId,
        locationId: selectedLocationId,
        categoryId: next.categoryId,
        date: date.toISOString(),
        startTime,
        endTime,
      });
      setAssignments((current) => ({
        ...current,
        [key]: {
          categoryId: normalizedEntry.categoryId,
          startTime: normalizedEntry.startTime,
          endTime: normalizedEntry.endTime,
          locationId: normalizedEntry.locationId ?? selectedLocationId,
        },
      }));
      setScheduleEntries((current) => replaceScheduleEntry(current, normalizedEntry));
      setCellSaveStates((current) => {
        const copy = { ...current };
        delete copy[key];
        return copy;
      });
      setCellEditor(null);
      setPlannerMessage(`Turno salvato per il ${next.day} ${monthNames[month].toLowerCase()}.`);
    } catch {
      setCellSaveStates((current) => ({ ...current, [key]: "error" }));
      setPlannerMessage("Connessione interrotta: il turno resta visibile. Toccalo e salva di nuovo per confermarlo.");
    }
  }

  function updateDragSelection(end: DragCell) {
    const start = dragStartRef.current;
    if (!start) return;
    if (start.workerIndex !== end.workerIndex || start.day !== end.day) dragMovedRef.current = true;

    const firstWorker = Math.min(start.workerIndex, end.workerIndex);
    const lastWorker = Math.max(start.workerIndex, end.workerIndex);
    const firstDay = Math.min(start.day, end.day);
    const lastDay = Math.max(start.day, end.day);
    const nextSelection = new Set<string>();

    for (let workerIndex = firstWorker; workerIndex <= lastWorker; workerIndex += 1) {
      const worker = activeWorkers[workerIndex];
      if (!worker) continue;
      for (let day = firstDay; day <= lastDay; day += 1) {
        const key = assignmentKey(worker.id, day);
        const current = assignments[key];
        // Gli impegni appartenenti a un altro salone rimangono protetti.
        if (current?.locationId && current.locationId !== selectedLocationId) continue;
        nextSelection.add(key);
      }
    }

    dragSelectionRef.current = nextSelection;
    setDragSelection(nextSelection);
  }

  function beginDragSelection(event: React.PointerEvent<HTMLTableCellElement>, workerIndex: number, day: number) {
    if (event.pointerType !== "mouse" || event.button !== 0 || !editingEnabled || !activeCategory) return;
    event.preventDefault();
    dragStartRef.current = { workerIndex, day };
    dragMovedRef.current = false;
    const key = assignmentKey(activeWorkers[workerIndex]?.id ?? "", day);
    const current = assignments[key];
    const nextSelection = current?.locationId && current.locationId !== selectedLocationId ? new Set<string>() : new Set([key]);
    dragSelectionRef.current = nextSelection;
    setDragSelection(nextSelection);
  }

  async function applyCategoryToSelection(selectedKeys: string[], category: ScheduleCategory) {
    const selectedKeySet = new Set(selectedKeys);
    const previousAssignments = Object.fromEntries(selectedKeys.map((key) => [key, assignments[key]]));
    const payload = activeWorkers.flatMap((worker) =>
      monthDays.flatMap((day) => {
        const key = assignmentKey(worker.id, day);
        if (!selectedKeySet.has(key)) return [];
        return [{
          userId: worker.id,
          locationId: selectedLocationId,
          categoryId: category.id,
          date: new Date(Date.UTC(year, month, day)).toISOString(),
          startTime: category.startTime ?? null,
          endTime: category.endTime ?? null,
        }];
      }),
    );
    if (!payload.length) return;

    setSelectionSaving(true);
    setCellSaveStates((current) => ({
      ...current,
      ...Object.fromEntries(selectedKeys.map((key) => [key, "saving" as const])),
    }));
    setAssignments((current) => {
      const copy = { ...current };
      payload.forEach((item) => {
        const day = new Date(item.date).getUTCDate();
        copy[assignmentKey(item.userId, day)] = {
          categoryId: item.categoryId,
          startTime: item.startTime,
          endTime: item.endTime,
          locationId: item.locationId,
        };
      });
      return copy;
    });
    setPlannerMessage(`Aggiornamento di ${payload.length} turni…`);

    try {
      const response = await fetch("/api/schedules/entries", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        if (response.status < 500) {
          setAssignments((current) => {
            const copy = { ...current };
            selectedKeys.forEach((key) => {
              const previous = previousAssignments[key];
              if (previous) copy[key] = previous;
              else delete copy[key];
            });
            return copy;
          });
        }
        setCellSaveStates((current) => ({
          ...current,
          ...Object.fromEntries(selectedKeys.map((key) => [key, "error" as const])),
        }));
        setPlannerMessage(data.error ?? "Selezione non confermata. Trascina di nuovo per riprovare.");
        return;
      }

      setScheduleEntries((current) =>
        payload.reduce<ScheduleEntry[]>((nextEntries, item) => replaceScheduleEntry(nextEntries, {
          userId: item.userId,
          locationId: item.locationId,
          categoryId: item.categoryId,
          date: item.date,
          startTime: item.startTime,
          endTime: item.endTime,
        }), current),
      );
      setCellSaveStates((current) => {
        const copy = { ...current };
        selectedKeys.forEach((key) => delete copy[key]);
        return copy;
      });
      setPlannerMessage(`${payload.length} turni aggiornati. La selezione resta attiva per altre modifiche.`);
    } catch {
      setCellSaveStates((current) => ({
        ...current,
        ...Object.fromEntries(selectedKeys.map((key) => [key, "error" as const])),
      }));
      setPlannerMessage("Connessione interrotta: le celle restano visibili e possono essere confermate di nuovo.");
    } finally {
      setSelectionSaving(false);
    }
  }

  async function finishDragSelection() {
    if (!dragStartRef.current) return;
    const shouldSave = dragMovedRef.current;
    const selectedKeys = [...dragSelectionRef.current];
    dragStartRef.current = null;
    dragMovedRef.current = false;
    dragSelectionRef.current = new Set();

    if (!shouldSave || !activeCategory || selectedKeys.length === 0) {
      setDragSelection(new Set());
      return;
    }
    suppressCellClickRef.current = true;
    window.setTimeout(() => {
      suppressCellClickRef.current = false;
    }, 0);
    setDragSelection(new Set(selectedKeys));
    await applyCategoryToSelection(selectedKeys, activeCategory);
  }

  async function changeSelectedTurns() {
    if (!editingEnabled || !activeCategory || dragSelection.size === 0 || selectionSaving) return;
    await applyCategoryToSelection([...dragSelection], activeCategory);
  }

  async function deleteSelectedTurns() {
    if (!editingEnabled || dragSelection.size === 0 || selectionSaving) return;
    const selectedKeys = [...dragSelection];
    const selectedKeySet = new Set(selectedKeys);
    const existingKeys = selectedKeys.filter((key) => Boolean(assignments[key]));
    if (existingKeys.length === 0) {
      setDragSelection(new Set());
      setPlannerMessage("Nella selezione non ci sono turni da eliminare.");
      return;
    }
    if (!window.confirm(`Eliminare ${existingKeys.length} turni selezionati?`)) return;

    const previousAssignments = Object.fromEntries(existingKeys.map((key) => [key, assignments[key]]));
    const payload = activeWorkers.flatMap((worker) =>
      monthDays.flatMap((day) => {
        const key = assignmentKey(worker.id, day);
        if (!selectedKeySet.has(key) || !assignments[key]) return [];
        return [{
          userId: worker.id,
          locationId: selectedLocationId,
          categoryId: null,
          date: new Date(Date.UTC(year, month, day)).toISOString(),
        }];
      }),
    );
    if (!payload.length) return;

    setSelectionSaving(true);
    setCellSaveStates((current) => ({
      ...current,
      ...Object.fromEntries(existingKeys.map((key) => [key, "saving" as const])),
    }));
    setAssignments((current) => {
      const copy = { ...current };
      existingKeys.forEach((key) => delete copy[key]);
      return copy;
    });
    setPlannerMessage(`Eliminazione di ${payload.length} turni…`);

    try {
      const response = await fetch("/api/schedules/entries", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setAssignments((current) => ({ ...current, ...previousAssignments }));
        setCellSaveStates((current) => ({
          ...current,
          ...Object.fromEntries(existingKeys.map((key) => [key, "error" as const])),
        }));
        setPlannerMessage(data.error ?? "Turni non eliminati. Riprova dalla selezione.");
        return;
      }

      setScheduleEntries((current) => payload.reduce<ScheduleEntry[]>((nextEntries, item) =>
        removeScheduleEntry(nextEntries, item.userId, item.date, selectedLocationId), current));
      setCellSaveStates((current) => {
        const copy = { ...current };
        existingKeys.forEach((key) => delete copy[key]);
        return copy;
      });
      setDragSelection(new Set());
      setPlannerMessage(`${payload.length} turni eliminati.`);
    } catch {
      setAssignments((current) => ({ ...current, ...previousAssignments }));
      setCellSaveStates((current) => ({
        ...current,
        ...Object.fromEntries(existingKeys.map((key) => [key, "error" as const])),
      }));
      setPlannerMessage("Connessione interrotta: i turni non sono stati eliminati.");
    } finally {
      setSelectionSaving(false);
    }
  }

  useEffect(() => {
    function handlePointerUp() {
      if (dragStartRef.current) void finishDragSelection();
    }
    window.addEventListener("pointerup", handlePointerUp);
    return () => window.removeEventListener("pointerup", handlePointerUp);
  });

  async function clearCellAssignment() {
    if (!editingEnabled || !cellEditor) return;
    const key = assignmentKey(cellEditor.workerId, cellEditor.day);
    if (!assignments[key]) {
      setCellEditor(null);
      return;
    }
    const workerName = employees.find((worker) => worker.id === cellEditor.workerId)?.name ?? "questa persona";
    if (!window.confirm(`Eliminare il turno di ${workerName} del ${cellEditor.day} ${monthNames[month].toLowerCase()}?`)) return;
    await clearCellAssignmentFor(cellEditor.workerId, cellEditor.day);
  }

  async function clearCellAssignmentFor(workerId: string, day: number) {
    const key = assignmentKey(workerId, day);
    const previous = assignments[key];
    setAssignments((current) => {
      const copy = { ...current };
      delete copy[key];
      return copy;
    });
    const date = new Date(Date.UTC(year, month, day));
    const response = await fetch("/api/schedules/entries", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: workerId, locationId: selectedLocationId, categoryId: null, date: date.toISOString() }),
    });
    if (!response.ok) {
      setAssignments((current) => (previous ? { ...current, [key]: previous } : current));
      const data = await response.json();
      setPlannerMessage(data.error ?? "Turno non eliminato.");
      return;
    }
    setScheduleEntries((current) => removeScheduleEntry(current, workerId, date.toISOString(), selectedLocationId));
    setCellEditor(null);
    setDragSelection(new Set());
    setPlannerMessage("Turno eliminato.");
  }

  function workerTotalMinutes(workerId: string) {
    return monthDays.reduce((total, day) => {
      const assignment = assignments[assignmentKey(workerId, day)];
      const category = categories.find((item) => item.id === assignment?.categoryId);
      return total + minutesBetween(assignment?.startTime ?? category?.startTime, assignment?.endTime ?? category?.endTime);
    }, 0);
  }

  function workersForLocation(locationId: string) {
    const base = employees.filter((employee) => employee.active && !["ZERO", "SUPER_ADMIN"].includes(employee.role) && employee.locationId === locationId);
    const extraIds = new Set([
      ...(extraWorkerIdsByLocation[locationId] ?? []),
      ...scheduleEntries
        .filter((entry) => {
          const date = new Date(entry.date);
          return entry.locationId === locationId && date.getUTCFullYear() === year && date.getUTCMonth() === month;
        })
        .map((entry) => entry.userId),
    ]);
    const extra = employees.filter((employee) => employee.active && !["ZERO", "SUPER_ADMIN"].includes(employee.role) && employee.locationId !== locationId && extraIds.has(employee.id));
    return [...base, ...extra].sort((a, b) => a.name.localeCompare(b.name));
  }

  function assignmentsForLocation(locationId: string, workers: ScheduleWorker[]) {
    if (locationId === selectedLocationId) return assignments;
    return createAssignmentsFromEntries(
      scheduleEntries,
      year,
      month,
      workers.map((worker) => worker.id),
      locationId,
      extraWorkerIdsByLocation[locationId] ?? [],
    );
  }

  function categoriesForLocation(locationId: string) {
    return categories.filter((category) => !category.locationId || category.locationId === locationId);
  }

  function workerTotalMinutesFor(workerId: string, scheduleAssignments: AssignmentMap) {
    return monthDays.reduce((total, day) => {
      const assignment = scheduleAssignments[assignmentKey(workerId, day)];
      const category = categories.find((item) => item.id === assignment?.categoryId);
      return total + minutesBetween(assignment?.startTime ?? category?.startTime, assignment?.endTime ?? category?.endTime);
    }, 0);
  }

  function hexToRgb(hex: string) {
    const fallback = "FFFFFF";
    const normalized = (hex || fallback).replace("#", "").trim();
    const value =
      normalized.length === 3
        ? normalized
            .split("")
            .map((character) => `${character}${character}`)
            .join("")
        : normalized.padEnd(6, "F").slice(0, 6);
    const parsed = Number.parseInt(value, 16);
    if (Number.isNaN(parsed)) return { r: 255, g: 255, b: 255 };
    return {
      r: (parsed >> 16) & 255,
      g: (parsed >> 8) & 255,
      b: parsed & 255,
    };
  }

  function setPdfFill(pdf: any, color: string) {
    const { r, g, b } = hexToRgb(color);
    pdf.setFillColor(r, g, b);
  }

  function setPdfText(pdf: any, color: string) {
    const { r, g, b } = hexToRgb(color);
    pdf.setTextColor(r, g, b);
  }

  async function addExternalWorker(userId: string) {
    if (!userId || !selectedLocationId) return;
    setExtraWorkerIdsByLocation((current) => ({
      ...current,
      [selectedLocationId]: [...new Set([...(current[selectedLocationId] ?? []), userId])],
    }));
    const response = await fetch("/api/schedules/workers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locationId: selectedLocationId, userId }),
    });
    if (!response.ok) {
      setExtraWorkerIdsByLocation((current) => ({
        ...current,
        [selectedLocationId]: (current[selectedLocationId] ?? []).filter((id) => id !== userId),
      }));
      const data = await response.json();
      setPlannerMessage(data.error ?? "Lavoratore non aggiunto.");
      return;
    }
    const workerIds = employees.filter((employee) => employee.active && !["ZERO", "SUPER_ADMIN"].includes(employee.role)).map((worker) => worker.id);
    setAssignments(createAssignmentsFromEntries(scheduleEntries, year, month, workerIds, selectedLocationId, [...selectedExtraWorkerIds, userId]));
    setPlannerMessage("Lavoratore aggiunto al planning del salone.");
  }

  async function removeExternalWorker(userId: string) {
    setExtraWorkerIdsByLocation((current) => ({
      ...current,
      [selectedLocationId]: (current[selectedLocationId] ?? []).filter((id) => id !== userId),
    }));
    const response = await fetch("/api/schedules/workers", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locationId: selectedLocationId, userId }),
    });
    if (!response.ok) {
      setExtraWorkerIdsByLocation((current) => ({
        ...current,
        [selectedLocationId]: [...new Set([...(current[selectedLocationId] ?? []), userId])],
      }));
      const data = await response.json();
      setPlannerMessage(data.error ?? "Lavoratore non rimosso.");
      return;
    }
    const nextExtraIds = selectedExtraWorkerIds.filter((id) => id !== userId);
    const workerIds = employees.filter((employee) => employee.active && !["ZERO", "SUPER_ADMIN"].includes(employee.role)).map((worker) => worker.id);
    setAssignments(createAssignmentsFromEntries(scheduleEntries, year, month, workerIds, selectedLocationId, nextExtraIds));
    setPlannerMessage("Lavoratore rimosso dalla lista del salone.");
  }

  function openNewCategoryForm() {
    setEditingCategoryId(null);
    setNewCategory(emptyCategoryForm);
    setCategoryMenu(null);
    setCategoryFormOpen(true);
  }

  function openEditCategoryForm(category: ScheduleCategory) {
    setEditingCategoryId(category.id);
    setNewCategory({
      name: category.name,
      code: category.code,
      color: category.color,
      textColor: category.textColor,
      startTime: category.startTime ?? "",
      endTime: category.endTime ?? "",
      editableTime: Boolean(category.editableTime),
    });
    setCategoryMenu(null);
    setCategoryFormOpen(true);
  }

  function closeCategoryForm() {
    setCategoryFormOpen(false);
    setEditingCategoryId(null);
    setNewCategory(emptyCategoryForm);
  }

  async function saveCategory() {
    if (!newCategory.name.trim() || !newCategory.code.trim()) return;
    const editingCategory = categories.find((category) => category.id === editingCategoryId);
    const response = await fetch("/api/schedules/categories", {
      method: editingCategoryId ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...newCategory, id: editingCategoryId, locationId: editingCategory?.locationId ?? selectedLocationId }),
    });
    const category = await response.json();
    if (!response.ok) {
      setPlannerMessage(category.error ?? "Orario non salvato.");
      return;
    }
    setCategories((current) => [...current.filter((item) => item.id !== category.id), category]);
    setActiveCategoryId(category.id);
    closeCategoryForm();
    setPlannerMessage(editingCategoryId ? "Categoria aggiornata." : "Nuova categoria salvata.");
  }

  async function applyBulkAssignment() {
    if (!editingEnabled) return;
    if (!activeCategoryId || !activeCategory) {
      setPlannerMessage("Seleziona una categoria da applicare dal pannello 'Categorie e orari'.");
      return;
    }

    const payload: any[] = [];
    const updatedAssignments = { ...assignments };
    const targets = bulkWorkerId === "all" ? activeWorkers : activeWorkers.filter((w) => w.id === bulkWorkerId);

    for (const day of monthDays) {
      const date = new Date(year, month, day);
      const dayOfWeek = date.getDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday

      let matchDay = false;
      if (bulkDaysMode === "all") matchDay = true;
      else if (bulkDaysMode === "mon-sat" && dayOfWeek !== 0) matchDay = true;
      else if (bulkDaysMode === "mon-fri" && dayOfWeek >= 1 && dayOfWeek <= 5) matchDay = true;

      if (!matchDay) continue;

      for (const worker of targets) {
        const key = assignmentKey(worker.id, day);
        const current = assignments[key];

        if (bulkOverwriteMode === "empty" && current) {
          continue;
        }

        // Evita di sovrascrivere impegni in altri saloni
        if (current?.locationId && current.locationId !== selectedLocationId) {
          continue;
        }

        const dateUtc = new Date(Date.UTC(year, month, day));
        payload.push({
          userId: worker.id,
          locationId: selectedLocationId,
          categoryId: activeCategory.id,
          date: dateUtc.toISOString(),
          startTime: activeCategory.startTime ?? null,
          endTime: activeCategory.endTime ?? null,
        });

        updatedAssignments[key] = {
          categoryId: activeCategory.id,
          startTime: activeCategory.startTime ?? null,
          endTime: activeCategory.endTime ?? null,
          locationId: selectedLocationId,
        };
      }
    }

    if (payload.length === 0) {
      setPlannerMessage("Nessuna cella modificata secondo i filtri selezionati.");
      return;
    }

    setPlannerMessage("Salvataggio di massa in corso...");
    try {
      const response = await fetch("/api/schedules/entries", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const data = await response.json();
        setPlannerMessage(data.error ?? "Errore durante il salvataggio di massa.");
        return;
      }

      setAssignments(updatedAssignments);
      setScheduleEntries((current) =>
        payload.reduce<ScheduleEntry[]>(
          (nextEntries, item) => replaceScheduleEntry(nextEntries, {
            userId: String(item.userId),
            locationId: item.locationId,
            categoryId: String(item.categoryId),
            date: String(item.date),
            startTime: item.startTime ?? null,
            endTime: item.endTime ?? null,
          }),
          current,
        )
      );
      setPlannerMessage(`Salvati con successo ${payload.length} turni.`);
    } catch {
      setPlannerMessage("Errore di connessione.");
    }
  }

  async function clearBulkAssignment() {
    if (!editingEnabled) return;
    const confirmed = window.confirm("Sei sicuro di voler svuotare le celle selezionate nel mese per il personale indicato?");
    if (!confirmed) return;

    const payload: any[] = [];
    const updatedAssignments = { ...assignments };
    const targets = bulkWorkerId === "all" ? activeWorkers : activeWorkers.filter((w) => w.id === bulkWorkerId);

    for (const day of monthDays) {
      const date = new Date(year, month, day);
      const dayOfWeek = date.getDay();

      let matchDay = false;
      if (bulkDaysMode === "all") matchDay = true;
      else if (bulkDaysMode === "mon-sat" && dayOfWeek !== 0) matchDay = true;
      else if (bulkDaysMode === "mon-fri" && dayOfWeek >= 1 && dayOfWeek <= 5) matchDay = true;

      if (!matchDay) continue;

      for (const worker of targets) {
        const key = assignmentKey(worker.id, day);
        const current = assignments[key];

        if (!current) continue;

        // Evita di svuotare impegni in altri saloni
        if (current.locationId && current.locationId !== selectedLocationId) {
          continue;
        }

        const dateUtc = new Date(Date.UTC(year, month, day));
        payload.push({
          userId: worker.id,
          locationId: selectedLocationId,
          categoryId: null,
          date: dateUtc.toISOString(),
        });

        delete updatedAssignments[key];
      }
    }

    if (payload.length === 0) {
      setPlannerMessage("Nessun turno da eliminare secondo i filtri selezionati.");
      return;
    }

    setPlannerMessage("Eliminazione di massa in corso...");
    try {
      const response = await fetch("/api/schedules/entries", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const data = await response.json();
        setPlannerMessage(data.error ?? "Errore durante l'eliminazione di massa.");
        return;
      }

      setAssignments(updatedAssignments);
      setScheduleEntries((current) =>
        payload.reduce<ScheduleEntry[]>(
          (nextEntries, item) => removeScheduleEntry(nextEntries, String(item.userId), String(item.date), item.locationId),
          current,
        )
      );
      setPlannerMessage(`Svuotate con successo ${payload.length} celle.`);
    } catch {
      setPlannerMessage("Errore di connessione.");
    }
  }

  async function downloadPdf() {
    if (!tableRef.current || exporting) return;
    setExporting(true);
    tableRef.current.classList.add("schedule-pdf-mode");
    try {
      const [{ toPng }, { default: jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const image = await toPng(tableRef.current, {
        backgroundColor: "#FFFFFF",
        pixelRatio: 3,
        cacheBust: true,
        filter: (node) => !(node instanceof HTMLElement && node.dataset.pdfHidden === "true"),
      });
      const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 4;
      const properties = pdf.getImageProperties(image);
      const ratio = Math.min((pageWidth - margin * 2) / properties.width, (pageHeight - margin * 2) / properties.height);
      const imageWidth = properties.width * ratio;
      const imageHeight = properties.height * ratio;
      pdf.addImage(image, "PNG", (pageWidth - imageWidth) / 2, margin, imageWidth, imageHeight);
      const salon = (selectedLocation?.name ?? "Salone").replace(/\s+/g, "-");
      pdf.save(`Planning-${salon}-${monthNames[month]}-${year}.pdf`);
    } finally {
      tableRef.current?.classList.remove("schedule-pdf-mode");
      setExporting(false);
    }
  }

  async function downloadTwoSalonsPdf() {
    if (exporting || !selectedLocationId) return;
    const fallbackSecond = activeLocations.find((location) => location.id !== selectedLocationId)?.id ?? "";
    const secondLocationId = secondPrintLocationId || fallbackSecond;
    if (!secondLocationId || secondLocationId === selectedLocationId) {
      setPlannerMessage("Seleziona un secondo salone diverso per stampare due saloni nello stesso foglio.");
      return;
    }

    setExporting(true);
    try {
      const { default: jsPDF } = await import("jspdf");
      const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 5;
      const gap = 5;
      const sectionHeight = (pageHeight - margin * 2 - gap) / 2;
      const sectionWidth = pageWidth - margin * 2;

      const drawSection = (locationId: string, x: number, y: number, width: number, height: number) => {
        const location = locations.find((item) => item.id === locationId);
        const workers = workersForLocation(locationId);
        const scheduleAssignments = assignmentsForLocation(locationId, workers);
        const scheduleCategories = categoriesForLocation(locationId);
        const headerHeight = 14;
        const legendHeight = 11;
        const tableTop = y + headerHeight;
        const tableHeight = height - headerHeight - legendHeight;
        const headerRowsHeight = 9;
        const workerWidth = 44;
        const hoursWidth = 12;
        const dayWidth = (width - workerWidth - hoursWidth) / days;
        const rowHeight = Math.max(4.6, Math.min(7.2, (tableHeight - headerRowsHeight) / Math.max(workers.length, 1)));

        pdf.setDrawColor(225, 216, 220);
        pdf.setLineWidth(0.15);
        pdf.roundedRect(x, y, width, height, 4, 4, "S");

        setPdfFill(pdf, "#F4D8E5");
        pdf.roundedRect(x, y, width, headerHeight, 4, 4, "F");
        setPdfFill(pdf, "#F4D8E5");
        pdf.rect(x, y + headerHeight - 4, width, 4, "F");
        pdf.setTextColor(82, 62, 72);
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(10);
        pdf.text(`${monthNames[month]} ${year}`.toUpperCase(), x + 4, y + 8);
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(6.5);
        pdf.text(`${location?.name ?? "Salone"} · ${days} giorni · ${workers.length} lavoratori`, x + width - 4, y + 8, { align: "right" });

        setPdfFill(pdf, "#F8F2F5");
        pdf.rect(x, tableTop, width, headerRowsHeight, "F");
        pdf.setDrawColor(204, 204, 204);
        pdf.rect(x, tableTop, width, headerRowsHeight);
        pdf.setTextColor(31, 31, 31);
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(6);
        pdf.text("Staff", x + 2, tableTop + 5.5);
        pdf.text("Ore", x + workerWidth + 2, tableTop + 5.5);

        monthDays.forEach((day) => {
          const cellX = x + workerWidth + hoursWidth + (day - 1) * dayWidth;
          pdf.line(cellX, tableTop, cellX, tableTop + tableHeight);
          pdf.text(String(day), cellX + dayWidth / 2, tableTop + 3.7, { align: "center" });
          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(5);
          pdf.text(weekdayShort[new Date(year, month, day).getDay()], cellX + dayWidth / 2, tableTop + 7.5, { align: "center" });
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(6);
        });

        pdf.line(x + workerWidth, tableTop, x + workerWidth, tableTop + tableHeight);
        pdf.line(x + workerWidth + hoursWidth, tableTop, x + workerWidth + hoursWidth, tableTop + tableHeight);

        if (!workers.length) {
          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(8);
          pdf.setTextColor(120, 120, 120);
          pdf.text("Nessun lavoratore attivo.", x + width / 2, tableTop + headerRowsHeight + 12, { align: "center" });
        }

        workers.forEach((worker, workerIndex) => {
          const rowY = tableTop + headerRowsHeight + workerIndex * rowHeight;
          pdf.setDrawColor(215, 215, 215);
          pdf.line(x, rowY, x + width, rowY);
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(rowHeight < 5.5 ? 5 : 5.8);
          pdf.setTextColor(31, 31, 31);
          pdf.text(worker.name.toUpperCase(), x + 2, rowY + rowHeight / 2 + 1.5, { maxWidth: workerWidth - 3 });
          pdf.text(formatHours(workerTotalMinutesFor(worker.id, scheduleAssignments)), x + workerWidth + hoursWidth / 2, rowY + rowHeight / 2 + 1.5, {
            align: "center",
          });

          monthDays.forEach((day) => {
            const cellX = x + workerWidth + hoursWidth + (day - 1) * dayWidth;
            const assignment = scheduleAssignments[assignmentKey(worker.id, day)];
            const category = categories.find((item) => item.id === assignment?.categoryId);
            if (category) {
              setPdfFill(pdf, category.color);
              pdf.rect(cellX + 0.1, rowY + 0.1, dayWidth - 0.2, rowHeight - 0.2, "F");
              setPdfText(pdf, category.textColor);
              pdf.setFont("helvetica", "bold");
              pdf.setFontSize(rowHeight < 5.5 ? 4.6 : 5.2);
              pdf.text(category.code, cellX + dayWidth / 2, rowY + rowHeight / 2 + 1.4, { align: "center", maxWidth: dayWidth - 0.4 });
            }
          });
        });

        const bottomLineY = tableTop + headerRowsHeight + workers.length * rowHeight;
        pdf.setDrawColor(215, 215, 215);
        pdf.line(x, bottomLineY, x + width, bottomLineY);

        let cursorX = x + 2;
        let cursorY = y + height - legendHeight + 4;
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(5.4);
        scheduleCategories.forEach((category) => {
          const label = `${category.code} - ${category.name}${category.startTime && category.endTime ? ` (${category.startTime}-${category.endTime})` : ""}`;
          const itemWidth = Math.min(width - 4, pdf.getTextWidth(label) + 7);
          if (cursorX + itemWidth > x + width - 2) {
            cursorX = x + 2;
            cursorY += 4.2;
          }
          setPdfFill(pdf, category.color);
          pdf.roundedRect(cursorX, cursorY - 2.6, 2.8, 2.8, 0.6, 0.6, "F");
          pdf.setTextColor(31, 31, 31);
          pdf.text(label, cursorX + 4, cursorY);
          cursorX += itemWidth + 2;
        });
      };

      drawSection(selectedLocationId, margin, margin, sectionWidth, sectionHeight);
      drawSection(secondLocationId, margin, margin + sectionHeight + gap, sectionWidth, sectionHeight);
      pdf.save(`Planning-2-saloni-${monthNames[month]}-${year}.pdf`);
    } finally {
      setExporting(false);
    }
  }

  const editorCategory = cellEditor ? categories.find((category) => category.id === cellEditor.categoryId) : undefined;
  const editorAssignment = cellEditor ? assignments[assignmentKey(cellEditor.workerId, cellEditor.day)] : undefined;
  const editorIsExternalCommitment = Boolean(editorAssignment?.locationId && editorAssignment.locationId !== selectedLocationId);
  const editorCanChangeTime = !editorIsExternalCommitment && categoryAllowsTimeEdit(editorCategory);
  const mobileSelectedDay = Math.min(selectedDay, days);
  const assignedShiftCount = activeWorkers.reduce(
    (total, worker) => total + monthDays.filter((day) => Boolean(assignments[assignmentKey(worker.id, day)])).length,
    0,
  );
  const selectedDayShiftCount = activeWorkers.filter((worker) => Boolean(assignments[assignmentKey(worker.id, mobileSelectedDay)])).length;
  const selectedDayDate = new Date(year, month, mobileSelectedDay);
  const controlClass = "min-h-12 w-full rounded-2xl border border-black/10 bg-white px-4 text-sm font-semibold text-black outline-none transition focus:border-paradise-pink focus:ring-4 focus:ring-paradise-pink/20 dark:border-white/10 dark:bg-neutral-800 dark:text-white";

  return (
    <div className="space-y-5 pb-20 sm:pb-8">
      <section className="no-print overflow-hidden rounded-[28px] border border-[#eadde3] bg-white shadow-[0_18px_55px_rgba(89,52,68,0.08)] dark:border-white/10 dark:bg-neutral-900">
        <div className="bg-gradient-to-br from-[#fff8fb] via-white to-[#f8edf2] px-4 py-5 sm:px-6 sm:py-6 dark:from-neutral-900 dark:via-neutral-900 dark:to-neutral-800">
          <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
            <div className="max-w-xl">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-[#9a667b] dark:text-paradise-pink">
                <CalendarDays className="size-4" />
                Planning mensile
              </div>
              <h2 className="mt-2 text-2xl font-black tracking-tight text-[#2f2429] sm:text-3xl dark:text-white">
                {monthNames[month]} {year}
              </h2>
              <p className="mt-2 text-sm text-black/55 dark:text-white/55">{editingEnabled ? "Scegli un turno e assegnalo allo staff, anche trascinando più celle." : "Consulta turni, giorni e ore. Attiva Modifica solo quando devi intervenire."}</p>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:min-w-[390px]">
              <div className="rounded-2xl border border-black/5 bg-white/80 px-3 py-3 dark:border-white/10 dark:bg-white/5">
                <MapPin className="size-4 text-[#b85b80]" />
                <p className="mt-2 truncate text-xs text-black/45 dark:text-white/45">Salone</p>
                <p className="truncate text-sm font-bold">{selectedLocation?.name ?? "—"}</p>
              </div>
              <div className="rounded-2xl border border-black/5 bg-white/80 px-3 py-3 dark:border-white/10 dark:bg-white/5">
                <Users className="size-4 text-[#b85b80]" />
                <p className="mt-2 text-xs text-black/45 dark:text-white/45">Persone</p>
                <p className="text-sm font-bold">{activeWorkers.length}</p>
              </div>
              <div className="rounded-2xl border border-black/5 bg-white/80 px-3 py-3 dark:border-white/10 dark:bg-white/5">
                <CheckCircle2 className="size-4 text-emerald-600" />
                <p className="mt-2 text-xs text-black/45 dark:text-white/45">Turni inseriti</p>
                <p className="text-sm font-bold">{assignedShiftCount}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 border-t border-black/5 px-4 py-5 sm:px-6 lg:grid-cols-[1fr_minmax(310px,1.3fr)_auto] lg:items-end dark:border-white/10">
          <label className="col-span-2 space-y-2 lg:col-span-1">
            <span className="text-xs font-bold text-black/55 dark:text-white/55">Salone</span>
            <select className={controlClass} disabled={loadingMonth} value={selectedLocationId} onChange={(event) => setScheduleLocation(event.target.value)}>
              {activeLocations.length === 0 ? <option value="">Nessun salone attivo</option> : null}
              {activeLocations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
            </select>
          </label>
          <div className="col-span-2 space-y-2 lg:col-span-1">
            <label htmlFor="planning-period" className="block text-xs font-bold text-black/55 dark:text-white/55">
              {loadingMonth ? "Caricamento turni…" : "Mese e anno"}
            </label>
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Mese precedente" disabled={busy || !canNavigate(previous)}
                className="grid size-12 shrink-0 place-items-center rounded-2xl border border-black/10 hover:bg-pink-50 disabled:opacity-30 dark:border-white/10 dark:hover:bg-white/10"
                onClick={() => setScheduleMonth(previous)}><ChevronLeft className="size-5" /></button>
              <select id="planning-period" className={controlClass + " min-w-0"} value={period} disabled={busy}
                onChange={(event) => setScheduleMonth(event.target.value)}>
                {periods.map((item) => (
                  <option key={schedulePeriod(item)} value={schedulePeriod(item)}>{monthNames[item.month]} {item.year}</option>
                ))}
              </select>
              <button type="button" aria-label="Mese successivo" disabled={busy || !canNavigate(next)}
                className="grid size-12 shrink-0 place-items-center rounded-2xl border border-black/10 hover:bg-pink-50 disabled:opacity-30 dark:border-white/10 dark:hover:bg-white/10"
                onClick={() => setScheduleMonth(next)}><ChevronRight className="size-5" /></button>
            </div>
          </div>
          <Button className="col-span-2 w-full lg:col-span-1 lg:w-auto" onClick={downloadPdf} disabled={exporting || !selectedLocationId}>
            <Download className="size-4" />
            {exporting ? "Creazione..." : "Scarica PDF"}
          </Button>
        </div>
      </section>

      {canEditPlanning ? (
        <div className={`no-print flex flex-col gap-3 rounded-2xl border px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between ${editMode ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-black/10 bg-white text-[#4e4147] dark:border-white/10 dark:bg-neutral-900 dark:text-white"}`}>
          <div className="flex items-start gap-3">
            <span className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl ${editMode ? "bg-emerald-600 text-white" : "bg-[#f2e9ed] text-[#7d5d6a] dark:bg-white/10 dark:text-white/70"}`}>
              {editMode ? <Pencil className="size-4" /> : <Eye className="size-4" />}
            </span>
            <span>
              <strong className="block text-sm">{editMode ? "Modifica attiva" : "Solo visualizzazione"}</strong>
              <span className="mt-0.5 block text-xs opacity-65">{editMode ? "Puoi assegnare, cambiare ed eliminare i turni." : "Il planning è protetto da modifiche accidentali."}</span>
            </span>
          </div>
          <ScheduleHistory key={period+selectedLocationId} site={selectedLocationId} name={selectedLocation?.name ?? ""} month={period} />
          <Button variant="soft" className="shrink-0" onClick={requestSync} disabled={busy || syncing}>
            <RefreshCw aria-hidden className={syncing ? "size-4 motion-safe:animate-spin" : "size-4"} />
            {syncing ? "Invio…" : "Sincronizza My Paradise"}
          </Button>
          <button
            type="button"
            role="switch"
            aria-checked={editMode}
            onClick={() => setPlanningEditMode(!editMode)}
            className={`inline-flex min-h-12 w-full shrink-0 items-center justify-between gap-3 rounded-2xl px-4 text-sm font-black transition sm:w-auto ${editMode ? "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700" : "bg-[#2f2429] text-white hover:bg-black dark:bg-white dark:text-black"}`}
          >
            <span>{editMode ? "Disattiva modifica" : "Attiva modifica"}</span>
            <span className={`relative h-7 w-12 rounded-full transition ${editMode ? "bg-white/25" : "bg-white/20 dark:bg-black/15"}`} aria-hidden="true">
              <span className={`absolute top-1 size-5 rounded-full bg-white shadow-sm transition ${editMode ? "left-6" : "left-1 dark:bg-black"}`} />
            </span>
          </button>
        </div>
      ) : (
        <div className="no-print flex items-start gap-3 rounded-2xl border border-paradise-pink/25 bg-paradise-softPink/25 px-4 py-3 text-sm font-semibold text-[#8f405f] dark:text-paradise-pink">
          <Info className="mt-0.5 size-4 shrink-0" />
          Puoi consultare e scaricare il planning. Le modifiche sono riservate a chi gestisce i turni.
        </div>
      )}

      {editingEnabled ? (
        <section className="no-print rounded-[28px] border border-black/10 bg-white p-4 shadow-[0_14px_45px_rgba(89,52,68,0.06)] sm:p-6 dark:border-white/10 dark:bg-neutral-900">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#2f2429] text-sm font-black text-white dark:bg-white dark:text-black">1</span>
            <div>
              <h3 className="text-lg font-black">Scegli il turno da assegnare</h3>
              <p className="mt-1 text-sm text-black/50 dark:text-white/50">Il turno selezionato verrà usato quando tocchi una persona o una cella.</p>
            </div>
          </div>
          {canManageCategories && editingEnabled ? (
            <Button type="button" variant="soft" onClick={openNewCategoryForm} className="w-full sm:w-auto">
              <Plus className="size-4" /> Nuovo turno
            </Button>
          ) : null}
        </div>
        <div className="mt-5 grid max-h-[310px] grid-cols-2 gap-2 overflow-y-auto pr-1 sm:max-h-none sm:flex sm:flex-wrap sm:overflow-visible sm:pr-0">
          {visibleCategories.map((category) => {
            const isActive = activeCategoryId === category.id;
            return (
              <div key={category.id} className="relative min-w-0">
                <button
                  type="button"
                  aria-pressed={isActive && editingEnabled}
                  disabled={!editingEnabled}
                  className={`flex min-h-[64px] w-full items-center gap-3 rounded-2xl border-2 px-3 py-2.5 text-left text-sm font-bold transition sm:w-auto ${isActive && editingEnabled ? "border-[#2f2429] shadow-md ring-4 ring-black/5 dark:border-white" : "border-black/10 dark:border-white/10"} ${editingEnabled ? "hover:border-black/25" : "cursor-default opacity-75"}`}
                  style={{ backgroundColor: category.color, color: category.textColor }}
                  onClick={() => setActiveCategoryId(category.id)}
                  onContextMenu={(event) => {
                    if (!canManageCategories || !editingEnabled) return;
                    event.preventDefault();
                    setCategoryMenu({ categoryId: category.id, x: event.clientX, y: event.clientY });
                  }}
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/55 text-xs font-black shadow-sm">{category.code}</span>
                  <span className="min-w-0">
                    <span className="block truncate">{category.name}</span>
                    <span className="mt-0.5 block text-[11px] font-semibold opacity-65">{category.startTime && category.endTime ? `${category.startTime}–${category.endTime}` : "Senza orario"}</span>
                  </span>
                </button>
                {canManageCategories && editingEnabled ? (
                  <button type="button" onClick={() => openEditCategoryForm(category)} className="absolute right-1 top-1 grid size-7 place-items-center rounded-full bg-white/80 text-black/55 shadow-sm sm:hidden" aria-label={`Modifica ${category.name}`}>
                    <Pencil className="size-3" />
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
        {visibleCategories.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-black/15 bg-[#fbf7f9] px-4 py-5 text-sm text-black/55 dark:border-white/15 dark:bg-white/5 dark:text-white/55">
            Non ci sono ancora turni per questo salone. Crea il primo turno per iniziare a compilare il planning.
          </div>
        ) : null}
        </section>
      ) : null}

      <section className="no-print rounded-[28px] border border-black/10 bg-white p-4 shadow-[0_14px_45px_rgba(89,52,68,0.06)] md:hidden dark:border-white/10 dark:bg-neutral-900">
        <div className="flex gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#2f2429] text-sm font-black text-white dark:bg-white dark:text-black">2</span>
          <div>
            <h3 className="text-lg font-black">{editingEnabled ? "Assegna i turni" : "Turni del giorno"}</h3>
            <p className="mt-1 text-sm text-black/50 dark:text-white/50">{editingEnabled ? "Scegli il giorno e tocca una persona." : "Scorri i giorni per consultare il planning."}</p>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between rounded-2xl bg-[#f8f2f5] p-2 dark:bg-white/5">
          <button type="button" onClick={() => setSelectedDay(Math.max(1, mobileSelectedDay - 1))} disabled={mobileSelectedDay === 1} className="grid size-11 place-items-center rounded-xl bg-white shadow-sm disabled:opacity-30 dark:bg-neutral-800" aria-label="Giorno precedente">
            <ChevronLeft className="size-5" />
          </button>
          <div className="text-center">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#9a667b]">{weekdayLong[selectedDayDate.getDay()]}</p>
            <p className="mt-0.5 text-lg font-black">{mobileSelectedDay} {monthNames[month].toLowerCase()}</p>
            <p className="text-xs text-black/45 dark:text-white/45">{selectedDayShiftCount} su {activeWorkers.length} assegnati</p>
          </div>
          <button type="button" onClick={() => setSelectedDay(Math.min(days, mobileSelectedDay + 1))} disabled={mobileSelectedDay === days} className="grid size-11 place-items-center rounded-xl bg-white shadow-sm disabled:opacity-30 dark:bg-neutral-800" aria-label="Giorno successivo">
            <ChevronRight className="size-5" />
          </button>
        </div>

        <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-2" aria-label="Seleziona giorno">
          {monthDays.map((day) => {
            const date = new Date(year, month, day);
            const isSelected = day === mobileSelectedDay;
            const isToday = day === today.getDate() && month === today.getMonth() && year === today.getFullYear();
            return (
              <button key={day} type="button" onClick={() => setSelectedDay(day)} className={`min-w-14 rounded-2xl border px-2 py-2.5 text-center transition ${isSelected ? "border-[#2f2429] bg-[#2f2429] text-white dark:border-white dark:bg-white dark:text-black" : "border-black/10 bg-white dark:border-white/10 dark:bg-neutral-800"}`}>
                <span className="block text-[10px] font-bold uppercase opacity-60">{weekdayShort[date.getDay()]}</span>
                <span className="mt-0.5 block text-base font-black">{day}</span>
                {isToday ? <span className="mx-auto mt-1 block size-1.5 rounded-full bg-paradise-pink" /> : null}
              </button>
            );
          })}
        </div>

        <div className="mt-3 space-y-2">
          {activeWorkers.map((worker) => {
            const key = assignmentKey(worker.id, mobileSelectedDay);
            const assignment = assignments[key];
            const category = categories.find((item) => item.id === assignment?.categoryId);
            const shownStart = assignment?.startTime ?? category?.startTime;
            const shownEnd = assignment?.endTime ?? category?.endTime;
            const isExternal = Boolean(assignment?.locationId && assignment.locationId !== selectedLocationId);
            const saveState = cellSaveStates[key];
            return (
              <button
                key={worker.id}
                type="button"
                onClick={() => void openCellEditor(worker.id, mobileSelectedDay)}
                disabled={!editingEnabled}
                className={`flex min-h-[72px] w-full items-center gap-3 rounded-2xl border border-black/10 bg-white p-3 text-left transition dark:border-white/10 dark:bg-neutral-800 ${editingEnabled ? "active:scale-[0.99]" : "cursor-default"}`}
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl text-sm font-black" style={{ backgroundColor: category?.color ?? "#f5eef1", color: category?.textColor ?? "#5f4b54" }}>
                  {category?.code ?? worker.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-black">{worker.name}</span>
                  <span className="mt-1 block truncate text-xs text-black/50 dark:text-white/50">
                    {category ? `${category.name}${shownStart && shownEnd ? ` · ${shownStart}–${shownEnd}` : ""}` : editingEnabled ? "Tocca per assegnare" : "Nessun turno"}
                  </span>
                </span>
                {saveState === "saving" ? <span className="rounded-full bg-blue-50 px-2 py-1 text-[10px] font-bold text-blue-700">Salvo…</span> : saveState === "error" ? <span className="rounded-full bg-red-50 px-2 py-1 text-[10px] font-bold text-red-700">Da confermare</span> : isExternal ? <span className="rounded-full bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-800">Altro salone</span> : editingEnabled ? <ChevronRight className="size-4 shrink-0 text-black/25 dark:text-white/25" /> : <Eye className="size-4 shrink-0 text-black/25 dark:text-white/25" />}
              </button>
            );
          })}
          {activeWorkers.length === 0 ? <p className="rounded-2xl bg-[#fbf7f9] px-4 py-8 text-center text-sm text-black/50 dark:bg-white/5 dark:text-white/50">Nessuna persona assegnata a questo salone.</p> : null}
        </div>
      </section>

      <div className="no-print grid gap-3 lg:grid-cols-3">
        {editingEnabled ? (
          <details className="group rounded-2xl border border-black/10 bg-white dark:border-white/10 dark:bg-neutral-900">
            <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 font-bold marker:hidden">
              <span className="grid size-10 place-items-center rounded-xl bg-paradise-softPink/45 text-[#a84f73]"><WandSparkles className="size-5" /></span>
              <span className="flex-1">Assegnazione rapida<span className="block text-xs font-normal text-black/45 dark:text-white/45">Compila più giorni insieme</span></span>
              <ChevronDown className="size-4 transition group-open:rotate-180" />
            </summary>
            <div className="space-y-3 border-t border-black/5 p-4 dark:border-white/10">
              <label className="block space-y-1.5"><span className="text-xs font-bold text-black/50 dark:text-white/50">Personale</span><select className={controlClass} value={bulkWorkerId} onChange={(event) => setBulkWorkerId(event.target.value)}><option value="all">Tutto lo staff</option>{activeWorkers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}</select></label>
              <label className="block space-y-1.5"><span className="text-xs font-bold text-black/50 dark:text-white/50">Giorni</span><select className={controlClass} value={bulkDaysMode} onChange={(event) => setBulkDaysMode(event.target.value)}><option value="mon-sat">Da lunedì a sabato</option><option value="mon-fri">Da lunedì a venerdì</option><option value="all">Tutti i giorni</option></select></label>
              <label className="block space-y-1.5"><span className="text-xs font-bold text-black/50 dark:text-white/50">Celle da modificare</span><select className={controlClass} value={bulkOverwriteMode} onChange={(event) => setBulkOverwriteMode(event.target.value)}><option value="empty">Solo quelle vuote</option><option value="overwrite">Tutte, sostituendo i turni</option></select></label>
              <div className="grid grid-cols-2 gap-2"><Button onClick={applyBulkAssignment}><Sparkles className="size-4" />Applica</Button><Button variant="soft" onClick={clearBulkAssignment}>Svuota</Button></div>
            </div>
          </details>
        ) : null}

        <details className="group rounded-2xl border border-black/10 bg-white dark:border-white/10 dark:bg-neutral-900">
          <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 font-bold marker:hidden">
            <span className="grid size-10 place-items-center rounded-xl bg-[#f1ecff] text-[#7054a8]"><UserPlus className="size-5" /></span>
            <span className="flex-1">Staff di altri saloni<span className="block text-xs font-normal text-black/45 dark:text-white/45">Aggiungi collaboratori esterni</span></span>
            <ChevronDown className="size-4 transition group-open:rotate-180" />
          </summary>
          <div className="border-t border-black/5 p-4 dark:border-white/10">
            {editingEnabled && availableExternalWorkers.length > 0 ? (
              <select className={controlClass} value="" onChange={(event) => { if (event.target.value) void addExternalWorker(event.target.value); }}>
                <option value="">Seleziona una persona…</option>
                {availableExternalWorkers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
              </select>
            ) : null}
            <div className="mt-3 space-y-2">
              {selectedExtraWorkerIds.map((workerId) => {
                const worker = employees.find((item) => item.id === workerId);
                if (!worker) return null;
                const workerLocation = locations.find((location) => location.id === worker.locationId);
                return <div key={workerId} className="flex items-center gap-2 rounded-xl bg-[#faf7f8] px-3 py-2 text-sm dark:bg-white/5"><span className="min-w-0 flex-1 truncate font-bold">{worker.name}<span className="ml-2 font-normal text-black/40 dark:text-white/40">{workerLocation?.name}</span></span>{editingEnabled ? <button type="button" onClick={() => removeExternalWorker(workerId)} className="grid size-8 place-items-center rounded-full bg-white text-black/45 shadow-sm dark:bg-neutral-800" aria-label={`Rimuovi ${worker.name}`}><X className="size-4" /></button> : null}</div>;
              })}
              {selectedExtraWorkerIds.length === 0 ? <p className="text-sm text-black/45 dark:text-white/45">Nessuna persona aggiunta da altri saloni.</p> : null}
            </div>
          </div>
        </details>

        <details className="group rounded-2xl border border-black/10 bg-white dark:border-white/10 dark:bg-neutral-900">
          <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 font-bold marker:hidden">
            <span className="grid size-10 place-items-center rounded-xl bg-[#eef7f3] text-emerald-700"><Printer className="size-5" /></span>
            <span className="flex-1">Stampa due saloni<span className="block text-xs font-normal text-black/45 dark:text-white/45">Un unico PDF comparativo</span></span>
            <ChevronDown className="size-4 transition group-open:rotate-180" />
          </summary>
          <div className="space-y-3 border-t border-black/5 p-4 dark:border-white/10">
            <select className={controlClass} value={secondPrintLocationId} onChange={(event) => setSecondPrintLocationId(event.target.value)}>
              <option value="">Seleziona il secondo salone</option>
              {activeLocations.filter((location) => location.id !== selectedLocationId).map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
            </select>
            <Button className="w-full" onClick={downloadTwoSalonsPdf} disabled={exporting || !selectedLocationId || activeLocations.length < 2}><Download className="size-4" />{exporting ? "Creazione..." : "Scarica PDF doppio"}</Button>
          </div>
        </details>
      </div>

      {plannerMessage ? <p role="status" aria-live="polite" className="no-print flex items-start gap-2 rounded-2xl border border-black/5 bg-paradise-nude px-4 py-3 text-sm font-semibold dark:border-white/10 dark:bg-neutral-850 dark:text-white"><Info className="mt-0.5 size-4 shrink-0" />{plannerMessage}</p> : null}

      {editingEnabled && activeCategory ? (
        <div className="no-print hidden items-center justify-between gap-4 rounded-2xl border border-black/10 bg-white px-4 py-3 text-sm md:flex dark:border-white/10 dark:bg-neutral-900">
          <span className="flex items-center gap-2 text-black/60 dark:text-white/60">
            <WandSparkles className="size-4 text-[#a84f73]" />
            Trascina sulle celle per assegnare più giorni, come in Excel.
          </span>
          <span className="inline-flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-xs font-black" style={{ backgroundColor: activeCategory.color, color: activeCategory.textColor }}>
            {activeCategory.code} · {activeCategory.name}
          </span>
        </div>
      ) : null}

      {categoryMenu ? (
        <div className="no-print fixed inset-0 z-40" onClick={() => setCategoryMenu(null)} onContextMenu={(event) => event.preventDefault()}>
          <div
            className="absolute min-w-52 rounded-2xl border border-black/10 bg-white p-2 shadow-2xl dark:border-white/10 dark:bg-neutral-900"
            style={{ left: categoryMenu.x, top: categoryMenu.y }}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-bold text-paradise-noir transition hover:bg-paradise-softPink/45 dark:text-white"
              onClick={() => {
                const category = categories.find((item) => item.id === categoryMenu.categoryId);
                if (category) openEditCategoryForm(category);
              }}
            >
              <Pencil className="size-4 text-[#B85B68]" />
              Modifica categoria
            </button>
          </div>
        </div>
      ) : null}

      {categoryFormOpen ? (
        <div className="no-print fixed inset-0 z-50 grid place-items-center bg-black/35 p-4 backdrop-blur-sm" onMouseDown={closeCategoryForm}>
          <div className="w-full max-w-xl rounded-[28px] border border-black/10 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-neutral-900" onMouseDown={(event) => event.stopPropagation()}>
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-black/40 dark:text-white/40">Configurazione</p>
                <h2 className="mt-2 text-2xl font-semibold">{editingCategoryId ? "Modifica categoria / orario" : "Nuova categoria / orario"}</h2>
                <p className="mt-2 text-sm text-black/50 dark:text-white/50">
                  {editingCategoryId ? "Aggiorna la categoria selezionata." : `Sara salvata solo per ${selectedLocation?.name ?? "il salone selezionato"}.`}
                </p>
              </div>
              <button type="button" onClick={closeCategoryForm} className="grid size-10 shrink-0 place-items-center rounded-full bg-black/5 text-black/45 hover:bg-paradise-softPink/60">
                <X className="size-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field placeholder="Nome es. Apertura" value={newCategory.name} onChange={(event) => setNewCategory({ ...newCategory, name: event.target.value })} />
              <Field placeholder="Codice es. A" value={newCategory.code} onChange={(event) => setNewCategory({ ...newCategory, code: event.target.value })} />
              <Field type="time" value={newCategory.startTime} onChange={(event) => setNewCategory({ ...newCategory, startTime: event.target.value })} />
              <Field type="time" value={newCategory.endTime} onChange={(event) => setNewCategory({ ...newCategory, endTime: event.target.value })} />
              <label className="flex min-h-12 items-center gap-3 rounded-2xl border border-black/10 bg-white/80 px-3 dark:border-white/10 dark:bg-neutral-800">
                <span className="text-xs font-semibold">Sfondo</span>
                <input type="color" value={newCategory.color} onChange={(event) => setNewCategory({ ...newCategory, color: event.target.value })} />
              </label>
              <label className="flex min-h-12 items-center gap-3 rounded-2xl border border-black/10 bg-white/80 px-3 dark:border-white/10 dark:bg-neutral-800">
                <span className="text-xs font-semibold">Testo</span>
                <input type="color" value={newCategory.textColor} onChange={(event) => setNewCategory({ ...newCategory, textColor: event.target.value })} />
              </label>
            </div>
            <label className="mt-3 flex items-center gap-3 rounded-2xl border border-black/10 bg-white/80 px-4 py-3 text-sm font-semibold dark:border-white/10 dark:bg-neutral-800">
              <input
                type="checkbox"
                checked={newCategory.editableTime}
                onChange={(event) => setNewCategory({ ...newCategory, editableTime: event.target.checked })}
              />
              Permetti modifica orario sulla singola cella
            </label>
            <Button className="mt-4 w-full" onClick={saveCategory}>
              {editingCategoryId ? <Pencil className="size-4" /> : <Plus className="size-4" />}
              {editingCategoryId ? "Salva categoria" : "Carica orario"}
            </Button>
          </div>
        </div>
      ) : null}

      {editingEnabled && dragSelection.size > 0 ? (
        <div className="no-print fixed inset-x-4 bottom-5 z-40 mx-auto hidden max-w-4xl items-center gap-3 rounded-[24px] border border-black/10 bg-[#241D21]/95 p-3 text-white shadow-[0_24px_80px_rgba(36,29,33,0.32)] backdrop-blur-xl md:flex">
          <div className="flex min-w-40 items-center gap-3 px-2">
            <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-white text-sm font-black text-[#241D21]">{dragSelection.size}</span>
            <span>
              <strong className="block text-sm">Turni selezionati</strong>
              <span className="block text-[11px] text-white/60">Puoi cambiarli o eliminarli insieme</span>
            </span>
          </div>
          <label className="min-w-0 flex-1">
            <span className="sr-only">Nuovo turno per la selezione</span>
            <select
              value={activeCategoryId}
              disabled={selectionSaving}
              onChange={(event) => setActiveCategoryId(event.target.value)}
              className="min-h-11 w-full rounded-2xl border border-white/15 bg-white/10 px-3 text-sm font-bold text-white outline-none transition focus:border-paradise-pink focus:ring-2 focus:ring-paradise-pink/30 disabled:opacity-50"
            >
              {visibleCategories.map((category) => <option key={category.id} value={category.id} className="bg-[#241D21] text-white">{category.code} · {category.name}{category.startTime && category.endTime ? ` (${category.startTime}–${category.endTime})` : ""}</option>)}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void changeSelectedTurns()}
            disabled={selectionSaving || !activeCategory}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#F4D8E5] px-4 text-xs font-black text-[#523E48] transition hover:bg-white disabled:cursor-wait disabled:opacity-50"
          >
            <Pencil className="size-4" /> {selectionSaving ? "Salvo…" : "Applica turno"}
          </button>
          <button
            type="button"
            onClick={() => void deleteSelectedTurns()}
            disabled={selectionSaving}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-2xl border border-red-300/30 bg-red-500/15 px-4 text-xs font-black text-red-100 transition hover:bg-red-500/30 disabled:cursor-wait disabled:opacity-50"
          >
            <Trash2 className="size-4" /> Elimina
          </button>
          <button
            type="button"
            onClick={() => setDragSelection(new Set())}
            disabled={selectionSaving}
            className="grid size-11 shrink-0 place-items-center rounded-2xl border border-white/15 text-white/75 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
            aria-label="Annulla selezione turni"
          >
            <X className="size-4" />
          </button>
        </div>
      ) : null}
 
      <div ref={tableRef} className="schedule-desktop-view print-surface hidden overflow-hidden rounded-[26px] border border-black/10 bg-white shadow-soft md:block dark:border-white/10 dark:bg-neutral-900">
        <div className="schedule-title border-b border-black/10 dark:border-white/10 bg-[#F4D8E5] px-6 py-5 text-[#523E48]">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.22em] text-white/45">Turnistica staff</p>
              <h2 className="mt-1 text-3xl font-black tracking-tight">{monthNames[month]} {year}</h2>
              <p className="mt-1 text-sm font-semibold uppercase tracking-[0.14em] text-white/65">{selectedLocation?.name ?? "Salone"}</p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm text-white/75">
              <span className="inline-flex items-center gap-2"><CalendarDays className="size-4" /> {days} giorni</span>
              <span className="inline-flex items-center gap-2"><Users className="size-4" /> {activeWorkers.length} lavoratori</span>
            </div>
          </div>
        </div>
        <div className="schedule-scroll overflow-x-auto">
          <table
            className="schedule-table select-none border-collapse bg-white text-black dark:bg-neutral-900 dark:text-white"
            style={{
              tableLayout: "fixed",
              width: "100%",
              minWidth: `${220 + 65 + (days * 32)}px`,
            }}
          >
            <thead>
              <tr className="bg-[#f8f2f5] dark:bg-neutral-800">
                <th className="worker-head sticky left-0 z-20 w-[220px] min-w-[220px] max-w-[220px] border border-black/10 dark:border-white/10 bg-[#f8f2f5] dark:bg-neutral-800 px-3 py-3 text-left text-sm font-bold">Staff</th>
                <th className="border border-black/10 dark:border-white/10 bg-[#f8f2f5] dark:bg-neutral-800 px-2 py-3 text-center text-sm font-bold w-[65px] min-w-[65px] max-w-[65px]">Ore</th>
                {monthDays.map((day) => (
                  <th key={day} className="day-head border border-black/10 dark:border-white/10 bg-[#f8f2f5] dark:bg-neutral-800 text-sm font-semibold w-8 min-w-[32px] max-w-[32px]">{day}</th>
                ))}
              </tr>
              <tr className="bg-white dark:bg-neutral-900">
                <th className="worker-head sticky left-0 z-20 w-[220px] min-w-[220px] max-w-[220px] border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900" />
                <th className="border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 text-[10px] font-bold uppercase text-black/45 dark:text-white/45 w-[65px] min-w-[65px] max-w-[65px]">tot.</th>
                {monthDays.map((day) => (
                  <th key={day} className="day-head border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 text-xs font-bold text-black/50 dark:text-white/50 w-8 min-w-[32px] max-w-[32px]">
                    {weekdayShort[new Date(year, month, day).getDay()]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {activeWorkers.length === 0 ? (
                <tr>
                  <td colSpan={days + 2} className="px-6 py-10 text-center text-sm text-black/45 dark:text-white/45">
                    Nessun dipendente attivo in questo salone. Crea un salone attivo e assegna il personale da Dipendenti.
                  </td>
                </tr>
              ) : null}
              {activeWorkers.map((worker, idx) => (
                <tr key={worker.id}>
                  <th className="worker-cell sticky left-0 z-10 w-[220px] min-w-[220px] max-w-[220px] border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 px-3 py-2 text-left text-sm font-semibold" title={worker.name}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {editingEnabled && (
                          <div className="flex flex-col gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleMoveWorker(worker.id, "up")}
                              disabled={idx === 0}
                              className={`p-0.5 rounded text-black/40 dark:text-white/40 hover:text-paradise-pink hover:bg-black/[0.04] dark:hover:bg-white/[0.04] transition ${idx === 0 ? "opacity-20 cursor-not-allowed" : "cursor-pointer"}`}
                              title="Sposta su"
                            >
                              <ChevronUp className="size-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveWorker(worker.id, "down")}
                              disabled={idx === activeWorkers.length - 1}
                              className={`p-0.5 rounded text-black/40 dark:text-white/40 hover:text-paradise-pink hover:bg-black/[0.04] dark:hover:bg-white/[0.04] transition ${idx === activeWorkers.length - 1 ? "opacity-20 cursor-not-allowed" : "cursor-pointer"}`}
                              title="Sposta giù"
                            >
                              <ChevronDown className="size-3" />
                            </button>
                          </div>
                        )}
                        <span className="truncate">{worker.name.toUpperCase()}</span>
                      </div>
                      <a
                        href={`/schedules/card?userId=${worker.id}&month=${month + 1}&year=${year}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-black/35 dark:text-white/35 hover:text-paradise-pink transition-colors p-1 rounded hover:bg-black/[0.03] dark:hover:bg-white/[0.03] shrink-0"
                        title="Genera cartolina turni"
                      >
                        <Share2 className="size-3.5" />
                      </a>
                    </div>
                  </th>
                  <td className="border border-black/10 dark:border-white/10 bg-[#fbfaf9] dark:bg-neutral-800 px-2 text-center text-sm font-black w-[65px] min-w-[65px] max-w-[65px]">{formatHours(workerTotalMinutes(worker.id))}</td>
                  {monthDays.map((day) => {
                    const key = assignmentKey(worker.id, day);
                    const assignment = assignments[key];
                    const category = categories.find((item) => item.id === assignment?.categoryId);
                    const shownStart = assignment?.startTime ?? category?.startTime;
                    const shownEnd = assignment?.endTime ?? category?.endTime;
                    const saveState = cellSaveStates[key];
                    return (
                      <td
                        key={`${worker.id}-${day}`}
                        className={`schedule-cell relative h-8 w-8 min-w-[32px] max-w-[32px] border border-black/10 text-center text-[10px] font-bold transition dark:border-white/10 ${editingEnabled ? "cursor-crosshair hover:z-10 hover:ring-2 hover:ring-paradise-pink/60" : "cursor-default"} ${dragSelection.has(key) ? "z-10 ring-2 ring-inset ring-[#2f2429] dark:ring-white" : ""} ${saveState === "error" ? "ring-2 ring-red-500" : ""}`}
                        style={{
                          backgroundColor: category?.color ?? "#FFFFFF",
                          color: category?.textColor ?? "#1F1F1F",
                        }}
                        onPointerDown={(event) => beginDragSelection(event, idx, day)}
                        onPointerEnter={() => {
                          if (dragStartRef.current) updateDragSelection({ workerIndex: idx, day });
                        }}
                        onClick={() => {
                          if (suppressCellClickRef.current) {
                            suppressCellClickRef.current = false;
                            return;
                          }
                          if (editingEnabled) void openCellEditor(worker.id, day);
                        }}
                        title={category ? `${worker.name}: ${category.name}${shownStart && shownEnd ? ` ${shownStart}-${shownEnd}` : ""}` : `${worker.name}: vuoto`}
                      >
                        {category?.code ?? ""}
                        {saveState === "saving" ? <span className="absolute inset-x-1 bottom-0.5 h-0.5 animate-pulse rounded-full bg-blue-600" /> : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="legend flex flex-wrap gap-3 border-t border-black/10 dark:border-white/10 bg-[#fbfaf9] dark:bg-neutral-800 p-4">
          {visibleCategories.map((category) => (
            <div key={category.id} className="flex items-center gap-2 text-xs font-semibold text-black dark:text-white">
              <span className="size-4 rounded border border-black/20 dark:border-white/20" style={{ backgroundColor: category.color }} />
              {category.code} - {category.name}
              {category.startTime && category.endTime ? ` (${category.startTime}-${category.endTime})` : ""}
            </div>
          ))}
        </div>
      </div>

      {cellEditor ? (
        <div className="no-print fixed inset-0 z-50 grid place-items-center bg-black/35 dark:bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-[28px] border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 p-6 shadow-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-black/40 dark:text-white/40">Gestisci turno</p>
            <h3 className="mt-2 text-2xl font-semibold dark:text-white">
              {employees.find((worker) => worker.id === cellEditor.workerId)?.name ?? "Lavoratore"} · {cellEditor.day} {monthNames[month].toLowerCase()}
            </h3>
            <div className="mt-5 space-y-4">
              <label className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-[0.14em] text-black/45 dark:text-white/45">Categoria</span>
                <select
                  className="min-h-12 w-full rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-800 px-4 text-sm font-semibold outline-none transition focus:border-paradise-pink focus:ring-4 focus:ring-paradise-pink/20 dark:text-white"
                  value={cellEditor.categoryId}
                  disabled={editorIsExternalCommitment}
                  onChange={(event) => {
                    const category = visibleCategories.find((item) => item.id === event.target.value);
                    setCellEditor((current) =>
                      current
                        ? {
                            ...current,
                            categoryId: event.target.value,
                            startTime: category?.startTime ?? "",
                            endTime: category?.endTime ?? "",
                          }
                        : current,
                    );
                  }}
                >
                  {editorCategory && !visibleCategories.some((category) => category.id === editorCategory.id) ? (
                    <option value={editorCategory.id} className="dark:bg-[#201F24] dark:text-white">
                      {editorCategory.code} - {editorCategory.name} (altro salone)
                    </option>
                  ) : null}
                  {visibleCategories.map((category) => (
                    <option key={category.id} value={category.id} className="dark:bg-[#201F24] dark:text-white">
                      {category.code} - {category.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-[0.14em] text-black/45 dark:text-white/45">Inizio</span>
                  <Field
                    type="time"
                    value={cellEditor.startTime}
                    disabled={!editorCanChangeTime}
                    onChange={(event) => setCellEditor({ ...cellEditor, startTime: event.target.value })}
                  />
                </label>
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-[0.14em] text-black/45 dark:text-white/45">Fine</span>
                  <Field
                    type="time"
                    value={cellEditor.endTime}
                    disabled={!editorCanChangeTime}
                    onChange={(event) => setCellEditor({ ...cellEditor, endTime: event.target.value })}
                  />
                </label>
              </div>
              {editorIsExternalCommitment ? (
                <p className="text-xs font-medium text-black/45 dark:text-white/45">Questo e un impegno gia presente in un altro salone. Serve per non creare doppio turno.</p>
              ) : !editorCanChangeTime && editorCategory?.startTime && editorCategory?.endTime ? (
                <p className="text-xs font-medium text-black/45 dark:text-white/45">Questa categoria usa sempre l'orario fisso. Attiva la modifica orario quando crei una categoria nuova.</p>
              ) : !editorCanChangeTime ? (
                <p className="text-xs font-medium text-black/45 dark:text-white/45">Questa categoria non conta ore. Puoi comunque sostituire o eliminare il turno.</p>
              ) : null}
              <p className="rounded-2xl bg-paradise-nude dark:bg-neutral-850 px-4 py-3 text-sm text-black/60 dark:text-white/60">
                Ore cella: <strong>{formatHours(minutesBetween(cellEditor.startTime, cellEditor.endTime))}</strong>
              </p>
            </div>
            <div className="mt-6 grid grid-cols-2 gap-2">
              <Button variant="soft" onClick={() => setCellEditor(null)}>
                Annulla
              </Button>
              {!editorIsExternalCommitment ? (
                <>
                  {editorAssignment ? (
                    <button type="button" onClick={() => void clearCellAssignment()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 text-sm font-black text-red-700 transition hover:bg-red-100">
                      <Trash2 className="size-4" /> Elimina turno
                    </button>
                  ) : null}
                  <Button className={editorAssignment ? "col-span-2" : ""} onClick={() => saveCellAssignment(cellEditor)}><CheckCircle2 className="size-4" /> {editorAssignment ? "Salva modifiche" : "Assegna turno"}</Button>
                </>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
