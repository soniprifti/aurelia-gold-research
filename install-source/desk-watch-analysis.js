// Private, read-only watchlist context. Not the execution robot.
import {fetchCandles,marketOK} from './live-feed.js';
import {trendWave} from './trendwave.js';
const FIVE=300000,HOUR=3600000;
export const FOCUS_MAX=4;
export const FOCUS_PERIOD=60000;
export function focusSelection(symbols,favorites){
 const valid=new Set((Array.isArray(favorites)?favorites:[]).filter(marketOK));
 return [...new Set((Array.isArray(symbols)?symbols:[]).filter(s=>valid.has(s)))].slice(0,FOCUS_MAX);
}
function closedRun(rows,step,now){
 if(!Number.isFinite(now)||!Array.isArray(rows))return null;
 const closed=rows.filter(r=>r&&r.isOpen!==true&&Number.isSafeInteger(r.time)&&r.time+step<=now).slice(-64);
 if(closed.length<64||closed.at(-1).time+step!==Math.floor(now/step)*step)return null;
 return closed.every((r,i)=>r.time%step===0&&Number.isFinite(r.close)&&r.close>0&&
   r.trades!==0&&(!i||r.time===closed[i-1].time+step))?closed:null;
}
function direction(rows){
 const ema=(bars,n)=>bars.reduce((a,b,i)=>i?a+(b.close-a)*2/(n+1):b.close,0);
 const fast=ema(rows,20),slow=ema(rows,50),past=ema(rows.slice(0,-3),20),p=rows.at(-1).close;
 return p>fast&&fast>slow&&fast>past?'BUY':p<fast&&fast<slow&&fast<past?'SELL':null;
}
export function focusResultCurrent(result,now=Date.now()){
 return Boolean(result&&Number.isFinite(result.checkedAt)&&now>=result.checkedAt&&now-result.checkedAt<2*FOCUS_PERIOD&&
   (!result.closedAt||result.closedAt===Math.floor(now/FIVE)*FIVE));
}
export async function readFocusMarket(symbol,{load=fetchCandles,analyze=trendWave,now=Date.now,proceed=()=>true}={}){
 if(!marketOK(symbol)||!proceed())return null;
 const done=(state,reason,closedAt=null)=>({symbol,state,reason,closedAt,checkedAt:now()});
 try{
  const source=await load(symbol,'5m'),observed=now(),base=closedRun(source,FIVE,observed);
  if(!proceed())return null;
  if(!base)return done('Unverified','The newest 5m close or its preceding candles could not be verified.');
  const closedAt=base.at(-1).time+FIVE,setup=analyze(base,FIVE,Infinity,observed);
  if(!setup.signal)return done(setup.state==='No confirmed signal'?'No setup':'Unverified',setup.reason,closedAt);
  const side=setup.signal.side;
  if(!['BUY','SELL'].includes(side))return done('Unverified','Direction could not be verified.',closedAt);
  const checks=await Promise.allSettled([load(symbol,'1h'),load(symbol,'4h')]);
  if(!proceed())return null;
  const current=now();
  if(closedAt!==Math.floor(current/FIVE)*FIVE)return done('Unverified','A new 5m candle closed during this check. Check the newest candle.',closedAt);
  const higher=checks.map((x,i)=>x.status==='fulfilled'?closedRun(x.value,HOUR*(i?4:1),current):null);
  if(higher.some(x=>!x))return done('Unverified','The 5m setup appeared, but the 1h or 4h closed data could not be verified.',closedAt);
  const against=higher.map(direction).map((vote,i)=>vote!==side?(i?'4h':'1h'):null).filter(Boolean);
  if(against.length)return done('No setup','The '+against.join(' and ')+' trend did not confirm the 5m direction.',closedAt);
  return done(side+' setup',setup.reason+' The 1h and 4h EMA trend both agreed.',closedAt);
 }catch{return proceed()?done('Unverified','Fresh market data was unavailable. Try another check.'):null;}
}
export async function scanFocusedMarkets(symbols,options={}){
 const queue=[...new Set((Array.isArray(symbols)?symbols:[]).filter(marketOK))].slice(0,FOCUS_MAX);
 const result=[];
 await Promise.all(Array.from({length:Math.min(2,queue.length)},async()=>{
  while(queue.length&&(!options.proceed||options.proceed())){
   const row=await readFocusMarket(queue.shift(),options);
   if(row){result.push(row);options.onResult?.(row);}
  }
 }));
 return result;
}
