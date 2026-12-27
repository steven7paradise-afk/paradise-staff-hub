import {cashDateInput} from './cash-records'
export function sumRecorded(values:number[]){
 return values.length?values.reduce((n,v)=>n+Math.round(v*100),0)/100:null
}
export function periodBounds(key:string){
 if(!/^\d{4}-\d\d-\d\d(:\d{4}-\d\d-\d\d)?$/.test(key))return null
 const [a,end]=key.split(':')
 const start=Date.parse(a),last=end?Date.parse(end):start+6*86400000
 if(!Number.isFinite(start+last)||last<start||cashDateInput(new Date(start))!==a)return null
 const b=cashDateInput(new Date(last))
 if(end&&end!==b)return null
 return {a,b}
}
