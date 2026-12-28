"use client";

import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { CalendarDays, Download, RefreshCw, Search, Clock, CalendarCheck, ShieldAlert, Award, ChevronLeft, ChevronRight, LayoutGrid, List, MapPin } from "lucide-react";
import { Avatar } from "./staff-avatar";
import team from "./team.module.css";
import shared from "./attendance.module.css";
import ui from "./work-hours.module.css";
import { visibleWorkHoursWorkers } from "@/lib/work-hours-visibility";

type Worker = {
  id: string;
  name: string;
  email: string;
  active: boolean;
  location: string;
  photoUrl?: string | null;
};

type WorkRecord = {
  userId: string;
  date: string;
  hours: number | string;
  note: string;
  paidBreak: boolean;
  manualOverride: boolean;
  grossHours: number;
  breakHours: number;
  netHours: number;
  firstEntry: string | null;
  lastExit: string | null;
  scheduledHours: number;
  plannedStart: string | null;
  plannedEnd: string | null;
  categoryCode: string | null;
  categoryName: string | null;
  workedHours: number;
  paidAbsenceHours: number;
  paidAbsenceKind: "FERIE" | "PERMESSO" | "CHIUSURA_NEGOZIO" | null;
  leaveType: "FERIE" | "PERMESSO" | "RIPOSO" | "MALATTIA" | "ALTRO" | null;
  medicalCode: string | null;
  sicknessUnjustified: boolean;
};

const monthNames = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];

function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function daysInMonth(year: number, month: number) {
  return Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, index) => new Date(Date.UTC(year, month, index + 1)));
}

function getWorkedHours(record?: Omit<WorkRecord, "userId" | "date"> & { scheduledHours: number }) {
  if (!record) return 0;
  const recognized = Number(record.hours);
  return Number.isFinite(recognized) ? recognized : 0;
}

function getControlHours(record?: Omit<WorkRecord, "userId" | "date"> & { scheduledHours: number }) {
  if (!record) return 0;
  return record.scheduledHours ?? 0;
}

function getAbsenceLabel(record?: Omit<WorkRecord, "userId" | "date"> & { scheduledHours: number }) {
  if (!record) return "-";
  const type = record.leaveType;
  const code = record.categoryCode?.toUpperCase() ?? "";
  if (record.paidAbsenceKind === "CHIUSURA_NEGOZIO" || code === "CHIUSO" || code.startsWith("CHIUSO0")) return "Chiusura salone · ferie pagate";

  if (type === "PERMESSO" || code === "P" || code === "PE") return "Permesso";
  if (type === "FERIE" || code === "F" || code === "FE") return "Ferie";
  if (type === "RIPOSO" || code === "R" || code === "RI" || code === "R3") return "Riposo";
  if (type === "MALATTIA" || code === "M" || code === "MA" || code === "ML") {
    if (record.medicalCode) return "Malattia giustificata";
    return "Malattia non giustificata";
  }
  if (type === "ALTRO" || code === "A" || code === "AI") return "Altro";
  return "-";
}

function hours(value: number) {
  return value.toLocaleString("it-IT", { maximumFractionDigits: 2 }) + " h";
}

