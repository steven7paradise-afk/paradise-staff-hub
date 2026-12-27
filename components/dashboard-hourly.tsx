"use client";

import { ArrowUpRight, Clock3 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { ManagementDashboardData } from "./management-dashboard";
import styles from "./management-dashboard.module.css";

const standardHours = Array.from({ length: 11 }, (_, i) => `${10 + i}:00`);
const todayUrl = "/client-control?date=today";

export function DashboardHourly({ data }: { data: Pick<ManagementDashboardData, "hourlyClients" | "clientsToday"> }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const byHour = new Map(data.hourlyClients.map((item) => [item.hour, item]));
  const hours = [...new Set([...standardHours, ...byHour.keys()])].sort()
    .map((hour) => byHour.get(hour) ?? { hour, count: 0, locations: [] });
  const peak = hours.reduce((best, item) => item.count > best.count ? item : best);
  const active = hours.find((item) => item.hour === (hovered ?? selected)) ?? peak;
  const hasData = peak.count > 0;

  return (
    <section className={`${styles.panel} flex flex-col p-4 sm:p-6`} aria-labelledby="hourly-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="hourly-title">Schede cliente</h2>
          <div className="mt-1 flex items-baseline gap-2">
            <strong className="text-4xl font-semibold tracking-tight tabular-nums">{data.clientsToday}</strong>
            <span className="text-xs text-[var(--muted)]">{data.clientsToday === 1 ? "completata oggi" : "completate oggi"}</span>
          </div>
        </div>
        <Link href={todayUrl} className="inline-flex min-h-11 items-center gap-1 rounded-lg text-sm font-semibold text-[#96335e] hover:underline focus-visible:outline-2 dark:text-pink-200">
          Tutte le schede <ArrowUpRight size={16} aria-hidden />
        </Link>
      </div>
      <div className="mt-3 flex flex-1 items-end overflow-x-auto" role="group" aria-label="Schede per ora" onMouseLeave={() => setHovered(null)}>
        <div className="relative flex w-full flex-none" style={{ minWidth: hours.length * 24 }}>
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-9 flex h-28 flex-col justify-between">
            {[0, 1, 2, 3].map((line) => <span key={line} className="border-t border-dashed border-[var(--line)] last:border-solid" />)}
          </div>
          {hours.map(({ hour, count }) => {
            const highlighted = active.hour === hour;
            return (
              <button
                key={hour}
                type="button"
                aria-label={`Ore ${hour}, ${count} ${count === 1 ? "scheda" : "schede"}`}
                aria-pressed={highlighted}
                onMouseEnter={() => setHovered(hour)}
                onFocus={() => { setHovered(null); setSelected(hour); }}
                onClick={() => setSelected(hour)}
                className="relative flex h-44 flex-1 flex-col items-center justify-end rounded-lg text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#c44a84]"
              >
                <span className={`mb-1.5 font-semibold ${highlighted ? "text-[#a52d62] dark:text-pink-200" : "text-[var(--muted)]"}`}>{count}</span>
                <span
                  aria-hidden
                  className={`w-[58%] max-w-9 rounded-t-md transition-colors duration-150 motion-reduce:transition-none ${highlighted ? "bg-[#d6578c] dark:bg-pink-300" : "bg-[#57344f] dark:bg-[#b9a2c2]"}`}
                  style={{ height: count ? Math.max(2, 112 * count / peak.count) : 0 }}
                />
                <span className={`grid h-9 place-items-center ${highlighted ? "font-bold" : "text-[var(--muted)]"}`}>{hour.slice(0, 2)}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-[var(--line)] pt-2 text-xs">
        <div aria-live="polite" aria-atomic="true" className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1">
          {hasData && (
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#96335e] dark:text-pink-200">
              <Clock3 size={15} aria-hidden /> Ora di punta · {peak.hour}
            </span>
          )}
          {active.locations.filter((location) => location.count > 0).map((location) => (
            <span key={location.name} className="text-[var(--muted)]">{location.name} <strong className="text-[var(--ink)]">{location.count}</strong></span>
          ))}
          {!active.count && <span className="text-[var(--muted)]">{hasData ? `Nessuna scheda alle ${active.hour}` : "Nessuna scheda completata oggi"}</span>}
        </div>
        {hasData && (
          <Link href={`${todayUrl}&hour=${active.hour.slice(0, 2)}`} className="inline-flex min-h-11 items-center gap-1 rounded-md font-semibold tabular-nums hover:underline focus-visible:outline-2">
            Schede delle {active.hour} <ArrowUpRight size={15} aria-hidden />
          </Link>
        )}
      </div>
    </section>
  );
}
