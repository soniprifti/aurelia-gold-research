import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {potentialSetup} from './signal-flow.mjs';

test('watch uses the next breakout level and does not announce far, touched, expired or unaligned setups',()=>{
 const now=Date.now(),bar={time:now-360000,high:103,low:100};
 const market=(mark,side='short',stamp=now)=>potentialSetup({
  analysis:{atr:2,bars:[bar]},consensus:{side},quote:{mid:mark,ask:mark,bid:mark,localReceivedAt:now,quoteAgeSeconds:0},
  model:{stopAtrMultiple:1.5,rewardRisk:2},now:stamp
 });
 const s=market(100.19);
 assert.equal(s?.side,'short');assert.equal(s?.trigger,100);assert.equal(s?.plan.target,94);assert.equal(s?.plan.stop,103);
 assert.equal(market(100.26),null);assert.equal(market(100),null);assert.equal(market(99.99),null);
 assert.equal(market(100.19,'none'),null);assert.equal(market(100.19,'short',bar.time+600000),null);
 assert.equal(market(102.9,'long')?.trigger,103);
});

test('notification worker displays a push and opens the matching detail with or without an app window',async()=>{
 const handlers={},shown=[],opened=[],clients=[];
 const self={registration:{scope:'https://example.test/',showNotification:async(...args)=>shown.push(args)},clients:{matchAll:async()=>clients,openWindow:async u=>opened.push(u)},addEventListener:(name,handler)=>handlers[name]=handler};
 runInNewContext(readFileSync(new URL('./public/gracex-sw.js',import.meta.url),'utf8'),{self,URL});
 const id='gx9-watch-ETHUSD-123-short';let task;
 handlers.push({data:{json:()=>({type:'gracex-signal-v1',title:'Potential SELL',body:'Watch only',tag:id,signalId:id})},waitUntil:p=>task=p});await task;
 assert.equal(shown[0][1].tag,id);
 const notification={data:shown[0][1].data,close(){}};
 handlers.notificationclick({notification,waitUntil:p=>task=p});await task;
 assert.equal(new URL(opened[0]).searchParams.get('signal'),id);
 let received,focused=false;clients.push({url:'https://example.test/index.html#history',postMessage:m=>received=m,focus:async()=>{focused=true}});
 handlers.notificationclick({notification,waitUntil:p=>task=p});await task;
 assert.equal(received.id,id);assert.ok(focused);assert.equal(opened.length,1);
});

test('1m is optional in the timeframe consensus unless it is selected', async () => {
  const { combineTimeframeSignals: c } = await import('./gracex-core.mjs');
  const row = (interval, watchSide = 'long', status = 'ready') => ({ interval, status, watchSide });
  const opts = { mode: 'trend', selectedInterval: '5m', analysis: { watchSide: 'long' }, quoteFresh: true };
  const no1m = row('1m', 'none', 'insufficient');
  assert.equal(c([no1m, row('5m'), row('15m'), row('1h'), row('4h')], opts).side, 'long');
  assert.equal(c([no1m, row('5m'), row('15m', 'short'), row('1h'), row('4h')], opts).side, 'long');
  assert.equal(c([no1m, row('5m'), row('15m'), row('1h'), row('4h', 'short')], opts).side, 'none');
  const blocked = c([row('1m'), row('5m'), row('15m'), row('1h'), row('4h', 'short')], opts);
  assert.deepEqual([blocked.side, blocked.aligned, blocked.total], ['none', 4, 5]);
  assert.equal(c([row('1m', 'short'), row('5m'), row('15m', 'short'), row('1h'), row('4h')], opts).side, 'none');
  assert.equal(c([no1m, row('5m'), row('15m'), row('1h'), row('4h')], { ...opts, selectedInterval: '1m' }).side, 'none');
  assert.equal(c([row('1m'), row('5m'), row('15m'), row('1h')], opts).side, 'none');
});

test('a stop inside the bid/ask spread blocks the signal', async () => {
  const { spreadTooWide } = await import('./gracex-core.mjs');
  // Live 2026-12-08: DKKHUF short, risk 0.0041 vs spread 0.064, stopped at -17R.
  assert.equal(spreadTooWide({ bid: 49.288, ask: 49.352 }, 0.0040870890860618386), true);
  assert.equal(spreadTooWide({ bid: 1.08636, ask: 1.08641 }, 0.00035), false);
  assert.equal(spreadTooWide({ bid: 100, ask: 100.25 }, 1), false);
  assert.equal(spreadTooWide({ bid: 100, ask: 100.26 }, 1), true);
  assert.equal(spreadTooWide({ mid: 100 }, 1), false);
});
