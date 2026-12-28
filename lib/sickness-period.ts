// Leave requests use inclusive calendar dates, independently of time of day.
export function daysInPeriod(start: string, end: string, year: number, month?: number) {
  const lower = Date.UTC(year, month ?? 0, 1);
  const upper = Date.UTC(year, month === undefined ? 12 : month + 1, 1);
  const first = Math.max(lower, Date.parse(start.slice(0, 10)));
  const after = Math.min(upper, Date.parse(end.slice(0, 10)) + 86400000);
  return Math.max(0, (after - first) / 86400000);
}

export function sicknessDates(start: unknown, end: unknown) {
  function parse(value: unknown) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(+date) && date.toISOString().slice(0,10) === value ? date : null;
  }
  const start_date = parse(start), end_date = parse(end);
  if (!start_date || !end_date || start_date > end_date) return null;
  return {start_date, end_date};
}
