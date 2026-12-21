import {requestJSON} from './cloud-feed.mjs';
import {parseOHLC,parseTicker} from './market-feed.mjs';
export const START_CONTINUOUS=Date.parse('2026-12-21T17:30:00Z'),STEP=300000,FEE=.001;
const base='https://api.kraken.com/0/public/',table='gx_practice_continuous_1';
const valid=n=>Number.isFinite(n)&&n>0, round=n=>Math.round(n*1e8)/1e8;
const EMPTY={scored:0,skipped:0,unscored:0,wins:0,losses:0,flat:0,adapted:0,net:0,baseline:0};
const good=(q,now)=>q&&valid(q.bid)&&valid(q.ask)&&q.ask>=q.bid&&q.stale===false&&q.marketState==='open'&&Number.isFinite(q.localReceivedAt)&&now>=q.localReceivedAt&&now-q.localReceivedAt<=20000;
export function continuousStep(rows,{slot,bars,quote,now}){
 const last=rows[0];if(last?.slot>=slot)return null;
 const ok=good(quote,now),totals={...EMPTY,...last?.totals};
 let result=null;
 if(last?.sample?.status==='open'){
  const x=last.sample;
  if(!ok||slot!==last.slot+STEP){
   result={...x,status:'unscored',lesson:'Missed a verified exit quote'};totals.unscored++;
  }else{
   const rawLong=quote.bid/x.ask-1,rawShort=1-quote.ask/x.bid;
   const long=rawLong-FEE*(1+quote.bid/x.ask),short=rawShort-FEE*(1+quote.ask/x.bid);
   const gross=x.direction===1?rawLong:rawShort,net=x.direction===1?long:short,baselineNet=x.baseline===1?long:short;
   const mid=(quote.bid+quote.ask)/2, entryMid=(x.bid+x.ask)/2;
   result={...x,status:'closed',closedAt:now,exit:x.direction===1?quote.bid:quote.ask,gross,net,baselineNet,long,short,
    lesson:net>0?'Positive after spread and fees':(mid-entryMid)*x.direction<0?'Wrong direction':'Spread or fees outweighed the move'};
   totals.scored++;totals[net>0?'wins':net<0?'losses':'flat']++;if(x.learned)totals.adapted++;
   totals.net=round(totals.net+net);totals.baseline=round(totals.baseline+baselineNet);
  }
 }
 const map=new Map((Array.isArray(bars)?bars:[]).filter(b=>!b.isOpen&&valid(b.close)&&b.time+STEP<=slot).map(b=>[b.time,b.close]));
 const closes=Array.from({length:12},(_,i)=>map.get(slot-(12-i)*STEP));
 let sample;
 if(!ok||!closes.every(valid)){sample={slot,status:'skipped',lesson:ok?'Verified closed candles incomplete':'Verified quote unavailable'};totals.skipped++}
 else{
  const sign=x=>x>=0?1:-1,close=closes.at(-1),baseline=sign(close-closes[8]),group=baseline+':'+sign(close-closes[0]);
  const training=[result,...rows.map(r=>r.result)].filter(r=>r?.status==='closed'&&r.group===group&&r.closedAt<=now&&[r.long,r.short].every(Number.isFinite)).slice(0,24);
  const avgLong=training.length?training.reduce((s,r)=>s+r.long,0)/training.length:null,avgShort=training.length?training.reduce((s,r)=>s+r.short,0)/training.length:null;
  const direction=training.length>=8&&Math.max(avgLong,avgShort)>0&&Math.abs(avgLong-avgShort)>=.0002?(avgLong>avgShort?1:-1):baseline;
  sample={slot,status:'open',openedAt:now,entry:direction===1?quote.ask:quote.bid,bid:quote.bid,ask:quote.ask,group,direction,baseline,learned:direction!==baseline,samples:training.length};
 }
 return {slot,sample,result,totals};
}
async function recent(db,limit=60){
 try{return (await db.prepare('SELECT data FROM '+table+' ORDER BY slot DESC LIMIT ?').bind(limit).all()).results.map(r=>JSON.parse(r.data));}
 catch(e){if(!String(e?.message).includes('no such table'))throw e;return null;}
}
export async function runContinuous(env,{now=Date.now(),clock=Date.now,load}={}){
 if(now<START_CONTINUOUS||new Date(now).getUTCMinutes()%5!==1||!env.DB?.prepare)return;
 const db=env.DB,slot=Math.floor(now/STEP)*STEP;
 let rows=await recent(db);
 if(rows===null){
  await db.prepare('CREATE TABLE IF NOT EXISTS '+table+'(slot INTEGER PRIMARY KEY,data TEXT NOT NULL)').run();rows=await recent(db)??[];
 }
 if(rows[0]?.slot>=slot)return;
 const fetchMarket=load|| (async()=>{
  const [bar,book]=await Promise.allSettled([requestJSON(base+'OHLC?pair=XBTUSD&interval=5'),requestJSON(base+'Ticker?pair=XBTUSD')]);
  return {bars:bar.status==='fulfilled'?parseOHLC(bar.value,'5m',clock()).bars:[],quote:book.status==='fulfilled'?parseTicker(book.value,clock()):null};
 });
 let data;
 try{data=await fetchMarket()}catch{data={bars:[],quote:null}}
 const current=clock();if(Math.floor(current/STEP)*STEP!==slot)return;
 const next=continuousStep(rows,{...data,slot,now:current});if(!next)return;
 await db.prepare('INSERT OR IGNORE INTO '+table+'(slot,data) VALUES(?,?)').bind(slot,JSON.stringify(next)).run();
}
export async function continuousStatus(db,now=Date.now()){
 const rows=await recent(db,37)??[], latest=rows[0], map=new Map();
 for(const r of [...rows].reverse()){map.set(r.slot,r.sample);if(r.result)map.set(r.result.slot,r.result)}
 const visible=[...map.values()].sort((a,b)=>a.slot-b.slot).slice(-36);
 return {continuous:true,state:!latest?'starting':now-latest.slot>2*STEP?'delayed':'running',realOrders:false,market:'BTC/USD',
  lastCheck:latest?.slot??null,intervalMinutes:5,holdMinutes:5,feeEachSide:FEE,totals:latest?.totals??EMPTY,rows:visible};
}
