import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { prisma } from "../lib/prisma";
import { POST } from "../app/api/mobile/station/route";
import { stationNoteId } from "../lib/station-policy";

test("station uses the signed-in worker for lists and notes, including shared and reassigned appointments", async (t) => {
  const mock = (obj: object, key: string, value: unknown) => {
    const previous = Reflect.get(obj, key);
    Reflect.set(obj, key, value);
    t.after(() => {
      Reflect.set(obj, key, previous);
    });
  };
  const digest = (s: string) => createHash("sha256").update(s).digest("hex");
  const state = {
    location: "salon",
    worker: "A",
    session: digest("valid"),
    until: Date.now() + 60000,
  };
  const booking = (id: string, team: string[], salon = "Repubblica") => ({
    id,
    start_date: new Date().toISOString(),
    end_date: new Date(Date.now() + 3600000).toISOString(),
    confirmation_status: "CONFIRMED",
    service: { title: salon },
    teammates: team.map((id) => ({ id })),
  });
  const bookings = [
    booking("mine", ["A"]),
    booking("other", ["B"]),
    booking("shared", ["A", "B"]),
    booking("away", ["A"], "Duomo"),
  ];
  let reassigned = false;
  let audience = ["A"];
  mock(
    prisma.setting,
    "findUnique",
    async ({ where }: { where: { key: string } }) =>
      where.key.startsWith("cowlendar_cache")
        ? { value: { timestamp: Date.now(), data: bookings } }
        : where.key === "station:" + digest("device")
          ? { value: state }
          : null,
  );
  mock(prisma.setting, "findMany", async ({where}: {where:{key:{in:string[]}}}) =>
    where.key.in.includes("appointment_office_note:shared") ? [
      {key:"appointment_office_note:shared",value:{text:"Solo A",recipientIds:audience}},
      {key:"appointment_office_note:mine",value:{text:"Solo B",recipientIds:["B"]}},
    ] :
    reassigned
      ? [
          {
            key: "appointment_team_overrides",
            value: { mine: { teammates: [{ id: "B" }] } },
          },
        ]
      : [],
  );
  mock(prisma.location, "findMany", async () => [
    { id: "salon", name: "Salone Repubblica", active: true },
  ]);
  mock(prisma.user, "findMany", async () => [
    {
      id: "A",
      name: "A",
      role: "DIPENDENTE",
      attendance_logs: [{ location_id: "salon", type: "ENTRATA" }],
    },
  ]);
  mock(prisma.setting, "count", async () => 1);
  mock(prisma.shopifyOrderComment, "findMany", async () => [
    { id: stationNoteId("B", "shared"), message: "private" },
  ]);
  let saved = "";
  mock(prisma, "$transaction", async (fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      $queryRaw: async () => [],
      setting: prisma.setting,
      shopifyOrderComment: {
        createMany: async ({ data }: { data: { id: string }[] }) => {
          saved = data[0].id;
          return { count: 1 };
        },
      },
    }),
  );
  const call = (action: string, booking = "", session = "valid") =>
    POST(
      new Request("https://example.test/api/mobile/station", {
        method: "POST",
        headers: { "x-paradise-device": "device" },
        body: JSON.stringify({
          action,
          booking,
          session,
          worker: "B",
          text: "note",
          previous: "",
        }),
      }),
    );
  assert.equal((await call("agenda", "", "invalid")).status, 401);
  const { visits } = await (await call("agenda")).json();
  assert.deepEqual(
    visits.map((v: { id: string }) => v.id),
    ["mine", "shared"],
  );
  assert.equal(visits[0].status, "PRENOTATO");
  assert.equal(visits[0].end, bookings[0].end_date);
  assert.equal(visits[1].note, "");
  assert.equal(visits[0].officeNote, undefined);
  assert.equal(visits[1].officeNote, "Solo A");
  audience = [];
  assert.equal((await (await call("agenda")).json()).visits[1].officeNote, undefined);
  assert.equal((await call("save", "other")).status, 403);
  assert.equal((await call("save", "shared")).status, 200);
  assert.equal(saved, stationNoteId("A", "shared"));
  reassigned = true;
  assert.equal((await call("save", "mine")).status, 403);
  state.until = 0;
  assert.equal((await call("save", "shared")).status, 401);
});

test("station distinguishes missing and locked admin PIN without attempting a login", async t => {
  const user = { id: "admin", active: true, role: "ADMIN", pin_hash: "" };
  let locked = false;
  const mock = (obj: object, key: string, fn: unknown) => {
    const prev = Reflect.get(obj, key);
    Reflect.set(obj, key, fn);
    t.after(() => { Reflect.set(obj, key, prev); });
  };
  mock(prisma.mobileSession, "findUnique", async () => ({
    user, expires_at: new Date(Date.now()+60000), last_used_at: new Date()
  }));
  mock(prisma.location, "findMany", async () => [{ id:"salon", active:true, name:"Salone Repubblica" }]);
  mock(prisma.setting, "findUnique", async () => locked ? {value:{count:5, until:Date.now()+60000}} : null);
  const call = (action = "locations", location = "salon") => POST(new Request("https://example.test/api/mobile/station", {
    method:"POST", headers:{authorization:"Bearer test"}, body:JSON.stringify({action,location})
  }));
  assert.match((await (await call()).json()).error, /PIN assente/);
  user.pin_hash = "configured";
  locked = true;
  assert.equal((await call()).status, 429);
  locked = false;
  assert.equal((await call()).status, 200);
  assert.equal((await call("activate","other")).status, 400);
  assert.equal((await call("activate")).status, 400);
  user.role = "DIPENDENTE";
  assert.equal((await call()).status, 403);
});
