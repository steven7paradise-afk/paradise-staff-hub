import test from "node:test";
import assert from "node:assert/strict";
import {latestStationPayment, syncStationPayment} from "../lib/station-payment";
import {prisma} from "../lib/prisma";

test("station uses the newest verified paid order across days and replaces only this worker's receipt", async t => {
  const old = {...process.env};
  process.env.SHOPIFY_SHOP_DOMAIN = "shop.test";
  process.env.SHOPIFY_ACCESS_TOKEN = "test";
  t.after(() => {process.env = old;});
  const customer = {id: 44, email:"client@example.test"};
  const booking = {id:"visit",start_date:"2025-01-03T11:00:00Z",customer,order_id:"1234567890123"};
  const deposit = {id:1234567890123,name:"#111",customer,created_at:"2025-01-01T10:00:00Z",financial_status:"paid", total_price:"50.00"};
  const zero = {...deposit,id:1234567890124,name:"#112",total_price:"0.00",created_at:"2025-01-03T12:00:00Z"};
  const later = {...deposit,id:1234567890125,name:"#113",created_at:"2025-01-03T13:00:00Z"};
  let orders: (typeof deposit & {cancelled_at?:string})[] = [deposit];
  let order = {...zero,note:"Nota precedente"};
  let writes = 0;
  let candidates = [customer];
  t.mock.method(globalThis,"fetch",async (url:string, init:RequestInit) => {
    assert.equal(new URL(url).hostname,"shop.test");
    if (url.includes("/customers/search")) return Response.json({customers:candidates});
    if (url.includes("/customers/44/orders")) return Response.json({orders});
    if (url.includes("/orders/1234567890123.json")) return Response.json({order:deposit});
    assert.ok(url.endsWith("/orders/1234567890124.json"));
    if(init.method==="PUT") {writes++;order.note=JSON.parse(String(init.body)).order.note;}
    return Response.json({order});
  });
  assert.equal((await latestStationPayment(booking))?.name,"#111");
  orders = [zero,deposit,{...later,customer:{...customer,id:99}}, {...later,financial_status:"pending"}, {...later,cancelled_at:"2025-01-03"}];
  assert.equal((await latestStationPayment(booking))?.name,"#112");
  orders.push(later);
  assert.equal((await latestStationPayment(booking))?.name,"#113");
  assert.equal(await latestStationPayment({...booking,customer:{email:"other@example.test"}}),null);
  candidates.push({...customer,id:55});
  assert.equal(await latestStationPayment({...booking,order_id:null}),null);
  orders = [zero,deposit];
  let message = "Prima";
  let value: unknown;
  const tx = {
    $queryRaw:async()=>[],
    shopifyOrderComment:{findUnique:async()=>({message,order_name:booking.id})},
    setting:{findUnique:async()=>({value}),upsert:async(args:{create:{value:unknown}})=>{value=args.create.value;}},
  };
  const original = prisma.$transaction; t.after(() => { Reflect.set(prisma,"$transaction",original); }); Reflect.set(prisma,"$transaction",async (fn:(arg:typeof tx)=>Promise<unknown>)=>fn(tx));
  const save = () => syncStationPayment("station-test",booking,"Anna",message);
  assert.equal(await save(),"#112");
  assert.equal(await save(),"#112");
  assert.equal(writes,1);
  message="Seconda";
  assert.equal(await save(),"#112");
  assert.match(order.note,/Nota precedente/);
  assert.match(order.note,/Seconda/);
  assert.doesNotMatch(order.note,/Prima/);
  order.customer={...customer,id:98};
  assert.equal(await save(),null);
  assert.equal(writes,2);
});
