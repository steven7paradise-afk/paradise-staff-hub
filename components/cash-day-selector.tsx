"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { cashDayHref } from "@/lib/cash-navigation";

export function CashDaySelector({ selectedDay, today, yesterday, filters }: {
  selectedDay: string;
  today: string;
  yesterday: string;
  filters: string;
}) {
  const router = useRouter();
  return (
    <div className="cash-date-controls">
      <input
        type="date"
        value={selectedDay}
        onChange={(event) => {
          const day = event.target.value;
          if (day && event.target.validity.valid) router.push(cashDayHref(day, filters));
        }}
        aria-label="Seleziona il giorno da controllare"
        className="h-11 min-w-0 flex-1 rounded-md border border-black/15 bg-white px-2 text-sm font-bold focus-visible:ring-2 focus-visible:ring-[#A74758] sm:w-40 sm:flex-none"
      />
      {[[yesterday, "Ieri"], [today, "Oggi"]].map(([day, label]) => (
        <Link key={day} href={cashDayHref(day, filters)} aria-current={day === selectedDay ? "date" : undefined}
          className="grid h-11 place-items-center rounded-md px-3 text-sm font-bold hover:bg-black/5 aria-[current=date]:bg-[#A74758] aria-[current=date]:text-white">
          {label}
        </Link>
      ))}
    </div>
  );
}
