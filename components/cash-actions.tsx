"use client";

import {sumRecorded} from "@/lib/cash-week"
import {monthlyReport} from './finance/report'
import {Download} from 'lucide-react'
import type { CashGap } from "@/lib/cash-gaps";
import type { FormEvent, ReactNode } from "react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {useRouter} from "next/navigation"
import {VAULT_WITHDRAWAL_FIELD_IDS} from "@/lib/vault-withdrawal-form"
import { AlertTriangle, CalendarDays, ChevronDown, Camera, CheckCircle2, FilePlus2, LockKeyhole, Loader2, Plus, ReceiptText, Upload, WalletCards, X } from "lucide-react";
type CashLocation = {
  id: string;
  name: string;
};

type CashUser = {
  id: string;
  name: string;
  locationId: string | null;
};

type MonthWeekCloseSetting = {
  key: string;
  value: any;
};

function todayInputValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function monthIsStillOpen(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) return false;
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date() < new Date(year, monthNumber, 1);
}

function monthDisplayLabel(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) return month;
  const [year, monthNumber] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric" }).format(new Date(year, monthNumber - 1, 1));
}

function money(value: unknown) {
  const amount = Number(String(value ?? "0").replace(",", "."));
  return Number.isFinite(amount) ? amount : 0;
}

function parseDate(raw: unknown, fallback?: unknown) {
  const value = raw || fallback;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T00:00:00`);
  }
  return value ? new Date(value as string) : new Date();
}

function dateIsInMonth(date: Date, month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) return true;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}` === month;
}

function formatDay(date: Date) {
  return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function formatDateTime(value: unknown) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value as string));
}

function formatCurrency(value: number) {
  return value.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
}

const fieldClass = "mt-2 h-[52px] w-full rounded-sm border border-black/15 bg-white px-4 text-sm font-bold text-[#111017] outline-none [color-scheme:light] placeholder:text-black/30 transition focus:border-black focus:ring-1 focus:ring-black";
const textAreaClass = "mt-2 min-h-28 w-full resize-y rounded-sm border border-black/15 bg-white p-4 text-sm font-semibold text-[#111017] outline-none [color-scheme:light] placeholder:text-black/30 transition focus:border-black focus:ring-1 focus:ring-black";
const modalBackdropClass = "cashOverlay fixed inset-0 z-[1000] flex items-end justify-center bg-black/65 p-0 backdrop-blur-md sm:items-center sm:p-6";
const modalPanelClass = "cashDialog pointer-events-auto flex max-h-[100dvh] w-full flex-col overflow-hidden bg-[#F5F3EF] text-[#111111] shadow-[0_30px_100px_rgba(0,0,0,0.35)] sm:max-h-[92dvh] sm:rounded-sm";
const modalEyebrowClass = "text-[10px] font-black uppercase tracking-[0.28em] text-[#A74758]";
const modalLabelClass = "text-[10px] font-black uppercase tracking-[0.18em] text-black/45";
const secondaryButtonClass = "cancelCash inline-flex min-h-12 items-center justify-center border border-black/20 bg-transparent px-6 text-xs font-black uppercase tracking-[0.14em] text-black transition hover:border-black hover:bg-white disabled:opacity-40";
const primaryButtonClass = "confirmCash inline-flex min-h-12 items-center justify-center gap-2 bg-black px-7 text-xs font-black uppercase tracking-[0.14em] text-white transition hover:bg-[#292929] disabled:cursor-not-allowed disabled:opacity-40";

