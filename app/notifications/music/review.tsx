"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Proposal } from "@/lib/salon-music";
export default function Review() {
  const [rows, setRows] = useState<Proposal[]>([]),
    [message, setMessage] = useState("Caricamento…"),
    [busy, setBusy] = useState(false);
  async function refresh() {
    try {
      const r = await fetch("/api/music-review", { cache: "no-store" });
      if (!r.ok) throw Error();
      const data: Proposal[] = await r.json();
      const key = new URLSearchParams(location.search).get("request");
      setRows(
        data.sort((a, b) => Number(b.key === key) - Number(a.key === key)),
      );
      setMessage(data.length ? "" : "Nessuna proposta.");
    } catch {
      setMessage("Richieste non disponibili. Verifica l’accesso.");
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  async function decide(key: string, approve: boolean) {
    setBusy(true);
    try {
      const r = await fetch("/api/music-review", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-staff-music": "1" },
        body: JSON.stringify({ key, approve }),
      });
      if (!r.ok && r.status !== 409) throw Error();
      await refresh();
    } catch {
      setMessage("Risposta non confermata. Ricarica la pagina.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6">
      <Link href="/notifications">← Notifiche</Link>
      <h1 className="text-2xl font-bold">Playlist · Repubblica</h1>
      <p role="status">{message}</p>
      {rows.map((x) => (
        <article key={x.key} className="space-y-3 rounded-2xl border p-5">
          <p>
            {x.name} ·{" "}
            {new Date(x.date).toLocaleString("it-IT", {
              timeZone: "Europe/Rome",
            })}
          </p>
          <a
            className="block text-lg font-semibold underline"
            href={"https://open.spotify.com/playlist/" + x.id}
            target="_blank"
            rel="noopener noreferrer"
          >
            {x.title} ↗
          </a>
          {x.status === "pending" ? (
            <div className="flex gap-3">
              <button
                className="rounded-xl bg-pink-800 px-4 py-3 text-white"
                disabled={busy}
                onClick={() => decide(x.key, true)}
              >
                Approva
              </button>
              <button
                className="rounded-xl border px-4 py-3"
                disabled={busy}
                onClick={() => decide(x.key, false)}
              >
                Rifiuta
              </button>
            </div>
          ) : (
            <strong>
              {x.status === "approved" ? "Approvata" : "Rifiutata"}
            </strong>
          )}
        </article>
      ))}
    </main>
  );
}
