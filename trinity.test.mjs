import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {TRINITY,STEP,series,liveView,viewAt,trinityRead,trinityPlan,trinityStep,exitsOf,newsBlock,currenciesOf,supertrend,poc,strengthOf,biasRow} from './install-source/scanners/trinity.js';
import {init,trinityScan,trinityNews,centralStatus,runCentral} from './central.mjs';

// Deterministic 1m walk with slow trend waves, folded into 5m, 15m, 30m, 1h, 4h and 1D.
function market(seed,days=45,drift=.0008,noise=.0016){
 let s=seed,p=100;const rnd=()=>(s=(s*16807)%2147483647)/2147483647,t0=Date.UTC(2026,0,1);
 const m1=Array.from({length:days*1440},(_,i)=>{const o=p;p=Math.max(.01,p*(1+(rnd()-.5)*noise+drift*Math.sin(i/3000)));return {time:t0+i*6e4,open:o,high:Math.max(o,p)*(1+rnd()*.0005),low:Math.min(o,p)*(1-rnd()*.0005),close:p,volume:10+rnd()*20*(i%7===0?5:1)};});
 const agg=g=>({time:g[0].time,open:g[0].open,high:Math.max(...g.map(b=>b.high)),low:Math.min(...g.map(b=>b.low)),close:g.at(-1).close,volume:g.reduce((a,b)=>a+b.volume,0)});
 const fold=tf=>{const out=[];let g=[];const k=STEP[tf];for(const b of m1){if(g.length&&Math.floor(b.time/k)!==Math.floor(g[0].time/k)){out.push(agg(g));g=[];}g.push(b);}if(g.length===k/6e4)out.push(agg(g));return out;};
 return {'1m':m1,...Object.fromEntries(['5m','15m','30m','1h','4h','1d'].map(tf=>[tf,fold(tf)]))};
}
const m=market(7),ENTER=1770044700000;
// What a feed holds at time `now`: the last 240 candles per timeframe that had started by then (the open one included).
const feed=(now,n=240)=>Object.fromEntries(Object.entries(m).map(([k,v])=>{let lo=0,hi=v.length;while(lo<hi){const x=(lo+hi)>>1;if(v[x].time<=now)lo=x+1;else hi=x;}return [k,v.slice(Math.max(0,lo-n),lo)];}));
const open1m=T=>m['1m'][(T-m['1m'][0].time)/6e4].open;
const readAt=(T,price=open1m(T))=>trinityRead(liveView(feed(T),T),price);

