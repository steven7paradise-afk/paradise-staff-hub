import {jsPDF} from 'jspdf'
import logo from './brand.json'
const money=(n:number)=>n.toLocaleString('it-IT',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:'always'})+' €'
const stamp=(t:string|number)=>new Date(t).toLocaleString('it-IT',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Rome'})
export function weeklyReport(r:any,name:string,paid:number,spent:number,petty:number|null,notes:string,docs:any[]=[]){
 const doc=new jsPDF({unit:'mm',format:'a4',compress:true})
 const ink='#201b21',grey='#655e66',rose='#933f64',pale='#fce7f1'
 function text(str:string,x:number,y:number,size=10,bold=false,color=ink,right=false){
 doc.setFont('helvetica',bold?'bold':'normal').setFontSize(size).setTextColor(color)
 doc.text(String(str),x,y,{align:right?'right':'left'})}
 function rule(y:number){doc.setDrawColor('#e8e2e6').setLineWidth(.25).line(16,y,194,y)}
 function box(x:number,y:number,w:number,h:number,c:string){doc.setFillColor(c).roundedRect(x,y,w,h,3,3,'F')}
 const range=[r.a,r.b].map(d=>new Date(d+'T12:00').toLocaleDateString('it-IT',{day:'numeric',month:'long',year:'numeric'})).join('  –  ')
 function heading(){
 doc.addImage(logo,'PNG',16,10,35,12.55)
 text(name,194,15,11,true,ink,true);text(range,194,21,9,false,grey,true)
 rule(27)}
 heading()
 text('Chiusura settimanale',16,40,22,true)
 text(r.closed_at?'Chiusa da '+r.closed_by_name+' il '+stamp(r.closed_at):'Anteprima prima della conferma',16,47,10,false,grey)
 box(16,54,178,28,pale)
 text('Disponibile dopo le spese',21,63,10,true,rose)
 text(money((r.declared-spent)/100),21,76,21,true)
 text('Dichiarato',120,65,10,false,grey);text(money(r.declared/100),189,65,11,true,ink,true)
 text('Spese e prelievi',120,74,10,false,grey);text(money(spent/100),189,74,11,true,ink,true)
 const diff=petty===null?null:paid+petty+spent-r.declared
 ;[['Versato',money(paid/100)],['Piccola cassa',petty===null?'Non registrata':money(petty/100)],[diff===null?'Differenza':diff===0?'Conti in pari':diff<0?'Ammanco':'Eccedenza',diff===null?'Non calcolabile':money(Math.abs(diff)/100)]].forEach(([label,value],i)=>{
 const x=16+i*60;box(x,86,58,21,'#f8f6f7');text(label,x+4,94,9,false,grey);text(value,x+4,102,12,true,i===2?rose:ink)})
 let y=120
 function room(h:number){if(y+h>277){doc.addPage();heading();y=39;return true}return false}
 function table(title:string,rows:any[],expense:boolean){
 const head=()=>{text(title,16,y,13,true);y+=8;text('Data',16,y,9,false,grey);text('Operatore',49,y,9,false,grey);if(expense)text('Motivo',98,y,9,false,grey);text('Importo',194,y,9,false,grey,true);rule(y+2);y+=9}
 room(28);head()
 if(!rows.length){text('Nessun movimento',16,y,10,false,grey);y+=8}
 for(const row of rows){
 const d=row.date||row.answers.cash_date
 doc.setFont('helvetica','normal').setFontSize(10)
 const lines=doc.splitTextToSize(row.user?.name||'—',expense?45:102)
 const reasons=expense?doc.splitTextToSize(row.reason||'—',61):[]
 for(let i=0;i<Math.max(lines.length,reasons.length);i++){
 if(room(6))head()
 if(i===0){text(d.split('-').reverse().join('/'),16,y);text(money(Number(row.amount)),194,y,10,true,ink,true)}
 if(lines[i])text(lines[i],49,y)
 if(reasons[i])text(reasons[i],98,y)
 y+=5}
 rule(y-2.5);y+=3}
 y+=6}
 table('Chiusure giornaliere',r.days,false)
 table('Spese e prelievi',r.costs,true)
 function block(title:string,body:string){
 if(!body)return
 room(15);text(title,16,y,12,true);y+=7
 doc.setFont('helvetica','normal').setFontSize(10)
 for(const line of doc.splitTextToSize(body,177)){room(5);text(line,16,y,10,false,grey);y+=5}y+=5}
 block('Note alla chiusura',notes)
 for(const item of docs)block('Nota e ricevute del '+stamp(item.date),[item.note,...item.files.map((file:File)=>'Allegato: '+file.name)].filter(Boolean).join('\n'))
 const count=doc.getNumberOfPages()
 for(let n=1;n<=count;n++){doc.setPage(n);rule(282);text('Paradise Beauty    /    Chiusura settimanale',16,289,8,false,grey);text(n+' / '+count,194,289,8,true,rose,true)}
 return doc
}

export function monthlyReport({label,closed,weeks,days,costs,paid,reserve,paidInfo,reserveInfo,declared,spent}:any){
 const doc=new jsPDF({unit:'mm',format:'a4',compress:true})
 const ink='#201b21',grey='#655e66',rose='#933f64'
 function put(value:unknown,x:number,y:number,size=9,bold=false,color=ink,right=false){
  doc.setFont('helvetica',bold?'bold':'normal').setFontSize(size).setTextColor(color)
  doc.text(String(value).replace(/[\u00a0\u202f]/g,' '),x,y,{align:right?'right':'left'})
 }
 const rule=(y:number)=>doc.setDrawColor('#e8e2e6').setLineWidth(.25).line(16,y,194,y)
 function header(){
  doc.addImage(logo,'PNG',16,10,35,12.55)
  put(label,194,15,12,true,ink,true);put('Tutte le sedi',194,21,9,false,grey,true);rule(27)
 }
 header()
 put('Chiusura mensile',16,40,22,true)
 put(closed?'Mese chiuso':'Anteprima prima della conferma',16,47,10,false,grey)
 ;[['Totale versato',paid,paidInfo],['Piccola cassa',reserve,reserveInfo]].forEach(([name,v,info],i)=>{
  const x=16+i*91
  doc.setFillColor(i?'#f8f6f7':'#fce7f1').roundedRect(x,54,87,32,3,3,'F')
  put(name,x+5,62,10,true,rose);put(v,x+5,73,17,true);put(info,x+5,81,9,false,grey)
 })
 put('I totali includono le settimane che terminano nel mese. Gli importi mancanti sono esclusi.',16,94,9,false,grey)
 ;[['Dichiarato',declared],['Spese e prelievi',spent],['Netto del mese',declared-spent]].forEach(([k,v],i)=>{
  put(k,16+i*61,106,9,false,grey);put(money(v),16+i*61,114,13,true)
 })
 rule(120)
 let y=132
 function next(){doc.addPage();header();y=40}
 function table(title:string,cols:[string,number,boolean?][],rows:string[][]){
  function line(values:string[],head=false){
   doc.setFont('helvetica',head?'bold':'normal').setFontSize(8.5)
   const lines=values.map((v,i)=>doc.splitTextToSize(String(v),cols[i][1]-2))
   const count=Math.max(...lines.map((a:string[])=>a.length))
   for(let j=0;j<count;j++){
    if(y>274){next();heading()}
    let x=16
    cols.forEach(([,width,right],i)=>{
     if(lines[i][j])put(lines[i][j],right?x+width:x,y,8.5,head,head?rose:ink,!!right)
     x+=width
    })
    y+=4
   }
   rule(y-1);y+=3.8
  }
  function heading(){put(title,16,y,13,true);y+=9;line(cols.map(c=>c[0]),true)}
  if(y>247)next()
  heading()
  if(!rows.length){put('Nessuna registrazione',16,y,9,false,grey);y+=8}
  for(const row of rows)line(row)
  y+=7
 }
 const day=(r:any)=>r.date.toLocaleDateString('it-IT',{dateStyle:'short'})
 const amount=(n:number|null)=>n==null?'Non registrato':money(n)
 table('Chiusure settimanali',[['Periodo',39],['Sede',33],['Operatore',26],['Versato',26,true],['Piccola cassa',30,true],['Spese',24,true]],weeks.map((r:any)=>[r.period,r.locationName,r.closedBy,amount(r.bankDeposit),r.pettyCash==null?'Non registrata':money(r.pettyCash),money(r.withdrawals)]))
 table('Spese e prelievi',[['Data',25],['Sede',39],['Motivo',53],['Operatore',33],['Importo',28,true]],costs.map((r:any)=>[day(r),r.locationName,r.reason,r.operator,money(r.amount)]))
 if(days.length>12&&y>170)next()
 table('Chiusure giornaliere',[['Data',26],['Sede',49],['Operatore',40],['Dichiarato',34,true],['Fondo',29,true]],days.map((r:any)=>[day(r),r.locationName,r.operator,money(r.amount),money(r.fund)]))
 const pages=doc.getNumberOfPages()
 for(let n=1;n<=pages;n++){doc.setPage(n);rule(280);put('Paradise Beauty  /  Chiusura mensile',16,287,8,false,grey);put(n+' / '+pages,194,287,8,true,grey,true)}
 return doc
}
