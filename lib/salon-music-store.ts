import {NextResponse} from "next/server";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import {
  approved,
  allowed,
  playlistId,
  type Proposal,
  type Playback,
} from "./salon-music";

type Command = {
  action: string;
  id: string;
  nonce: string;
  until: number;
  claimed?: boolean;
};
type State = {
  requests: Proposal[];
  command?: Command;
  seen?: number;
  reading?: Playback;
  result?: { nonce: string; ok: boolean };
};
const key = "salon-music-repubblica-v1";
export async function readMusic(
  db: Pick<typeof prisma, "setting"> = prisma,
): Promise<State> {
  const row = await db.setting.findUnique({ where: { key } });
  return row ? (row.value as unknown as State) : { requests: [] };
}
export async function editMusic<T>(
  fn: (s: State, tx: Prisma.TransactionClient) => Promise<T>,
) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(75200314)`;
    const state = await readMusic(tx);
    const before = JSON.stringify(state);
    const result = await fn(state, tx);
    if (JSON.stringify(state) !== before) {
      const value = JSON.parse(JSON.stringify(state));
      await tx.setting.upsert({
        where: { key },
        create: { key, value },
        update: { value },
      });
    }
    return result;
  });
}
export async function lookup(link: unknown) {
  const id = playlistId(link);
  if (!id) return null;
  try {
    const res = await fetch(
      "https://open.spotify.com/oembed?url=https://open.spotify.com/playlist/" +
        id,
      {
        redirect: "error",
        signal: AbortSignal.timeout(4500),
        cache: "no-store",
      },
    );
    if (!res.ok) return null;
    const { title } = await res.json();
    return typeof title === "string" && title.trim()
      ? { id, title: title.trim().slice(0, 100) }
      : null;
  } catch {
    return null;
  }
}
export async function propose(link: unknown, user: string, name: string) {
  const item = await lookup(link);
  if (!item)
    return NextResponse.json(
      { error: "Playlist non trovata. Verifica il link pubblico di Spotify." },
      { status: 400 },
    );
  return editMusic(async (s, tx) => {
    if (
      approved(s.requests).some((x) => x.id === item.id) ||
      s.requests.some((x) => x.id === item.id && x.status === "pending")
    )
      return NextResponse.json(
        { error: "Playlist già approvata o in attesa." },
        { status: 409 },
      );
    const date = new Date();
    if (
      s.requests.filter(
        (x) => x.user === user && Date.parse(x.date) > Date.now() - 3600000,
      ).length >= 5
    )
      return NextResponse.json(
        { error: "Limite di proposte raggiunto. Riprova più tardi." },
        { status: 429 },
      );
    const managers = await tx.user.findMany({
      where: { role: { in: ["ZERO", "SUPER_ADMIN", "ADMIN"] }, active: true },
      select: { id: true },
    });
    if (!managers.length)
      return NextResponse.json(
        { error: "Direzione non disponibile." },
        { status: 503 },
      );
    const request = {
      ...item,
      key: crypto.randomUUID(),
      date: date.toISOString(),
      user,
      name,
      status: "pending" as const,
    };
    s.requests.unshift(request);
    await tx.notification.createMany({
      data: managers.map((m) => ({
        user_id: m.id,
        title: "Nuova playlist · Repubblica",
        message:
          name +
          " propone “" +
          item.title +
          "” · " +
          date.toLocaleString("it-IT", { timeZone: "Europe/Rome" }),
        type: "MUSIC",
        action_url: "/notifications/music?request=" + request.key,
      })),
    });
    return NextResponse.json({ ok: true });
  });
}
export function fresh(s: State) {
  return Boolean(s.reading?.online && s.seen && Date.now() - s.seen < 15000);
}
export function enqueue(s: State, action: string, id: string) {
  if (!allowed(approved(s.requests), action, id))
    return NextResponse.json(
      { error: "Comando o playlist non autorizzati." },
      { status: 403 },
    );
  if (!fresh(s))
    return NextResponse.json({ error: "Sonos non disponibile." }, { status: 503 });
  if (s.command && s.command.until > Date.now())
    return NextResponse.json(
      { error: "Un comando è già in corso." },
      { status: 409 },
    );
  const nonce = crypto.randomUUID();
  s.command = {
    action,
    id: action === "select" ? id : "",
    nonce,
    until: Date.now() + 12000,
  };
  return NextResponse.json({ nonce });
}
