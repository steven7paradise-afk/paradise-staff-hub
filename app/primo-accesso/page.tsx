"use client";
import { useEffect, useState, type FormEvent } from "react";

export default function FirstAccess() {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => { setToken(window.location.hash.slice(1)); }, []);
  async function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const next = values.get("next");
    if (next !== values.get("confirm")) return setError("Le password non coincidono.");
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/attiva", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, email: values.get("email"), password: values.get("password"), next }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) return setError(result.error || "Attivazione non riuscita.");
      window.history.replaceState(null, "", "/primo-accesso");
      setToken("");
      setDone(true);
    } catch { setError("Verifica la connessione e riprova."); }
    finally { setBusy(false); }
  }
  return <main className="grid min-h-dvh place-items-center bg-[#f7f4f6] p-4 text-[#251922] dark:bg-neutral-950 dark:text-white">
    <section className="w-full max-w-md space-y-5 rounded-3xl bg-white p-6 shadow-sm sm:p-8 dark:bg-neutral-900">
      <p className="font-semibold text-[#914365] dark:text-pink-200">Paradise Staff</p>
      <h1 className="text-3xl font-bold tracking-tight">{done ? "Account attivato" : "Primo accesso"}</h1>
      {done ? <><p>Ora puoi usare la nuova password su Staff e My Paradise.</p><a className="block font-semibold underline" href="/login">Accedi a Staff</a></> :
        !token ? <p>Apri il link personale ricevuto o scansiona il QR di attivazione.</p> :
        <form className="space-y-4" onSubmit={activate}>
          <p>Inserisci la password provvisoria e scegline una personale di almeno 8 caratteri.</p>
          {([["email","Email","email"],["password","Password provvisoria","current-password"],["next","Nuova password","new-password"],["confirm","Conferma nuova password","new-password"]] as const).map(([name,label,autocomplete]) =>
            <label key={name} className="block text-sm font-semibold">{label}
              <input required name={name} type={name === "email" ? "email" : "password"} autoComplete={autocomplete}
                minLength={name === "email" ? 1 : 8} className="mt-1 block min-h-12 w-full rounded-2xl bg-neutral-100 px-4 text-base focus:outline-pink-400 dark:bg-neutral-800"/>
            </label>)}
          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
          <button disabled={busy} className="min-h-12 w-full rounded-2xl bg-[#f6bed9] font-bold text-[#321527]">{busy ? "Attivazione…" : "Attiva account"}</button>
        </form>}
    </section>
  </main>;
}
