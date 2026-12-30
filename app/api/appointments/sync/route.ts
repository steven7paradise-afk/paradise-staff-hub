import { NextRequest, NextResponse } from "next/server";
import { syncTodayAppointments } from "@/lib/appointment-archive";
import { hasCowlendarToken } from "@/lib/cowlendar";
import { getOperationalUser } from "@/lib/operational-session";
import { prisma } from "@/lib/prisma";
import { canAccessForUser } from "@/lib/roles";

export const maxDuration = 90;

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: NextRequest) {
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.nextUrl.host;
  const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || request.nextUrl.protocol.slice(0, -1);
  if (request.headers.get("origin") !== `${protocol}://${host}`) return fail("Origine non valida.", 403);
  const user = await getOperationalUser(request, {
    requirePcWorker: true, preferAuthenticatedAdmin: true, allowReceptionArrival: true,
  });
  if (!user || user.id === "PC_CASSA") return fail("Accedi di nuovo per aggiornare l’agenda.", 401);
  if (!user.isPC) {
    const profile = await prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, role: true, mansione: true, access_list: true },
    });
    if (!profile || (!(profile.role === "DIPENDENTE" && profile.mansione?.toLowerCase().includes("assistenza"))
      && !await canAccessForUser(prisma, "/appointments", profile))) return fail("Accesso all’agenda richiesto.", 403);
  }
  if (!hasCowlendarToken()) return fail("Collegamento a Cowlendar non configurato.", 503);
  try {
    const result = await syncTodayAppointments();
    if (result === "completed") return NextResponse.json({ success: true });
    if (result === "cooldown") return fail("Aggiornamento già richiesto. Riprova tra poco.", 429);
    if (result === "rate-limited") return fail("Cowlendar ha limitato le richieste. Riprova tra qualche minuto.", 429);
  } catch {
    console.error("Sincronizzazione manuale Cowlendar non riuscita.");
  }
  return fail("Impossibile aggiornare da Cowlendar. Riprova tra poco.", 502);
}
