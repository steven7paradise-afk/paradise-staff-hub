"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, CalendarClock, LayoutDashboard, WalletCards, ClipboardList } from "lucide-react";
import styles from "./staff-header.module.css";

const destinations = [
  ["/dashboard", LayoutDashboard],
  ["/appointments", CalendarClock],
  ["/schedules", CalendarDays],
  ["/cash", WalletCards],
  ["/my-shifts", ClipboardList],
] as const;

export function StaffHeader({items, children}: {
  items: {href: string; label: string}[];
  children: React.ReactNode;
}) {
  const path = usePathname();
  return <div className={styles.bar}>
    <nav aria-label="Sezioni principali" className={styles.tabs}>
      {destinations.map(([href, Icon]) => {
        const item = items.find(entry => entry.href === href);
        if (!item) return null;
        return <Link key={href} href={href} aria-current={path === href || path?.startsWith(href + "/") ? "page" : undefined}>
          <Icon size={17} aria-hidden="true"/>{item.label}
        </Link>;
      })}
    </nav>
    {children}
  </div>;
}
