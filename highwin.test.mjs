import test from 'node:test';
import assert from 'node:assert/strict';
import {HIGHWIN,STEP,highwinSignal,highwinPlan,highwinStep,highwinCanOpen,closedAt,ema,adx,btcRegime} from './install-source/scanners/highwin.js';

// Deterministic trending walk on 5m, folded into 15m, 1h and 4h.
function market(seed,n=12*24*90,drift=.00025){
 let s=seed,p=100;const rnd=()=>(s=(s*16807)%2147483647)/2147483647,t0=Date.UTC(2026,0,1);
 const m5=Array.from({length:n},(_,i)=>{const o=p;p=Math.max(.01,p*(1+(rnd()-.5)*.006+drift*Math.sin(i/2000)));return {time:t0+i*STEP['5m'],open:o,high:Math.max(o,p)*(1+rnd()*.002),low:Math.min(o,p)*(1-rnd()*.002),close:p,volume:50+rnd()*100*(i%9===0?4:1)};});
 const fold=k=>{const out=[];for(let i=0;i+k<=m5.length;i+=k){const g=m5.slice(i,i+k);out.push({time:g[0].time,open:g[0].open,high:Math.max(...g.map(b=>b.high)),low:Math.min(...g.map(b=>b.low)),close:g.at(-1).close,volume:g.reduce((a,b)=>a+b.volume,0)});}return out;};
 return {'5m':m5,'15m':fold(3),'1h':fold(12),'4h':fold(48)};
}
const coin=market(7),btc=market(11)['4h'];
const closes=coin['15m'].map(b=>b.time+STEP['15m']).filter((T,i)=>i>=1000&&i%3===0);

test('no look-ahead: candles at or after T never change the decision',()=>{
 let signals=0;
 for(const T of closes.slice(0,700)){
  const full=highwinSignal({frames:coin,btc4h:btc,T});
  const cut=Object.fromEntries(Object.entries(coin).map(([k,v])=>[k,v.filter(b=>b.time+STEP[k]<=T)]));
  // Wildly wrong future candles: if anything reads them the result changes.
  const poisoned=Object.fromEntries(Object.entries(coin).map(([k,v])=>[k,v.map(b=>b.time+STEP[k]>T?{...b,high:b.high*9,low:b.low/9,close:b.close*5,volume:1e12}:b)]));
  assert.deepEqual(highwinSignal({frames:cut,btc4h:btc.filter(b=>b.time+STEP['4h']<=T),T}),full);
  assert.deepEqual(highwinSignal({frames:poisoned,btc4h:btc,T}),full);
  if(full.side!=='none')signals++;
 }
 assert.ok(signals>0,'the walk produces some HighWin signals');
});

test('every signal meets the written rules',()=>{
 let n=0;
 for(const T of closes){
  const s=highwinSignal({frames:coin,btc4h:btc,T});if(s.side==='none')continue;n++;
  const k=s.side==='long'?1:-1,[lo,hi]=k>0?HIGHWIN.rsiLong:HIGHWIN.rsiShort;
  assert.equal(s.checks.dirs['1h'],s.side);assert.equal(s.checks.dirs['4h'],s.side);assert.ok(s.checks.agree>=4);
  assert.equal(btcRegime(closedAt(btc,STEP['4h'],T)),s.side);assert.ok(s.checks.adx>20);
  assert.ok(s.checks.rsi>=lo&&s.checks.rsi<=hi);assert.ok(s.checks.volume>1);
  assert.ok(k*(s.close-s.ema21)>0);assert.ok(k*(s.extreme-s.stop)>0);
  assert.ok(Math.abs(k*(s.extreme-s.stop)-1.5*s.atr)<1e-9);assert.equal(s.at+STEP['15m'],T);
 }
 assert.ok(n>0);
});

test('plan: fill at the next open, +1R and +2.5R targets; skips wide stops and wide spreads',()=>{
 const sig={side:'long',stop:95,atr:2};
 const {plan}=highwinPlan(sig,100);assert.deepEqual([plan.risk,plan.tp1,plan.tp2],[5,105,112.5]);
 assert.equal(highwinPlan(sig,102).plan,null,'7 = 3.5 ATR');assert.match(highwinPlan(sig,102).reason,/wider than 3 ATR/);
 assert.match(highwinPlan(sig,100,{bid:99.7,ask:100.3}).reason,/Spread/);assert.ok(highwinPlan(sig,100,{bid:99.8,ask:100.2}).plan);
 assert.equal(highwinPlan({side:'short',stop:105,atr:2},100).plan.tp2,87.5);
});

