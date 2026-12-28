import test from "node:test";
import assert from "node:assert/strict";
import { leaveWeeks } from "../lib/leave-calendar";

test("Calendario ferie · giorni allineati da lunedì e richieste sovrapposte su righe diverse",()=>{
  const holiday={startDate:"2026-12-05",endDate:"2026-12-07",status:"APPROVED"};
  const weeks=leaveWeeks(2026,11,[holiday,{...holiday,status:"PENDING"},{...holiday,status:"REJECTED"}]);
  assert.equal(weeks[0].dates[1].key,"2026-12-01");
  assert.deepEqual(weeks[0].blocks.map(b=>[b.start,b.end,b.lane]),[[5,6,0],[5,6,1]]);
  assert.equal(weeks[1].blocks[0].end,0);
});
test("Calendario ferie · mantiene il periodo oltre Capodanno senza duplicare i giorni",()=>{
  const events=[{startDate:"2026-12-30",endDate:"2027-01-02",status:"APPROVED"}];
  assert.equal(leaveWeeks(2026,11,events).at(-1)?.blocks[0].end,3);
  assert.equal(leaveWeeks(2027,0,events)[0].blocks[0].start,4);
  assert.equal(leaveWeeks(2027,0,events)[0].blocks[0].end,5);
});
