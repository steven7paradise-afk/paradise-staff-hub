import test from "node:test";
import assert from "node:assert/strict";
import { missingCashClosings, shopifyCashForDay } from "../lib/cash-gaps";

const sites = [{ id: "salon", name: "Salone Repubblica" }, { id: "office", name: "Ufficio Paradise" }];
function payment(day: string, amount: number) {
  return {
    id: "p", orderId: "o", orderName: "order", clientName: "", provider: "cash", gateway: "cash",
    amount, method: "CONTANTI" as const, processedAt: day + "T12:00:00Z",
    shopifyLocationId: "gid://shopify/Location/108371673434",
  };
}

test("Netto per sede in centesimi, giorni già chiusi e giornata corrente esclusi", () => {
  const payments = [payment("2026-12-09",735), payment("2026-12-10",1810), payment("2026-12-11",20)];
  const result = missingCashClosings({ available: true, payments, refunds: [payment("2026-12-09",15)] }, sites,
    [{location_id:"salon",date:new Date("2026-12-10")}, {location_id:"office",date:new Date("2026-12-09")}], "2026-12-11");
  assert.deepEqual(result, { rows: [{date:"2026-12-09",locationId:"salon",cents:72000}], totalCents:72000, incomplete:false });
});

test("Una sede non verificata non viene assegnata al salone", () => {
  const row = payment("2026-12-21",10);
  const result = missingCashClosings({available:true,payments:[row,{...row,shopifyLocationId:"unknown"}],refunds:[]},sites,[],"2026-12-22");
  assert.equal(result.incomplete,true);
  assert.deepEqual(result.rows,[]);
});

test("Date di Roma, storni completi e indisponibilità Shopify", () => {
  const row = {...payment("2026-12-20",10),processedAt:"2026-12-20T23:30:00Z"};
  const source = {available:true,payments:[row],refunds:[]};
  assert.equal(missingCashClosings(source,sites,[],"2026-12-22").rows[0].date,"2026-12-21");
  assert.deepEqual(missingCashClosings({...source,refunds:[row]},sites,[],"2026-12-22").rows,[]);
  assert.equal(missingCashClosings({...source,available:false},sites,[],"2026-12-22").incomplete,true);
});

test("Netto manuale per giorno e sede, zero verificato e dati mancanti", () => {
  const day = "2026-12-27";
  const source = {available:true,payments:[payment(day,125.45)],refunds:[payment(day,25.45)]};
  assert.equal(shopifyCashForDay(source,sites,"salon",day),10000);
  assert.equal(shopifyCashForDay(source,sites,"office",day),null);
  assert.equal(shopifyCashForDay(source,sites,"salon","2026-12-26"),null);
  assert.equal(shopifyCashForDay({...source,refunds:source.payments},sites,"salon",day),0);
  assert.equal(shopifyCashForDay({...source,available:false},sites,"salon",day),null);
});
