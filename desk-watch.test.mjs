import test from 'node:test';
import assert from 'node:assert/strict';
import {focusSelection,readFocusMarket,scanFocusedMarkets,focusResultCurrent} from './build-public/workspace/desk-watch-analysis.js';
const now=()=>Date.UTC(2026,11,7,22,41);
const steps={'5m':300000,'1h':3600000,'4h':14400000};
const bars=(tf,turn=1)=>{
 const step=steps[tf],edge=Math.floor(now()/step)*step;
 return Array.from({length:65},(_,i)=>({time:edge-(65-i)*step,close:100+turn*i/2,open:100+turn*i/2-.2,low:99.6+turn*i/2,high:100.4+turn*i/2,trades:9,volume:120}));
};
test('personal focus selection uses only starred supported markets and limits the batch',()=>{
 assert.deepEqual(focusSelection(['BTCUSD','BTCUSD','FAKEUSD','XAUUSD','ADAUSD','ETHUSD','SOLUSD','DOTUSD'],['BTCUSD','ADAUSD','ETHUSD','SOLUSD','DOTUSD']),['BTCUSD','ADAUSD','ETHUSD','SOLUSD']);
});
test('market read never promotes a 5m candidate without matching verified 1h and 4h direction',async()=>{
 const candidate=()=>({signal:{side:'BUY'},reason:'Break and traded volume pass.'});
 for(const [mode,expected] of [['both','BUY setup'],['opposite','No setup'],['missing','Unverified']]){
  const hit=[];
  const row=await readFocusMarket('BTCUSD',{now,analyze:candidate,load:async(s,tf)=>{
   hit.push(tf);
   if(mode==='missing'&&tf==='1h')throw Error('feed stale');
   return bars(tf,mode==='opposite'&&tf==='4h'?-1:1);
  }});
  assert.equal(row.state,expected);
  assert.deepEqual(hit,['5m','1h','4h']);
 }
});
test('stale or gapped 5m data blocks signal and non-candidates do not consume higher-timeframe requests',async()=>{
 for(const mode of ['stale','gap','quiet']){
  const hit=[];
  const a=bars('5m');
  if(mode==='stale')a.pop();
  if(mode==='gap')a.splice(45,1);
  const row=await readFocusMarket('BTCUSD',{now,load:async(s,tf)=>{hit.push(tf);return a;},analyze:()=>{
   assert.equal(mode,'quiet');
   return {state:'No confirmed signal',reason:'No break.'};
  }});
  assert.equal(row.state,mode==='quiet'?'No setup':'Unverified');
  assert.deepEqual(hit,['5m']);
  if(mode==='quiet'){
   assert.equal(focusResultCurrent(row,now()),true);
   assert.equal(focusResultCurrent(row,now()+121000),false);
  }
 }
});
test('worker pool caps parallel symbols and drops background-cancelled results',async()=>{
 let active=0,peak=0;
 const result=await scanFocusedMarkets(['BTCUSD','ETHUSD','SOLUSD','ADAUSD','XRPUSD'],{now,load:async(s,tf)=>{
  peak=Math.max(peak,++active);await Promise.resolve();active--;return bars(tf);
 },analyze:()=>({state:'No confirmed signal',reason:'Quiet.'})});
 assert.equal(peak,2);
 assert.equal(result.length,4);
 let foreground=true;
 const cancelled=await scanFocusedMarkets(['BTCUSD','ETHUSD','SOLUSD'],{now,proceed:()=>foreground,load:async(s,tf)=>{foreground=false;return bars(tf);}});
 assert.deepEqual(cancelled,[]);
});
