import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {HIGHWIN,STEP,highwinSignal,highwinPlan,highwinStep,ema} from './install-source/scanners/highwin.js';
import {init,highwinScan,highwinMode,centralStatus} from './central.mjs';

function db(){const sql=new DatabaseSync(':memory:');const wrap=st=>(...a)=>({async run(){const r=st.run(...a);return{meta:{changes:Number(r.changes)}}},async first(){return st.get(...a)||null},async all(){return{results:st.all(...a)}}});return {sql,prepare(q){const w=wrap(sql.prepare(q));return {...w(),bind:w}},async batch(x){sql.exec('BEGIN');try{const out=[];for(const s of x)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};}
function market(seed,n=12*24*90,drift=.00025){
 let s=seed,p=100;const rnd=()=>(s=(s*16807)%2147483647)/2147483647,t0=Date.UTC(2026,0,1);
 const m5=Array.from({length:n},(_,i)=>{const o=p;p=Math.max(.01,p*(1+(rnd()-.5)*.006+drift*Math.sin(i/2000)));return {time:t0+i*STEP['5m'],open:o,high:Math.max(o,p)*(1+rnd()*.002),low:Math.min(o,p)*(1-rnd()*.002),close:p,volume:50+rnd()*100*(i%9===0?4:1)};});
 const fold=k=>{const out=[];for(let i=0;i+k<=m5.length;i+=k){const g=m5.slice(i,i+k);out.push({time:g[0].time,open:g[0].open,high:Math.max(...g.map(b=>b.high)),low:Math.min(...g.map(b=>b.low)),close:g.at(-1).close,volume:g.reduce((a,b)=>a+b.volume,0)});}return out;};
 return {'5m':m5,'15m':fold(3),'1h':fold(12),'4h':fold(48)};
}
const coin=market(7),btc=market(11);
// What the robot's feed holds at time `now`: the last 120 closed candles of each timeframe.
const feed=(m,now)=>Object.fromEntries(HIGHWIN.frames.map(i=>[i,m[i].filter(b=>b.time+STEP[i]<=now).slice(-120)]));
const M15=STEP['15m'],next=T=>coin['15m'].find(b=>b.time===T);
// A HighWin signal on `coin` whose plan is valid at the next candle's open.
const hit=coin['15m'].map(b=>b.time+M15).slice(1000).map(T=>({T,s:highwinSignal({frames:coin,btc4h:btc['4h'],T})})).find(({T,s})=>s.side!=='none'&&next(T)&&highwinPlan(s,next(T).open).plan);
const quote=T=>({bid:next(T).open*.9999,ask:next(T).open*1.0001});
const proofPassed={gate:{passed:true,fails:[]}},proofFailed={gate:{passed:false,fails:['x']}};
async function setup(){const d=db();await init(d);await highwinScan(d,{},'BTCUSD',{frames:feed(btc,hit.T),quote:{bid:1,ask:1}},hit.T+6e4,proofFailed,true,async()=>({ok:true}));return d;}
const scan=(d,now,proof,{enabled=true,send=async()=>({ok:true})}={})=>highwinScan(d,{},'ETHUSD',{frames:feed(coin,now),quote:now<hit.T+M15?quote(hit.T):{bid:1,ask:1}},now,proof,enabled,send);
const trades=d=>d.sql.prepare('SELECT data FROM gx8_trades').all().map(r=>JSON.parse(r.data));

test('mode is SHADOW until the backtest gate passes',()=>{
 assert.ok(hit,'fixture has a HighWin signal');
 assert.equal(highwinMode(proofFailed),'SHADOW');assert.equal(highwinMode(proofPassed),'PAPER');assert.equal(highwinMode(null),'SHADOW');
});
test('SHADOW records the signal and opens nothing',async()=>{
 const d=await setup();let pushes=0;
 const out=await scan(d,hit.T+6e4,proofFailed,{send:async()=>{pushes++;return {ok:true}}});
 const r=out.find(x=>x.at===hit.s.at);
 assert.equal(r.mode,'SHADOW');assert.equal(r.action,'recorded');assert.equal(r.id,`gx8-hw-ETHUSD-${hit.s.at}-${hit.s.side}`);
 assert.deepEqual(r.plan,highwinPlan(hit.s,quote(hit.T)[hit.s.side==='long'?'ask':'bid'],quote(hit.T)).plan);
 assert.equal(trades(d).length,0);assert.equal(pushes,0);
 // The same close scanned again is not recorded twice.
 assert.equal((await scan(d,hit.T+2*6e4,proofFailed)).length,0);
 const status=await centralStatus(d,hit.T+3*6e4);assert.equal(status.highwin.records.filter(x=>x.symbol==='ETHUSD').length,1);
});
test('PAPER opens the trade, then manages it on each closed 15m candle with 0.2% cost',async()=>{
 const d=await setup();let pushes=0;const send=async()=>{pushes++;return {ok:true}};
 const r=(await scan(d,hit.T+6e4,proofPassed,{send})).find(x=>x.at===hit.s.at);
 assert.equal(r.action,'opened');assert.equal(pushes,0,'no subscribers, no push');
 let [t]=trades(d);assert.equal(t.strategy,'highwin');assert.equal(t.status,'OPEN');assert.equal(t.entry,r.plan.entry);
 assert.equal(d.sql.prepare('SELECT COUNT(*) n FROM gx8_signals').get().n,1);
 // Reference: the shared step function over the same candles.
 let ref={...t};const bars=coin['15m'],i0=bars.findIndex(b=>b.time===hit.T);
 for(let i=i0;ref.status==='OPEN';i++){const e=ema(bars.slice(i-119,i+1).map(b=>b.close),21).at(-1);ref=highwinStep(ref,bars[i],e);}
 for(let now=hit.T+M15+6e4;trades(d)[0].status==='OPEN'&&now<hit.T+60*M15;now+=5*6e4)await scan(d,now,proofPassed);
 t=trades(d)[0];assert.equal(t.status,'CLOSED');assert.equal(t.exitReason,ref.exitReason);
 assert.ok(Math.abs(t.pnlR-ref.pnlR)<1e-9);assert.ok(Math.abs(t.grossR-t.pnlR-.2/100*t.entry/t.risk)<1e-9,'cost charged');
});
test('skip reasons: scan missed, limits, paused',async()=>{
 let d=await setup();
 // Checked before the trigger closed, then not again until after the entry candle closed.
 await scan(d,hit.T-M15+6e4,proofPassed);
 const late=(await scan(d,hit.T+M15+6e4,proofPassed)).find(x=>x.at===hit.s.at);
 assert.equal(late.action,'skipped');assert.match(late.reason,/^Scan missed/);assert.equal(trades(d).length,0);
 d=await setup();
 for(const [k,side] of [['A','long'],['B','long'],['C','short'],['D','short']])d.sql.prepare('INSERT INTO gx8_trades VALUES(?,?,?,?,?)').run('x'+k,k+'USD','OPEN',hit.T,JSON.stringify({id:'x'+k,symbol:k+'USD',side,status:'OPEN',strategy:'highwin'}));
 const full=(await scan(d,hit.T+6e4,proofPassed)).find(x=>x.at===hit.s.at);
 assert.equal(full.action,'skipped');assert.equal(full.reason,'Limit reached: 4 open trades.');
 d=await setup();
 const paused=(await scan(d,hit.T+6e4,proofPassed,{enabled:false})).find(x=>x.at===hit.s.at);
 assert.equal(paused.action,'skipped');assert.equal(paused.reason,'Robot paused.');assert.equal(trades(d).length,0);
});
test('chart shows the robot signal with the same levels and the robot label',async()=>{
 const {highwinModel,highwinLabel,SCANNERS}=await import('./install-source/scanners/control.js');
 assert.equal(SCANNERS.highwin,'GraceX HighWin');
 const d=await setup(),now=hit.T+6e4;await scan(d,hit.T-M15+6e4,proofFailed);await scan(d,now,proofFailed);
 const records=(await centralStatus(d,now)).highwin.records.filter(r=>r.symbol==='ETHUSD');
 // The chart loads 240 candles per timeframe, like live-feed.js.
 const pack={frames:Object.fromEntries(HIGHWIN.frames.map(i=>[i,coin[i].filter(b=>b.time+STEP[i]<=now).slice(-240)])),btc4h:btc['4h'].filter(b=>b.time+STEP['4h']<=now).slice(-240),records};
 const m=highwinModel('ETHUSD',pack,M15,Infinity,now),rec=records.find(r=>r.at===hit.s.at);
 assert.equal(m.state,'SHADOW · '+(hit.s.side==='long'?'BUY':'SELL'));
 for(const k of ['entry','stop','tp1','tp2'])assert.equal(m.signal[k],rec.plan[k]);
 assert.equal(m.layer.past.at(-1).label,'SHADOW');assert.equal(m.layer.past.at(-1).time,hit.s.at);
 // Every signal the chart draws is one the robot evaluated, or it is labelled as not seen.
 for(const p of m.layer.past)assert.ok(['SHADOW','NOT SEEN by the robot'].includes(p.label)||p.label.startsWith('SKIPPED'),p.label);
 // On a 1h chart the marker sits on the hour candle that holds the 15m close.
 assert.equal(highwinModel('ETHUSD',pack,STEP['1h'],Infinity,now).layer.past.at(-1).time,Math.floor((hit.T-1)/STEP['1h'])*STEP['1h']);
 assert.equal(highwinLabel({action:'opened',mode:'PAPER'},0,0),'PAPER');assert.equal(highwinLabel({action:'skipped',reason:'Cooldown.'},0,0),'SKIPPED · Cooldown.');assert.equal(highwinLabel(null,0,20*6e4),'NOT SEEN by the robot');
});
