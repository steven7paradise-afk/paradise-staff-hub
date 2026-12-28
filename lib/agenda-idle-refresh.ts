// Wait for a quiet moment without losing changes received in a hidden tab.
export function scheduleAgendaRefresh(refresh: () => void, page: Document = document) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const events = ["visibilitychange", "focusout", "scroll", "pointerdown", "keydown"];
  function schedule() {
    clearTimeout(timer);
    if (page.hidden) return;
    timer = setTimeout(() => {
      if (page.hidden || page.activeElement?.matches("input, textarea, select, [contenteditable=true]")) return;
      dispose();
      refresh();
    }, 850);
  }
  function dispose() {
    clearTimeout(timer);
    for (const event of events) page.removeEventListener(event, schedule, { capture: true });
  }
  for (const event of events) page.addEventListener(event, schedule, { capture: true, passive: true });
  schedule();
  return dispose;
}
