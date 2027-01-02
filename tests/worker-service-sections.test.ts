import assert from "node:assert/strict";
import test from "node:test";
import { commitPendingDetails, signServiceNotes, removesServiceNote, canDeleteServiceNote, emptyWorkerService, workerServiceKey, reconcileWorkerServices, orderedServiceStaff, parseWorkerServices, restoreWorkerServices, combinedWorkerServiceNote, workerServiceNote } from "../lib/worker-service-sections";

const fallback = { services: [], grammi: "", lunghezza: "", fasce: "", atteggiamento: "" };
test("board owner remains first and duplicate collaborators are removed", () => {
  assert.deepEqual(orderedServiceStaff(["b", "a", "b"], "a"), ["a", "b"]);
});
test("multiple services and notes remain attached to their worker; drafts are not committed notes", () => {
  const a = { ...emptyWorkerService("a"), services: ["Taglio", "Colore"], details: ["Solo punte"], draftDetail: "Non confermato" };
  const b = { ...emptyWorkerService("b"), services: ["Piega"], details: ["Onde morbide"] };
  const parsed = parseWorkerServices([a, b], ["a", "b"]);
  assert.deepEqual(parsed, [a, b]);
  assert.match(workerServiceNote(a), /Taglio e Colore/);
  assert.doesNotMatch(workerServiceNote(a), /Onde|Non confermato/);
  const note = combinedWorkerServiceNote(parsed, [{ id: "a", name: "Nicol" }, { id: "b", name: "Francesca" }]);
  assert.match(note, /Nicol\.{14}\d{2}\/\d{2}\/\d{4}[\s\S]*Solo punte/);
  assert.match(note, /Francesca[\s\S]*Onde morbide/);
});
test("reopening and changing the team preserve notes by identity", () => {
  const a = { ...emptyWorkerService("a"), details: ["Nota A"], draftDetail: "In corso" };
  const b = { ...emptyWorkerService("b"), details: ["Nota B"] };
  const answers = { worker_service_sections: [a, b] };
  assert.deepEqual(restoreWorkerServices(answers, ["b", "a", "c"], "Ufficio", fallback), [b, a, emptyWorkerService("c")]);
});
test("legacy office note is not copied into editable service details", () => {
  const restored = restoreWorkerServices({ custom_extra_note: "Solo punte\nCAPELLI IN UFFICIO" }, ["a", "b"], "CAPELLI IN UFFICIO", fallback);
  assert.deepEqual(restored[0].details, ["Solo punte"]);
  assert.deepEqual(restored[1].details, []);
});
test("server rejects missing, foreign, duplicate workers and unsupported services", () => {
  const a = emptyWorkerService("a");
  assert.throws(() => parseWorkerServices([], ["a"]));
  assert.throws(() => parseWorkerServices([a], ["b"]));
  assert.throws(() => parseWorkerServices([a, a], ["a", "b"]));
  assert.throws(() => parseWorkerServices([{ ...a, services: ["invalido"] }], ["a"]));
  assert.throws(() => parseWorkerServices([{ ...a, draftDetail: "x".repeat(601) }], ["a"]));
});

test("only distinct collaborators add a section, including after reopening", () => {
  const solo = [emptyWorkerService("a")];
  const old = [...solo, { ...emptyWorkerService("a"), slot: "additional" as const }];
  assert.deepEqual(reconcileWorkerServices([], ["a", "a"]), solo);
  assert.deepEqual(restoreWorkerServices({ worker_service_sections: old }, ["a"], "", fallback), solo);
  const team = reconcileWorkerServices(old, ["a", "b"]);
  assert.deepEqual(team, [...solo, emptyWorkerService("b")]);
  assert.deepEqual(reconcileWorkerServices(team, ["a"]), solo);
});

test("saved legacy solo notes remain independently editable", () => {
  const sections = [emptyWorkerService("a"), { ...emptyWorkerService("a"), slot: "additional" as const }];
  assert.notEqual(workerServiceKey(sections[0]), workerServiceKey(sections[1]));
  sections[0] = { ...sections[0], services: ["Taglio"], details: ["Solo punte"] };
  sections[1] = { ...sections[1], services: ["Piega"], details: ["Onde morbide"] };
  const saved = parseWorkerServices(sections, ["a"]);
  assert.deepEqual(restoreWorkerServices({ worker_service_sections: saved }, ["a"], "", fallback), sections);
  assert.doesNotMatch(workerServiceNote(saved[0]), /Onde|Piega/);
  assert.doesNotMatch(workerServiceNote(saved[1]), /punte|Taglio/);
  assert.equal((combinedWorkerServiceNote(saved, [{ id: "a", name: "Nicol" }]).match(/Nicol\.{14}/g) || []).length, 1);
});
test("a collaborator replaces the unused solo section without reassigning existing notes", () => {
  const sections = [emptyWorkerService("a"), { ...emptyWorkerService("a"), slot: "additional" as const }];
  assert.deepEqual(reconcileWorkerServices(sections, ["a", "b"]).map(section => section.staffId), ["a", "b"]);
  sections[1].details = ["Lavoro fatto da A"];
  const team = reconcileWorkerServices(sections, ["a", "b"]);
  assert.equal(team.length, 3);
  assert.equal(team[1].staffId, "a");
  assert.equal(team[1].details[0], "Lavoro fatto da A");
  assert.deepEqual(team[2].details, []);
  assert.throws(() => parseWorkerServices([sections[1], sections[1]], ["a"]));
});

