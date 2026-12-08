// GRACEX visual studies, not JIFU proprietary indicator formulas.
export function waveVisuals(input,step,cutoff=Infinity,now=Infinity,p=null){
 const q=p||{mid:20,slow:50},rows=(Array.isArray(input)?input:[]).filter(r=>r&&r.time<=cutoff&&r.time+step<=now&&!r.isOpen).slice(q.slow>50?-260:-140);
 if(!Number.isSafeInteger(step)||step<=0||rows.length<50||rows.some((r,i)=>r.trades===0||![r.time,r.open,r.high,r.low,r.close].every(Number.isFinite)||r.low<=0||r.high<Math.max(r.open,r.close)||r.low>Math.min(r.open,r.close)||(i&&r.time-rows[i-1].time!==step)))return [];
 let fast=rows[0].close,slow=fast,atr=rows[0].high-rows[0].low,gain=0,loss=0;
 const result=[];
 for(let i=1;i<rows.length;i++){
  const r=rows[i],p=rows[i-1],delta=r.close-p.close;
  fast+=(r.close-fast)*2/(q.mid+1);slow+=(r.close-slow)*2/(q.slow+1);
  atr+=(Math.max(r.high-r.low,Math.abs(r.high-p.close),Math.abs(r.low-p.close))-atr)/14;
  gain=(13*gain+Math.max(0,delta))/14;loss=(13*loss+Math.max(0,-delta))/14;
  if(i<49)continue;
  const window=rows.slice(i-13,i+1),hi=Math.max(...window.map(b=>b.high)),lo=Math.min(...window.map(b=>b.low));
  result.push({time:r.time,fast,slow,upper:fast+atr,lower:fast-atr,bull:fast>=slow,momentum:atr>0?(fast-slow)/atr:0,rsi:gain+loss?100*gain/(gain+loss):50,stoch:hi>lo?100*(r.close-lo)/(hi-lo):50});
 }
 return result;
}
