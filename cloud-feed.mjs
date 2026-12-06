import {parseOHLC,parseTicker,parseForexBars,parseForexQuote,cryptoCatalog,forexCatalog} from './market-feed.mjs';
import {INTERVAL_MS} from './gracex-core.mjs';
export class FeedError extends Error { constructor(code){super(code);this.code=code;} }
export const defaultMarkets=[['BTCUSD','kraken','XBTUSD'],['ETHUSD','kraken','ETHUSD'],['SOLUSD','kraken','SOLUSD'],['XRPUSD','kraken','XRPUSD'],['EURUSD','fx','EURUSD'],['GBPUSD','fx','GBPUSD'],['USDJPY','fx','USDJPY'],['AUDUSD','fx','AUDUSD']];
const hosts=new Set(['api.kraken.com','biquote.io','api.biquote.io']);
export async function requestJSON(url,fetcher=(...a)=>fetch(...a)){
 let u=new URL(url);const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);
 try{for(let i=0;i<3;i++){
  if(u.protocol!=='https:'||!hosts.has(u.hostname)||u.username||u.password||u.port)throw new FeedError('redirect_blocked');
  let r;try{r=await fetcher(u.href,{redirect:'manual',signal:controller.signal,headers:{Accept:'application/json'}})}catch{throw new FeedError(controller.signal.aborted?'timeout':'network_error')}
  if(r.status>=300&&r.status<400){const next=r.headers.get('location');if(!next)throw new FeedError('redirect_missing');u=new URL(next,u);continue}
  if(!r.ok)throw new FeedError('http_'+r.status);
  try{return await r.json()}catch{throw new FeedError('invalid_json')}
 }throw new FeedError('redirect_limit');}finally{clearTimeout(timer)}
}
export async function marketBars(m,interval,fetcher,now=Date.now()){
 const [symbol,venue,pair]=m;const step=INTERVAL_MS[interval];
 const url=venue==='kraken'?new URL('https://api.kraken.com/0/public/OHLC'):new URL('https://biquote.io/api/'+encodeURIComponent(pair)+'/ohlc');
 if(venue==='kraken'){
  url.searchParams.set('pair',pair);url.searchParams.set('interval',String(step/60000));
  // The strategy only sees the latest 120 closed candles. Ask for a slightly wider
  // window to cover the current candle and Kraken's exclusive cursor.
  const since=Math.floor((now-124*step)/1000);
  if(Number.isFinite(since)&&since>0)url.searchParams.set('since',String(since));
 }else{url.searchParams.set('interval',interval);url.searchParams.set('limit','120')}
 const decode=data=>{
  try{
   const {bars}=venue==='kraken'?parseOHLC(data,interval,Date.now()):parseForexBars(data,symbol,interval,Date.now());
   return bars.filter(b=>!b.isOpen&&b.time+step<=now).slice(-120);
  }catch{throw new FeedError('invalid_candles')}
 };
 const data=await requestJSON(url,fetcher);
 if(!url.searchParams.has('since'))return decode(data);
 const rows=Array.isArray(data?.error)&&data.error.length===0&&data.result&&Object.entries(data.result).filter(([key])=>key!=='last');
 // A sparse pair can have older candles outside the window. Only in that case
 // recover with the old unbounded request; never retry a bad HTTP or API response.
 if(Array.isArray(rows)&&rows.length===1&&Array.isArray(rows[0][1])){
  if(rows[0][1].length>=121){
   const bars=decode(data);
   if(bars.length===120)return bars;
  }
  url.searchParams.delete('since');
  return decode(await requestJSON(url,fetcher));
 }
 return decode(data);
}
export async function marketQuote(m,fetcher){const [symbol,venue,pair]=m;const u=venue==='kraken'?new URL('https://api.kraken.com/0/public/Ticker'):new URL('https://biquote.io/api/latest');u.searchParams.set(venue==='kraken'?'pair':'symbols',pair);const d=await requestJSON(u,fetcher);try{if(venue==='kraken')return parseTicker(d);const row=d[symbol];const quote=parseForexQuote({...row,time:row?.timestamp},symbol);if(row?.stale===true||row?.marketState==='closed')return {...quote,stale:true,marketState:'closed'};return quote}catch{throw new FeedError('invalid_quote')}}
export async function discoverMarkets(fetcher){
 const result=await Promise.allSettled([requestJSON('https://api.kraken.com/0/public/AssetPairs',fetcher),requestJSON('https://biquote.io/api/symbols?type=Forex&quotedWithinDays=7',fetcher)]);
 const markets=[];let cryptoOK=false,fxOK=false;
 if(result[0].status==='fulfilled')try{const rows=cryptoCatalog(result[0].value);const byCoin=new Map();for(const r of rows){const [base,quote]=r.description.split('/');const rank=['USD','USDT','USDC','EUR','GBP','BTC','ETH'].indexOf(quote);if(rank<0)continue;const old=byCoin.get(base);if(!old||rank<old.rank)byCoin.set(base,{rank,r});}for(const {r} of byCoin.values())markets.push([r.name,'kraken',r.pair]);cryptoOK=markets.length>0}catch{}
 if(result[1].status==='fulfilled')try{for(const r of forexCatalog(result[1].value))markets.push([r.name,'fx',r.pair]);fxOK=markets.some(m=>m[1]==='fx')}catch{}
 return {markets,cryptoOK,fxOK};
}
