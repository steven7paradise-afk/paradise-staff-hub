import { createHash } from "node:crypto";
import {
  agendaSalonScope,
  resolveAgendaAppointmentSalon,
} from "./appointment-booking-salon";
import { appointmentSalonSlugFromName } from "./appointment-salon-url";
import { appointmentDateKey } from "./appointment-date";
import type { CowlendarBooking } from "./cowlendar";

export function stationNoteId(worker: string, booking: string) {
  return (
    "station-" +
    createHash("sha256")
      .update(JSON.stringify([worker, booking]))
      .digest("hex")
  );
}
export function stationFilter(
  locations: { name: string; id: string; active: boolean }[],
  locationId: string,
  day: string,
) {
  const salon = appointmentSalonSlugFromName(
    locations.find((l) => l.active && l.id === locationId)?.name,
  );
  const scope = agendaSalonScope(locations);
  return ({ booking, status }: { booking: CowlendarBooking; status: string }) =>
    !!salon &&
    !booking.is_canceled &&
    status !== "ANNULLATO" &&
    appointmentDateKey(new Date(booking.start_date)) === day &&
    resolveAgendaAppointmentSalon(booking, [], scope, true) === salon;
}
