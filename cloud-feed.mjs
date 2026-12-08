import {parseOHLC,parseTicker,parseForexBars,parseForexQuote,cryptoCatalog,forexCatalog} from './market-feed.mjs';
import {INTERVAL_MS} from './gracex-core.mjs';
export class FeedError extends Error { constructor(code){super(code);this.code=code;} }
export const defaultMarkets=[['BTCUSD','kraken','XBTUSD'],['ETHUSD','kraken','ETHUSD'],['SOLUSD','kraken','SOLUSD'],['XRPUSD','kraken','XRPUSD'],['EURUSD','fx','EURUSD'],['GBPUSD','fx','GBPUSD'],['USDJPY','fx','USDJPY'],['AUDUSD','fx','AUDUSD']];
const hosts=new Set(['api.kraken.com','api.exchange.coinbase.com','biquote.io','api.biquote.io']);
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
// Coinbase backup for Kraken crypto. Coinbase has no 4h granularity: 4h is built from 1h.
const QUOTES=['USDT','USDC','USD','EUR','GBP','BTC','ETH'];
export function coinbaseProduct(symbol){const q=QUOTES.find(q=>symbol.endsWith(q)&&symbol.length>q.length);return q?symbol.slice(0,-q.length)+'-'+q:null}
const CB_SECONDS={'1m':60,'5m':300,'15m':900,'1h':3600,'1d':86400};
async function coinbaseCandles(product,seconds,fetcher,end){
 const u=new URL('https://api.exchange.coinbase.com/products/'+encodeURIComponent(product)+'/candles');u.searchParams.set('granularity',String(seconds));
 if(end){u.searchParams.set('end',new Date(end).toISOString());u.searchParams.set('start',new Date(end-300*seconds*1000).toISOString())}
 const rows=await requestJSON(u,fetcher);if(!Array.isArray(rows))throw new FeedError('invalid_candles');
 return rows.map(r=>{const [t,l,h,o,c,v]=r.map(Number);if(![t,l,h,o,c,v].every(Number.isFinite)||!(l>0)||h<Math.max(o,c)||l>Math.min(o,c))throw new FeedError('invalid_candles');return {time:t*1000,open:o,high:h,low:l,close:c,volume:v}});
}
export async function coinbaseBars(symbol,interval,fetcher,now=Date.now()){
 const product=coinbaseProduct(symbol),step=INTERVAL_MS[interval];if(!product||!step)throw new FeedError('no_backup_feed');
 let raw;
 if(interval==='4h'){const hour=3600000,edge=Math.floor(now/hour)*hour;const parts=await Promise.all([coinbaseCandles(product,3600,fetcher,edge),coinbaseCandles(product,3600,fetcher,edge-300*hour)]);
  const buckets=new Map();for(const b of parts.flat()){const t=Math.floor(b.time/step)*step,x=buckets.get(t)||{time:t,parts:new Map()};x.parts.set(b.time,b);buckets.set(t,x)}
  // Only complete 4h buckets (all four 1h candles present).
  raw=[...buckets.values()].filter(x=>x.parts.size===4).map(x=>{const h=[...x.parts.values()].sort((a,b)=>a.time-b.time);return {time:x.time,open:h[0].open,high:Math.max(...h.map(b=>b.high)),low:Math.min(...h.map(b=>b.low)),close:h[3].close,volume:h.reduce((n,b)=>n+b.volume,0)}});
 }else raw=await coinbaseCandles(product,CB_SECONDS[interval],fetcher);
 const map=new Map(raw.map(b=>[b.time,b]));
 return [...map.values()].sort((a,b)=>a.time-b.time).map(b=>({...b,openTime:new Date(b.time).toISOString(),isOpen:b.time+step>now})).filter(b=>!b.isOpen&&b.time+step<=now).slice(-120);
}
export async function marketBars(m,interval,fetcher,now=Date.now()){
 if(m[1]==='kraken'){try{return await primaryBars(m,interval,fetcher,now)}catch(e){try{return await coinbaseBars(m[0],interval,fetcher,now)}catch{throw e}}}
 return primaryBars(m,interval,fetcher,now);
}
async function primaryBars(m,interval,fetcher,now=Date.now()){
 const [symbol,venue,pair]=m;const step=INTERVAL_MS[interval];
 const url=venue==='kraken'?new URL('https://api.kraken.com/0/public/OHLC'):new URL('https://biquote.io/api/'+encodeURIComponent(pair)+'/ohlc');
 if(venue==='kraken'){
  // Use the stable, documented OHLC request. The scanner's moving "since"
  // request began returning repeated HTTP 526s in production.
  url.searchParams.set('pair',pair);url.searchParams.set('interval',String(step/60000));
 }else{url.searchParams.set('interval',interval);url.searchParams.set('limit','120')}
 const data=await requestJSON(url,fetcher);
 try{
  const {bars}=venue==='kraken'?parseOHLC(data,interval,now):parseForexBars(data,symbol,interval,now);
  return bars.filter(b=>!b.isOpen&&b.time+step<=now).slice(-120);
 }catch{throw new FeedError('invalid_candles')}

}
export async function marketQuote(m,fetcher){
 if(m[1]!=='kraken')return primaryQuote(m,fetcher);
 try{return await primaryQuote(m,fetcher)}catch(e){
  const product=coinbaseProduct(m[0]);if(!product)throw e;
  try{const d=await requestJSON('https://api.exchange.coinbase.com/products/'+encodeURIComponent(product)+'/ticker',fetcher);const bid=Number(d?.bid),ask=Number(d?.ask);
   if(!(bid>0)||!(ask>=bid))throw 0;return {bid,ask,mid:(bid+ask)/2,last:Number(d.price)||(bid+ask)/2,quoteAgeSeconds:0,localReceivedAt:Date.now(),marketState:'open',stale:false,source:'Coinbase spot · backup'}}catch{throw e}
 }
}
async function primaryQuote(m,fetcher){const [symbol,venue,pair]=m;const u=venue==='kraken'?new URL('https://api.kraken.com/0/public/Ticker'):new URL('https://biquote.io/api/latest');u.searchParams.set(venue==='kraken'?'pair':'symbols',pair);const d=await requestJSON(u,fetcher);try{if(venue==='kraken')return parseTicker(d);const row=d[symbol];const quote=parseForexQuote({...row,time:row?.timestamp},symbol);if(row?.stale===true||row?.marketState==='closed')return {...quote,stale:true,marketState:'closed'};return quote}catch{throw new FeedError('invalid_quote')}}
// Liquid universe: thin coins and exotic FX crosses gave wide spreads and a 12-hour rotation.
// 30 keeps each coin's re-check near the 5m signal life at one scan per minute.
export const CRYPTO_LIMIT=30;
export const FX_MAJORS=new Set(['USD','EUR','GBP','JPY','CHF','CAD','AUD','NZD']);
const USD_PER={USD:1,USDT:1,USDC:1,EUR:1.1,GBP:1.3}; // ranking only
const STABLE=new Set(['USDT','USDC','USDG','DAI','PYUSD','FDUSD','TUSD','USDS','USDE','USDD','RLUSD','USD1','USDQ','USDR','EURC','EURT','EURQ','EURR','EUROP','AUDD']);
// Pegged coins never trend; also catch unknown USD pegs by price and 24h range.
export function isStable(base,row,quote){if(STABLE.has(base))return true;const p=Number(row?.p?.[1]),h=Number(row?.h?.[1]),l=Number(row?.l?.[1]);return ['USD','USDT','USDC'].includes(quote)&&Math.abs(p-1)<0.02&&p>0&&(h-l)/p<0.01}
export function usdVolume(row,quote){const v=Number(row?.v?.[1]),p=Number(row?.p?.[1]),k=USD_PER[quote];return k&&v>0&&p>0?v*p*k:0}
export async function discoverMarkets(fetcher){
 const result=await Promise.allSettled([requestJSON('https://api.kraken.com/0/public/AssetPairs',fetcher),requestJSON('https://biquote.io/api/symbols?type=Forex&quotedWithinDays=7',fetcher),requestJSON('https://api.kraken.com/0/public/Ticker',fetcher)]);
 const markets=[];let cryptoOK=false,fxOK=false;
 if(result[0].status==='fulfilled'&&result[2].status==='fulfilled')try{
  const rows=cryptoCatalog(result[0].value),ticker=result[2].value?.result||{};const byCoin=new Map();
  for(const r of rows){const [base,quote]=r.description.split('/');const rank=['USD','USDT','USDC','EUR','GBP','BTC','ETH'].indexOf(quote);if(rank<0)continue;const old=byCoin.get(base);if(!old||rank<old.rank)byCoin.set(base,{rank,r,volume:isStable(base,ticker[r.pair],quote)?0:usdVolume(ticker[r.pair],quote)});}
  const liquid=[...byCoin.values()].filter(x=>x.volume>0).sort((a,b)=>b.volume-a.volume||a.r.name.localeCompare(b.r.name)).slice(0,CRYPTO_LIMIT);
  for(const {r} of liquid)markets.push([r.name,'kraken',r.pair]);cryptoOK=markets.length>0}catch{}
 if(result[1].status==='fulfilled')try{for(const r of forexCatalog(result[1].value))if(FX_MAJORS.has(r.name.slice(0,3))&&FX_MAJORS.has(r.name.slice(3))&&r.name.includes('USD'))markets.push([r.name,'fx',r.pair]);fxOK=markets.some(m=>m[1]==='fx')}catch{}
 return {markets,cryptoOK,fxOK};
}
