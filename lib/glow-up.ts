type Service = { id: string; glowUp?: ReturnType<typeof repubblicaGlowUp>; paradiseNote?: string | null; isCanceled?: boolean | null };

// Expose only the standardized promotion fields, never office free text.
export function repubblicaGlowUp(note: string, order: string | null | undefined) {
  const match = note.trim().match(/^(?:🟢 Pagato tutto|🟠 Saldo (\d+(?:,\d{1,2})?) €) · ✨ The Last Glow Up(?:$| · |\n)/u);
  if (!match) return null;
  const code = order?.trim().match(/^#?(\d{1,8})$/)?.[1];
  return { label: match[1] ? match[1] + " €" : "Pagato tutto", code: code ? "#" + code : null };
}

export function glowUpLabel(services: Service[], notes: Record<string, string>) {
  for (const service of services) {
    if (service.isCanceled) continue;
    if (service.glowUp && !service.paradiseNote) return service.glowUp.label;
    const note = (notes[service.id] ?? service.paradiseNote ?? "").trim();
    if (!/\bthe last glow up\b/i.test(note)) continue;
    return repubblicaGlowUp(note, null)?.label ?? "Promo";
  }
  return null;
}