export function WorkHoursManager({
  workers,
  initialYear,
  initialMonth,
}: {
  workers: Worker[];
  initialYear: number;
  initialMonth: number;
}) {
  const [year, setYear] = useState(initialYear);
  const [month, setMonth] = useState(initialMonth);
  const [query, setQuery] = useState("");
  const [locationFilter, setLocationFilter] = useState("Tutti i saloni");
  const [selectedWorkerId, setSelectedWorkerId] = useState(workers.find((worker) => worker.active)?.id ?? "");
  const [records, setRecords] = useState<Record<string, Omit<WorkRecord, "userId" | "date"> & { scheduledHours: number }>>({});
  const [workedUserIds, setWorkedUserIds] = useState<string[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(true);
  const [savingKey, setSavingKey] = useState("");
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState("");

  const visibleWorkers = useMemo(
    () => visibleWorkHoursWorkers(workers, workedUserIds),
    [workers, workedUserIds],
  );
  const locationOptions = useMemo(() => ["Tutti i saloni", ...Array.from(new Set(visibleWorkers.map((worker) => worker.location))).sort((a, b) => a.localeCompare(b, "it"))], [visibleWorkers]);
  const filteredWorkers = visibleWorkers.filter((worker) => {
    const matchesLocation = locationFilter === "Tutti i saloni" || worker.location === locationFilter;
    const matchesQuery = `${worker.name} ${worker.email} ${worker.location}`.toLowerCase().includes(query.toLowerCase());
    return matchesLocation && matchesQuery;
  });
  const selectedWorker = visibleWorkers.find((worker) => worker.id === selectedWorkerId);
  const days = useMemo(() => daysInMonth(year, month), [year, month]);

  const weeks = useMemo(() => {
    const weeksList: Date[][] = [];
    let currentWeek: Date[] = [];
    
    days.forEach((day) => {
      currentWeek.push(day);
      // Sunday is getUTCDay() === 0
      if (day.getUTCDay() === 0) {
        weeksList.push(currentWeek);
        currentWeek = [];
      }
    });
    
    if (currentWeek.length > 0) {
      weeksList.push(currentWeek);
    }
    
    return weeksList;
  }, [days]);

  const getWeekTotals = useCallback((weekDays: Date[]) => {
    let worked = 0;
    let due = 0;
    
    weekDays.forEach((day) => {
      const recordKey = `${selectedWorkerId}-${dateKey(day)}`;
      const record = records[recordKey];
      worked += getWorkedHours(record);
      due += getControlHours(record);
    });
    
    return { worked, due };
  }, [records, selectedWorkerId]);

  const request = useRef(0);
  const [loadError,setLoadError] = useState(false);
  const loadRecords = useCallback(async (showLoader = true) => {
    if (!showLoader && focusedInputRef.current) return;
    const id = ++request.current;
    try {
      if (showLoader) setLoadingRecords(true);
      const response = await fetch(`/api/work-hours?year=${year}&month=${month}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-store" },
      });
      const data = await response.json();
      if (id !== request.current || (!showLoader && focusedInputRef.current)) return;
      if (!response.ok) {
        setLoadError(true);
        setMessage(data.error ?? "Ore non caricate.");
        setLoadingRecords(false);
        return;
      }
      const payload = data as { records?: WorkRecord[]; workedUserIds?: string[] };
      const loadedRecords = Array.isArray(data) ? data as WorkRecord[] : payload.records ?? [];
      const map: Record<string, Omit<WorkRecord, "userId" | "date"> & { scheduledHours: number }> = {};
      loadedRecords.forEach((record) => {
        map[`${record.userId}-${record.date.slice(0, 10)}`] = {
          hours: record.hours,
          note: record.note,
          paidBreak: record.paidBreak,
          manualOverride: record.manualOverride,
          grossHours: record.grossHours,
          breakHours: record.breakHours,
          netHours: record.netHours,
          firstEntry: record.firstEntry,
          lastExit: record.lastExit,
          scheduledHours: record.scheduledHours ?? 0,
          plannedStart: record.plannedStart ?? null,
          plannedEnd: record.plannedEnd ?? null,
          categoryCode: record.categoryCode ?? null,
          categoryName: record.categoryName ?? null,
          workedHours: record.workedHours ?? 0,
          paidAbsenceHours: record.paidAbsenceHours ?? 0,
          paidAbsenceKind: record.paidAbsenceKind ?? null,
          leaveType: record.leaveType ?? null,
          medicalCode: record.medicalCode ?? null,
          sicknessUnjustified: record.sicknessUnjustified ?? false,
        };
      });
      setLoadError(false);
      setRecords(map);
      setWorkedUserIds(Array.isArray(payload.workedUserIds) ? payload.workedUserIds : []);
      setLoadingRecords(false);
    } catch {
      if (id === request.current) {
        setLoadingRecords(false);
        setLoadError(true);
        setMessage("Impossibile aggiornare il registro. Riprova.");
      }
    }
  }, [month, year]);

  // Calculate statistics (Worked, Due, Missing, Overtime)
  const stats = useMemo(() => {
    let worked = 0;
    let actualWorked = 0;
    let paidAbsence = 0;
    let due = 0;

    days.forEach((day) => {
      const recordKey = `${selectedWorkerId}-${dateKey(day)}`;
      const record = records[recordKey];
      const hours = getWorkedHours(record);
      const scheduled = getControlHours(record);

      worked += hours;
      actualWorked += record?.workedHours ?? 0;
      paidAbsence += record?.paidAbsenceHours ?? 0;
      due += scheduled;
    });

    const overtime = worked > due ? worked - due : 0;
    const missing = due > worked ? due - worked : 0;

    return {
      worked,
      actualWorked,
      paidAbsence,
      due,
      missing,
      overtime,
    };
  }, [days, records, selectedWorkerId]);

  const [cards, setCards] = useState(false);

  const currentLoader = useRef(loadRecords);
  useEffect(() => {
    currentLoader.current = loadRecords;
    void loadRecords();
  }, [loadRecords]);

  useEffect(() => {
    const handleFocus = () => {
      void loadRecords(false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadRecords(false);
      }
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadRecords(false);
      }
    }, 30000);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(interval);
    };
  }, [loadRecords]);

  useEffect(() => {
    if (filteredWorkers.length > 0 && !filteredWorkers.some((worker) => worker.id === selectedWorkerId)) {
      setSelectedWorkerId(filteredWorkers[0].id);
    }
  }, [filteredWorkers, selectedWorkerId]);

  function emptyRecord() {
    return { hours: "", note: "", paidBreak: false, manualOverride: false, grossHours: 0, breakHours: 0, netHours: 0, firstEntry: null, lastExit: null, scheduledHours: 0, plannedStart: null, plannedEnd: null, categoryCode: null, categoryName: null, workedHours: 0, paidAbsenceHours: 0, paidAbsenceKind: null, leaveType: null, medicalCode: null, sicknessUnjustified: false };
  }

  function updateLocal(day: Date, key: "hours" | "note" | "paidBreak" | "manualOverride", value: string | boolean) {
    const recordKey = `${selectedWorkerId}-${dateKey(day)}`;
    setRecords((current) => {
      const rec = current[recordKey] ?? emptyRecord();
      let updatedPaidBreak = rec.paidBreak;
      let updatedManualOverride = rec.manualOverride;
      let updatedHours = rec.hours;
      let updatedNote = rec.note;

      if (key === "paidBreak") {
        updatedPaidBreak = Boolean(value);
        if (!updatedManualOverride) {
          updatedHours = updatedPaidBreak ? rec.grossHours : rec.netHours;
        }
      } else if (key === "manualOverride") {
        updatedManualOverride = Boolean(value);
        if (!updatedManualOverride) {
          updatedHours = rec.paidBreak ? rec.grossHours : rec.netHours;
        }
      } else if (key === "hours") {
        updatedHours = String(value);
        updatedManualOverride = true; // Auto-check manual override!
      } else if (key === "note") {
        updatedNote = String(value);
      }

      return {
        ...current,
        [recordKey]: {
          ...rec,
          hours: updatedHours,
          paidBreak: updatedPaidBreak,
          manualOverride: updatedManualOverride,
          note: updatedNote,
        },
      };
    });

    // Debounce save for text inputs
    if (key === "hours" || key === "note") {
      if (saveTimeoutRef.current[recordKey]) {
        clearTimeout(saveTimeoutRef.current[recordKey]);
      }
      saveTimeoutRef.current[recordKey] = setTimeout(async () => {
        const rec = recordsRef.current[recordKey];
        if (rec) {
          const updatedRec = {
            ...rec,
            hours: rec.hours === "" ? 0 : Number(rec.hours),
          };
          await saveDay(day, updatedRec);
        }
      }, 600);
    }
  }

  async function saveDay(day: Date, updatedRecord?: Omit<WorkRecord, "userId" | "date"> & { scheduledHours: number }) {
    const recordKey = `${selectedWorkerId}-${dateKey(day)}`;
    const record = updatedRecord || (records[recordKey] ?? emptyRecord());
    setSavingKey(recordKey);
    try {
      setMessage("");
      const response = await fetch("/api/work-hours", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: selectedWorkerId, date: day.toISOString(), hours: Number(record.hours) || 0, note: record.note, paidBreak: record.paidBreak, manualOverride: record.manualOverride }),
      });
      const data = await response.json();
      setSavingKey("");
      if (currentLoader.current !== loadRecords) return;
      if (!response.ok) {
        setMessage(data.error ?? "Ore non salvate.");
        return;
      }
      setRecords((current) => {
        const existing = current[recordKey];
        const isHoursFocused = focusedInputRef.current?.recordKey === recordKey && focusedInputRef.current?.field === "hours";
        const isNoteFocused = focusedInputRef.current?.recordKey === recordKey && focusedInputRef.current?.field === "note";

        return {
          ...current,
          [recordKey]: {
            ...record,
            hours: isHoursFocused ? (existing?.hours ?? data.hours) : data.hours,
            note: isNoteFocused ? (existing?.note ?? data.note) : data.note,
            grossHours: data.grossHours,
            breakHours: data.breakHours,
            netHours: data.netHours,
            firstEntry: data.firstEntry,
            lastExit: data.lastExit,
            paidBreak: data.paidBreak,
            manualOverride: data.manualOverride,
            plannedStart: data.plannedStart ?? record.plannedStart,
            plannedEnd: data.plannedEnd ?? record.plannedEnd,
            categoryCode: data.categoryCode ?? record.categoryCode,
            categoryName: data.categoryName ?? record.categoryName,
            workedHours: data.workedHours ?? record.workedHours,
            paidAbsenceHours: data.paidAbsenceHours ?? record.paidAbsenceHours,
            paidAbsenceKind: data.paidAbsenceKind ?? record.paidAbsenceKind,
            leaveType: data.leaveType ?? record.leaveType,
            medicalCode: data.medicalCode ?? record.medicalCode,
            sicknessUnjustified: data.sicknessUnjustified ?? record.sicknessUnjustified,
          },
        };
      });
      setMessage("Ore aggiornate.");
      void loadRecords(false);
    } catch {
      setSavingKey("");
      setMessage("Salvataggio non confermato. Aggiorna il registro per verificare.");
    }
  }

  const handleCheckboxChange = async (day: Date, key: "paidBreak" | "manualOverride", checked: boolean) => {
    const recordKey = `${selectedWorkerId}-${dateKey(day)}`;
    const rec = records[recordKey] ?? emptyRecord();
    const updatedPaidBreak = key === "paidBreak" ? checked : rec.paidBreak;
    const updatedManualOverride = key === "manualOverride" ? checked : rec.manualOverride;

    let updatedHours = rec.hours;
    if (!updatedManualOverride) {
      updatedHours = updatedPaidBreak ? rec.grossHours : rec.netHours;
    }

    const updatedRec = {
      ...rec,
      [key]: checked,
      hours: updatedHours,
    };

    setRecords((current) => ({
      ...current,
      [recordKey]: updatedRec,
    }));

    await saveDay(day, updatedRec);
  };

  const lastFocusValue = useRef<string | number | null>(null);
  const saveTimeoutRef = useRef<Record<string, NodeJS.Timeout>>({});
  const recordsRef = useRef(records);
  const focusedInputRef = useRef<{ recordKey: string; field: "hours" | "note" } | null>(null);

  useEffect(() => {
    recordsRef.current = records;
  }, [records]);

  useEffect(() => {
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      Object.values(saveTimeoutRef.current).forEach(clearTimeout);
    };
  }, []);

  const handleInputFocus = (value: string | number) => {
    lastFocusValue.current = value;
  };

  const handleInputBlur = async (day: Date, key: "hours" | "note", value: string) => {
    const recordKey = `${selectedWorkerId}-${dateKey(day)}`;

    if (saveTimeoutRef.current[recordKey]) {
      clearTimeout(saveTimeoutRef.current[recordKey]);
      delete saveTimeoutRef.current[recordKey];
    }

    const rec = records[recordKey] ?? emptyRecord();
    const updatedValue = key === "hours" ? (value === "" ? 0 : Number(value)) : value;

    if (lastFocusValue.current === updatedValue) return;

    const updatedRec = {
      ...rec,
      [key]: updatedValue,
      manualOverride: key === "hours" ? true : rec.manualOverride,
    };

    await saveDay(day, updatedRec);
  };

  async function exportPdf(pdfWorkers: Worker[], filename: string) {
    setExporting(true);
    setMessage("");
    try {
      const { default: jsPDF } = await import("jspdf");
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 20;
      const rowHeight = 7.5;
      const tableWidth = pageWidth - margin * 2; // 170mm
      const col1Width = 50;
      const col2Width = 45;
      const col3Width = 75;

      function drawHeader(worker: Worker, workerTotal: number) {
        pdf.setTextColor(31, 31, 31);
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(13);
        pdf.text(`Collaboratore: ${worker.name.toUpperCase()}`, margin, 18);

        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(9.5);
        pdf.setTextColor(80, 80, 80);
        pdf.text(`Mese: ${monthNames[month]} ${year}    |    Salone: ${worker.location}`, margin, 24);

        pdf.text(`Totale ore riconosciute:`, margin, 30);
        pdf.setFont("helvetica", "bold");
        pdf.setTextColor(219, 39, 119); // pink color
        const totalStr = workerTotal % 1 === 0 ? workerTotal.toString() : workerTotal.toFixed(2).replace(".", ",");
        pdf.text(`${totalStr} h`, margin + 50, 30);

        pdf.setTextColor(31, 31, 31);
        pdf.setFont("helvetica", "normal");
      }

      function drawTableHead(y: number) {
        pdf.setFillColor(255, 214, 234); // soft pastel pink
        pdf.rect(margin, y, tableWidth, 8.5, "F");
        pdf.setDrawColor(219, 180, 199); // borders pink tone
        pdf.rect(margin, y, tableWidth, 8.5);

        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(9);
        pdf.setTextColor(31, 31, 31);

        pdf.text("Giorno", margin + 4, y + 5.5);
        pdf.text("Ore riconosciute", margin + col1Width + 4, y + 5.5);
        pdf.text("Note", margin + col1Width + col2Width + 4, y + 5.5);
      }

      pdfWorkers.forEach((worker, workerIndex) => {
        if (workerIndex > 0) pdf.addPage();
        const workerTotal = days.reduce((total, day) => total + (Number(records[`${worker.id}-${dateKey(day)}`]?.hours) || 0), 0);
        drawHeader(worker, workerTotal);

        const tableTop = 38;
        let y = tableTop;
        drawTableHead(y);
        y += 8.5;

        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(8.5);

        days.forEach((day) => {
          const record = records[`${worker.id}-${dateKey(day)}`] ?? emptyRecord();
          const dayOfWeek = day.getUTCDay();

          let fillR = 255;
          let fillG = 255;
          let fillB = 255;

          if (dayOfWeek === 6) {
            // Saturday: soft amber pastel
            fillR = 254;
            fillG = 243;
            fillB = 199;
          } else if (dayOfWeek === 0) {
            // Sunday: soft rose pastel
            fillR = 255;
            fillG = 228;
            fillB = 230;
          }

          pdf.setFillColor(fillR, fillG, fillB);
          pdf.rect(margin, y, tableWidth, rowHeight, "F");

          pdf.setDrawColor(220, 220, 220);
          pdf.line(margin, y + rowHeight, margin + tableWidth, y + rowHeight);

          pdf.setTextColor(31, 31, 31);
          pdf.setFont("helvetica", "normal");

          // Col 1: Date formatted as DD/MM/YYYY
          const dateStr = new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" }).format(day);
          pdf.text(dateStr, margin + 4, y + 5);

          // Col 2: ore riconosciute, incluse le assenze retribuite.
          const hoursVal = Number(record.hours) || 0;
          const hoursStr = hoursVal % 1 === 0 ? hoursVal.toString() : hoursVal.toFixed(2).replace(".", ",");
          pdf.text(hoursStr, margin + col1Width + 4, y + 5);

          // Col 3: Note (uppercase)
          const noteStr = (record.note || "").toUpperCase();
          pdf.text(noteStr, margin + col1Width + col2Width + 4, y + 5);

          y += rowHeight;
        });

        // Draw vertical table separator lines
        const totalTableHeight = 8.5 + days.length * rowHeight;
        pdf.setDrawColor(200, 200, 200);
        pdf.line(margin, tableTop, margin, tableTop + totalTableHeight);
        pdf.line(margin + tableWidth, tableTop, margin + tableWidth, tableTop + totalTableHeight);
        pdf.line(margin + col1Width, tableTop, margin + col1Width, tableTop + totalTableHeight);
        pdf.line(margin + col1Width + col2Width, tableTop, margin + col1Width + col2Width, tableTop + totalTableHeight);
      });

      pdf.save(filename);
    } finally {
      setExporting(false);
    }
  }

  async function exportAllPdf() {
    const scope = (locationFilter === "Tutti i saloni" ? visibleWorkers : visibleWorkers.filter((worker) => worker.location === locationFilter))
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, "it"));
    await exportPdf(scope, `Ore-staff-${locationFilter.replaceAll(" ", "-")}-${monthNames[month]}-${year}.pdf`);
  }

  async function exportSelectedPdf() {
    if (!selectedWorker) return;
    const filenameName = selectedWorker.name.replaceAll(" ", "-");
    await exportPdf([selectedWorker], `Ore-${filenameName}-${monthNames[month]}-${year}.pdf`);
  }

  function moveMonth(delta: number) {
    const next = new Date(year, month + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
    setMessage("");
  }

  const unavailable = loadingRecords || loadError;
  const disabled = unavailable || exporting || !!savingKey;
  const summary = [
    ["Riconosciute", stats.worked, Clock],
    ["Dovute", stats.due, CalendarCheck],
    ["Mancanti", stats.missing, ShieldAlert],
    ["Straordinari", stats.overtime, Award],
  ] as const;

  function renderDay(day: Date) {
    const recordKey = selectedWorkerId+"-"+dateKey(day);
    const record = records[recordKey] ?? emptyRecord();
    const label = getAbsenceLabel(record);
    const name = day.toLocaleDateString("it-IT", {weekday:"short",day:"numeric",month:"short",timeZone:"UTC"});
    function inputProps(field: "hours" | "note") {
      return {
        value: record[field] ?? "",
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => updateLocal(day, field, event.target.value),
        onFocus: (event: React.FocusEvent<HTMLInputElement>) => {
          handleInputFocus(event.target.value);
          focusedInputRef.current = {recordKey,field};
        },
        onBlur: (event: React.FocusEvent<HTMLInputElement>) => {
          void handleInputBlur(day, field, event.target.value);
          focusedInputRef.current = null;
        },
        onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }
      };
    }
    return <article className={ui.day} key={recordKey}>
      <div className={ui.date}><b>{name}</b>
        {label !== "-" && <small>{label}</small>}
        {savingKey===recordKey && <small>Salvataggio…</small>}
      </div>
      <span><small>Pianificato</small>{record.plannedStart || record.plannedEnd ? (record.plannedStart || "—")+" – "+(record.plannedEnd || "—") : "—"}</span>
      <span><small>Timbrature</small>{record.firstEntry || record.lastExit ? (record.firstEntry || "—")+" – "+(record.lastExit || "—") : "—"}</span>
      <div className={ui.switches}>
        <label><input type="checkbox" checked={record.paidBreak} onChange={e=>void handleCheckboxChange(day,"paidBreak",e.target.checked)}/>Pausa pagata {record.breakHours ? "· "+hours(record.breakHours) : ""}</label>
        <label><input type="checkbox" checked={record.manualOverride} onChange={e=>void handleCheckboxChange(day,"manualOverride",e.target.checked)}/>Correzione manuale</label>
      </div>
      <label className={ui.amount}><small>Riconosciute</small>
        <input aria-label={"Ore riconosciute "+name} type="number" step="0.01" min="0" max="24" placeholder="—" {...inputProps("hours")}/>
        <span>di {hours(record.scheduledHours)}</span>
      </label>
      <input aria-label={"Nota "+name} placeholder="Nota" {...inputProps("note")}/>
    </article>
  }

  return <section className={team.page}>
    <div className={team.top}>
      <h1>Ore staff</h1>
      <div className={ui.month}>
        <button aria-label="Mese precedente" onClick={()=>moveMonth(-1)}><ChevronLeft/></button>
        <CalendarDays/>
        <select aria-label="Mese" value={month} onChange={e=>{setMonth(Number(e.target.value));setMessage("")}}>
          {monthNames.map((name,i)=><option key={name} value={i}>{name}</option>)}
        </select>
        <select aria-label="Anno" value={year} onChange={e=>{setYear(Number(e.target.value));setMessage("")}}>
          {Array.from({length:21},(_,i)=>year+i-10).map(y=><option key={y}>{y}</option>)}
        </select>
        <button aria-label="Mese successivo" onClick={()=>moveMonth(1)}><ChevronRight/></button>
      </div>
      <div className={team.actions}>
        <button aria-label="Aggiorna" disabled={loadingRecords} onClick={()=>{setMessage("");void loadRecords()}}><RefreshCw/></button>
        <button className={team.primary} onClick={exportAllPdf} disabled={disabled || !visibleWorkers.length}><Download/>{exporting?"Preparazione…":locationFilter==="Tutti i saloni"?"PDF tutte le sedi":"PDF sede"}</button>
      </div>
    </div>
    <div className={ui.layout}>
      <aside className={ui.side}>
        <h2>Dipendenti <span>{filteredWorkers.length}</span></h2>
        <label><Search/><input type="search" aria-label="Cerca dipendente" placeholder="Nome o email" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <label><MapPin/><select aria-label="Sede" value={locationFilter} onChange={e=>setLocationFilter(e.target.value)}>
          {locationOptions.map(site=><option key={site}>{site}</option>)}
        </select></label>
        <div className={ui.people}>
          {filteredWorkers.map(worker=><button key={worker.id} className={shared.person} aria-pressed={worker.id===selectedWorkerId} onClick={()=>{setSelectedWorkerId(worker.id);setMessage("")}}>
            <Avatar worker={worker}/><span>{worker.name}<small>{worker.location}{worker.active?"":" · Archivio"}</small></span>
          </button>)}
          {!filteredWorkers.length && <p>Nessun risultato</p>}
        </div>
      </aside>
      <div className={ui.report}>
        {message && <p className={shared.notice} role="status">{message}</p>}
        {loadingRecords ? <p role="status">Caricamento ore…</p> : loadError ? <button className={team.primary} onClick={()=>{setMessage("");void loadRecords()}}>Riprova</button> :
          !selectedWorker || !filteredWorkers.length ? <p>Seleziona un dipendente oppure modifica i filtri.</p> : <>
          <div className={ui.identity}>
            <Avatar worker={selectedWorker}/>
            <div><h2>{selectedWorker.name}</h2><p>{selectedWorker.location} · {monthNames[month]} {year}</p></div>
            <button disabled={disabled} onClick={exportSelectedPdf}><Download/>PDF individuale</button>
          </div>
          <div className={team.pulse+" "+ui.stats}>
            <svg className={team.waves} viewBox="0 0 1100 126" preserveAspectRatio="none" aria-hidden="true">
              {Array.from({length:34},(_,i)=><path key={i} d={`M-12 ${110+i} C250 ${-60+i*7} 320 ${252-i*3} 590 ${84+i*4} S910 ${184-i*5} 1120 ${-26+i*4}`} stroke="#ffd0e7" opacity=".21" fill="none" strokeWidth=".7"/>)}
            </svg>
            {summary.map(([label,value,Icon])=><div key={label}><span><Icon/>{label}</span><strong>{hours(value)}</strong></div>)}
          </div>
          <div className={ui.split}>Ore lavorate <b>{hours(stats.actualWorked)}</b><span/>Assenze retribuite <b>{hours(stats.paidAbsence)}</b></div>
          <div className={ui.toolbar}>
            <h2>Registro mensile</h2>
            <div className={shared.views}>
              <button aria-pressed={cards} onClick={()=>setCards(true)}><LayoutGrid/>Schede</button>
              <button aria-pressed={!cards} onClick={()=>setCards(false)}><List/>Elenco</button>
            </div>
          </div>
          <p className={ui.hint}>Le modifiche si salvano automaticamente.</p>
          <div className={cards?ui.cards:ui.list}>
            {weeks.map((week,i)=>{
              const totals=getWeekTotals(week);
              return <section key={dateKey(week[0])}>
                <div className={ui.week}>
                  <b>Settimana {i+1} · {week[0].getUTCDate()}–{week[week.length-1].getUTCDate()} {monthNames[month].slice(0,3).toLowerCase()}</b>
                  <span>{hours(totals.worked)} riconosciute su {hours(totals.due)}</span>
                </div>
                <div className={ui.grid}>
                  <div className={ui.columns}><span>Giorno</span><span>Pianificato</span><span>Timbrature</span><span>Opzioni</span><span>Ore / dovute</span><span>Note</span></div>
                  {week.map(renderDay)}
                </div>
              </section>
            })}
          </div>
        </>}
      </div>
    </div>
  </section>;
}
