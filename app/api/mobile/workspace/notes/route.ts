import { randomUUID } from "node:crypto";
import { maySaveNote, noteAudience, noteManager, validRecipients } from "@/lib/note-audience";
import { noteWorkers } from "@/lib/note-workers";
import { NextResponse } from "next/server";
import { mobileWorkspace } from "@/lib/mobile-workspace-auth";
import { workspaceBookings } from "@/lib/mobile-workspace-bookings";
import { isAppointmentDateKey } from "@/lib/appointment-date";
import { isWorkspaceAdmin, officeNoteText } from "@/lib/mobile-workspace-policy";
import { saveAppointmentChange } from "@/lib/appointment-realtime";

export async function PATCH(request: Request) {
  const context = await mobileWorkspace(request);
  if (!context) return NextResponse.json({ error: "Accesso scaduto." }, { status: 401 });
  const access = context.modules.find(m => m.id === "appointments");
  if (!context.auth || (!isWorkspaceAdmin(context.auth.user.role) && context.auth.user.role !== "RESPONSABILE") || !access || (!access.canEdit && context.auth.user.role !== "RESPONSABILE")) {
    return NextResponse.json({ error: "Serve un amministratore o responsabile autorizzato a modificare le note." }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  if (!isAppointmentDateKey(body?.date) || typeof body?.bookingId !== "string" || typeof body?.text !== "string" ||
    !body.text.trim() || body.text.trim().length > 1000 || typeof body?.previousText !== "string") {
    return NextResponse.json({ error: "Inserisci una nota da 1 a 1000 caratteri." }, { status: 400 });
  }
  const bookings = await workspaceBookings(context, body.date);
  const booking = bookings.find(b => b.id === body.bookingId);
  if (!booking) return NextResponse.json({ error: "Appuntamento non disponibile in questo salone o giorno." }, { status: 404 });
  const user = context.auth.user;
  if (!noteManager(user.role, user.location?.name, booking)) return NextResponse.json({error:"Sede non autorizzata."},{status:403});
  let recipients: unknown;
  try { recipients = JSON.parse(body.recipients ?? "[]"); } catch { recipients = null; }
  if (!validRecipients(recipients, (await noteWorkers([booking]))(booking.id))) return NextResponse.json({error:"Verifica le persone assegnate."},{status:400});
  if (!maySaveNote(access.canEdit, body.previousText, body.text)) return NextResponse.json({error:"Puoi modificare solo i destinatari."},{status:403});
  const version = randomUUID();
  const key = `appointment_office_note:${body.bookingId}`;
  const text = access.canEdit ? body.text.trim() : body.previousText;
  try {
    const saved = await saveAppointmentChange(async (tx) => {
      const current = await tx.setting.findUnique({ where: { key } });
      if (noteAudience(current?.value).version !== (body.previousVersion ?? "") || officeNoteText(current?.value) !== body.previousText) return false;
      const value = { text, recipientIds: recipients, version, updatedAt: new Date().toISOString(), updatedBy: context.auth!.user.id };
      if (!current) { await tx.setting.create({ data: { key, value } }); return true; }
      const result = await tx.setting.updateMany({ where: { key, value: { equals: current.value! } }, data: { value } });
      return result.count === 1;
    });
    if (!saved) return NextResponse.json({ error: "La nota è stata modificata da un’altra persona. Ricarica prima di salvare." }, { status: 409 });
    return NextResponse.json({ text, version });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return NextResponse.json({ error: "Nota appena modificata. Ricarica prima di salvare." }, { status: 409 });
    }
    throw error;
  }
}
