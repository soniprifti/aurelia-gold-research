import {GRACEX,INTERVAL_MS,HIGHER_INTERVAL,SCAN_INTERVALS,automaticPaperPlan,dailyPaperLossGuard,paperCooldownUntil,managePaperTrade,autoPaperSignalSide,unifiedAutoPaperSide} from './gracex-core.mjs';
import {defaultMarkets,marketBars,marketQuote,discoverMarkets} from './cloud-feed.mjs';
import {deliver,validSubscription} from './webpush.mjs';
const run=(db,q,...a)=>db.prepare(q).bind(...a).run(), first=(db,q,...a)=>(a.length?db.prepare(q).bind(...a):db.prepare(q)).first(), all=async(db,q,...a)=>(await (a.length?db.prepare(q).bind(...a):db.prepare(q)).all()).results||[];
const parse=(s,f)=>{try{return JSON.parse(s)||f}catch{return f}};
const interval='5m',mode='trend',MAX_SUBSCRIBERS=12;
export async function init(db){
 for(const q of [
 'CREATE TABLE IF NOT EXISTS gx8_control(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL,updated_at INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS gx8_catalog(id INTEGER PRIMARY KEY CHECK(id=1),markets TEXT NOT NULL,checked_at INTEGER NOT NULL,state TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS gx8_scans(symbol TEXT PRIMARY KEY,checked_at INTEGER NOT NULL,bar_time INTEGER,state TEXT NOT NULL,detail TEXT,side TEXT)',
 'CREATE TABLE IF NOT EXISTS gx8_trades(id TEXT PRIMARY KEY,symbol TEXT NOT NULL,status TEXT NOT NULL,updated_at INTEGER NOT NULL,data TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS gx8_signals(id TEXT PRIMARY KEY,symbol TEXT NOT NULL,created_at INTEGER NOT NULL,data TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS gx8_subs(id TEXT PRIMARY KEY,token_hash TEXT NOT NULL,subscription TEXT NOT NULL,filter TEXT NOT NULL,updated_at INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS gx8_delivery(signal_id TEXT NOT NULL,subscriber TEXT NOT NULL,status TEXT NOT NULL,PRIMARY KEY(signal_id,subscriber))',
 'CREATE TABLE IF NOT EXISTS gx8_lock(id INTEGER PRIMARY KEY CHECK(id=1),until_at INTEGER NOT NULL,lease TEXT NOT NULL)'
 ]) await db.prepare(q).run();
 await db.prepare('INSERT OR IGNORE INTO gx8_control VALUES(1,1,0)').run();
}
export const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,'0')).join('');
export async function enroll(db,sub,token,filter='*',now=Date.now()){
 if(!validSubscription(sub)||! /^[A-Za-z0-9_-]{43}$/.test(token))throw Error('invalid_registration');
 const p=Uint8Array.from(atob(sub.keys.p256dh.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));await crypto.subtle.importKey('raw',p,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const id=await hash(sub.endpoint),tokenHash=await hash(token);const old=await first(db,'SELECT token_hash FROM gx8_subs WHERE id=?',id);
 if(old&&old.token_hash!==tokenHash)throw Error('registration_conflict');
 const clean=JSON.stringify({endpoint:sub.endpoint,keys:{p256dh:sub.keys.p256dh,auth:sub.keys.auth}});
 const f=filter==='*'?'*':Array.isArray(filter)&&filter.length&&filter.length<=50&&filter.every(s=>typeof s==='string'&&/^[A-Z0-9]{4,32}$/.test(s))?[...new Set(filter)].join(','):null;if(!f)throw Error('invalid_filter');
 const r=await run(db,`INSERT INTO gx8_subs(id,token_hash,subscription,filter,updated_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM gx8_subs WHERE id=? AND token_hash=?) OR (SELECT COUNT(*) FROM gx8_subs)<? ON CONFLICT(id) DO UPDATE SET subscription=excluded.subscription,filter=excluded.filter,updated_at=excluded.updated_at WHERE gx8_subs.token_hash=excluded.token_hash`,id,tokenHash,clean,f,now,id,tokenHash,MAX_SUBSCRIBERS);
 if(r.meta?.changes!==1)throw Error('registration_limit_or_conflict');return {ok:true,filter:f};
}
export async function subscriber(db,sub,token){if(!validSubscription(sub)||! /^[A-Za-z0-9_-]{43}$/.test(token))return null;return first(db,'SELECT * FROM gx8_subs WHERE id=? AND token_hash=?',await hash(sub.endpoint),await hash(token))}
export async function remove(db,sub,token){const r=await subscriber(db,sub,token);if(!r)throw Error('not_registered');await run(db,'DELETE FROM gx8_subs WHERE id=? AND token_hash=?',r.id,r.token_hash);return {ok:true}}
export async function analyzeMarketSet(m,{fetcher,now=Date.now()}={}){
 const intervals=[...SCAN_INTERVALS,'1d'];const fetched=await Promise.allSettled(intervals.map(i=>marketBars(m,i,fetcher,now)));
 const bad=fetched.findIndex(r=>r.status==='rejected');if(bad>=0){const code=fetched[bad].reason?.code||'unexpected';return {state:'feed_error',detail:intervals[bad]+': '+code};}
 const map=new Map(intervals.map((i,j)=>[i,fetched[j].value]));
 const fresh=(a,i)=>a.length>=40&&now-(a.at(-1).time+INTERVAL_MS[i])>=0&&now-(a.at(-1).time+INTERVAL_MS[i])<=INTERVAL_MS[i]+120000;
 if(intervals.some(i=>!fresh(map.get(i),i)))return {state:'stale_or_insufficient',detail:'Closed candle coverage incomplete'};
 let quote;try{quote=await marketQuote(m,fetcher)}catch(e){return {state:'feed_error',detail:'quote: '+(e.code||'unexpected')}}
 if(!GRACEX.quoteIsFresh(quote))return {state:'stale_or_closed',detail:'Quote not current'};
 try{
  const rows=SCAN_INTERVALS.map(i=>{const s=GRACEX.inspect(map.get(i),map.get(HIGHER_INTERVAL[i]),GRACEX.modelFor(i),i,HIGHER_INTERVAL[i]);return {interval:i,status:s?'ready':'insufficient',setup:s,watchSide:s?.watchSide||'none',signalSide:s?.signalSide||'none',biasSide:s?.bias==='bullish'?'long':s?.bias==='bearish'?'short':'none',qualityPassed:s?.quality?.passed===true}});
  const selected=rows.find(r=>r.interval===interval)?.setup;if(!selected)return {state:'insufficient_history',detail:'Strategy warmup'};
  const analysis={...selected,bars:map.get(interval)};
  const consensus=GRACEX.combineTimeframes(rows,{mode,selectedInterval:interval,analysis,quoteFresh:true});
  const side=unifiedAutoPaperSide(autoPaperSignalSide(analysis,mode),consensus.side);const model=GRACEX.modelFor(interval);
  const plan=automaticPaperPlan({...analysis,paperEntrySide:side},quote,{stopAtrMultiple:model.stopAtrMultiple,rewardRisk:model.rewardRisk});
  return {state:'ready',detail:consensus.reason,side,barTime:selected.lastClosedBar.time,plan,quote,bars:map.get(interval),higher:map.get(HIGHER_INTERVAL[interval])};
 }catch(e){return {state:'analysis_error',detail:e instanceof TypeError?'strategy_type_error':'strategy_exception'}}
}
async function getCatalog(db,now,fetcher){
 const old=await first(db,'SELECT * FROM gx8_catalog WHERE id=1');let markets=parse(old?.markets,defaultMarkets);
 if(!old||now-old.checked_at>=3600000){let discovered;try{discovered=await discoverMarkets(fetcher)}catch{discovered={markets:[],cryptoOK:false,fxOK:false}}
 const open=new Set((await all(db,"SELECT symbol FROM gx8_trades WHERE status='OPEN'")).map(r=>r.symbol));const by=new Map();for(const m of markets){if(open.has(m[0])||m[1]==='kraken'&&!discovered.cryptoOK||m[1]==='fx'&&!discovered.fxOK)by.set(m[0],m)}for(const m of discovered.markets)by.set(m[0],m);
 if(by.size)markets=[...by.values()];await run(db,'INSERT INTO gx8_catalog VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET markets=excluded.markets,checked_at=excluded.checked_at,state=excluded.state',JSON.stringify(markets),now,discovered.cryptoOK&&discovered.fxOK?'ready':'partial_or_fallback');}
 return markets;
}
async function fanout(db,env,signal,send){
 const subs=await all(db,'SELECT * FROM gx8_subs ORDER BY updated_at DESC LIMIT 12');let legacy;try{legacy=await first(db,'SELECT subscription FROM device WHERE id=1')}catch{}
 if(legacy){const s=parse(legacy.subscription,null);if(validSubscription(s)){const id=await hash(s.endpoint);if(!subs.some(r=>r.id===id))subs.push({id,subscription:legacy.subscription,filter:'*'})}}
 for(const row of subs){if(row.filter!=='*'&&!row.filter.split(',').includes(signal.symbol))continue;const claim=await run(db,'INSERT OR IGNORE INTO gx8_delivery VALUES(?,?,?)',signal.id,row.id,'claimed');if(claim.meta?.changes!==1)continue;
 let status='transport_error';try{const response=await send(parse(row.subscription,null),{type:'gracex-signal-v1',title:`GRACEX · ${signal.symbol} ${signal.side.toUpperCase()}`,body:`Confirmed five-timeframe paper signal · ${signal.entered?'central paper position opened':'entry held by risk controls'}. No real order.`,tag:signal.id},env);status=response.ok?'accepted':'http_'+response.status;if([404,410].includes(response.status)&&row.token_hash)await run(db,'DELETE FROM gx8_subs WHERE id=? AND token_hash=? AND updated_at=?',row.id,row.token_hash,row.updated_at)}catch{}
 await run(db,'UPDATE gx8_delivery SET status=? WHERE signal_id=? AND subscriber=?',status,signal.id,row.id);
 }
}
export async function runCentral(env,{now=Date.now(),fetcher,send=deliver,analyze=analyzeMarketSet,catalog=getCatalog}={}){
 const db=env.DB;if(!db)return;await init(db);const lease=crypto.randomUUID();const claim=await run(db,`INSERT INTO gx8_lock VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET until_at=excluded.until_at,lease=excluded.lease WHERE gx8_lock.until_at<=?`,now+90000,lease,now);if(claim.meta?.changes!==1)return;
 try{
  const markets=await catalog(db,now,fetcher);if(!markets.length)return;
  const scanned=new Map((await all(db,'SELECT symbol,checked_at,bar_time FROM gx8_scans')).map(r=>[r.symbol,r]));
  const opened=await all(db,"SELECT * FROM gx8_trades WHERE status='OPEN'");const openSymbols=new Set(opened.map(r=>r.symbol));
  // Alternate the oldest market overall with an open-position market to avoid starvation.
  const candidates=Math.floor(now/60000)%2===0&&markets.some(m=>openSymbols.has(m[0]))?markets.filter(m=>openSymbols.has(m[0])):markets;
  const m=[...candidates].sort((a,b)=>(scanned.get(a[0])?.checked_at||0)-(scanned.get(b[0])?.checked_at||0)||a[0].localeCompare(b[0]))[0];const symbol=m[0],prior=scanned.get(symbol);
  let result;try{result=await analyze(m,{fetcher,now})}catch{result={state:'analysis_error',detail:'unhandled_stage'}};
  const saveScan=()=>run(db,`INSERT INTO gx8_scans VALUES(?,?,?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET checked_at=excluded.checked_at,bar_time=COALESCE(excluded.bar_time,gx8_scans.bar_time),state=excluded.state,detail=excluded.detail,side=excluded.side`,symbol,now,result.barTime??null,result.state,result.detail||null,result.side||'none');
  if(result.state!=='ready'){await saveScan();return}
  // Manage central positions with the existing strategy's quote and trailing-stop logic. No stale quotes.
  for(const row of opened.filter(r=>r.symbol===symbol)){
   const t=parse(row.data,null);if(!t)continue;
   // Replay missed closed candles conservatively, with entries disabled, before the current quote.
   let next=t;const cursor=Number(t.lastManagedBar??t.signalAt);const entryTime=Date.parse(t.openedAt);
   const after=(result.bars||[]).filter(b=>b.time>cursor&&b.time>=entryTime);
   if(after.length&&result.higher?.length){const replay=GRACEX.replay(result.bars,result.higher,{interval,higherInterval:'15m',model:GRACEX.modelFor(interval),signalMode:mode,fromTime:Math.max(cursor,entryTime-1),initialPositions:[{...t,openedAt:entryTime}],allowEntries:false,maxOpenPositions:1});const x=replay.trades?.[0];if(x)next={...t,...x,openedAt:t.openedAt,closedAt:x.closedAt?new Date(x.closedAt).toISOString():null,lastManagedBar:result.barTime};}
   if(next.status==='OPEN'&&result.quote){const change=managePaperTrade(next,result.quote);if(change?.updates)next={...next,...change.updates};if(change?.exit)next={...next,...change.exit,exitReason:change.exit.reason,status:'CLOSED'};}
   await run(db,'UPDATE gx8_trades SET status=?,updated_at=?,data=? WHERE id=?',next.status,now,JSON.stringify(next),row.id);
  }
  const isNew=Number.isFinite(prior?.bar_time)&&result.barTime>prior.bar_time;const signalSide=['long','short'].includes(result.side);const control=await first(db,'SELECT enabled FROM gx8_control WHERE id=1');
  if(isNew&&signalSide&&control?.enabled===1){
   const id=`gx8-${symbol}-${interval}-${result.barTime}-${result.side}`;const existing=await first(db,'SELECT id FROM gx8_signals WHERE id=?',id);
   if(!existing){const journal=(await all(db,"SELECT data FROM gx8_trades WHERE status='OPEN' OR updated_at>=?",now-86400000)).map(r=>parse(r.data,{}));
    const mayEnter=result.plan&&!journal.some(t=>t.symbol===symbol&&t.status==='OPEN')&&!dailyPaperLossGuard(journal,2,now).paused&&result.barTime>=paperCooldownUntil(journal,symbol,interval);
    const signal={id,symbol,side:result.side,barTime:result.barTime,createdAt:now,entered:!!mayEnter,plan:result.plan||null};
    const statements=[db.prepare('INSERT OR IGNORE INTO gx8_signals VALUES(?,?,?,?)').bind(id,symbol,now,JSON.stringify(signal))];
    if(mayEnter){const t={...result.plan,id,symbol,interval,side:result.side,signalAt:result.barTime,openedAt:new Date(now).toISOString(),lastManagedBar:result.barTime,status:'OPEN',automatic:true,initialStop:result.plan.stop,initialRisk:result.plan.risk,riskPercentAtEntry:0.5,stopStage:'INITIAL',bestPrice:result.plan.entry};statements.push(db.prepare('INSERT OR IGNORE INTO gx8_trades VALUES(?,?,?,?,?)').bind(id,symbol,'OPEN',now,JSON.stringify(t)))}
    const changes=await db.batch(statements);if(changes[0]?.meta?.changes===1)await fanout(db,env,signal,send);
   }
  }
  await saveScan();
 }finally{await run(db,'UPDATE gx8_lock SET until_at=0 WHERE id=1 AND lease=?',lease)}
}
export async function centralStatus(db,now=Date.now()){
 await init(db);const control=await first(db,'SELECT enabled,updated_at FROM gx8_control WHERE id=1'),cat=await first(db,'SELECT * FROM gx8_catalog WHERE id=1');const markets=parse(cat?.markets,defaultMarkets);const scans=await all(db,'SELECT * FROM gx8_scans ORDER BY checked_at DESC');
 const trades=(await all(db,'SELECT data FROM gx8_trades ORDER BY updated_at DESC LIMIT 200')).map(r=>parse(r.data,{}));const signals=(await all(db,'SELECT data FROM gx8_signals ORDER BY created_at DESC LIMIT 50')).map(r=>parse(r.data,{}));
 const totals=await first(db,"SELECT COUNT(*) total,SUM(CASE WHEN status='OPEN' THEN 1 ELSE 0 END) open,SUM(CASE WHEN status='CLOSED' THEN 1 ELSE 0 END) closed,SUM(CASE WHEN status='CLOSED' AND json_extract(data,'$.pnlR')>0.05 THEN 1 ELSE 0 END) wins,SUM(CASE WHEN status='CLOSED' AND json_extract(data,'$.pnlR')< -0.05 THEN 1 ELSE 0 END) losses,SUM(CASE WHEN status='CLOSED' THEN json_extract(data,'$.pnlR') ELSE 0 END) netR FROM gx8_trades");
 const risk=await first(db,`WITH equity AS (SELECT id,json_extract(data,'$.closedAt') AS closedAt,SUM(COALESCE(json_extract(data,'$.pnlR'),0)) OVER(ORDER BY json_extract(data,'$.closedAt'),id ROWS UNBOUNDED PRECEDING) AS r FROM gx8_trades WHERE status='CLOSED'), peaks AS (SELECT r,MAX(r) OVER(ORDER BY closedAt,id ROWS UNBOUNDED PRECEDING) AS peak FROM equity) SELECT COALESCE(MAX(MAX(peak,0)-r),0) AS maxDrawdownR FROM peaks`);totals.maxDrawdownR=risk?.maxDrawdownR||0;
 return {enabled:control.enabled===1,catalog:cat?.state||'waiting',marketCount:markets.length,scannedCount:scans.filter(r=>markets.some(m=>m[0]===r.symbol)).length,markets:markets.map(m=>m[0]),scans:scans.filter(r=>markets.some(m=>m[0]===r.symbol)).slice(0,300),lastScan:scans[0]?.checked_at||null,totals,trades,signals,interval,mode,rotation:'one market per minute, open positions prioritized every other minute'};
}
export async function setEnabled(db,enabled){if(typeof enabled!=='boolean')throw Error('invalid_setting');await init(db);await run(db,'UPDATE gx8_control SET enabled=?,updated_at=? WHERE id=1',enabled?1:0,Date.now());return {ok:true,enabled}}
