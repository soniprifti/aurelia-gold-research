import {requestJSON} from './cloud-feed.mjs';
import {parseOHLC,parseTicker} from './market-feed.mjs';
export const STEP=300000, HOLD=6, SLOTS=12, COST=.0025;
const table='gx_practice_five_1', base='https://api.kraken.com/0/public/';
const START_DEADLINE=Date.parse('2026-12-20T22:00:00Z'), STOP_DEADLINE=START_DEADLINE+(SLOTS+HOLD)*STEP;
const fresh=(n)=>Number.isFinite(n)&&n>0;
function window(map,end,n){
 const xs=Array.from({length:n},(_,i)=>map.get(end-(n-i)*STEP));
 return xs.every(x=>fresh(x?.close))?xs:null;
}
export function step(state,{slot,bars,quote,now,reason}){
 if(state.lastSlot>=slot)return state;
 const map=new Map(bars.filter(b=>!b.isOpen&&b.time+STEP<=slot).map(b=>[b.time,b]));
 const rows=state.rows.map(p=>{
  if(p.status!=='open'||p.slot+HOLD*STEP>slot)return p;
  const w=window(map,p.slot+HOLD*STEP,HOLD);
  if(!w)return p;
  const exit=w.at(-1).close, move=exit/p.entry-1, gross=move*p.direction, net=gross-COST;
  return {...p,status:'closed',exit,gross,net,lesson:gross<0?'Wrong direction':gross===0?'Flat':net<0?'Costs outweighed the move':'Direction and costs passed'};
 });
 if(slot<state.start+SLOTS*STEP){
  const w=window(map,slot,12);
  const entry=quote?.mid;
  if(!w||!fresh(entry)||!Number.isFinite(quote?.localReceivedAt)||now-quote.localReceivedAt>20000||now<quote.localReceivedAt||quote.stale){
   rows.push({slot,status:'skipped',lesson:reason||(w?'Fresh quote unavailable':'Closed candles missing or stale')});
  }else{
   const sign=x=>x>=0?1:-1, close=w.at(-1).close, quick=sign(close-w[8].close);
   const group=quick+':'+sign(close-w[0].close);
   const resolved=rows.filter(p=>p.status==='closed'&&p.group===group&&p.gross!==0);
   const up=resolved.filter(p=>p.direction*p.gross>0).length, down=resolved.length-up;
   const direction=resolved.length>=3&&Math.abs(up-down)>=2?(up>down?1:-1):quick;
   rows.push({slot,status:'open',entry,openedAt:now,group,direction,baseline:quick,learned:direction!==quick,up,down});
  }
 }
 return {...state,rows,lastSlot:slot};
}
async function read(db){return db.prepare('SELECT blob FROM '+table+' WHERE id=1').first();}
export async function practiceStatus(db,now=Date.now()){
 let row;
 try{row=await read(db)}catch(e){if(!String(e?.message).includes('no such table'))throw e;}
 if(!row)return {state:now>=START_DEADLINE?'expired':'starting',realOrders:false,rows:[]};
 const s=JSON.parse(row.blob);
 return {state:now>=s.start+(SLOTS+HOLD)*STEP?'ended':now>=s.start+SLOTS*STEP?'settling':'running',
  realOrders:false,market:'BTC/USD',start:s.start,lastCheck:s.lastSlot,intervalMinutes:5,holdMinutes:30,roundTripCost:COST,rows:s.rows};
}
export async function runPractice(env,{now=Date.now(),clock=Date.now,load}={}){
 const db=env.DB,minute=new Date(now).getUTCMinutes();
 if(!db?.prepare||minute%5!==1||now>=STOP_DEADLINE)return;
 const slot=Math.floor(now/STEP)*STEP;
 let row;
 try{row=await read(db)}catch(e){if(!String(e?.message).includes('no such table'))throw e;}
 if(!row){
  if(now>=START_DEADLINE)return;
  await db.prepare('CREATE TABLE IF NOT EXISTS '+table+'(id INTEGER PRIMARY KEY CHECK(id=1),blob TEXT NOT NULL)').run();
  await db.prepare('INSERT OR IGNORE INTO '+table+' VALUES(1,?)').bind(JSON.stringify({start:slot,lastSlot:0,rows:[]})).run();
  row=await read(db);
 }
 const s=JSON.parse(row.blob);
 if(s.lastSlot>=slot||slot>=s.start+(SLOTS+HOLD)*STEP)return;
 let bars=[],quote,reason;
 try{
  if(!load)load=async()=>{
   // Use one venue throughout; never mix prices across feeds.
   const bars=await requestJSON(base+'OHLC?pair=XBTUSD&interval=5');
   let quote=null;
   if(slot<s.start+SLOTS*STEP)try{quote=parseTicker(await requestJSON(base+'Ticker?pair=XBTUSD'),clock());}catch{}
   return {bars:parseOHLC(bars,'5m',clock()).bars,quote};
  };
  ({bars,quote}=await load());
 }catch(e){reason='Market data unavailable';}
 const next=step(s,{slot,bars,quote,now:clock(),reason});
 // Compare-and-swap: replays and simultaneous cron runs cannot duplicate entries.
 await db.prepare('UPDATE '+table+' SET blob=? WHERE id=1 AND blob=?').bind(JSON.stringify(next),row.blob).run();
}
