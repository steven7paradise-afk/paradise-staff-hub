import {CashFilters} from "@/components/finance/filters"
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CalendarDays,
  Clock3,
  Vault,
  ArrowLeftRight,
  ShoppingBag,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Coins,
  CreditCard,
  MapPin,
  TrendingUp,
  ShieldCheck,
  Store,
  UserRound,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { CashSubmissions } from "@/components/cash-submissions";
import { archivePrefix, isCashAdmin, readArchive, submission, type CashSubmission } from "@/lib/cash-archive";
import { CashActions } from "@/components/cash-actions";
import { Weekly } from "@/components/finance/weekly";
import { weeklyData } from "@/lib/weekly-data";
import { CashReviewActions } from "@/components/cash-review-actions";
import { CashClosingAmountEditor } from "@/components/cash-closing-amount-editor";
import "./cash.css";
import { CashArtwork } from "@/components/cash-artwork";
import { CashCalendar } from "@/components/cash-calendar";
import { missingCashClosings } from "@/lib/cash-gaps";
import { cashPeriod, cashDayHref } from "@/lib/cash-navigation";
import { CashDaySelector } from "@/components/cash-day-selector";
import {
  CASH_CLOSING_FIELD_IDS,
  ensureCashClosingForm,
} from "@/lib/cash-closing-form";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canAccessForUser, canEditForUser, type Role } from "@/lib/roles";
import { cashDateInput } from "@/lib/cash-records";
import { VAULT_WITHDRAWAL_FIELD_IDS } from "@/lib/vault-withdrawal-form";
import { calculateClockHours } from "@/lib/work-hours";
import { getShopifyPaymentRegister, getShopifyRevenueRange } from "@/lib/shopify-payment-register";

export const dynamic = "force-dynamic";

function monthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function dayKey(date: Date) {
  return `${monthKey(date)}-${String(date.getDate()).padStart(2, "0")}`;
}

function romeDayKey(date: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getMondayDate(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  return new Date(d.setDate(diff));
}

function getWeekKey(date: Date): string {
  const monday = getMondayDate(date);
  const yyyy = monday.getFullYear();
  const mm = String(monday.getMonth() + 1).padStart(2, "0");
  const dd = String(monday.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function dateFromDayKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return new Date(`${value}T00:00:00.000Z`);
}

function moneyValue(value: unknown) {
  const amount = Number(String(value ?? "0").replace(",", "."));
  return Number.isFinite(amount) ? amount : 0;
}

function formatMoney(value: number) {
  return value.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
}

function answer(response: any, key: string) {
  return (response.answers as any)?.[key];
}

function cashDate(response: any) {
  return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short", year: "numeric" }).format(cashAccountingDate(response));
}

function cashAccountingDate(response: any) {
  const raw = answer(response, CASH_CLOSING_FIELD_IDS.date);
  if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T00:00:00`);
  }
  return new Date(response.created_at);
}

function vaultAccountingDate(response: any) {
  const raw = answer(response, VAULT_WITHDRAWAL_FIELD_IDS.date);
  if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T00:00:00`);
  }
  return new Date(response.created_at);
}

function signatureName(response: any) {
  return (response.answers as any)?._signature?.user_name || response.user?.name || "Firma non indicata";
}