test('no look-ahead: candles still open or after T never change the read',()=>{
 let reads=0;
 for(let T=ENTER-6*36e5;T<=ENTER+6*36e5;T+=3e5){
  const base=readAt(T),poisoned=Object.fromEntries(Object.entries(feed(T+36e5)).map(([k,v])=>[k,v.map(b=>b.time+STEP[k]>T?{...b,high:b.high*9,low:b.low/9,close:b.close*5,volume:1e12}:b)]));
  assert.deepEqual(trinityRead(liveView(poisoned,T),open1m(T)),base);
  if(base.decision.action!=='none')reads++;
 }
 assert.ok(reads>0);
});
test('an entry meets every written rule',()=>{
 const r=readAt(ENTER),w=r.wave;
 assert.equal(r.decision.action,'enter');assert.equal(w.side,'long');
 for(const tf of ['15m','30m','1h']){const b=r.bias.rows[tf];assert.equal(b.direction,'bullish');assert.equal(b.phase,'Trending');assert.ok(b.adx>=30);}
 assert.ok(r.confirm.score===8||r.confirm.score===7&&!r.confirm.boxes.find(b=>b.key==='Trend 4h').ok);assert.ok(r.confirm.volume.ratio>=1);
 for(const tf of ['15m','30m','1h'])assert.ok(open1m(ENTER)>r.confirm.pocs[tf].poc);
 assert.ok(open1m(ENTER)<=w.entry+.1*w.atr);assert.ok(w.stop<w.entry);assert.ok(w.age<3&&ENTER<w.expiresAt);
 const R=w.entry-w.stop;assert.deepEqual(exitsOf(w).map(x=>+((x-w.entry)/R).toFixed(9)),[.5,1,1.5,2,3]);
 const p=r.plan;assert.ok((p.target-p.entry)/p.risk>=1);assert.ok(p.exit===1||(p.exits[p.exit-2]-p.entry)/p.risk<1,'nearest exit with 1:1');
 // The same signal 5 minutes later is too far above the entry line.
 assert.match(readAt(ENTER+3e5).decision.reason,/^Price away from entry/);
});
test('indicators and building blocks',()=>{
 assert.deepEqual([45,35,25,17,5].map(strengthOf),['Very Strong','Strong','Neutral','Weak','Very Weak']);
 const bars=[...Array.from({length:30},(_,i)=>({time:i,open:100+i,high:101+i,low:99+i,close:100.5+i})),...Array.from({length:30},(_,i)=>({time:30+i,open:130-3*i,high:131-3*i,low:127-3*i,close:127.5-3*i}))];
 const {dir,line}=supertrend(bars);assert.equal(dir[29],1);assert.equal(dir.at(-1),-1);assert.ok(line.at(-1)>bars.at(-1).close);
 const flat=Array.from({length:100},(_,i)=>({time:i,open:10,high:i===50?20:11,low:9,close:10,volume:i===50?1:5}));assert.ok(Math.abs(poc(flat,99)-10)<.5);
 assert.equal(biasRow(null).direction,'none');
 const t={side:'long',entry:100,stop:98,risk:2,target:103,exit:4,status:'OPEN'};
 assert.equal(trinityStep(t,{open:100,high:104,low:97.9}).exitReason,'Invalidation','stop first inside one candle');
 const won=trinityStep(t,{open:101,high:103.5,low:100});assert.equal(won.exitReason,'Exit 4');assert.ok(Math.abs(won.pnlR-(1.5-.2/100*100/2))<1e-12);
 assert.equal(trinityStep(t,{open:101,high:102,low:99}),t);
 assert.equal(trinityPlan({side:'long',entry:100,stop:99,atr:1},98.5),null,'fill beyond invalidation');
});
test('news: a red event still to come today blocks its currency, then allows',()=>{
 const now=Date.UTC(2026,11,8,12),ev=[{title:'CPI',country:'USD',date:'2026-12-08T08:30:00-05:00',impact:'High'},{title:'Rate',country:'EUR',date:'2026-12-08T15:00:00+00:00',impact:'High'},{title:'Jobs',country:'USD',date:'2026-12-09T08:30:00-05:00',impact:'High'},{title:'PMI',country:'USD',date:'2026-12-08T16:00:00+00:00',impact:'Medium'}];
 assert.equal(newsBlock(ev,currenciesOf('BTCUSD'),now),'News: USD high-impact "CPI" at 13:30 UTC.');
 assert.equal(newsBlock(ev,currenciesOf('BTCUSD'),Date.UTC(2026,11,8,13,31)),'','after the event');
 assert.match(newsBlock(ev,currenciesOf('EURGBP',false),now),/EUR high-impact "Rate"/);
 assert.equal(newsBlock(ev,['JPY'],now),'');assert.equal(newsBlock(null,['USD'],now),'News calendar unavailable.');
});

