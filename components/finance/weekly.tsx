"use client"
import {Documents,Picker,Operator} from './documents'
import {useState,useEffect} from 'react'
import {ArrowLeft,ChevronRight,ChevronLeft,CalendarDays,Download,LockKeyhole,RotateCcw,CheckCircle2,Store,WalletCards,ArrowDownLeft,ArrowUpRight,Plus,ChevronDown} from 'lucide-react'
import {periodBounds} from '@/lib/cash-week'
import {weeklyReport} from './report'
import {storage,encode} from './documents'
const root='chiusure-settimanali'
const euro=(n:number|null)=>n===null?"—":(n/100).toLocaleString('it-IT',{style:'currency',currency:'EUR',useGrouping:'always'})
const parse=(s:string)=>/^\d{1,9}([,.]\d{1,2})?$/.test(s)?Math.round(Number(s.replace(',','.'))*100):null
const shift=(day:string,n:number)=>{const d=new Date(day+'T12:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const pretty=(day:string,year=true)=>new Date(day+'T12:00').toLocaleDateString('it-IT',{day:'numeric',month:'short',year:year?'numeric':undefined})
const period=(a:string,b:string)=>pretty(a,a.slice(0,4)!==b.slice(0,4))+' – '+pretty(b)
const total=(rows:any[])=>rows.reduce((n,r)=>n+Math.round(r.amount*100),0)
const go=(target:string)=>{location.hash=target;window.scrollTo(0,0)}
const idOf=(r:any)=>r.locationId+'/'+r.weekKey
function toWeek(locationId:string,weekKey:string,closings:any[],vault:any[]){
 const [a,end]=weekKey.split(':'),b=end||shift(a,6)
 const inside=(r:any)=>r.user_location_id===locationId&&r.date>=a&&r.date<=b
 const days=closings.filter(inside),costs=vault.filter(inside)
 return {a,b,locationId,weekKey,days,costs,declared:total(days),spent:total(costs)}
}
export function Weekly({weekKey,saved,closings,vault,locations,writeLocation=null,back}:any){
 const [panel,setPanel]=useState(root)
 useEffect(()=>{const read=()=>setPanel(location.hash.slice(1)||root);read();window.addEventListener('hashchange',read);return()=>window.removeEventListener('hashchange',read)},[])
 const writable=(id:string)=>writeLocation===null||writeLocation===id
 const active=locations.filter((l:any)=>l.active)
 const [site,filter]=useState(''),[month,select]=useState(''),[tab,setTab]=useState(panel===root+'/nuova'?'new':'archive')
 const [start,setStart]=useState(weekKey),[end,setEnd]=useState(shift(weekKey,6)),[salon,setSalon]=useState(active.find((l:any)=>writable(l.id))?.id||active[0]?.id||'')
 useEffect(()=>{if(panel===root+'/nuova')setTab('new');window.scrollTo(0,0)},[panel])
 const name=(id:string)=>locations.find((l:any)=>l.id===id)?.name||'Sede archiviata'
 const data=(id:string,k:string)=>toWeek(id,k,closings,vault)
 const history=saved.map((v:any)=>{
 const r=data(v.locationId,v.weekKey)
 function archived(rows:any[],source:any[]){
 if(!Array.isArray(rows)||!rows.length)return source
 return rows.map((row,i)=>{
 const raw=String(row.date||'');const date=raw.includes('/')?raw.split('/').reverse().map((n:string)=>n.padStart(2,'0')).join('-'):raw.slice(0,10)
 const original=source.find((c:any)=>c.date===date&&c.user.name===row.operator)
 return {id:i,date,amount:Number(row.amount),reason:row.reason,user:original?.user||{name:row.operator||'Operatore'}}
 })
 }
 const days=archived(v.daily_breakdown,r.days)
 return {...r,...v,days,costs:archived(v.transaction_breakdown,r.costs),declared:total(days)}
 }).sort((a:any,b:any)=>b.b.localeCompare(a.b))
 const openKeys=new Set<string>([weekKey,...closings.concat(vault).map((r:any)=>shift(r.date,-((new Date(r.date+'T12:00').getDay()+6)%7)))])
 const pending=Array.from(openKeys).flatMap(k=>active.map((l:any)=>data(l.id,k))).filter((r:any)=>(r.days.length||r.costs.length||r.weekKey===weekKey)&&!history.some((h:any)=>h.locationId===r.locationId&&h.a<=r.a&&h.b>=r.b)).sort((a,b)=>b.a.localeCompare(a.a))
 const match=(r:any)=>(!site||r.locationId===site)&&(!month||r.a.slice(0,7)<=month&&r.b.slice(0,7)>=month)
 const list=(tab==='archive'?history:pending).filter(match)
 const [,id,k]=panel.split('/')
 const current=history.find((r:any)=>idOf(r)===id+'/'+k)
 const show=(r:any)=>go(root+'/'+idOf(r))
 async function persist(row:any,files:File[]){
 const {locationId,weekKey,notes,paid,small,spent,declared}=row
 const res=await fetch('/api/cash/close-week',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({locationId,weekKey,notes,paid,small,spent,declared,files:await encode(files)})})
 const result=await res.json()
 if(!res.ok)throw Error(result.error||'Salvataggio non riuscito.')
 try{
 const locationName=name(locationId)
 const doc=weeklyReport({...row,...result},locationName,paid,spent,small,notes,[{date:Date.now(),files,note:''}])
 const upload=await fetch('/api/cash/weekly-close-pdf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({weekKey,locationId,locationName,monthLabel:period(row.a,row.b),pdfBase64:doc.output('datauristring')})})
 if(!upload.ok)throw Error()
 }catch{alert('Settimana salvata. Copia su Drive non riuscita. Il PDF è disponibile in archivio.')}
 location.replace(back+'&weekly=1#'+root+'/'+idOf(row))
 location.reload()
 }
 const valid=salon&&start&&end&&start<=end&&Date.parse(end)-Date.parse(start)<=365*86400000
 const draft=valid?data(salon,shift(start,6)===end&&new Date(start+'T12:00').getDay()===1?start:start+':'+end):null
 const overlap=valid&&history.find((h:any)=>h.locationId===salon&&h.a<=end&&h.b>=start)
 const detail=id&&locations.some((l:any)=>l.id===id&&(current||l.active))&&/^\d{4}-\d\d-\d\d(:\d{4}-\d\d-\d\d)?$/.test(k||'')&&!!periodBounds(k)
 return <div className="fin weekly"><div className="shell">
 <header><button onClick={()=>detail?go(root):location.assign(back)}><ArrowLeft/>{detail?'Tutte le chiusure':'Cassa e chiusure'}</button></header>
 {detail?<Detail key={panel+!!current} readOnly={!writable(id)} row={current||data(id,k)} locked={!!current} name={name(id)} persist={persist} conflict={history.some((h:any)=>h.locationId===id&&h.a<=(k.split(':')[1]||shift(k,6))&&h.b>=k.split(':')[0])}/>:<>
 <div className="heading"><h1>Chiusure settimanali</h1>{active.length>0&&<button className="primary" onClick={()=>{setTab('new');go(root+'/nuova')}}><Plus/>Nuova chiusura</button>}</div>
 <div className="weekTools"><div className="tabs">{[['archive','Archivio',history],['open','Da chiudere',pending]].map(([key,title,all]:any)=><button key={key} aria-pressed={tab===key} onClick={()=>{setTab(key);go(root)}}>{title} <b>{all.filter(match).length}</b></button>)}</div>
 {tab!=='new'&&<div className="filters"><select aria-label="Filtra sede" value={site} onChange={e=>filter(e.target.value)}><option value="">{locations.length===1?locations[0].name:"Tutte le sedi"}</option>{locations.length>1&&locations.map((l:any)=><option key={l.id} value={l.id}>{l.name}</option>)}</select><input type="month" aria-label="Filtra mese" value={month} onChange={e=>select(e.target.value)}/>{month&&<button onClick={()=>select('')}>Tutti i mesi</button>}</div>}</div>
 {tab==='new'?<div className="newLayout"><section className="newWeek"><h2>Seleziona sede e periodo</h2><label>Salone<select value={salon} onChange={e=>setSalon(e.target.value)}>{active.map((l:any)=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
 <div className="pair"><label>Dal<input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>Al<input type="date" min={start} value={end} onChange={e=>setEnd(e.target.value)}/></label></div>
 </section>
 {!draft?<p>Verifica le date del periodo.</p>:overlap?<section><h2>Periodo già chiuso</h2><p>Gli importi sono definitivi.{writable(salon)&&' Puoi aggiungere note e ricevute.'}</p><button className="primary" onClick={()=>show(overlap)}>Vedi chiusura<ChevronRight/></button></section>:
 <Detail key={idOf(draft)} row={draft} readOnly={!writable(salon)} locked={false} name={name(salon)} persist={persist} inline/>}</div>:
 <section className="ledger"><div className="weekrow titles"><span>Periodo e sede</span><span>Chiusure</span><span>Dichiarato</span><span>Spese e prelievi</span><span>{tab==='archive'?'Versato':'Disponibile'}</span><i/></div>
 {list.map((r:any)=><button key={idOf(r)} className="weekrow" onClick={()=>show(r)}>
 <span><span className="circle"><CalendarDays/></span><span>{period(r.a,r.b)}<small>{name(r.locationId)}</small></span></span>
 <span>{new Set(r.days.map((d:any)=>d.date)).size} giorni<small>{r.closed_by_name||'Aperta'}</small></span>
 <span>{euro(r.declared)}</span><span>{euro(r.closed_at?Math.round(r.withdrawals*100):r.spent)}</span>
 <strong>{euro(r.closed_at?Math.round(r.bank_deposit*100):r.declared-r.spent)}<small>{r.closed_at?'Versato':'Disponibile'}</small></strong><ChevronRight/></button>)}
 {!list.length&&<p>Nessun periodo per i filtri selezionati.</p>}</section>}
 </>}
 </div></div>
}
function Detail({row:r,locked,name,persist,conflict,readOnly=false,inline=false}:any){
 const [bank,setBank]=useState(locked?String(r.bank_deposit):'')
 const [petty,setPetty]=useState(locked&&r.petty_cash!=null?String(r.petty_cash):'')
 const small=parse(petty)
 const [files,setFiles]=useState<File[]>([]),[busy,wait]=useState(false),[msg,status]=useState('')
 const docKey=r.docKey||idOf(r)
 const [notes,setNotes]=useState(r.notes??'')
 const spent=locked?Math.round(r.withdrawals*100):total(r.costs)
 const target=r.declared-spent,paid=parse(bank),diff=paid===null||small===null?null:paid+small-target
 const count=Math.round((Date.parse(r.b)-Date.parse(r.a))/86400000)+1
 const days=Array.from({length:Math.min(count,366)},(_,i)=>shift(r.a,i))
 const missing=count-new Set(r.days.map((d:any)=>d.date)).size
 const pdf=async()=>{
 let docs:any[]=files.length?[{files,note:"", date:Date.now()}]:[]
 if(locked)try{docs=await storage(docKey)}catch{if(!confirm('Note aggiuntive non disponibili. Scaricare solo la chiusura?'))return}
 weeklyReport(r,name,paid??0,spent,small,notes,docs).save('Paradise-'+name.replaceAll(' ','-')+'-'+r.a+'-'+r.b+'.pdf')
 }
 async function submit(){
 if(readOnly||locked||busy)return
 if(confirm('La chiusura è definitiva. Confermi per '+name+' per '+period(r.a,r.b)+'?'+(missing?' Giorni senza chiusura: '+missing+'.':'')+(diff?' Differenza: '+euro(diff):''))){
 wait(true)
 try{
 await persist({...r,paid,small,spent,notes},files)
 }catch(e){status(e instanceof Error?e.message:'Salvataggio non riuscito. Riprova.')}finally{wait(false)}
 }}
 return <>
 {!inline&&<div className="heading"><div><h1>{period(r.a,r.b)}</h1><p>{name} · {locked?'Chiusura definitiva · '+r.closed_by_name+' il '+new Date(r.closed_at).toLocaleString('it-IT'):'Chiusura aperta'}</p></div>
 {(locked||!readOnly)&&<button className="primary" disabled={!locked&&diff===null} onClick={pdf}><Download/>{locked?'Scarica PDF':'Anteprima PDF'}</button>}</div>}
 <div className="overview details">
 <div><section><div className="line"><h2>Chiusure giornaliere</h2><span>{count-missing} su {count} giorni</span></div>
 {days.map(day=>{
 const records=r.days.filter((d:any)=>d.date===day)
 return <div key={day} className="movement"><span className="circle">{new Date(day+'T12:00').getDate()}</span><div className="dayName">{new Date(day+'T12:00').toLocaleDateString('it-IT',{weekday:'long',month:'long',day:'numeric'})}
 {records.map((c:any)=><small key={c.id}><Operator user={c.user}/>{records.length>1?' · '+euro(Math.round(c.amount*100)):''}</small>)}</div>
 {records.length?<b>{euro(total(records))}</b>:<b className="miss">Nessuna chiusura</b>}</div>})}
 <div className="line foot">Totale dichiarato<strong>{euro(r.declared)}</strong></div></section>
 <section><h2>Spese e prelievi</h2>{r.costs.map((c:any)=><div key={c.id} className="movement"><span className="circle"><ArrowUpRight/></span><div>{c.reason}<small>{pretty(c.date)} · {c.user.name}</small></div><b className="out">− {euro(Math.round(c.amount*100))}</b></div>)}
 {!r.costs.length&&<p>Nessun prelievo registrato.</p>}</section></div>
 <div><article className="power"><div className="line">Disponibile dopo le spese{locked?<CheckCircle2/>:<WalletCards/>}</div><div className="number">{spent===null?'—':euro(target)}</div><div className="line"><span>{name}</span><img src="/logo.png" alt="Paradise"/></div></article>
 {locked&&<Documents period={docKey} readOnly={readOnly}/>}
 <section className="form"><h2>{locked?'Riepilogo definitivo':readOnly?'Riepilogo · Solo lettura':'Conteggio del contante'}</h2>
 <div className="line">Dichiarato <b>{euro(r.declared)}</b></div>
 <div className="line">Spese e prelievi <b>{euro(spent)}</b></div>
 {!locked&&<p>Totale da “Preleva cassaforte” per questa sede e questo periodo.</p>}
 {(locked||!readOnly)&&<>
 {locked?<>
 <div className="line">Versato <b>{euro(paid)}</b></div><div className="line">Piccola cassa <b>{small===null?'Non registrata':euro(small)}</b></div></>:<>
 <div className="pair"><label>Versato (€)<input required autoComplete="off" inputMode="decimal" placeholder="Inserisci importo" value={bank} onChange={e=>setBank(e.target.value)}/></label>
 <label>Piccola cassa (€)<input required autoComplete="off" inputMode="decimal" placeholder="Inserisci importo" value={petty} onChange={e=>setPetty(e.target.value)}/></label></div>
 {diff===null&&<p>Inserisci entrambi gli importi. Se uno dei due è zero, scrivi 0.</p>}</>}
 {(!locked||small!==null)&&<div className="line foot">{diff===null?'Differenza':diff===0?'Conti in pari':diff<0?'Ammanco':'Eccedenza'}<strong>{diff===null?'—':euro(Math.abs(diff))}</strong></div>}
 {locked?<div>Note alla chiusura<p style={{whiteSpace:'pre-wrap'}}>{notes||'Nessuna nota'}</p></div>:<label>Note amministrative<textarea rows={2} value={notes} onChange={e=>setNotes(e.target.value)}/></label>}
 {!locked&&<div className="weekFiles"><Picker {...{files,setFiles,status,busy}}/><p role="status">{msg||(files.length?files.length+' allegati da salvare con la chiusura':'Le ricevute saranno salvate con la chiusura su Staff.')}</p></div>}
 {!locked&&conflict&&<p>Il periodo si sovrappone a una chiusura salvata.</p>}
 {!locked&&!r.days.length&&<p>Non ci sono chiusure giornaliere per questo periodo.</p>}
 {inline&&<button disabled={diff===null} onClick={pdf}><Download/>Anteprima PDF</button>}
 {!locked&&<button className="primary" disabled={busy||diff===null||conflict||!r.days.length} onClick={submit}><LockKeyhole/>Salva e chiudi settimana</button>}
 </>}
 </section></div>
 </div></>
}