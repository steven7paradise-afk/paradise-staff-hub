"use client";

import React, { useMemo, useState } from "react";
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, ExternalLink, Plus, Search, ShieldCheck, Trash2, X } from "lucide-react";
import { DashboardSilk } from "./dashboard-silk";
import dashboard from "./management-dashboard.module.css";
import styles from "./malattie.module.css";
import { resolveAuthenticatedPhotoUrl } from "@/lib/photo-url";
import { daysInPeriod } from "@/lib/sickness-period";
type SickRequest = {
  id: string;
  userId: string;
  employeeName: string;
  employeePhoto: string | null;
  employeeFiscalCode: string | null;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  reason: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "FLAGGED";
  medicalCode: string | null;
  sicknessUnjustified: boolean;
};

type WorkerOption = { id: string; name: string; photoUrl: string | null };
type WorkerReportView = "UNJUSTIFIED" | "JUSTIFIED" | "ALL";

function localDateValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function formatDate(dateStr: string) {
  return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(dateStr));
}

const months = Array.from({length:12}, (_,index) => new Date(2026,index,1).toLocaleString("it-IT",{month:"long"}));
const states = {PENDING:"In attesa", APPROVED:"Approvata", REJECTED:"Rifiutata", FLAGGED:"Segnalata"};

function Avatar({name,url}:{name:string;url:string|null}) {
  const [failed,setFailed] = useState(false);
  return url && !failed ? <img className={styles.avatar} alt="" src={resolveAuthenticatedPhotoUrl(url)} loading="lazy" onError={()=>setFailed(true)}/>
    : <span aria-hidden className={styles.avatar}>{name.split(" ").slice(0,2).map(n=>n[0]).join("").toUpperCase()}</span>
}

function Modal({title,close,children}:{title:string;close:()=>void;children:React.ReactNode}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(()=>{const dialog=ref.current!;dialog.showModal();return ()=>dialog.close()},[]);
  return <dialog ref={ref} className={styles.modal} aria-label={title} onCancel={close}>
    <div className={styles.line}><h2>{title}</h2><button aria-label="Chiudi" onClick={close}><X/></button></div>
    {children}
  </dialog>
}

function displayedReason(request: SickRequest) {
  if (!request.medicalCode && /registrata dall.amministrazione come malattia/i.test(request.reason || "")) {
    return "Assenza senza timbratura rilevata automaticamente.";
  }
  return request.reason || "Nessuna nota inserita.";
}

