import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { NextRequest } from "next/server";
import { canLearnAppointmentStaffAlias } from "../lib/appointment-team-alias";

const angelica = { id: "fixture-angelica", name: "Angelica Pasculli" };
const melissa = { id: "fixture-melissa", name: "Melissa Jaku" };
const veronica = { id: "fixture-veronica", name: "Veronica Del Pozzo" };
const externalAngelica = { id: "external-angelica", name: "ANGELICA | PARADISE" };

test("learning an external identity requires the same uniquely identified person", () => {
  const roster = [angelica, melissa, veronica];
  assert.equal(canLearnAppointmentStaffAlias(externalAngelica, angelica, roster), true);
  assert.equal(canLearnAppointmentStaffAlias(externalAngelica, veronica, roster), false);
  assert.equal(canLearnAppointmentStaffAlias({ id: "external-melissa", name: "MELISSA J | REPUBBLICA" }, melissa, roster), true);
  assert.equal(canLearnAppointmentStaffAlias({ id: "external-name", name: " Pàsculli Angelica " }, angelica, roster), true);
  assert.equal(canLearnAppointmentStaffAlias({ id: angelica.id, name: angelica.name }, veronica, roster), false);
  assert.equal(canLearnAppointmentStaffAlias({ id: "external-placeholder", name: "Staff disponibile | PARADISE" }, angelica, roster), false);
  assert.equal(canLearnAppointmentStaffAlias({ id: "external-empty", name: "  " }, angelica, roster), false);
  assert.equal(canLearnAppointmentStaffAlias({ id: "external-initial", name: "J" }, melissa, roster), false);
});

test("partial names, initials and duplicate full names never guess between workers", () => {
  assert.equal(canLearnAppointmentStaffAlias(externalAngelica, angelica, [angelica, { id: "other", name: "Angelica Rossi" }]), false);
  assert.equal(canLearnAppointmentStaffAlias({ id: "external", name: "MELISSA J" }, melissa, [melissa, { id: "other", name: "Melissa Jenkins" }]), false);
  assert.equal(canLearnAppointmentStaffAlias({ id: "external", name: angelica.name }, angelica, [angelica, { ...angelica, id: "other" }]), false);
});

async function routeFixture(extraWorkers: Array<{ id: string; name: string }> = []) {
  const roster = [angelica, melissa, veronica, ...extraWorkers].map(worker => ({
    ...worker, active: true, role: "DIPENDENTE", photo_url: null, location: { name: "Salone Repubblica" },
  }));
  const fixture = {
    aliases: {} as Record<string, { userId: string; externalName?: string }>,
    overrides: new Map<string, { teammates: Array<{ id: string; name: string }> }>(),
    aliasWrites: [] as Array<{ sql: string; values: unknown[] }>,
    comments: 0,
    events: 0,
    notes: 0,
    sourceIsInactiveLocal: false,
    prisma: {} as Record<string, unknown>,
  };
  const tx = {
    async $executeRaw(strings: TemplateStringsArray, ...values: unknown[]) {
      if (strings.join("?").includes("UPDATE settings")) {
        fixture.overrides.set(String(values[0]), JSON.parse(String(values[1])));
      }
      return 1;
    },
  };
  fixture.prisma = {
    user: {
      async findUnique({ where }: { where: { id: string } }) {
        return where.id === "fixture-operator"
          ? { location: { name: "Salone Repubblica" } }
          : fixture.sourceIsInactiveLocal ? { id: where.id } : null;
      },
      async findMany({ where }: { where: { id?: { in: string[] } } }) {
        return where.id ? roster.filter(worker => where.id!.in.includes(worker.id)) : roster;
      },
    },
    async $transaction(callback: (value: typeof tx) => Promise<unknown>) { return callback(tx); },
    async $executeRaw(strings: TemplateStringsArray, ...values: unknown[]) {
      const sql = strings.join("?");
      fixture.aliasWrites.push({ sql, values });
      assert.match(sql, /ON CONFLICT \(key\) DO UPDATE/);
      assert.match(sql, /SET value = settings\.value \|\| EXCLUDED\.value/);
      assert.match(sql, /AND NOT \(settings\.value \? \?::text\)/);
      const [, settingKey, encoded, sourceId] = values;
      assert.equal(settingKey, "appointment_staff_aliases");
      const additions = JSON.parse(String(encoded));
      // Simulated atomic SQL semantics, not a PostgreSQL integration test.
      if (Object.hasOwn(fixture.aliases, String(sourceId))) return 0;
      Object.assign(fixture.aliases, additions);
      return 1;
    },
    shopifyOrderComment: { async create() { fixture.comments++; return { id: "fixture-comment" }; } },
  };
  const mocks: Record<string, string> = {
    "@/lib/prisma": "export const prisma = fixture.prisma;",
    "@/lib/operational-session": "export const getOperationalUser = async () => ({ id:'fixture-operator',name:'Operator fixture',role:'ADMIN',isPC:true });",
    "@/lib/appointment-realtime": "export const publishAppointmentChange = async () => { fixture.events++; };",
    "@/lib/appointment-range-revision": "export const visibleAgendaRange = () => undefined; export const readAppointmentEditRevisions = async () => undefined;",
    "@/lib/shopify": "export const appendShopifyOrderNote = async () => { fixture.notes++; return true; };",
  };
  const result = await build({
    absWorkingDir: fileURLToPath(new URL("..", import.meta.url)),
    entryPoints: ["app/api/appointments/team/route.ts"],
    bundle: true, platform: "node", format: "cjs", packages: "external", write: false,
    plugins: [{ name: "team-alias-fixture", setup(bundle) {
      bundle.onResolve({ filter: /^@\/lib\/(?:prisma|operational-session|appointment-realtime|appointment-range-revision|shopify)$/ }, ({ path }) => ({ path, namespace: "fixture" }));
      bundle.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({ contents: mocks[path], loader: "js" }));
    } }],
  });
  const route = { exports: {} as { POST: (request: NextRequest) => Promise<Response> } };
  new Function("require", "module", "exports", "fixture", result.outputFiles[0].text)(createRequire(import.meta.url), route, route.exports, fixture);
  return {
    fixture,
    async assign(source: { id: string; name: string }, selected: { id: string; name: string }, bookingId = "fixture-booking") {
      const response = await route.exports.POST(new NextRequest("https://staff.example.test/api/appointments/team", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ bookingId, orderName: "fixture-order", teammates: [selected], sourceTeammates: [source] }),
      }));
      assert.equal(response.status, 200);
      return response.json();
    },
  };
}

