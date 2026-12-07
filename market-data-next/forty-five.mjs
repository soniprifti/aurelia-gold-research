// The provider has no native 45-minute period. Compose its own 15-minute bars,
// never fill a missing component or call an uncommitted component confirmed.
const unit=900000,span=3*unit;
export function fortyFiveBars(source,now=Date.now(),limit=240){
 if(!Array.isArray(source)||!Number.isFinite(now)||!Number.isSafeInteger(limit)||limit<1)throw Error('Invalid 45m inputs');
 const grouped=new Map(),current=Math.floor(now/span)*span;
 for(const bar of source){
  if(!Number.isSafeInteger(bar?.time)||bar.time%unit!==0||bar.time>now)continue;
  const bucket=Math.floor(bar.time/span)*span;
  const g=grouped.get(bucket)||new Map();g.set(bar.time,bar);grouped.set(bucket,g);
 }
 const result=[];
 for(const [time,items] of [...grouped].sort(([a],[b])=>a-b)){
  const bars=[...items.values()].sort((a,b)=>a.time-b.time);
  const verifiedClosed=time+span<=now&&bars.length===3&&bars.every(b=>b.verifiedClosed===true&&!b.isOpen);
  if(!verifiedClosed&&time!==current)continue;
  if(bars.some((b,i)=>b.time!==time+i*unit))continue;
  const maybeTick=bars.findLast(b=>Number.isFinite(b.tick))?.tick;
  result.push({time,openTime:new Date(time).toISOString(),open:bars[0].open,high:Math.max(...bars.map(b=>b.high)),low:Math.min(...bars.map(b=>b.low)),close:bars.at(-1).close,
   volume:bars.reduce((a,b)=>a+b.volume,0),trades:bars.reduce((a,b)=>a+b.trades,0),isOpen:!verifiedClosed,verifiedClosed,...(maybeTick?{tick:maybeTick}:{})});
 }
 if(result.length<2||result.at(-1).time<current-span)throw Error('Recent 45m candles not verified');
 return result.slice(-limit);
}