export function MalattieManager({
  initialRequests,
  workers,
  currentRole,
  year,
  prevYearUrl,
  nextYearUrl,
}: {
  initialRequests: SickRequest[];
  workers: WorkerOption[];
  currentRole: string;
  year: number;
  prevYearUrl: string;
  nextYearUrl: string;
}) {
  const [month, setMonth] = useState<number>();
  const [report,setReport] = useState(false);
  const [certificate,setCertificate] = useState<"all"|"with"|"without">("all");
  const [requests, setRequests] = useState(initialRequests);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedWorkerId, setSelectedWorkerId] = useState("");
  const [workerReportView, setWorkerReportView] = useState<WorkerReportView>("UNJUSTIFIED");
  const [savingId, setSavingId] = useState("");
  const [message, setMessage] = useState("");
  const [inpsVerifier, setInpsVerifier] = useState<{ employeeName: string; fiscalCode: string; protocolCode: string } | null>(null);
  const [copiedField, setCopiedField] = useState<"cf" | "protocol" | null>(null);
  const [editing,setEditing] = useState<{row:SickRequest;start:string;end:string}|null>(null);
  const [dateError,setDateError] = useState("");
  const [openCreate, setOpenCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ userId: workers[0]?.id || "", startDate: localDateValue(), endDate: localDateValue(), reason: "", medicalCode: "" });
  const canManage = ["ZERO", "SUPER_ADMIN", "ADMIN"].includes(currentRole);

  const annual = useMemo(() => {
    return requests.filter((req) => {
      if (searchQuery.trim()) {
        const query = searchQuery.trim().toLowerCase();
        const matchTitle = req.reason?.toLowerCase().includes(query) || req.medicalCode?.toLowerCase().includes(query);
        const matchUser = req.employeeName.toLowerCase().includes(query);
        if (!matchTitle && !matchUser) return false;
      }
      if (selectedWorkerId && req.userId !== selectedWorkerId) {
        return false;
      }
      return daysInPeriod(req.startDate,req.endDate,year)>0;
    });
  }, [requests, searchQuery, selectedWorkerId,year]);

  const series = useMemo(()=> months.map((_,i)=>annual.reduce((sum,r)=>sum+daysInPeriod(r.startDate,r.endDate,year,i),0)),[annual,year]);
  const peak = Math.max(1,...series);
  const filteredRequests = useMemo(()=>annual.filter(r=>daysInPeriod(r.startDate,r.endDate,year,month)>0),[annual,year,month]);
  const rows = filteredRequests.filter(r=>certificate==="all" || !!r.medicalCode===(certificate==="with"));

  // Statistics calculations based on filtered requests
  const stats = useMemo(() => {
    let totalDays = 0;
    let justifiedCount = 0;
    let unjustifiedCount = 0;

    filteredRequests.forEach((req) => {
      const days = daysInPeriod(req.startDate, req.endDate,year,month);
      totalDays += days;
      if (req.medicalCode) {
        justifiedCount += days;
      } else {
        unjustifiedCount += days;
      }
    });

    return { totalDays, justifiedCount, unjustifiedCount };
  }, [filteredRequests,year,month]);

  const workerStats = useMemo(() => {
    return workers.filter(w=>(!selectedWorkerId || w.id===selectedWorkerId) && (!searchQuery.trim() || w.name.toLowerCase().includes(searchQuery.trim().toLowerCase()) || filteredRequests.some(r=>r.userId===w.id))).map((worker) => {
      // Find all sick requests for this worker in the currently selected period (filteredRequests)
      const workerRequests = filteredRequests.filter((r) => r.userId === worker.id);
      const totalRequests = workerRequests.length;
      
      let totalDays = 0;
      let justifiedDays = 0;
      let unjustifiedDays = 0;
      
      workerRequests.forEach((req) => {
        const days = daysInPeriod(req.startDate, req.endDate,year,month);
        totalDays += days;
        if (req.medicalCode) {
          justifiedDays += days;
        } else {
          unjustifiedDays += days;
        }
      });

      // status: 'none' (no sick leave), 'justified' (has sick leave, all are justified), 'unjustified' (has sick leave, at least one unjustified)
      const status = totalDays === 0 
        ? "none" 
        : (unjustifiedDays === 0 ? "justified" : "unjustified");

      return {
        id: worker.id,
        name: worker.name,
        photoUrl: worker.photoUrl,
        days: totalDays,
        count: totalRequests,
        status,
        justifiedDays,
        unjustifiedDays
      };
    }).sort((a, b) => {
      // Sort: show unjustified first (red), then justified (green), then none (present) sorted by name
      if (a.status === "unjustified" && b.status !== "unjustified") return -1;
      if (a.status !== "unjustified" && b.status === "unjustified") return 1;
      if (a.status === "justified" && b.status === "none") return -1;
      if (a.status === "none" && b.status === "justified") return 1;
      return a.name.localeCompare(b.name);
    });
  }, [filteredRequests,workers,year,month,selectedWorkerId,searchQuery]);

  const workerReportCounts = useMemo(() => ({
    UNJUSTIFIED: workerStats.filter((worker) => worker.status === "unjustified").length,
    JUSTIFIED: workerStats.filter((worker) => worker.status === "justified").length,
    ALL: workerStats.length,
  }), [workerStats]);

  const visibleWorkerStats = useMemo(() => {
    if (workerReportView === "UNJUSTIFIED") {
      return workerStats.filter((worker) => worker.status === "unjustified");
    }
    if (workerReportView === "JUSTIFIED") {
      return workerStats.filter((worker) => worker.status === "justified");
    }
    return workerStats;
  }, [workerReportView, workerStats]);

  async function handleUpdateCode(id: string, code: string) {
    setSavingId(id);
    setMessage("");
    try {
      const res = await fetch(`/api/requests/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ medicalCode: code || null })
      });
      if (!res.ok) throw new Error("Errore durante l'aggiornamento.");
      const data = await res.json();
      setRequests((curr) => curr.map((r) => r.id === id ? { ...r, medicalCode: data.leaveRequest.medical_code, sicknessUnjustified: data.leaveRequest.sickness_unjustified } : r));
      setMessage(data.leaveRequest.medical_code ? "Certificato INPS salvato: l’assenza è ora registrata come malattia." : "Codice rimosso: la pratica resta registrata soltanto come assenza.");
    } catch (err) {
      alert("Impossibile salvare il codice certificato. Riprova.");
    } finally {
      setSavingId("");
    }
  }

  async function handleStatusChange(id: string, status: "PENDING" | "APPROVED" | "REJECTED" | "FLAGGED") {
    setSavingId(id);
    setMessage("");
    try {
      const res = await fetch(`/api/requests/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status })
      });
      if (!res.ok) throw new Error("Errore durante l'aggiornamento.");
      const data = await res.json();
      setRequests((curr) => curr.map((r) => r.id === id ? { ...r, status: data.leaveRequest.status } : r));
      setMessage("Stato della richiesta aggiornato con successo.");
    } catch (err) {
      alert("Impossibile aggiornare lo stato. Riprova.");
    } finally {
      setSavingId("");
    }
  }

  async function handleCreate() {
    if (!createForm.userId || !createForm.startDate || !createForm.endDate) {
      setMessage("Seleziona dipendente e periodo.");
      return;
    }
    setSavingId("create");
    setMessage("");
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...createForm, type: "MALATTIA", approveNow: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Impossibile aggiungere la pratica.");
      const saved = data.leaveRequest;
      setRequests((current) => [{
        id: saved.id,
        userId: saved.user_id,
        employeeName: saved.user.name,
        employeePhoto: saved.user.photo_url,
        employeeFiscalCode: saved.user.fiscal_code,
        startDate: saved.start_date,
        endDate: saved.end_date,
        startTime: saved.start_time,
        endTime: saved.end_time,
        reason: saved.reason,
        status: saved.status,
        medicalCode: saved.medical_code,
        sicknessUnjustified: saved.sickness_unjustified,
      }, ...current]);
      setOpenCreate(false);
      resetFilters();
      setCreateForm({ userId: workers[0]?.id || "", startDate: localDateValue(), endDate: localDateValue(), reason: "", medicalCode: "" });
      setMessage(saved.medical_code ? "Malattia aggiunta con certificato INPS." : "Assenza aggiunta. Diventerà malattia quando inserirai il certificato INPS.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Impossibile aggiungere la pratica.");
    } finally {
      setSavingId("");
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm("Eliminare questa pratica? Verrà rimossa anche dal planning e dal calendario.")) return;
    setSavingId(id);
    setMessage("");
    try {
      const res = await fetch(`/api/requests/${id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Impossibile eliminare la pratica.");
      setRequests((current) => current.filter((request) => request.id !== id));
      setMessage("Pratica eliminata.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Impossibile eliminare la pratica.");
    } finally {
      setSavingId("");
    }
  }

  async function saveDates(){
    if (!editing || !canManage || savingId) return;
    const {row,start,end}=editing;
    setSavingId(row.id);
    setDateError("");
    try {
      const res = await fetch("/api/requests/"+encodeURIComponent(row.id)+"/dates",{
        method:"PATCH",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({startDate:start,endDate:end,previousStart:row.startDate,previousEnd:row.endDate})
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error||"Date non salvate.");
      setRequests(list=>list.map(r=>r.id===row.id?{...r,startDate:data.startDate,endDate:data.endDate}:r)
        .sort((a,b)=>b.startDate.localeCompare(a.startDate)));
      setEditing(null);
      setMessage("Periodo aggiornato dal "+formatDate(data.startDate)+" al "+formatDate(data.endDate)+"."+
        (!daysInPeriod(start,end,year,month)?" La pratica è fuori dal periodo visualizzato.":"")+
        (data.calendarSynced?"":" Google Calendar non sincronizzato."));
    } catch (e) {
      setDateError(e instanceof Error?e.message:"Salvataggio non riuscito.");
    } finally {setSavingId("")}
  }

  function resetFilters(){
    setMonth(undefined);setSearchQuery("");setSelectedWorkerId("");setCertificate("all");setReport(false);
  }
  async function copy(value:string,field:"cf"|"protocol"){
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(()=>setCopiedField(null),1800);
    } catch {window.alert("Copia non disponibile. Seleziona il testo e copialo manualmente.")}
  }
  return <div className={dashboard.dashboard+" "+styles.page}>
    <div className={styles.header}>
      <div className={dashboard.intro}><h1>Malattie e assenze</h1></div>
      <div className={styles.actions}>
        <nav className={styles.year} aria-label="Anno del registro">
          <a aria-label="Anno precedente" href={prevYearUrl}><ChevronLeft/></a>{year}
          <a aria-label="Anno successivo" href={nextYearUrl}><ChevronRight/></a>
        </nav>
        {canManage && <button className={dashboard.planning} onClick={()=>{setMessage("");setOpenCreate(true)}}><Plus/>Nuova assenza</button>}
      </div>
    </div>
    <div className={dashboard.overview}>
      <section className={dashboard.team+" "+styles.hero}>
        <DashboardSilk/>
        <div className={styles.label}><CalendarDays/> Giorni di assenza · {month===undefined?year:months[month]+" "+year}</div>
        <strong>{stats.totalDays}</strong>
        <div className={styles.split}>
          <div><b>{stats.justifiedCount}</b>Con certificato</div>
          <div><b>{stats.unjustifiedCount}</b>Senza certificato</div>
        </div>
      </section>
      <section className={styles.chart}>
        <div className={styles.line}><h2>Giorni per mese</h2>
          <button aria-pressed={month===undefined} onClick={()=>setMonth(undefined)}>Tutto l’anno</button>
        </div>
        <div className={styles.bars}>{series.map((value,i)=>
          <button key={i} aria-label={months[i]+", "+value+" giorni"} aria-pressed={month===i} onClick={()=>setMonth(month===i?undefined:i)}>
            <b>{value}</b><span style={{height:Math.max(3,78*value/peak)}}/>{months[i].slice(0,3)}
          </button>)}</div>
      </section>
    </div>
    <section className={styles.register}>
      <div className={styles.toolbar}>
        <div className={styles.tabs}>
          <button aria-pressed={!report} onClick={()=>setReport(false)}>Registro</button>
          <button aria-pressed={report} onClick={()=>setReport(true)}>Per dipendente</button>
        </div>
        <label className={styles.search}><Search/><input type="search" aria-label="Cerca nel registro" placeholder="Nome, nota o protocollo" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)}/></label>
        <select aria-label="Dipendente" value={selectedWorkerId} onChange={e=>setSelectedWorkerId(e.target.value)}>
          <option value="">Tutti i dipendenti</option>
          {workers.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </div>
      {message && !openCreate && <p role="status">{message}</p>}
      <div className={styles.filters}>
        {report ? ([["UNJUSTIFIED","Senza certificato"],["JUSTIFIED","Tutto certificato"],["ALL","Tutti"]] as const).map(([v,label])=>
          <button key={v} aria-pressed={workerReportView===v} onClick={()=>setWorkerReportView(v)}>{label} · {workerReportCounts[v]}</button>)
          : ([["all","Tutte"],["without","Senza certificato"],["with","Con certificato"]] as const).map(([v,label])=>
            <button key={v} aria-pressed={certificate===v} onClick={()=>setCertificate(v)}>{label} · {filteredRequests.filter(r=>v==="all"||!!r.medicalCode===(v==="with")).length}</button>)}
        {(searchQuery||selectedWorkerId||month!==undefined||(!report&&certificate!=="all"))&&<button onClick={resetFilters}><X/>Azzera filtri</button>}
      </div>
      {report ? visibleWorkerStats.map(w=>
        <button className={styles.worker} key={w.id} onClick={()=>{setSelectedWorkerId(w.id);setReport(false);setCertificate("all")}}>
          <Avatar url={w.photoUrl} name={w.name}/><span>{w.name}<small>{w.count} pratiche · {w.justifiedDays} giorni con certificato · {w.unjustifiedDays} senza</small></span>
          <b>{w.days} {w.days===1?"giorno":"giorni"}</b><ChevronRight/>
        </button>)
      : rows.map(r=>{
        const count=daysInPeriod(r.startDate,r.endDate,year,month);
        return <details key={r.id} className={styles.record}>
          <summary>
            <span className={styles.person}><Avatar name={r.employeeName} url={r.employeePhoto}/>{r.employeeName}</span>
            <span className={styles.date}>{formatDate(r.startDate)}{r.endDate!==r.startDate&&" – "+formatDate(r.endDate)}
              <small>{count} {count===1?"giorno":"giorni"} nel periodo</small>
            </span>
            <span className={r.medicalCode?styles.verified:styles.missing}>{r.medicalCode?<><ShieldCheck/>Con certificato</>:"Senza certificato"}</span>
            <span className={styles.state}>{states[r.status]}</span><ChevronDown/>
          </summary>
          <div className={styles.detail}>
            <div>
              {canManage&&<button disabled={!!savingId} onClick={()=>{
                setDateError("");setEditing({row:r,start:r.startDate.slice(0,10),end:r.endDate.slice(0,10)});
              }}><CalendarDays/>Modifica date</button>}
              <h3>Note</h3>{r.startTime&&<p>{r.startTime} – {r.endTime}</p>}<p>{displayedReason(r)}</p>
              {r.employeeFiscalCode&&<button onClick={()=>copy(r.employeeFiscalCode!,"cf")}><Copy/>{copiedField==="cf"?"Copiato":r.employeeFiscalCode}</button>}
            </div>
            <div>
              <form onSubmit={e=>{e.preventDefault();handleUpdateCode(r.id,String(new FormData(e.currentTarget).get("code")).trim())}}>
                <label>Protocollo INPS<input key={r.medicalCode} name="code" placeholder="Inserisci codice" defaultValue={r.medicalCode||""}/></label>
                <button className={dashboard.planning} disabled={!!savingId}>Salva</button>
              </form>
              {r.medicalCode&&<button onClick={()=>setInpsVerifier({employeeName:r.employeeName,fiscalCode:r.employeeFiscalCode||"",protocolCode:r.medicalCode!})}><ExternalLink/>Verifica INPS</button>}
            </div>
            <div><label>Stato<select value={r.status} disabled={!!savingId} onChange={e=>handleStatusChange(r.id,e.target.value as SickRequest["status"])}>
              {Object.entries(states).map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </select></label>
            {canManage&&<button disabled={!!savingId} onClick={()=>handleDelete(r.id)}><Trash2/>Elimina pratica</button>}</div>
          </div>
        </details>
      })}
      {(report?!visibleWorkerStats.length:!rows.length)&&<p className={styles.empty}>{report?"Nessun dipendente in questa categoria.":"Nessuna pratica per i filtri selezionati."}</p>}
    </section>
    {editing&&canManage&&<Modal title="Modifica date" close={()=>setEditing(null)}>
      <p>{editing.row.employeeName}<small>Periodo attuale · {formatDate(editing.row.startDate)} – {formatDate(editing.row.endDate)}</small></p>
      <form className={styles.create} onSubmit={e=>{e.preventDefault();saveDates()}}>
        <div className={styles.dates}>
          <label>Dal<input required type="date" value={editing.start} onChange={e=>setEditing({...editing,start:e.target.value})}/></label>
          <label>Al<input required type="date" min={editing.start} value={editing.end} onChange={e=>setEditing({...editing,end:e.target.value})}/></label>
        </div>
        {editing.start>editing.end&&<p role="alert">La data finale deve essere uguale o successiva a quella iniziale.</p>}
        {editing.row.status==="APPROVED"&&<p>Nel planning, l’assenza sostituirà i turni dei giorni aggiunti. Per i giorni rimossi dovrai verificare i turni.</p>}
        {dateError&&<p role="alert">{dateError}</p>}
        <button className={dashboard.planning} disabled={!!savingId||editing.start>editing.end||
          (editing.start===editing.row.startDate.slice(0,10)&&editing.end===editing.row.endDate.slice(0,10))}>
          <Check/>{savingId?"Salvataggio…":"Salva date"}
        </button>
      </form>
    </Modal>}
    {openCreate&&canManage&&<Modal title="Nuova assenza" close={()=>setOpenCreate(false)}>
      <form className={styles.create} onSubmit={e=>{e.preventDefault();handleCreate()}}>
        <label>Dipendente<select required value={createForm.userId} onChange={e=>setCreateForm({...createForm,userId:e.target.value})}>
          <option value="">Seleziona</option>{workers.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
        </select></label>
        <div className={styles.dates}>
          <label>Dal<input required type="date" value={createForm.startDate} onChange={e=>setCreateForm({...createForm,startDate:e.target.value,endDate:e.target.value>createForm.endDate?e.target.value:createForm.endDate})}/></label>
          <label>Al<input required type="date" min={createForm.startDate} value={createForm.endDate} onChange={e=>setCreateForm({...createForm,endDate:e.target.value})}/></label>
        </div>
        <label>Protocollo INPS<input placeholder="Facoltativo" value={createForm.medicalCode} onChange={e=>setCreateForm({...createForm,medicalCode:e.target.value})}/>
          <small>Senza protocollo la pratica resta un’assenza.</small></label>
        <label>Nota<textarea rows={3} placeholder="Facoltativa" value={createForm.reason} onChange={e=>setCreateForm({...createForm,reason:e.target.value})}/></label>
        {message&&<p role="alert">{message}</p>}
        <button className={dashboard.planning} disabled={!!savingId}><Check/>{savingId?"Salvataggio…":"Salva pratica"}</button>
      </form>
    </Modal>}
    {inpsVerifier&&<Modal title="Verifica INPS" close={()=>setInpsVerifier(null)}>
      <p>{inpsVerifier.employeeName}</p>
      {([["cf","Codice fiscale",inpsVerifier.fiscalCode],["protocol","Protocollo INPS",inpsVerifier.protocolCode]] as const).map(([key,title,value])=>
        <div key={key} className={styles.line}><div><small>{title}</small>{value||"Manca nel profilo"}</div>
          {value&&<button onClick={()=>copy(value,key)}><Copy/>{copiedField===key?"Copiato":"Copia"}</button>}
        </div>)}
      <a className={dashboard.planning} href="https://serviziweb2.inps.it/AS0207/AttestatiMalCittadino/" target="_blank" rel="noopener noreferrer">Apri portale INPS<ExternalLink/></a>
    </Modal>}
  </div>
}
