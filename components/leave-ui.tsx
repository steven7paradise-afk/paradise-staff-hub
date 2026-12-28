"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import { resolveAuthenticatedPhotoUrl } from "@/lib/photo-url";
import styles from "./malattie.module.css";

export function Avatar({name,url}:{name:string;url:string|null}) {
  const [failed,setFailed] = useState(false);
  return url && !failed ? <img className={styles.avatar} alt="" src={resolveAuthenticatedPhotoUrl(url)} loading="lazy" onError={()=>setFailed(true)}/>
    : <span aria-hidden className={styles.avatar}>{name.split(" ").slice(0,2).map(n=>n[0]).join("").toUpperCase()}</span>
}

export function Modal({title,close,children}:{title:string;close:()=>void;children:React.ReactNode}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(()=>{const dialog=ref.current!;dialog.showModal();return ()=>dialog.close()},[]);
  return <dialog ref={ref} className={styles.modal} aria-label={title} onCancel={event=>{event.preventDefault();close()}}>
    <div className={styles.line}><h2>{title}</h2><button aria-label="Chiudi" onClick={close}><X/></button></div>
    {children}
  </dialog>
}
