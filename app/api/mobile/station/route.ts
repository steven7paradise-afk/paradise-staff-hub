import { normalizeAppointmentStatus } from "@/lib/appointment-status";
import { isPinPrefixValidForUser } from "@/lib/pin";
import { stationPaymentLabels, syncStationPayment } from "@/lib/station-payment";
import { visibleNote } from "@/lib/note-audience";
import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { mobileUser } from "@/lib/mobile-auth";
import { isWorkspaceAdmin } from "@/lib/mobile-workspace-policy";
import { appointmentSalonSlugFromName } from "@/lib/appointment-salon-url";
import {
  appointmentDateKey,
  appointmentDayBoundaryIso,
} from "@/lib/appointment-date";
import { assignedClientBookings } from "@/lib/mobile-client-control";
import { stationFilter, stationNoteId } from "@/lib/station-policy";
import { FORMER_EMPLOYEE_STATUS } from "@/lib/former-employee";
import { prisma } from "@/lib/prisma";

const reply = (value: unknown, status = 200) =>
  NextResponse.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const denied = () => reply({ error: "Accesso non autorizzato." }, 403);
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const token = () => randomBytes(32).toString("base64url");
const active = {
  active: true,
  employee_status: { not: FORMER_EMPLOYEE_STATUS },
};
type Station = {
  owner: string;
  location: string;
  worker?: string;
  session?: string;
  until?: number;
};

type Attempts = { count: number; until: number };
function blocked(attempts: Attempts | null | undefined) {
  if (!attempts || attempts.count < 5 || attempts.until <= Date.now()) return null;
  const time = new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).format(attempts.until);
  return reply({ error: `Troppi tentativi. Riprova alle ${time} (ora italiana).` }, 429);
}

async function validPin(scope: string, pin: unknown, digest: string | null, explain = false) {
  if (typeof pin !== "string" || !/^\d{4,6}$/.test(pin) || !digest)
    return explain ? reply({ error: "Inserisci il PIN personale Staff di 4–6 cifre." }, 400) : false;
  return checkStationPin(scope, () => bcrypt.compare(pin, digest), explain);
}

function supportsShortPin(lookup: string | null | undefined) {
  return Boolean((process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET) && lookup && /^[0-9a-f]{64}$/i.test(lookup));
}

