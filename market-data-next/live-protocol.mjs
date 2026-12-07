// GRACEX read-only stream protocol adapter. No network connection or order execution.
import {marketKey,normalizeBar} from './history-core.mjs';
export const STREAM_URL='wss://ws.kraken.com/v2';
const timeframes=Object.freeze({"1m":1,"5m":5,"15m":15,"30m":30,"1h":60,"4h":240,"1d":1440,"1w":10080});
function pairName(value){if(typeof value!=="string"||!/^[A-Z0-9]{1,16}\/[A-Z0-9]{1,16}$/.test(value))throw Error("invalid pair");return value;}
export function subscription(pairs,interval,reqId=1){
 if(!Array.isArray(pairs)||!pairs.length||pairs.length>100||!Object.hasOwn(timeframes,interval)||!Number.isSafeInteger(reqId))throw Error("invalid subscription");
 return {method:"subscribe",params:{channel:"ohlc",symbol:[...new Set(pairs.map(pairName))],interval:timeframes[interval],snapshot:true},req_id:reqId};
}

export function parseStream(message,pairs,interval,now=Date.now()){
 if(!Object.hasOwn(timeframes,interval)||!Array.isArray(pairs))throw Error("invalid stream configuration");
 const m=typeof message==="string"?JSON.parse(message):message;
 if(!m||typeof m!=="object")throw Error("invalid message");
 if(m.method==="subscribe"&&m.success===false)return {type:"rejected",symbol:m.result?.symbol??null};
 if(m.channel==="heartbeat"||m.channel==="status")return {type:"heartbeat",bars:[]};
 if(m.channel!=="ohlc")return {type:"ignore",bars:[]};
 if(!["snapshot","update"].includes(m.type)||!Array.isArray(m.data)||m.data.length>5000)throw Error("invalid stream data");
 const allowed=new Set(pairs.map(pairName));
 return {type:m.type,bars:m.data.map(row=>{
  if(!allowed.has(row?.symbol)||row.interval!==timeframes[interval]||typeof row.interval_begin!=="string")throw Error("unexpected instrument or interval");
  const [base,quote]=row.symbol.split("/");
  return {market:marketKey({venue:"kraken",base,quote}),symbol:row.symbol,interval,bar:normalizeBar({...row,time:Date.parse(row.interval_begin),isOpen:true},interval,now),receivedAt:now,verifiedClosed:false};
 })};
}

export function connectionState({connected=false,lastMessage=null,lastMarketEvent=null,now=Date.now(),timeout=30000}={}){
 if(!connected)return "offline";
 if(!Number.isFinite(lastMessage)||lastMessage>now||now-lastMessage>timeout)return "stale";
 if(!Number.isFinite(lastMarketEvent)||lastMarketEvent>now||now-lastMarketEvent>timeout)return "connected_no_recent_trade";
 return "streaming";
}

export function retryDelay(attempt,random=Math.random){if(!Number.isSafeInteger(attempt)||attempt<0)throw Error("invalid retry");return Math.min(60000,Math.round(1000*2**Math.min(attempt,6)*(0.75+Math.max(0,Math.min(1,random()))*.5)));}
