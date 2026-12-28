"use client";

import { useEffect, useState, useMemo, useLayoutEffect, useRef } from "react";
import { Pencil, Plus, Save, X, Clock, Coffee, UserCheck, FileEdit, Search, CalendarDays, LogOut, MapPin, Trash2, ChevronLeft, ChevronRight } from "lucide-react";
import { RefreshCw, LogIn, Undo2, LayoutGrid, List } from "lucide-react";
import team from "./team.module.css";
import ui from "./attendance.module.css";
import { deriveAttendanceState } from "@/lib/attendance-state";
import { Avatar } from "./staff-avatar";

type Worker = { id: string; name: string; location: string; photoUrl?: string | null };
type AttendanceLog = {
  id: string;
  userId: string;
  employee: string;
  location: string;
  device: string;
  type: import("@/lib/attendance-state").AttendanceActionType;
  timestamp: string;
  date?: string;
  time: string;
  note: string;
  photoUrl?: string | null;
};

type AttendanceDay = { today: string; logs: AttendanceLog[] };
const attendanceDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" });

type AttendanceGroup = {
  id: string;
  userId: string;
  employee: string;
  location: string;
  dateStr: string;
  entrata?: AttendanceLog;
  pausa?: AttendanceLog;
  rientro?: AttendanceLog;
  uscita?: AttendanceLog;
  lastLog?: AttendanceLog;
  allLogs: AttendanceLog[];
};

const typeLabels: Record<string, string> = {
  ENTRATA: "Entrata",
  PAUSA: "Pausa",
  RIENTRO: "Rientro",
  USCITA: "Uscita"
};

const events = [
  ["ENTRATA","entrata",LogIn], ["PAUSA","pausa",Coffee],
  ["RIENTRO","rientro",Undo2], ["USCITA","uscita",LogOut],
] as const;

function formatDay(date: string) {
  return new Date(date+"T12:00:00").toLocaleDateString("it-IT", {weekday:"long", day:"numeric", month:"long", year:"numeric"});
}

function Panel({title, subtitle, close, children, small=false}: {
  title:string; subtitle:string; close:()=>void; children:React.ReactNode; small?:boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const dialog = ref.current!;
    const previous = document.body.style.overflow;
    document.body.style.overflow="hidden";
    dialog.showModal();
    return ()=>{ dialog.close(); document.body.style.overflow=previous; };
  },[]);
  return <dialog ref={ref} aria-label={title} className={team.hire+" "+(small?ui.editor:"")}
    onKeyDown={e=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();close()}}}
    onCancel={e=>{e.preventDefault();close()}}>
    <div className={team.hireTitle}>
      <svg className={team.hireWaves} viewBox="0 0 550 120" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({length:25},(_,i)=><path key={i} d={`M0 ${100+i*2} C180 ${-100+i*9} 310 ${230-i*5} 560 ${12+i*3}`} stroke="#ffd0e7" opacity=".23" fill="none" strokeWidth=".7"/>)}
      </svg>
      {small?<Clock/>:<CalendarDays/>}<div><p>{subtitle}</p><h2>{title}</h2></div>
      <button aria-label="Chiudi" onClick={close}><X/></button>
    </div>
    {children}
  </dialog>
}