async function checkStationPin(scope: string, verify: () => boolean | Promise<boolean>, explain = false) {
  const key = "station-attempts:" + scope;
  const allowed = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text`;
    const current = (await tx.setting.findUnique({ where: { key } }))?.value as
      | { count: number; until: number }
      | undefined;
    const now = Date.now();
    const previous =
      current && current.until > now
        ? current
        : { count: 0, until: now + 900000 };
    if (previous.count >= 5) return { limited: true, attempts: previous };
    const value = { count: previous.count + 1, until: previous.until };
    await tx.setting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
    return { limited: false, attempts: value };
  });
  if (allowed.limited || !(await verify())) {
    if (!explain) return false;
    return blocked(allowed.attempts) ?? reply({ error: "PIN errato. Usa il PIN personale Staff dell’amministratore connesso." }, 403);
  }
  await prisma.setting.deleteMany({ where: { key } });
  return true;
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.action !== "string") return denied();
  const day = appointmentDateKey();
  const locations = () =>
    prisma.location.findMany({
      select: { id: true, name: true, active: true },
    });
  if (body.action === "locations" || body.action === "activate") {
    const auth = await mobileUser(request);
    if (
      !auth ||
      auth.session.device_name?.startsWith("ios-salon:") ||
      auth.user.must_change_password ||
      auth.user.employee_status === FORMER_EMPLOYEE_STATUS ||
      !isWorkspaceAdmin(auth.user.role)
    )
      return denied();
    const salons = (await locations()).filter(
      (l) =>
        l.active &&
        ["repubblica", "duomo", "buenos-aires"].includes(
          appointmentSalonSlugFromName(l.name) ?? "",
        ),
    );
    if (!auth.user.pin_hash) {
      return reply({ error: "PIN assente. In Staff apri il tuo profilo in Personale → Modifica dipendente → Accessi e imposta il PIN." }, 403);
    }
    const scope = "admin:" + auth.user.id;
    if (body.action === "locations") {
      const row = await prisma.setting.findUnique({ where: { key: "station-attempts:" + scope } });
      return blocked(row?.value as Attempts | undefined) ?? reply({ salons });
    }
    if (!salons.some((l) => l.id === body.location))
      return reply({ error: "Salone non disponibile. Riapri la configurazione." }, 400);
    const verified = await validPin(scope, body.pin, auth.user.pin_hash, true);
    if (verified !== true) return verified || denied();
    const device = token();
    await prisma.setting.create({
      data: {
        key: "station:" + hash(device),
        value: { location: body.location, owner: auth.user.id },
      },
    });
    return reply({ device });
  }
  const device = request.headers.get("x-paradise-device");
  if (!device) return denied();
  const key = "station:" + hash(device);
  const record = await prisma.setting.findUnique({ where: { key } });
  if (!record?.value) return denied();
  const state = record.value as Station;
  if (body.action === "remove") {
    const owner = await prisma.user.findFirst({
      where: { ...active, id: state.owner },
      select: { role: true, pin_hash: true },
    });
    if (
      !owner ||
      !isWorkspaceAdmin(owner.role) ||
      (await validPin("admin:" + state.owner, body.pin, owner.pin_hash)) !== true
    )
      return denied();
    await prisma.setting.delete({ where: { key } });
    return reply({ ok: true });
  }
  const matches = { key, value: { equals: record.value } };
  const base = { location: state.location, owner: state.owner };
  const sessionValid =
    !!state.session &&
    typeof body.session === "string" &&
    hash(body.session) === state.session;
  if (body.action === "lock") {
    if (sessionValid)
      await prisma.setting.updateMany({
        where: matches,
        data: { value: base },
      });
    return reply({ ok: true });
  }
  const all = await locations();
  const salon = all.find((l) => l.id === state.location && l.active);
  if (!salon) return denied();
  const users = await prisma.user.findMany({
    where: { ...active, sede_id: salon.id, pin_hash: { not: null } },
    select: {
      id: true,
      name: true,
      photo_url: true,
      pin_hash: true,
      pin_prefix_lookup: true,
      role: true,
      attendance_logs: {
        where: {
          timestamp: {
            gte: new Date(appointmentDayBoundaryIso(day)),
            lte: new Date(),
          },
        },
        orderBy: { timestamp: "desc" },
        take: 1,
        select: { location_id: true, type: true },
      },
    },
    orderBy: { name: "asc" },
  });
  const staff = users.filter(
    (u) =>
      u.attendance_logs[0]?.location_id === salon.id &&
      ["ENTRATA", "RIENTRO", "PAUSA"].includes(u.attendance_logs[0].type),
  );
  if (body.action === "roster")
    return reply({
      salon: salon.name,
      workers: staff.map((u) => ({
        id: u.id,
        name: u.name,
        photo: u.photo_url,
        shortPin: supportsShortPin(u.pin_prefix_lookup),
      })),
    });
  if (body.action === "unlock") {
    const person = staff.find((u) => u.id === body.worker);
    if (!person || !person.pin_hash) return denied();
    const scope = "worker:" + person.id;
    if (body.pinPrefix !== undefined) {
      const prefix = body.pinPrefix;
      if (body.pin !== undefined || typeof prefix !== "string" || !/^\d{2}$/.test(prefix) ||
          !supportsShortPin(person.pin_prefix_lookup)) return denied();
      if (await checkStationPin(scope, () => isPinPrefixValidForUser(prefix, person.pin_prefix_lookup)) !== true)
        return denied();
    } else if (await validPin(scope, body.pin, person.pin_hash) !== true) {
      return denied();
    }
    const session = token();
    const value = {
      ...base,
      worker: person.id,
      session: hash(session),
      until: Date.now() + 900000,
    };
    if (
      !(await prisma.setting.updateMany({ where: matches, data: { value } }))
        .count
    )
      return denied();
    return reply({ session });
  }
  const worker = staff.find((u) => u.id === state.worker);
  if (!sessionValid || !worker || !state.until || state.until <= Date.now())
    return reply({ error: "Accedi nuovamente." }, 401);
  const visits = (await assignedClientBookings(worker.id, day)).filter(
    stationFilter(all, salon.id, day),
  );
  const noteId = (id: string) => stationNoteId(worker.id, id);
  if (body.action === "agenda") {
    const office = new Map((await prisma.setting.findMany({
      where: { key: { in: visits.map(v => "appointment_office_note:" + v.booking.id) } },
      select: { key: true, value: true }
    })).map(row => [row.key, row.value]));
    const notes = await prisma.shopifyOrderComment.findMany({
      where: { id: { in: visits.map((v) => noteId(v.booking.id)) } },
      select: { id: true, message: true },
    });
    if (
      !(await prisma.setting.count({ where: matches })) ||
      state.until <= Date.now()
    )
      return reply({}, 401);
    const links = await stationPaymentLabels(notes);
    return reply({
      visits: visits
        .map(({ booking: b, status }) => ({
          status: normalizeAppointmentStatus(status) ?? normalizeAppointmentStatus(b.confirmation_status),
          end: b.end_date || null,
          id: b.id,
          start: b.start_date,
          customer:
            b.customer?.name ||
            [b.form_data?.firstname, b.form_data?.lastname]
              .filter(Boolean)
              .join(" ") ||
            "Cliente",
          service: b.service?.title || "Servizio",
          officeNote: visibleNote(office.get("appointment_office_note:" + b.id), false, worker.id, true) || undefined,
          shopifyOrder: links.get(noteId(b.id)),
          note: notes.find((n) => n.id === noteId(b.id))?.message ?? "",
        }))
        .sort((a, b) => a.start.localeCompare(b.start)),
    });
  }
  if (
    body.action !== "save" ||
    !visits.some((v) => v.booking.id === body.booking) ||
    typeof body.text !== "string" ||
    !body.text.trim() ||
    body.text.length > 4000 ||
    typeof body.previous !== "string"
  )
    return denied();
  const id = noteId(body.booking);
  const saved = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM settings WHERE key=${key} FOR UPDATE`;
    if (
      !(await tx.setting.count({ where: matches })) ||
      state.until! <= Date.now()
    )
      return false;
    if (body.previous)
      return (
        (
          await tx.shopifyOrderComment.updateMany({
            where: { id, message: body.previous },
            data: { message: body.text },
          })
        ).count === 1
      );
    return (
      (
        await tx.shopifyOrderComment.createMany({
          data: [
            {
              id,
              order_name: body.booking,
              user_name: worker.name,
              user_role: worker.role,
              message: body.text,
            },
          ],
          skipDuplicates: true,
        })
      ).count === 1
    );
  });
  if (saved) {
    const booking = visits.find(v => v.booking.id === body.booking)!.booking;
    const shopifyOrder = await syncStationPayment(id, booking, worker.name, body.text).catch(() => null);
    return reply({ ok: true, shopifyOrder });
  }
  return reply(
        { error: "Nota cambiata o sessione scaduta. Aggiorna l’agenda." },
        409,
      );
}
