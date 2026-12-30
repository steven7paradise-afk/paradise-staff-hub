export const APPOINTMENT_IDLE_TIMEOUT_MS = 5 * 60 * 1000;

export function appointmentSessionRemainingSeconds(activityAgeMs: unknown): number {
  if (typeof activityAgeMs !== "number" || !Number.isFinite(activityAgeMs) || activityAgeMs < 0) return 0;
  return Math.max(0, Math.floor((APPOINTMENT_IDLE_TIMEOUT_MS - activityAgeMs) / 1000));
}

export const APPOINTMENT_VIEW_TIMEOUT_MS = 60_000;
// Only a tab coordination marker. Never use it to authenticate a worker.
export const appointmentLoginMarker = "appointment_pc_login";

export class AppointmentIdleSession {
  private lastActivity: number;
  private deadline: number;
  constructor(now: number, private readonly viewMs = APPOINTMENT_IDLE_TIMEOUT_MS,
    private readonly expiresAt = Infinity) {
    this.lastActivity = now;
    this.deadline = now + viewMs;
  }
  age(now: number) { return Math.max(0, now - this.lastActivity); }
  expired(now: number) {
    return now < this.lastActivity || now >= Math.min(this.deadline, this.expiresAt);
  }
  interact(now: number, editing = false) {
    if (this.expired(now)) return false;
    this.lastActivity = now;
    this.deadline = Math.max(this.deadline, now + (editing ? APPOINTMENT_IDLE_TIMEOUT_MS : this.viewMs));
    return true;
  }
  snapshot() { return { last: this.lastActivity, until: this.deadline }; }
  restore(snapshot: { last: number; until: number }, now: number) {
    const { last, until } = snapshot;
    if (!Number.isSafeInteger(last) || !Number.isSafeInteger(until) || last > now ||
        until < last || until - last > APPOINTMENT_IDLE_TIMEOUT_MS) return;
    this.lastActivity = last;
    this.deadline = until;
  }
}
