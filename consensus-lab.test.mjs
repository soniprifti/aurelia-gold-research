import test from 'node:test';
import assert from 'node:assert/strict';
import {combineTimeframeSignals,INTERVAL_MS} from './gracex-core.mjs';
import {consensusBacktest,aggregate,summary,RULES} from './consensus-lab.mjs';
import {recordTrials} from './trial-ledger.mjs';

const row=(interval,watchSide)=>({interval,status:'ready',watchSide});
test('plain 4/5 drops only the mandatory 1h and 4h confirmation',()=>{
 const analysis={watchSide:'long'},rows=[row('1m','long'),row('5m','long'),row('15m','long'),row('1h','short'),row('4h','long')];
 assert.equal(combineTimeframeSignals(rows,{analysis}).side,'none','current rule: 1h must confirm');
 assert.equal(combineTimeframeSignals(rows,{analysis,...RULES.plain}).side,'long','plain: any 4 of 5');
 const three=[row('1m','short'),row('5m','long'),row('15m','short'),row('1h','long'),row('4h','long')];
 assert.equal(combineTimeframeSignals(three,{analysis,...RULES.plain}).side,'none','plain still needs 4 of 5');
});

function walk(n,step,seed=11){let s=seed,p=100;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;const t0=Date.UTC(2026,0,1);
 return Array.from({length:n},(_,i)=>{const o=p;p=Math.max(1,p*(1+(rnd()-.5)*.004+Math.sin(i/300)*.0008));return {time:t0+i*step,open:o,high:Math.max(o,p)*(1+rnd()*.001),low:Math.min(o,p)*(1-rnd()*.001),close:p,volume:100+rnd()*100};});}
const fold=(bars,k)=>{const out=[];for(let i=0;i+k<=bars.length;i+=k){const g=bars.slice(i,i+k);out.push({time:g[0].time,open:g[0].open,high:Math.max(...g.map(b=>b.high)),low:Math.min(...g.map(b=>b.low)),close:g.at(-1).close,volume:g.reduce((n,b)=>n+b.volume,0)});}return out;};
test('backtest runs both rules causally on the same candles and charges 0.2% on every trade',()=>{
 const m1=walk(60*24*30,INTERVAL_MS['1m']),series={'1m':m1,'5m':fold(m1,5),'15m':fold(m1,15),'1h':fold(m1,60)};
 assert.equal(aggregate(series['1h'],INTERVAL_MS['4h']).length,Math.floor(series['1h'].length/4));
 const paid=consensusBacktest(series),free=consensusBacktest(series,{costPct:0});
 assert.ok(paid.plain.length+paid.current.length>0,'some trades');
 for(const rule of ['current','plain']){
  assert.equal(paid[rule].length,free[rule].length);
  for(const [i,t] of paid[rule].entries()){assert.ok(t.closedAt>t.at&&Number.isFinite(t.r));assert.ok(t.r<free[rule][i].r,'cost lowers every result');}
  const s=summary(paid[rule]);assert.equal(s.trades,paid[rule].length);assert.ok(s.maxDrawdownR>=0);
 }
});

test('trial ledger: every variant is a trial; rerunning the same config replaces it, a new config adds one',()=>{
 let l=recordTrials(null,'consensus',[{key:'consensus|5m|current',config:'cost 0.2%'},{key:'consensus|5m|plain',config:'cost 0.2%'}]);
 assert.equal(l.count,2);
 l=recordTrials(l,'scanner',[{key:'BTCUSD|1h|flow',config:'cost 0%'}]);
 l=recordTrials(l,'scanner',[{key:'BTCUSD|1h|flow',config:'cost 0.2%'}]);
 l=recordTrials(l,'consensus',[{key:'consensus|5m|plain',config:'cost 0.2%',trades:3}]);
 assert.equal(l.count,4);assert.equal(l.trials.find(t=>t.key==='consensus|5m|plain').trades,3);
});
