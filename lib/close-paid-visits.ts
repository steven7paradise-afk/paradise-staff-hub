import { appointmentDateKey, appointmentDayBoundaryIso } from "./appointment-date";
import { appointmentCustomerPhone } from "./appointment-visits";
import { visitEnd, type VisitEnd } from "./appointment-visit-clock";
import { visitOrders } from "./appointment-visit-orders";
import { parseSavedAppointmentStatus } from "./appointment-status";
import type { CowlendarBooking } from "./cowlendar";
import { prisma } from "./prisma";

type Visit = {booking:CowlendarBooking; id:string; arrivedAt:string};

export async function closePaidVisits(active: Visit[], today:string, revision:string) {
    const ends: Record<string,VisitEnd> = Object.create(null);
    if (!active.length) return ends;
    const orders = await visitOrders(today,revision);
    const writes = [];
    for (const {booking,id,arrivedAt} of active) {
      const end = visitEnd(orders,{
        email:booking.customer?.email,
        phone:appointmentCustomerPhone(booking.customer?.phone,booking.form_data)
      },arrivedAt,Date.now());
      if (!end) continue;
      ends[id] = end;
      const key = "visit_end:"+id;
      writes.push(prisma.setting.upsert({where:{key},create:{key,value:end},update:{value:end}}));
    }
    if (writes.length) await prisma.$transaction(writes);
    return ends;
}

// The verified payment webhook can close a visit even with every browser closed.
export async function closeVisitsAfterPayment(revision:string, day:string) {
  const rows = await prisma.appointmentArchive.findMany({
    where:{start_at:{gte:new Date(appointmentDayBoundaryIso(day)),lte:new Date(appointmentDayBoundaryIso(day,true))}},
    select:{id:true,payload:true},
  });
  const settings = await prisma.setting.findMany({where:{key:{in:["appointment_status_overrides", ...rows.map(r=>"visit_end:"+r.id)]}}});
  const values = new Map(settings.map(s=>[s.key,s.value]));
  const states = values.get("appointment_status_overrides") as Record<string,unknown> | undefined;
  const active: Visit[] = [];
  for (const {id,payload} of rows) {
    const booking = payload as unknown as CowlendarBooking;
    const state = parseSavedAppointmentStatus(states?.[id]);
    const saved = values.get("visit_end:"+id) as VisitEnd | undefined;
    if (!booking || booking.is_canceled || !state?.arrivedAt || saved?.arrivedAt === state.arrivedAt ||
      ["NON_PRESENTATO","RIPROGRAMMATO","PRENOTATO"].includes(state.status) ||
      appointmentDateKey(new Date(state.arrivedAt)) !== day) continue;
    active.push({booking,id,arrivedAt:state.arrivedAt});
  }
  await closePaidVisits(active,day,revision);
}
