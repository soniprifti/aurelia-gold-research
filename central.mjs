import {shadowAtFill,learningStatus} from './trinity-adapt.mjs';
import {captureTrinityEntry,gradeTrinityClose,TRINITY_EVIDENCE_VERSION} from './trinity-evidence.mjs';
import {potentialSetup,confirmationSnapshot,withSignalStatus,alertPayload} from './signal-flow.mjs';
import {GRACEX,spreadTooWide,INTERVAL_MS,HIGHER_INTERVAL,SCAN_INTERVALS,automaticPaperPlan,paperCooldownUntil,managePaperTrade,quoteMidpoint,autoPaperSignalSide,unifiedAutoPaperSide} from './gracex-core.mjs';
import {learnFromTrade,applyLearning} from './learning.mjs';
import {defaultMarkets,marketBars,marketQuote,discoverMarkets,CRYPTO_LIMIT} from './cloud-feed.mjs';
import {deliver,validSubscription} from './webpush.mjs';
import {trendWave} from './install-source/scanners/trendwave.js';
import {detectChartPattern} from './install-source/scanners/patterns.js';
import {STRATEGIES,context} from './install-source/scanners/strategies.js';
import {PROOF} from './install-source/scanners/scanner-proof.js';
import {preset} from './install-source/scanners/presets.js';
import {TRINITY,liveView,trinityRead,trinityStep,exitsOf,newsBlock,currenciesOf} from './install-source/scanners/trinity.js';
const SCANNER_NAMES={flow:'GraceX Flow',sniper:'Sniper',squeeze:'Squeeze',reversal:'Reversal'};
// A scanner that passed its backtest on this coin and timeframe, firing on its latest closed candle,
// is a GraceX signal too, while price is still within half the risk of the scanner's entry.
// Larger timeframes are checked first. Markets are scanned in rotation, so this catches signals the
// exact-close check would miss. demo=true looks only at scanners NOT proven there (demo trades).
export function provenScannerSignal(symbol,map,price,now,proof=PROOF,demo=false){
 const sym=String(symbol).replace('XBT','BTC');
 for(const iv of ['1h','15m','5m']){
  const step=INTERVAL_MS[iv],bars=(map.get(iv)||[]).filter(b=>!b.isOpen&&b.time+step<=now),last=bars.at(-1);
  if(!last||now-last.time-step>=step||bars.length<90)continue;
  for(const name of Object.keys(SCANNER_NAMES)){
   const row=proof.results?.[sym+'|'+iv+'|'+name];if((row?.[0]===1)===demo)continue;
   const p=row?.[6]==='pdf'?preset(step):null;
   const signal=name==='flow'?trendWave(bars,step,Infinity,now,p).signal:STRATEGIES[name](bars,bars.length-1,context(bars,p)).signal;
   if(signal?.at===last.time&&Math.abs(price-signal.entry)<=.5*Math.abs(signal.entry-signal.stop))return {name,label:SCANNER_NAMES[name],interval:iv,signal,netR:row?.[3]??null,trades:row?.[1]??0,winRate:row?.[2]??0,...(demo?{demo:true}:{})};
  }
 }
 return null;
}
// Paper trades only on markets where at least one scanner passed the backtest with trading cost.
export const provenMarket=(symbol,proof=PROOF)=>Object.entries(proof.results||{}).some(([k,v])=>v[0]===1&&k.startsWith(String(symbol).replace('XBT','BTC')+'|'));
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
 'CREATE INDEX IF NOT EXISTS gx8_signals_by_symbol ON gx8_signals(symbol,created_at DESC)',
 'CREATE TABLE IF NOT EXISTS gx9_alert_prefs(id TEXT PRIMARY KEY,token_hash TEXT NOT NULL,heads_up INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS gx10_home_preview(id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS gx13_learning(symbol TEXT PRIMARY KEY,data TEXT NOT NULL,updated_at INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS gx9_watches(id TEXT PRIMARY KEY,symbol TEXT NOT NULL,expires_at INTEGER NOT NULL,data TEXT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS gx9_watches_expiry ON gx9_watches(expires_at)',
 'CREATE TABLE IF NOT EXISTS gx11_followups(symbol TEXT PRIMARY KEY,due_at INTEGER NOT NULL)',
 'CREATE INDEX IF NOT EXISTS gx11_followups_due ON gx11_followups(due_at)',
 'CREATE TABLE IF NOT EXISTS gx12_scan_log(symbol TEXT NOT NULL,checked_at INTEGER NOT NULL,bar_time INTEGER,state TEXT NOT NULL,detail TEXT,side TEXT,PRIMARY KEY(symbol,checked_at))',
 'CREATE INDEX IF NOT EXISTS gx12_scan_log_time ON gx12_scan_log(checked_at)',
 'CREATE TABLE IF NOT EXISTS gx13_health(id INTEGER PRIMARY KEY CHECK(id=1),down_since INTEGER)',
 'CREATE TABLE IF NOT EXISTS gx15_trinity(id TEXT PRIMARY KEY,symbol TEXT NOT NULL,at INTEGER NOT NULL,data TEXT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS gx15_trinity_at ON gx15_trinity(at DESC)',
 'CREATE TABLE IF NOT EXISTS gx15_news(id INTEGER PRIMARY KEY CHECK(id=1),checked_at INTEGER NOT NULL,fetched_at INTEGER NOT NULL,data TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS gx8_lock(id INTEGER PRIMARY KEY CHECK(id=1),until_at INTEGER NOT NULL,lease TEXT NOT NULL)'
 ]) await db.prepare(q).run();
 await db.prepare('INSERT OR IGNORE INTO gx8_control VALUES(1,1,0)').run();
}
export const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,'0')).join('');
export async function enroll(db,sub,token,filter='*',now=Date.now(),headsUp=false){
 if(!validSubscription(sub)||! /^[A-Za-z0-9_-]{43}$/.test(token))throw Error('invalid_registration');
 const p=Uint8Array.from(atob(sub.keys.p256dh.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));await crypto.subtle.importKey('raw',p,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const id=await hash(sub.endpoint),tokenHash=await hash(token);const old=await first(db,'SELECT token_hash FROM gx8_subs WHERE id=?',id);
 if(old&&old.token_hash!==tokenHash)throw Error('registration_conflict');
 const clean=JSON.stringify({endpoint:sub.endpoint,keys:{p256dh:sub.keys.p256dh,auth:sub.keys.auth}});
 const f=filter==='*'?'*':Array.isArray(filter)&&filter.length&&filter.length<=50&&filter.every(s=>typeof s==='string'&&/^[A-Z0-9]{4,32}$/.test(s))?[...new Set(filter)].join(','):null;if(!f)throw Error('invalid_filter');
 const r=await run(db,`INSERT INTO gx8_subs(id,token_hash,subscription,filter,updated_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM gx8_subs WHERE id=? AND token_hash=?) OR (SELECT COUNT(*) FROM gx8_subs)<? ON CONFLICT(id) DO UPDATE SET subscription=excluded.subscription,filter=excluded.filter,updated_at=excluded.updated_at WHERE gx8_subs.token_hash=excluded.token_hash`,id,tokenHash,clean,f,now,id,tokenHash,MAX_SUBSCRIBERS);
 if(r.meta?.changes!==1)throw Error('registration_limit_or_conflict');
 await run(db,`INSERT INTO gx9_alert_prefs VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash,heads_up=excluded.heads_up`,id,tokenHash,headsUp===true?1:0);
 return {ok:true,filter:f,headsUp:headsUp===true};
}
export async function subscriber(db,sub,token){if(!validSubscription(sub)||! /^[A-Za-z0-9_-]{43}$/.test(token))return null;return first(db,'SELECT s.*,COALESCE(p.heads_up,0) AS heads_up FROM gx8_subs s LEFT JOIN gx9_alert_prefs p ON p.id=s.id AND p.token_hash=s.token_hash WHERE s.id=? AND s.token_hash=?',await hash(sub.endpoint),await hash(token))}
export async function remove(db,sub,token){const r=await subscriber(db,sub,token);if(!r)throw Error('not_registered');await db.batch([db.prepare('DELETE FROM gx8_subs WHERE id=? AND token_hash=?').bind(r.id,r.token_hash),db.prepare('DELETE FROM gx9_alert_prefs WHERE id=? AND token_hash=?').bind(r.id,r.token_hash)]);return {ok:true}}
// One GraceX read per timeframe (1m-4h), each against its higher timeframe. Shared by the robot and consensus-lab.mjs.
export const timeframeRows=(map,fresh=()=>true)=>SCAN_INTERVALS.map(i=>{const s=GRACEX.inspect(map.get(i),map.get(HIGHER_INTERVAL[i]),GRACEX.modelFor(i),i,HIGHER_INTERVAL[i]);return {interval:i,status:s&&fresh(map.get(i),i)?'ready':'insufficient',setup:s,watchSide:s?.watchSide||'none',signalSide:s?.signalSide||'none',biasSide:s?.bias==='bullish'?'long':s?.bias==='bearish'?'short':'none',qualityPassed:s?.quality?.passed===true}});
export async function analyzeMarketSet(m,{fetcher,now=Date.now()}={}){
 const intervals=[...SCAN_INTERVALS,'1d','30m'];const fetched=await Promise.allSettled(intervals.map(i=>marketBars(m,i,fetcher,now)));
 // A 1m feed gap must not block the 5m-1d analysis; combineTimeframes treats 1m as optional. 30m is Trinity only.
 const optional=new Set(['1m','30m']);
 const bad=fetched.findIndex((r,j)=>r.status==='rejected'&&!optional.has(intervals[j]));if(bad>=0){const code=fetched[bad].reason?.code||'unexpected';return {state:'feed_error',detail:intervals[bad]+': '+code};}
 const map=new Map(intervals.map((i,j)=>[i,fetched[j].status==='fulfilled'?fetched[j].value:[]]));
 const fresh=(a,i)=>a.length>=40&&now-(a.at(-1).time+INTERVAL_MS[i])>=0&&now-(a.at(-1).time+INTERVAL_MS[i])<=INTERVAL_MS[i]+120000;
 if(intervals.some(i=>!optional.has(i)&&!fresh(map.get(i),i)))return {state:'stale_or_insufficient',detail:'Closed candle coverage incomplete'};
 let quote;try{quote=await marketQuote(m,fetcher,now)}catch(e){return {state:'feed_error',detail:'quote: '+(e.code||'unexpected')}}
 if(!GRACEX.quoteIsFresh(quote))return {state:'stale_or_closed',detail:'Quote not current'};
 try{
  const rows=timeframeRows(map,fresh);
  const selected=rows.find(r=>r.interval===interval)?.setup;if(!selected)return {state:'insufficient_history',detail:'Strategy warmup'};
  const analysis={...selected,bars:map.get(interval)};
  const consensus=GRACEX.combineTimeframes(rows,{mode,selectedInterval:interval,analysis,quoteFresh:true});
  const model=GRACEX.modelFor(interval),wide=spreadTooWide(quote,Number(analysis.atr)*model.stopAtrMultiple);
  const side=wide?'none':unifiedAutoPaperSide(autoPaperSignalSide(analysis,mode),consensus.side);
  const plan=automaticPaperPlan({...analysis,paperEntrySide:side},quote,{stopAtrMultiple:model.stopAtrMultiple,rewardRisk:model.rewardRisk});
  // Use actual exchange volume only; FX tick volume is not equivalent.
  const wave=m[1]==='kraken'?trendWave(analysis.bars,INTERVAL_MS[interval],Infinity,now):null;
  const pattern=wave?detectChartPattern(analysis.bars,INTERVAL_MS[interval],Infinity,now):null;
  const waveSide=wave?.signal?.side==='BUY'?'long':wave?.signal?.side==='SELL'?'short':'none';
  const patternAligned=pattern?.status==='confirmed'&&pattern.direction===(waveSide==='long'?1:-1);
  const waveResearch=waveSide!=='none'&&patternAligned&&(!['long','short'].includes(side)||side===waveSide)?{side:waveSide,signal:wave.signal,pattern,checks:wave.checks,reason:wave.reason+' Confirmed '+pattern.bias+' '+pattern.pattern+'.'}:null;
  let confirmation=side==='none'?null:confirmationSnapshot(rows,consensus,analysis.bars,side);
  let scannerSide=side,scannerPlan=plan,demo=null;
  const scannerTrade=hit=>{
   const d=hit?.signal.side==='BUY'?1:-1,risk=hit?Math.abs(hit.signal.entry-hit.signal.stop):0;
   if(!hit||!(risk>0)||spreadTooWide(quote,risk))return null;
   const s=d>0?'long':'short',entry=Number(d>0?quote.ask:quote.bid);
   if(!(entry>0&&entry-d*risk>0))return null;
   const record=hit.netR===null?'No backtest on this coin and timeframe.':'Backtest with 0.2% cost: '+(hit.netR>0?'+':'')+hit.netR+'R over '+hit.trades+' trades, '+Math.round(hit.winRate*100)+'% wins.';
   return {side:s,plan:{side:s,entry,stop:entry-d*risk,target:entry+d*2*risk,risk,rewardRisk:2,stopAtrMultiple:Number(analysis.atr)>0?risk/Number(analysis.atr):null},
    confirmation:{...confirmationSnapshot(rows,{reason:''},analysis.bars,s),scanner:hit.label,scannerInterval:hit.interval,scannerAt:hit.signal.at,...(hit.demo?{demo:true}:{}),
     reason:hit.demo?'DEMO. '+hit.label+' fired on the '+hit.interval+' close, but it is not proven here. '+record+' Not counted in results.':hit.label+' fired on the '+hit.interval+' close. Proven on this coin and timeframe. '+record}};
  };
  if(side==='none'&&m[1]==='kraken'){
   const mid=quoteMidpoint(quote),proven=scannerTrade(provenScannerSignal(m[0],map,mid,now));
   if(proven){scannerSide=proven.side;scannerPlan=proven.plan;confirmation=proven.confirmation;}
   else demo=scannerTrade(provenScannerSignal(m[0],map,mid,now,PROOF,true));
  }
  if(confirmation&&waveResearch?.side===side){
   confirmation.reason+=' TrendWave: '+waveResearch.reason;
   confirmation.trendWave=waveResearch;
  }
  return {state:'ready',frames:m[1]==='kraken'?Object.fromEntries(map):null,detail:wide&&consensus.side!=='none'?'Spread is too wide for a safe stop.':consensus.side!=='none'&&side==='none'?'Timeframes aligned; the 5-minute close did not confirm.':consensus.reason,followAligned:!wide&&consensus.side!=='none',side:scannerSide,demo,barTime:selected.lastClosedBar.time,plan:scannerPlan,quote,bars:map.get(interval),higher:map.get(HIGHER_INTERVAL[interval]),watch:wide?null:potentialSetup({analysis,consensus,quote,model,now}),watchChecks:rows.map(row=>({interval:row.interval,aligned:row.watchSide===consensus.side})),confirmation,waveResearch};
 }catch(e){return {state:'analysis_error',detail:e instanceof TypeError?'strategy_type_error':'strategy_exception'}}
}
// Robot universe: top CRYPTO_LIMIT crypto by 24h USD volume, refreshed hourly, plus any market with an open paper trade.
async function getCatalog(db,now,fetcher){
 const old=await first(db,'SELECT * FROM gx8_catalog WHERE id=1');let markets=parse(old?.markets,defaultMarkets);
 if(!old||now-old.checked_at>=3600000||!String(old.state).startsWith('top')){let discovered;try{discovered=await discoverMarkets(fetcher,now)}catch{discovered={markets:[],cryptoOK:false}}
 const open=new Set((await all(db,"SELECT symbol FROM gx8_trades WHERE status='OPEN'")).map(r=>r.symbol));const by=new Map();
 const fallback=discovered.cryptoOK?[]:markets.filter(m=>m[1]==='kraken').slice(0,CRYPTO_LIMIT);
 for(const m of markets)if(open.has(m[0]))by.set(m[0],m);for(const m of [...fallback,...discovered.markets])by.set(m[0],m);
 if(by.size)markets=[...by.values()];await run(db,'INSERT INTO gx8_catalog VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET markets=excluded.markets,checked_at=excluded.checked_at,state=excluded.state',JSON.stringify(markets),now,discovered.cryptoOK?'top':'top_fallback');}
 return markets;
}
async function fanout(db,env,signal,send){
 const subs=await all(db,'SELECT s.*,COALESCE(p.heads_up,0) AS heads_up FROM gx8_subs s LEFT JOIN gx9_alert_prefs p ON p.id=s.id AND p.token_hash=s.token_hash ORDER BY s.updated_at DESC LIMIT 12');let legacy;try{legacy=await first(db,'SELECT subscription FROM device WHERE id=1')}catch{}
 if(legacy){const s=parse(legacy.subscription,null);if(validSubscription(s)){const id=await hash(s.endpoint);if(!subs.some(r=>r.id===id))subs.push({id,subscription:legacy.subscription,filter:'*'})}}
 const targets=subs.filter(row=>signal.stage==='health'||(signal.stage!=='watch'||row.heads_up===1)&&(row.filter==='*'||row.filter.split(',').includes(signal.symbol)));
 if(!targets.length)return;
 const claimed=await db.batch(targets.map(row=>db.prepare('INSERT OR IGNORE INTO gx8_delivery VALUES(?,?,?)').bind(signal.id,row.id,'claimed')));
 const pending=targets.filter((_,i)=>claimed[i]?.meta?.changes===1),updates=[];
 for(let i=0;i<pending.length;i+=3){
  await Promise.all(pending.slice(i,i+3).map(async row=>{
   let status='transport_error';
   try{const response=await send(parse(row.subscription,null),signal.payload||alertPayload(signal),env);
    status=response.ok?'accepted':'http_'+response.status;
    if([404,410].includes(response.status)&&row.token_hash)updates.push(db.prepare('DELETE FROM gx8_subs WHERE id=? AND token_hash=? AND updated_at=?').bind(row.id,row.token_hash,row.updated_at));
   }catch{}
   updates.push(db.prepare('UPDATE gx8_delivery SET status=? WHERE signal_id=? AND subscriber=?').bind(status,signal.id,row.id));
  }));
 }
 if(updates.length)await db.batch(updates);
}
// Equivalent to sorting by last check then symbol, without copying/sorting the catalog.
export function oldestMarket(markets,scanned,{only=null,skip=null}={}){
 let chosen,oldest;
 for(const market of markets){
  const symbol=market[0];if(symbol===skip||only&&!only.has(symbol))continue;
  const checked=scanned.get(symbol)?.checked_at||0;
  if(!chosen||checked<oldest||checked===oldest&&symbol.localeCompare(chosen[0])<0){chosen=market;oldest=checked;}
 }
 return chosen;
}
// Each cron run scans up to SCAN_PER_RUN markets: first any market unchecked for 6+ minutes, then due
// follow-ups, then the longest-unchecked. 30 markets at 5 per minute (7 candle sets + quote each) re-checks each one every 6 minutes.
export const SCAN_PER_RUN=5,MAX_SUBREQUESTS=45,MARKET_SUBREQUESTS=8,PUSH_RESERVE=2,RECHECK_MS=6*60000;
export function scanQueue(markets,scanned,due=[],now=Date.now(),size=SCAN_PER_RUN){
 const age=m=>now-(scanned.get(m[0])?.checked_at||0),oldest=[...markets].sort((a,b)=>age(b)-age(a)||a[0].localeCompare(b[0]));
 const dueSet=new Set(due),out=new Map(),add=m=>{if(out.size<size&&!out.has(m[0]))out.set(m[0],m);};
 for(const m of oldest)if(age(m)>=RECHECK_MS)add(m);
 for(const m of markets)if(dueSet.has(m[0]))add(m);
 for(const m of oldest)add(m);
 return [...out.values()];
}
export async function runCentral(env,{now=Date.now(),fetcher,send=deliver,analyze=analyzeMarketSet,catalog=getCatalog,proof=PROOF,main='trinity'}={}){
 // main 'trinity': Trinity is the only strategy that opens trades; 'legacy' runs the old core rule and scanners.
 // Every outbound request (feeds and push) is counted against MAX_SUBREQUESTS.
 let used=0;const base=fetcher||((u,o)=>fetch(u,o)),counted=(u,o)=>used>=MAX_SUBREQUESTS-PUSH_RESERVE?Promise.reject(new TypeError('subrequest_budget')):(used++,base(u,o)),push=(...a)=>{used++;return send(...a)};
 const db=env.DB;if(!db)return;await init(db);const lease=crypto.randomUUID();const claim=await run(db,`INSERT INTO gx8_lock VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET until_at=excluded.until_at,lease=excluded.lease WHERE gx8_lock.until_at<=?`,now+90000,lease,now);if(claim.meta?.changes!==1)return;
 try{
  const markets=await catalog(db,now,counted);if(!markets.length)return;
  const scanned=new Map((await all(db,'SELECT symbol,checked_at,bar_time,state FROM gx8_scans')).map(r=>[r.symbol,r]));
  const opened=await all(db,"SELECT * FROM gx8_trades WHERE status='OPEN'");
  const news=main==='trinity'?await trinityNews(db,counted,now):null;
  // A due setup has one candle to confirm, so it goes first.
  const followups=await all(db,`WITH q AS (
   SELECT symbol,expires_at AS due_at,0 AS stage FROM gx9_watches WHERE expires_at<=? AND expires_at>?
   UNION ALL
   SELECT symbol,due_at,1 AS stage FROM gx11_followups WHERE due_at<=? AND due_at>?
  ) SELECT q.symbol,q.due_at FROM q LEFT JOIN gx8_scans s ON s.symbol=q.symbol
   WHERE s.checked_at IS NULL OR s.checked_at<q.due_at OR (s.state!='ready' AND s.checked_at<?)
   ORDER BY q.due_at,q.stage,q.symbol LIMIT 24`,
   now,now-INTERVAL_MS[interval],now,now-INTERVAL_MS[interval],now-90000);
  for(const m of scanQueue(markets,scanned,followups.map(r=>r.symbol),now)){
   // Stay under the subrequest budget: never start a market that could cross it.
   if(used+MARKET_SUBREQUESTS+PUSH_RESERVE>MAX_SUBREQUESTS)break;
   await scanOne(m);
  }
  async function scanOne(m){
  const symbol=m[0],prior=scanned.get(symbol);
  let result;try{result=await analyze(m,{fetcher:counted,now})}catch{result={state:'analysis_error',detail:'unhandled_stage'}};
  const saveScan=()=>run(db,`INSERT INTO gx8_scans VALUES(?,?,?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET checked_at=excluded.checked_at,bar_time=COALESCE(excluded.bar_time,gx8_scans.bar_time),state=excluded.state,detail=excluded.detail,side=excluded.side`,symbol,now,result.barTime??null,result.state,result.detail||null,result.side||'none')
   // History for Phase 0 research; gx8_scans keeps only the latest row per market. 7-day window keeps D1 small.
   .then(()=>run(db,'INSERT OR IGNORE INTO gx12_scan_log VALUES(?,?,?,?,?,?)',symbol,now,result.barTime??null,result.state,result.detail||null,result.side||'none'))
   .then(()=>run(db,'DELETE FROM gx12_scan_log WHERE checked_at<?',now-7*86400000));
  if(result.state!=='ready'){await saveScan();return}
  // Demo mode: only while no proven-market signal is active anywhere.
  if(result.demo&&!['long','short'].includes(result.side)&&!(await all(db,'SELECT data FROM gx8_signals WHERE created_at>?',now-86400000)).some(r=>{const x=parse(r.data,{});return !x.demo&&!x.test&&x.stage!=='watch'&&!x.archivedAt&&now<x.expiresAt;}))
   result={...result,side:result.demo.side,plan:result.demo.plan,confirmation:result.demo.confirmation};
  const candles=(result.bars||[]).slice(-30).map(({time,open,high,low,close})=>({time,open,high,low,close}));
  const price=quoteMidpoint(result.quote);
  if(price!==null&&candles.length>1){
   const preview={symbol,price,candles,checkedAt:now,reason:result.detail||'',interval};
   await run(db,'INSERT INTO gx10_home_preview VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',JSON.stringify(preview));
  }
  // Manage central positions with the existing strategy's quote and trailing-stop logic. No stale quotes.
  for(const row of opened.filter(r=>r.symbol===symbol)){
   const t=parse(row.data,null);if(!t||['highwin','trinity'].includes(t.strategy))continue;
   // Replay missed closed candles conservatively, with entries disabled, before the current quote.
   let next=t;const cursor=Number(t.lastManagedBar??t.signalAt);const entryTime=Date.parse(t.openedAt);
   const after=(result.bars||[]).filter(b=>b.time>cursor&&b.time>=entryTime);
   if(after.length&&result.higher?.length){const replay=GRACEX.replay(result.bars,result.higher,{interval,higherInterval:'15m',model:GRACEX.modelFor(interval),signalMode:mode,fromTime:Math.max(cursor,entryTime-1),initialPositions:[{...t,openedAt:entryTime}],allowEntries:false,maxOpenPositions:1});const x=replay.trades?.[0];if(x)next={...t,...x,openedAt:t.openedAt,closedAt:x.closedAt?new Date(x.closedAt).toISOString():null,lastManagedBar:result.barTime};}
   if(next.status==='OPEN'&&result.quote){const change=managePaperTrade(next,result.quote);if(change?.updates)next={...next,...change.updates};if(change?.exit)next={...next,...change.exit,exitReason:change.exit.reason,status:'CLOSED'};}
   const closed=t.status==='OPEN'&&next.status==='CLOSED';
   await run(db,'UPDATE gx8_trades SET status=?,updated_at=?,data=? WHERE id=?',next.status,now,JSON.stringify(next),row.id);
   // Learn from every closed paper trade; this changes how the next trade on this market is placed.
   if(closed&&!next.demo){const old=await first(db,'SELECT data FROM gx13_learning WHERE symbol=?',symbol);await run(db,'INSERT INTO gx13_learning VALUES(?,?,?) ON CONFLICT(symbol) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at',symbol,JSON.stringify(learnFromTrade(parse(old?.data,null),next)),now);}
  }
  if(main==='trinity'){if(result.frames)await trinityScan(db,env,symbol,result,now,{enabled:(await first(db,'SELECT enabled FROM gx8_control WHERE id=1'))?.enabled===1,send:push,news});await saveScan();return;}
  const age=now-(result.barTime+INTERVAL_MS[interval]);
  // An unseen market can record the actual latest close, not an old candle on startup.
  const firstFresh=!Number.isFinite(prior?.bar_time)&&Boolean(result.confirmation&&result.plan)&&age>=0&&age<=90000;
  const validWindow=age>=0&&age<INTERVAL_MS[interval];
  const isNew=validWindow&&(Number.isFinite(prior?.bar_time)?result.barTime>prior.bar_time:firstFresh);const signalSide=['long','short'].includes(result.side);const control=await first(db,'SELECT enabled FROM gx8_control WHERE id=1');
  const recentSignals=await all(db,'SELECT id,data FROM gx8_signals WHERE symbol=? AND created_at>? ORDER BY created_at DESC',symbol,now-INTERVAL_MS[interval]);
  for(const row of recentSignals){
   const old=parse(row.data,{});
   if(old.archivedAt||!(now<old.expiresAt))continue;
   const mark=Number(old.side==='long'?result.quote?.bid:result.quote?.ask);
   const stopped=Number.isFinite(old.plan?.stop)&&mark>0&&(old.side==='long'?mark<=old.plan.stop:mark>=old.plan.stop);
   const opposite=isNew&&signalSide&&result.side!==old.side;
   if(stopped||opposite)await run(db,'UPDATE gx8_signals SET data=? WHERE id=?',JSON.stringify({...old,archivedAt:now,archiveReason:stopped?'Price reached the original paper stop.':'A new confirmed signal pointed the other way.'}),row.id);
  }
  if(isNew&&signalSide&&control?.enabled===1){
   const id=`gx8-${symbol}-${result.confirmation?.scannerInterval||interval}-${result.confirmation?.scannerAt||result.barTime}-${result.side}`;const existing=await first(db,'SELECT id FROM gx8_signals WHERE id=?',id);
   if(!existing){const journal=(await all(db,"SELECT data FROM gx8_trades WHERE status='OPEN' OR updated_at>=?",now-86400000)).map(r=>parse(r.data,{}));
    const isDemo=result.confirmation?.demo===true,book=isDemo?journal:journal.filter(t=>!t.demo);
    const lesson=parse((await first(db,'SELECT data FROM gx13_learning WHERE symbol=?',symbol))?.data,null);if(result.plan&&!isDemo)result.plan=applyLearning(result.plan,lesson,result.quote);
    // Real paper trades only on markets proven with trading cost; demo trades never block them.
    const mayEnter=result.plan&&(isDemo||provenMarket(symbol,proof))&&!book.some(t=>t.symbol===symbol&&t.status==='OPEN')&&result.barTime>=paperCooldownUntil(book,symbol,interval);
    const signal={id,symbol,side:result.side,barTime:result.barTime,createdAt:now,expiresAt:Math.max(now,result.barTime+2*INTERVAL_MS[interval]),entered:!!mayEnter,plan:result.plan||null,...result.confirmation};
    const statements=[db.prepare('INSERT OR IGNORE INTO gx8_signals VALUES(?,?,?,?)').bind(id,symbol,now,JSON.stringify(signal))];
    if(mayEnter){const t={...result.plan,id,symbol,interval,side:result.side,signalAt:result.barTime,openedAt:new Date(now).toISOString(),lastManagedBar:result.barTime,status:'OPEN',automatic:true,...(isDemo?{demo:true}:{}),initialStop:result.plan.stop,initialRisk:result.plan.risk,riskPercentAtEntry:0.5,paperRiskUsd:25,stopStage:'INITIAL',bestPrice:result.plan.entry};statements.push(db.prepare('INSERT OR IGNORE INTO gx8_trades VALUES(?,?,?,?,?)').bind(id,symbol,'OPEN',now,JSON.stringify(t)))}
    const changes=await db.batch(statements);if(changes[0]?.meta?.changes===1)await fanout(db,env,signal,push);
   }
  }
  // Optional paper-research alerts only. No automatic positions or production activation.
  const wave=result.waveResearch;
  if(env.GRACEX_TRENDWAVE_PILOT==='1'&&wave&&wave.side!==result.side&&control?.enabled===1&&validWindow&&wave.signal.at===result.barTime&&(!Number.isFinite(prior?.bar_time)?age<=90000:result.barTime>prior.bar_time)){
   const w=wave.signal,mark=quoteMidpoint(result.quote),risk=Math.abs(w.entry-w.stop),d=wave.side==='long'?1:-1;
   // A delayed or already invalidated quote must not generate a fresh alert.
   if(mark!==null&&risk>0&&d*(mark-w.stop)>0&&d*(w.tp1-mark)>0&&Math.abs(mark-w.entry)<=risk*.25){
    const id=`gx8-wave-${symbol}-${interval}-${result.barTime}-${wave.side}`;
    const signal={id,symbol,side:wave.side,barTime:result.barTime,createdAt:now,expiresAt:result.barTime+2*INTERVAL_MS[interval],entered:false,strategy:'TrendWave',plan:{entry:w.entry,stop:w.stop,target:w.tp2,tp1:w.tp1,tp2:w.tp2,risk},reason:wave.reason,candles,trendWave:wave,checks:[]};
    const claim=await run(db,'INSERT OR IGNORE INTO gx8_signals VALUES(?,?,?,?)',id,symbol,now,JSON.stringify(signal));
    if(claim.meta?.changes===1)await fanout(db,env,signal,push);
   }
  }
  // Same closed candle may be scanned more than once as price nears the trigger.
  // The watch is informational and never changes the baseline entry decision.
  const watch=result.watch;
  if(watch&&now<watch.expiresAt&&control?.enabled===1&&!(isNew&&signalSide)){
   const id=`gx9-watch-${symbol}-${watch.barTime}-${watch.side}`;
   const message={...watch,id,symbol,interval,stage:'watch',createdAt:now,candles,checks:result.watchChecks};
   const claim=await run(db,'INSERT OR IGNORE INTO gx9_watches VALUES(?,?,?,?)',id,symbol,watch.expiresAt,JSON.stringify(message));
   if(claim.meta?.changes===1)await fanout(db,env,message,push);
  }
  await run(db,'DELETE FROM gx9_watches WHERE expires_at<?',now-86400000);
  const nextClose=result.barTime+2*INTERVAL_MS[interval];
  if(validWindow&&result.followAligned&&!signalSide&&control?.enabled===1){
   await run(db,'INSERT INTO gx11_followups VALUES(?,?) ON CONFLICT(symbol) DO UPDATE SET due_at=excluded.due_at',symbol,nextClose);
  }else{
   await run(db,'DELETE FROM gx11_followups WHERE symbol=?',symbol);
  }
  await saveScan();
  return !signalSide&&!watch;
  }
 }finally{try{await scannerHealth(db,env,now,push)}catch{}await run(db,'UPDATE gx8_lock SET until_at=0 WHERE id=1 AND lease=?',lease)}
}
export const TRINITY_MODE='PAPER',NEWS_URL='https://nfs.faireconomy.media/ff_calendar_thisweek.json';
// Forex Factory's weekly calendar (high-impact events only), fetched at most once an hour; after a failed
// fetch, again in 10 minutes. A copy older than 24 hours is not used: trades are then blocked.
export async function trinityNews(db,fetcher,now){
 const row=await first(db,'SELECT checked_at,fetched_at,data FROM gx15_news WHERE id=1');
 if(!row||now-row.checked_at>=3600000){
  let events=null;try{const r=await fetcher(NEWS_URL,{headers:{accept:'application/json'}});if(r.ok){const j=await r.json();if(Array.isArray(j))events=j.filter(e=>e?.impact==='High').map(({title,country,date,impact})=>({title,country,date,impact}));}}catch{}
  if(events){await run(db,'INSERT INTO gx15_news VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET checked_at=excluded.checked_at,fetched_at=excluded.fetched_at,data=excluded.data',now,now,JSON.stringify(events));return events;}
  await run(db,"INSERT INTO gx15_news VALUES(1,?,0,'null') ON CONFLICT(id) DO UPDATE SET checked_at=excluded.checked_at",now-3000000);
 }
 const cached=await first(db,'SELECT fetched_at,data FROM gx15_news WHERE id=1');
 return cached&&now-cached.fetched_at<864e5?parse(cached.data,null):null;
}
const triId=(symbol,w)=>`gx8-tri-${symbol}-${w.tf}-${w.at}-${w.side}`;
// GraceX Trinity in the robot: the shared module (install-source/scanners/trinity.js) on the candles this
// scan already fetched and the live quote. Every Wave signal is recorded with what the robot did: opened,
// or skipped with the reason (news, bias, confirm x/8, volume, price away from entry, limits, expired).
export async function trinityScan(db,env,symbol,result,now,{enabled=true,send=deliver,news=null}={}){
 const trades=(await all(db,"SELECT data FROM gx8_trades WHERE status='OPEN'")).map(r=>parse(r.data,{})).filter(t=>t.strategy==='trinity'),out=[];
 // 1. Open trades: every closed 1m candle since the last one managed, then the live quote. Stop first.
 const m1=(result.frames?.['1m']||[]).filter(b=>!b.isOpen&&b.time+6e4<=now);
 for(const t of trades.filter(t=>t.symbol===symbol)){
  let x=t;for(const b of m1)if(x.status==='OPEN'&&b.time>=x.fillAt&&b.time>(x.lastManagedBar??-1))x={...trinityStep(x,b),lastManagedBar:b.time};
  const mark=Number(x.side==='long'?result.quote?.bid:result.quote?.ask);if(x.status==='OPEN'&&mark>0)x=trinityStep(x,{open:mark,high:mark,low:mark});
  if(x!==t){if(x.status==='CLOSED'){x={...x,closedAt:new Date(now).toISOString()};const review=gradeTrinityClose(x);if(review)x.review=review;}await run(db,'UPDATE gx8_trades SET status=?,updated_at=?,data=? WHERE id=?',x.status,now,JSON.stringify(x),t.id);Object.assign(t,x);}
 }
 // 2. The Trinity read: closed candles at now and the price a fill would get (ask for a buy, bid for a sell).
 const view=liveView(result.frames||{},now),q=result.quote,mid=(Number(q?.bid)+Number(q?.ask))/2;
 let r=mid>0?trinityRead(view,mid):null;
 if(r?.wave){const fill=Number(r.wave.side==='long'?q.ask:q.bid);if(fill>0)r=trinityRead(view,fill);}
 if(r?.wave){
  const w=r.wave,id=triId(symbol,w),old=parse((await first(db,'SELECT data FROM gx15_trinity WHERE id=?',id))?.data,null);
  if(old?.action!=='opened'){
   let action='skipped',reason=r.decision.reason;const block=newsBlock(news,currenciesOf(symbol),now),open=trades.filter(t=>t.status==='OPEN');
   if(block)reason=block;
   else if(r.decision.action==='enter'){
    if(!enabled)reason='Robot paused.';
    else if(open.some(t=>t.symbol===symbol))reason='A Trinity trade on this coin is already open.';
    else if(open.length>=TRINITY.maxOpen)reason='Limit reached: '+TRINITY.maxOpen+' Trinity trades open.';
    else [action,reason]=['opened','Paper position opened. '+r.decision.reason];
   }
   const record={id,symbol,mode:TRINITY_MODE,action,reason,tf:w.tf,side:w.side,at:w.at,expiresAt:w.expiresAt,entry:w.entry,stop:w.stop,exits:exitsOf(w),plan:action==='opened'?r.plan:null,score:r.confirm.score,notes:r.notes,firstSeen:old?.firstSeen??now,checkedAt:now};
   if(!old||old.action!==action||old.reason!==reason){
    const st=[db.prepare('INSERT INTO gx15_trinity VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').bind(id,symbol,w.at,JSON.stringify(record))];let signal=null;
    if(action==='opened'){
     const t={...r.plan,id,symbol,interval:w.tf,strategy:'trinity',status:'OPEN',automatic:true,signalAt:w.at,fillAt:now,openedAt:new Date(now).toISOString(),initialRisk:r.plan.risk,paperRiskUsd:25,costPct:TRINITY.costPct,notes:r.notes,mode:'paper',realOrders:false,strategyVersion:TRINITY_EVIDENCE_VERSION};
     t.entryEvidence=captureTrinityEntry(t,q,now);
     if(t.entryEvidence)try{
      const lookback=(await all(db,"SELECT data FROM gx8_trades WHERE status='CLOSED' AND json_extract(data,'$.strategy')='trinity' ORDER BY updated_at DESC LIMIT 60")).map(x=>parse(x.data,null));
      const opinion=shadowAtFill(t,lookback);if(opinion)t.shadowLearning=opinion;
     }catch{/* A shadow model must never interrupt the paper strategy. */}

     signal={id,symbol,side:w.side,barTime:w.at,createdAt:now,expiresAt:w.expiresAt,entered:true,plan:r.plan,strategy:'trinity',scanner:'TRINITY',scannerInterval:w.tf,scannerAt:w.at,reason:'TRINITY. '+r.decision.reason,checks:[]};
     st.push(db.prepare('INSERT OR IGNORE INTO gx8_trades VALUES(?,?,?,?,?)').bind(id,symbol,'OPEN',now,JSON.stringify(t)),db.prepare('INSERT OR IGNORE INTO gx8_signals VALUES(?,?,?,?)').bind(id,symbol,now,JSON.stringify(signal)));trades.push(t);
    }
    const done=await db.batch(st);if(signal&&done[1]?.meta?.changes===1)await fanout(db,env,signal,send);
   }
   out.push(record);
  }
 }
 // 3. Skipped signals whose 3 candles have passed are marked expired.
 for(const row of await all(db,'SELECT data FROM gx15_trinity WHERE symbol=? AND at>?',symbol,now-864e5)){const x=parse(row.data,null);if(x?.action==='skipped'&&!x.expired&&x.expiresAt<=now)await run(db,'UPDATE gx15_trinity SET data=? WHERE id=?',JSON.stringify({...x,expired:true,reason:'Expired after 3 candles. Last check: '+x.reason}),x.id);}
 await run(db,'DELETE FROM gx15_trinity WHERE at<?',now-14*864e5);
 return out;
}
export const SCANNER_DOWN_MS=15*60000;
const utc=t=>new Date(t).toISOString().slice(11,16)+' UTC';
// One push when no scan has succeeded for 15 minutes, one when scans succeed again.
export async function scannerHealth(db,env,now=Date.now(),send=deliver){
 const last=(await first(db,"SELECT checked_at AS t FROM gx12_scan_log WHERE state='ready' ORDER BY checked_at DESC LIMIT 1"))?.t;if(!Number.isFinite(last))return null;
 const state=await first(db,'SELECT down_since FROM gx13_health WHERE id=1'),down=now-last>SCANNER_DOWN_MS,since=state?.down_since??null;
 const notice=(id,title,body)=>fanout(db,env,{id,stage:'health',payload:{type:'gracex-signal-v1',title,body,tag:'gracex-scanner-health',signalId:null,ttl:3600}},send);
 if(down&&since===null){
  await run(db,'INSERT INTO gx13_health VALUES(1,?) ON CONFLICT(id) DO UPDATE SET down_since=excluded.down_since',last);
  await notice('gx8-health-down-'+last,'GRACEX · Scanner paused','No market scan has succeeded since '+utc(last)+'. Signals can be missed until scans recover.');
 }else if(!down&&since!==null){
  await run(db,'UPDATE gx13_health SET down_since=NULL WHERE id=1');
  await notice('gx8-health-up-'+since,'GRACEX · Scanner back','Market scans are succeeding again. They had stopped at '+utc(since)+'.');
 }
 return {lastReadyScan:last,down,downSince:down?(since??last):null};
}
// Selected-market lookup is separate from the capped dashboard feed.
export async function selectedMarketScan(db,symbol){
 if(typeof symbol!=='string'||!(/^[A-Z0-9]{3,20}$/).test(symbol))return null;
 const row=await first(db,'SELECT symbol,checked_at,bar_time,state,detail,side FROM gx8_scans WHERE symbol=?',symbol);
 return {symbol,interval,scan:row||null};
}
export async function ownAlertReceipts(db,row){
 const receipts=await all(db,`SELECT sig.symbol,sig.created_at,sig.data,d.status FROM gx8_signals sig
  LEFT JOIN gx8_delivery d ON d.signal_id=sig.id AND d.subscriber=?
  ORDER BY sig.created_at DESC,sig.id DESC LIMIT 16`,row.id);
 return receipts.flatMap(r=>{
  const signal=parse(r.data,null);if(!signal||signal.test===true||signal.stage==='watch')return [];
  const inFilter=row.filter==='*'||typeof row.filter==='string'&&row.filter.split(',').includes(r.symbol);
  return [{symbol:r.symbol,at:r.created_at,status:r.status||'no_receipt',inCurrentFilter:inFilter}];
 }).slice(0,8);
}
export async function centralStatus(db,now=Date.now()){
 await init(db);const control=await first(db,'SELECT enabled,updated_at FROM gx8_control WHERE id=1'),cat=await first(db,'SELECT * FROM gx8_catalog WHERE id=1');const markets=parse(cat?.markets,defaultMarkets);const scans=await all(db,'SELECT * FROM gx8_scans ORDER BY checked_at DESC');const lastReady=(await first(db,"SELECT checked_at AS t FROM gx12_scan_log WHERE state='ready' ORDER BY checked_at DESC LIMIT 1"))?.t??null;
 const learning=(await all(db,'SELECT symbol,data FROM gx13_learning ORDER BY updated_at DESC LIMIT 30')).map(r=>({symbol:r.symbol,...parse(r.data,{})}));
 const trades=(await all(db,'SELECT data FROM gx8_trades ORDER BY updated_at DESC LIMIT 200')).map(r=>parse(r.data,{}));const bySymbol=new Map(scans.map(r=>[r.symbol,r]));const signals=(await all(db,'SELECT data FROM gx8_signals ORDER BY created_at DESC,id DESC LIMIT 50')).map(r=>parse(r.data,{})).map(r=>withSignalStatus(r,bySymbol.get(r.symbol),now));
 const totals=await first(db,"SELECT COUNT(*) total,SUM(CASE WHEN status='OPEN' THEN 1 ELSE 0 END) open,SUM(CASE WHEN status='CLOSED' THEN 1 ELSE 0 END) closed,SUM(CASE WHEN status='CLOSED' AND json_extract(data,'$.pnlR')>0.05 THEN 1 ELSE 0 END) wins,SUM(CASE WHEN status='CLOSED' AND json_extract(data,'$.pnlR')< -0.05 THEN 1 ELSE 0 END) losses,SUM(CASE WHEN status='CLOSED' THEN json_extract(data,'$.pnlR') ELSE 0 END) netR FROM gx8_trades WHERE COALESCE(json_extract(data,'$.demo'),0)=0");
 const risk=await first(db,`WITH equity AS (SELECT id,json_extract(data,'$.closedAt') AS closedAt,SUM(COALESCE(json_extract(data,'$.pnlR'),0)) OVER(ORDER BY json_extract(data,'$.closedAt'),id ROWS UNBOUNDED PRECEDING) AS r FROM gx8_trades WHERE status='CLOSED' AND COALESCE(json_extract(data,'$.demo'),0)=0), peaks AS (SELECT r,MAX(r) OVER(ORDER BY closedAt,id ROWS UNBOUNDED PRECEDING) AS peak FROM equity) SELECT COALESCE(MAX(MAX(peak,0)-r),0) AS maxDrawdownR FROM peaks`);totals.maxDrawdownR=risk?.maxDrawdownR||0;
 const p=await first(db,'SELECT data FROM gx10_home_preview WHERE id=1');
 const preview=parse(p?.data,null);
 const watchRows=control.enabled===1?await all(db,'SELECT data FROM gx9_watches WHERE expires_at>? ORDER BY expires_at DESC LIMIT 12',now):[];
 const activeWatches=watchRows.map(r=>parse(r.data,null)).filter(Boolean).filter(r=>{const s=bySymbol.get(r.symbol);return s?.state==='ready'&&now-s.checked_at<=180000});
 const confirmedIds=new Set(signals.map(r=>r.id));
 const activeWatchesPublic=activeWatches.filter(r=>!confirmedIds.has(`gx8-${r.symbol}-${interval}-${r.barTime+INTERVAL_MS[interval]}-${r.side}`));
 const watching=activeWatchesPublic[0]||null;
 const trinity={mode:TRINITY_MODE,records:(await all(db,'SELECT data FROM gx15_trinity ORDER BY at DESC LIMIT 200')).map(r=>parse(r.data,{}))};
 const trinityPipeline=trinityFunnel((await all(db,"SELECT json_extract(data,'$.action') AS action,json_extract(data,'$.reason') AS reason FROM gx15_trinity WHERE at>?",now-7*864e5)));
 return {trinity,trinityPipeline,preview,watching,activeWatches:activeWatchesPublic,watchingCount:activeWatchesPublic.length,activeConfirmedCount:signals.filter(r=>r.status==='confirmed'&&!r.demo).length,enabled:control.enabled===1,catalog:cat?.state||'waiting',marketCount:markets.length,scannedCount:scans.filter(r=>markets.some(m=>m[0]===r.symbol)).length,markets:markets.map(m=>m[0]),scans:scans.filter(r=>markets.some(m=>m[0]===r.symbol)).slice(0,300),lastScan:scans[0]?.checked_at||null,lastReadyScan:lastReady,scannerDown:Number.isFinite(lastReady)&&now-lastReady>SCANNER_DOWN_MS,totals,learning,trinityLearning:learningStatus(trades,now),trades,signals,interval,mode,rotation:'Top '+CRYPTO_LIMIT+' crypto by 24h volume plus open trades. Up to '+SCAN_PER_RUN+' markets per minute, so each one is re-checked about every 6 minutes. GraceX Trinity is the robot strategy (paper only).'};
}
// Trinity pipeline: how many Wave setups reached each check, from the robot's own skip reasons (last 7 days).
// Each skip is counted at the first check it failed; expired setups count at their last check.
const STAGES=[['news','News clear',/^News/],['bias','Bias (15m, 30m, 1h agree, trending, strong)',/^Bias/],['wave','Wave with the Bias',/^Wave/],['confirm','Confirm 8/8',/^Confirm/],['volume','Volume',/^Volume/],['price','Price still near entry, 1:1 reward',/^(Price|No exit)/],['risk','Risk limits (paused, coin open, 4 max)',/^(Robot paused|A Trinity trade|Limit)/]];
export function trinityFunnel(rows){
 const failed=Object.fromEntries(STAGES.map(s=>[s[0],0]));let traded=0,other=0;
 for(const r of rows){if(r.action==='opened'){traded++;continue}const why=String(r.reason||'').replace(/^Expired after 3 candles\. Last check: /,'');const s=STAGES.find(x=>x[2].test(why));s?failed[s[0]]++:other++}
 let left=rows.length;const steps=[{label:'Setups seen',count:left}];
 for(const [k,label] of STAGES){left-=failed[k];steps.push({label,count:left,stopped:failed[k]})}
 return {days:7,seen:rows.length,traded,other,steps};
}
export async function signalDetail(db,id,now=Date.now()){
 if(!/^(gx8-|gx9-watch-)[A-Z0-9a-z-]{5,110}$/.test(id))return null;
 await init(db);
 const watch=id.startsWith('gx9-watch-');
 const row=await first(db,watch?'SELECT data FROM gx9_watches WHERE id=?':'SELECT data FROM gx8_signals WHERE id=?',id);
 if(!row)return null;
 const signal=parse(row.data,null);
 if(!signal)return null;
 const scan=await first(db,'SELECT * FROM gx8_scans WHERE symbol=?',signal.symbol);
 if(watch){
  const control=await first(db,'SELECT enabled FROM gx8_control WHERE id=1');
  const confirmedId=`gx8-${signal.symbol}-${interval}-${signal.barTime+INTERVAL_MS[interval]}-${signal.side}`;
  if(await first(db,'SELECT id FROM gx8_signals WHERE id=?',confirmedId))return {...signal,status:'watch_closed',archiveReason:'Setup confirmed. Open the separate confirmation for its final paper levels.',confirmedId};
  if(now>=signal.expiresAt||control?.enabled!==1)return {...signal,status:'watch_closed',archiveReason:control?.enabled!==1?'Scanner entries paused.':'Watch window ended. No confirmation was recorded.'};
  return {...signal,status:!scan||scan.state!=='ready'||now-scan.checked_at>180000?'unverified':'watching'};
 }
 return withSignalStatus(signal,scan,now);
}
export async function setEnabled(db,enabled){if(typeof enabled!=='boolean')throw Error('invalid_setting');await init(db);await run(db,'UPDATE gx8_control SET enabled=?,updated_at=? WHERE id=1',enabled?1:0,Date.now());return {ok:true,enabled}}
