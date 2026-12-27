import {useEffect,useState,useRef} from 'react'
import {Paperclip,Camera,Download,CheckCircle2} from 'lucide-react'
export async function encode(files:File[]){
 if(files.reduce((n,f)=>n+f.size,0)>15*1024*1024)throw Error('Massimo 15 MB complessivi.')
 return Promise.all(files.map(file=>new Promise((resolve,reject)=>{
 const reader=new FileReader()
 reader.onerror=reject
 reader.onload=()=>resolve({name:file.name,type:file.type,data:String(reader.result).split(',')[1]})
 reader.readAsDataURL(file)
 })))
}
export async function storage(key:string,entry?:{files:File[],note:string,date:number}):Promise<any[]>{
 const url='/api/cash/close-week'
 if(entry){
 const [locationId,weekKey]=key.split('/')
 const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({locationId,weekKey,noteOnly:true,notes:entry.note,files:await encode(entry.files)})})
 if(!res.ok)throw Error('Salvataggio non riuscito')
 }
 const res=await fetch(url+'?key='+encodeURIComponent(key),{cache:'no-store'})
 if(!res.ok)throw Error()
 return (await res.json()).sort((a:any,b:any)=>b.date-a.date).map((r:any)=>({...r,files:r.files.map((f:any)=>new File([Uint8Array.from(atob(f.data),c=>c.charCodeAt(0))],f.name,{type:f.type}))}))
}
function FileLink({file}:{file:File}){
 const [url,set]=useState('')
 useEffect(()=>{const u=URL.createObjectURL(file);set(u);return()=>URL.revokeObjectURL(u)},[file])
 return <div className="uploadLine">{file.type.startsWith('image/')?<img src={url} alt="Ricevuta"/>:<Paperclip/>}<a href={url} target="_blank" rel="noopener">{file.name}</a><a href={url} download={file.name} aria-label={'Scarica '+file.name}><Download/></a></div>
}
export function Documents({period,readOnly=false}:{period:string,readOnly?:boolean}){
 const [items,setItems]=useState<any[]>([]),[note,setNote]=useState(''),[files,setFiles]=useState<File[]>([]),[msg,status]=useState(''),[busy,wait]=useState(false)
 useEffect(()=>{let active=true;storage(period).then(rows=>{if(active)setItems(rows)}).catch(()=>status('Archivio non disponibile.'));return()=>{active=false}},[period])
 async function save(){
 if(busy||(!note.trim()&&!files.length))return
 wait(true)
 try{setItems(await storage(period,{note:note.trim(),files,date:Date.now()}));setFiles([]);setNote('');status('Salvato su Staff.')}
 catch{status('Salvataggio non riuscito. Riprova.')}finally{wait(false)}
 }
 return <section className="documents"><h2>Note e ricevute</h2>
 {!readOnly&&<><textarea disabled={busy} aria-label="Nota sulla chiusura" placeholder="Scrivi una nota per questa settimana…" rows={2} value={note} onChange={e=>{setNote(e.target.value);status('')}}/>
 <Picker {...{files,setFiles,status,busy,save,note}}/></>}
 <p role="status">{msg||(readOnly?'Sola lettura':'Gli importi restano invariati.')}</p>
 {items.map((item,i)=><article key={item.date}><small>{item.author} · {new Date(item.date).toLocaleString('it-IT')}</small><div>{item.note}</div>{item.files.map((file:File,j:number)=><FileLink key={j} file={file}/>)}</article>)}</section>
}
export function Picker({files,setFiles,status,busy,note='',save=null}:any){
 const upload=useRef<HTMLInputElement>(null),camera=useRef<HTMLInputElement>(null)
 function add(e:React.ChangeEvent<HTMLInputElement>){
 const selected=Array.from(e.target.files||[]);e.target.value=''
 if(files.concat(selected).reduce((n:number,f:File)=>n+f.size,0)>15*1024*1024||selected.some(f=>!['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'].includes(f.type)||f.size>15*1024*1024))return status('Scegli foto o PDF fino a 15 MB complessivi.')
 setFiles([...files,...selected]);status('')
 }
 return <div className="documents picker">
 <input hidden ref={upload} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf" multiple onChange={add}/>
 <input hidden ref={camera} type="file" accept="image/*" capture="environment" onChange={add}/>
 <div className="docButtons"><button disabled={busy} onClick={()=>upload.current?.click()}><Paperclip/>Allega foto o PDF</button><button className="snap" disabled={busy} onClick={()=>camera.current?.click()}><Camera/>Scatta</button>{save&&<button className="primary" disabled={busy||(!note.trim()&&!files.length)} onClick={save}>{busy?'Salvataggio…':'Salva'}</button>}</div>
 {files.map((f:File,i:number)=><div className="uploadLine" key={i}><FileLink file={f}/><button disabled={busy} onClick={()=>setFiles(files.filter((_:File,j:number)=>i!==j))}>Rimuovi</button></div>)}
</div>
}
export function Operator({user}:{user:{name:string,photo_url?:string}}){
 return <span className="operator">{user.photo_url?<img src={user.photo_url} alt=""/>:<i>{user.name.split(' ').map(s=>s[0]).slice(0,2).join('')}</i>}{user.name}</span>
}
