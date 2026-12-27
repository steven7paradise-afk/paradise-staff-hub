"use client";
import { useEffect, useState } from "react";

export function EmployeeInvite({ url }: { url: string }) {
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let current = true;
    setQr("");
    void import("qrcode").then(q => q.toDataURL(url, { width: 224, margin: 3 }))
      .then(image => { if (current) setQr(image); }).catch(() => {});
    return () => { current = false; };
  }, [url]);
  return <div className="space-y-2 text-center">
    <p>Invito personale monouso valido 48 ore. Mostra il QR solo al nuovo lavoratore.</p>
    {qr && <img className="mx-auto rounded-xl" src={qr} alt="QR per il primo accesso" width="200" height="200"/>}
    <button type="button" className="min-h-11 rounded-xl bg-[#f6bed9] px-4 text-[#321527]" onClick={async () => {
      try { await navigator.clipboard.writeText(url); setCopied(true); } catch { window.prompt("Copia il link personale", url); }
    }}>{copied ? "Link copiato" : "Copia link personale"}</button>
  </div>;
}
