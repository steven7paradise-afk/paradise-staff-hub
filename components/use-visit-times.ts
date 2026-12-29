"use client";
import {useEffect, useState} from "react";
import type {VisitEnd} from "@/lib/appointment-visit-clock";
import {appointmentDateKey} from "@/lib/appointment-date";

export function useVisitTimes(arrivals: [string,string][]) {
  const key = JSON.stringify(arrivals);
  const [ends,setEnds] = useState<Record<string,VisitEnd>>({});
  const [unavailable,setUnavailable] = useState(false);
  useEffect(() => {
    const items: [string,string][] = JSON.parse(key);
    if (!items.length) return;
    let busy = false;
    let finished = false;
    const controller = new AbortController();
    async function check() {
      if (busy || finished || document.hidden) return;
      busy = true;
      try {
        const result: Record<string,VisitEnd> = {};
        let failed = false;
        for (let i=0; i<items.length; i+=200) {
          const response = await fetch("/api/appointments/visit-times", {
            method:"POST", headers:{"Content-Type":"application/json"},
            body:JSON.stringify({ids:items.slice(i,i+200).map(([id])=>id)}),
            signal:controller.signal, cache:"no-store",
          });
          if (!response.ok) throw new Error();
          const data = await response.json();
          Object.assign(result,data.ends);
          failed ||= !!data.unavailable;
        }
        if (controller.signal.aborted) return;
        setEnds(result);
        setUnavailable(failed);
        finished = !failed && items.every(([id,start]) => result[id]?.arrivedAt === start || appointmentDateKey(new Date(start)) < appointmentDateKey());
      } catch {
        if (!controller.signal.aborted) setUnavailable(true);
      } finally {busy=false;}
    }
    void check();
    const interval = window.setInterval(check,20000);
    window.addEventListener("staff:payment",check);
    document.addEventListener("visibilitychange",check);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("staff:payment",check);
      document.removeEventListener("visibilitychange",check);
    };
  },[key]);
  return {ends,unavailable};
}
