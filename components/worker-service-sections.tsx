"use client";

import { useId, useState, type ReactNode } from "react";
import { CalendarDays, Scissors, NotebookPen, Check, ChevronDown, Pencil, Plus, Trash2, FileText } from "lucide-react";
import { CLIENT_CONTROL_SERVICE_OPTIONS, SECONDARY_SERVICE_OPTIONS } from "@/lib/client-control-service-rules";
import { appointmentStaffDisplayName } from "@/lib/appointment-staff-access";
import { noteFirstName, cleanWorkerServiceDetail, workerServiceKey, workerServiceNote, type WorkerServiceSection } from "@/lib/worker-service-sections";
import styles from "./worker-service-sections.module.css";

const signatureDate = new Intl.DateTimeFormat("it-IT", {
  day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome",
});

type Props = {
  teamShown?: boolean;
  writerName?: string | null;
  saveStatus?: ReactNode;
  officeNote: string;
  serviceDate?: string;
  workers: { id: string; name: string; photoUrl?: string | null }[];
  sections: WorkerServiceSection[];
  onChange: (sections: WorkerServiceSection[]) => void;
  canDeleteNote?: boolean;
  disabled?: boolean;
  completionChecks?: ReactNode;
  onEditOfficeNote?: () => void;
};

export function WorkerServiceSections({ writerName, teamShown, saveStatus, officeNote, serviceDate, workers, sections, onChange, canDeleteNote = false, disabled = false, completionChecks, onEditOfficeNote }: Props) {
  const uid = useId();
  const [officeOpen, setOfficeOpen] = useState(false);
  const [edit, setEdit] = useState<{id:string; index:number; original:string; text:string} | null>(null);
  const [openedAt] = useState(() => new Date().toISOString());
  const receiptDateValue = serviceDate && Number.isFinite(Date.parse(serviceDate)) ? serviceDate : openedAt;
  const receiptDate = new Intl.DateTimeFormat("it-IT", {
    day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Rome",
  }).format(new Date(receiptDateValue));
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  const activeId = openId === undefined || (openId !== null && !sections.some(section => workerServiceKey(section) === openId)) ? (sections[0] ? workerServiceKey(sections[0]) : null) : openId;
  const [customFields, setCustomFields] = useState<Record<string, boolean>>({});
  function change(id: string, patch: Partial<WorkerServiceSection>) {
    onChange(sections.map(section => workerServiceKey(section) === id ? { ...section, ...patch } : section));
  }
  function addDetail(section: WorkerServiceSection) {
    const text = section.draftDetail.trim();
    if (!text || section.details.length >= 30) return;
    const signatures = section.details.map((_, i) => section.signatures?.[i] ?? null);
    signatures.push({ id: crypto.randomUUID(), name: noteFirstName(writerName), createdAt: new Date().toISOString() });
    change(workerServiceKey(section), { details: [...section.details, text], signatures, draftDetail: "" });
  }
  return <div className={styles.root}>
    <header className={styles.toolbar}>
      <h3 id="service-details-heading">Servizio</h3>
      {officeNote ? <button type="button" className={styles.officeButton} aria-expanded={officeOpen} aria-controls={uid + "-office"} onClick={() => setOfficeOpen(!officeOpen)}>
        <FileText size={16}/>Ufficio · 1<ChevronDown size={14} className={officeOpen ? styles.rotated : ""}/>
      </button> : onEditOfficeNote && <button type="button" className={styles.officeButton} onClick={onEditOfficeNote} disabled={disabled} aria-label="Scrivi nota ufficio"><Plus size={15}/>Ufficio</button>}
      {saveStatus}
    </header>
    {officeNote && <aside id={uid + "-office"} hidden={!officeOpen} className={styles.office} aria-label="Nota dell’ufficio">
      {onEditOfficeNote && <button type="button" className={styles.editOffice} onClick={onEditOfficeNote} disabled={disabled} aria-label="Modifica nota ufficio"><Pencil size={14}/>Modifica</button>}
      <p>{officeNote}</p>
    </aside>}
    {!sections.length && <p className={styles.empty}>Seleziona una collaboratrice per compilare i servizi.</p>}
    {sections.map((section, index) => {
      const worker = workers.find(person => person.id === section.staffId);
      const name = appointmentStaffDisplayName(worker?.name, section.staffId);
      const single = teamShown && sections.length === 1;
      const expanded = single || activeId === workerServiceKey(section);
      const note = workerServiceNote(section);
      const personIndex = sections.filter(item => !item.slot).findIndex(item => item.staffId === section.staffId);
      const secondary = Boolean(section.slot) || personIndex === 1;
      const label = section.slot ? "Servizi aggiuntivi salvati" : `Sezione ${personIndex + 1}`;
      const panelId = `${uid}-${index}`;
      return <section className={styles.card} style={single ? {paddingTop: "12px"} : undefined} key={workerServiceKey(section)} aria-label={`${label}: servizi di ${name}`}>
        {!single && <button type="button" className={styles.heading} aria-expanded={expanded} aria-controls={panelId}
          onClick={() => setOpenId(expanded ? null : workerServiceKey(section))}>
          <span className={styles.avatar} aria-hidden="true">
            {name.split(/\s+/).slice(0,2).map(word => word[0]).join("").toUpperCase()}
            {worker?.photoUrl && <img src={worker.photoUrl} alt="" onError={event => {event.currentTarget.hidden = true}} />}
          </span>
          <span className={styles.title}>
            <strong>{name}</strong>
            {sections.length > 1 && <small>{section.slot ? "Extra" : personIndex === 0 ? "Principale" : "Collaboratore"}</small>}
          </span>
          <time className={styles.date} dateTime={receiptDateValue}><CalendarDays size={15}/>{receiptDate}</time>
          <ChevronDown size={22} className={expanded ? styles.rotated : ""} />
        </button>}
        {!expanded && <div className={styles.summary}><FileText size={16} /><p>{note || "Nota ancora da compilare."}{section.draftDetail.trim() ? " · Dettaglio in bozza" : ""}</p></div>}
        <div id={panelId} hidden={!expanded}>
          <button type="button" className={styles.jump} disabled={disabled} onClick={() => {
            const field = document.getElementById(panelId + "-detail");
            field?.focus({ preventScroll: true });
            field?.scrollIntoView({ block: "center" });
          }}><NotebookPen size={16}/>Scrivi nota</button>
          <fieldset disabled={disabled} className={styles.layout}>
            <legend className={styles.srOnly}>Servizi e nota di {name}</legend>
            <div className={styles.fields}>
              <div className={styles.services}><div className={styles.label}><strong><Scissors size={18}/>Servizi</strong></div>
                <div className={styles.options}>{(secondary ? SECONDARY_SERVICE_OPTIONS : CLIENT_CONTROL_SERVICE_OPTIONS).map(service => {
                  const selected = section.services.includes(service);
                  return <button type="button" key={service} aria-pressed={selected} onClick={() => change(workerServiceKey(section), { services: selected ? section.services.filter(value => value !== service) : [...section.services, service] })}>{selected && <Check size={16} />}{service}</button>;
                })}</div>
              </div>
              <div className={`${styles.grid} ${secondary ? styles.singleRow : ""}`}>
                {!secondary && ([['grammi', 'Grammi', ['100g', '150g', '200g']], ['lunghezza', 'Lunghezza', ['55cm', '65cm', '75cm']], ['fasce', 'Fasce', ['1', '2', '3', '4', '5']]] as const).map(([key, label, options]) => {
                  const customKey = `${workerServiceKey(section)}-${key}`;
                  const custom = customFields[customKey] ?? Boolean(section[key] && !(options as readonly string[]).includes(section[key]));
                  return <div key={key}>
                    <label className={styles.fieldLabel} htmlFor={panelId + key}>{label}</label>
                    <select id={panelId + key} value={custom ? "custom" : section[key]} onChange={event => {
                      const value = event.target.value;
                      setCustomFields(prev => ({ ...prev, [customKey]: value === "custom" }));
                      if (value !== "custom") change(workerServiceKey(section), { [key]: value });
                    }}>
                      <option value="">—</option>
                      {options.map(value => <option key={value} value={value}>{value}</option>)}
                      <option value="custom">Altro</option>
                    </select>
                    {custom && <input aria-label={label + " personalizzato"} placeholder="Valore" maxLength={100} value={section[key]} onChange={event => change(workerServiceKey(section), { [key]: event.target.value })} />}
                  </div>;
                })}
                <div><strong className={styles.fieldLabel}>Cliente</strong><div className={styles.options}>
                  {['Tranquilla', 'Simpatica', 'Esigente', 'Pretenziosa'].map(value => <button key={value} type="button" aria-pressed={section.atteggiamento === value} onClick={() => change(workerServiceKey(section), { atteggiamento: section.atteggiamento === value ? "" : value })}>{value}</button>)}
                </div></div>
              </div>
              {index === 0 && completionChecks ? <div className="mt-6">{completionChecks}</div> : null}
            </div>
            <aside className={styles.note} aria-label={`Nota del servizio di ${name}`}>
              <h4><NotebookPen size={19}/>Note</h4>
              <label htmlFor={`${panelId}-detail`} className={styles.srOnly}>Nuova nota</label>
              <textarea id={`${panelId}-detail`} rows={2} maxLength={600} value={section.draftDetail}
                placeholder="Scrivi una nota…"
                onChange={event => change(workerServiceKey(section), { draftDetail: event.target.value })}
                onKeyDown={event => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); addDetail(section); }
                }} />
              <div className={styles.detailActions}><button type="button" aria-label="Aggiungi nota" onClick={() => addDetail(section)} disabled={!section.draftDetail.trim() || section.details.length >= 30}><Plus size={16} />Nota</button></div>
              {section.details.length >= 30 && <p role="status">Hai raggiunto il limite di 30 dettagli per questa nota.</p>}
              <div className={styles.receipt} aria-live="polite" aria-label={`Riepilogo del servizio di ${name}`}>
                <div className={styles.receiptBlock}>
                  {section.details.some(cleanWorkerServiceDetail) ? section.details.map((raw, detailIndex) => {
                    const detail = cleanWorkerServiceDetail(raw);
                    const signature = section.signatures?.[detailIndex];
                    if (!detail) return null;
                    return <div key={detailIndex} className={styles.detailRow}>
                      {canDeleteNote && edit?.id === panelId && edit.index === detailIndex && edit.original === raw ? <div className={styles.editor}>
                        <textarea aria-label="Modifica testo" autoFocus maxLength={600} rows={3} value={edit.text} onChange={event => setEdit({...edit,text:event.target.value})} onKeyDown={event => { if(event.key === "Escape"){event.stopPropagation();setEdit(null)} }} />
                        <button type="button" onClick={() => setEdit(null)}>Annulla</button>
                        <button type="button" disabled={!cleanWorkerServiceDetail(edit.text)} onClick={() => {
                          change(workerServiceKey(section), { details: section.details.map((item,i) => i === detailIndex ? cleanWorkerServiceDetail(edit.text) : item) });
                          setEdit(null);
                        }}>Applica</button>
                      </div> : <>
                      <p>{detail}{signature?.name && (
                        <small className={styles.signature}>
                          {signature.name}
                          {signature.createdAt && <time dateTime={signature.createdAt}>
                            {" · "}{signatureDate.format(new Date(signature.createdAt))}
                          </time>}
                        </small>
                      )}</p>
                      {canDeleteNote && <button type="button" title="Modifica nota" aria-label={`Modifica nota ${detailIndex + 1} di ${name}`} onClick={() => setEdit({id:panelId,index:detailIndex,original:raw,text:detail})}><Pencil size={16}/></button>}
                      {canDeleteNote && <button type="button" title="Elimina nota" className={styles.deleteNote}
                        aria-label={`Elimina nota ${detailIndex + 1} di ${name}`}
                        onClick={() => {
                          if (!window.confirm(`Eliminare questa nota di ${name} dalla scheda Staff?

${detail}

I servizi e le eventuali copie già inviate a Shopify restano invariati.`)) return;
                          change(workerServiceKey(section), {
                            details: section.details.filter((_, i) => i !== detailIndex),
                            signatures: section.signatures?.filter((_, i) => i !== detailIndex),
                          });
                        }}><Trash2 size={16} /></button>}
                      </>}
                    </div>;
                  }) : <p className={styles.receiptEmpty}>Ancora nessuna nota.</p>}
                </div>
              </div>
            </aside>
          </fieldset>
        </div>
      </section>;
    })}
  </div>;
}