function CashModalPortal({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(children, document.body);
}

export function CashActions({
  selectedDay,
  today,
  gaps,
  month,
  monthClosed,
  weekKey,
  weekClosed = [],
  locations,
  users = [],
  allClosings = [],
  vaultWithdrawals = [],
  monthWeekCloses = [],
  isResponsible = false,
  userSedeId = null,
}: {
  selectedDay: string;
  today: string;
  gaps?: { rows: CashGap[]; totalCents: number; incomplete: boolean };
  month: string;
  monthClosed?: { closed_by_name?: string; closed_at?: string } | null;
  weekKey?: string;
  weekClosed?: any;
  locations: CashLocation[];
  users?: CashUser[];
  allClosings?: any[];
  vaultWithdrawals?: any[];
  monthWeekCloses?: MonthWeekCloseSetting[];
  isResponsible?: boolean;
  userSedeId?: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [locationId, setLocationId] = useState(() => locations[0]?.id ?? "");
  const [date, setDate] = useState(todayInputValue);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [receipt, setReceipt] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState("");
  const [manualLocationId, setManualLocationId] = useState(() => locations[0]?.id ?? "");
  const [manualUserId, setManualUserId] = useState("");
  const [manualDate, setManualDate] = useState(todayInputValue);
  const [manualWithdrawn, setManualWithdrawn] = useState("");
  const [manualFund, setManualFund] = useState("50");
  const [manualNotes, setManualNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [manualSaving, setManualSaving] = useState(false);
  const [closing, setClosing] = useState(false);

  const [error, setError] = useState("");
  const [manualError, setManualError] = useState("");
  const [monthCloseModalOpen, setMonthCloseModalOpen] = useState(false);

  useEffect(() => {
    if (!locationId && locations[0]?.id) setLocationId(locations[0].id);
    if (!manualLocationId && locations[0]?.id) setManualLocationId(locations[0].id);
  }, [locationId, locations, manualLocationId]);

  useEffect(() => {
    return () => {
      if (receiptPreview) URL.revokeObjectURL(receiptPreview);
    };
  }, [receiptPreview]);

  useEffect(() => {
    const hasOpenModal = open || manualOpen || monthCloseModalOpen;
    if (!hasOpenModal) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [manualOpen, monthCloseModalOpen, open]);

  const suggested = gaps?.rows.find(row => row.date === manualDate && row.locationId === manualLocationId);
  const alreadyClosed = allClosings.some(row => row.user_location_id === manualLocationId && row.answers?.cash_date === manualDate);
  const formatCents = (cents: number) => (cents / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" });
  function openManual(gap?: CashGap) {
    setManualLocationId(gap?.locationId ?? locations[0]?.id ?? "");
    setManualDate(gap?.date ?? selectedDay);
    setManualWithdrawn("");
    setManualFund("50");
    setManualUserId("");
    setManualNotes("");
    setManualError("");
    setManualOpen(true);
  }

  const manualUsers = users.filter((user) => !manualLocationId || !user.locationId || user.locationId === manualLocationId);
  const locationNameById = new Map(locations.map((location) => [location.id, location.name]));
  const selectedMonthLabel = monthDisplayLabel(month);
  const monthStillOpen = monthIsStillOpen(month);
  const monthClosingRows = allClosings
    .map((closing: any) => {
      const dateValue = parseDate(closing.answers?.cash_date || closing.date, closing.created_at);
      return {
        id: closing.id,
        date: dateValue,
        locationName: closing.user_location_name || closing.location?.name || locationNameById.get(closing.user_location_id) || "Sede non indicata",
        operator: closing.answers?._signature?.user_name || closing.user?.name || "Firma non indicata",
        amount: money(closing.answers?.cash_withdrawn || closing.withdrawn),
        fund: money(closing.answers?.cash_fund || closing.fund),
        notes: String(closing.answers?.cash_notes || closing.notes || ""),
      };
    })
    .filter((closing) => dateIsInMonth(closing.date, month))
    .sort((a, b) => b.date.getTime() - a.date.getTime());
  const monthVaultRows = vaultWithdrawals
    .map((withdrawal: any) => {
      const dateValue = parseDate(withdrawal.answers?.[VAULT_WITHDRAWAL_FIELD_IDS.date] || withdrawal.date, withdrawal.created_at);
      return {
        id: withdrawal.id,
        date: dateValue,
        locationName: withdrawal.user_location_name || withdrawal.location?.name || locationNameById.get(withdrawal.user_location_id) || "Sede non indicata",
        operator: withdrawal.answers?._signature?.user_name || withdrawal.user?.name || "Operatore",
        amount: money(withdrawal.answers?.[VAULT_WITHDRAWAL_FIELD_IDS.amount] || withdrawal.amount),
        reason: String(withdrawal.answers?.[VAULT_WITHDRAWAL_FIELD_IDS.reason] || withdrawal.reason || "Motivo non indicato"),
      };
    })
    .filter((withdrawal) => dateIsInMonth(withdrawal.date, month))
    .sort((a, b) => b.date.getTime() - a.date.getTime());
  const monthWeekCloseRows = monthWeekCloses
    .map((setting) => {
      const value = setting.value || {};
      const keyParts = setting.key.split(":");
      const locationIdFromKey = value.locationId || keyParts[1] || "";
      const weekParts = String(value.weekKey || "").split(":");
      const startDate = weekParts[0] ? parseDate(weekParts[0]) : null;
      const endDate = weekParts[1] ? parseDate(weekParts[1]) : startDate ? new Date(startDate) : null;
      if (endDate && !weekParts[1]) endDate.setDate(endDate.getDate() + 6);
      return {
        id: setting.key,
        locationName: value.location_name || locationNameById.get(locationIdFromKey) || "Sede non indicata",
        period: startDate && endDate ? `${formatDay(startDate)} - ${formatDay(endDate)}` : String(value.weekKey || "-"),
        closedBy: value.closed_by_name || "Operatore",
        closedAt: value.closed_at,
        bankDeposit: value.bank_deposit==null||value.bank_deposit===""?null:money(value.bank_deposit),
        pettyCash: value.petty_cash==null||value.petty_cash===""?null:money(value.petty_cash),
        withdrawals: money(value.withdrawals),
        notes: String(value.notes || ""),
      };
    })
    .sort((a, b) => new Date(b.closedAt || 0).getTime() - new Date(a.closedAt || 0).getTime());
  const monthClosingsTotal = monthClosingRows.reduce((sum, row) => sum + row.amount, 0);
  const monthVaultTotal = monthVaultRows.reduce((sum, row) => sum + Math.round(row.amount * 100), 0) / 100;


  async function saveWithdrawal(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setSaving(true);
    setError("");
    if (!receipt) {
      setSaving(false);
      setError("Carica la foto dello scontrino prima di salvare.");
      return;
    }
    const formData = new FormData();
    formData.append("locationId", locationId);
    formData.append("date", date);
    formData.append("amount", amount);
    formData.append("reason", reason);
    formData.append("receipt", receipt);
    const response = await fetch("/api/cash/vault-withdrawals", {
      method: "POST",
      body: formData,
    });
    const data = await response.json().catch(() => ({}));
    setSaving(false);
    if (!response.ok) {
      setError(data.error || "Errore durante il salvataggio.");
      return;
    }
    setOpen(false);
    setAmount("");
    setReason("");
    setReceipt(null);
    if (receiptPreview) URL.revokeObjectURL(receiptPreview);
    setReceiptPreview("");
    router.refresh();
  }


  const deposits=monthWeekCloseRows.map(r=>r.bankDeposit).filter(v=>v!=null)
  const reserves=monthWeekCloseRows.map(r=>r.pettyCash).filter(v=>v!=null)

  const displaySum=(values:number[])=>values.length?formatCurrency(sumRecorded(values) ?? 0):monthWeekCloseRows.length?"Non registrata":"—"
  const coverage=(values:number[])=>!monthWeekCloseRows.length?"Nessuna settimana chiusa":(values.length<monthWeekCloseRows.length?"Parziale · ":"")+values.length+" su "+monthWeekCloseRows.length+" settimane"
  function downloadMonth(){
    monthlyReport({label:selectedMonthLabel,closed:!!monthClosed,weeks:monthWeekCloseRows,days:monthClosingRows,costs:monthVaultRows,paid:displaySum(deposits),reserve:displaySum(reserves),paidInfo:coverage(deposits),reserveInfo:coverage(reserves),declared:monthClosingsTotal,spent:monthVaultTotal}).save("Paradise-"+month+".pdf")
  }
  async function closeMonth() {
    if(monthClosed||closing)return

    const confirmEarly = monthIsStillOpen(month);
    setClosing(true);
    const response = await fetch("/api/cash/close-month", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ month, confirmEarly }),
    });
    setClosing(false);
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      alert(data.error || "Errore durante la chiusura mese.");
      return;
    }
    setMonthCloseModalOpen(false);
    router.refresh();
  }



  async function saveManualClosing(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (manualSaving || alreadyClosed) return;
    setManualSaving(true);
    setManualError("");
    const response = await fetch("/api/cash/closings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locationId: manualLocationId,
        userId: manualUserId,
        date: manualDate,
        withdrawn: manualWithdrawn,
        fund: manualFund,
        notes: manualNotes,
      }),
    }).catch(() => null);
    if (!response) {
      setManualSaving(false);
      setManualError("Connessione interrotta. Verifica il registro prima di riprovare.");
      return;
    }
    const data = await response.json().catch(() => ({}));
    setManualSaving(false);
    if (!response.ok) {
      setManualError(data.error || "Errore durante il salvataggio.");
      return;
    }
    setManualOpen(false);
    setManualWithdrawn("");
    setManualFund("50");
    setManualNotes("");
    router.refresh();
  }

  return (
    <>
      {gaps && (gaps.rows.length > 0 || gaps.incomplete) && (
        <details id="chiusure-mancanti" className="cash-backlog w-full scroll-mt-6 border-b border-black/10 text-sm" open={gaps.incomplete}>
          <summary>
            <CalendarDays className="size-5 shrink-0" />
            <span className="flex-1 font-semibold">Chiusure mancanti ({gaps.rows.length})<small className="block font-normal">{selectedMonthLabel} · Netto Shopify atteso</small></span>
            <strong className="text-lg tabular-nums">{gaps.incomplete && !gaps.rows.length ? "—" : formatCents(gaps.totalCents)}</strong>
            <ChevronDown className="size-4 shrink-0" />
          </summary>
          {gaps.rows.length > 0 && (
            <div className="pb-2">
              <p className="mb-2 text-xs">Contanti Shopify al netto dei rimborsi per i giorni conclusi. Verifica il prelievo effettivo prima di salvare.</p>
              {gaps.rows.map(row => (
                <div key={row.locationId + row.date} className="cash-backlog-row">
                  <strong>{row.date.split("-").reverse().join("/")}</strong>
                  <span>{locationNameById.get(row.locationId)}</span>
                  <strong className="ml-auto">{formatCents(row.cents)}</strong>
                  <button type="button" className="min-h-11 rounded-lg border px-3 text-sm font-semibold hover:underline" onClick={() => openManual(row)}>
                    Registra chiusura
                  </button>
                </div>
              ))}
            </div>
          )}
          {gaps.incomplete && <p role="status">Confronto incompleto. Shopify non è disponibile o alcuni movimenti non sono associati a una sede verificata.</p>}
        </details>
      )}
    <div className="grid w-full grid-cols-2 gap-2 lg:flex lg:flex-wrap lg:w-auto">
      <button
        type="button"
        onClick={() => openManual()}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#91384D] px-3 text-sm font-semibold text-white transition-colors hover:bg-[#73263B]"
      >
        <FilePlus2 className="size-4" />
        Aggiungi chiusura
      </button>
      <button
        type="button"
        onClick={() => {setDate(selectedDay);setOpen(true)}}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-black/15 px-3 text-sm font-semibold hover:bg-black/5"
      >
        <Plus className="size-4" />
        Preleva cassaforte
      </button>
      <button
        type="button"
        onClick={() => {
          router.push("/cash?weekly=1&month="+month+"&day="+selectedDay);
        }}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-sm font-semibold hover:bg-black/5"
      >
        {(isResponsible && weekClosed.some((wc: any) => wc.locationId === userSedeId)) || (!isResponsible && weekClosed.length === locations.length && locations.length > 0) ? (
          <CheckCircle2 className="size-4 text-emerald-600" />
        ) : (
          <LockKeyhole className="size-4" />
        )}
        {isResponsible && weekClosed.some((wc: any) => wc.locationId === userSedeId) ? "Settimana chiusa" : "Chiusura settimana"}
      </button>
      <button
        type="button"
        onClick={() => {setMonthCloseModalOpen(true)}}
        disabled={closing}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-sm font-semibold hover:bg-black/5 disabled:opacity-50"
      >
        {monthClosed ? <CheckCircle2 className="size-4 text-emerald-600" /> : closing ? <Loader2 className="size-4 animate-spin" /> : <LockKeyhole className="size-4" />}
        {monthClosed ? "Mese chiuso" : "Chiusura mese"}
      </button>

      {monthCloseModalOpen ? (
        <CashModalPortal><div className={modalBackdropClass}>
          <div role="dialog" aria-modal="true" aria-labelledby="cashDialogTitle" className={`${modalPanelClass} monthlyPanel sm:max-w-6xl`}>
            <div className="flex shrink-0 items-start justify-between gap-6 border-b border-black/10 bg-white px-6 py-5 sm:px-8 sm:py-7">
              <div>
                <p className={modalEyebrowClass}>Controllo amministrativo · {selectedMonthLabel}</p>
                <h2 id="cashDialogTitle" className="mt-2 font-serif text-3xl leading-none sm:text-4xl">Chiusura del mese</h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-black/55">Tutte le sedi · {monthClosingRows.length} chiusure giornaliere · {monthWeekCloseRows.length} settimanali</p>
              </div>
              <button type="button" onClick={() => setMonthCloseModalOpen(false)} aria-label="Chiudi" className="grid size-11 shrink-0 place-items-center border border-black/15 bg-white text-black transition hover:bg-black hover:text-white">
                <X className="size-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-6 sm:px-8 sm:py-8">
              {monthStillOpen && !monthClosed ? (
                <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-800">
                  <AlertTriangle className="mt-0.5 size-5 shrink-0" />
                  <div>
                    <p className="text-sm font-black">Il mese non è ancora finito.</p>
                    <p className="mt-1 text-xs font-semibold">Puoi chiuderlo, ma fallo solo se sei sicura: la chiusura entrerà nello storico mensile.</p>
                  </div>
                </div>
              ) : null}

              <div className="monthSplit">
                <div className="monthLedger">
                  <h3>Totale versato</h3>
                  <strong>{displaySum(deposits)}</strong>
                  <small>{coverage(deposits)}</small>
                </div>
                <div className="monthLedger petty">
                  <h3>Piccola cassa</h3>
                  <strong>{displaySum(reserves)}</strong>
                  <small>{coverage(reserves)}</small>
                </div>
              </div>
              <p className="monthHint">I totali includono le settimane che terminano nel mese. Le spese sono già conteggiate nelle chiusure settimanali.</p>
              {monthWeekCloseRows.length>0 && (reserves.length<monthWeekCloseRows.length || deposits.length<monthWeekCloseRows.length) && <div role="alert">Dati incompleti. Gli importi mancanti sono indicati nel dettaglio delle settimane.</div>}
              <div className="monthFacts">
                <span>Dichiarato <b>{formatCurrency(monthClosingsTotal)}</b></span>
                <span>Spese e prelievi <b>{formatCurrency(monthVaultTotal)}</b></span>
                <span>Netto del mese <b>{formatCurrency(monthClosingsTotal-monthVaultTotal)}</b></span>
              </div>
              <MonthSection title="Chiusure settimanali">
                {monthWeekCloseRows.length === 0 ? (
                  <EmptyMonthMessage text="Nessuna chiusura settimanale salvata per questo mese." />
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-black/5">
                    <table className="w-full min-w-[760px] text-left text-xs">
                      <thead className="bg-[#FAF7F9] text-[10px] font-black uppercase tracking-[0.14em] text-black/40">
                        <tr>
                          <th className="px-4 py-3">Sede</th>
                          <th className="px-4 py-3">Periodo</th>
                          <th className="px-4 py-3">Chiusa da</th>
                          <th className="px-4 py-3 text-right">Versato</th><th className="px-4 py-3 text-right">Piccola cassa</th>
                          <th className="px-4 py-3 text-right">Spese</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/5">
                        {monthWeekCloseRows.map((row) => (
                          <tr key={row.id}>
                            <td className="px-4 py-3 font-black">{row.locationName}</td>
                            <td className="px-4 py-3 text-black/60">{row.period}</td>
                            <td className="px-4 py-3 text-black/60">{row.closedBy}<br /><span className="text-black/35">{formatDateTime(row.closedAt)}</span></td>
                            <td className="px-4 py-3 text-right font-black text-emerald-700">{row.bankDeposit==null?"—":formatCurrency(row.bankDeposit)}</td>
                            <td className="px-4 py-3 text-right">{row.pettyCash==null?"Non registrata":formatCurrency(row.pettyCash)}</td>
                            <td className="px-4 py-3 text-right font-black text-[#A74758]">-{formatCurrency(row.withdrawals)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </MonthSection>

              <MonthSection title="Chiusure giornaliere">
                {monthClosingRows.length === 0 ? (
                  <EmptyMonthMessage text="Nessuna chiusura giornaliera registrata per questo mese." />
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-black/5">
                    <table className="w-full min-w-[760px] text-left text-xs">
                      <thead className="bg-[#FAF7F9] text-[10px] font-black uppercase tracking-[0.14em] text-black/40">
                        <tr>
                          <th className="px-4 py-3">Data</th>
                          <th className="px-4 py-3">Sede</th>
                          <th className="px-4 py-3">Operatore</th>
                          <th className="px-4 py-3 text-right">Dichiarato</th>
                          <th className="px-4 py-3 text-right">Fondo</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/5">
                        {monthClosingRows.map((row) => (
                          <tr key={row.id}>
                            <td className="px-4 py-3 font-bold capitalize">{formatDay(row.date)}</td>
                            <td className="px-4 py-3 text-black/60">{row.locationName}</td>
                            <td className="px-4 py-3 text-black/60">{row.operator}</td>
                            <td className="px-4 py-3 text-right font-black text-emerald-700">{formatCurrency(row.amount)}</td>
                            <td className="px-4 py-3 text-right font-black">{formatCurrency(row.fund)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </MonthSection>

              <MonthSection title="Transazioni / spese / prelievi">
                {monthVaultRows.length === 0 ? (
                  <EmptyMonthMessage text="Nessuna spesa o prelievo registrato per questo mese." />
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-black/5">
                    <table className="w-full min-w-[760px] text-left text-xs">
                      <thead className="bg-[#FAF7F9] text-[10px] font-black uppercase tracking-[0.14em] text-black/40">
                        <tr>
                          <th className="px-4 py-3">Data</th>
                          <th className="px-4 py-3">Sede</th>
                          <th className="px-4 py-3">Motivo</th>
                          <th className="px-4 py-3">Operatore</th>
                          <th className="px-4 py-3 text-right">Importo</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/5">
                        {monthVaultRows.map((row) => (
                          <tr key={row.id}>
                            <td className="px-4 py-3 font-bold capitalize">{formatDay(row.date)}</td>
                            <td className="px-4 py-3 text-black/60">{row.locationName}</td>
                            <td className="px-4 py-3 text-black/65">{row.reason}</td>
                            <td className="px-4 py-3 text-black/50">{row.operator}</td>
                            <td className="px-4 py-3 text-right font-black text-[#A74758]">-{formatCurrency(row.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </MonthSection>
            </div>

            <div className="flex shrink-0 flex-col-reverse gap-3 border-t border-black/10 bg-white px-6 py-4 sm:flex-row sm:justify-end sm:px-8">
              <button type="button" className="monthPdf" onClick={downloadMonth}><Download size={17}/>Scarica PDF</button>
              <button type="button" onClick={() => setMonthCloseModalOpen(false)} className={secondaryButtonClass}>
                Annulla
              </button>
              <button
                type="button"
                onClick={closeMonth}
                disabled={closing||!!monthClosed}
                className={primaryButtonClass}
              >
                {closing ? <Loader2 className="size-4 animate-spin" /> : <LockKeyhole className="size-4" />}
                {monthClosed?"Mese chiuso":"Conferma chiusura mese"}
              </button>
            </div>
          </div>
        </div></CashModalPortal>
      ) : null}

      {open ? (
        <CashModalPortal><div className={modalBackdropClass}>
          <form onSubmit={saveWithdrawal} role="dialog" aria-modal="true" aria-labelledby="cashDialogTitle" className={`${modalPanelClass} sm:max-w-5xl`}>
            <div className="flex shrink-0 items-start justify-between gap-6 border-b border-black/10 bg-white px-6 py-5 sm:px-8 sm:py-7">
              <div>
                <p className={modalEyebrowClass}>Cassaforte · Nuovo movimento</p>
                <h2 id="cashDialogTitle" className="mt-2 font-serif text-3xl leading-none sm:text-4xl">Nuovo prelievo</h2>
                <p className="mt-3 max-w-xl text-sm leading-6 text-black/55">Registra il prelievo, indica la motivazione e allega il documento che ne certifica l’uscita.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Chiudi" className="grid size-11 shrink-0 place-items-center border border-black/15 bg-white text-black transition hover:bg-black hover:text-white">
                <X className="size-5" />
              </button>
            </div>

            <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[1.15fr_0.85fr]">
              <div className="space-y-5 px-6 py-6 sm:px-8 sm:py-8 lg:border-r lg:border-black/10">
              {locations.length === 0 ? (
                <p className="border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">Nessun salone attivo disponibile per registrare il prelievo.</p>
              ) : null}
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                <span className={modalLabelClass}>Salone / cassaforte</span>
                <select
                  value={locationId}
                  onChange={(event) => setLocationId(event.target.value)}
                  className={fieldClass}
                  style={{ color: "#111017", WebkitTextFillColor: "#111017", backgroundColor: "#ffffff" }}
                >
                  <option value="" disabled>Seleziona salone</option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id} className="text-[#111017]">
                      {location.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={modalLabelClass}>Giorno prelievo</span>
                <input
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                  type="date"
                  className={fieldClass}
                  style={{ color: "#111017", WebkitTextFillColor: "#111017", backgroundColor: "#ffffff" }}
                />
              </label>
              <label className="block">
                <span className={modalLabelClass}>Somma prelevata (€)</span>
                <input
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  placeholder="0.00"
                  className={fieldClass}
                  style={{ color: "#111017", WebkitTextFillColor: "#111017", backgroundColor: "#ffffff" }}
                />
              </label>
              <label className="block sm:col-span-2">
                <span className={modalLabelClass}>Motivo del prelievo</span>
                <textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  rows={4}
                  placeholder="Esempio: pagamento fornitore, acquisto urgente, anticipo..."
                  className={textAreaClass}
                  style={{ color: "#111017", WebkitTextFillColor: "#111017", backgroundColor: "#ffffff" }}
                />
              </label>
              </div>
              {error ? <p className="border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">{error}</p> : null}
              </div>

              <div className="flex flex-col bg-[#EDE9E2] px-6 py-6 sm:px-8 sm:py-8">
                <div>
                <span className={modalLabelClass}>Documento giustificativo *</span>
                <p className="mt-2 text-sm leading-6 text-black/55">Fotografa lo scontrino o carica un’immagine leggibile. Il documento resterà collegato al movimento.</p>
                {receiptPreview ? (
                  <div className="mt-5 overflow-hidden border border-black/15 bg-white">
                    <img src={receiptPreview} alt="Anteprima scontrino" className="h-52 w-full object-contain sm:h-64" />
                  </div>
                ) : (
                  <div className="mt-5 grid h-52 place-items-center border border-dashed border-black/25 bg-white/70 text-center text-sm font-semibold text-black/45 sm:h-64">
                    <div>
                      <Camera className="mx-auto mb-3 size-7 stroke-[1.5]" />
                      <span className="block font-black text-black/70">Nessun documento caricato</span>
                      <span className="mt-1 block text-xs font-medium">JPG, PNG o WEBP · massimo 10 MB</span>
                    </div>
                  </div>
                )}
                <label className="mt-4 flex min-h-12 cursor-pointer items-center justify-center gap-2 border border-black bg-transparent px-4 text-xs font-black uppercase tracking-[0.12em] text-black transition hover:bg-black hover:text-white">
                  <Upload className="size-4" />
                  {receipt ? "Sostituisci foto" : "Carica foto scontrino"}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (!file) return;
                      if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024) {
                        setError("Scegli una foto valida fino a 10 MB.");
                        event.currentTarget.value = "";
                        return;
                      }
                      if (receiptPreview) URL.revokeObjectURL(receiptPreview);
                      setReceipt(file);
                      setReceiptPreview(URL.createObjectURL(file));
                      setError("");
                      event.currentTarget.value = "";
                    }}
                  />
                </label>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 flex-col-reverse gap-3 border-t border-black/10 bg-white px-6 py-4 sm:flex-row sm:justify-end sm:px-8">
              <button type="button" onClick={() => setOpen(false)} className={secondaryButtonClass}>Annulla</button>
              <button type="submit" disabled={saving || !locationId || !receipt || locations.length === 0} className={primaryButtonClass}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                Registra prelievo
              </button>
            </div>
          </form>
        </div></CashModalPortal>
      ) : null}

      {manualOpen ? (
        <CashModalPortal><div className={modalBackdropClass}>
          <form onSubmit={saveManualClosing} role="dialog" aria-modal="true" aria-labelledby="cashDialogTitle" className={`${modalPanelClass} sm:max-w-4xl`}>
            <div className="flex shrink-0 items-start justify-between gap-6 border-b border-black/10 bg-white px-6 py-5 sm:px-8 sm:py-7">
              <div>
                <p className={modalEyebrowClass}>Cassa · Rettifica amministrativa</p>
                <h2 id="cashDialogTitle" className="mt-2 font-serif text-3xl leading-none sm:text-4xl">Aggiungi chiusura</h2>
                <p className="mt-3 max-w-xl text-sm leading-6 text-black/55">Scegli la sede, la data e chi ha effettuato la chiusura.</p>
              </div>
              <button type="button" onClick={() => setManualOpen(false)} aria-label="Chiudi" className="grid size-11 shrink-0 place-items-center border border-black/15 bg-white text-black transition hover:bg-black hover:text-white">
                <X className="size-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-8 sm:py-8">
              <div className="dailyFields grid">
              <label className="block">
                <span className={modalLabelClass}>Salone</span>
                <select
                  value={manualLocationId}
                  onChange={(event) => {
                    setManualLocationId(event.target.value);
                    setManualWithdrawn("");
                    setManualError("");
                    setManualUserId("");
                  }}
                  className={fieldClass}
                  style={{ color: "#111017", WebkitTextFillColor: "#111017", backgroundColor: "#ffffff" }}
                >
                  <option value="" disabled>Seleziona salone</option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>{location.name}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={modalLabelClass}>Lavoratore responsabile</span>
                <select
                  value={manualUserId}
                  onChange={(event) => setManualUserId(event.target.value)}
                  className={fieldClass}
                  style={{ color: "#111017", WebkitTextFillColor: "#111017", backgroundColor: "#ffffff" }}
                >
                  <option value="" disabled>Seleziona lavoratore</option>
                  {manualUsers.map((user) => (
                    <option key={user.id} value={user.id}>{user.name}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={modalLabelClass}>Data chiusura</span>
                <input value={manualDate} required max={today} onChange={(event) => { setManualDate(event.target.value); setManualWithdrawn(""); setManualError(""); }} type="date" className={fieldClass} />
              </label>
                <label className="block">
                  <span className={modalLabelClass}>Importo dichiarato (€)</span>
                  <input required min="0" value={manualWithdrawn} onChange={(event) => setManualWithdrawn(event.target.value)} type="number" inputMode="decimal" step="0.01" placeholder="0.00" className={fieldClass} />
                </label>
                <label className="block">
                  <span className={modalLabelClass}>Fondo cassa (€)</span>
                  <input required min="0" value={manualFund} onChange={(event) => setManualFund(event.target.value)} type="number" inputMode="decimal" step="0.01" placeholder="50.00" className={fieldClass} />
                </label>
              <label className="block sm:col-span-2">
                <span className={modalLabelClass}>Nota amministrativa</span>
                <textarea value={manualNotes} onChange={(event) => setManualNotes(event.target.value)} rows={3} placeholder="Aggiungi una nota sulla chiusura…" className={textAreaClass} />
              </label>
              {suggested && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FAF7F9] p-3 text-sm sm:col-span-2">
                  <span>Netto Shopify atteso <strong>{formatCents(suggested.cents)}</strong></span>
                  <button type="button" className="min-h-11 font-bold underline" onClick={() => setManualWithdrawn((suggested.cents / 100).toFixed(2))}>Usa importo Shopify</button>
                  {manualWithdrawn && <p className="w-full">Differenza dichiarata <strong>{formatCents(Math.round(Number(manualWithdrawn) * 100) - suggested.cents)}</strong></p>}
                </div>
              )}
              {alreadyClosed && <p role="alert" className="sm:col-span-2">Chiusura già presente. Per correggerla usa “Modifica importo”.</p>}
              {manualError ? <p className="border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700 sm:col-span-2">{manualError}</p> : null}
              </div>
            </div>

            <div className="flex shrink-0 flex-col-reverse gap-3 border-t border-black/10 bg-white px-6 py-4 sm:flex-row sm:justify-end sm:px-8">
              <button type="button" onClick={() => setManualOpen(false)} className={secondaryButtonClass}>Annulla</button>
              <button type="submit" disabled={manualSaving || alreadyClosed || !manualLocationId || !manualUserId || !manualWithdrawn || !manualFund || !manualDate || manualDate > today} className={primaryButtonClass}>
                {manualSaving ? <Loader2 className="size-4 animate-spin" /> : null}
                Salva chiusura
              </button>
            </div>
          </form>
        </div></CashModalPortal>
      ) : null}

    </div>
    </>
  );
}

function MonthSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="monthDetail"><h3>{title}</h3>{children}</section>
  );
}

function EmptyMonthMessage({ text }: { text: string }) {
  return (
    <p className="rounded-2xl border border-dashed border-black/10 bg-[#FAF7F9] px-4 py-3 text-sm font-semibold text-black/40">
      {text}
    </p>
  );
}
