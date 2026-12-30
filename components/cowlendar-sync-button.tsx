"use client";

import { appointmentDateKey } from "@/lib/appointment-date";
import { Check, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

export function CowlendarSyncButton({ from, to, disabled }: { from: string; to: string; disabled?: boolean }) {
  const router = useRouter();
  const [refreshing, transition] = useTransition();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const pending = useRef(false);
  const busy = loading || refreshing;

  useEffect(() => {
    setMessage("");
    setSuccess(false);
  }, [from, to]);
  useEffect(() => {
    if (busy || (!message && !success)) return;
    const timer = setTimeout(() => { setMessage(""); setSuccess(false); }, 6000);
    return () => clearTimeout(timer);
  }, [busy, message, success]);

  async function sync() {
    if (pending.current || busy) return;
    pending.current = true;
    setLoading(true);
    setSuccess(false);
    setMessage("");
    try {
      const response = await fetch("/api/appointments/sync", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        signal: AbortSignal.timeout(60_000),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        setMessage(result.error || "Aggiornamento non riuscito.");
        return;
      }
      transition(() => router.refresh());
      setSuccess(true);
    } catch {
      setMessage("Cowlendar non raggiungibile. Riprova tra poco.");
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }

  const today = appointmentDateKey();
  if (today < from || today > to) return null;
  return <div className="flex flex-wrap items-center gap-2">
    <button type="button" onClick={sync} disabled={disabled || busy} aria-busy={busy}
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#efc2d5] bg-[#fff0f6] px-3 text-sm font-semibold text-[#81264f] hover:bg-[#ffdeec] disabled:opacity-70">
      {success && !busy ? <Check size={16} aria-hidden /> :
        <RefreshCw size={16} aria-hidden className={busy ? "motion-safe:animate-spin" : ""} />}
      <span aria-live="polite">{busy ? "Sincronizzo…" : success ? "Oggi aggiornato" : "Aggiorna oggi da Cowlendar"}</span>
    </button>
    {message && <span role="alert" className="max-w-60 text-xs font-medium text-red-800">{message}</span>}
  </div>;
}
