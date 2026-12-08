// Visual context only: two closed candles on each side confirm a swing high.
export function swingResistance(rows,step,now=Date.now()){
 if(!Array.isArray(rows)||!Number.isFinite(step)||step<=0)return [];
 const closed=rows.slice(-100).filter(r=>r?.isOpen!==true&&r?.trades!==0&&Number.isFinite(r?.time)&&r.time+step<=now&&Number.isFinite(r.high)&&Number.isFinite(r.close)&&r.high>=r.close&&r.close>0);
 const reference=closed.at(-1)?.close;if(!reference)return [];
 const candidates=[];
 for(let i=2;i<closed.length-2;i++){
  const bar=closed[i];if(bar.high<=reference)continue;
  if(![-2,-1,1,2].every(j=>closed[i+j].time===bar.time+j*step&&closed[i+j].high<bar.high))continue;
  candidates.push({price:bar.high,time:bar.time,tick:bar.tick});
 }
 const result=[];
 for(const r of candidates.sort((a,b)=>a.price-b.price||b.time-a.time)){
  if(result.some(x=>Math.abs(x.price-r.price)<Math.max(r.tick||0,r.price*.0008)))continue;
  result.push(r);if(result.length>=2)break;
 }
 return result;
}
