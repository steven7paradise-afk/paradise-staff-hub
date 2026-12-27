import {prisma} from './prisma'
import {cashDateInput} from './cash-records'
import type {Prisma} from '@prisma/client'

import {periodBounds} from './cash-week'
export async function entries(db:Prisma.TransactionClient,locationId:string|null,range?:{a:string,b:string}){
 const where={location_id:locationId||undefined,date:range?{gte:new Date(range.a),lt:new Date(Date.parse(range.b)+86400000)}:undefined}
 const select={id:true,location_id:true,date:true,signature_name:true,user:{select:{name:true,photo_url:true}}}
 const [days,costs]=await Promise.all([
 db.cashClosing.findMany({where,select:{...select,withdrawn:true},orderBy:[{created_at:'desc'},{id:'desc'}]}),
 db.cashVaultWithdrawal.findMany({where,select:{...select,amount:true,reason:true},orderBy:{date:'asc'}})])
 const seen=new Set<string>()
 const row=(v:typeof days[number]|typeof costs[number])=>({id:v.id,user_location_id:v.location_id,date:cashDateInput(v.date),user:{name:v.signature_name||v.user.name,photo_url:v.user.photo_url},amount:'withdrawn'in v?v.withdrawn:v.amount})
 const closings=days.map(row).filter(r=>{
 const k=r.user_location_id+':'+r.date
 if(seen.has(k))return false
 seen.add(k);return true
 })
 return {closings,vault:costs.map(v=>({...row(v),reason:v.reason}))}
}
export async function weeklyData(id:string|null,writeLocation:string|null=id,db:Prisma.TransactionClient=prisma){
 const [locations,records,settings]=await Promise.all([
 db.location.findMany({where:{id:id||undefined},select:{id:true,name:true,active:true},orderBy:{name:'asc'}}),
 entries(db,id),
 db.setting.findMany({where:{key:{startsWith:'cash_week_close:'+(id?id+':':'')}}})])
 const saved=settings.flatMap(({key,value})=>{
 const [,locationId,...period]=key.split(':')
 const weekKey=period.join(':')
 if(!periodBounds(weekKey)||!value||typeof value!=='object'||Array.isArray(value))return []
 return [{...value,locationId,weekKey}]
 })
 // Active sites support period previews. Inactive sites remain archive-only.
 const activeIds = new Set(locations.filter(l => l.active).map(l => l.id))
 const periods = saved.map(row => ({id:row.locationId,...periodBounds(row.weekKey)!}))
 const visible = (row:{user_location_id:string,date:string}) =>
   activeIds.has(row.user_location_id) ||
   periods.some(p => p.id === row.user_location_id && p.a <= row.date && row.date <= p.b)
 return {locations,saved,writeLocation,closings:records.closings.filter(visible),vault:records.vault.filter(visible)}
}
