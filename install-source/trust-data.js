export const LEGACY_PAPER_KEY='gracex.private.paperTrades.v1';
const good=n=>Number.isFinite(n)&&n>0;
const stamp=v=>typeof v==='number'?v:Date.parse(v);
const signature=r=>[r.market,r.side,r.openedAt,r.closedAt,r.entry,r.exit].join('|');
export function olderPaperTrades(storage,current=[]){
 let data;try{data=JSON.parse(storage?.getItem(LEGACY_PAPER_KEY)||'[]');}catch{return [];}
 if(!Array.isArray(data))return [];
 const uniq=new Set(current.flatMap(r=>[r.id,signature(r)]));const result=[];
 for(const p of data.slice(-5000)){
  const side=String(p?.side||'').toLowerCase(),market=p?.symbol,open=stamp(p?.openedAt),close=stamp(p?.closedAt);
  if(p?.status!=='CLOSED'||p.automatic!==false||p.test===true||typeof p.id!=='string'||p.id.length>160||!p.id||!(/^[A-Z0-9]{3,20}$/).test(market||'')||!['long','short'].includes(side)||!good(p.entry)||!good(p.exit)||!good(open)||!good(close)||close<open)continue;
  const row={id:p.id,market,side,status:'closed',entry:p.entry,exit:p.exit,openedAt:open,closedAt:close,archived:true};
  if(Number.isFinite(p.pnlR))row.pnlR=p.pnlR;
  if(Number.isFinite(p.pnlUsd))row.pnlUsd=p.pnlUsd;
  if(good(p.riskAmount))row.paperRiskUsd=p.riskAmount;
  const mark=signature(row);if(uniq.has(p.id)||uniq.has(mark))continue;
  uniq.add(p.id);uniq.add(mark);result.push(row);
 }
 return result.sort((a,b)=>b.closedAt-a.closedAt);
}
export function recordedMarketCheck(row,now=Date.now(),interval='5m'){
 if(!row||!good(row.checked_at))return null;
 const step=(Number.parseInt(interval)||5)*60_000;
 const old=now-row.checked_at>2*step;
 if(row.state!=='ready')return {state:'offline',at:row.checked_at,reason:row.detail||'The market feed could not be verified.',old};
 if(old)return {state:'old',at:row.checked_at,reason:'No current check. Last recorded: '+(row.detail||'No setup recorded.'),old};
 return {state:'quiet',at:row.checked_at,reason:row.detail||'No setup in the last check.',old};
}
