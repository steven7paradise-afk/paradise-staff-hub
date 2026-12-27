export function cashPeriod(today: string, month?: string, day?: string) {
  const selectedMonth = month && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month) ? month : today.slice(0, 7);
  const yesterday = new Date(today + "T00:00:00Z");
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const yesterdayKey = yesterday.toISOString().slice(0, 10);
  const fallback = selectedMonth === today.slice(0, 7)
    ? (yesterdayKey.startsWith(selectedMonth) ? yesterdayKey : today)
    : selectedMonth + "-01";
  const valid = day && /^\d{4}-\d{2}-\d{2}$/.test(day) && day.startsWith(selectedMonth)
    && new Date(day + "T00:00:00Z").getUTCDate() === Number(day.slice(-2));
  return { selectedMonth, selectedDayKey: valid ? day : fallback, yesterdayKey };
}

export function cashDayHref(day: string, filters: string) {
  return `/cash?month=${day.slice(0, 7)}&day=${day}${filters}#dettaglio-giorno`;
}
