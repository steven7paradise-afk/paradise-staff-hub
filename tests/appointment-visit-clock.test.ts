import test from "node:test";
import assert from "node:assert/strict";
import { visitEnd, type VisitOrder } from "../lib/appointment-visit-clock";

const start = "2026-12-29T09:00:00Z";
const now = Date.parse("2026-12-29T18:00:00Z");
const contact = {email:"client@example.test",phone:"+39 3330000000"};
const sale = (processedAt:string) => ({processedAt,status:"SUCCESS",kind:"SALE"});
const order:VisitOrder = {...contact,id:"A",customer:{id:"C"},displayFinancialStatus:"PAID",
  cancelledAt:null,processedAt:start,totalPriceSet:{shopMoney:{amount:"50.00"}},
  transactions:[sale("2026-12-29T10:15:00Z")]};
const stop = (orders:VisitOrder[]) => visitEnd(orders,contact,start,now)?.paidAt;

test("time starts at arrival, ignores prepayment and stops on a zero receipt",()=>{
  const prepaid = {...order,transactions:[sale("2026-12-29T08:30:00Z")]};
  assert.equal(stop([prepaid]),undefined);
  const zero = {...order,transactions:[],totalPriceSet:{shopMoney:{amount:"0.00"}},processedAt:"2026-12-29T10:00:00Z"};
  assert.equal(stop([order,prepaid,zero]),"2026-12-29T10:00:00.000Z");
  assert.equal(stop([prepaid,zero,order]),"2026-12-29T10:00:00.000Z");
});
test("use final successful capture on a split payment",()=>{
  assert.equal(stop([{...order,transactions:[sale(start),{...sale("2026-12-29T10:05:00Z"),kind:"CAPTURE"},
    {...sale("2026-12-29T10:30:00Z"),status:"FAILURE"}]}]),"2026-12-29T10:05:00.000Z");
});
test("unrelated customers, ambiguous contacts and cancelled payments cannot close a visit",()=>{
  assert.equal(stop([{...order,email:"other@example.test"},{...order,phone:"+39 3330000001"},
    {...order,cancelledAt:start},{...order,displayFinancialStatus:"PENDING"},
    {...order,transactions:[{...sale(start),kind:"AUTHORIZATION"}]}]),undefined);
  assert.equal(stop([order,{...order,customer:{id:"D"}}]),undefined);
  assert.equal(visitEnd([order],{},start,now),null);
});
test("reject future, previous-day and next-day receipts in Rome",()=>{
  assert.equal(stop([{...order,transactions:[sale("2026-12-29T20:01:00Z")]}]),undefined);
  assert.equal(visitEnd([{...order,transactions:[sale("2026-12-29T23:01:00Z")]}],contact,start,now+86400000),null);
  assert.equal(stop([{...order,transactions:[sale("2026-12-28T10:00:00Z")]}]),undefined);
});
