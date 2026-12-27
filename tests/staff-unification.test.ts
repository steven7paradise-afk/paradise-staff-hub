import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSidebarFolders } from "../lib/sidebar-layout";
import { canAccess, canEdit, normalizePermissionSet, routePermissions } from "../lib/roles";
import EmployeesPage from "../app/employees/page";
import { GET } from "../app/.well-known/apple-app-site-association/route";
import { resetMessage, resetToken, validReset } from "../lib/employee-reset";

test("Staff sostituisce dipendenti senza duplicare la voce o cambiarne la posizione", () => {
  const legacy = { title: "Gestione", routes: ["/employees"] };
  assert.deepEqual(normalizeSidebarFolders([legacy])[0].routes, ["/staff"]);
  const folders = normalizeSidebarFolders([legacy, {routes: ["/dashboard","/staff"]}]);
  assert.deepEqual(folders.map(f => f.routes), [[], ["/dashboard","/staff"]]);
  assert.equal(routePermissions["/employees"], undefined);
});

test("vecchio link alla scheda conserva il lavoratore selezionato", async () => {
  await assert.rejects(EmployeesPage({searchParams: Promise.resolve({employee:"a&b"})}),
    (error: { digest: string }) => error.digest.includes(";/staff?employee=a%26b;"));
});

test("la sola lettura resta sola lettura", () => {
  const permissions = normalizePermissionSet({view:["/employees","/staff"], edit:[]});
  assert.deepEqual(permissions.view, ["/staff"]);
  assert.ok(canAccess("/employees","ADMIN",undefined,permissions));
  assert.ok(!canEdit("/staff","ADMIN",undefined,permissions));
  assert.ok(!canAccess("/staff","DIPENDENTE"));
});

test("link My Paradise personale, valido 30 minuti e invalidato dal cambio password", async t => {
  const previous = process.env;
  t.after(() => { process.env = previous; });
  process.env = { ...previous, AUTH_SECRET: "test-only" };
  const now = Date.now();
  const account = { id:"worker1", email:"test@example.invalid", password_hash:"old" };
  const token = resetToken(account, now);
  assert.ok(validReset(account,token,now));
  assert.ok(!validReset(account,token,now+1800000));
  assert.ok(!validReset(account,token+"a",now));
  assert.ok(!validReset({...account,email:"other@example.invalid"},token,now));
  assert.ok(!validReset({...account,password_hash:"new"},token,now));
  const mail = resetMessage(account);
  const url = new URL(mail.html.match(/href="([^"]+)"/)![1]);
  assert.equal(url.origin,"https://www.staff-paradise.tech");
  assert.ok(validReset(account,url.hash.slice(1)));
  const association = (await GET().json()).applinks.details[0];
  assert.equal(association.components[0]["/"],url.pathname);
  assert.deepEqual(association.appIDs,["8A5JNUBRPP.it.paradisebeauty.myparadise"]);
});

test("una vecchia autorizzazione Dipendenti non estende l’accesso dei non amministratori", () => {
  assert.ok(!canAccess("/staff","DIPENDENTE",undefined,{view:["/employees"]}));
  assert.ok(canAccess("/staff","ADMIN",undefined,{view:["/employees"]}));
});

test("due richieste simultanee cambiano la password una sola volta", async t => {
  const runtime = globalThis as { prisma?: unknown };
  const saved = runtime.prisma;
  t.after(() => { runtime.prisma = saved; });
  const env = process.env;
  t.after(() => { process.env = env; });
  process.env = { ...env, AUTH_SECRET:"test-only" };
  const account = { id:"worker-test", email:"test@example.invalid", password_hash:"original" };
  const token = resetToken(account);
  let revoked = 0;
  runtime.prisma = {
    user: { findFirst: async () => ({...account}) },
    $transaction: async (run: (tx: unknown) => Promise<boolean>) => run({
    user: { updateMany: async ({where,data}: {where:typeof account; data:typeof account}) => {
      if (account.password_hash !== where.password_hash) return {count:0};
      account.password_hash = data.password_hash;
      return {count:1};
    }},
    mobileSession: { updateMany: async () => { revoked++; } },
    }),
  };
  const { POST } = await import("../app/api/auth/reimposta-password/route");
  const submit = () => POST(new Request("https://example.invalid",{
    method:"POST",body:JSON.stringify({token,next:"test-reset-123"}),
  }));
  const results = await Promise.all([submit(),submit()]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
  assert.equal(revoked,1);
  assert.equal((await submit()).status,400);
});
