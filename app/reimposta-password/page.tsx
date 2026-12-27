"use client";
import { useEffect, useState, type FormEvent } from "react";

export default function ResetPassword() {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => { setToken(window.location.hash.slice(1)); }, []);
  async function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const next = values.get("next");
    if (next !== values.get("confirm")) return setError("Le password non coincidono.");
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/reimposta-password", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, next }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) return setError(result.error || "Modifica non riuscita.");
      window.history.replaceState(null, "", "/reimposta-password");
      setToken("");
      setDone(true);
    } catch { setError("Verifica la connessione e riprova."); }
    finally { setBusy(false); }
  }
  return <main className="grid min-h-dvh place-items-center bg-[#f7f4f6] p-4 text-[#251922] dark:bg-neutral-950 dark:text-white">
    <section className="w-full max-w-md space-y-5 rounded-3xl bg-white p-6 shadow-sm sm:p-8 dark:bg-neutral-900">
      <p className="font-semibold text-[#914365] dark:text-pink-200">Paradise Staff</p>
      <h1 className="text-3xl font-bold tracking-tight">{done ? "Password aggiornata" : "Reimposta password"}</h1>
      {done ? <><p>Ora puoi usare la nuova password su Staff e My Paradise.</p><a className="block font-semibold underline" href="/login">Accedi a Staff</a></> :
        !token ? <p>Apri il link personale ricevuto via email.</p> :
        <form className="space-y-4" onSubmit={reset}>
          <p>Scegli una nuova password di almeno 8 caratteri per My Paradise.</p>
          {([["next","Nuova password","new-password"],["confirm","Conferma nuova password","new-password"]] as const).map(([name,label,autocomplete]) =>
            <label key={name} className="block text-sm font-semibold">{label}
              <input required name={name} type="password" autoComplete={autocomplete}
                minLength={8} className="mt-1 block min-h-12 w-full rounded-2xl bg-neutral-100 px-4 text-base focus:outline-pink-400 dark:bg-neutral-800"/>
            </label>)}
          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
          <button disabled={busy} className="min-h-12 w-full rounded-2xl bg-[#f6bed9] font-bold text-[#321527]">{busy ? "Salvataggio…" : "Salva nuova password"}</button>
        </form>}
    </section>
  </main>;
}
