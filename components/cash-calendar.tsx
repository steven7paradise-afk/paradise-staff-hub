import Link from "next/link";
import { cashDayHref } from "@/lib/cash-navigation";

export function CashCalendar({ days, selectedDay, filters, monthLabel }: {
  days: { key: string; date: Date; net: string | null }[];
  selectedDay: string;
  filters: string;
  monthLabel: string;
}) {
  return (
    <nav aria-label={`Calendario di ${monthLabel}`} className="mt-3 min-w-0">
      <div className="grid grid-cols-7 gap-1 text-center tabular-nums">
        {["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"].map(name => (
          <span key={name} className="pb-1 text-xs font-semibold opacity-65">{name}</span>
        ))}
        {days.map(({ key, date, net }) => {
          const active = selectedDay === key;
          const label = date.getDate() + " " + monthLabel + (net ? ", netto " + net : ", nessun movimento");
          return (
            <Link key={key} href={cashDayHref(key, filters)} prefetch={false}
              style={date.getDate() === 1 ? { gridColumnStart: (date.getDay() + 6) % 7 + 1 } : undefined}
              aria-current={active ? "date" : undefined} aria-label={label} title={label}
              className={`flex min-h-11 flex-col items-center justify-center gap-1 rounded-lg text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#A74758] ${active ? "bg-[#91384D] text-white" : "hover:bg-[#FAF0F4] dark:hover:bg-white/10"}`}>
              {date.getDate()}
              <span aria-hidden className={`size-1.5 rounded-full ${net ? active ? "bg-white" : "bg-[#A74758]" : "bg-transparent"}`} />
            </Link>
          );
        })}
      </div>
      <p className="mt-3 flex items-center justify-center gap-2 text-xs font-medium">
        <span aria-hidden className="size-1.5 rounded-full bg-[#A74758]" /> Giorni con movimenti
      </p>
    </nav>
  );
}
