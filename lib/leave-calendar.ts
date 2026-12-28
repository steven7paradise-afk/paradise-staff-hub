type Leave = {startDate:string;endDate:string;status:string};

// Assign one lane per event across each week, including events that started last month.
export function leaveWeeks<T extends Leave>(year:number,month:number,requests:T[]) {
  const offset=(new Date(Date.UTC(year,month,1)).getUTCDay()+6)%7;
  const length=new Date(Date.UTC(year,month+1,0)).getUTCDate();
  const events=requests.filter(r=>r.status!=="REJECTED").slice()
    .sort((a,b)=>a.startDate.localeCompare(b.startDate)||b.endDate.localeCompare(a.endDate));
  return Array.from({length:Math.ceil((offset+length)/7)},(_,week)=>{
    const dates=Array.from({length:7},(_,i)=>{
      const day=week*7+i-offset+1;
      const key=new Date(Date.UTC(year,month,day)).toISOString().slice(0,10);
      return {key,day:Number(key.slice(-2)),active:day>0&&day<=length};
    });
    const ends:number[]=[];
    const blocks=events.flatMap(event=>{
      const columns=dates.flatMap(({key,active},i)=>active&&key>=event.startDate.slice(0,10)&&key<=event.endDate.slice(0,10)?[i]:[]);
      if(!columns.length)return [];
      const start=columns[0],end=columns[columns.length-1];
      const free=ends.findIndex(n=>n<start);
      const lane=free<0?ends.length:free;
      ends[lane]=end;
      return [{start,end,lane,event}];
    });
    return {dates,blocks};
  });
}
