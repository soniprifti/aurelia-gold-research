import {STREAM_URL,subscription,parseStream,connectionState,retryDelay} from './live-protocol.mjs';
import {overlayLiveBars} from './live-merge.mjs';
// Runs only when explicitly connected by a caller. Verified history is always
// reconciled through REST; quiet markets do not become live on heartbeat alone.
export function connectCandles({pairs,interval,Socket=globalThis.WebSocket,readClosed,onUpdate,onState,now=Date.now,random=Math.random,timers=globalThis,timeout=30000}){
 if(typeof Socket!=='function'||typeof readClosed!=='function')throw Error('transport and reconciliation required');
 const request=subscription(pairs,interval);
 let stopped=false,socket=null,attempt=0,job=null,lastMessage=null,lastMarketEvent=null,lastSync=0,lastState='',epoch=0;
 let cache=new Map();
 const report=s=>{if(s!==lastState){lastState=s;onState?.(s);}};
 const valid=token=>!stopped&&epoch===token;
 async function reconcile(token){
  const previous=cache;lastSync=now();
  const result=await readClosed({pairs:[...request.params.symbol],interval});
  if(!valid(token))return;
  if(!(result instanceof Map))throw Error('invalid history result');
  for(const [market,closed] of result){
   if(!request.params.symbol.includes(market)||!Array.isArray(closed)||closed.some(b=>b.verifiedClosed!==true||b.isOpen))throw Error('unverified REST reconcile');
   const byTime=new Map((previous.get(market)||[]).map(b=>[b.time,b]));
   for(const b of closed)byTime.set(b.time,b);
   previous.set(market,[...byTime.values()].sort((a,b)=>a.time-b.time).slice(-720));
   onUpdate?.(market,previous.get(market));
  }
 }
 const fallback=token=>{void reconcile(token).catch(()=>{if(valid(token))report('reconciliation_pending');});};
 function connect(){
  if(stopped)return;
  const token=++epoch;lastMessage=null;lastMarketEvent=null;let open=false;
  const reconnect=()=>{
   if(!valid(token))return;
   epoch++;report('offline');const old=socket;socket=null;try{old?.close();}catch{}
   job=timers.setTimeout(()=>{job=null;connect();},retryDelay(attempt++,random));
  };
  const age=timers.setInterval(()=>{
   if(!valid(token)){timers.clearInterval(age);return;}
   const state=connectionState({connected:open,lastMessage,lastMarketEvent,now:now(),timeout});
   if(state==='stale'||!open){timers.clearInterval(age);reconnect();return;}
   report(state);
   if(now()-lastSync>=timeout)fallback(token);
  },timeout);
  try{socket=new Socket(STREAM_URL);}catch{timers.clearInterval(age);reconnect();return;}
  const transport=socket;
  transport.addEventListener('open',()=>{if(!valid(token))return;open=true;lastMessage=now();report('connected_no_recent_trade');transport.send(JSON.stringify(request));fallback(token);});
  transport.addEventListener('message',event=>{
   if(!valid(token))return;
   let msg;try{msg=parseStream(event.data,pairs,interval,now());}catch{return;}
   if(msg.type==='rejected'){timers.clearInterval(age);reconnect();return;}
   if(msg.type==='ignore')return;
   lastMessage=now();attempt=0;
   for(const {symbol,bar,receivedAt} of msg.bars){
    // Snapshots can contain older candles, and acknowledgements/heartbeats never
    // refresh the age of the last actual price update.
    if(msg.type!=='update')continue;
    lastMarketEvent=receivedAt;
    const rows=overlayLiveBars(cache.get(symbol)||[],[{...bar,receivedAt}],720);cache.set(symbol,rows);onUpdate?.(symbol,rows);
   }
   report(connectionState({connected:open,lastMessage,lastMarketEvent,now:now(),timeout}));
  });
  const down=()=>{timers.clearInterval(age);reconnect();};
  transport.addEventListener('close',down);transport.addEventListener('error',down);
 }
 connect();
 return ()=>{stopped=true;epoch++;if(job!=null)timers.clearTimeout(job);try{socket?.close();}catch{}};
}
