import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canEditPlanning } from "@/lib/planning-access";
import { canEditForUser } from "@/lib/roles";

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id || request.headers.get("x-planning-sync") !== "1") {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 403 });
  }
  const user = await prisma.user.findFirst({
    where: { id: session.user.id, active: true },
    select: { id: true, role: true, mansione: true, access_list: true },
  });
  if (!user || !(canEditPlanning(user.role) || await canEditForUser(prisma, "/schedules", user))) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 403 });
  }
  await prisma.$executeRaw`INSERT INTO admin_planning.audit (actor,operation,entity)
    VALUES (${user.id},'SYNC','schedules')`;
  return NextResponse.json({ queued: true }, { status: 202 });
}
