// Wilder RSI and Stochastic RSI 14/14/3/3. Regular price stochastic is distinct.
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
export function momentumSeries(closes){
 if(!Array.isArray(closes)||closes.length<15||!closes.every(Number.isFinite))return [];
 const changes=closes.slice(1).map((x,i)=>x-closes[i]),result=[];
 let gain=avg(changes.slice(0,14).map(n=>Math.max(0,n))),loss=avg(changes.slice(0,14).map(n=>Math.max(0,-n)));
 const rsiLog=[],raw=[],smooth=[];
 for(let i=14;i<closes.length;i++){
  if(i>14){const change=changes[i-1];gain=(13*gain+Math.max(0,change))/14;loss=(13*loss+Math.max(0,-change))/14;}
  const rsi=gain+loss?100*gain/(gain+loss):50;
  rsiLog.push(rsi);
  let k=null,d=null,flat=null;
  if(rsiLog.length>=14){
   const w=rsiLog.slice(-14),lo=Math.min(...w),hi=Math.max(...w);flat=hi-lo<1e-9;raw.push(flat?50:100*(rsi-lo)/(hi-lo));
   if(raw.length>=3){k=avg(raw.slice(-3));smooth.push(k);if(smooth.length>=3)d=avg(smooth.slice(-3));}
  }
  result[i]={rsi,stochRsiK:k,stochRsiD:d,flat};
 }
 return result;
}
