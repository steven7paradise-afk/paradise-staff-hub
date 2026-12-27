import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canAccessForUser, canEditForUser } from "@/lib/roles";
import { archivePrefix, isCashAdmin, readArchive, submission, version } from "@/lib/cash-archive";

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id || !isCashAdmin(session.user.role)) return error("Accesso riservato agli amministratori.", 403);
  const actor = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, active: true, role: true, mansione: true, access_list: true },
  });
  if (!actor?.active || !isCashAdmin(actor.role) || !await canAccessForUser(prisma, "/cash", actor)
    || !await canEditForUser(prisma, "/cash", actor)) return error("Permessi insufficienti.", 403);

  const body = await request.json().catch(() => null);
  const { action, date, locationId, id, key, reason, expected } = body ?? {};
  if (!["archive", "restore"].includes(action) || typeof id !== "string" || !id ||
      typeof locationId !== "string" || !locationId || typeof date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof expected !== "string" ||
      typeof reason !== "string" || !reason.trim() || reason.length > 500 || body.confirmed !== true) {
    return error("Seleziona un invio, indica il motivo e conferma.", 400);
  }
  const day = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) return error("Data non valida.", 400);
  const prefix = archivePrefix(date);
  const conflict = () => error("Il registro è cambiato. Aggiorna la pagina e ricontrolla gli invii.", 409);

  return prisma.$transaction(async tx => {
    // Use the same lock as manual and automatic closing. Keep the snapshot and move atomic.
    await tx.$queryRaw`SELECT id FROM locations WHERE id = ${locationId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM cash_closings WHERE location_id = ${locationId} AND date = ${day} FOR UPDATE`;
    const location = await tx.location.findUnique({ where: { id: locationId }, select: { name: true } });
    if (!location) return conflict();
    const records = await tx.cashClosing.findMany({ where: { location_id: locationId, date: day } });
    const rows = records.map(row => submission(row, location.name));
    if (version(rows) !== expected) return conflict();
    const now = new Date().toISOString();
    if (action === "archive") {
      const record = records.find(row => row.id === id);
      if (!record) return conflict();
      const value = {
        record: JSON.parse(JSON.stringify(record)), location: location.name,
        remaining: version(rows.filter(row => row.id !== id)),
        actorId: actor.id, actor: actor.name, reason: reason.trim(), archivedAt: now,
      };
      await tx.setting.create({ data: { key: prefix + randomUUID(), value } });
      await tx.cashClosing.delete({ where: { id } });
    } else {
      if (typeof key !== "string" || !key.startsWith(prefix)) return conflict();
      const saved = await tx.setting.findUnique({ where: { key } });
      const archive = saved && readArchive(saved.value);
      if (!archive || archive.record.id !== id || archive.record.location_id !== locationId ||
          archive.record.date !== day.toISOString() || archive.remaining !== expected) return conflict();
      const r = archive.record;
      await tx.cashClosing.create({ data: {
        id: r.id, user_id: r.user_id, location_id: r.location_id, date: day,
        withdrawn: r.withdrawn, fund: r.fund, notes: r.notes,
        cash_orders: r.cash_orders === null ? Prisma.DbNull : r.cash_orders,
        signature_name: r.signature_name, signature_role: r.signature_role,
        signed_at: r.signed_at, created_at: r.created_at, updated_at: r.updated_at,
      } });
      await tx.setting.update({ where: { key }, data: { value: {
        ...archive, restoredAt: now, restoredBy: actor.id, restoredByName: actor.name, restoreReason: reason.trim(),
      } as Prisma.InputJsonValue } });
    }
    return NextResponse.json({ ok: true });
  });
}
