import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Search, X, type LucideIcon } from "lucide-react";
import "./cash-menu.css";

type Action = { title: string; icon: LucideIcon; id?: string; tone?: string } &
  ({ href: string } | { run: () => void });

export type CashGroup = { title: string; quick?: boolean; items: (Action | undefined)[] };

export function CashMenu({ groups }: { groups: CashGroup[] }) {
  const [query, setQuery] = useState("");
  const filter = query.trim().toLocaleLowerCase("it");
  const visible = groups.map(group => ({
    ...group,
    items: group.items.filter((item): item is Action =>
      Boolean(item && item.title.toLocaleLowerCase("it").includes(filter))),
  })).filter(group => group.items.length);
  const date = new Date().toLocaleDateString("it-IT", {
    weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Rome",
  });

  return <div className="cash-surface">
    <div className="cashmenu">
      <header>
        <img src="/paradise-logo-sidebar.png" alt="Paradise Beauty" />
        <div><h1>Cassa</h1><p>{date}</p></div>
        <div className="finder">
          <Search aria-hidden />
          <input placeholder="Cerca operazione" aria-label="Cerca operazione" value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Escape") setQuery("");
              if (event.key === "Enter" && !event.nativeEvent.isComposing && visible.length === 1 && visible[0].items.length === 1) {
                event.preventDefault();
                event.currentTarget.closest(".cashmenu")?.querySelector<HTMLElement>("section button, section a")?.click();
              }
            }} />
          {query && <button type="button" aria-label="Cancella ricerca" onClick={() => setQuery("")}><X /></button>}
        </div>
      </header>
      {visible.map(group => <section key={group.title} aria-label={group.title}
        data-kind={group.title === "Ordini e clienti" ? "orders" : undefined}>
        <h2>{group.title}</h2>
        <div className={group.quick ? "quick" : "other"}>
          {group.items.map(item => {
            const Icon = item.icon;
            const key = item.id ?? item.title;
            const content = <><span><Icon aria-hidden /></span><strong>{item.title}</strong><ArrowUpRight aria-hidden /></>;
            return "href" in item
              ? <Link key={key} href={item.href}>{content}</Link>
              : <button key={key} type="button" className={item.tone} onClick={item.run}>{content}</button>;
          })}
        </div>
      </section>)}
      {!visible.length && <p role="status">Nessuna operazione trovata. <button type="button" onClick={() => setQuery("")}>Mostra tutte</button></p>}
    </div>
  </div>;
}
