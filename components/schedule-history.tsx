"use client";

import { History, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui";

type Change = {
  id: string; origin: string; worker: string; author: string; day: string;
  stamp: string; was: string | null; now_is: string | null;
};

export function ScheduleHistory({ site, name, month }: { site: string; name: string; month: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<{rows: Change[]; more: boolean; page: number}>();
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);

  async function load(page: number) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setFailed(false);
    setData(undefined);
    try {
      const query = new URLSearchParams({ location: site, month, page: String(page) });
      const response = await fetch("/api/schedules/history?" + query, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!controller.signal.aborted) {
        setData({ ...result, page });
        list.current?.scrollTo(0, 0);
      }
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    }
  }

  return <>
    <Button type="button" variant="soft" className="shrink-0 sm:ml-auto" disabled={!site}
      onClick={() => { dialog.current?.showModal(); void load(0); }}>
      <History className="size-4" aria-hidden />Storico modifiche
    </Button>
    <dialog ref={dialog} aria-labelledby="history-title" onClose={() => pending.current?.abort()}
      className="m-auto w-[min(94vw,38rem)] rounded-3xl bg-white text-neutral-900 shadow-2xl backdrop:bg-black/40 dark:bg-neutral-900 dark:text-white">
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex items-center justify-between border-b border-current/10 p-5">
          <div><h2 className="text-xl font-bold" id="history-title">Storico modifiche</h2>
            <p className="text-sm opacity-70">{name} · {new Date(month+"-01T12:00Z").toLocaleDateString("it-IT", {month:"long",year:"numeric"})}</p></div>
          <Button variant="soft" aria-label="Chiudi" onClick={() => dialog.current?.close()}><X className="size-4" /></Button>
        </header>
        <div ref={list} aria-live="polite" className="divide-y divide-current/10 overflow-y-auto overscroll-contain px-5 text-sm">
          {failed ? <p className="py-6">Storico non disponibile. <button className="underline" onClick={() => load(0)}>Riprova</button></p>
            : !data ? <p className="py-6">Caricamento…</p>
            : !data.rows.length ? <p className="py-6">Nessuna modifica registrata per i turni di questo mese.</p>
            : data.rows.map(row => <article key={row.origin+row.id} className="space-y-2 py-4">
              <p className="text-xs opacity-75">{row.stamp} · {row.origin}</p>
              <p><strong>{row.worker}</strong> · {row.day}</p>
              <p className="rounded-xl bg-neutral-100 p-3 dark:bg-white/10">
                {row.was || "Nessun turno"} → <strong>{row.now_is || "Nessun turno"}</strong>
              </p>
              <p>{!row.was ? "Inserito" : !row.now_is ? "Eliminato" : "Modificato"} da <strong>{row.author}</strong></p>
            </article>)}
        </div>
        {data && (data.page > 0 || data.more) && <footer className="flex items-center justify-between border-t border-current/10 p-4">
          <Button variant="soft" disabled={!data.page} onClick={() => load(data.page-1)}>Precedente</Button>
          {data.page+1}
          <Button variant="soft" disabled={!data.more} onClick={() => load(data.page+1)}>Successiva</Button>
        </footer>}
      </div>
    </dialog>
  </>;
}
