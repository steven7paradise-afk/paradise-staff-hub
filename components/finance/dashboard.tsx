"use client"
import {useEffect,useState,type ReactNode} from 'react'
import {ArrowDownLeft,ArrowUpRight,ArrowLeftRight,WalletCards,Eye,EyeOff,CalendarDays,Bell,Sun,Moon,MapPin,Clock3,ShoppingBag,Vault,ChevronLeft,ChevronRight,ShieldCheck,ChartNoAxesColumn,Store} from 'lucide-react'
import {CashCalendar} from '../cash-calendar'
import {CashDaySelector} from '../cash-day-selector'

const nav=[['giornata','Giornata',CalendarDays],['timbrature','Timbrature',Clock3],['chiusure-sedi','Chiusure sedi',Store],['prelievi-autorizzati','Prelievi',Vault],['movimenti-cassa','Movimenti',ArrowLeftRight],['pagamenti-shopify','Shopify',ShoppingBag]] as const
type Move={id:string,date:string,amount:number,location:string,operator:string,reason:string}
type Props={
 reports:Record<string,ReactNode>,actions:ReactNode,summary:ReactNode,trend:ReactNode,
 today:string,yesterday:string,day:string,month:string,monthLabel:string,previous:string,next:string,
 filters:string,days:{key:string,date:Date,net:string|null}[],moves:Move[],pending:number,pendingHref:string,
 available:number,income:number,spent:number,shopify:number|null
}
export function Dashboard(p:Props){
 const [light,toggle]=useState(false),[hidden,hide]=useState(false),[panel,setPanel]=useState('giornata')
 useEffect(()=>{
  const read=()=>{
   const hash=location.hash.slice(1)
   const target=hash.startsWith('chiusura-')?'timbrature':hash
   setPanel(nav.some(([id])=>id===target)?target:'giornata')
   requestAnimationFrame(()=>{if(hash.startsWith('chiusura-')||hash==='chiusure-mancanti')document.getElementById(hash)?.scrollIntoView();else window.scrollTo(0,0)})
  }
  read();window.addEventListener('hashchange',read);return()=>window.removeEventListener('hashchange',read)
 },[p.day,p.filters])
 const go=(id:string)=>{location.hash=id;setPanel(id);window.scrollTo(0,0)}
 const money=(value:number|null)=>value===null?'—':hidden?'••••••':value.toLocaleString('it-IT',{style:'currency',currency:'EUR',useGrouping:'always'})
 const amt=(value:number)=>{const [euros,cents]=money(value).split(',');return <>{euros}{cents&&<small>,{cents}</small>}</>}
 const [,title,Icon]=nav.find(([id])=>id===panel)||nav[0]
 const actions=<div className="actions">{p.actions}<a className="check" href={p.pendingHref}><ShieldCheck/>{p.pending} da controllare<ChevronRight/></a></div>
 const monday=panel==='timbrature'
 const out=panel==='prelievi-autorizzati',both=panel==='movimenti-cassa',shop=panel==='pagamenti-shopify'
 const rows=p.moves.filter(r=>monday?r.date===p.day&&!r.reason:both||!!r.reason===out)
 const balance=shop?p.shopify:rows.reduce((n,r)=>n+Math.round(r.amount*100),0)/(out?-100:100)
 const step=(delta:number)=>{
 const d=new Date(p.day+'T12:00Z');d.setUTCDate(d.getUTCDate()+delta)
 const k=d.toISOString().slice(0,10)
 return '/cash?month='+(monday?k.slice(0,7)+'&day='+k:delta<0?p.previous:p.next)+'#'+panel
 }
 const power=(label:string,value:number|null)=><article className="power"><div className="line"><button onClick={()=>hide(!hidden)}>{label} {hidden?<EyeOff/>:<Eye/>}</button><button className="circle" aria-label="Vedi chiusure sedi" onClick={()=>go('chiusure-sedi')}><ArrowUpRight/></button></div>
 <div className="number">{value===null?'—':amt(value)}</div>
 <div className="line bottom"><span><MapPin/>Tutte le sedi</span><img src="/logo.png" alt="Paradise"/></div></article>
 return <main className={light?'fin light':'fin'}><div className="shell">
 <header><a href="/dashboard" aria-label="Torna alla dashboard"><img src="/logo.png" alt="Paradise Beauty"/></a>
 <nav aria-label="Sezioni della cassa">{nav.map(([id,label,Symbol])=><button key={id} onClick={()=>go(id)} aria-current={panel===id?'page':undefined}><Symbol/>{label}</button>)}</nav>
 <div className="tools"><button onClick={()=>toggle(!light)} aria-label="Cambia tema">{light?<Moon/>:<Sun/>}</button><a className="circle" aria-label="Chiusure da controllare" href={p.pendingHref}><Bell/>{p.pending>0&&<i/>}</a></div></header>
 {panel==='giornata'?<>
 <div className="heading"><h1>Cassa e chiusure</h1><CashDaySelector selectedDay={p.day} today={p.today} yesterday={p.yesterday} filters={p.filters}/></div>
 <div className="overview"><div className="balance">{power('Disponibilità saloni',p.available)}
 <div className="pair">{([[WalletCards,'Prelevato',p.income,'movimenti-cassa'],[ChartNoAxesColumn,'Uscite',p.spent,'prelievi-autorizzati']] as const).map(([Symbol,label,value,id])=><button key={id} onClick={()=>go(id)}><span className="circle"><Symbol/></span><span>{label} a {p.monthLabel.split(' ')[0]}</span><strong>{amt(value)}</strong><ArrowUpRight/></button>)}</div></div>
 <section className="calendar"><div className="line"><a aria-label="Mese precedente" href={'/cash?month='+p.previous}><ChevronLeft/></a><h2>{p.monthLabel}</h2><a aria-label="Mese successivo" href={'/cash?month='+p.next}><ChevronRight/></a></div>
 <CashCalendar days={p.days.map(d=>hidden&&d.net?{...d,net:'•••'}:d)} monthLabel={p.monthLabel} selectedDay={p.day} filters={p.filters}/></section></div>
 {actions}
 <div className="overview lower"><section>{hidden?'Importi nascosti':p.summary}</section>
 <section><div className="line"><h2>Ultimi movimenti</h2><button onClick={()=>go('movimenti-cassa')}>Vedi tutti <ArrowUpRight/></button></div>
 {p.moves.slice(0,4).map(r=><button key={r.id} className="movement" onClick={()=>go(r.reason?'prelievi-autorizzati':'movimenti-cassa')}><span className="circle">{r.reason?<ArrowUpRight/>:<ArrowDownLeft/>}</span><div>{r.reason||r.location}<small>{r.date.split('-').reverse().join('/')} · {r.operator}</small></div><b className={r.reason?'out':''}>{money(r.amount)}</b></button>)}{!p.moves.length&&<p>Nessun movimento.</p>}</section></div>
 {!hidden&&<div className="extraTrend">{p.trend}</div>}
 </>:<div className="register"><div className="heading"><h1>{title}</h1>
 <div className="range"><a aria-label="Periodo precedente" href={step(-1)}><ChevronLeft/></a>{monday?p.day.split('-').reverse().join('/'):p.monthLabel}<a aria-label="Periodo successivo" href={step(1)}><ChevronRight/></a></div></div>
 <div className="book"><div className="liveReport">{p.reports[panel]}</div>
 <aside>{power(shop?'Contanti attesi Shopify':both?'Netto movimenti':out?'Totale prelievi':'Totale dichiarato',balance)}
 {!shop&&<section><h2>Riepilogo per sede</h2>{Array.from(new Set(rows.map(r=>r.location))).map(name=><div className="line tally" key={name}><span>{name}</span><b>{money(rows.filter(r=>r.location===name).reduce((s,r)=>s+r.amount,0)*(out?-1:1))}</b></div>)}
 <button className="jump" onClick={()=>go(both?'chiusure-sedi':'movimenti-cassa')}><Icon/>{both?'Vedi chiusure sedi':'Vedi movimenti'}<ArrowUpRight/></button></section>}
 {actions}</aside></div></div>}
 </div></main>
}
