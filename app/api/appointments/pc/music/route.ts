import type { NextRequest } from "next/server";
import {
  appointmentSalonForPC,
  appointmentsPcCookieName,
  checkPCAuthorization,
} from "@/lib/appointments-pc-auth";
import {
  readMusic,
  editMusic,
  enqueue,
  fresh,
  lookup,
} from "@/lib/salon-music-store";
import { approved } from "@/lib/salon-music";
async function valid(r: NextRequest) {
  const pc = await checkPCAuthorization(
    r.cookies.get(appointmentsPcCookieName)?.value,
  );
  return pc && (await appointmentSalonForPC(pc.locationId)) === "repubblica";
}
export async function GET(r: NextRequest) {
  if (!(await valid(r))) return new Response(null, { status: 403 });
  const s = await readMusic();
  return Response.json(
    {
      list: approved(s.requests),
      reading: fresh(s) ? s.reading : null,
      result: s.result,
    },
    { headers: { "Cache-Control": "private,no-store" } },
  );
}
export async function POST(r: NextRequest) {
  if (r.headers.get("x-staff-music") !== "1" || !(await valid(r)))
    return new Response(null, { status: 403 });
  const b = await r.json().catch(() => null);
  if (b?.action === "lookup")
    return Response.json({ item: await lookup(b.link) });
  return editMusic(async (s) => enqueue(s, b?.action, b?.id));
}
