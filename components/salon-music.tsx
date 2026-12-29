"use client";
import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Plus,
  X,
} from "lucide-react";
import {
  playlists,
  suggestions,
  playlistId,
  type Playlist,
  type Playback,
} from "@/lib/salon-music";
import styles from "./salon-music.module.css";

const url = "/api/appointments/pc/music";
const link = (id: string) => "https://open.spotify.com/playlist/" + id;
const time = (n: number) =>
  Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
async function post(data: object, path = url) {
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-staff-music": "1" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(9000),
  });
  const json = await r.json().catch(() => null);
  if (!r.ok || !json)
    throw Error(json?.error || "Operazione non riuscita. Riprova.");
  return json;
}
export function SalonMusic() {
  const [shelfOpen,setShelfOpen]=useState(false);
  const [list, setList] = useState(playlists),
    [reading, setReading] = useState<Playback | null>(null);
  const [loaded, setLoaded] = useState(false),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const [query, setQuery] = useState(""),
    [item, setItem] = useState<Playlist | null>(null),
    [err, setErr] = useState(""),
    [sending, setSending] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    pending = useRef<{ nonce: string; until: number } | null>(null);
  useEffect(() => {
    let stop = false,
      timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        if (document.hidden) return;
        const r = await fetch(url, {
          cache: "no-store",
          signal: AbortSignal.timeout(5500),
        });
        if (!r.ok) throw Error();
        const data = await r.json();
        if (stop) return;
        setReading(data.reading);
        setList(data.list);
        setLoaded(true);
        if (pending.current && data.result?.nonce === pending.current.nonce) {
          pending.current = null;
          setBusy(false);
          setNotice(
            data.result.ok ? "" : "Sonos non ha confermato il comando.",
          );
        }
      } catch {
        if (!stop) {
          setReading(null);
          setLoaded(true);
        }
      } finally {
        if (!stop) {
          if (pending.current && Date.now() > pending.current.until) {
            pending.current = null;
            setBusy(false);
            setNotice("Comando non confermato. Controlla il gruppo.");
          }
          timer = setTimeout(poll, pending.current ? 1200 : 4500);
        }
      }
    }
    void poll();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, []);
  async function command(action: string, id?: string) {
    if (busy || !reading) return;
    setBusy(true);
    setNotice("");
    try {
      const data = await post({ action, id });
      pending.current = { nonce: data.nonce, until: Date.now() + 15000 };
    } catch {
      setNotice("Comando non disponibile. Riprova.");
      setBusy(false);
    }
  }
  async function lookup() {
    setSending(true);
    setErr("");
    try {
      const data = await post({ action: "lookup", link: query });
      if (!data.item || list.some((p) => p.id === data.item.id))
        setErr(data.item ? "Già approvata." : "Playlist non trovata.");
      else setItem(data.item);
    } catch {
      setErr("Verifica il link e riprova.");
    } finally {
      setSending(false);
    }
  }
  async function send(form: HTMLFormElement) {
    if (!item || sending) return;
    const pin = new FormData(form).get("pin");
    form.reset();
    setSending(true);
    setErr("");
    try {
      await post(
        { pin, salone: "repubblica", musicProposal: link(item.id) },
        "/api/appointments/pc/pin-entry",
      );
      dialog.current?.close();
      setNotice("Richiesta inviata alla Direzione.");
    } catch (e) {
      setErr(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "Invio non confermato. Riprova.",
      );
    } finally {
      setSending(false);
    }
  }
  const active = list.find((x) => x.id === reading?.playlist);
  const cover = (i: number) => (
    <span aria-hidden className={styles.art} data-cover={i % 6} />
  );
  const disabled = busy || !reading;
  return (
    <section className={styles.music} aria-label="Musica in salone">
      <div className={styles.bar}>
        {cover(active ? list.indexOf(active) : 3)}
        <div className={styles.track}>
          <span>
            <AudioLines size={15} />
            {!loaded
              ? "Collegamento…"
              : !reading
                ? "Sonos non disponibile"
                : reading.playing
                  ? "In riproduzione"
                  : "In pausa"}
            {active ? " · " + active.title : ""}
          </span>
          <strong>{reading?.title || "Musica in salone"}</strong>
          <small>
            {reading
              ? [reading.artist, reading.rooms + " stanze"]
                  .filter(Boolean)
                  .join(" · ")
              : "Gruppo Ingresso"}
          </small>
        </div>
        <div className={styles.controls}>
          <button
            disabled={disabled}
            onClick={() => command("previous")}
            aria-label="Brano precedente"
          >
            <SkipBack />
          </button>
          <button
            disabled={disabled}
            onClick={() => command(reading?.playing ? "pause" : "play")}
            aria-label={reading?.playing ? "Pausa" : "Riprendi"}
          >
            {reading?.playing ? <Pause /> : <Play />}
          </button>
          <button
            disabled={disabled}
            onClick={() => command("next")}
            aria-label="Brano successivo"
          >
            <SkipForward />
          </button>
        </div>
        {reading && reading.duration > 0 && (
          <div className={styles.progress}>
            <progress
              aria-label="Avanzamento"
              max={reading.duration}
              value={reading.position}
            />
            <div>
              {time(reading.position)}
              <span>{time(reading.duration)}</span>
            </div>
          </div>
        )}
        <button type="button" aria-expanded={shelfOpen} onClick={()=>setShelfOpen(v=>!v)}>Playlist</button>
      </div>
      <div className={styles.shelf} hidden={!shelfOpen}>
        <h3>Playlist approvate</h3>
        <div className={styles.grid}>
          {list.map((p, i) => (
            <button
              key={p.id}
              aria-pressed={p.id === active?.id}
              disabled={disabled}
              onClick={() => command("select", p.id)}
            >
              {cover(i)}
              <span>{p.title}</span>
            </button>
          ))}
        </div>
        <div className={styles.foot}>
          <small role="status">
            {busy
              ? "Comando in corso…"
              : notice || "PIN richiesto solo per le proposte"}
          </small>
          <button
            onClick={() => {
              setItem(null);
              setErr("");
              setQuery("");
              dialog.current?.showModal();
            }}
          >
            <Plus size={16} /> Proponi playlist
          </button>
        </div>
      </div>
      <dialog
        ref={dialog}
        onClose={() => {
          setItem(null);
          setQuery("");
          setErr("");
        }}
      >
        <div className={styles.foot}>
          <h3>Proponi playlist</h3>
          <button aria-label="Chiudi" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </div>
        {item ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(e.currentTarget);
            }}
          >
            <strong>{item.title}</strong>
            <p>
              La Direzione riceverà il tuo nome, la sede e l’orario della
              proposta.
            </p>
            <input
              name="pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              required
              minLength={4}
              maxLength={6}
              pattern="[0-9]{4,6}"
              aria-label="PIN personale"
              placeholder="PIN personale"
            />
            <button className={styles.submit} disabled={sending}>
              Invia alla Direzione
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() => {
                setErr("");
                setItem(null);
              }}
            >
              Torna alla ricerca
            </button>
          </form>
        ) : (
          <>
            <p>
              Cerca tra i suggerimenti o incolla il link di una playlist
              pubblica di Spotify.
            </p>
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setErr("");
              }}
              placeholder="Titolo o link Spotify"
              aria-label="Cerca playlist"
              maxLength={512}
            />
            {playlistId(query) ? (
              <button
                className={styles.submit}
                disabled={sending}
                onClick={lookup}
              >
                Verifica playlist
              </button>
            ) : (
              suggestions
                .filter(
                  (x) =>
                    !list.some((p) => p.id === x.id) &&
                    x.title.toLowerCase().includes(query.trim().toLowerCase()),
                )
                .map((x) => (
                  <button key={x.id} onClick={() => setItem(x)}>
                    {x.title}
                    <Plus size={16} />
                  </button>
                ))
            )}
            {query &&
              !playlistId(query) &&
              !suggestions.some((x) =>
                x.title.toLowerCase().includes(query.toLowerCase()),
              ) && <p>Per altri titoli incolla un link da open.spotify.com.</p>}
          </>
        )}
        {err && <p role="alert">{err}</p>}
      </dialog>
    </section>
  );
}
