// GRACEX history foundation; isolated, read-only, no network or execution.
// Time in UTC milliseconds; source identity retained internally; never fabricate gaps.
const intervals=Object.freeze({"1m":60000,"5m":300000,"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000,"12h":43200000,"1d":86400000,"1w":604800000});
export function marketKey({venue,base,quote,kind="spot"}) {
  if(![venue,base,quote,kind].every(v=>typeof v==="string"&&/^[a-zA-Z0-9_-]{1,32}$/.test(v))) throw Error("invalid market identity");
  return [venue.toLowerCase(),kind.toLowerCase(),base.toUpperCase(),quote.toUpperCase()].join(":");
}

export function normalizeBar(row, interval, now=Date.now()) {
  const step=intervals[interval]; if(!step||!row||typeof row!=="object") throw Error("invalid interval or bar");
  const time=Number(row.time), open=Number(row.open), high=Number(row.high), low=Number(row.low), close=Number(row.close), volume=Number(row.volume);
  if([row.time,row.open,row.high,row.low,row.close,row.volume].some(v=>v===null||v===undefined||typeof v==="boolean"||String(v).trim()==="") || ![time,open,high,low,close,volume,now].every(Number.isFinite)||!Number.isSafeInteger(time)||time<=0||time>now+10000||Math.min(open,high,low,close)<=0||high<Math.max(open,close)||low>Math.min(open,close)||volume<0) throw Error("invalid candle");
  return {time,openTime:new Date(time).toISOString(),open,high,low,close,volume,isOpen:row.isOpen===true||time+step>now};
}

export function fromArchiveRow(line, interval, now=Date.now()) {
  if(typeof line!=="string") throw Error("invalid archive record");
  const [time,open,high,low,close,volume,trades,...extra]=line.trim().split(",");
  if(extra.length||trades===undefined||!/^\d+$/.test(trades)) throw Error("invalid archive record");
  return normalizeBar({time:Number(time)*1000,open,high,low,close,volume,isOpen:false},interval,now);
}

export function mergeSeries(existing,incoming,now=Date.now()) {
  if(!existing||!incoming||existing.market!==incoming.market||existing.interval!==incoming.interval||typeof existing.market!=="string"||!intervals[existing.interval]||!Array.isArray(existing.bars)||!Array.isArray(incoming.bars)) throw Error("incompatible series");
  const map=new Map();
  for(const raw of [...existing.bars,...incoming.bars]) {
    const b=normalizeBar(raw,existing.interval,now),old=map.get(b.time);
    if(old&&!old.isOpen&&b.isOpen) continue;
    if(old&&!old.isOpen&&!b.isOpen&&["open","high","low","close","volume"].some(k=>old[k]!==b[k])) throw Error("conflicting closed candle");
    map.set(b.time,b);
  }
  return {market:existing.market,interval:existing.interval,bars:[...map.values()].sort((a,b)=>a.time-b.time)};
}

export function coverage(series,now=Date.now()) {
  const step=intervals[series.interval]; if(!step)throw Error("invalid interval");
  const bars=mergeSeries({market:series.market,interval:series.interval,bars:[]},series,now).bars.filter(b=>!b.isOpen);
  const gaps=[]; for(let i=1;i<bars.length;i++){const distance=bars[i].time-bars[i-1].time;if(distance!==step) gaps.push({after:bars[i-1].time,before:bars[i].time,missing:distance%step===0?Math.max(0,distance/step-1):null});}
  return {first:bars[0]?.time??null,last:bars.at(-1)?.time??null,closed:bars.length,gaps,complete:false};
}
