import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canEditPlanning } from "@/lib/planning-access";
import { canEditForUser } from "@/lib/roles";

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 403 });
  }
  const user = await prisma.user.findFirst({
    where: { id: session.user.id, active: true },
    select: { id: true, role: true, mansione: true, access_list: true },
  });
  if (!user || !(canEditPlanning(user.role) || await canEditForUser(prisma, "/schedules", user))) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 403 });
  }
  const params = request.nextUrl.searchParams;
  const site = params.get("location");
  const month = params.get("month");
  const page = Number(params.get("page") ?? 0);
  if (!site || !month || !/^(20\d\d|2100)-(0[1-9]|1[0-2])$/.test(month) ||
      !Number.isSafeInteger(page) || page < 0 || page > 100000) {
    return NextResponse.json({ error: "Parametri non validi" }, { status: 400 });
  }
  const start = month + "-01";
  const rows = await prisma.$queryRaw<unknown[]>`
    SELECT h.id::text, h.origin, h.worker, h.author, h.was, h.now_is,
      to_char(h.day,'DD/MM/YYYY') AS day,
      to_char(h.occurred_at AT TIME ZONE 'Europe/Rome','DD/MM/YYYY HH24:MI:SS') AS stamp
    FROM admin_planning.history h JOIN locations l ON l.id=h.site
    WHERE h.site=${site} AND l.active AND lower(trim(l.name))<>'salone duomo'
      AND h.day >= ${start}::date AND h.day < ${start}::date + interval '1 month'
    ORDER BY h.occurred_at DESC,h.origin,h.id DESC LIMIT 26 OFFSET ${page * 25}`;
  return NextResponse.json({ rows: rows.slice(0,25), more: rows.length > 25 },
    { headers: { "Cache-Control": "private, no-store" } });
}
