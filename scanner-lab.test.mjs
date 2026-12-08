import test from 'node:test';
import assert from 'node:assert/strict';
import {replay,stats,verdict} from './scanner-lab.mjs';
import {STRATEGIES,context} from './install-source/scanners/strategies.js';
const step=3600000;
function walk(n,seed=7){let s=seed,p=100;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;return Array.from({length:n},(_,i)=>{const o=p;p=Math.max(1,p*(1+(rnd()-.5)*.03+Math.sin(i/40)*.004));const h=Math.max(o,p)*(1+rnd()*.006),l=Math.min(o,p)*(1-rnd()*.006);return {time:i*step,open:o,high:h,low:l,close:p,volume:100+rnd()*100};});}
test('strategies never look ahead: a signal at candle i uses only candles up to i',()=>{
 const bars=walk(600),x=context(bars);
 for(const [name,f] of Object.entries(STRATEGIES))for(let i=100;i<600;i+=7){
  const full=f(bars,i,x).signal,cut=f(bars.slice(0,i+1)).signal;
  assert.deepEqual(full&&{...full},cut&&{...cut},name+' at '+i);
 }
});
test('replay charges costs, checks the stop first and reports out-of-sample results',()=>{
 const bars=walk(1500);
 for(const name of ['sniper','squeeze','reversal']){
  const free=replay(bars,step,name,{costPct:0}),paid=replay(bars,step,name,{costPct:.2});
  assert.equal(free.trades,paid.trades);
  if(paid.trades)assert.ok(paid.netR<free.netR,name+' costs must reduce results');
  for(const t of paid.list)assert.ok(t.closedAt>=t.at&&Number.isFinite(t.r));
  const v=verdict(paid,bars);assert.equal(typeof v.proven,'boolean');
 }
 // Fewer than 20 trades can never be proven, however good.
 assert.equal(verdict(stats([{at:0,r:3},{at:step*1400,r:3}]),bars).proven,false);
});

test('reference (PDF) settings never look ahead either, and change what the scanners take',async()=>{
 const {preset}=await import('./install-source/scanners/presets.js');
 assert.deepEqual(preset(300000),{mid:21,slow:50,rsi:9,rvol:1.5,pivot:3,stopAtr:1.3});
 assert.equal(preset(3600000).slow,200);
 const bars=walk(600),p=preset(step),x=context(bars,p);
 for(const [name,f] of Object.entries(STRATEGIES))for(let i=100;i<600;i+=11){
  const full=f(bars,i,x).signal,cut=f(bars.slice(0,i+1),i,context(bars.slice(0,i+1),p)).signal;
  assert.deepEqual(full&&{...full},cut&&{...cut},name+' at '+i);
 }
 const own=replay(bars,step,'sniper'),ref=replay(bars,step,'sniper',{p});
 assert.notDeepEqual([own.trades,own.netR],[ref.trades,ref.netR]);
});
