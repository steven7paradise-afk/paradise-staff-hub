"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock, Palmtree, List, BarChart3, Plus, Search, X } from "lucide-react";
import { Avatar, Modal } from "./leave-ui";
import { leaveWeeks } from "@/lib/leave-calendar";
import dashboard from "./management-dashboard.module.css";
import styles from "./malattie.module.css";
import ui from "./request-manager.module.css";
import { daysInPeriod } from "@/lib/sickness-period";
import type { Role } from "@/lib/roles";

type RequestRecord = {
  id: string;
  employee: string;
  employeeId:string;
  photo:string|null;
  type: "FERIE" | "PERMESSO" | "RIPOSO" | "MALATTIA" | "ALTRO";
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  reason: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "FLAGGED";
  adminNote: string | null;
  employeeResponse: string | null;
  employeeViewedAt: string | null;
  employeeAcknowledgedAt: string | null;
  medicalCode: string | null;
  sicknessUnjustified: boolean;
  createdAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
};

type WorkerOption = { id: string; name: string; location: string | null };
type ActiveRequestFilter = "JUSTIFY" | "LATE" | RequestRecord["type"];
type AutomaticAbsenceResolution = "LATE" | "SICKNESS" | "UNJUSTIFIED";

const typeLabels = { FERIE: "Ferie", PERMESSO: "Permesso", RIPOSO: "Riposo", MALATTIA: "Malattia", ALTRO: "Altro" };
const statusLabels = { PENDING: "In attesa", APPROVED: "Approvata", REJECTED: "Rifiutata", FLAGGED: "Segnalata" };

function isAutomaticLateRequest(request: RequestRecord) {
  return request.reason?.startsWith("RITARDO AUTOMATICO — ") ?? false;
}

function isAutomaticMissingClockRequest(request: RequestRecord) {
  return isAutomaticLateRequest(request) && /nessuna timbratura/i.test(request.reason || "");
}

function requestTypeLabel(request: RequestRecord) {
  return isAutomaticLateRequest(request) ? "Ritardo" : typeLabels[request.type];
}

function requestStatusLabel(request: RequestRecord) {
  if (!isAutomaticLateRequest(request)) return statusLabels[request.status];
  if (request.status === "APPROVED") return "Gestito dall’amministrazione";
  return "Da gestire";
}

function needsSicknessJustification(request: RequestRecord) {
  return request.type === "MALATTIA" && !request.medicalCode;
}

function isDeletedSicknessRequest(request: RequestRecord) {
  return request.adminNote?.includes("[ELIMINATA_DA_MALATTIE]") ?? false;
}

function needsEmployeeAcknowledgement(request: RequestRecord) {
  return isAutomaticLateRequest(request) && !request.employeeAcknowledgedAt;
}

