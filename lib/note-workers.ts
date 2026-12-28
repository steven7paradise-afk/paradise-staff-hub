import { prisma } from "./prisma";
import { FORMER_EMPLOYEE_STATUS } from "./former-employee";
import type { NotePerson } from "./note-audience";

type Booking = { id: string; teammates?: { id?: string | null }[] | null };
export async function noteWorkers(bookings: Booking[]) {
  const rows = await prisma.setting.findMany({ where: { key: { in: ["appointment_team_overrides", "appointment_staff_aliases"] } } });
  const teams = (rows.find(row=>row.key==="appointment_team_overrides")?.value ?? {}) as Record<string,Booking>;
  const aliases = (rows.find(row=>row.key==="appointment_staff_aliases")?.value ?? {}) as Record<string,{userId?:string}>;
  const assigned = new Map(bookings.map(b => [b.id, new Set((teams[b.id]?.teammates ?? b.teammates ?? [])
    .flatMap(m => m.id ? [aliases[m.id]?.userId || m.id] : []))]));
  const ids = [...new Set([...assigned.values()].flatMap(set => [...set]))];
  const users = ids.length ? await prisma.user.findMany({
    where: { id: { in: ids }, active: true, employee_status: { not: FORMER_EMPLOYEE_STATUS } },
    select: { id:true, name:true }, orderBy:{name:"asc"}
  }) : [];
  return (bookingId:string): NotePerson[] => users.filter(u=>assigned.get(bookingId)?.has(u.id));
}
