import { isAutomaticLateReason } from "@/lib/automatic-late-requests";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sicknessDates } from "@/lib/sickness-period";
import { syncApprovedLeaveToSchedule } from "@/lib/schedule-sync";
import { syncLeaveRequestToGoogleCalendar } from "@/lib/google-calendar";

function error(message:string,status:number){
  return Response.json({error:message},{status});
}

export async function PATCH(request:Request, context:{params:Promise<{id:string}>}){
  const session = await auth();
  const actor = session?.user?.id;
  if (!actor) return error("Accesso richiesto.",401);
  const admin = await prisma.user.findFirst({
    where:{id:actor,active:true,role:{in:["ZERO","SUPER_ADMIN","ADMIN"]}},
    select:{id:true}
  });
  if (!admin) return error("Solo gli amministratori possono modificare le date.",403);
  const {id} = await context.params;
  const body = await request.json().catch(()=>null);
  const dates = sicknessDates(body?.startDate,body?.endDate);
  if (!dates) return error("Controlla la data iniziale e quella finale.",400);
  const {start_date,end_date} = dates;
  try {
    const result = await prisma.$transaction(async tx=>{
      const old = await tx.leaveRequest.findFirst({
        where:{id,type:{in:["MALATTIA","FERIE","PERMESSO"]},status:{not:"REJECTED"}}
      });
      if (!old || isAutomaticLateReason(old.reason)) return error("Pratica non disponibile.",404);
      if (old.start_date.toISOString()!==body.previousStart || old.end_date.toISOString()!==body.previousEnd)
        return error("La pratica è cambiata. Ricarica il registro.",409);
      if (+old.start_date===+start_date && +old.end_date===+end_date)
        return error("Le date sono già quelle registrate.",400);
      const conflict = await tx.leaveRequest.findFirst({
        where:{user_id:old.user_id,id:{not:id},status:{not:"REJECTED"},
          OR:[{type:"MALATTIA"},{status:"APPROVED",type:{in:["FERIE","RIPOSO","PERMESSO"]}}],
          start_date:{lte:end_date},end_date:{gte:start_date}},
        select:{id:true}
      });
      if (conflict) return error("Il periodo si sovrappone a un’altra assenza. Controlla il registro.",409);
      await tx.leaveRequest.update({where:{id},data:dates});
      if (old.status==="APPROVED"){
        // Preserve manual shifts and only remove the matching automatic entries.
        const [names,codes] = old.type==="FERIE" ? [["ferie"],["F","FE"]]
          : old.type==="PERMESSO" ? [["permesso"],["P","PE"]]
          : [["malattia","assenza"],["M","MA","ML","AS"]];
        await tx.scheduleEntry.deleteMany({where:{
          user_id:old.user_id,date:{gte:old.start_date,lte:old.end_date},
          OR:[{date:{lt:start_date}},{date:{gt:end_date}}],
          AND:[
            {OR:names.map(name=>({note:{startsWith:"Richiesta "+name+" "}}))},
            {category:{OR:[{code:{in:codes}},...names.map(name=>({name:{equals:name,mode:"insensitive" as const}}))]}}
          ]
        }});
        await syncApprovedLeaveToSchedule(tx,id,actor,old);
      }
      return null;
    },{isolationLevel:"Serializable",timeout:15000});
    if (result) return result;
  } catch {
    return error("Date non salvate. Ricarica il registro e riprova.",409);
  }
  const calendar = await syncLeaveRequestToGoogleCalendar(id).catch(()=>({skipped:true}));
  return Response.json({startDate:start_date,endDate:end_date,calendarSynced:!calendar.skipped});
}
