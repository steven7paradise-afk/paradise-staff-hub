import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma";
import { pinPrefixLookup } from "../lib/pin";
import { POST } from "../app/api/mobile/station/route";

test("station short PIN is limited to the selected on-shift worker, with shared attempt limits", async t => {
  const prior = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = "station-test-only";
  t.after(() => { if (prior === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = prior; });
  function mock(obj: object, key: string, value: unknown) {
    const original = Reflect.get(obj,key);
    Reflect.set(obj,key,value);
    t.after(() => { Reflect.set(obj,key,original); });
  }
  const station = {location:"s", owner:"owner"};
  const attempts = new Map<string,unknown>();
  const user = {id:"a", name:"A", role:"DIPENDENTE", pin_hash:await bcrypt.hash("0246",4),
    pin_prefix_lookup:pinPrefixLookup("0246"), attendance_logs:[{location_id:"s",type:"ENTRATA"}]};
  mock(prisma.location,"findMany",async()=>[{id:"s",name:"Repubblica",active:true}]);
  mock(prisma.user,"findMany",async()=>[user,{...user,id:"b",pin_prefix_lookup:null},{...user,id:"c",attendance_logs:[]}]);
  mock(prisma.user,"findFirst",async()=>({...user,role:"ADMIN"}));
  mock(prisma.setting,"findUnique",async({where:{key}}:{where:{key:string}})=>({value:key.startsWith("station:")?station:attempts.get(key)}));
  mock(prisma.setting,"upsert",async({create}:{create:{key:string,value:unknown}})=>attempts.set(create.key,create.value));
  mock(prisma.setting,"deleteMany",async({where}:{where:{key:string}})=>attempts.delete(where.key));
  mock(prisma.setting,"updateMany",async()=>({count:1}));
  mock(prisma,"$transaction",async(fn:(tx:unknown)=>Promise<unknown>)=>fn({setting:prisma.setting,$queryRaw:async()=>[]}));
  const request = (fields:object) => POST(new Request("https://example.test/api/mobile/station",{
    method:"POST",headers:{"x-paradise-device":"device"},body:JSON.stringify({action:"unlock",worker:"a",...fields})}));
  const roster = await (await request({action:"roster"})).json();
  assert.deepEqual(roster.workers.map((u:{shortPin:boolean})=>u.shortPin),[true,false]);
  assert.ok(!JSON.stringify(roster).includes(user.pin_prefix_lookup));
  for (const fields of [{pinPrefix:"02",worker:"c"},{pinPrefix:"02",worker:"b"},{pin:"02",action:"remove"},
    {pinPrefix:"02",action:"remove"},{pinPrefix:"0"},{pinPrefix:"02",pin:"0246"},{pinPrefix:"22"}]) {
    assert.equal((await request(fields)).status,403);
  }
  assert.ok((await (await request({pinPrefix:"02"})).json()).session);
  assert.ok((await (await request({pin:"0246",worker:"b"})).json()).session);
  for (let i=0;i<5;i++) assert.equal((await request({pinPrefix:"11"})).status,403);
  assert.equal((await request({pinPrefix:"02"})).status,403);
  assert.equal((await request({pin:"0246"})).status,403);
});