function requestFilterForRecord(request: RequestRecord): ActiveRequestFilter {
  if (needsSicknessJustification(request)) return "JUSTIFY";
  if (isAutomaticLateRequest(request)) return "LATE";
  return request.type;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "Non registrata";
  return new Intl.DateTimeFormat("it-IT", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

const months = Array.from({length:12},(_,i)=>new Date(2026,i,1).toLocaleString("it-IT",{month:"long"}));
const filters = {ALL:"Tutte",PENDING:"In attesa",APPROVED:"Approvate",REJECTED:"Rifiutate",FLAGGED:"Segnalate"};
type Category = ActiveRequestFilter | "ALL" | "LEAVE";

function period(row:RequestRecord){
  return formatDate(row.startDate)+(row.startDate===row.endDate?"":" – "+formatDate(row.endDate));
}

export function RequestManager({ initialRequests, role, workers }: { initialRequests: RequestRecord[]; role: Role; workers: WorkerOption[] }) {
  const [requests, setRequests] = useState(initialRequests);
  const [openForm, setOpenForm] = useState(false);
  const today = new Date();
  const todayValue = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const [form, setForm] = useState({ userId: "", type: "FERIE", startDate: todayValue, endDate: todayValue, startTime: "", endTime: "", reason: "", approveNow: false, medicalCode: "" });
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [medicalDrafts, setMedicalDrafts] = useState<Record<string, string>>({});
  const [decisionDrafts, setDecisionDrafts] = useState<Record<string, string>>({});
  const [activeFilter,setActiveFilter] = useState<Category>("LEAVE");
  const [selectedRequestId,setSelectedRequestId] = useState<string|null>(null);
  const [year,setYear] = useState(today.getFullYear());
  const [month,setMonth] = useState<number|undefined>(today.getMonth());
  const [view,setView]=useState<"calendar"|"list"|"annual">("calendar");
  const [day,setDay]=useState("");
  const [side,setSide]=useState<"pending"|"approved"|"all">("pending");
  function navigate(y:number,m:number){
    const date=new Date(y,m,1);
    setYear(date.getFullYear());setMonth(date.getMonth());setDay("");setLimit(30);
  }
  const [worker,setWorker] = useState("");
  const [query,setQuery] = useState("");
  const [status,setStatus] = useState<keyof typeof filters>("ALL");
  const [edit,setEdit] = useState<{start:string;end:string}|null>(null);
  const [limit,setLimit] = useState(30);
  const employeeView = role === "DIPENDENTE" || role === "RESPONSABILE";
  const canApprove = role === "ZERO" || role === "SUPER_ADMIN" || role === "ADMIN";
  const canCreateForWorkers = role === "ZERO" || role === "SUPER_ADMIN" || role === "ADMIN";
  const orderedRequests = requests
    .filter((request) => !isDeletedSicknessRequest(request))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const selectedRequest = orderedRequests.find(r=>r.id===selectedRequestId);
  function showPeriod(date:string){
    setYear(Number(date.slice(0,4)));
    setMonth(date.length>4?Number(date.slice(5,7))-1:undefined);setDay("");setStatus("ALL");setQuery("");setWorker("");setLimit(30);
  }
  useEffect(()=>{
    const id = new URLSearchParams(location.search).get("request");
    const target = initialRequests.find(r=>r.id===id&&!isDeletedSicknessRequest(r));
    if(target){
      showPeriod(target.startDate);
      setActiveFilter(requestFilterForRecord(target));
      setSelectedRequestId(target.id);
    }
  },[initialRequests]);
  const annual = orderedRequests.filter(r=>{
    const kind = requestFilterForRecord(r);
    const matches = activeFilter==="ALL" || (activeFilter==="LEAVE" ? kind==="FERIE"||kind==="PERMESSO" : kind===activeFilter);
    return matches && (!worker||worker===r.employeeId) && daysInPeriod(r.startDate,r.endDate,year)>0 &&
      [r.employee,requestTypeLabel(r),r.reason].some(v=>v?.toLowerCase().includes(query.trim().toLowerCase()));
  });
  const series = months.map((_,i)=>annual.filter(r=>daysInPeriod(r.startDate,r.endDate,year,i)>0).length);
  const peak=Math.max(1,...series);
  const current=annual.filter(r=>daysInPeriod(r.startDate,r.endDate,year,month)>0);
  const count=(key:keyof typeof filters)=>key==="ALL"?current.length:current.filter(r=>r.status===key).length;
  const rows=current.filter(r=>status==="ALL"||r.status===status);
  const calendarMonth=month??today.getMonth();
  const monthName=months[calendarMonth];
  const weeks=leaveWeeks(year,calendarMonth,current);
  const agenda=current.filter(item=>day
    ? item.status!=="REJECTED"&&item.startDate.slice(0,10)<=day&&day<=item.endDate.slice(0,10)
    : side==="all"||(side==="pending"?item.status==="PENDING"||item.status==="FLAGGED":item.status==="APPROVED"));
  function openItem(item:RequestRecord){setMessage("");setSelectedRequestId(item.id)}
  function create(date?:string){
    const start=date||day||(year===today.getFullYear()&&(month===undefined||month===today.getMonth())?todayValue:new Date(Date.UTC(year,month??0,1)).toISOString().slice(0,10));
    setForm(f=>({...f,startDate:start,endDate:start,userId:worker||f.userId}));
    setMessage("");setOpenForm(true);
  }
  const byId = new Map(orderedRequests.map(r=>[r.employeeId,r.employee]));
  for(const w of workers) byId.set(w.id,w.name);
  const people=Array.from(byId).sort((a,b)=>a[1].localeCompare(b[1]));
  const close=()=>{if(saving)return;setEdit(null);setSelectedRequestId(null);setOpenForm(false);setMessage("")};
  const r=selectedRequest;
  const late=r&&isAutomaticLateRequest(r);
  const draft=r?decisionDrafts[r.id]||"":"";
  const canReply=r&&employeeView&&needsEmployeeAcknowledgement(r);

  async function saveDates(){
    if(!edit||!r||!canApprove)return;
    setSaving(r.id);setMessage("");
    try{
      const response=await fetch("/api/requests/"+encodeURIComponent(r.id)+"/dates",{
        method:"PATCH",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({startDate:edit.start,endDate:edit.end,previousStart:r.startDate,previousEnd:r.endDate})
      });
      const data=await response.json();
      if(!response.ok){setMessage(data.error||"Date non salvate.");return;}
      setRequests(list=>list.map(item=>item.id===r.id?{...item,startDate:data.startDate,endDate:data.endDate}:item));
      showPeriod(data.startDate);setEdit(null);
      setMessage(data.calendarSynced?"Date aggiornate.":"Date aggiornate. Google Calendar non sincronizzato.");
    }catch{setMessage("Verifica la connessione e riprova.")}
    finally{setSaving(null)}
  }

  useEffect(() => {
    if (!employeeView || !selectedRequest || !isAutomaticLateRequest(selectedRequest) || selectedRequest.employeeViewedAt) return;
    const viewedId=selectedRequest.id;
    let cancelled = false;

    async function registerView() {
      const response = await fetch(`/api/requests/${viewedId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markViewed: true }),
      });
      if (!response.ok || cancelled) return;
      const data = await response.json();
      setRequests((current) => current.map((request) => request.id === viewedId ? {
        ...request,
        employeeViewedAt: data.leaveRequest.employee_viewed_at,
      } : request));
    }

    void registerView().catch(()=>{if(!cancelled)setMessage("Presa visione non registrata. Riapri la richiesta.")});
    return () => { cancelled = true; };
  }, [employeeView, selectedRequest]);

  async function createRequest() {
    if (!form.startDate || !form.endDate) {
      setMessage("Scegli la data iniziale e finale.");
      return;
    }
    setSaving("create");
    const response = await fetch("/api/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        userId: canCreateForWorkers ? form.userId : undefined,
        medicalCode: form.type === "MALATTIA" ? form.medicalCode : undefined
      }),
    });
    const data = await response.json();
    setSaving(null);
    if (!response.ok) {
      setMessage(data.error ?? "Richiesta non salvata.");
      return;
    }
    const savedRequest = data.leaveRequest ?? data;
    const savedRecord: RequestRecord = {
      id: savedRequest.id,
      employee: savedRequest.user.name,
      employeeId:savedRequest.user_id,photo:savedRequest.user.photo_url??null,
      type: savedRequest.type,
      startDate: savedRequest.start_date,
      endDate: savedRequest.end_date,
      startTime: savedRequest.start_time,
      endTime: savedRequest.end_time,
      reason: savedRequest.reason,
      status: savedRequest.status,
      adminNote: savedRequest.admin_note,
      employeeResponse: savedRequest.employee_response ?? null,
      employeeViewedAt: savedRequest.employee_viewed_at ?? null,
      employeeAcknowledgedAt: savedRequest.employee_acknowledged_at ?? null,
      medicalCode: savedRequest.medical_code,
      sicknessUnjustified: savedRequest.sickness_unjustified,
      createdAt: savedRequest.created_at,
      approvedBy: savedRequest.approver?.name ?? null,
      approvedAt: savedRequest.approved_at ?? null,
    };
    setRequests((current) => [savedRecord, ...current]);
    showPeriod(savedRecord.startDate);
    setSelectedRequestId(savedRecord.id);
    setActiveFilter(requestFilterForRecord(savedRecord));
    setForm({ userId: "", type: "FERIE", startDate: todayValue, endDate: todayValue, startTime: "", endTime: "", reason: "", approveNow: false, medicalCode: "" });
    setOpenForm(false);
    if (savedRequest.status === "APPROVED") {
      if (data.calendarSync?.skipped) {
        setMessage(`Richiesta approvata e inserita nel planning. Calendar non sincronizzato: ${data.calendarSync.reason}`);
      } else {
        setMessage("Richiesta approvata, inserita nel planning e sincronizzata su Google Calendar.");
      }
      return;
    }
    setMessage("Richiesta inviata correttamente.");
  }

  async function changeStatus(id: string, status: "APPROVED" | "REJECTED" | "FLAGGED", lateAccountingMode?: "ACTUAL" | "PENALTY_30") {
    const selectedRequest = requests.find((request) => request.id === id);
    const automaticLate = selectedRequest ? isAutomaticLateRequest(selectedRequest) : false;
    const adminNote = decisionDrafts[id]?.trim() ?? "";
    if (status === "REJECTED" && !adminNote) {
      setMessage("Scrivi il motivo del rifiuto prima di salvare.");
      return;
    }
    setSaving(id);
    const response = await fetch(`/api/requests/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, adminNote: adminNote || null, lateAccountingMode }),
    });
    const data = await response.json();
    setSaving(null);
    if (!response.ok) {
      setMessage(data.error ?? "Operazione non salvata.");
      return;
    }
    setRequests((current) => current.map((request) => request.id === id ? {
      ...request,
      status: data.leaveRequest.status,
      adminNote: data.leaveRequest.admin_note,
      approvedBy: data.leaveRequest.approver?.name ?? null,
      approvedAt: data.leaveRequest.approved_at ?? null,
    } : request));
    setDecisionDrafts((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    if (automaticLate && status === "APPROVED") {
      const accountingMessage = lateAccountingMode === "ACTUAL"
        ? "Ore conteggiate dall’ora effettiva della timbratura."
        : "Mantenuta la prassi -30 minuti.";
      setMessage(`${adminNote ? "Presa visione confermata e comunicazione inviata al dipendente." : "Presa visione confermata."} ${accountingMessage}`);
      return;
    }
    if (status === "APPROVED" && data.calendarSync?.skipped) {
      setMessage(`Richiesta approvata e inserita nel planning. Calendar non sincronizzato: ${data.calendarSync.reason}`);
      return;
    }
    setMessage(status === "APPROVED" ? "Richiesta approvata, inserita nel planning e sincronizzata su Google Calendar." : "Stato richiesta aggiornato.");
  }

  async function updateSicknessJustification(id: string, payload: { medicalCode?: string | null; sicknessUnjustified?: boolean }) {
    setSaving(id);
    const response = await fetch(`/api/requests/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    setSaving(null);
    if (!response.ok) {
      setMessage(data.error ?? "Giustificazione malattia non salvata.");
      return;
    }
    setRequests((current) => current.map((request) => request.id === id ? {
      ...request,
      medicalCode: data.leaveRequest.medical_code,
      sicknessUnjustified: data.leaveRequest.sickness_unjustified,
    } : request));
    if (payload.medicalCode && activeFilter === "JUSTIFY") {
      setActiveFilter("MALATTIA");
      setSelectedRequestId(id);
    }
    setMessage(data.leaveRequest.medical_code ? "Protocollo malattia salvato. Assenza giustificata." : "Malattia contrassegnata come non giustificata.");
  }

  async function convertSicknessToUnjustified(id: string) {
    setSaving(id);
    const response = await fetch(`/api/requests/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ convertToUnjustified: true }),
    });
    const data = await response.json();
    setSaving(null);
    if (!response.ok) {
      setMessage(data.error ?? "Assenza non giustificata non salvata.");
      return;
    }
    setRequests((current) => current.map((request) => request.id === id ? {
      ...request,
      type: data.leaveRequest.type,
      reason: data.leaveRequest.reason,
      medicalCode: data.leaveRequest.medical_code,
      sicknessUnjustified: data.leaveRequest.sickness_unjustified,
    } : request));
    setActiveFilter("ALTRO");
    setSelectedRequestId(id);
    setMessage("Assenza registrata come non giustificata e spostata in Altro.");
  }

  async function resolveAutomaticAbsence(id: string, resolution: AutomaticAbsenceResolution) {
    const adminNote = decisionDrafts[id]?.trim() ?? "";
    setSaving(id);
    const response = await fetch(`/api/requests/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "APPROVED", absenceResolution: resolution, adminNote: adminNote || null }),
    });
    const data = await response.json();
    setSaving(null);
    if (!response.ok) {
      setMessage(data.error ?? "Assenza non salvata nel planning.");
      return;
    }
    setRequests((current) => current.map((request) => request.id === id ? {
      ...request,
      type: data.leaveRequest.type,
      reason: data.leaveRequest.reason,
      status: data.leaveRequest.status,
      adminNote: data.leaveRequest.admin_note,
      medicalCode: data.leaveRequest.medical_code,
      sicknessUnjustified: data.leaveRequest.sickness_unjustified,
      approvedBy: data.leaveRequest.approver?.name ?? null,
      approvedAt: data.leaveRequest.approved_at ?? null,
    } : request));
    setDecisionDrafts((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    setActiveFilter(resolution === "LATE" ? "LATE" : resolution === "SICKNESS" ? "JUSTIFY" : "ALTRO");
    setSelectedRequestId(id);
    setMessage(resolution === "LATE"
      ? "Ritardo confermato: planning invariato e timbratura mantenuta secondo la prassi -30 minuti."
      : resolution === "SICKNESS"
      ? "Assenza registrata come malattia e inserita nel planning."
      : "Assenza non giustificata inserita nel planning.");
  }

  async function acknowledgeLateRequest(id: string) {
    const employeeResponse = decisionDrafts[id]?.trim() ?? "";
    setSaving(id);
    const response = await fetch(`/api/requests/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ acknowledge: true, employeeResponse: employeeResponse || null }),
    });
    const data = await response.json();
    setSaving(null);
    if (!response.ok) {
      setMessage(data.error ?? "Presa visione non salvata.");
      return;
    }
    setRequests((current) => current.map((request) => request.id === id ? {
      ...request,
      employeeResponse: data.leaveRequest.employee_response,
      employeeViewedAt: data.leaveRequest.employee_viewed_at,
      employeeAcknowledgedAt: data.leaveRequest.employee_acknowledged_at,
    } : request));
    setDecisionDrafts((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    setMessage(employeeResponse ? "Presa visione e risposta inviate all’amministrazione." : "Presa visione confermata.");
  }

  async function run(action:()=>Promise<void>){
    if(saving)return;
    setMessage("");
    try{await action()}catch{setMessage("Operazione non confermata. Controlla la connessione e riprova.")}
    finally{setSaving(null)}
  }
  const feedback=message&&<p role="status">{message}</p>;
  return <div className={dashboard.dashboard+" "+styles.page+" "+ui.page}>
    <div className={styles.header}>
      <div className={dashboard.intro}><h1>Ferie e permessi</h1></div>
      <button className={dashboard.planning} onClick={()=>create()}><Plus/>Nuova richiesta</button>
    </div>
    <div className={ui.controls}>
      <div className={ui.switcher}>
        {([["calendar","Calendario",CalendarDays],["list","Registro",List],["annual","Anno",BarChart3]] as const).map(([v,label,Icon])=>
          <button key={v} aria-pressed={view===v} onClick={()=>{
            setView(v);setDay("");setStatus("ALL");
            if(v==="calendar"&&month===undefined)setMonth(today.getMonth());
          }}><Icon/>{label}</button>)}
      </div>
      <div className={ui.toolbar}>
        <label className={styles.search}><Search/><input aria-label="Cerca nelle richieste" type="search" placeholder={employeeView?"Cerca per tipo o nota":"Cerca per nome o nota"} value={query} onChange={e=>setQuery(e.target.value)}/></label>
        {!employeeView&&<select aria-label="Dipendente" value={worker} onChange={e=>setWorker(e.target.value)}>
          <option value="">Tutti i dipendenti</option>
          {people.map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select>}
        <select aria-label="Tipo di richiesta" value={activeFilter} onChange={e=>setActiveFilter(e.target.value as Category)}>
          <option value="LEAVE">Ferie e permessi</option><option value="ALL">Tutti i tipi</option>
          <option value="FERIE">Ferie</option><option value="PERMESSO">Permessi</option>
          <option value="RIPOSO">Riposi</option><option value="LATE">Ritardi</option>
          <option value="JUSTIFY">Da giustificare</option><option value="MALATTIA">Malattie certificate</option><option value="ALTRO">Altro</option>
        </select>
      </div>
    </div>
    <div className={view==="calendar"?ui.workspace:ui.stack}>
      <section className={ui.calendar}>
        <div className={ui.heading}>
          <div className={ui.month}>
            <button aria-label="Periodo precedente" onClick={()=>view==="annual"||month===undefined?setYear(year-1):navigate(year,month-1)}><ChevronLeft/></button>
            <h2>{view==="annual"||month===undefined?year:monthName+" "+year}</h2>
            <button aria-label="Periodo successivo" onClick={()=>view==="annual"||month===undefined?setYear(year+1):navigate(year,month+1)}><ChevronRight/></button>
          </div>
          <button className={ui.today} onClick={()=>{navigate(today.getFullYear(),today.getMonth());setView("calendar");setDay(todayValue)}}>Oggi</button>
        </div>
        {view==="calendar"&&<>
          <div className={ui.legend}><span>Ferie</span><span>Permessi</span><span>In attesa</span></div>
          <div className={ui.grid}>
            <div className={ui.weekdays}>{["Lun","Mar","Mer","Gio","Ven","Sab","Dom"].map(d=><span key={d}>{d}</span>)}</div>
            {weeks.map(({dates,blocks})=><div key={dates[0].key} className={ui.week}>
              {dates.map(({key,day:n,active},i)=><button key={key} className={ui.cell} style={{gridColumn:(i+1)+" / "+(i+2)}}
                disabled={!active} aria-current={key===todayValue?"date":undefined} aria-pressed={day===key}
                aria-label={formatDate(key)} onClick={()=>setDay(key===day?"":key)}>
                <span>{n}</span>
              </button>)}
              {blocks.map(({start,end,lane,event})=>
                <button key={event.id} className={ui.event} data-type={event.type} data-state={event.status}
                  style={{gridColumn:(start+1)+" / "+(end+2),gridRow:lane+2}}
                  title={event.employee+" · "+requestTypeLabel(event)+" · "+requestStatusLabel(event)}
                  aria-label={event.employee+" · "+requestTypeLabel(event)+" · "+period(event)+" · "+requestStatusLabel(event)}
                  onClick={()=>openItem(event)}>
                  <span>{employeeView?requestTypeLabel(event):event.employee.split(" ")[0]}{event.startTime?" · "+event.startTime:""}</span>
                  <b>{employeeView?requestTypeLabel(event)[0]:event.employee.split(" ").slice(0,2).map(n=>n[0]).join("")}</b>
                </button>)}

            </div>)}
          </div>
        </>}
        {view==="annual"&&(      <section className={styles.chart}>
        <div className={styles.line}><h2>Richieste per mese</h2>
          <button aria-pressed={month===undefined} onClick={()=>{setMonth(undefined);setView("list")}}>Tutto l’anno</button>
        </div>
        <div className={styles.bars}>{series.map((n,i)=>
          <button key={i} aria-label={months[i]+", "+n+(n===1?" richiesta":" richieste")} aria-pressed={month===i}
            onClick={()=>{navigate(year,i);setView("calendar")}}>
            <b>{n}</b><span style={{height:Math.max(3,78*n/peak)}}/>{months[i].slice(0,3)}
          </button>)}</div>
      </section>)}
        {view==="list"&&month!==undefined&&<button className={ui.today} onClick={()=>setMonth(undefined)}>Tutto l’anno</button>}
      </section>
      {view==="calendar"&&<section className={ui.agenda}>
        <div className={ui.agendaHead}>
          <div className={styles.line}><h2>{day?formatDate(day):side==="pending"?"In attesa":side==="approved"?"Approvate":"Tutte le richieste"}</h2>
          {day?<button aria-label="Torna al mese" onClick={()=>setDay("")}><X/></button>:<strong>{agenda.length}</strong>}</div>
          {day?<button className={ui.addDay} onClick={()=>create(day)}><Plus/>Nuova richiesta</button>:
          <div className={ui.sideTabs}>{([["pending","In attesa"],["approved","Approvate"],["all","Tutte"]] as const).map(([v,t])=>
            <button key={v} aria-pressed={side===v} onClick={()=>setSide(v)}>{t}</button>)}</div>}
        </div>
        <div className={ui.feed}>
          {!agenda.length&&<p className={styles.empty}>{day?"Nessuna assenza per questo giorno.":"Nessuna richiesta in questa vista."}</p>}
          {agenda.map(item=><button key={item.id} onClick={()=>openItem(item)}>
            <Avatar name={item.employee} url={item.photo}/>
            <span><b>{item.employee}</b><small>{requestTypeLabel(item)} · {period(item)}</small>
              {item.startTime&&<small>{item.startTime} – {item.endTime}</small>}
              {(day||side==="all"||item.status==="FLAGGED")&&<small>{requestStatusLabel(item)}</small>}
            </span><ChevronRight/>
          </button>)}
        </div>
        <button className={ui.all} onClick={()=>{setStatus("ALL");setView("list")}}>Apri registro · {current.length}<ChevronRight/></button>
      </section>}
    </div>
    {view!=="calendar"&&<section className={styles.register}>
      <div className={styles.filters}>
        {(Object.keys(filters) as Array<keyof typeof filters>).map(k=>
          <button key={k} aria-pressed={k===status} onClick={()=>setStatus(k)}>{filters[k]} · {count(k)}</button>)}
        {(worker||query||month!==undefined||activeFilter!=="LEAVE"||status!=="ALL")&&
          <button onClick={()=>{setActiveFilter("LEAVE");showPeriod(String(year))}}><X/>Azzera filtri</button>}
      </div>
      {!rows.length&&<p className={styles.empty}>Nessuna richiesta per i filtri selezionati.</p>}
      {rows.slice(0,limit).map(item=><button key={item.id} className={ui.row} onClick={()=>{setMessage("");setSelectedRequestId(item.id)}}>
        <span className={styles.person}><Avatar name={item.employee} url={item.photo}/>{item.employee}</span>
        <span className={ui.kind}>{item.type==="FERIE"?<Palmtree/>:<Clock/>}{requestTypeLabel(item)}</span>
        <span className={styles.date}>{period(item)}<small>{item.startTime?item.startTime+" – "+item.endTime:"Giornata intera"}</small></span>
        <span className={ui.badge} data-state={item.status}>{requestStatusLabel(item)}</span>
        <ChevronRight/>
      </button>)}
      {rows.length>limit&&<button className={ui.secondary} onClick={()=>setLimit(limit+30)}>Mostra altre richieste</button>}
    </section>}
    {openForm&&<Modal title="Nuova richiesta" close={close}>
      <form className={styles.create} onSubmit={e=>{e.preventDefault();run(createRequest)}}>
        {canCreateForWorkers&&<label>Dipendente<select required value={form.userId} onChange={e=>setForm({...form,userId:e.target.value})}>
          <option value="">Seleziona dipendente</option>
          {workers.map(w=><option key={w.id} value={w.id}>{w.name}{w.location?" · "+w.location:""}</option>)}
        </select></label>}
        <label>Tipo di richiesta<select value={form.type} onChange={e=>setForm({...form,type:e.target.value})}>
          {Object.entries(typeLabels).map(([v,label])=><option key={v} value={v}>{label}</option>)}
        </select></label>
        <div className={styles.dates}>
          <label>Dal<input required type="date" value={form.startDate} onChange={e=>setForm({...form,startDate:e.target.value,endDate:form.endDate<e.target.value?e.target.value:form.endDate})}/></label>
          <label>Al<input required type="date" min={form.startDate} value={form.endDate} onChange={e=>setForm({...form,endDate:e.target.value})}/></label>
        </div>
        <div className={styles.dates}>
          <label>Dalle<input type="time" required={!!form.endTime} value={form.startTime} onChange={e=>setForm({...form,startTime:e.target.value})}/></label>
          <label>Alle<input type="time" required={!!form.startTime} value={form.endTime} onChange={e=>setForm({...form,endTime:e.target.value})}/></label>
        </div>
        <small>Lascia gli orari vuoti per giornate intere.</small>
        {form.type==="MALATTIA"&&<label>Protocollo INPS<input value={form.medicalCode} onChange={e=>setForm({...form,medicalCode:e.target.value})}/><small>Senza protocollo resta un’assenza da giustificare.</small></label>}
        <label>Nota<textarea rows={2} placeholder="Facoltativa" value={form.reason} onChange={e=>setForm({...form,reason:e.target.value})}/></label>
        {canCreateForWorkers&&<label className={ui.check}><input type="checkbox" checked={form.approveNow} onChange={e=>setForm({...form,approveNow:e.target.checked})}/>Approva subito e aggiorna il planning</label>}
        {feedback}
        <button className={dashboard.planning} disabled={!!saving}>{saving?"Salvataggio…":form.approveNow?"Salva e approva":"Invia richiesta"}</button>
      </form>
    </Modal>}
    {r&&<Modal title={edit?"Modifica date":requestTypeLabel(r)} close={close}>
      <div className={styles.line}><span className={styles.person}><Avatar name={r.employee} url={r.photo}/>{r.employee}</span>
        <span className={ui.badge} data-state={r.status}>{requestStatusLabel(r)}</span>
      </div>
      <div className={ui.period}><b>{period(r)}</b>
        {r.startTime&&<small>{r.startTime} – {r.endTime}</small>}
        {canApprove&&!late&&!edit&&r.status!=="REJECTED"&&["FERIE","PERMESSO","MALATTIA"].includes(r.type)&&
          <button disabled={!!saving} onClick={()=>{setMessage("");setEdit({start:r.startDate.slice(0,10),end:r.endDate.slice(0,10)})}}><CalendarDays/>Modifica date</button>}
      </div>
      {edit?<form className={styles.create} onSubmit={e=>{e.preventDefault();saveDates()}}>
        <div className={styles.dates}>
          <label>Dal<input type="date" required value={edit.start} onChange={e=>setEdit({...edit,start:e.target.value})}/></label>
          <label>Al<input type="date" required min={edit.start} value={edit.end} onChange={e=>setEdit({...edit,end:e.target.value})}/></label>
        </div>
        {edit.start>edit.end&&<p role="alert">La data finale precede quella iniziale.</p>}
        {r.status==="APPROVED"&&<p>L’assenza sostituirà i turni dei giorni aggiunti. Verifica nel planning i giorni rimossi.</p>}
        <div className={ui.decisions}>
          <button type="button" className={ui.secondary} disabled={!!saving} onClick={()=>{setEdit(null);setMessage("")}}>Annulla</button>
          <button className={dashboard.planning} disabled={!!saving||edit.start>edit.end||(r.startDate.startsWith(edit.start)&&r.endDate.startsWith(edit.end))}>{saving?"Salvataggio…":"Salva date"}</button>
        </div>
      </form>:<>
        <div className={ui.info}>
          <small>Inviata il {formatDateTime(r.createdAt)}</small>
          <p>{r.reason||"Nessuna nota"}</p>
          {r.approvedBy&&<p>Approvata da {r.approvedBy} · {formatDateTime(r.approvedAt)}</p>}
          {r.adminNote&&<p>Amministrazione · {r.adminNote}</p>}
          {late&&<p>{r.employeeAcknowledgedAt?"Presa visione confermata il "+formatDateTime(r.employeeAcknowledgedAt):r.employeeViewedAt?"Vista il "+formatDateTime(r.employeeViewedAt):"In attesa di presa visione"}</p>}
          {r.employeeResponse&&<p>Risposta · {r.employeeResponse}</p>}
        </div>
        {r.type==="MALATTIA"&&(r.medicalCode?<p>Protocollo INPS · {r.medicalCode}</p>:
          <div className={styles.create}>
            <label>Protocollo INPS<input value={medicalDrafts[r.id]||""} onChange={e=>setMedicalDrafts({...medicalDrafts,[r.id]:e.target.value})}/></label>
            <button disabled={!!saving||!medicalDrafts[r.id]?.trim()} className={dashboard.planning} onClick={()=>run(()=>updateSicknessJustification(r.id,{medicalCode:medicalDrafts[r.id].trim()}))}>Salva protocollo</button>
            {canApprove&&<button disabled={!!saving} className={ui.secondary} onClick={()=>run(()=>convertSicknessToUnjustified(r.id))}>Segna non giustificata</button>}
          </div>)}
        {(canReply||(canApprove&&["PENDING","FLAGGED"].includes(r.status)))&&<div className={styles.create}>
          <label>{canReply?"Risposta facoltativa":"Nota per il dipendente"}<textarea rows={2} placeholder={late?"Scrivi un messaggio":"Obbligatoria in caso di rifiuto"} value={draft} onChange={e=>setDecisionDrafts({...decisionDrafts,[r.id]:e.target.value})}/></label>
          {canReply?<button disabled={!!saving} className={dashboard.planning} onClick={()=>run(()=>acknowledgeLateRequest(r.id))}>Conferma presa visione</button>
          :isAutomaticMissingClockRequest(r)?<>
            {([["LATE","Mantieni ritardo"],["SICKNESS","Registra malattia"],["UNJUSTIFIED","Assenza ingiustificata"]] as const).map(([v,label])=>
              <button key={v} disabled={!!saving} className={ui.secondary} onClick={()=>run(()=>resolveAutomaticAbsence(r.id,v))}>{label}</button>)}
          </>:late?<>
            <button className={dashboard.planning} disabled={!!saving} onClick={()=>run(()=>changeStatus(r.id,"APPROVED","ACTUAL"))}>Conta dall’ingresso effettivo</button>
            <button className={ui.secondary} disabled={!!saving} onClick={()=>run(()=>changeStatus(r.id,"APPROVED","PENALTY_30"))}>Applica la riduzione di 30 minuti</button>
          </>:<div className={ui.decisions}>
            <button className={ui.secondary} disabled={!!saving} onClick={()=>run(()=>changeStatus(r.id,"REJECTED"))}>Rifiuta</button>
            <button className={dashboard.planning} disabled={!!saving} onClick={()=>run(()=>changeStatus(r.id,"APPROVED"))}><Check/>Approva</button>
          </div>}
        </div>}
      </>}
      {feedback}
    </Modal>}
  </div>
}