function latestClosingsByLocationDay(responses: any[]) {
  const byLocationDay = new Map<string, any>();
  responses.forEach((response) => {
    const locationKey = response.user_location_id || response.user_location_name || response.id;
    const key = `${locationKey}:${dayKey(cashAccountingDate(response))}`;
    const current = byLocationDay.get(key);
    if (!current || new Date(response.created_at) > new Date(current.created_at)) {
      byLocationDay.set(key, response);
    }
  });
  return Array.from(byLocationDay.values()).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

function cashClosingRecordToResponse(record: any) {
  return {
    id: record.id,
    user_id: record.user_id,
    user_role: record.signature_role ?? record.user?.role ?? "DIPENDENTE",
    user_location_id: record.location_id,
    user_location_name: record.location?.name ?? null,
    answers: {
      [CASH_CLOSING_FIELD_IDS.date]: cashDateInput(record.date),
      [CASH_CLOSING_FIELD_IDS.withdrawn]: record.withdrawn,
      [CASH_CLOSING_FIELD_IDS.fund]: record.fund,
      [CASH_CLOSING_FIELD_IDS.notes]: record.notes ?? "",
      _signature: {
        user_id: record.user_id,
        user_name: record.signature_name,
        user_role: record.signature_role,
        signed_at: record.signed_at?.toISOString?.() ?? record.signed_at,
      },
    },
    created_at: record.created_at,
    updated_at: record.updated_at,
    user: record.user,
    location: record.location,
    review: record.review ?? null,
  };
}

function cashReview(response: any) {
  return response.review ?? { status: "DA_CONTROLLARE", note: "" };
}

function cashReviewLabel(status?: string) {
  if (status === "CORRETTO") return "Corretto";
  if (status === "ERRORE") return "Errore";
  return "Da controllare";
}

function cashReviewClass(status?: string) {
  if (status === "CORRETTO") return "bg-emerald-50 text-emerald-700";
  if (status === "ERRORE") return "bg-red-50 text-red-700";
  return "bg-amber-50 text-amber-700";
}

function vaultWithdrawalRecordToResponse(record: any) {
  return {
    id: record.id,
    user_id: record.user_id,
    user_role: record.signature_role ?? record.user?.role ?? "ADMIN",
    user_location_id: record.location_id,
    user_location_name: record.location?.name ?? null,
    answers: {
      [VAULT_WITHDRAWAL_FIELD_IDS.date]: cashDateInput(record.date),
      [VAULT_WITHDRAWAL_FIELD_IDS.amount]: record.amount,
      [VAULT_WITHDRAWAL_FIELD_IDS.reason]: record.reason,
      [VAULT_WITHDRAWAL_FIELD_IDS.receipt]: record.receipt_path
        ? {
            url: `/api/cash/vault-withdrawals/${record.id}/receipt`,
            name: record.receipt_name || "Scontrino",
          }
        : null,
      _vault_withdrawal: true,
      _signature: {
        user_id: record.user_id,
        user_name: record.signature_name,
        user_role: record.signature_role,
        signed_at: record.signed_at?.toISOString?.() ?? record.signed_at,
      },
    },
    created_at: record.created_at,
    updated_at: record.updated_at,
    user: record.user,
    location: record.location,
  };
}

export default async function CashDashboardPage(props: { searchParams: Promise<{ weekly?: string; month?: string; day?: string; vault?: string; movements?: string }> }) {
  const searchParams = await props.searchParams;
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const role = session.user.role as Role;
  const canEditClosingAmount = ["ZERO", "SUPER_ADMIN", "ADMIN"].includes(role);
  const showAllVaultWithdrawals = searchParams.vault === "all";
  const movementFilter = searchParams.movements === "pending" || searchParams.movements === "closings" || searchParams.movements === "discrepancies"
    ? searchParams.movements : "all";
  const vaultFilter = showAllVaultWithdrawals ? "&vault=all" : "";
  const movementQuery = movementFilter === "all" ? "" : `&movements=${movementFilter}`;
  const filters = movementQuery + vaultFilter;

  const accessUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, role: true, mansione: true, access_list: true }
  });

  const canAccessPage = accessUser 
    ? await canAccessForUser(prisma, "/cash", accessUser)
    : role !== "DIPENDENTE";

  if (!canAccessPage) redirect("/dashboard");

  await ensureCashClosingForm(session.user.id);

  const todayKey = romeDayKey(new Date());
  const { selectedDayKey, selectedMonth, yesterdayKey } = cashPeriod(todayKey, searchParams.month, searchParams.day);
  const start = new Date(selectedMonth + "-01T00:00:00");
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
  const isResponsible = false;
  const cashQueryBase = `month=${selectedMonth}&day=${selectedDayKey}`;
  const prevMonth = new Date(start);
  prevMonth.setMonth(prevMonth.getMonth() - 1);
  const nextMonth = new Date(start);
  nextMonth.setMonth(nextMonth.getMonth() + 1);
  const trendStart = new Date(start);
  trendStart.setMonth(trendStart.getMonth() - 5);
  const selectedDayStart = dateFromDayKey(selectedDayKey)!;
  const canArchive = !!accessUser && isCashAdmin(role) && isCashAdmin(accessUser.role)
    && await canEditForUser(prisma, "/cash", accessUser);
  const selectedDayEnd = new Date(selectedDayStart);
  selectedDayEnd.setUTCDate(selectedDayEnd.getUTCDate() + 1);

  const weekKey = getWeekKey(selectedDayStart);

  if(searchParams.weekly==="1" && accessUser && ["ZERO","SUPER_ADMIN","ADMIN","RESPONSABILE"].includes(accessUser.role)){
    const data=await weeklyData(accessUser.role==="RESPONSABILE"?session.user.sedeId||"none":null)
    return <Weekly {...data} weekKey={weekKey} back={`/cash?${cashQueryBase}`}/>
  }
  const [locations, cashClosingRows, vaultWithdrawalRows, monthClose, selectedDayLogs, users, allWeekCloses, scheduleEntries, allMonthCloses] = await Promise.all([
    prisma.location.findMany({
      where: {
        active: true,
        ...(isResponsible ? { id: session.user.sedeId ?? undefined } : {}),
      },
      orderBy: { name: "asc" },
    }),
    prisma.cashClosing.findMany({
      where: {
        date: { gte: trendStart, lt: end },
        ...(isResponsible ? { location_id: session.user.sedeId ?? undefined } : {}),
      },
      include: { user: true, location: true },
      orderBy: [{ created_at: "desc" }, { id: "desc" }],
    }),
    prisma.cashVaultWithdrawal.findMany({
      where: {
        date: { gte: trendStart, lt: end },
        ...(isResponsible ? { location_id: session.user.sedeId ?? undefined } : {}),
      },
      include: { user: true, location: true },
      orderBy: { created_at: "desc" },
    }),
    prisma.cashMonthClose.findUnique({ where: { month: selectedMonth } }).catch(() => null),
    prisma.attendanceLog.findMany({
      where: {
        date: { gte: selectedDayStart, lt: selectedDayEnd },
        ...(isResponsible ? { location_id: session.user.sedeId ?? undefined } : {}),
        user: { role: { notIn: ["ZERO", "SUPER_ADMIN"] }, active: true },
      },
      include: { user: true, location: true, device: true },
      orderBy: [{ location: { name: "asc" } }, { timestamp: "asc" }],
    }),
    prisma.user.findMany({
      where: {
        active: true,
        role: { notIn: ["ZERO", "SUPER_ADMIN"] },
        ...(isResponsible ? { sede_id: session.user.sedeId ?? undefined } : {}),
      },
      select: { id: true, name: true, sede_id: true },
      orderBy: { name: "asc" },
    }),
    prisma.setting.findMany({
      where: { key: { startsWith: "cash_week_close:" } },
    }).catch(() => []),
    prisma.scheduleEntry.findMany({
      where: {
        date: { gte: selectedDayStart, lt: selectedDayEnd },
      },
    }),
    prisma.cashMonthClose.findMany().catch(() => []),
  ]);

  const submissions: CashSubmission[] = [];
  if (canArchive) {
    for (const row of cashClosingRows) {
      if (cashDateInput(row.date) === selectedDayKey) submissions.push(submission(row, row.location.name));
    }
    const archived = await prisma.setting.findMany({ where: { key: { startsWith: archivePrefix(selectedDayKey) } } });
    for (const entry of archived) {
      const item = readArchive(entry.value);
      if (item) submissions.push({
        ...submission(item.record, item.location),
        archive: { key: entry.key, actor: item.actor, reason: item.reason, remaining: item.remaining },
      });
    }
  }

  const paymentRows = await getShopifyPaymentRegister({
    start,
    end,
    locationId: isResponsible ? session.user.sedeId : null,
  });

  const closingReviewRows = cashClosingRows.length
    ? await prisma.setting.findMany({
        where: {
          key: { in: cashClosingRows.map((record) => `cash_closing_review:${record.id}`) },
        },
      })
    : [];
  const reviewMap = new Map(
    closingReviewRows.map((setting) => [setting.key.replace("cash_closing_review:", ""), setting.value])
  );
  const closingRecords = cashClosingRows
    .map((record) => ({ ...record, review: reviewMap.get(record.id) ?? { status: "DA_CONTROLLARE", note: "" } }))
    .map(cashClosingRecordToResponse);
  const vaultWithdrawalRecords = vaultWithdrawalRows.map(vaultWithdrawalRecordToResponse);
  const trendClosingRecords = closingRecords;
  const trendVaultWithdrawalRecords = vaultWithdrawalRecords;

  const vaultWithdrawals = vaultWithdrawalRecords.filter((response) => {
    const accountingDate = vaultAccountingDate(response);
    return accountingDate >= start && accountingDate < end;
  });
  const visibleVaultWithdrawals = vaultWithdrawals;


  const responses = latestClosingsByLocationDay(closingRecords.filter((response) => {
    const accountingDate = cashAccountingDate(response);
    return accountingDate >= start && accountingDate < end;
  }));

  // Compare Shopify against exactly the period covered by the declared cash
  // closings. The previous month-end query also included sales made after the
  // latest closing, creating a false discrepancy during the current month.
  const latestDeclaredDay = responses.reduce<Date | null>((latest, response) => {
    const date = cashAccountingDate(response);
    return !latest || date > latest ? date : latest;
  }, null);
  const shopifyComparisonEnd = latestDeclaredDay ? new Date(latestDeclaredDay) : new Date(start);
  shopifyComparisonEnd.setDate(shopifyComparisonEnd.getDate() + (latestDeclaredDay ? 1 : 0));
  // Include completed days after the last closing for the admin backlog only.
  const comparisonEnd = dayKey(shopifyComparisonEnd);
  const completedEnd = todayKey < dayKey(end) ? todayKey : dayKey(end);
  const exportEnd = canEditClosingAmount && completedEnd > comparisonEnd ? completedEnd : comparisonEnd;
  const shopifyRevenue = await getShopifyRevenueRange(dayKey(start), exportEnd, canEditClosingAmount);
  const gaps = canEditClosingAmount ? missingCashClosings(shopifyRevenue, locations, cashClosingRows, todayKey) : undefined;

  const trendClosings = latestClosingsByLocationDay(trendClosingRecords.filter((response) => {
    const accountingDate = cashAccountingDate(response);
    return accountingDate >= trendStart && accountingDate < end;
  }));

  const trendVaultWithdrawals = trendVaultWithdrawalRecords.filter((response) => {
    const accountingDate = vaultAccountingDate(response);
    return accountingDate >= trendStart && accountingDate < end;
  });

  const totalWithdrawn = responses.reduce((sum, response) => sum + moneyValue(answer(response, CASH_CLOSING_FIELD_IDS.withdrawn)), 0);
  const totalVaultOut = vaultWithdrawals.reduce((sum, response) => sum + moneyValue(answer(response, VAULT_WITHDRAWAL_FIELD_IDS.amount)), 0);
  // Derive the accounting total only from the Shopify transaction rows.
  // Vault movements, cash funds and manual cash records never enter here.
  const shopifyCashByDay = new Map<string, number>();
  for (const payment of shopifyRevenue.payments) {
    if (payment.method !== "CONTANTI" && payment.method !== "CASHMATIC") continue;
    const key = romeDayKey(new Date(payment.processedAt));
    if (key >= comparisonEnd) continue;
    shopifyCashByDay.set(key, (shopifyCashByDay.get(key) ?? 0) + payment.amount);
  }
  for (const refund of shopifyRevenue.refunds) {
    if (refund.method !== "CONTANTI" && refund.method !== "CASHMATIC") continue;
    const key = romeDayKey(new Date(refund.processedAt));
    if (key >= comparisonEnd) continue;
    shopifyCashByDay.set(key, (shopifyCashByDay.get(key) ?? 0) - refund.amount);
  }
  const shopifyCashExpected = Math.round([...shopifyCashByDay.values()].reduce((sum, amount) => sum + amount, 0) * 100) / 100;
  const shopifyCashDifference = totalWithdrawn - shopifyCashExpected;
  const declaredCashByDay = new Map<string, number>();
  for (const response of responses) {
    const key = dayKey(cashAccountingDate(response));
    declaredCashByDay.set(
      key,
      (declaredCashByDay.get(key) ?? 0) + moneyValue(answer(response, CASH_CLOSING_FIELD_IDS.withdrawn)),
    );
  }
  const discrepancyDayKeys = Array.from(new Set([...shopifyCashByDay.keys(), ...declaredCashByDay.keys()]))
    .filter((key) => Math.abs((declaredCashByDay.get(key) ?? 0) - (shopifyCashByDay.get(key) ?? 0)) > 0.009)
    .sort((left, right) => right.localeCompare(left));

  const weekClosesList = Array.isArray(allWeekCloses) ? allWeekCloses : [];

  // Calcolo cumulativo all-time (fino alla data 'end' del mese selezionato, azzerando all'ultimo mese chiuso)
  const allClosedMonths = Array.isArray(allMonthCloses) ? allMonthCloses : [];
  const sortedClosedMonths = [...allClosedMonths].sort((a, b) => b.month.localeCompare(a.month));
  const latestClosedMonth = sortedClosedMonths[0]?.month || null; // es. "2026-06"

  let openPeriodStart: Date | null = null;
  if (latestClosedMonth) {
    const parts = latestClosedMonth.split("-");
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    // Primo giorno del mese successivo a quello chiuso (es. 1 Luglio 2026)
    openPeriodStart = new Date(year, month, 1, 0, 0, 0);
  }

  const allTimeWeekCloses = weekClosesList.filter((setting) => {
    const value = setting.value as any;
    if (!value?.weekKey) return false;
    const parts = value.weekKey.split(":");
    const endStr = parts[1] || parts[0];
    let endDate: Date;
    if (parts.length === 1) {
      const mondayDate = new Date(endStr + "T00:00:00");
      endDate = new Date(mondayDate);
      endDate.setDate(endDate.getDate() + 6);
    } else {
      endDate = new Date(endStr + "T00:00:00");
    }
    const keyParts = setting.key.split(":");
    const settingLocationId = keyParts[1];
    if (isResponsible && settingLocationId !== session.user.sedeId) {
      return false;
    }
    if (openPeriodStart && endDate < openPeriodStart) {
      return false;
    }
    return endDate < end;
  });

  const allTimeResponses = latestClosingsByLocationDay(closingRecords.filter((response) => {
    const accountingDate = cashAccountingDate(response);
    if (accountingDate >= end) return false;

    if (openPeriodStart) {
      if (accountingDate >= openPeriodStart) return true;
      const inActiveWeek = allTimeWeekCloses.some((setting) => {
        if(setting.key.split(":")[1]!==response.user_location_id)return false;
        const value = setting.value as any;
        if (!value?.weekKey) return false;
        const parts = value.weekKey.split(":");
        const startRange = new Date(parts[0] + "T00:00:00");
        let endRange: Date;
        if (parts.length === 1) {
          endRange = new Date(startRange);
          endRange.setDate(endRange.getDate() + 6); endRange.setHours(23,59,59,999);
        } else {
          endRange = new Date(parts[1] + "T23:59:59");
        }
        return accountingDate >= startRange && accountingDate <= endRange;
      });
      return inActiveWeek;
    }
    return true;
  }));

  const allTimeVaultWithdrawals = vaultWithdrawalRecords.filter((response) => {
    const accountingDate = vaultAccountingDate(response);
    if (accountingDate >= end) return false;

    if (openPeriodStart) {
      if (accountingDate >= openPeriodStart) return true;
      const inActiveWeek = allTimeWeekCloses.some((setting) => {
        if(setting.key.split(":")[1]!==response.user_location_id)return false;
        const value = setting.value as any;
        if (!value?.weekKey) return false;
        const parts = value.weekKey.split(":");
        const startRange = new Date(parts[0] + "T00:00:00");
        let endRange: Date;
        if (parts.length === 1) {
          endRange = new Date(startRange);
          endRange.setDate(endRange.getDate() + 6); endRange.setHours(23,59,59,999);
        } else {
          endRange = new Date(parts[1] + "T23:59:59");
        }
        return accountingDate >= startRange && accountingDate <= endRange;
      });
      return inActiveWeek;
    }
    return true;
  });

  const totalWithdrawnCumulative = allTimeResponses.reduce((sum, response) => sum + moneyValue(answer(response, CASH_CLOSING_FIELD_IDS.withdrawn)), 0);
  const totalVaultOutCumulative = allTimeVaultWithdrawals.reduce((sum, response) => sum + moneyValue(answer(response, VAULT_WITHDRAWAL_FIELD_IDS.amount)), 0);

  const totalBankDepositsCumulative = allTimeWeekCloses.reduce((sum, setting) => {
    const value = setting.value as any;
    const deposit = Number(value?.bank_deposit || 0);
    return sum + (isNaN(deposit) ? 0 : deposit);
  }, 0);

  const totalWeeklyWithdrawalsCumulative = allTimeWeekCloses.reduce((sum, setting) => {
    const value = setting.value as any;
    const withdrawals = Number(value?.withdrawals || 0);
    return sum + (isNaN(withdrawals) ? 0 : withdrawals);
  }, 0);

  const totalClosedVaultOutCumulative = allTimeVaultWithdrawals.reduce((sum, vw: any) => {
    const locId = vw.user_location_id;
    const rawDate = vw.answers?.[VAULT_WITHDRAWAL_FIELD_IDS.date] || vw.date;
    const vwDate = rawDate ? new Date(rawDate + "T00:00:00") : new Date(vw.created_at);

    const isClosed = allTimeWeekCloses.some((setting) => {
      const value = setting.value as any;
      if (!value?.weekKey) return false;
      const keyParts = setting.key.split(":");
      const settingLocationId = keyParts[1];
      if (settingLocationId !== locId) return false;

      const parts = value.weekKey.split(":");
      const startRange = new Date(parts[0] + "T00:00:00");
      let endRange: Date;
      if (parts.length === 1) {
        endRange = new Date(startRange);
        endRange.setDate(endRange.getDate() + 6); endRange.setHours(23,59,59,999);
      } else {
        endRange = new Date(parts[1] + "T23:59:59");
      }

      return vwDate >= startRange && vwDate <= endRange;
    });

    if (isClosed) {
      return sum + moneyValue(vw.answers?.[VAULT_WITHDRAWAL_FIELD_IDS.amount] || vw.amount || 0);
    }
    return sum;
  }, 0);

  const netCash = totalWithdrawnCumulative - totalVaultOutCumulative - totalBankDepositsCumulative - totalWeeklyWithdrawalsCumulative + totalClosedVaultOutCumulative;

  // Filtra le chiusure settimanali che ricadono nel mese corrente (usando la domenica di fine settimana)
  const monthWeekCloses = weekClosesList.filter((setting) => {
    const value = setting.value as any;
    if (!value?.weekKey) return false;
    const parts = value.weekKey.split(":");
    const endStr = parts[1] || parts[0];
    let endDate: Date;
    if (parts.length === 1) {
      const mondayDate = new Date(endStr + "T00:00:00");
      endDate = new Date(mondayDate);
      endDate.setDate(endDate.getDate() + 6);
    } else {
      endDate = new Date(endStr + "T00:00:00");
    }
    const keyParts = setting.key.split(":");
    const settingLocationId = keyParts[1];
    if (isResponsible && settingLocationId !== session.user.sedeId) {
      return false;
    }
    return endDate >= start && endDate < end;
  });

  const discrepancyResponses = responses.filter((response) => Math.abs(moneyValue(answer(response, CASH_CLOSING_FIELD_IDS.fund)) - 50) > 0.009);
  const monthLabel = new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric" }).format(start);
  const monthCloseValue = monthClose
    ? {
        month: monthClose.month,
        closed_at: monthClose.closed_at.toISOString(),
        closed_by_id: monthClose.closed_by_id,
        closed_by_name: monthClose.closed_by_name,
        closed_by_role: monthClose.closed_by_role,
      }
    : null;

  const currentWeekCloses = weekClosesList.filter((s) => s.key.endsWith(`:${weekKey}`));
  const weekCloseValue = isResponsible
    ? (weekClosesList.find((s) => s.key === `cash_week_close:${session.user.sedeId}:${weekKey}`)?.value as any || null)
    : (currentWeekCloses.length === locations.length && locations.length > 0
        ? (currentWeekCloses[0]?.value as any)
        : null);
  const vaultByDay = new Map<string, number>();
  for (const response of vaultWithdrawals) {
    const key = dayKey(vaultAccountingDate(response));
    vaultByDay.set(key, (vaultByDay.get(key) ?? 0) + moneyValue(answer(response, VAULT_WITHDRAWAL_FIELD_IDS.amount)));
  }
  const monthDays = Array.from({ length: new Date(end.getTime() - 1).getDate() }, (_, index) => {
    const date = new Date(start);
    date.setDate(index + 1);
    const key = dayKey(date);
    const net = declaredCashByDay.has(key) || vaultByDay.has(key)
      ? formatMoney((declaredCashByDay.get(key) ?? 0) - (vaultByDay.get(key) ?? 0)) : null;
    return { key, date, net };
  });
  const selectedDayLabel = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "2-digit", month: "long", year: "numeric", timeZone: "Europe/Rome" }).format(selectedDayStart);
  const shortDay = selectedDayKey.slice(5).split("-").reverse().join("/");
  const selectedDayClosings = responses.filter((response) => dayKey(cashAccountingDate(response)) === selectedDayKey);
  const selectedDayWithdrawn = declaredCashByDay.get(selectedDayKey) ?? 0;
  const selectedVaultOut = vaultByDay.get(selectedDayKey) ?? 0;
  const schedLocationMap = new Map(scheduleEntries.map((s) => [s.user_id, s.location_id]));

  const workersForClosing = (response: any) => {
    const closingTime = new Date(response.created_at);
    const targetLocationId = response.user_location_id || response.location_id;

    // Filter logs for users assigned to this location on the selected day (either scheduled or primary)
    const filteredLogs = selectedDayLogs.filter((log) => {
      const userLoc = schedLocationMap.get(log.user_id) || log.user.sede_id || null;
      return userLoc === targetLocationId;
    });

    const groups = new Map<string, typeof selectedDayLogs>();
    filteredLogs.forEach((log) => {
      groups.set(log.user_id, [...(groups.get(log.user_id) ?? []), log]);
    });

    return Array.from(groups.entries()).flatMap(([userId, logs]) => {
      const ordered = [...logs].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
      const latestBeforeClosing = ordered.filter((log) => log.timestamp <= closingTime).at(-1);
      if (!latestBeforeClosing) return [];

      if (latestBeforeClosing.type === "USCITA") {
        const diffMs = closingTime.getTime() - latestBeforeClosing.timestamp.getTime();
        const oneHour = 60 * 60 * 1000;
        if (diffMs > oneHour) {
          return [];
        }
      }

      const clock = calculateClockHours(ordered.map((log) => ({ type: log.type, timestamp: log.timestamp })));
      return [{
        userId,
        name: latestBeforeClosing.user.name,
        photoUrl: latestBeforeClosing.user.photo_url || null,
        status: latestBeforeClosing.type === "PAUSA" ? "In pausa" : (latestBeforeClosing.type === "USCITA" ? "Uscito" : "In turno"),
        latestTime: latestBeforeClosing.time,
        logs: ordered,
        clock,
      }];
    });
  };
  const trendMonths = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(start);
    date.setMonth(date.getMonth() - (5 - index));
    const key = monthKey(date);
    const closeTotal = trendClosings
      .filter((response) => monthKey(cashAccountingDate(response)) === key)
      .reduce((sum, response) => sum + moneyValue(answer(response, CASH_CLOSING_FIELD_IDS.withdrawn)), 0);
    const vaultTotal = trendVaultWithdrawals
      .filter((response) => monthKey(vaultAccountingDate(response)) === key)
      .reduce((sum, response) => sum + moneyValue(answer(response, VAULT_WITHDRAWAL_FIELD_IDS.amount)), 0);
    return { key, label: new Intl.DateTimeFormat("it-IT", { month: "short" }).format(date), closeTotal, vaultTotal, net: closeTotal - vaultTotal };
  });

  const storeRows = locations.map((location) => {
    const storeResponses = responses.filter((response) => response.user_location_id === location.id);
    const dayClosings = selectedDayClosings.filter((response) => response.user_location_id === location.id);
    const storeTotal = storeResponses.reduce((sum, response) => sum + moneyValue(answer(response, CASH_CLOSING_FIELD_IDS.withdrawn)), 0);
    const storeVaultWithdrawals = vaultWithdrawals.filter((response) => response.user_location_id === location.id);
    const storeVaultTotal = storeVaultWithdrawals.reduce((sum, response) => sum + moneyValue(answer(response, VAULT_WITHDRAWAL_FIELD_IDS.amount)), 0);
    const storeDiscrepancies = storeResponses.filter((response) => Math.abs(moneyValue(answer(response, CASH_CLOSING_FIELD_IDS.fund)) - 50) > 0.009);
    const lastClosing = storeResponses[0] ?? null;
    return {
      location,
      responses: storeResponses,
      dayClosings,
      total: storeTotal,
      vaultTotal: storeVaultTotal,
      net: storeTotal - storeVaultTotal,
      discrepancies: storeDiscrepancies,
      lastClosing,
    };
  });

  const orphanResponses = responses.filter((response) => !response.user_location_id);
  const missingStores = storeRows.filter((row) => row.dayClosings.length === 0);
  const missingCount = missingStores.length;
  const maxTrend = Math.max(...trendMonths.map((month) => Math.abs(month.net)), 1);
  const monthlyMovements = [
    ...responses.map((response) => ({
      id: `closing-${response.id}`,
      kind: "Chiusura cassa",
      date: cashAccountingDate(response),
      locationName: response.user_location_name || response.location?.name || "Sede non indicata",
      operator: signatureName(response),
      amount: moneyValue(answer(response, CASH_CLOSING_FIELD_IDS.withdrawn)),
      amountClass: "text-emerald-700",
      detail: `Fondo cassa ${formatMoney(moneyValue(answer(response, CASH_CLOSING_FIELD_IDS.fund)))}`,
      expectedShopifyCash: shopifyCashByDay.get(dayKey(cashAccountingDate(response))) ?? 0,
      declaredCashForDay: declaredCashByDay.get(dayKey(cashAccountingDate(response))) ?? 0,
      note: String(answer(response, CASH_CLOSING_FIELD_IDS.notes) || "-"),
      closing: response,
      vault: null as any,
      discrepancyMissingClosing: false,
    })),
    ...vaultWithdrawals.map((response) => ({
      id: `vault-${response.id}`,
      kind: "Prelievo cassaforte",
      date: vaultAccountingDate(response),
      locationName: response.user_location_name || response.location?.name || "Sede non indicata",
      operator: signatureName(response),
      amount: -moneyValue(answer(response, VAULT_WITHDRAWAL_FIELD_IDS.amount)),
      amountClass: "text-[#A74758]",
      detail: String(answer(response, VAULT_WITHDRAWAL_FIELD_IDS.reason) || "Motivo non indicato"),
      expectedShopifyCash: null,
      declaredCashForDay: null,
      note: String(answer(response, VAULT_WITHDRAWAL_FIELD_IDS.reason) || "-"),
      closing: null as any,
      vault: response,
      discrepancyMissingClosing: false,
    })),
  ].sort((a, b) => b.date.getTime() - a.date.getTime());
  const missingClosingDiscrepancies = discrepancyDayKeys
    .filter((key) => !declaredCashByDay.has(key))
    .map((key) => ({
      id: `missing-closing-${key}`,
      kind: "Chiusura mancante",
      date: dateFromDayKey(key)!,
      locationName: "Nessuna chiusura registrata",
      operator: "—",
      amount: 0,
      amountClass: "text-amber-700",
      detail: "Shopify registra contanti, ma non risulta una chiusura cassa per questa giornata.",
      expectedShopifyCash: shopifyCashByDay.get(key) ?? 0,
      declaredCashForDay: 0,
      note: "Apri le transazioni Shopify e verifica la chiusura mancante.",
      closing: null as any,
      vault: null as any,
      discrepancyMissingClosing: true,
    }));
  const discrepancyMovements = [
    ...monthlyMovements.filter((movement) => movement.closing && Math.abs((movement.declaredCashForDay ?? 0) - (movement.expectedShopifyCash ?? 0)) > 0.009),
    ...missingClosingDiscrepancies,
  ].sort((a, b) => b.date.getTime() - a.date.getTime());
  const closingMovements = monthlyMovements.filter((movement) => movement.closing);
  const pending = closingMovements.filter((movement) => cashReview(movement.closing).status === "DA_CONTROLLARE");
  const movementViews = {
    all: { label: "Tutti", rows: monthlyMovements },
    closings: { label: "Chiusure", rows: closingMovements },
    pending: { label: "Da controllare", rows: pending },
    discrepancies: { label: "Scostamenti Shopify", rows: shopifyRevenue.available ? discrepancyMovements : [] },
  };
  const visibleMonthlyMovements = movementViews[movementFilter].rows;
  const movementsByDate = new Map<string, typeof visibleMonthlyMovements>();
  for (const movement of visibleMonthlyMovements) {
    const key = dayKey(movement.date);
    const group = movementsByDate.get(key);
    if (group) group.push(movement);
    else movementsByDate.set(key, [movement]);
  }
  const movementHref = (view: string) => `/cash?${cashQueryBase}${vaultFilter}${view === "all" ? "" : "&movements=" + view}#movimenti-cassa`;
  const availabilityHref = "#chiusure-sedi";
  const vaultOutHref = `/cash?${cashQueryBase}${movementQuery}&vault=all#prelievi-autorizzati`;
  const monthlyClosingsHref = movementHref("closings");
  const discrepancyHref = movementHref("discrepancies");

  return (
    <AppShell
      title="Cash Dashboard"
      subtitle="Ingresso cash, chiusure cassa mensili, firme e controllo per sede."
      role={role}
      hideHeader
    >
      <div className="cash-page administrative-night-page space-y-4 tabular-nums selection:bg-[#f6d5df] selection:text-[#491c2b] [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-2 [&_a:focus-visible]:outline-[#A74758]">
        <div className="cash-masthead">
          <CashArtwork />
          <h1>Cassa e chiusure</h1>
          <CashDaySelector selectedDay={selectedDayKey} today={todayKey} yesterday={yesterdayKey} filters={filters} />
        </div>
        <nav aria-label="Sezioni della cassa" className="cash-sections border-b border-black/10 dark:border-white/15">
          <div className="grid grid-cols-3 items-center gap-x-1 sm:flex sm:flex-wrap sm:gap-x-6">
            {([
              ["Giornata", "#dettaglio-giorno", CalendarDays],
              ["Timbrature", "#timbrature", Clock3],
              ["Chiusure sedi", "#chiusure-sedi", Store],
              ["Prelievi", "#prelievi-autorizzati", Vault],
              ["Movimenti", "#movimenti-cassa", ArrowLeftRight],
              ["Shopify", "#pagamenti-shopify", ShoppingBag],
            ] as const).map(([label, href, Icon]) => (
              <a key={href} href={href} className="inline-flex min-h-11 items-center justify-center border-b-2 border-transparent text-center text-xs font-semibold text-black/65 sm:text-sm hover:border-[#A74758] hover:text-[#91384D] dark:text-white/80">
                <Icon className="size-4" aria-hidden />{label}
              </a>
            ))}
          </div>
        </nav>

        <div className="cash-monthly grid gap-x-6 rounded-xl border border-black/10 bg-white px-4 dark:border-white/15 sm:grid-cols-3 sm:px-6">
          {[
            [availabilityHref, "Disponibilità saloni", formatMoney(netCash)],
            [monthlyClosingsHref, "Prelevato · " + monthLabel, formatMoney(totalWithdrawn)],
            [vaultOutHref, "Uscite · " + monthLabel, formatMoney(totalVaultOut)],
          ].map(([href, label, value]) => (
            <Link key={href} href={href} className="group flex flex-wrap items-center justify-between gap-1 border-b border-black/10 py-3 last:border-0 sm:block sm:border-0 sm:py-4">
              <span className="flex items-center gap-2 text-sm opacity-80 group-hover:underline">{label}<ArrowRight className="size-3.5" /></span>
              <strong className="text-lg tracking-tight sm:text-xl">{value}</strong>
            </Link>
          ))}
        </div>

        <section id="dettaglio-giorno" className="cash-daily scroll-mt-5 overflow-hidden rounded-2xl border border-black/10 bg-white dark:border-white/15">
          <div className="grid lg:grid-cols-[1.15fr_1fr]">
            <div key={selectedDayKey} className="cash-day-summary min-w-0 p-4 sm:p-7">
              <h2 className="text-lg font-semibold first-letter:uppercase">{selectedDayLabel}</h2>
              <dl className="mt-4 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-black/10 pb-3 dark:border-white/15">
                  <dt className="font-semibold">Netto del giorno</dt>
                  <dd className="ml-auto break-all text-3xl font-bold tracking-tight text-[#91384D] dark:text-[#f3b2c4] sm:text-4xl">{formatMoney(selectedDayWithdrawn - selectedVaultOut)}</dd>
                </div>
                <div className="mt-3 flex flex-wrap justify-between gap-1">
                  <dt>Prelevato dalle casse</dt><dd className="ml-auto font-semibold">{formatMoney(selectedDayWithdrawn)}</dd>
                </div>
                <div className="mt-2 flex flex-wrap justify-between gap-1">
                  <dt>Uscite cassaforte</dt><dd className="ml-auto font-semibold">{formatMoney(selectedVaultOut)}</dd>
                </div>
              </dl>
              <div className="mt-6 flex items-baseline justify-between gap-2">
                <h3 className="font-bold">Chiusure per sede</h3>
                <span className="text-sm font-semibold">{locations.length - missingCount} su {locations.length}</span>
              </div>
              <ul className="mt-2 divide-y divide-black/10 text-sm dark:divide-white/15">
                {[...missingStores, ...storeRows.filter(row => row.dayClosings.length)].map(({ location, dayClosings }) => {
                  const closing = dayClosings[0];
                  const submissionsCount = submissions.filter(row => row.locationId === location.id && !row.archive).length;
                  return (
                    <li key={location.id} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2">
                      <span className="flex min-w-0 items-center gap-2 break-words">
                        {closing ? <CheckCircle2 aria-label="Registrata" className="size-4 shrink-0 text-emerald-700 dark:text-emerald-300" /> : <AlertTriangle aria-hidden className="size-4 shrink-0 text-amber-700" />}
                        {location.name}
                      </span>
                      {submissionsCount > 1 && (
                        <a href="#timbrature" className="cash-duplicate-link">
                          <AlertTriangle className="size-4" /> {submissionsCount} invii <ChevronRight className="size-4" />
                        </a>
                      )}
                      {closing ? (
                        <a href={`#chiusura-${closing.id}`} aria-label={`Dettaglio ${location.name}, ${formatMoney(moneyValue(answer(closing, CASH_CLOSING_FIELD_IDS.withdrawn)))}`} className="ml-auto inline-flex items-center gap-2 font-semibold hover:underline">
                          {formatMoney(moneyValue(answer(closing, CASH_CLOSING_FIELD_IDS.withdrawn)))}
                          <ChevronRight className="size-4 opacity-60" />
                        </a>
                      ) : <span className="ml-auto rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900">Manca chiusura</span>}
                    </li>
                  );
                })}
              </ul>
              {!locations.length && <p className="text-sm">Nessuna sede attiva.</p>}
              {selectedDayClosings.some(response => !locations.some(location => location.id === response.user_location_id)) && (
                <a className="block py-2 text-sm underline" href="#timbrature">Il totale include anche chiusure di altre sedi. Vedi dettagli</a>
              )}
            </div>
            <div className="cash-calendar-panel min-w-0 border-t border-black/10 bg-[#FAF7F9] p-3 dark:border-white/15 sm:p-6 lg:border-l lg:border-t-0">
              <div className="flex items-center justify-between gap-2">
                <Link href={`/cash?month=${monthKey(prevMonth)}${filters}#dettaglio-giorno`} aria-label="Mese precedente" className="grid size-11 place-items-center rounded-lg hover:bg-black/5">
                  <ChevronLeft className="size-5" />
                </Link>
                <h3 className="text-base font-bold first-letter:uppercase">{monthLabel}</h3>
                <Link href={`/cash?month=${monthKey(nextMonth)}${filters}#dettaglio-giorno`} aria-label="Mese successivo" className="grid size-11 place-items-center rounded-lg hover:bg-black/5">
                  <ChevronRight className="size-5" />
                </Link>
              </div>
              <CashCalendar days={monthDays} monthLabel={monthLabel} selectedDay={selectedDayKey} filters={filters} />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 border-t border-black/10 px-4 py-3 dark:border-white/15 sm:px-6">
            <CashActions
              selectedDay={selectedDayKey}
              gaps={gaps}
              today={todayKey}
              month={selectedMonth}
              monthClosed={monthCloseValue}
              weekKey={weekKey}
              weekClosed={isResponsible ? (weekCloseValue ? [weekCloseValue] : []) : currentWeekCloses.map(c => c.value)}
              locations={locations.map((location) => ({ id: location.id, name: location.name }))}
              users={users.map((user) => ({ id: user.id, name: user.name, locationId: user.sede_id }))}
              allClosings={latestClosingsByLocationDay(closingRecords).map(({user,location,...row})=>row)}
              vaultWithdrawals={vaultWithdrawalRecords.map(({user,location,...row})=>row)}
              monthWeekCloses={monthWeekCloses.map((setting) => ({ key: setting.key, value: setting.value }))}
              isResponsible={isResponsible}
              userSedeId={session.user.sedeId ?? null}
            />
            <Link href={movementHref("pending")} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#91384D] hover:underline dark:text-[#f3b2c4]">
              <ShieldCheck className="size-4" />
              {pending.length ? `${pending.length} da controllare a ${start.toLocaleDateString("it-IT", { month: "long" })}` : "Nessun controllo in sospeso"}
              <ArrowRight className="size-4" />
            </Link>
          </div>
        </section>

        <section id="timbrature" className="cash-report scroll-mt-6">
          <div className="cash-heading">
            <h2><Clock3 />Chiusure e timbrature</h2>
            <span className="first-letter:uppercase">{selectedDayLabel}</span>
          </div>
          <CashFilters key={cashQueryBase+movementQuery+vaultFilter} month={selectedMonth}/>
          {canArchive && (
            <CashSubmissions
              key={JSON.stringify(submissions)}
              date={selectedDayKey}
              rows={submissions}
              declared={selectedDayWithdrawn}
              expected={shopifyRevenue.available && selectedDayKey < comparisonEnd ? shopifyCashByDay.get(selectedDayKey) ?? 0 : null}
            />
          )}
          <div className="cash-closings">
            {selectedDayClosings.map(response => {
              const staff = workersForClosing(response);
              const fund = moneyValue(answer(response, CASH_CLOSING_FIELD_IDS.fund));
              const notes = answer(response, CASH_CLOSING_FIELD_IDS.notes);
              const signed = answer(response, "_signature")?.signed_at;
              return (
                <article data-cash-site={response.user_location_name} key={response.id} id={`chiusura-${response.id}`} className="scroll-mt-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-lg font-bold">{response.user_location_name || response.location?.name || "Sede non indicata"}</h3>
                      <p className="mt-1 flex items-center gap-1.5 text-sm">
                        {signed && <ShieldCheck className="size-4 text-emerald-700" aria-label="Firma registrata" />}
                        {signatureName(response)} · {new Date(response.created_at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" })}
                      </p>
                      <p className="mt-2 flex items-center gap-1.5 text-xs">
                        {Math.abs(fund - 50) > 0.009 && <AlertTriangle className="size-4 text-amber-700" aria-label="Fondo diverso da 50 euro" />}
                        Fondo cassa <strong>{formatMoney(fund)}</strong>
                      </p>
                    </div>
                    <div className="ml-auto min-w-0 text-right text-xl">
                      <p className="text-xs font-medium opacity-75">Prelevato</p>
                      <CashClosingAmountEditor closingId={response.id} currentAmount={moneyValue(answer(response, CASH_CLOSING_FIELD_IDS.withdrawn))} canEdit={canEditClosingAmount} />
                    </div>
                  </div>
                  {notes && <p className="mt-3 whitespace-pre-wrap text-sm">{String(notes)}</p>}
                  <div className="cash-attendance">
                    {staff.length ? (
                      <>
                        <p className="mb-1 text-xs">Presenti alla chiusura o usciti nell’ora precedente</p>
                        {staff.map(worker => (
                          <details key={worker.userId}>
                            <summary className="flex items-center gap-2 py-2">
                              {worker.photoUrl ? <img src={worker.photoUrl} alt="" className="size-8 rounded-full object-cover" /> : <UserRound className="size-4" />}
                              <strong>{worker.name}</strong>
                              <span className="ml-auto text-xs">{worker.status} · {worker.latestTime}</span>
                              <ChevronRight className="cash-chevron" />
                            </summary>
                            <div className="cash-fold space-y-2 py-2 text-sm">
                              <p>Entrata {worker.clock.firstEntry || "—"} · Uscita {worker.clock.lastExit || "—"} · Ore nette {worker.clock.netHours}</p>
                              {worker.logs.map(log => <p key={log.id}>{log.time} · {log.type}</p>)}
                            </div>
                          </details>
                        ))}
                      </>
                    ) : <p className="flex items-center gap-2 text-sm"><Clock3 className="size-4 shrink-0" />Nessuna presenza rilevata alla chiusura.</p>}
                  </div>
                  <CashReviewActions closingId={response.id} initialReview={cashReview(response)} />
                </article>
              );
            })}
          </div>
          {!selectedDayClosings.length && <p className="px-5 pb-5 text-sm">Nessuna chiusura registrata per il {shortDay}.</p>}
        </section>

        <section id="chiusure-sedi" className="cash-report scroll-mt-6">
          <div className="cash-heading">
            <h2><Store />Disponibilità per sede</h2>
            <span className="first-letter:uppercase">{monthLabel} · {locations.length} sedi</span>
          </div>
          <CashFilters key={cashQueryBase+movementQuery+vaultFilter} month={selectedMonth}/>
          <div className="cash-balance">
            <div className="cash-total">
              <CashArtwork />
              <span>Disponibilità cumulata</span>
              <strong>{formatMoney(netCash)}</strong>
            </div>
            <dl className="cash-equation">
              {([
                ["Chiusure accumulate", totalWithdrawnCumulative],
                ["Uscite cassaforte aperte", totalClosedVaultOutCumulative - totalVaultOutCumulative],
                ["Versamenti in banca", -totalBankDepositsCumulative],
                ["Altre uscite chiuse", -totalWeeklyWithdrawalsCumulative],
              ] as const).map(([label, amount]) => (
                <div key={label}><dt>{label}</dt><dd>{formatMoney(amount || 0)}</dd></div>
              ))}
            </dl>
          </div>
          <div className="cash-heading">
            <h3 className="font-bold">Totali di {monthLabel}</h3>
            {discrepancyResponses.length > 0 && <span>Fondo diverso da 50 € in {discrepancyResponses.length} chiusure</span>}
          </div>
          <div className="cash-store-line cash-columns" aria-hidden="true">
            <span>Sede</span><span>Prelevato</span><span>Uscite</span><span>Netto</span><span>Chiusura {shortDay}</span>
          </div>
          {storeRows.map(row => (
            <details data-cash-site={row.location.name} key={row.location.id} className="cash-entry">
              <summary className="cash-store-line">
                <span className="cash-place"><strong>{row.location.name}</strong>
                  <small>{row.responses.length} chiusure{row.discrepancies.length ? ` · ${row.discrepancies.length} con fondo diverso` : ""}</small>
                </span>
                <span><small>Prelevato</small>{formatMoney(row.total)}</span>
                <span><small>Uscite</small>{formatMoney(row.vaultTotal)}</span>
                <strong><small>Netto</small>{formatMoney(row.net)}</strong>
                <span className="cash-state"><small>{shortDay} · </small>{row.dayClosings.length ? <span className="text-emerald-800 dark:text-emerald-300">Ricevuta</span> : <span className="text-amber-800 dark:text-amber-300">Manca</span>}</span>
                <ChevronRight className="cash-chevron" />
              </summary>
              <div className="cash-fold cash-inside">
                {row.location.address && <p className="mb-2 flex items-center gap-1"><MapPin className="size-4" />{row.location.address}</p>}
                {row.lastClosing ? (
                  <p className="mb-2">Ultima firma di {signatureName(row.lastClosing)} · {new Date(row.lastClosing.created_at).toLocaleString("it-IT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" })}</p>
                ) : <p>Nessuna chiusura nel mese.</p>}
                {row.responses.map(closing => (
                  <Link key={closing.id} prefetch={false} href={cashDayHref(dayKey(cashAccountingDate(closing)), filters)} className="flex min-h-11 flex-wrap items-center gap-x-3 border-t border-black/10 hover:underline">
                    <span>{cashDate(closing)}</span><span>{signatureName(closing)}</span>
                    <strong className="ml-auto">{formatMoney(moneyValue(answer(closing, CASH_CLOSING_FIELD_IDS.withdrawn)))}</strong>
                  </Link>
                ))}
              </div>
            </details>
          ))}
          {orphanResponses.length > 0 && <p className="p-5 text-sm">I totali includono {orphanResponses.length} chiusure senza sede assegnata.</p>}
        </section>

        <section id="prelievi-autorizzati" className="cash-report scroll-mt-6">
          <div className="cash-heading">
            <h2><Vault />Prelievi autorizzati</h2>
            <span>{monthLabel} · <strong>{formatMoney(totalVaultOut)}</strong></span>
          </div>
          <CashFilters key={cashQueryBase+movementQuery+vaultFilter} month={selectedMonth}/>
          {visibleVaultWithdrawals.map(response => {
            const receipt = answer(response, VAULT_WITHDRAWAL_FIELD_IDS.receipt);
            return (
              <article data-cash-site={response.user_location_name} key={response.id} className="cash-withdrawal">
                <div>
                  <strong>{response.user_location_name || response.location?.name || "Sede non indicata"}</strong>
                  <p>{vaultAccountingDate(response).toLocaleDateString("it-IT", {day:"numeric", month:"short", year:"numeric"})} · {signatureName(response)}</p>
                </div>
                <div>
                  {String(answer(response, VAULT_WITHDRAWAL_FIELD_IDS.reason) || "Motivo non indicato")}
                  <p>Registrato il {new Date(response.created_at).toLocaleString("it-IT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" })}</p>
                  {receipt?.url && <a className="inline-flex items-center gap-2 py-2 underline" href={receipt.url} target="_blank" rel="noreferrer"><img src={receipt.url} alt="" className="size-9 rounded object-cover" />Apri scontrino</a>}
                </div>
                <strong>{formatMoney(moneyValue(answer(response, VAULT_WITHDRAWAL_FIELD_IDS.amount)))}</strong>
              </article>
            );
          })}
          {!vaultWithdrawals.length && <p className="px-5 pb-5 text-sm">Nessun prelievo registrato nel mese.</p>}
        </section>

        <section id="movimenti-cassa" className="cash-report scroll-mt-6">
          <div className="cash-heading">
            <h2><ArrowLeftRight />Movimenti di {monthLabel}</h2>
          </div>
          <CashFilters key={cashQueryBase+movementQuery+vaultFilter} month={selectedMonth}/>
          <div className="px-4 pb-4 sm:px-6">
            <p className="mb-3 text-sm">{latestDeclaredDay ? `Confronto fino al ${latestDeclaredDay.toLocaleDateString("it-IT")}, ultima chiusura registrata.` : "Nessuna chiusura registrata nel mese."}</p>
            <div className="cash-comparison">
              <div><span>Contanti attesi da Shopify</span><strong>{shopifyRevenue.available ? formatMoney(shopifyCashExpected) : "Non disponibile"}</strong></div>
              <div><span>Contanti dichiarati</span><strong>{formatMoney(totalWithdrawn)}</strong></div>
              <Link href={discrepancyHref} className="hover:underline">
                <span>Scostamento <ArrowRight className="inline size-4" /></span>
                <strong className={Math.abs(shopifyCashDifference) > 0.009 ? "text-amber-800 dark:text-amber-300" : ""}>{shopifyRevenue.available ? formatMoney(shopifyCashDifference) : "—"}</strong>
              </Link>
            </div>
            <nav aria-label="Filtra movimenti" className="mt-4 flex flex-wrap gap-2">
              {Object.entries(movementViews).map(([view, { label, rows }]) => (
                <Link key={view} href={movementHref(view)} aria-current={movementFilter === view ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-bold ${movementFilter === view ? "border-[#A74758] bg-[#A74758] text-white" : "border-black/10 hover:border-[#A74758]"}`}>
                  {label} <span className="tabular-nums opacity-80">{view === "discrepancies" && !shopifyRevenue.available ? "—" : rows.length}</span>
                </Link>
              ))}
            </nav>
            {movementFilter === "discrepancies" && (
              <p className="mt-3 text-sm">Il confronto riguarda il totale giornaliero di tutte le sedi. Ogni riga mostra una chiusura o una giornata senza chiusure.</p>
            )}
          </div>
          {Array.from(movementsByDate, ([key, rows]) => {
            const expected = shopifyCashByDay.get(key) ?? 0;
            const declared = declaredCashByDay.get(key) ?? 0;
            const difference = declared - expected;
            return (
              <div key={key} data-group>
                <div className="cash-ledger-day">
                  <Link href={cashDayHref(key, filters)} prefetch={false} className="font-bold underline-offset-4 hover:underline">
                    {rows[0].date.toLocaleDateString("it-IT", { day: "numeric", month: "long", weekday: "long" })}
                  </Link>
                  {shopifyRevenue.available && rows.some(row => row.closing || row.discrepancyMissingClosing) && (
                    <span className="flex flex-wrap gap-x-4 gap-y-1">
                      <span>Shopify {formatMoney(expected)}</span><span>Dichiarato {formatMoney(declared)}</span>
                      {Math.abs(difference) > 0.009 ? (
                        <Link className="font-bold text-amber-800 underline dark:text-amber-300" href={`/cash/shopify-payments?month=${selectedMonth}`}>Scostamento {formatMoney(difference)}</Link>
                      ) : <span>Totali allineati</span>}
                    </span>
                  )}
                </div>
                {rows.map(movement => {
                  const review = movement.closing ? cashReview(movement.closing) : null;
                  const receipt = movement.vault && answer(movement.vault, VAULT_WITHDRAWAL_FIELD_IDS.receipt);
                  return (
                    <details data-cash-site={movement.locationName} data-cash-date={key.split("-").reverse().join("/")} key={movement.id} className="cash-entry">
                      <summary className="cash-movement">
                        <strong>{movement.locationName}</strong>
                        <span>{movement.kind}</span>
                        <span>{movement.operator}</span>
                        <span className={review ? cashReviewClass(review.status) : ""}>{review ? cashReviewLabel(review.status) : movement.vault ? "Registrato" : "Da verificare"}</span>
                        <strong className={movement.amountClass}>{formatMoney(movement.amount)}</strong>
                        <ChevronRight className="cash-chevron" />
                      </summary>
                      <div className="cash-fold cash-inside">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p>{movement.detail}</p>
                            {movement.note && movement.note !== "-" && movement.note !== movement.detail && <p className="mt-1 whitespace-pre-wrap">{movement.note}</p>}
                            {receipt?.url && <a href={receipt.url} target="_blank" rel="noreferrer" className="underline">Apri scontrino</a>}
                          </div>
                          {movement.closing && <CashClosingAmountEditor closingId={movement.closing.id} currentAmount={movement.amount} canEdit={canEditClosingAmount} />}
                        </div>
                        {movement.closing && <CashReviewActions closingId={movement.closing.id} initialReview={review} compact />}
                        {movement.discrepancyMissingClosing && <Link href={`/cash/shopify-payments?month=${selectedMonth}`} className="underline">Vedi transazioni Shopify</Link>}
                      </div>
                    </details>
                  );
                })}
              </div>
            );
          })}
          {!visibleMonthlyMovements.length && <p className="p-5 text-sm">{movementFilter === "discrepancies" && !shopifyRevenue.available
            ? "Dati Shopify non disponibili. Riprova più tardi per verificare gli scostamenti."
            : `Nessun risultato per il filtro «${movementViews[movementFilter].label}» in ${monthLabel}.`}</p>}
        </section>
        <section id="pagamenti-shopify" className="cash-report scroll-mt-6">
          <div className="cash-heading">
            <h2><ShoppingBag />Pagamenti Shopify</h2>
            <Link href={`/cash/shopify-payments?month=${selectedMonth}`} className="inline-flex min-h-11 items-center gap-2 font-semibold hover:underline">
              Registro completo <ArrowRight className="size-4" />
            </Link>
          </div>
          <CashFilters key={cashQueryBase+movementQuery+vaultFilter} month={selectedMonth}/>
          <p className="px-5 pb-4 text-sm">Registrazione automatica dal secondo ordine finale. I pagamenti di questo registro sono esclusi dai totali di cassa.</p>
          {paymentRows.length === 0 ? <p className="border-t border-black/10 p-5 text-sm">Nessun pagamento nel periodo.</p> : (
          <details open className="group">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 border-t border-black/5 px-5 py-3 text-xs font-black text-[#A74758] marker:hidden hover:bg-[#FAF7F9]">
              <span>Pagamenti recenti ({Math.min(4, paymentRows.length)})</span>
              <ChevronRight className="size-4 transition-transform group-open:rotate-90" />
            </summary>
            <div className="border-t border-black/5 p-5">
                <div className="divide-y divide-black/5 overflow-hidden rounded-md border border-black/10">
                {paymentRows.slice(0, 4).map((payment) => {
                  const isCashmatic = payment.method === "CASHMATIC";
                  const isCash = payment.method === "CONTANTI";
                  const isVerified = payment.verified && payment.method !== "DA_VERIFICARE";
                  const PaymentIcon = isCashmatic ? Banknote : isCash ? Coins : CreditCard;
                  return (
                    <div data-cash-site={payment.locationName||"Sede non indicata"} key={payment.id} className="grid gap-3 bg-white p-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
                      <div className={`flex size-11 items-center justify-center rounded-xl ${isVerified ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                        <PaymentIcon className="size-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-black">{payment.clientName}</p>
                          <span className="rounded-full bg-black/5 px-2 py-1 text-[10px] font-black uppercase text-black/50">
                            Ordine {payment.order ? `#${payment.order}` : "mancante"}
                          </span>
                          <span className={`rounded-full px-2 py-1 text-[10px] font-black uppercase ${isVerified ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                            {isVerified ? "Verificato" : "Da verificare"}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs font-semibold text-black/40">
                          {new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(payment.createdAt)}
                          {payment.locationName ? ` · ${payment.locationName}` : ""}
                          {payment.gateway ? ` · Gateway ${payment.gateway}` : ""}
                        </p>
                        {payment.reference ? <p className="mt-1 truncate text-[10px] font-semibold text-black/30">Rif. {payment.reference}</p> : null}
                      </div>
                      <div className="flex items-center justify-between gap-4 sm:block sm:text-right">
                        <p className="text-base font-black">{formatMoney(payment.amount)}</p>
                        <p className={`mt-1 text-[10px] font-black uppercase ${isVerified ? "text-emerald-700" : "text-amber-700"}`}>
                          {isCashmatic || isCash ? "Contanti" : payment.method === "CARTA" ? "Carta" : "Metodo da verificare"}
                        </p>
                      </div>
                    </div>
                  );
                })}
                </div>
            </div>
          </details>
          )}
        </section>

        <section className="cash-report">
          <div className="cash-heading"><h2><TrendingUp />Netto mensile</h2><span>Ultimi sei mesi fino a {monthLabel}</span></div>
          {trendMonths.map(month => (
            <Link key={month.key} href={`/cash?month=${month.key}`} prefetch={false} className="cash-trend">
              <strong className="capitalize">{month.label} {month.key.slice(0,4)}</strong>
              <span className="cash-track" aria-hidden><span style={{ width: `${100 * Math.abs(month.net) / maxTrend}%` }} className={month.net < 0 ? "bg-amber-700" : "bg-[#91384D]"} /></span>
              <strong>{formatMoney(month.net)}</strong>
              <span>Prelevato {formatMoney(month.closeTotal)} · Uscite {formatMoney(month.vaultTotal)}</span>
            </Link>
          ))}
        </section>

        <Link className="cashArchiveLink" href={`/cash?weekly=1&${cashQueryBase}`}>Archivio chiusure settimanali <ArrowRight size={18}/></Link>
      </div>
    </AppShell>
  );
}
