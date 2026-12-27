"use client";
import {useEffect, useState} from "react";

const money = (cents:number) => (cents/100).toLocaleString("it-IT", {style:"currency",currency:"EUR",useGrouping:"always"});

export function ShopifyNet({date,locationId,today,amount,closed,onUse}:{
  date:string; locationId:string; today:string; amount:string; closed:boolean; onUse:(value:string)=>void;
}) {
  const [result,setResult] = useState<{cents:number|null;demo?:boolean}|null>(null);
  const valid = date && date <= today && locationId;
  useEffect(()=>{
    if (!valid) return;
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(), 15000);
    let active = true;
    fetch("/api/cash/shopify-net?" + new URLSearchParams({date,locationId}), {signal:controller.signal,cache:"no-store"})
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (active) setResult({cents:Number.isSafeInteger(data.cents)?data.cents:null,demo:data.demo});
      })
      .catch(()=>{if(active) setResult({cents:null})})
      .finally(()=>clearTimeout(timeout));
    return ()=>{active=false; clearTimeout(timeout); controller.abort()};
  },[valid,date,locationId]);
  const cents = result?.cents;
  const delta = cents != null && amount !== "" ? Math.round(Number(amount)*100)-cents : null;
  return <div aria-live="polite" className="sm:col-span-2" style={{gridColumn:"1/-1",padding:"14px 18px",borderRadius:18,background:"rgba(224,128,175,.15)",display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}>
    <div><strong>Contanti Shopify · Netto rimborsi{result?.demo?" · Esempio":""}</strong>
      <div style={{fontWeight:650,fontSize:cents==null?14:23}}>{!valid?"Seleziona sede e data valide":!result?"Verifica in corso…":cents==null?"Dato non disponibile per questa sede e data":money(cents)}</div>
      {date===today && cents!=null && <small>Provvisorio · Giornata in corso</small>}
    </div>
    {!closed && cents!=null && cents>=0 && <button type="button" style={{borderRadius:24,background:"#f6bed9",color:"#321527",fontWeight:650,padding:"12px 16px"}} onClick={()=>onUse((cents/100).toFixed(2))}>Usa importo Shopify</button>}
    {delta!=null && <strong style={{width:"100%"}}>Differenza dichiarata {delta>0?"+":""}{money(delta)}</strong>}
  </div>;
}
