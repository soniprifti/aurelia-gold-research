import {marketBars,marketQuote} from './cloud-feed.mjs';
import {HOUR,FOUR,trend,watch,phase,contiguous} from './trial-reclaim.mjs';
import {refreshNews,newsGate} from './trial-news.mjs';
export const TRIAL_END=Date.parse('2026-12-21T00:00:00Z');
export const RISK=25;
const marketList=[['BTCUSD','kraken','XBTUSD'],['ETHUSD','kraken','ETHUSD'],['SOLUSD','kraken','SOLUSD']];
const convert=rows=>rows.map(b=>({t:b.time/1000,o:b.open,h:b.high,l:b.low,c:b.close,volume:b.volume}));
const round=n=>Math.round(n*100)/100;
export function researchDecision(a,h,at){
 const end=a.length-1,last=a[end];
 if(!last||last.t+HOUR!==at||!contiguous(a.slice(-18),HOUR)||last.volume===0)return {code:'market_unverified'};
 const direction=t=>trend(h,h.findLastIndex(b=>b.t+FOUR<=t)+1,t);
 const d=direction(at);
 if(!d)return {code:'no_trend'};
 let waiting=null;
 for(let i=end-1;i>=Math.max(15,end-3);i--){
  const s=watch(a,i,direction(a[i].t+HOUR));if(!s||s.d!==d||a[i].volume===0)continue;
  let code='heads-up',when=null;
  for(let j=i+1;j<=end;j++){
   code=phase(a,s,j,direction(a[j].t+HOUR));
   if(code==='confirmed'){when=j;break;}
   if(code==='invalidated'||code==='expired')break;
  }
  if(code==='confirmed'&&when===end)return {code:'confirmed',s,at};
  if(code==='heads-up'&&waiting===null)waiting={code:'heads-up',s,at};
 }
 const lastWatch=watch(a,end,d);
 return waiting||(lastWatch?{code:'heads-up',s:lastWatch,at}:{code:'no_setup'});
}
export function paperOpen(decision,quote,now,symbol){
 if(decision.code!=='confirmed'||!quote||quote.stale||now-decision.at*1000>12*60000||now<decision.at*1000)return null;
 const {s}=decision,{bid,ask,localReceivedAt}=quote;
 const mid=(bid+ask)/2;
 if(![bid,ask,mid,localReceivedAt].every(Number.isFinite)||bid<=0||ask<bid||now-localReceivedAt>15000||now-localReceivedAt<0||(ask-bid)/mid>.0025)return null;
 const entry=s.d>0?ask:bid,risk=s.d*(entry-s.stop);
 if(risk<.5*s.atr||s.d*(entry-s.level)<=0||s.d*(entry-s.trigger)>.75*s.atr)return null;
 return {id:'reclaim-'+symbol+'-'+decision.at,symbol,side:s.d>0?'long':'short',entry,stop:s.stop,target:entry+s.d*2*risk,risk,paperRiskUsd:RISK,openedAt:now,status:'OPEN',sweep:s.t*1000,level:s.level,trigger:s.trigger,confirmation:decision.at*1000,lastBar:Math.floor(now/3600000)*3600};
}
export function handlePaperExit(t,a,now){
 if(t.status!=='OPEN')return t;
 const from=a.filter(b=>b.t>=t.lastBar&&b.t+HOUR<=Math.floor(now/1000));
 if(!from.length)return t;
 if(from[0].t!==t.lastBar||!contiguous(from,HOUR))return {...t,verification:'Candle history gap; no invented exit.'};
 const d=t.side==='long'?1:-1;
 for(const b of from){
  // The entry-hour candle contains trading before the fill. Its high and low cannot price an exit.
  if(b.t*1000<t.openedAt)continue;
  const hit=d>0?b.l<=t.stop:b.h>=t.stop,won=d>0?b.h>=t.target:b.l<=t.target,timeout=(b.t+HOUR)*1000-t.openedAt>=24*3600000;
  const exit=hit?(d>0?Math.min(t.stop,b.o):Math.max(t.stop,b.o)):won?t.target:timeout?b.c:null;
  if(exit!==null){const pnlR=(d*(exit-t.entry)-.001*(t.entry+exit)/2)/t.risk;return {...t,status:'CLOSED',exit,closedAt:(b.t+HOUR)*1000,pnlR,pnlUsd:round(pnlR*RISK),reason:hit?'Modeled stop':won?'Modeled target':'24-hour limit',verification:null};}
 }
 return {...t,lastBar:from.at(-1).t+HOUR,verification:null};
}
const migration='CREATE TABLE IF NOT EXISTS gx12_trial(id INTEGER PRIMARY KEY CHECK(id=1),lease INTEGER NOT NULL DEFAULT 0,blob TEXT NOT NULL)';
const stateOf=(row,now)=>{try{return JSON.parse(row.blob)}catch{return {startedAt:now,scans:{},trades:[],news:null}}};
const safeState=(s,now)=>{
 const gate=newsGate(s.news,now);
 return {kind:'paper-experiment',state:now>=TRIAL_END?'ended':s.paused?'paused':Object.keys(s.scans||{}).length?'running':'starting',startedAt:s.startedAt,endsAt:TRIAL_END,markets:marketList.map(x=>x[0]),scans:Object.values(s.scans||{}),trades:(s.trades||[]).slice(-40).reverse(),news:{gate,calendarAt:s.news?.calendarAt||null,fedAt:s.news?.fedAt||null,lastAttempt:s.news?.checkedAt||null,diagnostics:s.news?.diagnostics||null,upcoming:(s.news?.events||[]).filter(x=>x.at>=now).slice(0,4),headlines:(s.news?.headlines||[]).slice(0,3)},paperRiskUsd:RISK,realOrders:false};
};
export async function trialStatus(db,now=Date.now()){
 try{const row=await db.prepare('SELECT blob FROM gx12_trial WHERE id=1').first();return safeState(row?stateOf(row,now):{startedAt:null},now)}
 catch{return safeState({startedAt:null},now)}
}
export async function runTrial(env,{now=Date.now(),fetcher=(...a)=>fetch(...a),bars=marketBars,quote=marketQuote,news=refreshNews,clock=()=>Date.now()}={}){
 const db=env.DB;if(!db?.prepare)return;
 const minute=new Date(now).getUTCMinutes(),hour=Math.floor(now/3600000)*3600000;
 // Separate from the baseline. One USD market per scheduled slot and no unattended retries.
 if(![2,5,8].includes(minute)&&minute!==11)return;
 await db.prepare(migration).run();
 await db.prepare('INSERT OR IGNORE INTO gx12_trial(id,blob) VALUES(1,?)').bind(JSON.stringify({startedAt:now,scans:{},trades:[],news:null})).run();
 const lease=now+110000;
 const claimed=await db.prepare('UPDATE gx12_trial SET lease=? WHERE id=1 AND lease<=?').bind(lease,now).run();if(claimed.meta?.changes!==1)return;
 const row=await db.prepare('SELECT blob FROM gx12_trial WHERE id=1').first(),s=stateOf(row,now);
 try{
  const selected=marketList[Math.floor(minute/3)];
  const m=selected||marketList.find(item=>s.scans[item[0]]?.hour!==hour||s.scans[item[0]]?.code==='market_unverified');
  if(!m||s.scans[m[0]]?.hour===hour&&s.scans[m[0]].code!=='market_unverified')return;
  const [symbol]=m;
  if(now>=TRIAL_END&&!s.trades.some(t=>t.status==='OPEN'&&t.symbol===symbol))return;
  const key={symbol,checkedAt:now,hour};
  let a,h;
  const newsJob=now<TRIAL_END?news(s.news,now,fetcher).catch(()=>s.news):Promise.resolve(s.news);
  try{[a,h]=await Promise.all([bars(m,'1h',fetcher,now),bars(m,'4h',fetcher,now)]).then(x=>x.map(convert));}
  catch{s.scans[symbol]={...key,code:'market_unverified'};s.news=await newsJob;return;}
  s.news=await newsJob;
  s.trades=s.trades.map(t=>t.symbol===symbol?handlePaperExit(t,a,now):t);
  const d=researchDecision(a,h,hour/1000);
  const start=await db.prepare('SELECT enabled FROM gx8_control WHERE id=1').first().catch(()=>null);
  const net=s.trades.reduce((x,t)=>x+(t.status==='CLOSED'?(t.pnlUsd||0):0),0);
  const opens=s.trades.filter(t=>t.status==='OPEN');
  const gate=newsGate(s.news,now);
  s.paused=!start||start.enabled!==1?'Baseline scanner paused':net<=-150?'Trial loss limit reached':null;
  const levelInfo=d.s?{side:d.s.d>0?'long':'short',level:d.s.level,sweepAt:d.s.t*1000,trigger:d.s.trigger}:null;
  let code=d.code;
  if(now>=TRIAL_END)code='trial_ended';
  else if(s.paused)code='trial_paused';
  else if(d.code==='confirmed'){
   if(d.at*1000<s.startedAt||d.s.t*1000+3600000<s.startedAt)code='before_trial';
   else if(gate.code!=='clear')code=gate.code;
   else if(opens.length>=2||opens.some(t=>t.symbol===symbol)||s.trades.some(t=>t.id==='reclaim-'+symbol+'-'+d.at))code='risk_limit';
   else{
    try{
     const q=await quote(m,fetcher), actual=clock(), p=paperOpen(d,q,actual,symbol);
     if(p&&newsGate(s.news,actual).code==='clear'){s.trades.push({...p,newsVerifiedAt:s.news.checkedAt});code='paper_open';}
     else code='entry_not_available';
    }catch{code='entry_not_available';}
   }
  }
  s.scans[symbol]={...key,code,setup:levelInfo,gate:gate.code};
 }finally{
  await db.prepare('UPDATE gx12_trial SET blob=?,lease=0 WHERE id=1 AND lease=?').bind(JSON.stringify(s),lease).run();
 }
}
