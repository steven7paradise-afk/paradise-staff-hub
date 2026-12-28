import { maySaveNote, noteAudience, noteManager, validRecipients } from "@/lib/note-audience";
import { noteWorkers } from "@/lib/note-workers";
import { canAccessForUser, canEditForUser } from "@/lib/roles";
import type { CowlendarBooking } from "@/lib/cowlendar";
import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getOperationalUser } from "@/lib/operational-session";
import { prisma } from "@/lib/prisma";
import { canManageAppointmentOfficeNotes } from "@/lib/appointment-office-note-access";
import { readAppointmentEditRevisions, visibleAgendaRange } from "@/lib/appointment-range-revision";
import { saveAppointmentChange } from "@/lib/appointment-realtime";

const NOTE_KEY_PREFIX = "appointment_office_note:";

export async function POST(request: NextRequest) {
  const operationalUser = await getOperationalUser(request, {
    requirePcWorker: true,
    preferAuthenticatedAdmin: true,
  });
  if (!operationalUser?.id) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }
  const userAccess = operationalUser.id === "PC_CASSA"
    ? null
    : await prisma.user.findUnique({
        where: { id: operationalUser.id },
        select: { id:true, role:true, access_list:true, mansione: true, location: { select: { name: true } } },
      }).catch(() => null);
  const legacyEditor = canManageAppointmentOfficeNotes({
    role: operationalUser.role,
    mansione: userAccess?.mansione,
    locationName: userAccess?.location?.name,
    isPC: operationalUser.isPC,
  });
  if (!legacyEditor && userAccess?.role !== "RESPONSABILE") {
    return NextResponse.json({ error: "Solo il personale di Ufficio Paradise o Corso Buenos Aires può modificare questa nota" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const bookingId = String(body?.bookingId || "").trim();
    let text = String(body?.text || "").trim();

    if (!bookingId || bookingId.length > 200 || !text) {
      return NextResponse.json({ error: "Dati incompleti" }, { status: 400 });
    }
    if (text.length > 1000) {
      return NextResponse.json({ error: "La nota può contenere al massimo 1000 caratteri" }, { status: 400 });
    }

    const sharing = body.recipientIds !== undefined;
    if (sharing) {
      const row = await prisma.appointmentArchive.findUnique({where:{id:bookingId},select:{payload:true}});
      const booking = row?.payload as unknown as CowlendarBooking | undefined;
      if (operationalUser.isPC || !userAccess || !booking || !noteManager(userAccess.role,userAccess.location?.name,booking) ||
        !await canAccessForUser(prisma,"/appointments",userAccess)) return NextResponse.json({error:"Condivisione non autorizzata."},{status:403});
      const edit = await canEditForUser(prisma,"/appointments",userAccess);
      if (!edit && (userAccess.role !== "RESPONSABILE" || typeof body.previousText !== "string" || !maySaveNote(false, body.previousText, text))) return NextResponse.json({error:"Puoi modificare solo i destinatari."},{status:403});
      if (!edit) text = body.previousText;
      if (!validRecipients(body.recipientIds,(await noteWorkers([booking]))(bookingId))) return NextResponse.json({error:"Verifica le persone assegnate."},{status:400});
    } else if (!legacyEditor) return NextResponse.json({error:"Modifica non autorizzata."},{status:403});
    const version = randomUUID();
    const key = `${NOTE_KEY_PREFIX}${bookingId}`;
    const agendaRange = visibleAgendaRange(body.range);
    const agendaRevision = await saveAppointmentChange(async (tx) => {
      {
        await tx.$executeRaw`
          INSERT INTO settings (id, key, value)
          VALUES (${randomUUID()}, ${key}, '{}'::jsonb)
          ON CONFLICT (key) DO NOTHING
        `;
        await tx.$queryRaw`SELECT id FROM settings WHERE key = ${key} FOR UPDATE`;
      }
      const original = await tx.setting.findUniqueOrThrow({where:{key}});
      const current = noteAudience(original.value);
      if ((!sharing && current.restricted) || (sharing && (body.previousVersion !== current.version || body.previousText !== current.text))) throw new Error("STALE_NOTE");
      const value = {text, recipientIds: sharing ? body.recipientIds as string[] : [], version};
      const revision = agendaRange
        ? await readAppointmentEditRevisions(tx, agendaRange, bookingId, { kind: "office-note", text, version })
        : undefined;
      const saved = await tx.setting.updateMany({where:{key, value:{equals:original.value!}},data:{value}});
      if (saved.count !== 1) throw new Error("STALE_NOTE");
      return revision;
    });

    return NextResponse.json({ bookingId, text, version, agendaRevision });
  } catch (error) {
    if (error instanceof Error && error.message === "STALE_NOTE") return NextResponse.json({error:"La nota è cambiata o riservata. Aggiorna l’agenda."},{status:409});
    console.error("Failed to save office appointment note:", error);
    return NextResponse.json({ error: "Errore durante il salvataggio della nota" }, { status: 500 });
  }
}
