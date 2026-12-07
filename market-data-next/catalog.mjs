import {marketKey} from './history-core.mjs';
const aliases=new Map([['XBT','BTC'],['XDG','DOGE']]);
const symbolPart=x=>typeof x==='string'&&/^[A-Z0-9]{1,16}$/.test(x);
const available=new Set(['online','post_only','limit_only','reduce_only','cancel_only','maintenance','work_in_progress','delisted']);
export function instrumentSnapshot(payload){
 if(payload?.channel!=='instrument'||payload.type!=='snapshot'||!Array.isArray(payload.data?.pairs)||!Array.isArray(payload.data?.assets))
  throw Error('No verified spot instrument snapshot');
 const assets=new Set(payload.data.assets.map(a=>a?.id).filter(symbolPart)),map=new Map();
 for(const p of payload.data.pairs){
  if(!symbolPart(p?.base)||!symbolPart(p.quote)||p.symbol!==p.base+'/'+p.quote||!assets.has(p.base)||!assets.has(p.quote)||!available.has(p.status))continue;
  const base=aliases.get(p.base)||p.base,quote=aliases.get(p.quote)||p.quote,market=marketKey({venue:'kraken',base,quote,kind:'spot'});
  if(map.has(market))throw Error('Ambiguous spot identity');
  map.set(market,{market,base,quote,venue:'kraken',kind:'spot',instrument:p.symbol,status:p.status,liveEligible:p.status==='online'});
 }
 if(!map.size)throw Error('No supported spot pairs');
 return [...map.values()];
}
// Missing from a fresh snapshot is not the same as a provider-confirmed delist.
export function reconcileCatalog(old,current){
 const m=new Map(current.map(p=>[p.market,p]));
 for(const p of old)if(!m.has(p.market))m.set(p.market,{...p,status:p.status==='delisted'?'delisted':'not_in_snapshot',liveEligible:false});
 return [...m.values()];
}
