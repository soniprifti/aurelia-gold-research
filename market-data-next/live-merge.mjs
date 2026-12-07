export function overlayLiveBars(saved,updates,limit=Math.max(240,Math.min(720,saved.length))){
 if(!updates.length)return saved;
 const rows=new Map(saved.map(b=>[b.time,b]));
 for(const r of updates){
  const prev=rows.get(r.time);
  // Never overwrite or promote a provider-verified candle using stream updates.
  if(prev?.verifiedClosed===true || prev?.receivedAt>r.receivedAt || (Number.isFinite(prev?.trades)&&r.trades<prev.trades))continue;
  rows.set(r.time,{...r,...(prev?.tick&&!r.tick?{tick:prev.tick}:{}),verifiedClosed:false,isOpen:true});
 }
 return [...rows.values()].sort((a,b)=>a.time-b.time).slice(-limit);
}
export function closedDecisionRows(rows,step,now){
 let end=rows.length;
 // Keep the current provisional candle for clock continuity; omit stream-only bars
 // that have elapsed until replaced by the REST source.
 const bar=rows.at(-1);
 if(bar?.isOpen&&bar.time<=now&&bar.time+step>now)end--;
 const candidate=rows.slice(0,end);
 if(candidate.at(-1)?.verifiedClosed!==true)return null;
 return candidate.map(b=>b.verifiedClosed?b:{...b,isOpen:true});
}
