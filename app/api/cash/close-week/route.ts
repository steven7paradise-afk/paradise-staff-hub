import {weeklyScope,canUseWeekLocation} from '@/lib/cash-week-access'
import {auth} from '@/lib/auth'
import {prisma} from '@/lib/prisma'
import {periodBounds} from '@/lib/cash-week'
import {entries} from '@/lib/weekly-data'
import {canAccessForUser} from '@/lib/roles'
import {Prisma} from '@prisma/client'

const error=(message:string,status=400)=>Response.json({error:message},{status})
async function actor(locationId:string,readOnly=false){
 const session=await auth()
 if(!session?.user?.id)return null
 const u=await prisma.user.findUnique({where:{id:session.user.id},select:{id:true,name:true,role:true,active:true,sede_id:true,mansione:true,access_list:true}})
 if(!u?.active||!await canAccessForUser(prisma,'/cash',u))return null
 const scope = await weeklyScope(u)
 return scope && canUseWeekLocation(scope,locationId,readOnly) ? u : null
}
function attachments(raw:unknown){
 if(!Array.isArray(raw)||raw.length>12||JSON.stringify(raw).length>21000000)return null
 return raw.map(f=>({name:String(f?.name||'Ricevuta').slice(0,200),type:String(f?.type),data:String(f?.data)}))
}
export async function GET(req:Request){
 const key=new URL(req.url).searchParams.get('key')||''
 const [id,period]=key.split('/')
 if(!/^[a-zA-Z0-9_-]+$/.test(id)||!periodBounds(period)||key!==id+'/'+period||!await actor(id,true))return error('Non autorizzato',403)
 if(!await prisma.setting.findUnique({where:{key:'cash_week_close:'+id+':'+period},select:{id:true}}))return error('Chiusura non trovata',404)
 const rows=await prisma.setting.findMany({where:{key:{startsWith:'cash_week_note:'+id+'/'+period+'/'}}})
 return Response.json(rows.map(r=>r.value),{headers:{'Cache-Control':'private, no-store'}})
}
export async function POST(req:Request){
 if(Number(req.headers.get('content-length'))>22000000)return error('Allegati troppo grandi',413)
 const body=await req.json().catch(()=>null)
 const locationId=String(body?.locationId||''),weekKey=String(body?.weekKey||'')
 const range=periodBounds(weekKey)
 if(!range||!/^[a-zA-Z0-9_-]+$/.test(locationId))return error('Periodo o sede non validi')
 const u=await actor(locationId)
 if(!u)return error('Non autorizzato',403)
 const key='cash_week_close:'+locationId+':'+weekKey
 const files=attachments(body.files??[])
 if(!files||files.some(f=>!['image/png','image/jpeg','image/webp','image/heic','image/heif','application/pdf'].includes(f.type)||!/^[a-zA-Z0-9+/]+=*$/.test(f.data)))return error('Allegati non validi o troppo grandi')
 const notes=String(body.notes||'').trim()
 if(notes.length>10000)return error('Nota troppo lunga')
 const attachment={key:'cash_week_note:'+locationId+'/'+weekKey+'/'+crypto.randomUUID(),value:{note:body.noteOnly?notes:'',date:Date.now(),author:u.name,userId:u.id,files}}
 if(body.noteOnly){
 if(!await prisma.setting.findUnique({where:{key}})||(!notes&&!files.length))return error('Nota o settimana mancante')
 await prisma.setting.create({data:attachment})
 return Response.json({success:true})
 }
 const {paid,small}=body
 if(![paid,small].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=99999999999)||Date.parse(range.b)-Date.parse(range.a)>365*86400000)return error('Importi o date non validi')
 try{
 return await prisma.$transaction(async tx=>{
 if(!await tx.location.findFirst({where:{id:locationId,active:true}}))return error('Sede inattiva')
 const existing=await tx.setting.findMany({where:{key:{startsWith:'cash_week_close:'+locationId+':'}},select:{key:true}})
 if(existing.some(e=>{const p=periodBounds(e.key.split(':').slice(2).join(':'));return p&&p.a<=range.b&&p.b>=range.a}))return error('Periodo già chiuso o sovrapposto.',409)
 const {closings,vault}=await entries(tx,locationId,range)
 const sum=(rows:{amount:number}[])=>rows.reduce((s,r)=>s+Math.round(r.amount*100),0)
 if(!closings.length||sum(closings)!==body.declared||sum(vault)!==body.spent)return error('Movimenti cambiati. Aggiorna la pagina e ricontrolla.',409)
 const snapshot=(row:typeof closings[number])=>({date:row.date.split('-').reverse().join('/'),operator:row.user.name,amount:row.amount})
 const value={weekKey,locationId,bank_deposit:paid/100,petty_cash:small/100,withdrawals:sum(vault)/100,notes,closed_at:new Date().toISOString(),closed_by_id:u.id,closed_by_name:u.name,closed_by_role:u.role,daily_breakdown:closings.map(snapshot),transaction_breakdown:vault.map(r=>({...snapshot(r),reason:r.reason}))}
 await tx.setting.create({data:{key,value}})
 if(files.length)await tx.setting.create({data:attachment})
 return Response.json(value)
 },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable})
 }catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2034'].includes(e.code))return error('Controlla le chiusure già salvate.',409);throw e}
}
