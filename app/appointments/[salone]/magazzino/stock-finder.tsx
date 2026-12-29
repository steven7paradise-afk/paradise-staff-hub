"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Search,
  RefreshCw,
  Scissors,
  Warehouse,
  X,
} from "lucide-react";
import { families, matches, type HairRow } from "@/lib/hair-stock";
import s from "./stock.module.css";

function Qty({ n }: { n: number | null }) {
  return (
    <span
      className={n === null ? s.missing : n ? s.positive : s.zero}
      title={
        n === null
          ? "Dato non disponibile"
          : n
            ? n + " pezzi disponibili"
            : "Esaurito"
      }
    >
      {n ?? "—"}
    </span>
  );
}
function Picture({ row }: { row: HairRow }) {
  const [failed, setFailed] = useState(false);
  const code = row.name.split(" - ")[0];
  return row.image && !failed ? (
    <img
      className={s.pic}
      loading="lazy"
      alt=""
      src={row.image}
      onError={() => setFailed(true)}
    />
  ) : (
    <span className={s.pic}>
      {code.length <= 5 ? code : <Scissors size={19} />}
    </span>
  );
}
export default function StockFinder({
  stock,
}: {
  stock: { at: number; rows: HairRow[] } | null;
}) {
  const [q, setQ] = useState(""),
    [category, setCategory] = useState(""),
    [size, setSize] = useState(""),
    [site, setSite] = useState(""),
    [limit, setLimit] = useState(24);
  const router = useRouter(),
    [busy, start] = useTransition();
  const reset = () => {
    setQ("");
    setCategory("");
    setSize("");
    setSite("");
    setLimit(24);
  };
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") start(() => router.refresh());
    };
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
  const groups = new Map<string, HairRow[]>();
  for (const row of stock?.rows || []) {
    if (
      (category && row.category !== category) ||
      (size && String(row.size) !== size) ||
      (site === "salon" && !row.salon) ||
      (site === "showroom" && !row.showroom) ||
      !matches(row, q)
    )
      continue;
    const id = row.id.split("-")[0];
    const group = groups.get(id) || [];
    group.push(row);
    groups.set(id, group);
  }
  const time = stock
    ? new Date(stock.at).toLocaleTimeString("it-IT", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/Rome",
      })
    : "";
  return (
    <section className={s.page}>
      <header className={s.top}>
        <div className={s.brand}>
          <img src="/paradise-logo-sidebar.png" alt="Paradise Beauty" />
          <div><h1>Magazzino</h1><p>Disponibilità capelli</p></div>
        </div>
        <div className={s.actions}>
        <Link href="/appointments/repubblica">
          <ArrowLeft size={16} /> Agenda Repubblica
        </Link>
        <button onClick={() => start(() => router.refresh())} disabled={busy}>
          <RefreshCw size={15} />
          {busy ? "Aggiornamento…" : time ? "Aggiorna · " + time : "Riprova"}
        </button>
        </div>
      </header>
      <div className={s.tools}>
      <div role="search" className={s.search}>
        <Search size={23} />
        <input
          aria-label="Cerca capelli"
          enterKeyHint="search"
          value={q}
          placeholder="Colore, codice o misura"
          onChange={(e) => {
            setQ(e.target.value);
            setLimit(24);
          }}
        />
        {q && (
          <button aria-label="Cancella ricerca" onClick={() => setQ("")}>
            <X size={20} />
          </button>
        )}
      </div>
      <div className={s.filters} role="group" aria-label="Tipo di extension">
        {["", ...families].map((c) => (
          <button
            key={c}
            aria-pressed={category === c}
            onClick={() => {
              setCategory(c);
              setLimit(24);
            }}
          >
            {c || "Tutti"}
          </button>
        ))}
      </div>
      <div className={s.toolbar}>
        <select
          aria-label="Lunghezza"
          value={size}
          onChange={(e) => {
            setSize(e.target.value);
            setLimit(24);
          }}
        >
          <option value="">Tutte le misure</option>
          {[40, 50, 55, 65, 75].map((n) => (
            <option key={n} value={n}>
              {n} cm
            </option>
          ))}
        </select>
        <select
          aria-label="Disponibilità per sede"
          value={site}
          onChange={(e) => {
            setSite(e.target.value);
            setLimit(24);
          }}
        >
          <option value="">Tutte le sedi</option>
          <option value="salon">Disponibili in Salone</option>
          <option value="showroom">Disponibili in Showroom</option>
        </select>
        {(category || size || site || q) && (
          <button onClick={reset}>Azzera filtri</button>
        )}
      </div>
      </div>
      {!stock ? (
        <p role="alert">
          Non riesco a leggere le giacenze. Premi Riprova per aggiornare.
        </p>
      ) : (
        <>
          <div className={s.meta}>
            <strong role="status">
              {groups.size} {groups.size === 1 ? "prodotto" : "prodotti"}
            </strong>
            <span>Pezzi per sede · 0 esaurito · — dato assente</span>
          </div>
          {!groups.size ? (
            <div className={s.empty}>
              <p>Nessun prodotto corrisponde alla ricerca.</p>
              <button onClick={reset}>Mostra tutti i prodotti</button>
            </div>
          ) : (
            <div className={s.results}>
              {Array.from(groups.entries())
                .slice(0, limit)
                .map(([id, rows]) => {
                  const row = rows[0];
                  return (
                    <article key={id} className={s.item}>
                      <div className={s.details}>
                        <Picture row={row} />
                        <div>
                          <h2>
                            {row.name.split(" - ").slice(0, 2).join(" - ")}
                          </h2>
                          <p>
                            {row.category} · {row.weight}
                          </p>
                        </div>
                      </div>
                      <table aria-label={row.name}>
                        <thead>
                          <tr>
                            <th scope="col">Misura</th>
                            <th scope="col">
                              <Scissors />
                              Salone
                            </th>
                            <th scope="col">
                              <Warehouse />
                              Showroom
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((r) => (
                            <tr key={r.id}>
                              <th scope="row">{r.size} cm</th>
                              <td>
                                <Qty n={r.salon} />
                              </td>
                              <td>
                                <Qty n={r.showroom} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </article>
                  );
                })}
            </div>
          )}
          {groups.size > limit && (
            <button className={s.more} onClick={() => setLimit((n) => n + 24)}>
              Mostra altri prodotti
            </button>
          )}
        </>
      )}
    </section>
  );
}
