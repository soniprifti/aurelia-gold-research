import test from 'node:test';import {paperPnl,ROUND_TRIP_COST_PCT} from './gracex-core.mjs';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {init,enroll,subscriber,remove,runCentral as runCentralMain,centralStatus,scanQueue,setEnabled,analyzeMarketSet,signalDetail,provenScannerSignal,provenMarket} from './central.mjs';import {requestJSON,marketQuote,discoverMarkets} from './cloud-feed.mjs';import {api} from './worker.mjs';
// These tests cover the legacy core rule and scanner entries; Trinity has its own tests (trinity.test.mjs).
const runCentral=(env,o={})=>runCentralMain(env,{main:'legacy',...o});
function fixture(){const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE device(id INTEGER PRIMARY KEY,subscription TEXT,watchlist TEXT,updated_at INTEGER); CREATE TABLE alerts(tag TEXT PRIMARY KEY,created_at INTEGER,lease_until INTEGER)');const DB={prepare(q){const st=sql.prepare(q);const wrap=(...a)=>({async run(){const r=st.run(...a);return{meta:{changes:Number(r.changes)}}},async first(){return st.get(...a)||null},async all(){return{results:st.all(...a)}}});return {...wrap(),bind:wrap}},async batch(stmts){sql.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};return {sql,DB,env:{DB,OWNER_CODE:'A'.repeat(43)}}}
async function sub(id){const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);return {endpoint:'https://fcm.googleapis.com/fcm/send/'+id,keys:{p256dh:Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url'),auth:Buffer.alloc(16,4).toString('base64url')}}}
// BTC and ETH count as proven with cost in these fixtures, so paper entries are allowed.
const proof={results:{'BTCUSD|1h|flow':[1],'ETHUSD|1h|sniper':[1]}};
const token1='B'.repeat(43),token2='C'.repeat(43),markets=[['BTCUSD','kraken','XBTUSD']];
test('feed helper uses string URLs, supports safe redirect and reports precise HTTP errors',async()=>{let calls=0;const data=await requestJSON('https://biquote.io/api/symbols',async(url,opts)=>{assert.equal(typeof url,'string');assert.equal(opts.redirect,'manual');calls++;return calls===1?new Response(null,{status:301,headers:{location:'https://api.biquote.io/api/symbols'}}):Response.json([])});assert.deepEqual(data,[]);await assert.rejects(requestJSON('https://api.kraken.com/0/public/OHLC',async()=>new Response(null,{status:403})),e=>e.code==='http_403');await assert.rejects(requestJSON('https://biquote.io/api/symbols',async()=>new Response(null,{status:302,headers:{location:'https://evil.example/a'}})),e=>e.code==='redirect_blocked')});
test('FX uses ISO timestamp and rejects provider-declared closed quote',async()=>{const q=await marketQuote(['EURUSD','fx','EURUSD'],async()=>Response.json({EURUSD:{symbol:'EURUSD',timestamp:new Date().toISOString(),time:'unparseable',bid:1.1,ask:1.11,last:0,marketState:'closed',stale:true}}));assert.equal(q.marketState,'closed');assert.equal(q.stale,true)});
test('catalog discovers non-default coins, prefers USD for each coin, and has no forex',async()=>{const tick=(v,p)=>({v:['0',String(v)],p:['0',String(p)],h:['0',String(p*1.05)],l:['0',String(p*0.95)]});const d=await discoverMarkets(async url=>url.includes('Ticker')?Response.json({error:[],result:{ADAUSD:tick(1e6,0.5),ADAUSDT:tick(1e6,0.5),DOGEUSD:tick(5e6,0.1)}}):url.includes('kraken')?Response.json({error:[],result:{ADAUSD:{status:'online',wsname:'ADA/USD'},ADAUSDT:{status:'online',wsname:'ADA/USDT'},DOGEUSD:{status:'online',wsname:'XDG/USD'}}}):Response.json([{name:'EURUSD',type:'Forex'}]));assert.deepEqual(d.markets.map(m=>m[0]).sort(),['ADAUSD','DOGEUSD']);assert.equal(d.cryptoOK,true)});
test('two phones have independent tokens and filters; no replacement',async()=>{const {sql,DB}=fixture();await init(DB);const a=await sub('a'),b=await sub('b');await enroll(DB,a,token1,'*');await enroll(DB,b,token2,['ETHUSD']);assert.equal((await subscriber(DB,a,token1)).filter,'*');assert.equal(await subscriber(DB,a,token2),null);await assert.rejects(enroll(DB,a,token2,'*'));await assert.rejects(remove(DB,a,token2));await remove(DB,b,token2);assert.ok(await subscriber(DB,a,token1));assert.equal(await subscriber(DB,b,token2),null);sql.close()});
test('owner-only control requires owner credential',async()=>{const {sql,env}=fixture();const req=token=>new Request('https://gracex.soniprifti77.workers.dev/api/v2/control',{method:'POST',headers:{Origin:'https://gracex.soniprifti77.workers.dev',Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({enabled:false})});assert.equal((await api(req(token1),env)).status,401);assert.equal((await api(req(env.OWNER_CODE),env)).status,200);assert.equal((await centralStatus(env.DB)).enabled,false);sql.close()});
test('five timeframe pipeline uses six feeds and exposes provider failures',async()=>{const now=Date.now(),r=await analyzeMarketSet(markets[0],{now,fetcher:async()=>new Response(null,{status:503})});assert.equal(r.state,'feed_error');assert.match(r.detail,/http_503/);const feed=async u=>{const url=new URL(u);if(url.pathname.endsWith('Ticker'))return Response.json({error:[],result:{XXBTZUSD:{b:['100'],a:['101'],c:['100']}}});const step=Number(url.searchParams.get('interval'))*60000,base=Math.floor(now/step)*step;return Response.json({error:[],result:{XXBTZUSD:Array.from({length:121},(_,i)=>[(base-(120-i)*step)/1000,'100','101','99','100','100','20','5']),last:1}})};const ready=await analyzeMarketSet(markets[0],{now,fetcher:feed});assert.equal(ready.state,'ready');assert.equal(ready.side,'none')});
test('central scan independent of registration, dedup, personal fanout, pause and shared history',async()=>{const {sql,DB,env}=fixture();await init(DB);const a=await sub('a'),b=await sub('b');await enroll(DB,a,token1,'*');await enroll(DB,b,token2,['ETHUSD']);let barTime=Date.now()-600000,now=Date.now(),sends=[];const options=()=>({proof,now,catalog:async()=>markets,analyze:async()=>({state:'ready',barTime,side:'long',plan:{side:'long',entry:100,stop:95,target:110,risk:5,stopAtrMultiple:1.5},detail:'confirmed'}),send:async(s,p)=>{sends.push(s.endpoint);return new Response(null,{status:201})}});await runCentral(env,options());assert.equal(sends.length,0);now+=60000;barTime+=300000;await Promise.all([runCentral(env,options()),runCentral(env,options())]);assert.equal(sends.length,1);assert.equal(sends[0],a.endpoint);let d=await centralStatus(DB,now);assert.equal(d.totals.open,1);assert.equal(d.signals.length,1);assert.equal(d.trades[0].symbol,'BTCUSD');assert.equal(d.trades[0].paperRiskUsd,25);now+=60000;await runCentral(env,options());assert.equal(sends.length,1);await setEnabled(DB,false);now+=60000;barTime+=300000;await runCentral(env,options());assert.equal(sends.length,1);d=await centralStatus(DB,now);assert.equal(d.enabled,false);assert.equal(d.trades.length,1);sql.close()});

test('near-trigger heads-up, then one confirmation on a new close, private opt-in and no duplicate deliveries',async()=>{
 const {sql,DB,env}=fixture();await init(DB);
 const a=await sub('first'),b=await sub('second'),c=await sub('third'),d=await sub('existing-confirmed');
 await enroll(DB,d,'E'.repeat(43),'*');
 await enroll(DB,a,token1,'*',Date.now(),true);await enroll(DB,b,token2,['ETHUSD']);await enroll(DB,c,'D'.repeat(43),'*');await remove(DB,c,'D'.repeat(43));
 const step=300000,base=Math.floor(Date.now()/step)*step;
 let now=base+1000,barTime=base-step,response={},sends=[];
 const levels={side:'short',entry:100,stop:104,target:92,risk:4,stopAtrMultiple:1.5};
 const scan=()=>runCentral(env,{proof,now,catalog:async()=>markets,analyze:async()=>({state:'ready',barTime,side:'none',...response}),send:async(s,p)=>{sends.push({s:s.endpoint,p});return new Response(null,{status:201})}});
 await scan();
 now+=60000;
 response={watch:{side:'short',trigger:100,observed:100.1,expiresAt:base+step,barTime,plan:levels}};
 await scan();await scan();
 assert.equal(sends.length,1);assert.equal(sends[0].s,a.endpoint);assert.match(sends[0].p.title,/Potential .* SELL/);assert.match(sends[0].p.body,/Watching 100.*Stop 104.*Target 92/);
 assert.equal((await centralStatus(DB,now)).watchingCount,1);
 assert.equal((await centralStatus(DB,now)).signals.length,0);
 const watchId=sends[0].p.signalId,req=id=>new Request('https://gracex.soniprifti77.workers.dev/api/robot/signal/'+id);
 const watch=await (await api(req(watchId),env)).json();assert.equal(watch.stage,'watch');assert.equal(watch.symbol,'BTCUSD');assert.deepEqual(watch.candles,[]);
 now=base+step+1000;barTime=base;
 response={side:'short',plan:levels,confirmation:{reason:'Closed below prior low.',checks:[{interval:'5m',aligned:true}]}};
 await scan();await scan();
 assert.equal(sends.length,3);const confirmed=sends.filter(x=>x.p.title.startsWith('GRACEX · Confirmed'));assert.deepEqual(new Set(confirmed.map(x=>x.s)),new Set([a.endpoint,d.endpoint]));assert.match(confirmed[0].p.title,/Confirmed .* SELL/);assert.match(confirmed[0].p.body,/Paper entry 100.*Stop 104.*Target 92/);
 const [active]=(await centralStatus(DB,now)).signals;assert.equal(active.status,'confirmed');assert.equal((await centralStatus(DB,now)).activeConfirmedCount,1);assert.equal(active.reason,'Closed below prior low.');
 assert.equal((await (await api(req(watchId),env)).json()).confirmedId,active.id);
 assert.equal((await (await api(req(active.id),env)).json()).checks[0].interval,'5m');
 now+=60000;response={state:'feed_error'};await scan();
 assert.equal((await centralStatus(DB,now)).signals[0].status,'unverified');
 now=base+2*step;
 const [past]=(await centralStatus(DB,now)).signals;
 assert.equal(past.status,'history');assert.equal(past.createdAt,active.createdAt);assert.equal(past.archiveReason,'Entry window expired.');
 sql.close();
});

test('a heads-up that fails the close never confirms or enters the shared history',async()=>{
 const {sql,DB,env}=fixture();await init(DB);const a=await sub('failed');await enroll(DB,a,token1,'*',Date.now(),true);
 const step=300000,base=Math.floor(Date.now()/step)*step;
 let now=base-60000,barTime=base-2*step,watch;const payloads=[];
 const scan=()=>runCentral(env,{proof,now,catalog:async()=>markets,analyze:async()=>({state:'ready',barTime,side:'none',watch}),send:async(_sub,p)=>{payloads.push(p);return new Response(null,{status:201})}});
 await scan();now+=15000;watch={side:'long',trigger:101,observed:100.95,barTime,expiresAt:base,plan:{entry:101,stop:100,target:103}};await scan();
 now=base+1000;barTime+=step;watch=null;await scan();
 assert.equal(payloads.length,1);assert.equal((await centralStatus(DB,now)).signals.length,0);
 const row=await signalDetail(DB,payloads[0].signalId,now);assert.equal(row.status,'watch_closed');
 sql.close();
});

test('a fresh stop breach archives a confirmation early without changing its paper record ID',async()=>{
 const {sql,DB,env}=fixture();
 const base=Math.floor(Date.now()/300000)*300000;
 let now=base-1000,barTime=base-600000,quote={bid:100,ask:101};const plan={entry:101,stop:95,target:113,risk:6};
 const scan=()=>runCentral(env,{proof,now,catalog:async()=>markets,analyze:async()=>({state:'ready',barTime,side:'long',plan,quote})});
 await scan();now=base+1000;barTime+=300000;await scan();
 const [signal]=(await centralStatus(DB,now)).signals;assert.equal(signal.status,'confirmed');
 now+=50000;quote={bid:94,ask:95};await scan();
 const [past]=(await centralStatus(DB,now)).signals;assert.equal(past.id,signal.id);assert.equal(past.status,'history');assert.match(past.archiveReason,/paper stop/);
 sql.close();
});

test('scanner reserves a follow-up slot for a watched market instead of an unscanned market',async()=>{
 const {sql,DB,env}=fixture();await init(DB);
 const step=300000;const now=Math.floor(Date.now()/240000)*240000+60000;
 const expiry=Math.floor(now/step)*step;
 await DB.prepare('INSERT INTO gx9_watches VALUES(?,?,?,?)').bind('gx9-watch-ETHUSD-1-long','ETHUSD',expiry,'{}').run();
 await DB.prepare('INSERT INTO gx8_scans VALUES(?,?,?,?,?,?)').bind('ETHUSD',expiry-30000,expiry-2*step,'ready','',null).run();
 const seen=[],options=t=>({proof,now:t,catalog:async()=>[...markets,['ETHUSD','kraken','ETHUSD']],analyze:async m=>{seen.push(m[0]);return {state:'ready',side:'none',barTime:expiry-step}}});
 await runCentral(env,options(now));
 assert.deepEqual(seen.sort(),['BTCUSD','ETHUSD'],'the due market and the unscanned one share the run');
 sql.close();
});

test('first market visit publishes a real chart and can confirm only a genuinely fresh close',async()=>{
 const {DB,env,sql}=fixture(),now=Date.now(),plan={entry:102,stop:99,target:108,risk:3};
 const c=[{time:now-600000,open:100,high:103,low:99,close:101},{time:now-315000,open:101,high:104,low:100,close:103}];
 const fixtureResult={state:'ready',side:'long',plan,confirmation:{reason:'All checks confirmed.'},quote:{bid:102,ask:104},bars:c};
 await runCentral(env,{proof,now,catalog:async()=>markets,analyze:async()=>({...fixtureResult,barTime:now- 510000})});
 let s=await centralStatus(DB,now);
 assert.equal(s.signals.length,0);assert.equal(s.preview.symbol,'BTCUSD');assert.equal(s.preview.price,103);assert.equal(s.preview.candles.length,2);
 const other=[['ETHUSD','kraken','ETHUSD']];
 await runCentral(env,{proof,now:now+60000,catalog:async()=>other,analyze:async()=>({...fixtureResult,barTime:now+60000-315000})});
 s=await centralStatus(DB,now+60000);
 assert.equal(s.preview.symbol,'ETHUSD');assert.equal(s.signals[0].symbol,'ETHUSD');
 sql.close();
});

test('each run scans up to five distinct markets, oldest first, under one lock',async()=>{
 const {DB,env,sql}=fixture(),tick=Math.floor(Date.now()/240000)*240000;
 const every=['BTC','ETH','SOL','XRP','ADA','DOGE','LINK','AVAX'].map(c=>[c+'USD','kraken',c+'USD']);
 const called=[];
 const opts={proof,now:tick,catalog:async()=>every,analyze:async m=>{called.push(m[0]);return{state:'ready',side:'none',barTime:tick-300000}}};
 await runCentral(env,opts);
 assert.equal(called.length,5);assert.equal(new Set(called).size,5);
 const first=new Set(called);called.length=0;
 await Promise.all([runCentral(env,{...opts,now:tick+60000}),runCentral(env,{...opts,now:tick+60000})]);
 assert.equal(called.length,5,'a second concurrent run is locked out');
 assert.deepEqual(called.slice(0,3).sort(),every.map(m=>m[0]).filter(s=>!first.has(s)).sort(),'never-scanned markets first');
 sql.close();
});

test('a run never goes over 45 outbound requests, even when feeds fall back',async()=>{
 const {DB,env,sql}=fixture(),tick=Math.floor(Date.now()/240000)*240000;
 const every=Array.from({length:12},(_,i)=>['C'+i+'USD','kraken','C'+i+'USD']);
 for(const per of [7,9,20]){
  let real=0;const scanned=[];
  await runCentral(env,{proof,now:tick+per*600000,catalog:async()=>every,fetcher:async()=>{real++;return Response.json({})},
   analyze:async(m,{fetcher})=>{scanned.push(m[0]);for(let k=0;k<per;k++)try{await fetcher('https://api.kraken.com/0/public/OHLC')}catch{}return {state:'feed_error',detail:'x'}}});
  assert.ok(real<=45-2,per+' requests per market: '+real);
  assert.equal(scanned.length,per===7?5:per===9?4:2);
 }
 sql.close();
});

test('aligned market without a heads-up is revisited after close, then confirms and opens one paper trade',async()=>{
 const {DB,env,sql}=fixture(),step=300000;
 // Minute 05 of a 20-minute cycle: it is both a 5m close and a reserved slot.
 const close=Math.floor(Date.now()/1200000)*1200000+300000;
 let now=close-59000;
 const actual=[...markets,['ETHUSD','kraken','ETHUSD'],['SOLUSD','kraken','SOLUSD']];
 const seen=[];
 const opts=()=>({proof,now,catalog:async()=>actual,analyze:async m=>{
  seen.push(m[0]);
  return now<close?{state:'ready',barTime:close-2*step,side:'none',followAligned:true}:
  {state:'ready',barTime:close-step,side:'long',followAligned:true,confirmation:{reason:'Breakout and timeframe checks passed.'},
    plan:{entry:100,stop:95,target:110,risk:5,side:'long'}};
 }});
 await runCentral(env,opts());
 assert.equal((await centralStatus(DB,now)).signals.length,0);
 now=close+1000;await runCentral(env,opts());await runCentral(env,opts());
 const status=await centralStatus(DB,now);
 assert.deepEqual(seen.slice(0,3),['BTCUSD','ETHUSD','SOLUSD'],'all three fit in one run');assert.equal(seen[3],'BTCUSD','re-checked right after the close');
 assert.equal(status.signals.filter(r=>r.symbol==='BTCUSD').length,1);
 assert.equal(status.trades.filter(r=>r.symbol==='BTCUSD').length,1);
 sql.close();
});

test('a late candle cannot publish or enter a paper trade even for a previously scanned market',async()=>{
 const {DB,env,sql}=fixture(),step=300000,close=Math.floor(Date.now()/step)*step;
 await init(DB);
 await DB.prepare('INSERT INTO gx8_scans VALUES(?,?,?,?,?,?)').bind('BTCUSD',close-1000,close-3*step,'ready','','none').run();
 const now=close+step;
 await runCentral(env,{proof,now,catalog:async()=>markets,analyze:async()=>({state:'ready',side:'short',barTime:close-step,
  followAligned:true,confirmation:{reason:'Expired'},plan:{entry:100,stop:104,target:92,risk:4,side:'short'}})});
 const status=await centralStatus(DB,now);
 assert.equal(status.signals.length,0);assert.equal(status.trades.length,0);
 sql.close();
});

test('TrendWave pilot delivers at most one fresh pattern alert per market close, no real or automatic paper entry',async()=>{
 const {sql,DB,env}=fixture();await init(DB);env.GRACEX_TRENDWAVE_PILOT='1';
 const a=await sub('wave-a'),b=await sub('wave-b');await enroll(DB,a,token1,'*');await enroll(DB,b,token2,['ETHUSD']);
 const step=300000,now=Math.floor(Date.now()/step)*step+1000,barTime=now-1000-step,sends=[];
 const waveResearch={side:'long',signal:{side:'BUY',at:barTime,entry:100,stop:95,tp1:107.5,tp2:112.5},pattern:{status:'confirmed',pattern:'Double Bottom',bias:'Bullish',direction:1},reason:'Confirmed bullish double bottom.'};
 const opts={proof,now,catalog:async()=>markets,analyze:async()=>({state:'ready',barTime,side:'none',quote:{bid:99.99,ask:100.01},waveResearch}),send:async(s,p)=>{sends.push({s:s.endpoint,p});return new Response(null,{status:201})}};
 await runCentral(env,opts);await runCentral(env,opts);
 assert.equal(sends.length,1);assert.equal(sends[0].s,a.endpoint);assert.match(sends[0].p.title,/TrendWave BTCUSD BUY/);assert.match(sends[0].p.body,/TP1 107.5.*TP2 112.5.*Double Bottom/);
 const data=await centralStatus(DB,now);assert.equal(data.trades.length,0);assert.equal(data.signals[0].strategy,'TrendWave');
 assert.equal((await signalDetail(DB,sends[0].p.signalId,now)).entered,false);sql.close();
});

test('selected market includes old recorded checks beyond the recent list',async()=>{
 const {sql,DB,env}=fixture();await init(DB);
 sql.prepare('INSERT INTO gx8_scans VALUES (?,?,?,?,?,?)').run('BTCUSD',100,50,'ready','Actual reason','none');
 const x=await api(new Request('https://gracex.soniprifti77.workers.dev/api/robot/market/BTCUSD'),env);
 assert.equal(x.status,200);assert.equal((await x.json()).scan.checked_at,100);
 const missing=await api(new Request('https://gracex.soniprifti77.workers.dev/api/robot/market/ETHUSD'),env);
 assert.equal((await missing.json()).scan,null);
});
test('only the matching subscription can read its delivery receipts',async()=>{
 const {sql,DB,env}=fixture();await init(DB);const a=await sub('receipts-a'),b=await sub('receipts-b');
 await enroll(DB,a,token1,'*');await enroll(DB,b,token2,['ETHUSD']);const aRow=await subscriber(DB,a,token1);
 sql.prepare('INSERT INTO gx8_signals VALUES(?,?,?,?)').run('gx8-test-receipt','BTCUSD',100,JSON.stringify({symbol:'BTCUSD'}));
 sql.prepare('INSERT INTO gx8_delivery VALUES(?,?,?)').run('gx8-test-receipt',aRow.id,'accepted');
 const req=(sub,token)=>new Request('https://gracex.soniprifti77.workers.dev/api/v2/receipts',{method:'POST',headers:{Origin:'https://gracex.soniprifti77.workers.dev',Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({subscription:sub})});
 const first=await (await api(req(a,token1),env)).json(),second=await (await api(req(b,token2),env)).json();
 assert.equal(first.receipts[0].status,'accepted');assert.equal(second.receipts[0].status,'no_receipt');assert.equal(second.receipts[0].inCurrentFilter,false);
 assert.equal((await api(req(a,token2),env)).status,401);assert.deepEqual(Object.keys(first.receipts[0]).sort(),['at','inCurrentFilter','status','symbol']);
});

test('30 markets at five per minute: every market is re-checked within 6 minutes; due setups use free slots first',()=>{
 const list=Array.from({length:30},(_,i)=>['C'+String(i).padStart(2,'0')+'USD','kraken','x']),rows=new Map(),last=new Map();let worst=0;
 for(let minute=0;minute<120;minute++){
  const due=minute%7===0?['C13USD']:[];
  const q=scanQueue(list,rows,due,minute*60000);assert.equal(q.length,5);
  for(const [s] of q){if(minute>=10&&last.has(s))worst=Math.max(worst,minute-last.get(s));last.set(s,minute);rows.set(s,{checked_at:minute*60000});}
 }
 assert.ok(worst<=6,'worst gap '+worst+' minutes');assert.equal(last.size,30);
 // With a free slot, a due market goes before other not-yet-overdue markets.
 const few=list.slice(0,8),fresh=new Map(few.map(([s],i)=>[s,{checked_at:600000-i*1000}]));
 assert.equal(scanQueue(few,fresh,['C00USD'],600000)[0][0],'C00USD');
});

test('a due setup gets the first minute after its close instead of waiting for the old four-minute slot',async()=>{
 const {sql,DB,env}=fixture();await init(DB);
 // A 5m close at slot 2 used to wait until slot 1 three minutes later.
 const close=Math.floor(Date.now()/1200000)*1200000+600000,step=300000;
 const set=[...markets,['ETHUSD','kraken','ETHUSD']];
 const seen=[];
 await DB.prepare('INSERT INTO gx8_scans VALUES(?,?,?,?,?,?)').bind('ETHUSD',close-60000,close-2*step,'ready','Earlier check','none').run();
 await DB.prepare('INSERT INTO gx11_followups VALUES(?,?)').bind('ETHUSD',close).run();
 const now=close+40000,plan={entry:100,stop:95,target:110,risk:5,side:'long'};
 const options={proof,now,catalog:async()=>set,analyze:async ([s])=>{
  seen.push(s);
  return {state:'ready',barTime:close-step,side:s==='ETHUSD'?'long':'none',plan,confirmation:{reason:'Closed candle passed the strategy.'}};
 }};
 await runCentral(env,options);
 await runCentral(env,options);
 const out=await centralStatus(DB,now);
 assert.ok(seen.slice(0,6).includes('ETHUSD'));assert.equal(out.signals.filter(x=>x.symbol==='ETHUSD').length,1);
 assert.deepEqual(out.trades.map(r=>[r.symbol,r.paperRiskUsd]),[['ETHUSD',25]]);
 sql.close();
});
test('a failed 1m feed does not block the 5m-1d analysis',async()=>{const now=Date.now();const feed=async u=>{const url=new URL(u);if(url.pathname.endsWith('Ticker'))return Response.json({error:[],result:{XXBTZUSD:{b:['100'],a:['101'],c:['100']}}});const minutes=Number(url.searchParams.get('interval'));if(minutes===1)return new Response(null,{status:503});const step=minutes*60000,base=Math.floor(now/step)*step;return Response.json({error:[],result:{XXBTZUSD:Array.from({length:121},(_,i)=>[(base-(120-i)*step)/1000,'100','101','99','100','100','20','5']),last:1}})};const r=await analyzeMarketSet(markets[0],{now,fetcher:feed});assert.equal(r.state,'ready')});
test('every scan is kept in the 7-day scan log, not only the latest',async()=>{const {sql,DB,env}=fixture();await init(DB);let now=Date.now();const scan=()=>runCentral(env,{proof,now,catalog:async()=>markets,analyze:async()=>({state:'stale_or_insufficient',detail:'x'}),send:async()=>new Response(null,{status:201})});await scan();now+=600000;await scan();assert.equal(sql.prepare('SELECT COUNT(*) n FROM gx12_scan_log').get().n,2);assert.equal(sql.prepare('SELECT COUNT(*) n FROM gx8_scans').get().n,1);now+=8*86400000;await scan();assert.equal(sql.prepare('SELECT COUNT(*) n FROM gx12_scan_log').get().n,1);sql.close()});
test('scanner health: one paused push after 15 minutes without a good scan, one recovery push',async()=>{const {DB,env}=fixture();await init(DB);const a=await sub('a');await enroll(DB,a,token1,['ETHUSD']);let now=Date.now(),state='ready';const sends=[];
 const scan=()=>runCentral(env,{proof,now,catalog:async()=>markets,analyze:async()=>state==='ready'?{state:'ready',barTime:now-300000,side:'none'}:{state:'feed_error',detail:'5m: http_503'},send:async(_s,p)=>{sends.push(p);return new Response(null,{status:201})}});
 await scan();state='feed_error';now+=10*60000;await scan();assert.equal(sends.length,0);
 now+=6*60000;await scan();assert.equal(sends.length,1);assert.equal(sends[0].title,'GRACEX · Scanner paused');assert.equal(sends[0].signalId,null);assert.equal((await centralStatus(DB,now)).scannerDown,true);
 now+=60000;await scan();assert.equal(sends.length,1,'no repeat while still down');
 state='ready';now+=60000;await scan();assert.equal(sends.length,2);assert.equal(sends[1].title,'GRACEX · Scanner back');assert.equal((await centralStatus(DB,now)).scannerDown,false);
 now+=60000;await scan();assert.equal(sends.length,2);
});
test('catalog keeps only the 30 most liquid coins, no stablecoins, no forex',async()=>{
 const pairs={},ticks={};const tick=(v,p,range=0.05)=>({v:['0',String(v)],p:['0',String(p)],h:['0',String(p*(1+range))],l:['0',String(p*(1-range))]});
 for(let i=0;i<100;i++){const c='C'+String(i).padStart(3,'0');pairs[c+'USD']={status:'online',wsname:c+'/USD'};ticks[c+'USD']=tick(1000+i,1)}
 pairs.USDTUSD={status:'online',wsname:'USDT/USD'};ticks.USDTUSD=tick(1e12,1,0.001);
 pairs.NEWPEGUSD={status:'online',wsname:'NEWPEG/USD'};ticks.NEWPEGUSD=tick(1e12,1.001,0.002);
 pairs.DEADUSD={status:'online',wsname:'DEAD/USD'};
 const fx=['EURUSD','GBPJPY','DKKHUF','CHFHUF','USDTRY','AUDNZD'].map(name=>({name,type:'Forex'}));
 const d=await discoverMarkets(async url=>url.includes('Ticker')?Response.json({error:[],result:ticks}):url.includes('kraken')?Response.json({error:[],result:pairs}):Response.json(fx));
 const crypto=d.markets.filter(m=>m[1]==='kraken').map(m=>m[0]);
 assert.equal(crypto.length,30);assert.equal(d.markets.length,30,'no forex');assert.equal(crypto[0],'C099USD');assert.ok(!crypto.includes('C000USD'));
 for(const s of ['USDTUSD','NEWPEGUSD','DEADUSD'])assert.ok(!crypto.includes(s),s);
 const noTicker=await discoverMarkets(async url=>url.includes('Ticker')?new Response(null,{status:503}):url.includes('kraken')?Response.json({error:[],result:pairs}):Response.json(fx));
 assert.equal(noTicker.cryptoOK,false,'keep the previous catalog when volume ranking is unavailable');
});
test('robot learns from a jumped stop: next paper stop on that market is wider, no daily pause',async()=>{const {sql,DB,env}=fixture();await init(DB);let barTime=Date.now()-600000,now=Date.now(),side='long',bid=100,ask=100.02;
 const options=()=>({proof,now,catalog:async()=>markets,analyze:async()=>({state:'ready',barTime,side,quote:{bid,ask,timestamp:new Date().toISOString()},plan:side==='none'?null:{side,entry:100,stop:95,target:110,risk:5,rewardRisk:2,stopAtrMultiple:1.5},detail:'confirmed'}),send:async()=>new Response(null,{status:201})});
 await runCentral(env,options());now+=60000;barTime+=300000;await runCentral(env,options());
 let d=await centralStatus(DB,now);assert.equal(d.totals.open,1);
 side='none';bid=85;ask=85.02;now+=60000;await runCentral(env,options());
 d=await centralStatus(DB,now);assert.equal(d.totals.closed,1);assert.ok(d.trades[0].pnlR< -1.5);
 assert.equal(d.learning[0].symbol,'BTCUSD');assert.equal(d.learning[0].stopMult,1.5);assert.match(d.learning[0].lessons[0].text,/jumped/);
 side='long';bid=100;ask=100.02;barTime=now+3*300000;now=barTime+360000;await runCentral(env,options());
 d=await centralStatus(DB,now);const open=d.trades.find(t=>t.status==='OPEN');assert.ok(open,'trades again after a big loss');assert.equal(open.risk,7.5);assert.equal(open.stop,92.5);assert.equal(open.target,115);
 sql.close()});

test('robot takes a scanner signal only where that scanner passed its backtest on the coin and timeframe',()=>{let x=7;const rnd=()=>(x=(x*16807)%2147483647)/2147483647,step=3600000,start=Date.UTC(2026,0,1),all=[];let c=100;
 for(let i=0;i<600;i++){const o=c;c=Math.max(1,c*(1+(rnd()-.5)*.03+Math.sin(i/25)*.004));all.push({time:start+i*step,open:o,high:Math.max(o,c)*(1+rnd()*.006),low:Math.min(o,c)*(1-rnd()*.006),close:c,volume:100+rnd()*900*(i%17===0?4:1)})}
 const bars=all.slice(0,131),last=bars.at(-1),now=last.time+step+1000,map=new Map([['1h',bars]]),row=v=>({results:{'BTCUSD|1h|flow':[v,40,.5,12.3,1.4,[],'gracex',0,0]}});
 const hit=provenScannerSignal('XBTUSD',map,last.close,now,row(1));
 assert.equal(hit.name,'flow');assert.equal(hit.label,'GraceX Flow');assert.equal(hit.interval,'1h');assert.equal(hit.signal.at,last.time);assert.equal(hit.netR,12.3);
 assert.equal(provenScannerSignal('XBTUSD',map,last.close,now,row(0)),null,'not proven: no trade');
 assert.equal(provenScannerSignal('XBTUSD',map,last.close,now,row(0),true).demo,true,'not proven: demo candidate');
 assert.equal(provenScannerSignal('XBTUSD',map,last.close,now,row(1),true),null,'proven combos are never demo');
 assert.equal(provenScannerSignal('XBTUSD',map,last.close,now+step,row(1)),null,'signal candle no longer the latest close');
 const risk=Math.abs(hit.signal.entry-hit.signal.stop);assert.equal(provenScannerSignal('XBTUSD',map,hit.signal.entry+(hit.signal.side==='BUY'?1:-1)*risk,now,row(1)),null,'price ran away from entry');
});

test('paper trades only on markets proven with 0.2% cost; results subtract 0.2% round trip',async()=>{
 assert.equal(provenMarket('XBTUSD',{results:{'BTCUSD|1h|flow':[1]}}),true);assert.equal(provenMarket('ETHUSD',{results:{'BTCUSD|1h|flow':[1],'ETHUSD|5m|flow':[0]}}),false);
 // long 100 -> 110 with 5 risk: 2R gross minus 0.2% of 100 = 0.04R
 assert.equal(+paperPnl({side:'long',entry:100,stop:95},110).pnlR.toFixed(4),1.96);assert.equal(ROUND_TRIP_COST_PCT,.2);
 const {sql,DB,env}=fixture();await init(DB);
 const close=Math.floor(Date.now()/1200000)*1200000+600000,step=300000,now=close+40000,plan={entry:100,stop:95,target:110,risk:5,side:'long'};
 await runCentral(env,{proof:{results:{}},now,catalog:async()=>markets,analyze:async()=>({state:'ready',barTime:close-step,side:'long',plan,confirmation:{reason:'Aligned.'}})});
 const out=await centralStatus(DB,now);
 assert.equal(out.signals.length,1);assert.equal(out.signals[0].entered,false);assert.equal(out.trades.length,0,'unproven market: no paper trade');
 sql.close();
});
test('demo trades only while no proven signal is active, labelled DEMO and never counted',async()=>{
 const close=Math.floor(Date.now()/1200000)*1200000+600000,step=300000,now=close+40000,plan={entry:100,stop:95,target:110,risk:5,side:'long'};
 const demo={side:'long',plan,confirmation:{reason:'DEMO. Flow fired.',demo:true,scanner:'GraceX Flow',scannerInterval:'5m',scannerAt:close-step,checks:[{ok:true}]}};
 const run=async(DB,env,set,sym,at=now)=>{const payloads=[];await runCentral(env,{proof,now:at,catalog:async()=>set,send:async(_s,p)=>{payloads.push(p);return new Response(null,{status:201})},
  analyze:async([s])=>s===sym?{state:'ready',barTime:close-step,side:'long',plan,confirmation:{reason:'Aligned.'}}:{state:'ready',barTime:close-step,side:'none',demo}});return payloads;};
 {const {sql,DB,env}=fixture();await init(DB);const a=await sub('a');await enroll(DB,a,token1,'*');
  const payloads=await run(DB,env,markets,null);
  const out=await centralStatus(DB,now),t=out.trades[0];
  assert.equal(t.demo,true);assert.equal(t.status,'OPEN');assert.equal(out.signals[0].demo,true);assert.equal(out.signals[0].entered,true);
  assert.match(payloads[0].title,/^GRACEX · DEMO GraceX Flow BTCUSD/);assert.match(payloads[0].body,/Not counted in results/);
  assert.equal(out.totals.total,0,'demo excluded from totals');assert.equal(out.activeConfirmedCount,0);
  // A closed demo trade adds nothing to net R, drawdown or learning.
  sql.prepare("UPDATE gx8_trades SET status='CLOSED',data=json_set(data,'$.status','CLOSED','$.pnlR',-1,'$.closedAt','2026-12-08T00:00:00Z')").run();
  const after=await centralStatus(DB,now);assert.equal(after.totals.total,0);assert.equal(after.totals.closed??0,0);assert.equal(after.totals.netR??0,0);assert.equal(after.totals.maxDrawdownR,0);assert.equal(after.learning.length,0);
  sql.close();}
 {const {sql,DB,env}=fixture();await init(DB);
  // BTC has a live proven signal, so ETH may not open a demo trade.
  await run(DB,env,markets,'BTCUSD');await run(DB,env,[['ETHUSD','kraken','ETHUSD']],'BTCUSD',now+60000);
  const out=await centralStatus(DB,now+60000);assert.deepEqual(out.scans.map(r=>r.symbol).sort(),['BTCUSD','ETHUSD']);
  assert.equal(out.trades.filter(t=>t.demo).length,0);assert.equal(out.trades.filter(t=>!t.demo).length,1);
  sql.close();}
});

test('robot universe: top 30 refreshed hourly, open-trade markets kept, forex dropped, and the catalog ticker serves quotes',async()=>{
 const {sql,DB,env}=fixture();await init(DB);const now=Date.now();
 await DB.prepare('INSERT INTO gx8_catalog VALUES(1,?,?,?)').bind(JSON.stringify([['EURUSD','fx','EURUSD'],['GBPUSD','fx','GBPUSD'],['BTCUSD','kraken','XBTUSD']]),now-60000,'ready').run();
 await DB.prepare('INSERT INTO gx8_trades VALUES(?,?,?,?,?)').bind('t1','EURUSD','OPEN',now,'{}').run();
 const pairs={},ticks={};for(let i=0;i<40;i++){const c='C'+String(i).padStart(2,'0');pairs[c+'USD']={status:'online',wsname:c+'/USD'};ticks[c+'USD']={a:['1.01'],b:['1'],c:['1.005'],v:['0',String(1000+i)],p:['0','5'],h:['0','6'],l:['0','4']}}
 const urls=[];const fetcher=async u=>{urls.push(String(u));return String(u).includes('Ticker')?Response.json({error:[],result:ticks}):Response.json({error:[],result:pairs})};
 const seen=[];await runCentral(env,{proof,now,fetcher,analyze:async m=>{seen.push(m);return {state:'feed_error',detail:'x'}}});
 const cat=JSON.parse((await DB.prepare('SELECT markets FROM gx8_catalog WHERE id=1').first()).markets);
 assert.equal(cat.length,31);assert.ok(cat.some(m=>m[0]==='EURUSD'),'open trade kept');assert.ok(!cat.some(m=>m[0]==='GBPUSD'),'forex dropped');assert.equal(cat.filter(m=>m[1]==='kraken').length,30);
 assert.equal(urls.filter(u=>u.includes('biquote')).length,0);
 const before=urls.length;const q=await marketQuote(['C39USD','kraken','C39USD'],fetcher,now+1000);
 assert.equal(q.bid,1);assert.equal(urls.length,before,'quote came from the catalog ticker');
 await runCentral(env,{proof,now:now+120000,fetcher,analyze:async()=>({state:'feed_error',detail:'x'})});
 assert.equal(urls.length,before,'catalog not refetched within the hour');
 sql.close();
});

test('Trinity gets 30m candles: the feed knows the 30m step (without it Bias can never pass)', async () => {
  const { INTERVAL_MS } = await import('./gracex-core.mjs');
  assert.equal(INTERVAL_MS['30m'], 1_800_000);
  const { marketBars } = await import('./cloud-feed.mjs');
  let asked = null;
  const fetcher = async url => { asked ??= new URL(url?.url || String(url)); return new Response(JSON.stringify({ error: [], result: { XXBTZUSD: [], last: 0 } })); };
  await marketBars(['BTCUSD', 'kraken', 'XXBTZUSD'], '30m', fetcher, Date.now()).catch(() => {});
  assert.equal(asked?.searchParams.get('interval'), '30');
});

test('Trinity pipeline counts each skipped setup at the first check it failed', async () => {
  const { trinityFunnel } = await import('./central.mjs');
  const f = trinityFunnel([
    { action: 'skipped', reason: 'News: USD high-impact "CPI" at 13:30 UTC.' },
    { action: 'skipped', reason: 'Expired after 3 candles. Last check: Bias: 15m, 30m and 1h do not share one direction.' },
    { action: 'skipped', reason: 'Bias: Not all of 15m, 30m, 1h are Strong (ADX 30+).' },
    { action: 'skipped', reason: 'Confirm 6/8: misses POC 1h, Trend 4h.' },
    { action: 'skipped', reason: 'Limit reached: 4 Trinity trades open.' },
    { action: 'opened', reason: 'Paper position opened.' },
  ]);
  assert.equal(f.seen, 6); assert.equal(f.traded, 1);
  assert.deepEqual(f.steps.map(s => s.count), [6, 5, 3, 3, 2, 2, 2, 1]);
});
