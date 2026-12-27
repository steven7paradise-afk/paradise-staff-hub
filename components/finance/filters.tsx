"use client"
import {useEffect,useRef,useState} from 'react'
import {Search} from 'lucide-react'
export function CashFilters({month}:{month:string}){
 const ref=useRef<HTMLDivElement>(null)
 const [query,search]=useState(''),[site,select]=useState('')
 const [sites,setSites]=useState<string[]>([]),[count,setCount]=useState(0)
 useEffect(()=>{
 const root=ref.current?.closest('section')
 if(!root)return
 const rows=Array.from(root.querySelectorAll<HTMLElement>('[data-cash-site]'))
 setSites([...new Set(rows.map(r=>r.dataset.cashSite||'').filter(Boolean))].sort())
 let n=0
 for(const r of rows){
 const match=(!site||r.dataset.cashSite===site)&&((r.textContent||'')+' '+(r.dataset.cashDate||'')).toLowerCase().includes(query.trim().toLowerCase())
 r.hidden=!match
 if(match)n++
 }
 root.querySelectorAll<HTMLElement>('[data-group]').forEach(g=>{g.hidden=!g.querySelector('[data-cash-site]:not([hidden])')})
 setCount(n)
 },[query,site,month])
 return <div ref={ref} className="cashFilters">
 <label><Search size={16}/><input aria-label="Cerca nel registro" type="search" placeholder="Cerca nel registro" value={query} onChange={e=>search(e.target.value)}/></label>
 <select aria-label="Filtra sede" value={site} onChange={e=>select(e.target.value)}><option value="">Tutte le sedi</option>{sites.map(s=><option key={s}>{s}</option>)}</select>
 <input aria-label="Mese del registro" type="month" value={month} onChange={e=>{if(e.target.value)location.assign('/cash?month='+e.target.value+'#'+ref.current?.closest('section')?.id)}}/>
 <span aria-live="polite">{count} {count===1?'voce':'voci'}{site||query?' · Totali invariati':''}</span></div>
}
