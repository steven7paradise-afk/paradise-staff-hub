import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { readMusic, editMusic } from "@/lib/salon-music-store";
async function manager() {
  const id = (await auth())?.user?.id;
  if (!id) return null;
  return prisma.user.findFirst({
    where: { id, active: true, role: { in: ["ZERO", "SUPER_ADMIN", "ADMIN"] } },
    select: { id: true },
  });
}
export async function GET() {
  if (!(await manager())) return new Response(null, { status: 403 });
  return Response.json(
    (await readMusic()).requests.map(
      ({ key, id, name, date, title, status }) => ({
        key,
        id,
        name,
        date,
        title,
        status,
      }),
    ),
    { headers: { "Cache-Control": "private,no-store" } },
  );
}
export async function POST(r: Request) {
  const m = await manager();
  if (!m || r.headers.get("x-staff-music") !== "1")
    return new Response(null, { status: 403 });
  const b = await r.json().catch(() => null);
  if (typeof b?.approve !== "boolean")
    return new Response(null, { status: 400 });
  return editMusic(async (s) => {
    const item = s.requests.find(
      (x) => x.key === b.key && x.status === "pending",
    );
    if (!item)
      return Response.json(
        { error: "Richiesta già gestita." },
        { status: 409 },
      );
    item.status = b.approve ? "approved" : "rejected";
    item.by = m.id;
    return Response.json({ ok: true });
  });
}
