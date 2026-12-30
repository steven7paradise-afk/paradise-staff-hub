"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Loader2, Delete, RefreshCw, LockKeyhole, Sun, Moon } from "lucide-react";
import { AppointmentsAdminUnlock } from "@/components/appointments-admin-unlock";
import { resolveDrivePhotoUrl } from "@/lib/photo-url";
import { appointmentPinKey } from "@/lib/appointment-pin-keyboard";
import { isAppointmentWorkerDestination, type AppointmentSalonSlug } from "@/lib/appointment-salon-url";
import { SalonMusic } from "@/components/salon-music";
import styles from "./appointments-pin-entry.module.css";

const THEME_KEY = "paradise-appointments-entry-theme";
const STAFF_REQUEST_TIMEOUT_MS = 6_000;

export type PinEntryWorker = { id: string; name: string; photo_url?: string | null; locationName: string; status: string; arrivalOnly?: boolean };

export function AppointmentsPinEntry({ salon, pcName, onUnlock, receptionMode = false }: {
  salon: "tutti" | AppointmentSalonSlug;
  pcName?: string;
  receptionMode?: boolean;
  onUnlock: (worker: PinEntryWorker, destination: string) => void;
}) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [entryState, setEntryState] = useState<"verifying" | "opening" | null>(null);
  const busy = entryState !== null;
  const [selectedWorker, setSelectedWorker] = useState<PinEntryWorker | null>(null);
  const [pinOnly, setPinOnly] = useState(receptionMode);
  const pinLength = selectedWorker ? 2 : 6;
  const pinReady = selectedWorker ? pin.length === 2 : pin.length >= 4 && pin.length <= 6;
  const [workers, setWorkers] = useState<PinEntryWorker[]>([]);
  const [staffState, setStaffState] = useState<"loading" | "ready" | "error">("loading");
  const [staffRetry, setStaffRetry] = useState(0);
  const inFlight = useRef(false);
  const pinPanel = useRef<HTMLFormElement>(null);
  const profilePanel = useRef<HTMLElement>(null);
  const [theme, setTheme] = useState<"light" | "dark" | null>(null);
  useEffect(() => {
    if (!busy) pinPanel.current?.focus({ preventScroll: true });
  }, [selectedWorker, pinOnly, busy]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    let saved: string | null = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch { /* Storage can be unavailable on shared devices. */ }
    setTheme(saved === "light" || saved === "dark" ? saved : media.matches ? "dark" : "light");
    const followSystem = () => {
      try { if (["light", "dark"].includes(localStorage.getItem(THEME_KEY) ?? "")) return; } catch { /* Use the system preference. */ }
      setTheme(media.matches ? "dark" : "light");
    };
    media.addEventListener("change", followSystem);
    return () => media.removeEventListener("change", followSystem);
  }, []);
  function changeTheme(value: "light" | "dark") {
    setTheme(value);
    try { localStorage.setItem(THEME_KEY, value); } catch { /* The toggle still works without persistence. */ }
  }
  function chooseWorker(worker: PinEntryWorker | null) {
    setSelectedWorker(worker);
    setPin("");
    setError("");
    setPinOnly(true);
    if(innerWidth<760) requestAnimationFrame(()=>window.scrollTo(0,0));
  }
  function returnToProfiles() {
    setSelectedWorker(null);
    setPin("");
    setError("");
    setPinOnly(false);
    window.requestAnimationFrame(() => profilePanel.current?.focus({ preventScroll: true }));
  }
  function editPin(action: string) {
    setError("");
    if (action === "backspace") {
      setPin(value => value.slice(0, -1));
    } else if (action === "clear") {
      setPin("");
    } else {
      setPinOnly(true);
      if(!pinOnly && innerWidth<760) requestAnimationFrame(()=>window.scrollTo(0,0));
      setPin(value => `${value}${action}`.slice(0, pinLength));
    }
  }
  useEffect(() => {
    if (receptionMode) return;
    let active = true;
    let request: AbortController | null = null;
    async function loadStaff() {
      if (request || inFlight.current) return;
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), STAFF_REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(`/api/appointments/pc/active-staff?salone=${encodeURIComponent(salon)}&scope=pin-entry`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Staff non disponibile");
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error("Staff non disponibile");
        if (active) { setWorkers(data); setStaffState("ready"); }
      } catch {
        if (active) setStaffState("error");
      } finally {
        window.clearTimeout(timeout);
        request = null;
      }
    }
    setStaffState("loading");
    void loadStaff();
    const interval = window.setInterval(loadStaff, 30_000);
    return () => { active = false; request?.abort(); window.clearInterval(interval); };
  }, [salon, staffRetry, receptionMode]);
  async function enter() {
    if (inFlight.current || !/^\d+$/.test(pin) || !pinReady) return;
    inFlight.current = true; setEntryState("verifying"); setError("");
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch(selectedWorker ? "/api/appointments/pc/select-worker" : "/api/appointments/pc/pin-entry", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(selectedWorker ? { workerId: selectedWorker.id, pinPrefix: pin, salone: salon } : { pin, salone: salon }), signal: controller.signal,
      });
      const data = await response.json().catch(error => {
        if (controller.signal.aborted) throw error;
        return null;
      });
      const worker = data?.worker ?? selectedWorker;
      if (!response.ok || !worker?.id || !isAppointmentWorkerDestination(data?.appointmentUrl)) {
        throw new Error(data?.error || "Accesso non riuscito. Riprova.");
      }
      setPin("");
      setEntryState("opening");
      onUnlock(worker, data.appointmentUrl);
    } catch (err) {
      setPin("");
      setError(err instanceof DOMException && err.name === "AbortError" ? "Connessione lenta. Riprova." : err instanceof Error ? err.message : "Accesso non riuscito. Riprova.");
      inFlight.current = false; setEntryState(null);
    } finally { window.clearTimeout(timeout); }
  }
  return <section className={styles.screen} data-theme={theme ?? undefined} data-pin-only={pinOnly}>
    <div className={styles.shell}>
      {!receptionMode && <header className={styles.header}>
        <p className={styles.brand}><img src="/paradise-logo-sidebar.png" alt="Paradise Beauty"/></p>
        <div className={styles.title}><h1>Accedi al salone</h1>{pcName && <p>{pcName}</p>}</div>
        <div className={styles.tools}>
          <div className={styles.themeToggle} role="group" aria-label="Aspetto della schermata">
            <button type="button" onClick={() => changeTheme("light")} aria-label="Tema chiaro" aria-pressed={theme === "light"} title="Tema chiaro"><Sun aria-hidden className="size-5" /></button>
            <button type="button" onClick={() => changeTheme("dark")} aria-label="Tema scuro" aria-pressed={theme === "dark"} title="Tema scuro"><Moon aria-hidden className="size-5" /></button>
          </div>
          <div className={styles.admin}><AppointmentsAdminUnlock compact /></div>
        </div>
      </header>}
      <div className={styles.columns} onKeyDownCapture={event => {
        const target = event.target as HTMLElement;
        // Scope shortcuts to this login surface, never to the admin dialog.
        if (target.closest("input, textarea, select, [contenteditable='true']")) return;
        if (event.key === "Escape" && pinOnly && !busy) {
          event.preventDefault();
          returnToProfiles();
          return;
        }
        const action = appointmentPinKey(event.nativeEvent);
        if (!action) return;
        // Enter activates a focused button. On the PIN panel itself it submits.
        if (action === "submit" && (target.closest("button") || !target.closest("form"))) return;
        event.preventDefault();
        event.stopPropagation();
        if (busy || inFlight.current) return;
        if (action === "submit") { void enter(); return; }
        editPin(action);
      }}>
      {!receptionMode && <section ref={profilePanel} tabIndex={-1} aria-label="Personale disponibile" className={styles.profiles}>
        <div className={styles.panelHeading}><div><h2>Scegli il tuo profilo {(staffState === "ready" || workers.length > 0) && <span className={styles.count}>{workers.length}</span>}</h2></div><button type="button" disabled={staffState === "loading" || busy} onClick={() => setStaffRetry(value => value + 1)} aria-label="Aggiorna personale" title="Aggiorna personale" className={styles.refresh}><RefreshCw aria-hidden className={`size-4 ${staffState === "loading" ? "animate-spin" : ""}`} /></button></div>
        {salon === "repubblica" && <button type="button" className={styles.link} disabled={busy} onClick={() => chooseWorker(null)}>Ufficio · Usa il PIN completo</button>}
        {staffState === "loading" && workers.length === 0 && <p role="status" className={styles.message}>Caricamento personale…</p>}
        {staffState === "error" && <div role="status" className={styles.message}>{workers.length ? "Personale non aggiornato. Restano visibili gli ultimi profili caricati." : "Foto non disponibili. Puoi comunque inserire il PIN."} <button type="button" onClick={() => setStaffRetry(value => value + 1)} className={styles.link}>Riprova</button></div>}
        {staffState === "ready" && workers.length === 0 && <p className={styles.message}>Nessun profilo disponibile in questo salone. Verifica la timbratura con la reception.</p>}
        {workers.length > 0 && <ul className={styles.profileGrid}>
          {workers.map(worker => <li key={worker.id} className="min-w-0 text-center">
            <button type="button" disabled={busy} aria-label={`Accedi come ${worker.name}`} onClick={() => chooseWorker(worker)} aria-pressed={selectedWorker?.id===worker.id} className={styles.profile}>
            <StaffPortrait worker={worker} />
            <p className="mt-3 break-words text-sm font-semibold leading-snug">{worker.name}</p>
            <p className={styles.status} data-paused={worker.status === "BREAK"}><span aria-hidden />{worker.status === "BREAK" ? "In pausa" : "Disponibile"}</p>
            </button>
          </li>)}
        </ul>}
      </section>}
      <form ref={pinPanel} tabIndex={-1} aria-labelledby="appointment-entry-heading" aria-describedby={error ? "appointment-entry-error" : "appointment-entry-instructions"} onSubmit={event => { event.preventDefault(); void enter(); }} className={styles.pinPanel}>
        {pinOnly && !receptionMode && <button type="button" disabled={busy} onClick={returnToProfiles} className={styles.back}>
          <ArrowLeft aria-hidden className="size-4" /> Cambia profilo
        </button>}
        <div className={styles.identity}>
          {selectedWorker ? <StaffPortrait worker={selectedWorker} compact /> : <span className={styles.lock}><LockKeyhole aria-hidden className="size-5" /></span>}
          <div className="min-w-0"><h2 id="appointment-entry-heading">{receptionMode ? "Reception e Ufficio" : selectedWorker?.name ?? "Accedi con PIN"}</h2><p id="appointment-entry-instructions">{receptionMode ? "PIN personale completo di 4–6 cifre" : selectedWorker ? "Inserisci le prime 2 cifre del PIN" : "Usa il PIN completo di 4–6 cifre"}</p></div>
        </div>
        <div className={styles.pinProgress}>
          <span role="status" className="sr-only">{pin.length} di {pinLength} cifre inserite</span>
          {Array.from({ length: pinLength }, (_, index) => <span key={index} aria-hidden="true" data-filled={index < pin.length} />)}
        </div>
        <div className={styles.keypad} role="group" aria-label="Tastierino PIN">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "0", "backspace"].map(key => <button key={key} type="button" disabled={busy} aria-label={key === "clear" ? "Cancella PIN" : key === "backspace" ? "Cancella una cifra" : key} onClick={() => editPin(key)}>{key === "backspace" ? <Delete aria-hidden className="size-5" /> : key === "clear" ? <span className="text-xs">Cancella</span> : key}</button>)}
        </div>
        {error && <p id="appointment-entry-error" role="alert" className={styles.error}>{error}</p>}
        <button type="submit" disabled={busy || !pinReady} className={styles.enter}>{busy ? <><Loader2 aria-hidden className="size-5 animate-spin" /><span role="status">{entryState === "opening" ? "PIN verificato. Apro l’agenda…" : "Verifica PIN…"}</span></> : <>Entra <ArrowRight aria-hidden className="size-4" /></>}</button>
        {selectedWorker && <button type="button" disabled={busy} onClick={() => chooseWorker(null)} className={styles.link}>Usa il PIN completo</button>}
      </form>
      </div>
      {salon === "repubblica" && !receptionMode && <SalonMusic />}
    </div>
  </section>;
}

function StaffPortrait({ worker, compact = false }: { worker: PinEntryWorker; compact?: boolean }) {
  const url = resolveDrivePhotoUrl(worker.photo_url);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return <div className={styles.portrait} data-compact={compact}>
    {url && failedUrl !== url ? <img src={url} alt={`Foto di ${worker.name}`} onError={() => setFailedUrl(url)} className="size-full object-cover object-top" /> : <span aria-label={`Foto non disponibile per ${worker.name}`}>{worker.name.split(/\s+/).map(part => part[0]).slice(0, 2).join("")}</span>}
  </div>;
}
