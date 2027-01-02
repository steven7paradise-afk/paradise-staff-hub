type Service = { id: string; paradiseNote?: string | null; isCanceled?: boolean | null };

// Only the office notes already visible to this viewer can supply a badge.
export function glowUpLabel(services: Service[], notes: Record<string, string>) {
  for (const service of services) {
    if (service.isCanceled) continue;
    const note = (notes[service.id] ?? service.paradiseNote ?? "").trim();
    if (!/\bthe last glow up\b/i.test(note)) continue;
    const balance = note.match(/^🟠 Saldo (\d+(?:,\d{1,2})?) € · ✨ The Last Glow Up\b/i);
    if (balance) return balance[1] + " €";
    if (/^🟢 Pagato tutto · ✨ The Last Glow Up\b/i.test(note)) return "Pagato tutto";
    return "Promo";
  }
  return null;
}