const bar=(o,h,l,c,i=0)=>({time:i*STEP['15m'],open:o,high:h,low:l,close:c});
const trade={side:'long',entry:100,stop:95,risk:5,tp1:105,tp2:112.5};
const cost=.2/100*100/5;
test('management: stop first, half at +1R then breakeven, +2.5R target, EMA21 exit, time stop, cost on every result',()=>{
 let t=highwinStep(trade,bar(100,106,94,101),90);assert.equal(t.exitReason,'Stop loss');assert.equal(t.pnlR,-1-cost);assert.equal(t.win,false);
 t=highwinStep(trade,bar(100,106,99,105.5),90);assert.equal(t.half,true);assert.equal(t.stop,100);assert.equal(t.status,undefined);
 const target=highwinStep(t,bar(105.5,113,104,112),90);assert.equal(target.exitReason,'Target +2.5R');assert.ok(Math.abs(target.pnlR-(.5+1.25-cost))<1e-12);
 const be=highwinStep(t,bar(105.5,106,99.5,100.5),90);assert.equal(be.exitReason,'Breakeven stop');assert.ok(Math.abs(be.pnlR-(.5-cost))<1e-12);assert.equal(be.win,true,'partial then breakeven counts as a win');
 const ema=highwinStep(trade,bar(100,103,98,99),99.5);assert.equal(ema.exitReason,'Closed back through EMA21');
 let x=trade;for(let i=0;i<12&&!x.status;i++)x=highwinStep(x,bar(100,101,99.5,100.2,i),99);
 assert.equal(x.exitReason,'Time stop');assert.equal(x.bars,12);
 let y=trade;for(let i=0;i<14&&!y.status;i++)y=highwinStep(y,bar(100,i===0?102.6:101,99.5,100.2,i),99);
 assert.equal(y.status,undefined,'reached +0.5R, so no time stop');
 const gap=highwinStep(trade,bar(93,94,90,91),80);assert.equal(gap.exit,93,'gap through the stop fills at the open');
 const free=highwinStep(trade,bar(100,106,94,101),90,0);assert.equal(free.pnlR,-1);assert.equal(highwinStep(trade,bar(100,106,94,101),90,.4).pnlR,-1-2*cost);
});

test('limits: 4 open, 2 per direction, one per coin, 6-candle cooldown after a loss, -3R daily stop',()=>{
 const T=Date.UTC(2026,5,1,12),o=(symbol,side)=>({symbol,side});
 assert.equal(highwinCanOpen({open:[o('A','long'),o('B','short'),o('C','short'),o('D','long')],symbol:'E',side:'long',T}).ok,false);
 assert.match(highwinCanOpen({open:[o('A','long'),o('B','long')],symbol:'E',side:'long',T}).reason,/2 longs/);
 assert.equal(highwinCanOpen({open:[o('A','long'),o('B','long')],symbol:'E',side:'short',T}).ok,true);
 assert.match(highwinCanOpen({open:[o('E','short')],symbol:'E',side:'long',T}).reason,/already open/);
 const loss={symbol:'E',pnlR:-1,closedAt:T-5*STEP['15m']};
 assert.match(highwinCanOpen({closed:[loss],symbol:'E',side:'long',T}).reason,/Cooldown/);
 assert.equal(highwinCanOpen({closed:[{...loss,closedAt:T-6*STEP['15m']}],symbol:'E',side:'long',T}).ok,true);
 const day=[1,2,3].map(i=>({symbol:'X'+i,pnlR:-1.01,closedAt:T-i*36e5}));
 assert.match(highwinCanOpen({closed:day,symbol:'E',side:'long',T}).reason,/Daily stop/);
 assert.equal(highwinCanOpen({closed:day.map(t=>({...t,closedAt:t.closedAt-864e5})),symbol:'E',side:'long',T}).ok,true,'yesterday does not count');
});

test('indicators are causal and standard',()=>{
 const v=[1,2,3,4,5,6,7,8,9,10];assert.deepEqual(ema(v,3).slice(0,3).map(Number.isNaN),[true,true,false]);assert.equal(ema(v,3)[2],2);
 const a=adx(coin['4h'].slice(0,200)),b=adx(coin['4h'].slice(0,150));for(let i=0;i<150;i++)assert.ok(Object.is(a[i],b[i]));
});

test('backtest lab: 4h from 1h, portfolio replay, walk-forward split and the pass gate',async()=>{
 const {fourHour,coinSignals,portfolio,metrics,walkForward,gate}=await import('./highwin-lab.mjs');
 const h4=fourHour(coin['1h']),near=x=>({...x,volume:Math.round(x.volume*1e6)});assert.deepEqual(h4.slice(0,40).map(near),coin['4h'].slice(0,40).map(near));
 const frames={...coin,'4h':h4},sig=coinSignals('AUSD',frames,btc);assert.ok(sig.length>0);
 const run=portfolio([{symbol:'AUSD',frames}],sig),dbl=portfolio([{symbol:'AUSD',frames}],sig,{costPct:.4});
 assert.ok(run.closed.length>0);for(const t of run.closed)assert.ok(t.fillAt>t.signalAt&&t.closedAt>t.fillAt);
 assert.ok(metrics(dbl.closed).netR<metrics(run.closed).netR,'double cost costs more');
 const from=coin['15m'][0].time,to=coin['15m'].at(-1).time+STEP['15m'],wf=walkForward(run.closed,from,to,{folds:3,frozenDays:20});
 assert.equal(wf.folds.reduce((n,f)=>n+f.trades,0)+wf.frozen.trades,run.closed.length);
 const ok={trades:120,expectancyR:.1,profitFactor:1.4,netR:12},pos={netR:1},fr={expectancyR:.05};
 assert.equal(gate(ok,pos,fr).passed,true);
 assert.equal(gate({...ok,trades:99},pos,fr).passed,false);assert.equal(gate({...ok,profitFactor:1.3},pos,fr).passed,false);
 assert.equal(gate(ok,{netR:0},fr).passed,false);assert.equal(gate(ok,pos,{expectancyR:0}).passed,false);
});
