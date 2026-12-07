// Independent GRACEX price-structure detector; no proprietary JIFU formulas.
// Closed candles only. A forming pattern is not a trading signal.
export function detectChartPattern(input,step,cutoff=Infinity,now=Infinity){
 const empty={pattern:null,bias:null,status:"none",points:[]};
 if(!Number.isSafeInteger(step)||step<=0||!Array.isArray(input))return empty;
 const rows=input.filter(b=>b&&b.time<=cutoff).filter(b=>b.time+step<=now);
 if(rows.at(-1)?.isOpen)rows.pop();
 const bars=rows.slice(-90);
 if(bars.length<15||bars.some((b,i)=>b.isOpen||b.trades===0||![b.time,b.open,b.high,b.low,b.close].every(Number.isFinite)||b.low<=0||b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close)||(i&&b.time-bars[i-1].time!==step)))return empty;
 if(cutoff===Infinity&&Number.isFinite(now)&&now-bars.at(-1).time-step>step+30000)return empty;
 const last=bars.at(-1),pivots=[];
 for(let i=2;i<bars.length-2;i++){
  const b=bars[i],neighbors=[bars[i-2],bars[i-1],bars[i+1],bars[i+2]];
  const top=neighbors.every(r=>r.high<b.high),bottom=neighbors.every(r=>r.low>b.low);
  if(top===bottom)continue;
  const p={time:b.time,p:top?b.high:b.low,d:top?-1:1,i},prev=pivots.at(-1);
  if(!prev||prev.d!==p.d)pivots.push(p);
  else if((p.p-prev.p)*p.d<0)pivots[pivots.length-1]=p;
 }
 const atr=bars.slice(-15).slice(1).reduce((s,b,i)=>{const prev=bars.slice(-15)[i];return s+Math.max(b.high-b.low,Math.abs(b.high-prev.close),Math.abs(b.low-prev.close));},0)/14;
 if(!(atr>0))return empty;
 for(const n of [5,3]){
  const q=pivots.slice(-n);if(q.length!==n)continue;
  const a=q[0],z=q.at(-1),d=a.d;
  if(bars.length-1-z.i>12||z.i-a.i>55||q.some((p,i)=>i&&p.i-q[i-1].i<3))continue;
  const shoulders=Math.abs(a.p-z.p)<=atr;
  if(!shoulders)continue;
  const necks=n===5?[q[1],q[3]]:[q[1]];
  const neckAt=i=>necks.length===1?necks[0].p:necks[0].p+(necks[1].p-necks[0].p)*(i-necks[0].i)/(necks[1].i-necks[0].i);
  if(n===5&&(d*(a.p-q[2].p)<atr*.8||d*(z.p-q[2].p)<atr*.8||Math.abs(necks[0].p-necks[1].p)>1.5*atr))continue;
  if(d*(neckAt(a.i)-a.p)<1.5*atr||d*(neckAt(z.i)-z.p)<1.5*atr)continue;
  if(bars.slice(z.i+1).some(b=>d*(b.close-z.p)<-.3*atr))continue;
  const cross=bars.findIndex((b,i)=>i>=z.i+2&&d*(b.close-neckAt(i))>.1*atr&&d*(bars[i-1].close-neckAt(i-1))<=.1*atr);
  if(cross>=0&&(bars.length-1-cross>3||d*(last.close-neckAt(bars.length-1))<0))continue;
  const pattern=n===5?(d>0?"Inverse Head & Shoulders":"Head & Shoulders"):(d>0?"Double Bottom":"Double Top");
  return {pattern,bias:d>0?"Bullish":"Bearish",status:cross>=0?"confirmed":"forming",confirmedAt:cross>=0?bars[cross].time+step:null,anchor:{time:z.time,p:z.p},neckline:neckAt(bars.length-1),points:q.map(({time,p})=>({time,p})),direction:d};
 }

 // A triangle uses alternating confirmed pivots and converging boundaries.
 // A flag additionally requires a directional impulse before its parallel channel.
 const q=pivots.slice(-4);
 if(q.length===4&&bars.length-1-q.at(-1).i<=12&&q.at(-1).i-q[0].i<=40){
  const tops=q.filter(p=>p.d===-1),bottoms=q.filter(p=>p.d===1);
  const line=(a,b,i)=>a.p+(b.p-a.p)*(i-a.i)/(b.i-a.i);
  const upper=i=>line(...tops,i),lower=i=>line(...bottoms,i);
  const start=q[0].i,end=bars.length-1;
  const topDelta=tops[1].p-tops[0].p,lowDelta=bottoms[1].p-bottoms[0].p;
  const flatTop=Math.abs(topDelta)<=.5*atr,flatLow=Math.abs(lowDelta)<=.5*atr;
  let name=null,d=0;
  if(flatTop&&lowDelta>=.8*atr){name='Ascending Triangle';d=1;}
  else if(flatLow&&topDelta<=-.8*atr){name='Descending Triangle';d=-1;}
  else if(topDelta<-.7*atr&&lowDelta>.7*atr){name='Symmetrical Triangle';}
  else if(Math.sign(topDelta)===Math.sign(lowDelta)&&Math.min(Math.abs(topDelta),Math.abs(lowDelta))>=.5*atr&&start>=8){
   const impulse=bars[start].close-bars[start-8].close;
   if(impulse>=3*atr&&topDelta<0&&lowDelta<0){name='Bullish Flag';d=1;}
   else if(impulse<=-3*atr&&topDelta>0&&lowDelta>0){name='Bearish Flag';d=-1;}
  }
  if(name&&upper(start)-lower(start)>atr&&upper(end)>lower(end)){
   const crossing=(i,side)=>side>0?bars[i].close>upper(i)+.1*atr:bars[i].close<lower(i)-.1*atr;
   let cross=-1,side=d;
   for(let i=q.at(-1).i+2;i<=end;i++){
    const direction=crossing(i,1)?1:crossing(i,-1)?-1:0;
    if(direction){if((!d||direction===d)&&!crossing(i-1,direction)){cross=i;side=direction;}else {name=null;}break;}
   }
   if(name&&(cross<0||end-cross<=3&&crossing(end,side))){
    return {pattern:name,bias:side>0?'Bullish':side<0?'Bearish':'Neutral',status:cross>=0?'confirmed':'forming',confirmedAt:cross>=0?bars[cross].time+step:null,anchor:{time:q.at(-1).time,p:q.at(-1).p},neckline:side>0?upper(end):side<0?lower(end):null,points:q.map(({time,p})=>({time,p})),direction:side};
   }
  }
 }
 return empty;
}