test("reassigning Angelica's booking to another worker does not redefine Angelica globally", async () => {
  const { fixture, assign } = await routeFixture();
  fixture.aliases[externalAngelica.id] = { userId: angelica.id };
  const response = await assign(externalAngelica, veronica);
  assert.equal(response.success, true);
  assert.equal(fixture.overrides.get("fixture-booking")?.teammates[0].id, veronica.id);
  assert.equal(fixture.aliases[externalAngelica.id].userId, angelica.id);
  assert.equal(fixture.aliasWrites.length, 0);
  assert.equal(fixture.comments, 1);
  assert.equal(fixture.events, 1);
  assert.equal(fixture.notes, 1);
});

test("an unlinked reassignment remains local while matching identities can be learned", async () => {
  const { fixture, assign } = await routeFixture();
  await assign(externalAngelica, veronica, "reassigned");
  assert.equal(fixture.aliasWrites.length, 0);
  assert.equal(Object.keys(fixture.aliases).length, 0);
  await assign(externalAngelica, angelica, "same-person");
  assert.equal(fixture.aliasWrites.length, 1);
  assert.equal(fixture.aliases[externalAngelica.id].userId, angelica.id);
  assert.equal(fixture.overrides.get("reassigned")?.teammates[0].id, veronica.id);
  assert.equal(fixture.overrides.get("same-person")?.teammates[0].id, angelica.id);
});

test("learning never replaces an existing link and merges unrelated concurrent aliases", async () => {
  const { fixture, assign } = await routeFixture();
  fixture.aliases[externalAngelica.id] = { userId: veronica.id, externalName: "existing explicit link" };
  fixture.aliases.unrelated = { userId: "unrelated-worker" };
  await assign(externalAngelica, angelica);
  assert.equal(fixture.aliases[externalAngelica.id].userId, veronica.id);
  assert.equal(fixture.aliases.unrelated.userId, "unrelated-worker");
  await Promise.all([
    assign({ id: "external-one", name: angelica.name }, angelica, "booking-one"),
    assign({ id: "external-two", name: melissa.name }, melissa, "booking-two"),
  ]);
  assert.equal(fixture.aliases["external-one"].userId, angelica.id);
  assert.equal(fixture.aliases["external-two"].userId, melissa.id);
  assert.equal(fixture.aliases.unrelated.userId, "unrelated-worker");
});

test("ambiguous names and inactive local source identities cannot create global aliases", async () => {
  const { fixture, assign } = await routeFixture([{ id: "other-angelica", name: "Angelica Rossi" }]);
  await assign(externalAngelica, angelica);
  assert.equal(fixture.aliasWrites.length, 0);
  fixture.sourceIsInactiveLocal = true;
  await assign({ id: "inactive-local", name: melissa.name }, melissa);
  assert.equal(fixture.aliasWrites.length, 0);
});
