import test from "node:test";
import assert from "node:assert/strict";
import {maySaveNote,noteManager, visibleNote, validRecipients} from "../lib/note-audience";

test("office notes require the selected identity even for a shared appointment",()=>{
  const note = {text:"Privata", recipientIds:["A"]};
  assert.equal(visibleNote(note,false,"A"),"Privata");
  assert.equal(visibleNote(note,false,"B"),"");
  assert.equal(visibleNote(note,false),"");
  assert.equal(visibleNote(note,true),"Privata");
  assert.equal(visibleNote({text:"Storico"},false,"A",true),"");
  assert.equal(visibleNote({text:"Privata",recipientIds:null},false,"A"),"");
});
test("responsabile only in own salon and unambiguous booking",()=>{
  const booking = {service:{title:"Piega Repubblica"}};
  assert.ok(noteManager("RESPONSABILE","Salone Repubblica",booking));
  assert.ok(!noteManager("RESPONSABILE","Duomo",booking));
  assert.ok(!noteManager("RESPONSABILE","Duomo",{}));
  assert.ok(!noteManager("DIPENDENTE","Salone Repubblica",booking));
  assert.ok(noteManager("ADMIN"));
});
test("reject unknown, duplicate and removed recipients",()=>{
  const eligible = [{id:"A",name:"Anna"}];
  assert.ok(validRecipients([],eligible));
  assert.ok(validRecipients(["A"],eligible));
  for (const bad of [["A","A"],["B"],"A",null]) assert.ok(!validRecipients(bad,eligible));
  assert.ok(!validRecipients(["A"],[]));
});

test("delegated sharing cannot change content or create a note",()=>{
  assert.equal(maySaveNote(false,"A","B"),false);
  assert.equal(maySaveNote(false,"","B"),false);
  assert.equal(maySaveNote(false,"A","A"),true);
  assert.equal(maySaveNote(true,"A","B"),true);
});
