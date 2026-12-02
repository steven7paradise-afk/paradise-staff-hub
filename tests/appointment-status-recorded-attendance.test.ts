import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { hasPresentAppointmentWorker } from "../lib/appointment-status-access";
import { prisma } from "../lib/prisma";

const WORKER = "synthetic-worker";
const SALON = "synthetic-repubblica";
const DAY = new Date("2026-12-02T00:00:00.000Z");
const at = (romeTime: string) => new Date(`2026-12-02T${romeTime}+01:00`);

type Log = {
  user_id: string;
  location_id: string;
  type: "ENTRATA" | "PAUSA" | "RIENTRO" | "USCITA";
  timestamp: Date;
  date: Date;
  created_at?: Date;
  note: string | null;
};

function log(type: Log["type"], time: string, extra: Partial<Log> = {}): Log {
  return {
    user_id: WORKER,
    location_id: SALON,
    type,
    timestamp: at(time),
    date: DAY,
    created_at: at(time),
    note: null,
    ...extra,
  };
}

function roundedEntry(extra: Partial<Log> = {}) {
  return log("ENTRATA", "10:30:00", {
    created_at: at("10:07:42"),
    note: "Ora rilevata 10:07:41; arrotondamento entrata Paradise a 10:30:00.",
    ...extra,
  });
}

type Query = {
  where: {
    user_id: { in: string[] };
    date: { gte: Date; lt: Date };
    timestamp?: { lte: Date };
  };
  select: Record<string, boolean>;
  orderBy: { timestamp: "asc" | "desc" };
};

function attendanceFixture(t: TestContext, rows: Log[]) {
  const original = prisma.attendanceLog.findMany;
  const queries: Query[] = [];
  t.after(() => { prisma.attendanceLog.findMany = original; });
  prisma.attendanceLog.findMany = (async (query: Query) => {
    queries.push(query);
    assert.equal(query.select.note, true, "The presence check must read the rounding provenance");
    assert.equal(query.select.created_at, true, "The presence check must read when the log was recorded");
    const filtered = rows.filter(row => query.where.user_id.in.includes(row.user_id)
      && row.date >= query.where.date.gte && row.date < query.where.date.lt
      && (!query.where.timestamp?.lte || row.timestamp <= query.where.timestamp.lte));
    filtered.sort((a, b) => (a.timestamp.getTime() - b.timestamp.getTime()) * (query.orderBy.timestamp === "asc" ? 1 : -1));
    // Project the requested columns like Prisma, rather than handing the helper
    // metadata which its database query would not actually have returned.
    return filtered.map(row => Object.fromEntries(Object.entries(row)
      .filter(([key]) => query.select[key] === true)));
  }) as unknown as typeof original;
  return { queries };
}

test("a recorded rounded entrance authorizes presence before its payroll time", async t => {
  const entry = roundedEntry();
  const { queries } = attendanceFixture(t, [entry]);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:10:00")), true);
  assert.equal(queries.length, 1);
  assert.equal(queries[0].where.timestamp, undefined, "An accounting timestamp cutoff would hide an already recorded entrance");
  assert.equal(entry.timestamp.toISOString(), at("10:30:00").toISOString(), "Checking presence must not alter the stored accounting time");
});

test("future manual entrances remain unavailable even when an old detected-time note survives", async t => {
  attendanceFixture(t, [roundedEntry({
    created_at: at("09:00:00"),
    note: "Modificata manualmente da Admin - Ora rilevata 10:07:41; arrotondamento entrata Paradise a 10:30:00.",
  })]);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:10:00")), false);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:30:00")), true);
});

test("a manual entrance already in the past uses its corrected timestamp", async t => {
  attendanceFixture(t, [log("ENTRATA", "10:05:00", {
    created_at: at("10:08:00"),
    note: "Inserita manualmente da Admin - Ora rilevata 10:30:00; arrotondamento entrata Paradise a 11:00:00.",
  })]);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:10:00")), true);
});

test("a recorded exit wins over a rounded entrance both before and after the payroll boundary", async t => {
  attendanceFixture(t, [roundedEntry(), log("USCITA", "10:00:00", {
    created_at: at("10:20:01"),
    note: "Ora rilevata 10:20:00; arrotondamento uscita 30 min.",
  })]);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:15:00")), true);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:25:00")), false);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:31:00")), false);
});

test("pause and return events stay in their real order around a rounded entrance", async t => {
  attendanceFixture(t, [
    roundedEntry(),
    log("PAUSA", "10:15:00"),
    log("RIENTRO", "10:20:00"),
    log("USCITA", "10:25:00"),
  ]);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:16:00")), true);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:21:00")), true);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:26:00")), false);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:31:00")), false);
});

test("plain future entries and rounded entries without recording metadata do not authorize an early start", async t => {
  const rows = [log("ENTRATA", "10:30:00", { created_at: at("09:00:00") })];
  attendanceFixture(t, rows);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:10:00")), false);
  rows[0] = roundedEntry({ created_at: undefined });
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:10:00")), false);
});

test("a rounded event recorded after the requested instant does not count yet", async t => {
  attendanceFixture(t, [roundedEntry()]);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:07:40")), false);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], at("10:07:42")), true);
});

test("presence never carries over from another worker, another day, another salon or a closed shift", async t => {
  const rows = [roundedEntry({ user_id: "different-worker" })];
  const { queries } = attendanceFixture(t, rows);
  const now = at("10:10:00");
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], now), false);
  rows[0] = roundedEntry({ date: new Date("2026-12-01T00:00:00.000Z") });
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], now), false);
  rows[0] = roundedEntry({ location_id: "different-salon" });
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], now), false);
  rows[0] = log("ENTRATA", "09:00:00");
  rows.push(log("USCITA", "10:00:00"));
  assert.equal(await hasPresentAppointmentWorker([WORKER], [SALON], now), false);
  assert.equal(queries[0].where.date.gte.toISOString(), "2026-12-02T00:00:00.000Z");
  assert.equal(queries[0].where.date.lt.toISOString(), "2026-12-03T00:00:00.000Z");
});

test("missing workers or salon skips the attendance query", async t => {
  const { queries } = attendanceFixture(t, [roundedEntry()]);
  assert.equal(await hasPresentAppointmentWorker([], [SALON], at("10:10:00")), false);
  assert.equal(await hasPresentAppointmentWorker([WORKER], [], at("10:10:00")), false);
  assert.equal(queries.length, 0);
});
