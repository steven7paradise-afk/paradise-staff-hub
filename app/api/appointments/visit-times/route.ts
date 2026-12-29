import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOperationalUser } from "@/lib/operational-session";
import { canAccessForUser } from "@/lib/roles";
import { appointmentDateKey } from "@/lib/appointment-date";
import { agendaSalonScope, resolveAgendaAppointmentSalon } from "@/lib/appointment-booking-salon";
import { appointmentSalonSlugFromName } from "@/lib/appointment-salon-url";
import { parseSavedAppointmentStatus } from "@/lib/appointment-status";
import type { CowlendarBooking } from "@/lib/cowlendar";
import { PAYMENT_REVISION_KEY } from "@/lib/shopify-payment-webhook";
import { type VisitEnd } from "@/lib/appointment-visit-clock";
import { closePaidVisits } from "@/lib/close-paid-visits";

const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control":"private, no-store" } });

export async function POST(request: NextRequest) {
  const user = await getOperationalUser(request, {preferAuthenticatedAdmin:true, allowReceptionArrival:true});
  if (!user) return reply({},401);
  if (!user.isPC) {
    const profile = await prisma.user.findUnique({where:{id:user.id}, select:{id:true,role:true,mansione:true,access_list:true}});
    if (!profile || !((profile.role === "DIPENDENTE" && profile.mansione?.toLowerCase().includes("assistenza"))
      || await canAccessForUser(prisma,"/appointments",profile))) return reply({},403);
  }
  const ids = (await request.json().catch(() => null))?.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 ||
      !ids.every(id => typeof id === "string" && id.length > 0 && id.length <= 160)) return reply({},400);
  const [records, locations, settings] = await Promise.all([
    prisma.appointmentArchive.findMany({where:{id:{in:ids}},select:{id:true,payload:true}}),
    prisma.location.findMany({select:{id:true,name:true,active:true}}),
    prisma.setting.findMany({where:{key:{in:["appointment_status_overrides",PAYMENT_REVISION_KEY,...ids.map(id=>"visit_end:"+id)]}}}),
  ]);
  const scope = agendaSalonScope(locations);
  const salon = appointmentSalonSlugFromName(locations.find(l => l.active && l.id === user.sedeId)?.name);
  const values = new Map(settings.map(s => [s.key,s.value]));
  const states = values.get("appointment_status_overrides") as Record<string,unknown> | undefined;
  const ends: Record<string,VisitEnd> = Object.create(null);
  const today = appointmentDateKey();
  const active = [];
  for (const record of records) {
    const booking = record.payload as unknown as CowlendarBooking;
    if (!booking || booking.is_canceled || (user.isPC && (!salon || resolveAgendaAppointmentSalon(booking,[],scope,true) !== salon))) continue;
    const state = parseSavedAppointmentStatus(states?.[record.id]);
    if (!state?.arrivedAt || ["NON_PRESENTATO","RIPROGRAMMATO","PRENOTATO"].includes(state.status)) continue;
    const saved = values.get("visit_end:"+record.id) as VisitEnd | undefined;
    if (saved?.arrivedAt === state.arrivedAt) ends[record.id] = saved;
    else if (appointmentDateKey(new Date(state.arrivedAt)) === today) active.push({booking,id:record.id,arrivedAt:state.arrivedAt});
  }
  if (!active.length) return reply({ends});
  try {
    Object.assign(ends, await closePaidVisits(active,today,String(values.get(PAYMENT_REVISION_KEY) || "")));
    return reply({ends});
  } catch {
    return reply({ends,unavailable:true});
  }
}