function inputTimestamp(timestamp = new Date().toISOString()) {
  const date = new Date(timestamp);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function visibleClockTime(log?: AttendanceLog) {
  if (!log) return "--";
  const actualMatch = log.note?.match(/Ora rilevata\s+(\d{2}:\d{2}:\d{2})/i);
  return actualMatch?.[1] ?? log.time;
}

export function AttendanceManager({ 
  workers, 
  initialDay,
  readOnly = false
}: { 
  workers: Worker[]; 
  initialDay: AttendanceDay;
  readOnly?: boolean;
}) {
  const [cards, setCards] = useState(true);
  useEffect(() => {
    try { setCards(localStorage.getItem("staff.attendance.view") !== "list"); }
    catch { /* Storage may be disabled. */ }
  }, []);
  function switchView(showCards: boolean) {
    setCards(showCards);
    try { localStorage.setItem("staff.attendance.view", showCards ? "cards" : "list"); }
    catch { /* Keep the choice for this session. */ }
  }
  const [day, setDay] = useState(initialDay);
  const lastRegisterResponse = useRef<string | undefined>(undefined);
  const [revision, setRevision] = useState(0);
  const [liveError, setLiveError] = useState(false);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState("ALL");
  const [filterLocation, setFilterLocation] = useState("ALL");
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => new Date().getMonth());
  const [calendarYear, setCalendarYear] = useState(() => new Date().getFullYear());

  function changeMonth(delta: number) {
    const next = new Date(calendarYear, calendarMonth + delta, 1);
    setCalendarYear(next.getFullYear());
    setCalendarMonth(next.getMonth());
    setMessage("");
  }

  const [draft, setDraft] = useState({
    userId: workers[0]?.id ?? "",
    type: "ENTRATA",
    timestamp: inputTimestamp(),
    note: "",
  });

  useEffect(() => {
    if (open || saving || deleting) return;
    const controller = new AbortController();
    let running = false;

    async function refresh() {
      if (running || document.hidden || controller.signal.aborted) return;
      running = true;
      try {
        const response = await fetch("/api/attendance/register", {
          cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        if (!response.ok) throw new Error("Attendance refresh failed");
        const body = await response.text();
        if (controller.signal.aborted) return;
        if (body !== lastRegisterResponse.current) {
          setDay(JSON.parse(body) as AttendanceDay);
          lastRegisterResponse.current = body;
        }
        setLiveError(false);
      } catch {
        if (!controller.signal.aborted) setLiveError(true);
      } finally {
        running = false;
      }
    }

    void refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [open, saving, deleting, revision]);

  const monthKey = `${calendarYear}-${String(calendarMonth + 1).padStart(2, "0")}`;
  const historyKey = selectedWorkerId ? `${selectedWorkerId}:${monthKey}:${revision}` : "";
  const [history, setHistory] = useState<{ key: string; logs: AttendanceLog[] | null }>();

  useEffect(() => {
    if (!selectedWorkerId) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ worker: selectedWorkerId, month: monthKey });
    async function loadMonth() {
      try {
        const response = await fetch(`/api/attendance/register?${query}`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        if (!response.ok) throw new Error("Attendance history failed");
        const { logs } = await response.json() as { logs: AttendanceLog[] };
        if (!controller.signal.aborted) setHistory({ key: historyKey, logs });
      } catch {
        if (!controller.signal.aborted) setHistory({ key: historyKey, logs: null });
      }
    }
    void loadMonth();
    return () => controller.abort();
  }, [selectedWorkerId, monthKey, historyKey]);

  const logs = useMemo(() => {
    if (!historyKey || history?.key !== historyKey || !history.logs) return day.logs;
    const yesterday = new Date(day.today);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const firstLiveDay = yesterday.toISOString().slice(0, 10);
    return [...history.logs.filter((log) => (log.date?.slice(0, 10) ?? "") < firstLiveDay), ...day.logs];
  }, [day, history, historyKey]);

  // Calculate statistics
  const stats = useMemo(() => {
    const todayStr = day.today;
    
    // Filter logs that belong to today
    const todayLogs = day.logs.filter(log => {
      const datePart = attendanceDate.format(new Date(log.timestamp));
      return datePart === todayStr;
    });

    // Group today's logs by worker and derive a strict state from the valid sequence.
    const logsByEmployee = new Map<string, AttendanceLog[]>();
    for (const log of todayLogs) {
      logsByEmployee.set(log.userId, [...(logsByEmployee.get(log.userId) ?? []), log]);
    }

    const active = new Set<string>(), paused = new Set<string>();
    for (const [id, entries] of logsByEmployee) {
      const {status} = deriveAttendanceState(entries);
      if (status==="IN") active.add(id);
      if (status==="BREAK") paused.add(id);
    }
    const manual = todayLogs.filter(log => /manuale|correzione/i.test(log.device));
    return [
      ["Timbrature", todayLogs.length, Clock, new Set(logsByEmployee.keys())],
      ["In turno", active.size, UserCheck, active],
      ["In pausa", paused.size, Coffee, paused],
      ["Manuali", manual.length, FileEdit, new Set(manual.map(log=>log.userId))]
    ] as const;
  }, [day]);

  // Compute break duration helper for groups
  const getBreakDurationForGroup = (group: { pausa?: AttendanceLog; rientro?: AttendanceLog }) => {
    if (!group.pausa || !group.rientro) return null;
    const pausaTime = new Date(group.pausa.timestamp).getTime();
    const rientroTime = new Date(group.rientro.timestamp).getTime();
    const durationMs = rientroTime - pausaTime;
    if (durationMs <= 0) return null;
    const mins = Math.round(durationMs / (1000 * 60));
    return `${mins} min`;
  };

  const peopleById = useMemo(() => {
    const people = new Map<string, Worker>();
    workers.forEach((worker) => people.set(worker.id, worker));
    logs.forEach((log) => {
      if (!people.has(log.userId)) {
        people.set(log.userId, { id: log.userId, name: log.employee, location: log.location, photoUrl: log.photoUrl });
      }
    });
    return people;
  }, [logs, workers]);

  // Group by the saved shift date, not by the civil date of the timestamp.
  // An exit after midnight can still belong to the shift started the day before.
  const groupedLogs = useMemo(() => {
    const groups: Record<string, AttendanceGroup> = {};

    const sortedLogs = [...logs].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    for (const log of sortedLogs) {
      const savedShiftDate = log.date ? new Date(log.date) : null;
      const datePart = savedShiftDate && !Number.isNaN(savedShiftDate.getTime())
        ? savedShiftDate.toISOString().slice(0, 10)
        : attendanceDate.format(new Date(log.timestamp));
      const groupKey = `${log.userId}-${datePart}`;
      const workerProfile = peopleById.get(log.userId);

      if (!groups[groupKey]) {
        groups[groupKey] = {
          id: groupKey,
          userId: log.userId,
          employee: workerProfile?.name ?? log.employee,
          location: workerProfile?.location ?? log.location,
          dateStr: datePart,
          allLogs: []
        };
      }

      groups[groupKey].allLogs.push(log);
    }

    const normalizedGroups = Object.values(groups).map((group) => {
      const state = deriveAttendanceState(group.allLogs);
      const lastBreak = state.breaks[state.breaks.length - 1];
      return {
        ...group,
        entrata: state.firstEntry as AttendanceLog | undefined,
        pausa: (lastBreak?.pausa ?? state.activePause) as AttendanceLog | undefined,
        rientro: lastBreak?.rientro as AttendanceLog | undefined,
        uscita: state.lastExit as AttendanceLog | undefined,
        lastLog: state.lastValidLog as AttendanceLog | undefined,
      };
    });

    return normalizedGroups.sort((a, b) => {
      const dateDiff = new Date(b.dateStr).getTime() - new Date(a.dateStr).getTime();
      if (dateDiff !== 0) return dateDiff;
      return a.employee.localeCompare(b.employee);
    });
  }, [logs, peopleById]);

  const todayKey = day.today;

  const todayRosterGroups = useMemo(() => {
    const byWorker = new Map<string, AttendanceGroup>();

    groupedLogs
      .filter((group) => group.dateStr === todayKey)
      .forEach((group) => byWorker.set(group.userId, group));

    workers.forEach((worker) => {
      if (!byWorker.has(worker.id)) {
        byWorker.set(worker.id, {
          id: `${worker.id}-${todayKey}`,
          userId: worker.id,
          employee: worker.name,
          location: worker.location,
          dateStr: todayKey,
          allLogs: [],
        });
      }
    });

    const statusWeight = (group: AttendanceGroup) => {
      if (group.lastLog?.type === "ENTRATA" || group.lastLog?.type === "RIENTRO") return 0;
      if (group.lastLog?.type === "PAUSA") return 1;
      if (group.lastLog?.type === "USCITA") return 2;
      return 3;
    };

    return Array.from(byWorker.values()).sort((a, b) => {
      const statusDiff = statusWeight(a) - statusWeight(b);
      if (statusDiff !== 0) return statusDiff;
      const locationDiff = a.location.localeCompare(b.location);
      if (locationDiff !== 0) return locationDiff;
      return a.employee.localeCompare(b.employee);
    });
  }, [groupedLogs, todayKey, workers]);

  const locations = useMemo(() => {
    return Array.from(new Set(
      todayRosterGroups
        .map((group) => group.location)
        .filter(Boolean)
    )).sort((a, b) => a.localeCompare(b));
  }, [todayRosterGroups]);

  const [metric,setMetric] = useState<number|null>(null);
  const filteredGroups = useMemo(() => {
    return todayRosterGroups.filter(group => {
      if(metric!==null && !stats[metric][3].has(group.userId)) return false;
      const matchesSearch = group.employee.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesLocation = filterLocation === "ALL" || group.location === filterLocation;
      const matchesType = (() => {
        if (filterType === "ALL") return true;
        if (filterType === "ENTRATA") return !!group.entrata;
        if (filterType === "PAUSA") return !!group.pausa;
        if (filterType === "RIENTRO") return !!group.rientro;
        if (filterType === "USCITA") return !!group.uscita;
        return true;
      })();
      return matchesSearch && matchesLocation && matchesType;
    });
  }, [todayRosterGroups, searchQuery, filterLocation, filterType, stats, metric]);

  const [selectedDate,setSelectedDate] = useState(day.today);
  const selectedWorker = selectedWorkerId ? peopleById.get(selectedWorkerId) : null;
  const selectedWorkerGroups = useMemo(() => {
    if (!selectedWorkerId) return [];
    return groupedLogs
      .filter((group) => group.userId === selectedWorkerId)
      .sort((a, b) => new Date(a.dateStr).getTime() - new Date(b.dateStr).getTime());
  }, [groupedLogs, selectedWorkerId]);

  const selectedMonth = useMemo(() => ({ year: calendarYear, month: calendarMonth }), [calendarYear, calendarMonth]);

  const selectedMonthDays = useMemo(() => {
    const first = new Date(selectedMonth.year, selectedMonth.month, 1);
    const days = new Date(selectedMonth.year, selectedMonth.month + 1, 0).getDate();
    const offset = (first.getDay() + 6) % 7;
    return [
      ...Array.from({ length: offset }, (_, index) => ({ key: `empty-${index}`, day: 0, dateStr: "" })),
      ...Array.from({ length: days }, (_, index) => {
        const day = index + 1;
        const date = new Date(selectedMonth.year, selectedMonth.month, day);
        return {
          key: date.toISOString(),
          day,
          dateStr: monthKey+"-"+String(day).padStart(2,"0"),
        };
      }),
    ];
  }, [selectedMonth,monthKey]);

  function createLogForGroup(type: string, userId: string, dateStr: string) {
    setEditingId(null);
    const targetDate = new Date(dateStr);
    const now = new Date();
    targetDate.setHours(now.getHours(), now.getMinutes(), 0, 0);
    
    setDraft({
      userId: userId,
      type: type,
      timestamp: inputTimestamp(targetDate.toISOString()),
      note: ""
    });
    setMessage("");
    setOpen(true);
  }

  function openWorkerMonthly(userId: string) {
    setSelectedWorkerId(userId);
    setSelectedDate(day.today);
    setCalendarMonth(Number(day.today.slice(5,7))-1);
    setCalendarYear(Number(day.today.slice(0,4)));
    setMessage("");
  }

  function createLog() {
    setEditingId(null);
    setDraft({ userId: workers[0]?.id ?? "", type: "ENTRATA", timestamp: inputTimestamp(), note: "" });
    setMessage("");
    setOpen(true);
  }

  function editLog(log: AttendanceLog) {
    setEditingId(log.id);
    setDraft({ userId: log.userId, type: log.type, timestamp: inputTimestamp(log.timestamp), note: log.note });
    setMessage("");
    setOpen(true);
  }

  async function save() {
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch(editingId ? `/api/attendance/manual/${editingId}` : "/api/attendance/manual", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, timestamp: new Date(draft.timestamp).toISOString() }),
      });
      const data = await response.json();
      if (!response.ok) {
        setMessage(data.error ?? "Timbratura non salvata.");
        return;
      }
      setMessage(editingId ? "Timbratura modificata correttamente." : "Timbratura aggiunta correttamente.");
      setOpen(false);
      setRevision((current) => current + 1);
    } catch {
      setMessage("Impossibile verificare il salvataggio. Controlla il registro prima di riprovare.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteCurrentLog() {
    if (!editingId) return;
    const confirmed = window.confirm("Vuoi eliminare definitivamente questa timbratura?");
    if (!confirmed) return;

    setDeleting(true);
    setMessage("");
    try {
      const response = await fetch(`/api/attendance/manual/${editingId}`, {
        method: "DELETE",
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setMessage(data.error ?? "Timbratura non eliminata.");
        return;
      }

      setMessage("Timbratura eliminata correttamente.");
      setOpen(false);
      setEditingId(null);
      setRevision((current) => current + 1);
    } catch {
      setMessage("Impossibile verificare l’eliminazione. Controlla il registro prima di riprovare.");
    } finally {
      setDeleting(false);
    }
  }

  const monthGroups = selectedWorkerGroups.filter(group=>group.dateStr.startsWith(monthKey));
  const date = selectedDate.startsWith(monthKey) ? selectedDate : monthGroups.at(-1)?.dateStr ?? monthKey+"-01";
  const entries = monthGroups.find(group=>group.dateStr===date)?.allLogs ?? [];
  const reset = ()=>{setMetric(null);setSearchQuery("");setFilterLocation("ALL");setFilterType("ALL")};
  const busy = saving || deleting;
  const cancel = ()=>{if(!busy){setOpen(false);setMessage("")}};
  const refresh = ()=>setRevision(n=>n+1);
  const notice = message && <p className={ui.notice} role="status">{message}</p>;

  return <section className={team.page}>
    <div className={team.top}>
      <div><h1>Timbrature</h1><p className={ui.today}><CalendarDays/>{formatDay(day.today)}</p></div>
      <div className={team.actions}>
        <button aria-label="Aggiorna registro" title="Aggiorna registro" onClick={refresh}><RefreshCw/></button>
        {!readOnly && <button className={team.primary} onClick={createLog} disabled={!workers.length}><Plus/>Nuova timbratura</button>}
      </div>
    </div>
    <div className={team.pulse} aria-label="Riepilogo di oggi">
      <svg className={team.waves} viewBox="0 0 1100 126" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({length:34},(_,i)=><path key={i} d={`M-12 ${110+i} C250 ${-60+i*7} 320 ${252-i*3} 590 ${84+i*4} S910 ${184-i*5} 1120 ${-26+i*4}`} stroke="#ffd0e7" opacity=".21" fill="none" strokeWidth=".7"/>)}
      </svg>
      {stats.map(([label,count,Icon],index)=><button key={label} aria-pressed={metric===index} onClick={()=>setMetric(metric===index?null:index)}>
        <Icon/><span>{label}</span><strong>{count}</strong>
      </button>)}
    </div>
    {liveError && <p role="alert" className={ui.notice}>Aggiornamento non riuscito. I dati potrebbero essere incompleti. <button onClick={refresh}>Riprova</button></p>}
    {!selectedWorker && !open && notice}
    <div className={ui.bar}>
      <h2>Registro di oggi <span>{filteredGroups.length}</span></h2>
      <div className={ui.views} role="group" aria-label="Visualizzazione">
        <button aria-pressed={cards} onClick={()=>switchView(true)}><LayoutGrid/>Schede</button>
        <button aria-pressed={!cards} onClick={()=>switchView(false)}><List/>Elenco</button>
      </div>
      <div className={ui.filters}>
        <label><Search/><input type="search" aria-label="Cerca dipendente" placeholder="Cerca dipendente" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)}/></label>
        <label><MapPin/><select aria-label="Sede" value={filterLocation} onChange={e=>setFilterLocation(e.target.value)}>
          <option value="ALL">Tutte le sedi</option>{locations.map(site=><option key={site}>{site}</option>)}
        </select></label>
        <label><Clock/><select aria-label="Tipo di timbratura" value={filterType} onChange={e=>setFilterType(e.target.value)}>
          <option value="ALL">Tutti i tipi</option>{events.map(([type])=><option key={type} value={type}>{typeLabels[type]}</option>)}
        </select></label>
      </div>
    </div>
    {(metric!==null||searchQuery||filterLocation!=="ALL"||filterType!=="ALL") && <button className={ui.reset} onClick={reset}><X/>Azzera filtri</button>}
    {!cards && <div className={ui.row+" "+ui.head}>
      <span>Dipendente</span><span>Stato</span>
      {events.map(([type,,Icon])=><span key={type}><Icon/>{typeLabels[type]}</span>)}
      <span>Durata pausa</span>
    </div>}
    {!filteredGroups.length && <p className={ui.notice}>Nessun dipendente trovato.</p>}
    <div className={cards ? ui.board : undefined}>
    {filteredGroups.map(group=>{
      const state=deriveAttendanceState(group.allLogs);
      const invalid=state.invalidLogs.length>0;
      const status=invalid?"Da controllare":state.status==="BREAK"?"In pausa":state.status==="IN"?"In turno":group.uscita?"Turno chiuso":"Nessun evento";
      const calendar=()=>openWorkerMonthly(group.userId);
      const present = state.status !== "OUT";
      return <article className={cards ? ui.card : ui.row} data-present={present} key={group.id}>
        <button className={ui.person} onClick={calendar} title="Apri calendario">
          <Avatar worker={peopleById.get(group.userId)!}/>
          <span>{group.employee}<small>{group.location}</small></span>
        </button>
        <span className={ui.badge} data-state={invalid?"warn":state.status}>{status}</span>
        {events.map(([type,key])=>{
          const log=group[key];
          return <button key={type} className={ui.time} disabled={readOnly&&!log}
            aria-label={typeLabels[type]+" · "+group.employee+" · "+(log?visibleClockTime(log):"Mancante")}
            onClick={()=>readOnly?calendar():log?editLog(log):createLogForGroup(type,group.userId,group.dateStr)}>
            <small>{typeLabels[type]}</small>{log?visibleClockTime(log):readOnly?"—":<Plus/>}
          </button>
        })}
        {(!cards || getBreakDurationForGroup(group)) && <span className={ui.duration}>{getBreakDurationForGroup(group)??"—"}</span>}
        {cards ? <div className={ui.shortcuts}>
          <button onClick={calendar} aria-label={"Calendario di "+group.employee}><CalendarDays/>Mensile</button>
          {!readOnly && present && <button onClick={()=>createLogForGroup("USCITA",group.userId,group.dateStr)}><LogOut/>Fine turno</button>}
        </div> :
        <button onClick={calendar} className={ui.arrow} aria-label={"Calendario di "+group.employee}><ChevronRight/></button>}
        {invalid && <p className={ui.warning}>Sequenza da controllare · {state.invalidLogs.map(log=>typeLabels[log.type]+" "+visibleClockTime(log)).join(", ")}</p>}
      </article>
    })}
    </div>
    {selectedWorker && <Panel title={selectedWorker.name} subtitle={selectedWorker.location} close={()=>setSelectedWorkerId(null)}>
      <div className={ui.history}>
        <section>
          <div className={ui.nav}>
            <button aria-label="Mese precedente" onClick={()=>changeMonth(-1)}><ChevronLeft/></button>
            <h3>{new Date(calendarYear,calendarMonth,1).toLocaleDateString("it-IT",{month:"long",year:"numeric"})}</h3>
            <button aria-label="Mese successivo" onClick={()=>changeMonth(1)}><ChevronRight/></button>
          </div>
          <div className={ui.calendar}>
            {["Lun","Mar","Mer","Gio","Ven","Sab","Dom"].map(d=><span key={d}>{d}</span>)}
            {selectedMonthDays.map(item=>item.day?<button key={item.key}
              data-mark={monthGroups.some(g=>g.dateStr===item.dateStr)}
              aria-pressed={date===item.dateStr} onClick={()=>{setSelectedDate(item.dateStr);setMessage("")}}>{item.day}</button>:<span key={item.key}/>)}
          </div>
          {history?.key===historyKey && history.logs && <div className={ui.totals}>
            {events.map(([type])=><span key={type}>{typeLabels[type]} <b>{monthGroups.reduce((n,g)=>n+g.allLogs.filter(l=>l.type===type).length,0)}</b></span>)}
          </div>}
        </section>
        <section>
          <h3>{formatDay(date)}</h3>
          {!open && notice}
          {history?.key!==historyKey?<p role="status">Caricamento…</p>:history.logs===null?
            <button className={ui.notice} onClick={refresh}>Registro non disponibile · Riprova</button>:<>
            {!entries.length && <p>Nessuna timbratura</p>}
            {entries.map(log=><div key={log.id} className={ui.event}>
              <div><b>{typeLabels[log.type]}</b><small>{log.device}</small></div>
              <strong>{visibleClockTime(log)}</strong>
              {!readOnly && <button aria-label={"Modifica "+typeLabels[log.type]} onClick={()=>editLog(log)}><Pencil/></button>}
              {log.note && <small>{log.note}</small>}
            </div>)}
            {!readOnly && <button className={team.primary} onClick={()=>createLogForGroup("ENTRATA",selectedWorker.id,date)}><Plus/>Aggiungi timbratura</button>}
          </>}
        </section>
      </div>
    </Panel>}
    {open && !readOnly && <Panel small title={editingId?"Modifica timbratura":"Nuova timbratura"} subtitle="Registro presenze" close={cancel}>
      <form onSubmit={e=>{e.preventDefault();if(!busy)void save()}}>
        <label>Dipendente<select required value={draft.userId} onChange={e=>setDraft({...draft,userId:e.target.value})}>
          {Array.from(peopleById.values()).filter(w=>w.id===draft.userId||workers.some(worker=>worker.id===w.id)).map(w=><option key={w.id} value={w.id}>{w.name} · {w.location}</option>)}
        </select></label>
        <div className={ui.types}>{events.map(([type,,Icon])=><button type="button" key={type} aria-pressed={draft.type===type} onClick={()=>setDraft({...draft,type})}><Icon/>{typeLabels[type]}</button>)}</div>
        <label>Data e ora<input required type="datetime-local" value={draft.timestamp} onChange={e=>setDraft({...draft,timestamp:e.target.value})}/></label>
        <label>Nota<textarea rows={2} placeholder="Aggiungi una nota" value={draft.note} onChange={e=>setDraft({...draft,note:e.target.value})}/></label>
        {notice}
        <div className={ui.footer}>
          {editingId && <button type="button" aria-label="Elimina timbratura" disabled={busy} onClick={deleteCurrentLog}><Trash2/></button>}
          <button type="button" onClick={cancel} disabled={busy}>Annulla</button>
          <button className={team.primary} disabled={busy}><Save/>{saving?"Salvataggio…":"Salva"}</button>
        </div>
      </form>
    </Panel>}
  </section>;
}
