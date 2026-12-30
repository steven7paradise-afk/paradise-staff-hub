"use client";

import { useEffect } from "react";
import { AppointmentIdleSession, appointmentLoginMarker, APPOINTMENT_VIEW_TIMEOUT_MS } from "@/lib/appointment-idle-session";
import { endAppointmentWorkerSession } from "@/lib/appointment-logout";

type Props = { redirectTo: string; login?: string; expiresAt?: number };
const storageKey = "appointments:pc-activity";

export function AppointmentIdleSessionGuard({ redirectTo, login, expiresAt }: Props) {
  useEffect(() => {
    const session = new AppointmentIdleSession(Date.now(), APPOINTMENT_VIEW_TIMEOUT_MS, expiresAt);
    const controller = new AbortController();
    let pending: Promise<void> | null = null;
    let lastRenewal = 0;
    let lastAction = -Infinity;
    let dirty = false;
    let locked = false;
    let ending = false;
    let retry: number | undefined;
    let cover: HTMLDialogElement | undefined;

    // Share only timestamps between tabs opened under the same PIN login.
    const sameLogin = () => document.cookie.split(/;\s*/).find(pair =>
      pair.startsWith(appointmentLoginMarker + "="))?.split("=")[1] === login;
    const sync = (now: number) => {
      if (!login) return;
      try {
        const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
        if (saved?.login === login) session.restore(saved, now);
      } catch { /* Safari may restrict storage. Keep the tab's own timer. */ }
    };
    const persist = () => {
      if (!login) return;
      try { localStorage.setItem(storageKey, JSON.stringify({ login, ...session.snapshot() })); }
      catch { /* The local timer remains active. */ }
    };
    const finish = async () => {
      // A late renewal must not restore the operator after logout.
      await pending;
      if (controller.signal.aborted) return;
      if (!sameLogin()) {
        window.location.replace(redirectTo);
        return;
      }
      try {
        const destination = await endAppointmentWorkerSession();
        window.location.replace(destination || redirectTo);
      } catch {
        if (controller.signal.aborted) return;
        if (cover) cover.textContent = "Postazione bloccata. Riprovo appena torna la connessione…";
        retry = window.setTimeout(finish, 5000);
      }
    };
    const lock = () => {
      if (locked || controller.signal.aborted) return;
      locked = true;
      cover = document.createElement("dialog");
      cover.style.cssText = "position:fixed;inset:0;margin:0;width:100%;height:100%;max-width:none;max-height:none;border:0;background:white;color:#242424;display:grid;place-items:center";
      cover.textContent = "Postazione bloccata. Inserisci di nuovo il PIN.";
      cover.oncancel = event => event.preventDefault();
      document.body.append(cover);
      cover.showModal();
      void finish();
    };
    const valid = (now: number) => {
      if (locked || ending) return false;
      sync(now);
      if (sameLogin() && !session.expired(now)) return true;
      lock();
      return false;
    };
    const renew = (now: number, leaving = false) => {
      if (pending || !dirty || (!leaving && (document.hidden || now - lastRenewal < 10000))) return;
      dirty = false;
      lastRenewal = now;
      pending = fetch("/api/appointments/pc/activity", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activityAgeMs: session.age(now) }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      }).then(response => {
        if (response.status === 401 || response.status === 403) lock();
        else if (!response.ok) dirty = true;
      }).catch(() => { dirty = true; }).finally(() => { pending = null; });
    };
    const activity = (event: Event) => {
      const now = Date.now();
      if (document.hidden || locked || ending) return;
      const draft = event.type === "appointments:draft-edited";
      // Ignore background refreshes, including automatic payment lookups.
      if (draft ? now - lastAction > 750 : !event.isTrusted) return;
      if (!valid(now)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (!draft && event.type !== "wheel") lastAction = now;
      session.interact(now, draft || event.type === "input" || event.type === "change" || event.type === "drop");
      persist();
      dirty = true;
    };
    const check = () => {
      const now = Date.now();
      if (valid(now)) renew(now, document.hidden);
    };
    const stop = () => { ending = true; };
    const resume = () => { ending = false; check(); };
    const events = ["pointerdown", "keydown", "wheel", "click", "input", "change", "drop", "appointments:draft-edited"];
    const options = { capture: true, signal: controller.signal };
    events.forEach(name => window.addEventListener(name, activity, options));
    document.addEventListener("visibilitychange", check, options);
    window.addEventListener("focus", check, options);
    window.addEventListener("pageshow", check, options);
    window.addEventListener("appointments:session-ending", stop, options);
    window.addEventListener("appointments:logout-failed", resume, options);
    const timer = window.setInterval(check, 1000);
    check();
    if (!locked) persist();
    return () => {
      controller.abort();
      window.clearTimeout(retry);
      window.clearInterval(timer);
      cover?.remove();
    };
  }, [redirectTo, login, expiresAt]);
  return null;
}
