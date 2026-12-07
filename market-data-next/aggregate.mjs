import {bucketOpen,bucketEnd,fixedMinutes} from './candle-clock.mjs';
import {mergeSeries} from './history-core.mjs';
// The result omits any aggregate whose full span is not verified. It never
// invents unchanged prices or rewrites zero-trade and missing bars as one another.
export function aggregateSeries(series,target,now=Date.now()){
 const step=fixedMinutes[series.interval]*60000;
 if(!step || target===series.interval || (target==='1M'?86400000%step!==0:fixedMinutes[target]*60000<=step||fixedMinutes[target]*60000%step!==0))throw Error('unsupported aggregation');
 const bars=mergeSeries({...series,bars:[]},series,now).bars.filter(b=>!b.isOpen),groups=new Map();
 for(const b of bars){
  const t=bucketOpen(b.time,target),g=groups.get(t)||[];g.push(b);groups.set(t,g);
 }
 const out=[],missing=[];
 for(const [time,g] of groups){
  const end=bucketEnd(time,target);
  if(end>now||g[0].time!==time||g.at(-1).time+step!==end||g.some((b,i)=>b.time!==time+i*step)){missing.push(time);continue;}
  out.push({time,open:g[0].open,high:Math.max(...g.map(b=>b.high)),low:Math.min(...g.map(b=>b.low)),close:g.at(-1).close,
   volume:g.reduce((s,b)=>s+b.volume,0),...(g.every(b=>Number.isSafeInteger(b.trades))?{trades:g.reduce((s,b)=>s+b.trades,0)}:{}),isOpen:false});
 }
 return {market:series.market,interval:target,bars:out,missing,completeHistory:false};
}
