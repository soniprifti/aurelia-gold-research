import {momentumSeries} from './study-momentum.js';
// GRACEX visual studies, not JIFU proprietary indicator formulas.
export function waveVisuals(input,step,cutoff=Infinity,now=Infinity){
 const rows=(Array.isArray(input)?input:[]).filter(r=>r&&r.time<=cutoff&&r.time+step<=now&&!r.isOpen).slice(-140);
 if(!Number.isSafeInteger(step)||step<=0||rows.length<50||rows.some((r,i)=>r.trades===0||![r.time,r.open,r.high,r.low,r.close].every(Number.isFinite)||r.low<=0||r.high<Math.max(r.open,r.close)||r.low>Math.min(r.open,r.close)||(i&&r.time-rows[i-1].time!==step)))return [];
 const oscillator=momentumSeries(rows.map(b=>b.close));
 let fast=rows[0].close,slow=fast,atr=rows[0].high-rows[0].low;
 const result=[];
 for(let i=1;i<rows.length;i++){
  const r=rows[i],p=rows[i-1];
  fast+=(r.close-fast)*2/21;slow+=(r.close-slow)*2/51;
  atr+=(Math.max(r.high-r.low,Math.abs(r.high-p.close),Math.abs(r.low-p.close))-atr)/14;
  if(i<49)continue;
  result.push({time:r.time,fast,slow,upper:fast+atr,lower:fast-atr,bull:fast>=slow,momentum:atr>0?(fast-slow)/atr:0,rsi:oscillator[i].rsi,stoch:oscillator[i].stochRsiK,stochD:oscillator[i].stochRsiD});
 }
 return result;
}