function db(){const sql=new DatabaseSync(':memory:');const wrap=st=>(...a)=>({async run(){const r=st.run(...a);return{meta:{changes:Number(r.changes)}}},async first(){return st.get(...a)||null},async all(){return{results:st.all(...a)}}});return {sql,prepare(q){const w=wrap(sql.prepare(q));return {...w(),bind:w}},async batch(x){sql.exec('BEGIN');try{const out=[];for(const s of x)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};}
const quote=now=>{const p=open1m(Math.floor(now/6e4)*6e4);return {bid:p,ask:p,marketState:'open',stale:false,source:'test quote',localReceivedAt:now};};
const scan=(d,now,o={})=>trinityScan(d,{},'ETHUSD',{frames:feed(now),quote:quote(now)},now,{news:[],...o});
const trades=d=>d.sql.prepare('SELECT data FROM gx8_trades').all().map(r=>JSON.parse(r.data));
const records=d=>d.sql.prepare('SELECT data FROM gx15_trinity').all().map(r=>JSON.parse(r.data));

test('robot: TRINITY paper trade opens once, then closes on 1m candles with 0.2% cost',async()=>{
 const d=db();await init(d);
 const [r]=await scan(d,ENTER+5000);
 assert.equal(r.action,'opened');assert.equal(r.mode,'PAPER');assert.equal(r.id,`gx8-tri-ETHUSD-${r.tf}-${r.at}-long`);
 let [t]=trades(d);assert.equal(t.strategy,'trinity');assert.equal(t.entry,quote(ENTER).ask);
 assert.equal(t.shadowLearning.action,'observe');assert.equal(t.shadowLearning.at,t.fillAt);assert.equal(t.shadowLearning.samples,0);
 const evidence=t.entryEvidence;assert.equal(evidence.bid,t.entry);assert.equal(evidence.modeledCostR,.2/100*t.entry/t.risk);
 const sig=JSON.parse(d.sql.prepare('SELECT data FROM gx8_signals').get().data);assert.equal(sig.scanner,'TRINITY');assert.equal(sig.strategy,'trinity');
 assert.equal((await scan(d,ENTER+6e4)).length,0,'an opened signal is not recorded again');
 let ref={...t};for(let i=(ENTER-m['1m'][0].time)/6e4;ref.status==='OPEN';i++)ref=trinityStep(ref,m['1m'][i]);
 for(let now=ENTER+6*6e4;trades(d)[0].status==='OPEN'&&now<ENTER+3*864e5;now+=6*6e4)await scan(d,now);
 t=trades(d)[0];assert.equal(t.status,'CLOSED');assert.equal(t.exitReason,ref.exitReason);assert.deepEqual(t.entryEvidence,evidence);assert.equal(t.review.entryEvidence,'captured');assert.ok(t.review.outcome);
 assert.ok(Math.abs(t.pnlR-t.grossR+.2/100*t.entry/t.risk)<1e-12,'0.2% cost on the result');
 const status=await centralStatus(d,ENTER+7e4);assert.equal(status.trinity.mode,'PAPER');assert.ok(status.trinity.records.length>=1);
});
test('robot: every skip is logged with its reason',async()=>{
 const reason=async(o,now=ENTER+5000,pre)=>{const d=db();await init(d);if(pre)pre(d);const [r]=await scan(d,now,o);assert.equal(trades(d).filter(t=>t.symbol==='ETHUSD'&&t.id!=='y').length,0);return r.reason;};
 assert.match(await reason({news:[{title:'CPI',country:'USD',date:new Date(ENTER+36e5).toISOString(),impact:'High'}]}),/^News: USD high-impact "CPI"/);
 assert.equal(await reason({news:null}),'News calendar unavailable.');
 assert.equal(await reason({enabled:false}),'Robot paused.');
 assert.match(await reason({},ENTER+3e5),/^Price away from entry/);
 assert.equal(await reason({},ENTER+5000,d=>{for(const k of 'ABCD')d.sql.prepare('INSERT INTO gx8_trades VALUES(?,?,?,?,?)').run('x'+k,k+'USD','OPEN',0,JSON.stringify({id:'x'+k,symbol:k+'USD',side:'long',status:'OPEN',strategy:'trinity'}));}),'Limit reached: 4 Trinity trades open.');
 assert.equal(await reason({},ENTER+5000,d=>d.sql.prepare('INSERT INTO gx8_trades VALUES(?,?,?,?,?)').run('y','ETHUSD','OPEN',0,JSON.stringify({id:'y',symbol:'ETHUSD',side:'long',status:'OPEN',strategy:'trinity',entry:1,stop:.5,risk:.5,target:1e9,fillAt:9e15}))),'A Trinity trade on this coin is already open.');
 // Bias and Confirm skips come from the shared read; a skipped signal is marked expired after 3 candles.
 const d=db();await init(d);await scan(d,ENTER+3e5);const first=records(d)[0];
 await scan(d,first.expiresAt+6e4);const x=records(d).find(r=>r.id===first.id);
 assert.equal(x.expired,true);assert.match(x.reason,/^Expired after 3 candles\. Last check: Price away/);
});
test('news calendar: fetched at most hourly, retried after a failure, not used when a day old',async()=>{
 const d=db();await init(d);let calls=0,ok=true;
 const fetcher=async url=>{calls++;assert.equal(url,'https://nfs.faireconomy.media/ff_calendar_thisweek.json');return ok?Response.json([{title:'CPI',country:'USD',date:'2026-12-08T13:30:00Z',impact:'High'},{title:'X',country:'USD',date:'2026-12-08T14:00:00Z',impact:'Low'}]):new Response('',{status:429});};
 const t0=Date.UTC(2026,11,8,6);
 assert.deepEqual((await trinityNews(d,fetcher,t0)).map(e=>e.title),['CPI']);assert.equal(calls,1);
 await trinityNews(d,fetcher,t0+30*6e4);assert.equal(calls,1,'cached for an hour');
 ok=false;assert.equal((await trinityNews(d,fetcher,t0+36e5)).length,1,'old copy kept on failure');assert.equal(calls,2);
 await trinityNews(d,fetcher,t0+36e5+5*6e4);assert.equal(calls,2,'retry waits 10 minutes');
 await trinityNews(d,fetcher,t0+36e5+11*6e4);assert.equal(calls,3);
 assert.equal(await trinityNews(d,fetcher,t0+25*36e5),null,'a copy older than a day is not used');
});
test('runCentral: Trinity is the only strategy that opens trades; the news fetch is counted',async()=>{
 const d=db();await init(d);let fetches=0;const now=ENTER+5000;
 await runCentral({DB:d},{now,catalog:async()=>[['ETHUSD','kraken','ETHUSD']],fetcher:async()=>{fetches++;return Response.json([])},
  analyze:async()=>({state:'ready',side:'long',barTime:now-3e5,plan:{entry:1,stop:.9,target:1.2,risk:.1},confirmation:{reason:'legacy'},frames:feed(now),quote:quote(now),bars:[]})});
 assert.equal(fetches,1);
 assert.deepEqual(trades(d).map(t=>t.strategy),['trinity']);
 assert.deepEqual(d.sql.prepare('SELECT id FROM gx8_signals').all().map(r=>r.id.slice(0,8)),['gx8-tri-']);
});
test('chart shows the robot signal: same Bias, Confirm, levels and the robot label',async()=>{
 const {trinityModel,trinityLabel,SCANNERS}=await import('./install-source/scanners/control.js');
 assert.equal(Object.keys(SCANNERS)[0],'trinity');
 const d=db();await init(d);await scan(d,ENTER+5000);const recs=(await centralStatus(d,ENTER+6000)).trinity.records;
 const now=ENTER+6000,model=trinityModel('ETHUSD',{frames:feed(now),price:quote(now).ask,records:recs},STEP['5m'],Infinity,now);
 const robot=readAt(ENTER,quote(now).ask);
 assert.equal(model.state,'TRINITY · BUY · PAPER');assert.equal(model.trinity.read.confirm.score,robot.confirm.score);assert.deepEqual(model.trinity.read.bias,robot.bias);
 assert.equal(model.signal.entry,recs[0].plan.entry);assert.equal(model.signal.stop,recs[0].stop);assert.equal(model.signal.target,recs[0].plan.target);assert.deepEqual(model.signal.exits,recs[0].plan.exits);
 assert.equal(trinityLabel({action:'skipped',reason:'Volume low.'},0,0),'SKIPPED · Volume low.');assert.equal(trinityLabel(null,0,9*6e4),'NOT SEEN by the robot');
});
test('backtest lab: folds, portfolio limits and cost',async()=>{
 const {fold,coinEntries,portfolio}=await import('./trinity-lab.mjs');
 assert.deepEqual(fold(m['15m'].slice(0,8),STEP['15m'],'30m').map(b=>b.time),m['30m'].slice(0,4).map(b=>b.time));
 const frames={'5m':m['5m'],'15m':m['15m'],'30m':m['30m'],'1h':m['1h'],'4h':m['4h'],'1d':m['1d']},{entries}=coinEntries('ETHUSD',frames);
 assert.ok(entries.length>0);for(const t of entries)assert.ok(t.closedAt>t.fillAt&&t.fillAt>t.signalAt);
 const many=[...entries,...entries.map(t=>({...t,symbol:'X'})),...entries.map(t=>({...t,symbol:'Y'}))];
 const a=portfolio(many),b=portfolio(many,.4);assert.ok(b.reduce((n,t)=>n+t.pnlR,0)<a.reduce((n,t)=>n+t.pnlR,0));
 for(const t of a)assert.ok(a.filter(o=>o.fillAt<=t.fillAt&&o.closedAt>t.fillAt).length<=TRINITY.maxOpen);
});
