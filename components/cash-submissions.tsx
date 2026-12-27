"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { History, Archive, RotateCcw, ArrowRight, CheckCircle2, ChevronDown, Clock3, X } from "lucide-react";
import { countedSubmission, version, type CashSubmission } from "@/lib/cash-archive";

const currency = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const euro = (value: number) => currency.format(value);
const difference = (value: number) => (value > 0 ? "+" : "") + euro(value);
const timestamp = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });

export function CashSubmissions({ date, rows, declared, expected }: {
  date: string;
  rows: CashSubmission[];
  declared: number;
  expected: number | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [selected, setSelected] = useState<CashSubmission | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const busy = saving || refreshing;
  if (!rows.length) return null;
  const active = rows.filter(row => !row.archive);
  const duplicates = active.length - new Set(active.map(row => row.locationId)).size;
  const atSite = (row: CashSubmission) => active.filter(item => item.locationId === row.locationId);
  const dateLabel = date.split("-").reverse().join("/");
  function choose(row: CashSubmission | null) {
    if (row) dialog.current?.showModal();
    else dialog.current?.close();
    setSelected(row);
    setReason("");
    setError("");
  }
  async function confirm(row: CashSubmission) {
    if (busy || !reason.trim()) return;
    setSaving(true);
    try {
      const response = await fetch("/api/cash/closings/archive", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: row.archive ? "restore" : "archive", id: row.id, locationId: row.locationId,
          date, key: row.archive?.key, expected: version(atSite(row)), reason, confirmed: true,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        setError(data.error || "Operazione non riuscita.");
        return;
      }
      choose(null);
      startTransition(() => router.refresh());
    } catch {
      setError("Non è stato possibile verificare l’esito. Aggiorna la pagina prima di riprovare.");
    } finally { setSaving(false); }
  }
  const sites = new Map<string, CashSubmission[]>();
  for (const row of rows) {
    const group = sites.get(row.locationId) ?? [];
    group.push(row);
    sites.set(row.locationId, group);
  }
  const current = selected && countedSubmission(atSite(selected));
  const after = selected && countedSubmission(selected.archive
    ? [...atSite(selected), selected] : atSite(selected).filter(item => item.id !== selected.id));
  const nextTotal = declared - (current?.amount ?? 0) + (after?.amount ?? 0);
  const delta = expected === null ? null : Math.round((declared - expected) * 100) / 100;

  return (
    <>
      <details className="cash-submissions" open={duplicates > 0 || rows.length > active.length}>
        <summary>
          <History className="size-5" />
          <span>Gestisci invii</span>
          {duplicates > 0 && <span className="cash-duplicate-link">{duplicates === 1 ? "1 duplicato" : `${duplicates} duplicati`}</span>}
          <ChevronDown className="ml-auto size-4" />
        </summary>
        <div className="cash-fold">
          <div className="cash-day-audit">
            <h3>Confronto giornaliero<small>Tutte le sedi · {dateLabel}</small></h3>
            <dl>
              <div><dt>Conteggiato</dt><dd>{euro(declared)}</dd></div>
              <div><dt>Netto Shopify</dt><dd>{expected === null ? "N.d." : euro(expected)}</dd></div>
              <div><dt>Scostamento</dt><dd className={delta ? "cash-warning" : ""}>{delta === null ? "—" : difference(delta)}</dd></div>
            </dl>
          </div>
          {Array.from(sites, ([siteId, group]) => {
            const counted = countedSubmission(atSite(group[0]));
            return (
              <div className="cash-site-history" key={siteId}>
                <div className="cash-site-title">
                  <h3>{group[0].location}</h3>
                  <span>{counted ? "Conta solo l’ultimo invio attivo." : "Nessuna chiusura attiva."}</span>
                </div>
                {group.map(row => {
                  const blocked = row.archive && row.archive.remaining !== version(atSite(row));
                  const included = row.id === counted?.id;
                  const label = row.archive ? "Ripristina" : "Archivia";
                  return (
                    <div className="cash-submission" key={row.archive?.key ?? row.id}>
                      <div className="cash-submission-data">
                        <span className="cash-signer">
                          <strong>{row.signer}</strong>
                          <time dateTime={row.created}>{timestamp.format(new Date(row.created))}</time>
                        </span>
                        <span className={included ? "cash-included" : "cash-excluded"}>
                          {included ? <CheckCircle2 /> : row.archive ? <Archive /> : <Clock3 />}
                          {row.archive ? "Archiviato" : included ? "Conteggiato" : "Non conteggiato"}
                        </span>
                        <strong className="cash-row-value">{euro(row.amount)}</strong>
                        <button type="button" disabled={busy || !!blocked} onClick={() => choose(row)}
                          aria-haspopup="dialog" aria-label={`${label} ${euro(row.amount)} · ${row.location} · ${timestamp.format(new Date(row.created))}`}>
                          {row.archive ? <RotateCcw /> : <Archive />}{label}
                        </button>
                      </div>
                      {row.archive && <p className="text-xs">Archiviato da {row.archive.actor} · {row.archive.reason}</p>}
                      {blocked && <p className="text-xs">Ripristino bloccato perché gli invii della sede sono cambiati.</p>}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </details>
      <dialog ref={dialog} className="cash-confirm" aria-labelledby="cash-confirm-heading"
        onCancel={event => { event.preventDefault(); if (!busy) choose(null); }}>
        {selected && (
          <>
            <div className="flex items-center justify-between gap-2">
              <h3 id="cash-confirm-heading">{selected.archive ? "Ripristina" : "Archivia"} l’invio da {euro(selected.amount)}</h3>
              <button type="button" className="cash-dismiss" aria-label="Chiudi" disabled={busy} onClick={() => choose(null)}><X /></button>
            </div>
            <p>{selected.location} · {dateLabel}</p>
            <p>{selected.signer} · {timestamp.format(new Date(selected.created))}</p>
            <div className="cash-impact">
              <div>Ora in sede<strong>{current ? euro(current.amount) : "Nessuna chiusura"}</strong></div>
              <ArrowRight aria-hidden />
              <div>Dopo la conferma<strong>{after ? euro(after.amount) : "Nessuna chiusura"}</strong></div>
            </div>
            <p>{!after ? "La sede resterà senza chiusura per questa data."
              : current?.id === after.id ? "L’importo conteggiato resta invariato."
              : `Verrà conteggiato l’invio del ${timestamp.format(new Date(after.created))}.`}</p>
            {expected !== null && <p className="mt-1">Scostamento previsto su tutte le sedi <strong>{difference(Math.round((nextTotal - expected) * 100) / 100)}</strong></p>}
            <label>Motivo obbligatorio
              <textarea rows={3} maxLength={500} required disabled={busy} value={reason} onChange={event => setReason(event.target.value)} />
            </label>
            {error && <p role="alert">{error}</p>}
            <div className="cash-confirm-actions">
              <button type="button" disabled={busy} onClick={() => choose(null)}>Annulla</button>
              <button type="button" disabled={busy || !reason.trim()} onClick={() => confirm(selected)}>
                {busy ? "Salvataggio…" : selected.archive ? "Conferma ripristino" : "Conferma archiviazione"}
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
