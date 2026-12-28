import { resolveAgendaAppointmentSalon } from "./appointment-booking-salon";
import { appointmentSalonSlugFromName } from "./appointment-salon-url";

export type NotePerson = { id: string; name: string };
export function noteAudience(value: unknown) {
  const data = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    restricted: "recipientIds" in data,
    version: typeof data.version === "string" ? data.version : "",
    recipientIds: Array.isArray(data.recipientIds) ? data.recipientIds.filter((x): x is string => typeof x === "string") : [],
    text: typeof data.text === "string" ? data.text : "",
  };
}

export function visibleNote(value: unknown, manager: boolean, assignedViewer?: string, station = false) {
  const note = noteAudience(value);
  if (!note.restricted) return station ? "" : note.text;
  return manager || (assignedViewer && note.recipientIds.includes(assignedViewer)) ? note.text : "";
}

export function validRecipients(ids: unknown, eligible: NotePerson[]): ids is string[] {
  return Array.isArray(ids) && ids.length <= eligible.length && new Set(ids).size === ids.length &&
    ids.every(id => typeof id === "string" && eligible.some(person => person.id === id));
}

export function noteManager(role?: string, location?: string | null, booking?: Parameters<typeof resolveAgendaAppointmentSalon>[0]) {
  if (["ZERO","SUPER_ADMIN","ADMIN"].includes(role ?? "")) return true;
  const salon = appointmentSalonSlugFromName(location);
  return role === "RESPONSABILE" && !!salon && salon !== "ufficio" && !!booking && salon === resolveAgendaAppointmentSalon(booking, [], {mergeLegacyCorso:false, defaultToRepubblica:false}, true);
}

// Delegates can change the audience of an existing note, never its contents.
export function maySaveNote(canEdit: boolean, original: string, text: string) {
  return canEdit || (!!original.trim() && original.trim() === text.trim());
}
