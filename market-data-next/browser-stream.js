// Browser transport, paired with the workspace's existing REST refresh loop.
import {intervals,marketOK,marketName} from './live-feed.js';
import {STREAM_URL,subscription,parseStream,retryDelay} from './live-protocol.js';
export {overlayLiveBars as overlayMarketRows} from './live-merge.js';
export {retryDelay};
export function ohlcUpdates(message,symbol,timeframe,now=Date.now()){
 if(!marketOK(symbol)||!Object.hasOwn(intervals,timeframe))return [];
 const step=intervals[timeframe]*60000;
 try{
  const m=parseStream(message,[marketName(symbol)],timeframe,now);
  if(m.type!=='update')return [];
  return m.bars.filter(({bar})=>bar.time+step>=now-120000).map(({bar,receivedAt})=>({...bar,receivedAt,verifiedClosed:false}));
 }catch{return [];}
}
export function streamCandles(market,timeframe,{onUpdate,onDisconnect,onConnect,Socket=globalThis.WebSocket,now=Date.now,timers=globalThis}={}){
 if(!marketOK(market)||!Object.hasOwn(intervals,timeframe)||typeof Socket!=='function')return null;
 let socket;try{socket=new Socket(STREAM_URL);}catch{return null;}
 let done=false,lastMessage=now(),watch;
 const finish=(notify)=>{if(done)return;done=true;timers.clearInterval(watch);try{socket.close();}catch{}if(notify)onDisconnect?.();};
 watch=timers.setInterval(()=>{if(now()-lastMessage>=32000)finish(true);},8000);
 socket.addEventListener('open',()=>{
  if(done)return;
  lastMessage=now();const query=subscription([marketName(market)],timeframe);
  query.params.snapshot=false;socket.send(JSON.stringify(query));onConnect?.();
 });
 socket.addEventListener('message',event=>{
  if(done)return;
  try{
   const msg=JSON.parse(event.data);
   if(msg?.method==='subscribe'&&msg.success===false){finish(true);return;}
   if(msg.channel==='status'||msg.channel==='heartbeat'||msg.method==='subscribe'||msg.channel==='ohlc')lastMessage=now();
   const updates=ohlcUpdates(msg,market,timeframe,now());if(updates.length)onUpdate?.(updates);
  }catch{/* malformed payloads cannot refresh the price */}
 });
 socket.addEventListener('close',()=>finish(true));
 socket.addEventListener('error',()=>finish(true));
 return ()=>finish(false);
}
