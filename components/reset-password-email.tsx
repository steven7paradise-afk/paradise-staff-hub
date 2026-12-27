"use client";
import { useState } from "react";

export function ResetPasswordEmail({ id, email, enabled }: { id: string; email: string; enabled: boolean }) {
  const [state, setState] = useState<"idle" | "confirm" | "busy" | "sent">("idle");
  const [error, setError] = useState("");
  async function send() {
    if (!enabled || state !== "confirm") return;
    setState("busy");
    setError("");
    try {
      const response = await fetch(`/api/employees/${encodeURIComponent(id)}/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Staff-Action": "reset-password" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json();
      if (response.ok && result.success) return setState("sent");
      setError(result.error || "Invio non riuscito.");
    } catch { setError("Invio non confermato. Controlla la connessione."); }
    setState("idle");
  }
  return <section className="space-y-2 rounded-2xl bg-pink-50 p-4 text-sm text-neutral-900 dark:bg-neutral-800 dark:text-white">
    <strong>Password My Paradise</strong>
    <p className="break-all">{email}</p>
    {!enabled || !email ? <p>Serve un account attivo con email salvata.</p> :
      state === "sent" ? <p role="status">Email inviata. Il link è valido per 30 minuti.</p> :
      <>
        {state === "confirm" && <p>Inviare il link personale a questo indirizzo? La password attuale resta valida fino al cambio.</p>}
        <button type="button" className="min-h-11 rounded-2xl bg-[#f6bed9] px-4 font-bold text-[#321527]"
          disabled={state === "busy"} onClick={() => state === "idle" ? setState("confirm") : void send()}>
          {state === "idle" ? "Invia email per reimpostare la password" : state === "busy" ? "Invio…" : "Conferma invio"}
        </button>
        {state === "confirm" && <button type="button" className="min-h-11 px-3" onClick={() => setState("idle")}>Annulla</button>}
      </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
