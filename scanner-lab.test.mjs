import test from 'node:test';
import assert from 'node:assert/strict';
import {replay,stats,verdict,compareSettings} from './scanner-lab.mjs';
import {PROOF} from './install-source/scanners/scanner-proof.js';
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

test('robot reads every timeframe with the reference settings and checks structure, ADX/DMI and volume',async()=>{
 const {TIMEFRAME_PROFILES,inspectLatestSetup,spreadTooWide}=await import('./gracex-core.mjs');
 assert.deepEqual([TIMEFRAME_PROFILES['5m'].fast,TIMEFRAME_PROFILES['5m'].slow,TIMEFRAME_PROFILES['5m'].trend,TIMEFRAME_PROFILES['5m'].rsiLength],[9,21,50,9]);
 assert.deepEqual(TIMEFRAME_PROFILES['5m'].macd,[8,17,5]);assert.equal(TIMEFRAME_PROFILES['1h'].trend,200);
 const bars=walk(400).map((b,i)=>({...b,volume:100+i%9})),higher=walk(120,3);
 const s=inspectLatestSetup(bars,higher,undefined,'1h','4h');
 for(const k of ['structure','adx','volume'])assert.ok(s.indicators[k],k);
 assert.match(s.indicators.adx,/^ADX \d/);assert.ok(s.confluence.selected>=6);
 assert.equal(spreadTooWide({bid:100,ask:100.25},1),true,'spread above 20% of risk skips the entry');
});

test('lab charges 0.2% by default, counts every settings comparison as a trial, and the proof records them',()=>{
 const bars=walk(1500),paid=replay(bars,step,'sniper'),fixed=replay(bars,step,'sniper',{costPct:.2});
 assert.equal(paid.netR,fixed.netR,'default cost is 0.2%');
 const ledger=[],runs=compareSettings(bars,step,'flow','TEST|1h|flow',ledger);compareSettings(bars,step,'sniper','TEST|1h|sniper',ledger);
 assert.equal(ledger.length,2);assert.equal(ledger[0][0],'TEST|1h|flow');assert.deepEqual(runs.map(r=>r.variant).sort(),['gracex','pdf']);
 assert.match(PROOF.method,/0\.2% round-trip cost/);
 assert.equal(PROOF.trials.count,Object.keys(PROOF.results).length);assert.equal(PROOF.trials.ledger.length,PROOF.trials.count);
});
