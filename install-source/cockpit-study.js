import {TRINITY,STEP,liveView,series,trinityRead} from './trinity.js';

const finite=Number.isFinite;
export const chartFrames={'5m':5,'15m':15,'30m':30,'1h':60,'4h':240};
// Retain only a verified, consecutive closed window; a partial frame never casts a gate vote.
export function verifiedFrame(rows,step,asOf,strict=true){
 const last=Math.floor(asOf/step)*step-step, byTime=new Map();
 for(const q of Array.isArray(rows)?rows:[]){
  const {time,open,high,low,close,volume}=q;
  if(finite(time)&&time%step===0&&time<=last&&[open,high,low,close,volume].every(finite)&&low>0&&low<=Math.min(open,close)&&high>=Math.max(open,close)&&volume>=0)byTime.set(time,q);
 }
 let t=strict?last:Math.max(-Infinity,...byTime.keys()),out=[];
 while(out.length<TRINITY.window&&byTime.has(t)){out.push(byTime.get(t));t-=step}
 return out.reverse();
}
export function visualStudy({bars,frames={},now,mark,step=STEP['1m']}){
 const closed=verifiedFrame(bars,step,now,false);
 const high=closed.reduce((best,b)=>!best||b.high>best.high?b:best,null),low=closed.reduce((best,b)=>!best||b.low<best.low?b:best,null);
 const local=series(closed),lines=[];
 for(const [label,arr,color] of [['EMA 20',local.e20,'#ffce92'],['EMA 50',local.e50,'#c7abff']]){
  lines.push({label,color,points:closed.flatMap((b,i)=>finite(arr[i])?[[b.time+step,arr[i]]]:[])});
 }
 const verified={...Object.fromEntries(Object.keys(chartFrames).map(tf=>[tf,verifiedFrame(frames[tf],STEP[tf],now)])),'1m':step===STEP['1m']?verifiedFrame(bars,step,now):[]};
 const missing=Object.entries(verified).filter(([,b])=>b.length<TRINITY.window).map(([tf])=>tf);
 const waveFrame=verified['5m'],st=series(waveFrame).st;
 const wave={label:'5m Supertrend',color:'#71edd9',points:waveFrame.flatMap((b,i)=>finite(st.line[i])?[[b.time+STEP['5m'],st.line[i]]]:[])};
 const read=!missing.length&&finite(mark)&&mark>0?trinityRead(liveView(verified,now),mark):null;
 return {lines,closed,high,low,read,missing,wave};
}
export function normalizeOHLC(raw){
 const hits=Object.entries(raw?.result||{}).filter(([k,v])=>k!=='last'&&Array.isArray(v));
 if(!raw||raw.error?.length||hits.length!==1)throw Error('Unverified market data');
 return hits[0][1].map(x=>({time:+x[0]*1000,open:+x[1],high:+x[2],low:+x[3],close:+x[4],volume:+x[6]}));
}