test("only admins may remove a saved detail, including duplicate text and reassignment", () => {
  for (const role of ["ADMIN", "SUPER_ADMIN", "ZERO"]) assert.equal(canDeleteServiceNote(role), true);
  for (const role of ["RESPONSABILE", "DIPENDENTE", undefined]) assert.equal(canDeleteServiceNote(role), false);
  const a = { ...emptyWorkerService("a"), services: ["Piega"], details: ["nota", "nota"] };
  const b = { ...emptyWorkerService("b"), details: ["altra"] };
  assert.equal(removesServiceNote([a,b], [b,{...a, details: [...a.details, "nuova"]}]), false);
  assert.equal(removesServiceNote([a,b], [{...a, details: ["nota"]}, b]), true);
  assert.equal(removesServiceNote([a,b], [{...b, details: ["altra","nota","nota"]}]), true);
  assert.equal(removesServiceNote([a,b], [{...a, slot: "additional"}, b]), true);
});

test("service notes keep their own writer across reload, corrections and deletion", () => {
  const section = { ...emptyWorkerService("a"), details: ["Piega"] };
  const id = crypto.randomUUID();
  const first = signServiceNotes([{ ...section, signatures: [{id, name:"Falso", createdAt:"2000-01-01T00:00:00Z"}] }], [], "Aurora Dassisti");
  const signature = first[0].signatures?.[0];
  assert.ok(signature?.createdAt && Date.parse(signature.createdAt) > Date.UTC(2000,0,1));
  assert.deepEqual(signature, {id, name:"Aurora", createdAt:signature.createdAt});
  const second = signServiceNotes([{ ...section, details: ["Piega", "Piega"],
    signatures: [{id, name:"Altro"}, {id:crypto.randomUUID(), name:"Altro"}] }], first, "Melissa Jaku");
  const [restored] = restoreWorkerServices({worker_service_sections:second}, ["a"], "", fallback);
  assert.deepEqual(restored.signatures?.map(x => x?.name), ["Aurora","Melissa"]);
  assert.deepEqual(restored.signatures?.[0], signature);
  const edited = signServiceNotes([{...restored, details:["Piega morbida"], signatures:restored.signatures?.slice(1)}], second, "Steven");
  assert.deepEqual(edited[0].signatures?.[0], second[0].signatures?.[1]);
  assert.equal(workerServiceNote(edited[0]).includes("Melissa"), false);
});

test("old unsigned notes stay unsigned and new notes use the current writer", () => {
  const old = {...emptyWorkerService("a"), details:["Prima"]};
  const [updated] = signServiceNotes([{...old, details:["Prima","Seconda"]}], [old], "Elisa Ferri");
  assert.deepEqual(updated.signatures?.map(x => x?.name), [undefined, "Elisa"]);
});

test("an existing signature without a date is not backdated on the next save", () => {
  const prior = {...emptyWorkerService("a"), details:["Nota"], signatures:[{id:crypto.randomUUID(), name:"Aurora"}]};
  const [updated] = signServiceNotes([prior], [prior], "Melissa");
  assert.deepEqual(updated.signatures, prior.signatures);
});

test("explicit save commits unadded text once per worker while leaving the source draft editable", () => {
  const draft = [{ ...emptyWorkerService("a"), details: ["prima"], draftDetail: "  seconda " },
    { ...emptyWorkerService("b"), draftDetail: "terza" }];
  const saved = commitPendingDetails(draft);
  assert.deepEqual(saved.map(item => item.details), [["prima", "seconda"], ["terza"]]);
  assert.deepEqual(commitPendingDetails(saved), saved);
  assert.equal(draft[0].draftDetail, "  seconda ");
  const signed = signServiceNotes(parseWorkerServices(saved, ["a", "b"]), draft, "Anna");
  assert.equal(signed[0].signatures[1]?.name, "Anna");
  assert.match(combinedWorkerServiceNote(signed, []), /seconda/);
  assert.deepEqual(restoreWorkerServices({worker_service_sections:signed}, ["a","b"], "", fallback).map(x=>x.details), saved.map(x=>x.details));
  assert.throws(() => commitPendingDetails([{...draft[0], details: Array(30).fill("test")}]), /30/);
});
