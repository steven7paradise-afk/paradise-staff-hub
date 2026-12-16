"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown, ChevronUp, ExternalLink, FileText, LoaderCircle, Upload, X } from "lucide-react";
import type { PayrollImportAssignment, PayrollImportEvent, PayrollImportPreview } from "@/lib/payroll-import-types";
import styles from "./payroll-pdf-import.module.css";

const months = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];
const maximumBytes = 15 * 1024 * 1024;
const excludedValue = "__excluded__";
type ProgressEvent = Extract<PayrollImportEvent, { type: "progress" }>;
type CompletedEvent = Extract<PayrollImportEvent, { type: "complete" }>;

function initialPeriod() {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", month: "numeric", year: "numeric" }).formatToParts(new Date());
  const month = Number(parts.find(part => part.type === "month")?.value ?? 1);
  const year = Number(parts.find(part => part.type === "year")?.value ?? new Date().getFullYear());
  return month === 1 ? { month: 12, year: year - 1 } : { month: month - 1, year };
}

export function PayrollPdfImport({ locations, previewOnly = false }: {
  locations: { id: string; name: string }[];
  previewOnly?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState(initialPeriod);
  const [salonId, setSalonId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [localPdfUrl, setLocalPdfUrl] = useState("");
  const [preview, setPreview] = useState<PayrollImportPreview | null>(null);
  const [assignments, setAssignments] = useState<PayrollImportAssignment[]>([]);
  const [excludedPages, setExcludedPages] = useState<Set<number>>(new Set());
  const [currentPage, setCurrentPage] = useState(1);
  const [reviewed, setReviewed] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publicationStarted, setPublicationStarted] = useState(false);
  const [progress, setProgress] = useState<ProgressEvent[]>([]);
  const [completed, setCompleted] = useState<CompletedEvent | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const controller = useRef<AbortController | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const reviewHeadingRef = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const busy = analyzing || publishing;

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setLocalPdfUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  useEffect(() => { if (preview || completed) reviewHeadingRef.current?.focus(); }, [preview, completed]);
  useEffect(() => {
    if (!publishing) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [publishing]);

  const groups = useMemo(() => {
    if (!preview) return [];
    const byWorker = new Map<string, number[]>();
    for (const assignment of assignments) {
      if (!assignment.userId || excludedPages.has(assignment.page)) continue;
      byWorker.set(assignment.userId, [...(byWorker.get(assignment.userId) ?? []), assignment.page]);
    }
    return Array.from(byWorker, ([userId, pages]) => ({ worker: preview.workers.find(worker => worker.id === userId), pages }))
      .filter((group): group is { worker: PayrollImportPreview["workers"][number]; pages: number[] } => Boolean(group.worker));
  }, [preview, assignments, excludedPages]);
  const unresolved = assignments.filter(item => !item.userId && !excludedPages.has(item.page)).length;
  const alreadyPresent = groups.filter(group => group.worker.alreadyUploaded).length;
  const allAccounted = Boolean(preview && assignments.length === preview.pageCount && !unresolved && groups.length);
  const activePreviewUrl = localPdfUrl || (preview ? `/api/documents/payroll-imports/${encodeURIComponent(preview.id)}/source` : "");

  function chooseFile(nextFile: File | undefined) {
    setError("");
    setNotice("");
    if (!nextFile) { setFile(null); return; }
    if (!/\.pdf$/i.test(nextFile.name) || nextFile.size === 0 || nextFile.size > maximumBytes) {
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      setError("Scegli un unico file PDF fino a 15 MB.");
      return;
    }
    setFile(nextFile);
  }

  async function analyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!file) return setError("Seleziona il PDF con i cedolini prima di continuare.");
    if (previewOnly) return setNotice("Anteprima locale: il PDF non viene inviato.");
    setAnalyzing(true);
    const abort = new AbortController();
    controller.current = abort;
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("month", String(period.month));
      body.set("year", String(period.year));
      body.set("salonId", salonId);
      const response = await fetch("/api/documents/payroll-imports", { method: "POST", body, signal: abort.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Analisi non riuscita. Riprova con il PDF originale.");
      const result = data as PayrollImportPreview;
      setPreview(result);
      setAssignments(result.pages.map(page => ({ page: page.page, userId: page.userId })));
      setExcludedPages(new Set());
      setCurrentPage(1);
      setReviewed(false);
      setProgress([]);
      setCompleted(null);
      setPublicationStarted(false);
    } catch (reason) {
      if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : "Analisi non riuscita. Riprova.");
    } finally {
      if (controller.current === abort) controller.current = null;
      setAnalyzing(false);
    }
  }

  function assignPage(page: number, value: string) {
    setReviewed(false);
    setExcludedPages(previous => {
      const next = new Set(previous);
      if (value === excludedValue) next.add(page);
      else next.delete(page);
      return next;
    });
    setAssignments(previous => previous.map(item => item.page === page
      ? { page, userId: value && value !== excludedValue ? value : null } : item));
  }

  async function publish() {
    if (!preview || !allAccounted || !reviewed || busy || completed) return;
    setError("");
    if (previewOnly) return setNotice("Anteprima locale: nessun cedolino viene consegnato.");
    const alreadyStarted = publicationStarted;
    setPublishing(true);
    setPublicationStarted(true);
    const abort = new AbortController();
    controller.current = abort;
    let receivedComplete = false;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const response = await fetch(`/api/documents/payroll-imports/${encodeURIComponent(preview.id)}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignments, confirmReviewed: true }),
        signal: abort.signal,
      });
      if (!response.ok) {
        // A rejected initial review has not started delivery. Let the operator
        // correct it; an interrupted/accepted delivery must retain its manifest.
        if (!alreadyStarted && response.status < 500) setPublicationStarted(false);
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || "Consegna non riuscita. Riprova per completare i cedolini rimasti.");
      }
      if (!response.body) throw new Error("Risposta interrotta. Riprova: i cedolini già salvati non verranno duplicati.");
      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      const receive = (line: string) => {
        if (!line.trim()) return;
        const item = JSON.parse(line) as PayrollImportEvent;
        if (item.type === "error") throw new Error(item.message);
        if (item.type === "progress") setProgress(previous => [...previous.filter(saved => saved.userId !== item.userId), item]);
        if (item.type === "complete") {
          receivedComplete = true;
          setCompleted(item);
          router.refresh();
        }
      };
      while (true) {
        const { done, value } = await reader.read();
        pending += decoder.decode(value, { stream: !done });
        const lines = pending.split("\n");
        pending = lines.pop() ?? "";
        lines.forEach(receive);
        if (done) break;
      }
      if (pending.trim()) receive(pending);
      if (!receivedComplete) throw new Error("Consegna interrotta. Riprova per completare i cedolini rimasti, senza duplicarli.");
    } catch (reason) {
      if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : "Consegna non riuscita. Riprova.");
    } finally {
      if (!receivedComplete) await reader?.cancel().catch(() => {});
      reader?.releaseLock();
      if (controller.current === abort) controller.current = null;
      setPublishing(false);
    }
  }

  async function reset() {
    if (busy) return;
    setError("");
    if (preview && !previewOnly && !completed) {
      try {
        const response = await fetch(`/api/documents/payroll-imports/${encodeURIComponent(preview.id)}`, { method: "DELETE" });
        if (!response.ok && response.status !== 404 && response.status !== 410) throw new Error("Impossibile chiudere questa importazione. Riprova.");
      } catch {
        setError("Impossibile chiudere questa importazione. Riprova tra poco.");
        return;
      }
    }
    setPreview(null);
    setAssignments([]);
    setExcludedPages(new Set());
    setProgress([]);
    setCompleted(null);
    setPublicationStarted(false);
    setReviewed(false);
    setFile(null);
    setLocalPdfUrl("");
    setNotice("");
    if (fileInput.current) fileInput.current.value = "";
  }

  const periodLabel = `${months[(preview?.month ?? period.month) - 1].toLowerCase()} ${preview?.year ?? period.year}`;

  return <section className={styles.importer} aria-label="Caricamento cedolini da un PDF unico">
    <header className={styles.header}>
      <div className={styles.heading}>
        <FileText size={24} aria-hidden="true" />
        <div><h2>Un PDF per tutti i cedolini</h2><p>Carica il documento completo e controlla le pagine di ogni lavoratore.</p></div>
      </div>
      <button type="button" className={styles.primary} aria-expanded={open} aria-controls="payroll-pdf-import-content" disabled={busy} onClick={() => setOpen(previous => !previous)}>
        {open ? <>Riduci <ChevronUp size={18} aria-hidden="true" /></> : <>PDF unico per tutti <ChevronDown size={18} aria-hidden="true" /></>}
      </button>
    </header>

    {open && <div id="payroll-pdf-import-content" className={styles.content}>
      {error && <div className={styles.error} ref={errorRef} tabIndex={-1} role="alert"><AlertCircle size={20} aria-hidden="true" /><p>{error}</p></div>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}

      {!preview ? <form onSubmit={analyze} className={styles.uploadForm}>
        <div className={styles.configuration}>
          <label><span>Salone</span><select value={salonId} onChange={event => setSalonId(event.target.value)} disabled={busy}>
            <option value="">Tutti i saloni</option>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}<option value="unassigned">Senza salone assegnato</option>
          </select></label>
          <label><span>Mese del cedolino</span><select value={period.month} onChange={event => setPeriod(previous => ({ ...previous, month: Number(event.target.value) }))} disabled={busy}>
            {months.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}
          </select></label>
          <label><span>Anno</span><input type="number" min="2020" max="2100" required value={period.year} onChange={event => setPeriod(previous => ({ ...previous, year: Number(event.target.value) }))} disabled={busy} /></label>
        </div>
        <label className={styles.filePicker}>
          <Upload size={27} aria-hidden="true" />
          <strong>{file ? file.name : "Seleziona il PDF completo"}</strong>
          <span>{file ? `${(file.size / 1024 / 1024).toFixed(1)} MB · un solo documento selezionato` : "Un unico file PDF · fino a 15 MB e 120 pagine"}</span>
          <input ref={fileInput} type="file" accept="application/pdf,.pdf" disabled={busy} onChange={event => chooseFile(event.target.files?.[0])} aria-label="Seleziona un unico PDF con tutti i cedolini" />
        </label>
        <footer className={styles.formFooter}>
          <p>La consegna avverrà dopo il tuo controllo. Ogni lavoratore riceverà solo le pagine assegnate a lui.</p>
          <button type="submit" className={styles.primary} disabled={busy || !file}>{analyzing ? <><LoaderCircle className={styles.spinning} size={18} aria-hidden="true" />Analisi delle pagine…</> : <>Analizza il PDF <ArrowRight size={18} aria-hidden="true" /></>}</button>
        </footer>
      </form> : <div className={styles.review}>
        <div className={styles.reviewHeading}>
          <div><h3 ref={reviewHeadingRef} tabIndex={-1}>{completed ? "Consegna completata" : "Controlla pagine e destinatari"}</h3><p>{preview.filename} · {periodLabel} · {preview.pageCount} {preview.pageCount === 1 ? "pagina" : "pagine"}</p></div>
          <button type="button" className={styles.secondary} disabled={busy} onClick={reset}>{completed ? <><Upload size={16} aria-hidden="true" />Carica un altro PDF</> : <><X size={16} aria-hidden="true" />Chiudi importazione</>}</button>
        </div>

        {completed ? <div className={styles.complete} role="status"><CheckCircle2 size={26} aria-hidden="true" /><div><strong>{completed.saved} {completed.saved === 1 ? "cedolino consegnato" : "cedolini consegnati"}</strong><p>{completed.alreadyPresent ? `${completed.alreadyPresent} già presenti: nessun duplicato creato.` : "I cedolini sono disponibili negli archivi dei destinatari."}</p></div></div> : <>
          <div className={styles.reviewSummary} role="status"><strong>{groups.length} {groups.length === 1 ? "lavoratore" : "lavoratori"}</strong><span>{unresolved ? `${unresolved} ${unresolved === 1 ? "pagina da assegnare" : "pagine da assegnare"}` : "Tutte le pagine assegnate o escluse"}</span>{excludedPages.size > 0 && <span>{excludedPages.size} {excludedPages.size === 1 ? "pagina esclusa" : "pagine escluse"}</span>}</div>
          {alreadyPresent > 0 && <p className={styles.warning}><AlertCircle size={18} aria-hidden="true" />{alreadyPresent} {alreadyPresent === 1 ? "lavoratore ha già un cedolino" : "lavoratori hanno già un cedolino"} per questo mese. Questi documenti verranno saltati.</p>}
          <p className={styles.reviewHelp}>Controlla i nomi nel PDF. Se una pagina non è stata riconosciuta, scegli il lavoratore oppure escludila. Le pagine assegnate alla stessa persona saranno unite.</p>

          <div className={styles.reviewGrid}>
            <div className={styles.pageList} aria-label="Abbinamento pagine ai lavoratori">
              {preview.pages.map(page => {
                const assignment = assignments.find(item => item.page === page.page);
                const excluded = excludedPages.has(page.page);
                const worker = preview.workers.find(worker => worker.id === assignment?.userId);
                const needsReview = !worker && !excluded;
                const outcome = worker ? progress.find(item => item.userId === worker.id) : undefined;
                const automatic = Boolean(worker && page.userId === worker.id && (page.match === "name" || page.match === "fiscal_code"));
                const hint = excluded ? "Esclusa dalla consegna" : needsReview ? page.match === "no_text" ? "Scansione: scegli il destinatario" : "Da assegnare" : automatic ? "Abbinamento proposto: controlla il nome" : "Assegnazione manuale";
                return <div key={page.page} className={`${styles.pageRow} ${currentPage === page.page ? styles.currentPage : ""} ${needsReview ? styles.needsReview : ""}`}>
                  <div className={styles.pageRowTop}><button type="button" aria-pressed={currentPage === page.page} onClick={() => setCurrentPage(page.page)}>Pagina {page.page}</button><span className={outcome ? styles.saved : needsReview ? styles.pending : styles.match}>{outcome ? <><Check size={14} aria-hidden="true" />{outcome.status === "saved" ? "Consegnato" : "Già presente"}</> : excluded ? "Esclusa" : needsReview ? "Da controllare" : "Assegnata"}</span></div>
                  <label><span className={styles.srOnly}>Destinatario pagina {page.page}</span><select aria-label={`Destinatario pagina ${page.page}`} value={excluded ? excludedValue : assignment?.userId ?? ""} disabled={busy || publicationStarted} onFocus={() => setCurrentPage(page.page)} onChange={event => assignPage(page.page, event.target.value)}>
                    <option value="">Scegli il lavoratore…</option>{preview.workers.map(person => <option key={person.id} value={person.id}>{person.name}{!person.active ? " · Non attivo" : ""}{person.location ? ` · ${person.location.name}` : ""}</option>)}<option value={excludedValue}>Escludi questa pagina</option>
                  </select></label><small>{worker?.alreadyUploaded ? "Cedolino del mese già presente: verrà saltato" : hint}</small>
                </div>;
              })}
              {!preview.workers.length && <p className={styles.warning}>Nessun lavoratore disponibile per il salone selezionato. Chiudi l’importazione e scegli un altro salone.</p>}
            </div>
            <div className={styles.previewPane}>
              <div className={styles.previewToolbar}><strong>Pagina {currentPage} di {preview.pageCount}</strong><div><button type="button" aria-label="Pagina precedente" disabled={currentPage === 1} onClick={() => setCurrentPage(previous => previous - 1)}><ArrowLeft size={17} aria-hidden="true" /></button><button type="button" aria-label="Pagina successiva" disabled={currentPage === preview.pageCount} onClick={() => setCurrentPage(previous => previous + 1)}><ArrowRight size={17} aria-hidden="true" /></button><a href={`${activePreviewUrl}#page=${currentPage}`} target="_blank" rel="noopener noreferrer" aria-label={`Apri il PDF alla pagina ${currentPage}`}><ExternalLink size={17} aria-hidden="true" /></a></div></div>
              <iframe key={`${activePreviewUrl}-${currentPage}`} src={`${activePreviewUrl}#page=${currentPage}&view=FitH&toolbar=0`} title={`Anteprima del PDF completo, pagina ${currentPage}`} className={styles.pdfFrame} />
              <p>Se il browser non mostra la pagina, <a href={`${activePreviewUrl}#page=${currentPage}`} target="_blank" rel="noopener noreferrer">apri il PDF in una nuova scheda</a>.</p>
            </div>
          </div>

          <div className={styles.deliverySummary}>
            <h4>Riepilogo della consegna</h4>
            {groups.length ? <ul>{groups.map(({ worker, pages }) => <li key={worker.id}><strong>{worker.name}</strong><span>{pages.length === 1 ? "Pagina" : "Pagine"} {pages.join(", ")}{worker.alreadyUploaded ? " · Già presente, verrà saltato" : ""}</span></li>)}</ul> : <p>Assegna almeno una pagina per preparare i cedolini.</p>}
          </div>
          <label className={styles.confirm}><input type="checkbox" checked={reviewed} disabled={busy || publicationStarted || !allAccounted} onChange={event => setReviewed(event.target.checked)} /><span>Ho controllato le pagine e i destinatari. Confermo che ogni lavoratore riceverà soltanto il proprio cedolino.</span></label>
          {publishing && <div className={styles.deliveryProgress} role="status"><LoaderCircle className={styles.spinning} size={19} aria-hidden="true" /><div><strong>Consegna in corso: {progress.length} di {groups.length}</strong><progress value={progress.length} max={Math.max(1, groups.length)} aria-label="Cedolini elaborati" /><small>Lascia aperta questa pagina fino al completamento.</small></div></div>}
          {!publishing && publicationStarted && error && <p className={styles.reviewHelp}>Gli abbinamenti restano confermati. Puoi riprendere la consegna senza duplicare i documenti già salvati.</p>}
          <footer className={styles.publishFooter}><p>{unresolved ? `Assegna o escludi ancora ${unresolved} ${unresolved === 1 ? "pagina" : "pagine"} per continuare.` : "Il PDF completo resta riservato. Verranno consegnate solo le pagine assegnate."}</p><button type="button" className={styles.primary} disabled={busy || !allAccounted || !reviewed} onClick={publish}>{publishing ? <><LoaderCircle className={styles.spinning} size={18} aria-hidden="true" />Consegna in corso…</> : <><CheckCircle2 size={18} aria-hidden="true" />{publicationStarted ? "Riprendi consegna" : `Consegna a ${groups.length} ${groups.length === 1 ? "lavoratore" : "lavoratori"}`}</>}</button></footer>
        </>}
      </div>}
    </div>}
  </section>;
}
