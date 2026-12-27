import { test } from "node:test";
import assert from "node:assert/strict";
import { countedSubmission, version, isCashAdmin, readArchive } from "../lib/cash-archive";

const first = { id:"one", signer:"A", locationId:"s", location:"Salone", amount:720, created:"2026-12-14T17:37:22Z", updated:"2026-12-14T17:37:22Z" };
const last = { ...first, id:"two", amount:1810, created:"2026-12-14T17:37:53Z" };

test("Solo ruoli amministrativi sono ammessi al controllo dei permessi", () => {
  for (const role of ["ZERO","SUPER_ADMIN","ADMIN"]) assert.ok(isCashAdmin(role));
  for (const role of ["RESPONSABILE","DIPENDENTE",null]) assert.equal(isCashAdmin(role),false);
});
test("La rimozione dell’ultimo invio rende attivo quello precedente", () => {
  assert.equal(countedSubmission([last,first])?.amount,1810);
  assert.equal(countedSubmission([first])?.amount,720);
  assert.equal(countedSubmission([]),undefined);
});
test("Il ripristino rileva invii nuovi o modificati, indipendentemente dall’ordine", () => {
  assert.equal(version([first,last]),version([last,first]));
  assert.notEqual(version([first,last]),version([last]));
  assert.notEqual(version([last]),version([{...last,updated:"2026-12-15T00:00:00Z"}]));
  assert.equal(readArchive({record:{},restoredAt:"2026-12-15"}),null);
});
