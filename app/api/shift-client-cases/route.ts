import {NextRequest,NextResponse} from 'next/server';
import {auth} from '@/lib/auth';
import {prisma} from '@/lib/prisma';
import {getCompleteCowlendarBookingsForRange} from '@/lib/cowlendar';
import {toShiftAppointmentClient} from '@/lib/shift-responsible-appointments';
import {romeDayRange} from '@/lib/shift-reports';
import {romeAgendaDate} from '@/lib/shift-agenda';
import {type ClientCase} from '@/lib/shift-client-cases';
const managers=new Set(['ZERO','SUPER_ADMIN','ADMIN']);const roles=new Set([...managers,'RESPONSABILE']);
const threshold=30;
async function load(day:string){const {start,end}=romeDayRange(day);const [bookings,staff,saved,performers]=await Promise.all([getCompleteCowlendarBookingsForRange(start.toISOString(),new Date(end.getTime()-1).toISOString()),prisma.user.findMany({where:{active:true,role:{in:['ZERO','SUPER_ADMIN','ADMIN','RESPONSABILE']}},select:{id:true,name:true},orderBy:{name:'asc'}}),prisma.setting.findUnique({where:{key:`shift_client_cases_${day}`}}),prisma.user.findMany({where:{active:true,location:{name:{contains:"Buenos Aires",mode:"insensitive"}}},select:{id:true,name:true},orderBy:{name:"asc"}})]);return {clients:bookings.flatMap(b=>{const c=toShiftAppointmentClient(b);return c?[c]:[];}),staff,performers,threshold,...(saved?.value as {cases:ClientCase[];version:string}|null||{cases:[],version:null})};}
export async function GET(request:NextRequest){const session=await auth();if(!session?.user?.id||!roles.has(session.user.role))return NextResponse.json({error:'Non autorizzato'},{status:403});const day=request.nextUrl.searchParams.get('day');if(!day||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day>romeAgendaDate(new Date())||(!managers.has(session.user.role)&&day!==romeAgendaDate(new Date())))return NextResponse.json({error:'Giorno non valido'},{status:400});try{return NextResponse.json({...await load(day),canApprove:managers.has(session.user.role)},{headers:{'Cache-Control':'private, no-store'}});}catch{return NextResponse.json({error:'Casi e appuntamenti non disponibili.'},{status:502});}}
export async function PUT(request:NextRequest){
 const session=await auth();if(!session?.user?.id||!roles.has(session.user.role))return NextResponse.json({error:'Non autorizzato'},{status:403});const body=await request.json().catch(()=>null);if(!body?.day||!/^\d{4}-\d{2}-\d{2}$/.test(body.day)||body.day>romeAgendaDate(new Date())||((body.action!=='decide'||!managers.has(session.user.role))&&body.day!==romeAgendaDate(new Date())))return NextResponse.json({error:'Giorno non valido'},{status:400});
 if(body.action!=='decide'||!managers.has(session.user.role)||!['APPROVED','DENIED'].includes(body.decision))return NextResponse.json({error:'Solo la direzione può autorizzare.'},{status:403});
 try{const data=await load(body.day);const key=`shift_client_cases_${body.day}`;const setting=await prisma.setting.findUnique({where:{key}});const current=setting?.value as {cases:ClientCase[];version:string}|null;if((current?.version||null)!==body.version)return NextResponse.json({error:'Casi aggiornati nel frattempo. Ricarica.'},{status:409});let cases:ClientCase[];
 const target=current?.cases.find(c=>c.id===body.id);if(!target||target.status!=='PENDING')return NextResponse.json({error:'Richiesta non in attesa.'},{status:409});cases=current!.cases.map(c=>c.id===body.id?{...c,status:body.decision,approvedBy:session.user.name||session.user.id,approvedAt:new Date().toISOString()}:c);
 const value=JSON.parse(JSON.stringify({cases,version:new Date().toISOString(),savedBy:session.user.id}));
 await prisma.$transaction(async tx=>{
 if(setting){const result=await tx.setting.updateMany({where:{key,value:{equals:setting.value!}},data:{value}});if(!result.count)throw new Error('CONFLICT');}else await tx.setting.create({data:{key,value}});
 });
 return NextResponse.json({...await load(body.day),canApprove:managers.has(session.user.role)});
 }catch{return NextResponse.json({error:'Salvataggio non riuscito. Riprova.'},{status:500});}
}
