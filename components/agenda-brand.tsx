"use client";
import {useEffect} from "react";
export function AgendaBrand(){
 useEffect(()=>{
 const logo=document.querySelector<SVGSVGElement>('.pearl-brand')!,veil=document.querySelector<HTMLElement>('.brand-veil')!;
 if(!logo || !veil || !logo.animate)return;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let intro: Animation[]=[];
 function clearIntro(){
   intro.forEach(a=>a.cancel());
   intro=[];
   logo.classList.remove('is-opening');
   for(const prop of ['width','top','left'])logo.style.removeProperty(prop);
 }
 function openBrand(){
   clearIntro();
   if(reduced.matches || scrollY>20)return;
   const box=logo.getBoundingClientRect();
   if(!box.width)return;
   const width=Math.round(Math.min(380,innerWidth*.65,innerHeight*.78));
   logo.classList.add('is-opening');
   logo.style.width=width+'px';
   logo.style.left=Math.round((innerWidth-width)/2)+'px';
   logo.style.top=Math.round((innerHeight-width*.46)/2)+'px';
   const large=logo.getBoundingClientRect();
   const x=box.left+box.width/2-large.left-large.width/2;
   const y=box.top+box.height/2-large.top-large.height/2;
   const timing: KeyframeAnimationOptions={delay:2020,duration:620,easing:'cubic-bezier(.65,0,.2,1)'};
   const move=logo.animate([
     {transform:'none',opacity:1},
     {transform:'translate('+x+'px,'+y+'px) scale('+(box.width/large.width)+')',opacity:.78}
   ],{...timing,fill:'forwards'});
   timing.fill='backwards';
   intro=[move,veil.animate([{opacity:1},{opacity:0}],timing)];
   // The pink crest crosses the first stroke of the P at 340 ms.
   const penX=large.left+large.width*.132;
   const penY=large.top+large.height*.19-innerHeight/2;
   veil.querySelectorAll<HTMLElement>('.silk').forEach((band,i)=>{
     const w=band.offsetWidth;
     const targetY=innerHeight/2+penY;
     const angle=Math.atan2(targetY,Math.max(penX,innerWidth*.39));
     const cross=Math.hypot(penX,targetY)+w*.16;
     const frame=(distance:number,offset:number)=>({
       transform:'translate3d('+(i?innerWidth:0)+'px,0,0) scaleX('+(i?-1:1)+') rotate('+angle+'rad) translate3d('+distance+'px,0,0) scaleY(.8)',offset
     });
     intro.push(band.animate([
       frame(0,0), frame(cross,340/2150), frame(Math.hypot(innerWidth,innerHeight)+w,1)
     ],{duration:2150,delay:i?95:0,fill:'both'}));
   });
   move.onfinish=()=>{if(intro.includes(move))clearIntro()};
 }

 const events = new AbortController();
 const {signal} = events;
 reduced.addEventListener('change',clearIntro,{signal});
 window.addEventListener('resize',clearIntro,{signal});
 window.addEventListener('scroll',clearIntro,{signal,passive:true});
 document.addEventListener('pointerdown',clearIntro,{signal});
 openBrand();
 return ()=>{events.abort();clearIntro()};
 },[]);
 return <><div className="pearl-wave" aria-hidden="true"></div><div className="brand-veil" aria-hidden="true"><div className="silk"></div><div className="silk"></div></div><div className="brand-slot"><svg className="pearl-brand" role="img" aria-label="Paradise Beauty" viewBox="0 0 500 230">
  <defs>
    <mask id="firma" maskUnits="userSpaceOnUse" x="0" y="0" width="500" height="149">
      <path fill="none" stroke="white" strokeWidth="25" strokeLinecap="round" strokeLinejoin="round"
        d="M66 44 C95 7 100 100 34 102 C-40 100 36 -20 134 6 C189 20 175 85 120 74 L198 9 C132 -41 98 151 22 137 Q5 134 7 118
        L198 82 C174 50 126 151 169 126 L199 89 Q164 174 233 73 L227 84 Q242 98 222 119 Q218 151 264 96
        L302 83 C274 48 231 153 276 126 L303 90 Q272 168 324 100 C351 55 382 80 350 77 C327 74 298 156 336 122 L394 30 Q300 199 391 84 L402 57 L392 80 Q347 189 438 74 L432 86 Q454 132 411 130 Q398 115 423 105 L415 130 Q449 126 458 105 C509 91 493 51 462 97 C440 147 485 136 498 104"/>
    </mask>
    <clipPath id="beauty"><rect y="149" width="500" height="81"/></clipPath>
  </defs>
  <image className="signature" href="/paradise-logo-sidebar.png" width="500" height="230" mask="url(#firma)"/>
  <image className="beauty" href="/paradise-logo-sidebar.png" width="500" height="230" clipPath="url(#beauty)"/>
</svg></div></>;
}
