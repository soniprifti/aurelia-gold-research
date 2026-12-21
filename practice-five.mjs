import {START_CONTINUOUS,runContinuous,continuousStatus} from './practice-continuous.mjs';
import {requestJSON} from './cloud-feed.mjs';
import {parseOHLC,parseTicker} from './market-feed.mjs';
export const STEP=300000, HOLD=6, SLOTS=12, COST=.0025;
const base='https://api.kraken.com/0/public/';
const first={table:'gx_practice_five_1',slots:SLOTS,deadline:Date.parse('2026-12-20T22:00:00Z')};
const extended={table:'gx_practice_five_2',slots:72,deadline:Date.parse('2026-12-21T01:30:00Z'),independent:true};
const startExtended=Date.parse('2026-12-21T00:20:00Z');
const configAt=now=>now>=startExtended?extended:first;
export function nonOverlapping(rows){
 let latest=Infinity;
 return rows.slice().sort((a,b)=>b.slot-a.slot).filter(r=>{
  if(latest-r.slot<HOLD*STEP)return false;
  latest=r.slot;return true;
 }).slice(0,12);
}
const fresh=(n)=>Number.isFinite(n)&&n>0;
function window(map,end,n){
 const xs=Array.from({length:n},(_,i)=>map.get(end-(n-i)*STEP));
 return xs.every(x=>fresh(x?.close))?xs:null;
}
export function step(state,{slot,bars,quote,now,reason,config=first}){
 if(state.lastSlot>=slot)return state;
 const map=new Map(bars.filter(b=>!b.isOpen&&b.time+STEP<=slot).map(b=>[b.time,b]));
 const rows=state.rows.map(p=>{
  if(p.status!=='open'||p.slot+HOLD*STEP>slot)return p;
  const w=window(map,p.slot+HOLD*STEP,HOLD);
  if(!w)return p;
  const exit=w.at(-1).close, move=exit/p.entry-1, gross=move*p.direction, net=gross-COST;
  return {...p,status:'closed',exit,gross,net,lesson:gross<0?'Wrong direction':gross===0?'Flat':net<0?'Costs outweighed the move':'Direction and costs passed'};
 });
 if(slot<state.start+config.slots*STEP){
  const w=window(map,slot,12);
  const entry=quote?.mid;
  if(!w||!fresh(entry)||!Number.isFinite(quote?.localReceivedAt)||now-quote.localReceivedAt>20000||now<quote.localReceivedAt||quote.stale){
   rows.push({slot,status:'skipped',lesson:reason||(w?'Fresh quote unavailable':'Closed candles missing or stale')});
  }else{
   const sign=x=>x>=0?1:-1, close=w.at(-1).close, quick=sign(close-w[8].close);
   const group=quick+':'+sign(close-w[0].close);
   const evidence=[...(state.seed||[]),...rows].filter(p=>p.status==='closed'&&p.group===group&&Number.isFinite(p.gross)&&p.gross!==0&&p.slot+HOLD*STEP<=slot);
   const resolved=config.independent?nonOverlapping(evidence):evidence;
   const up=resolved.filter(p=>p.direction*p.gross>0).length, down=resolved.length-up;
   const direction=resolved.length>=3&&Math.abs(up-down)>=2?(up>down?1:-1):quick;
   rows.push({slot,status:'open',entry,openedAt:now,group,direction,baseline:quick,learned:direction!==quick,up,down});
  }
 }
 return {...state,rows,lastSlot:slot};
}
async function read(db,config){
 try{return await db.prepare('SELECT blob FROM '+config.table+' WHERE id=1').first();}
 catch(e){if(!String(e?.message).includes('no such table'))throw e;return null;}
}
export async function practiceStatus(db,now=Date.now()){
 if(now>=START_CONTINUOUS){
  const [status,one,two]=await Promise.all([continuousStatus(db,now),read(db,first),read(db,extended)]);
  return {...status,previous:[...one?JSON.parse(one.blob).rows:[],...two?JSON.parse(two.blob).rows:[]]};
 }

 const c=configAt(now), row=await read(db,c), previous=c===extended?await read(db,first):null;
 const archive=previous?JSON.parse(previous.blob).rows:[];
 if(!row)return {state:now>=c.deadline?'expired':'starting',realOrders:false,rows:[],plannedSlots:c.slots,previous:archive};
 const s=JSON.parse(row.blob);
 return {state:now>=s.start+(c.slots+HOLD)*STEP?'ended':now>=s.start+c.slots*STEP?'settling':'running',
  realOrders:false,market:'BTC/USD',start:s.start,endsAt:s.start+(c.slots+HOLD)*STEP,lastCheck:s.lastSlot,
  intervalMinutes:5,holdMinutes:30,roundTripCost:COST,plannedSlots:c.slots,rows:s.rows,previous:archive};
}
export async function runPractice(env,{now=Date.now(),clock=Date.now,load}={}){
 if(now>=START_CONTINUOUS)return runContinuous(env,{now,clock,load});
 const db=env.DB,minute=new Date(now).getUTCMinutes(),config=configAt(now),{table,slots,deadline}=config;
 if(!db?.prepare||minute%5!==1||now>=deadline+(slots+HOLD)*STEP)return;
 const slot=Math.floor(now/STEP)*STEP;
 let row=await read(db,config);
 if(!row){
  if(now>=deadline)return;
  const prior=config===extended?await read(db,first):null;
  const seed=prior?JSON.parse(prior.blob).rows.filter(p=>p.status==='closed'):[];
  await db.prepare('CREATE TABLE IF NOT EXISTS '+table+'(id INTEGER PRIMARY KEY CHECK(id=1),blob TEXT NOT NULL)').run();
  await db.prepare('INSERT OR IGNORE INTO '+table+' VALUES(1,?)').bind(JSON.stringify({start:slot,lastSlot:0,rows:[],seed})).run();
  row=await read(db,config);
 }
 const s=JSON.parse(row.blob);
 if(s.lastSlot>=slot||slot>=s.start+(slots+HOLD)*STEP)return;
 let bars=[],quote,reason;
 try{
  if(!load)load=async()=>{
   // Use one venue throughout; never mix prices across feeds.
   const bars=await requestJSON(base+'OHLC?pair=XBTUSD&interval=5');
   let quote=null;
   if(slot<s.start+slots*STEP)try{quote=parseTicker(await requestJSON(base+'Ticker?pair=XBTUSD'),clock());}catch{}
   return {bars:parseOHLC(bars,'5m',clock()).bars,quote};
  };
  ({bars,quote}=await load());
 }catch(e){reason='Market data unavailable';}
 const next=step(s,{slot,bars,quote,now:clock(),reason,config});
 // Compare-and-swap: replays and simultaneous cron runs cannot duplicate entries.
 await db.prepare('UPDATE '+table+' SET blob=? WHERE id=1 AND blob=?').bind(JSON.stringify(next),row.blob).run();
}
