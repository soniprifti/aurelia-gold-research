import {fixedMinutes,bucketEnd} from './candle-clock.mjs';
const result=data=>{
 if(!Array.isArray(data?.error)||data.error.length||!data.result||typeof data.result!=='object')throw Error('Market feed unavailable');
 return data.result;
};
const number=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')?Number(v):NaN;
export function krakenSpotBars(data,interval,now=Date.now()){
 if(!Object.hasOwn(fixedMinutes,interval)||!Number.isFinite(now))throw Error('Invalid interval or clock');
 const found=Object.entries(result(data)).filter(([key])=>key!=='last');
 if(found.length!==1||!Array.isArray(found[0][1])||found[0][1].length<2)throw Error('Missing exchange candle series');
 let lastTime=0;const bars=[];
 for(const raw of found[0][1]){
  if(!Array.isArray(raw)||raw.length<8)throw Error('Invalid exchange candle');
  const [seconds,open,high,low,close,,volume,trades]=raw.map(number),time=seconds*1000;
  if(!Number.isSafeInteger(time)||time<=lastTime||time>now+10000||![open,high,low,close,volume,trades].every(Number.isFinite)||low<=0||low>Math.min(open,close)||high<Math.max(open,close)||volume<0||!Number.isSafeInteger(trades)||trades<0)throw Error('Invalid or unordered exchange candle');
  const digits=Math.max(0,...raw.slice(1,5).map(s=>typeof s==='string'&&s.includes('.')?s.split('.').at(-1).length:0));
  bars.push({time,openTime:new Date(time).toISOString(),open,high,low,close,volume,trades,isOpen:bucketEnd(time,interval)>now,verifiedClosed:bucketEnd(time,interval)<=now,...(digits&&digits<=12?{tick:10**-digits}:{})});
  lastTime=time;
 }
 // The venue documents this entry as uncommitted, even after its nominal end.
 Object.assign(bars.at(-1),{isOpen:true,verifiedClosed:false});
 return {bars};
}
export function krakenFreshChartBars(data,interval,now=Date.now(),limit=240){
 const {bars}=krakenSpotBars(data,interval,now);
 if(now>=bucketEnd(bars.at(-1).time,interval)+120000)throw Error('Latest candle is out of date');
 return bars.slice(-limit);
}
