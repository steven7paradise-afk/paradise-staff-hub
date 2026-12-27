export type VisibleScheduleMonth = {
  month: number;
  year: number;
};

function romeDateParts(referenceDate = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(referenceDate);

  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = Number(parts.find((part) => part.type === "day")?.value);

  return {
    year,
    month: month - 1,
    day,
  };
}

export function visibleScheduleMonthsForEmployee(referenceDate = new Date(), includeNextMonth = true): VisibleScheduleMonth[] {
  const current = romeDateParts(referenceDate);
  const months: VisibleScheduleMonth[] = [{ month: current.month, year: current.year }];

  if (includeNextMonth) {
    const next = new Date(Date.UTC(current.year, current.month + 1, 1));
    months.push({ month: next.getUTCMonth(), year: next.getUTCFullYear() });
  }

  return months;
}

export function isEmployeeScheduleMonthVisible(month: number, year: number, referenceDate = new Date(), includeNextMonth = true) {
  return visibleScheduleMonthsForEmployee(referenceDate, includeNextMonth).some((visible) => visible.month === month && visible.year === year);
}

export function coerceEmployeeScheduleMonth(month: number, year: number, referenceDate = new Date(), includeNextMonth = true): VisibleScheduleMonth {
  if (isEmployeeScheduleMonthVisible(month, year, referenceDate, includeNextMonth)) {
    return { month, year };
  }

  return visibleScheduleMonthsForEmployee(referenceDate, includeNextMonth)[0];
}

export function employeeScheduleWindow(referenceDate = new Date(), includeNextMonth = true) {
  const months = visibleScheduleMonthsForEmployee(referenceDate, includeNextMonth);
  const first = months[0];
  const last = months[months.length - 1];

  return {
    months,
    start: new Date(Date.UTC(first.year, first.month, 1)),
    end: new Date(Date.UTC(last.year, last.month + 1, 1)),
  };
}

export function schedulePeriod({ year, month }: VisibleScheduleMonth, offset = 0) {
  const date = new Date(Date.UTC(year, month + offset, 1));
  return date.toISOString().slice(0, 7);
}

export function planningMonthWindow(period: string | undefined, referenceDate: Date, employeeNextMonth?: boolean) {
  const current = romeDateParts(referenceDate);
  const allowedMonths = employeeNextMonth === undefined
    ? undefined
    : visibleScheduleMonthsForEmployee(referenceDate, employeeNextMonth);
  const requested = period && /^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(period)
    ? { year: Number(period.slice(0, 4)), month: Number(period.slice(5)) - 1 }
    : current;
  const { month, year } = allowedMonths
    ? allowedMonths.find((item) => item.year === requested.year && item.month === requested.month) ?? current
    : requested;
  return {
    month, year, allowedMonths,
    start: new Date(Date.UTC(year, month, 1)),
    end: new Date(Date.UTC(year, month + 1, 1)),
  };
}
