import { GRACEX, INTERVAL_MS } from './gracex-core.mjs';
import { parseOHLC, parseForexBars } from './market-feed.mjs';
import { deliver, validSubscription } from './webpush.mjs';

// One market per minute: limits CPU and upstream requests; five markets at most.
export const INTERVAL='15m', HIGHER='1h';
export const MARKETS=Object.freeze({BTCUSD:['kraken','XBTUSD'],ETHUSD:['kraken','ETHUSD'],EURUSD:['fx','EURUSD'],GBPUSD:['fx','GBPUSD'],SOLUSD:['kraken','SOLUSD'],USDJPY:['fx','USDJPY'],XRPUSD:['kraken','XRPUSD'],AUDUSD:['fx','AUDUSD']});
export const supported=s=>Object.hasOwn(MARKETS,s);
const dbRun=(db,sql,...args)=>db.prepare(sql).bind(...args).run();
const dbFirst=(db,sql,...args)=>(args.length?db.prepare(sql).bind(...args):db.prepare(sql)).first();
export async function ensureMonitor(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS gx_monitor (symbol TEXT PRIMARY KEY, checked_at INTEGER NOT NULL, bar_time INTEGER, side TEXT, state TEXT NOT NULL, summary TEXT, device_version INTEGER, delivery TEXT)').run();
 await db.prepare('CREATE TABLE IF NOT EXISTS gx_signal_claim (tag TEXT PRIMARY KEY, created_at INTEGER NOT NULL)').run();
}
export async function loadBars(symbol,interval,fetcher=fetch,now=Date.now()){
 if(!supported(symbol))throw Error('unsupported_market');
 const [venue,pair]=MARKETS[symbol];
 const url=venue==='kraken'?new URL('https://api.kraken.com/0/public/OHLC'):new URL('https://biquote.io/api/'+pair+'/ohlc');
 if(venue==='kraken'){url.searchParams.set('pair',pair);url.searchParams.set('interval',String(INTERVAL_MS[interval]/60000));}
 else{url.searchParams.set('interval',interval);url.searchParams.set('limit','160');}
 const r=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{Accept:'application/json'}});
 if(!r.ok)throw Error('market_feed_http');
 const data=await r.json();
 // Limit analysis window; provider parser still validates all returned data.
 const bars=(venue==='kraken'?parseOHLC(data,interval,now):parseForexBars(data,symbol,interval,now)).bars;
 return bars.filter(b=>!b.isOpen&&b.time+INTERVAL_MS[interval]<=now).slice(-160);
}
export function analyzeBars(base,higher,now=Date.now()){
 const fresh=(rows,step)=>rows.length&&now-(rows.at(-1).time+step)>=0&&now-(rows.at(-1).time+step)<=step+120000;
 if(!fresh(base,INTERVAL_MS[INTERVAL])||!fresh(higher,INTERVAL_MS[HIGHER]))return {state:'stale_or_closed'};
 const model=GRACEX.modelFor(INTERVAL);
 const read=GRACEX.inspect(base,higher,model,INTERVAL,HIGHER);
 if(!read)return {state:'insufficient_history'};
 const replay=GRACEX.replay(base,higher,{interval:INTERVAL,higherInterval:HIGHER,model,signalMode:'strict',maxOpenPositions:1});
 const summary=replay.summary?{...replay.summary,profitFactor:Number.isFinite(replay.summary.profitFactor)?replay.summary.profitFactor:null,from:replay.startAt,to:replay.endAt,costPct:replay.costPct}:null;
 return {state:'ready',barTime:read.lastClosedBar.time,side:read.signalSide,watchSide:read.watchSide,close:read.lastClosedBar.close,summary};
}
export function eligible(previous,next,deviceVersion){
 return next.state==='ready'&&previous?.device_version===deviceVersion&&Number.isFinite(previous?.bar_time)&&next.barTime>previous.bar_time&&['long','short'].includes(next.side);
}
export async function runMonitor(env,{now=Date.now(),fetcher=fetch,send=deliver,analyze=analyzeBars}={}){
 const db=env.DB;if(!db||!env.OWNER_CODE||!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_JWK)return;
 await ensureMonitor(db);
 const device=await dbFirst(db,'SELECT subscription,watchlist,updated_at FROM device WHERE id=1');
 if(!device)return;
 let subscription;try{subscription=JSON.parse(device.subscription)}catch{return}
 if(!validSubscription(subscription))return;
 const markets=[...new Set(String(device.watchlist).split(',').filter(supported))].slice(0,5);
 if(!markets.length)return;
 const symbol=markets[Math.floor(now/60000)%markets.length];
 const prior=await dbFirst(db,'SELECT * FROM gx_monitor WHERE symbol=?',symbol);
 let next;
 try{const [base,higher]=await Promise.all([loadBars(symbol,INTERVAL,fetcher,now),loadBars(symbol,HIGHER,fetcher,now)]);next=analyze(base,higher,now);}
 catch{next={state:'feed_error'};}
 let delivery=prior?.device_version===device.updated_at?prior?.delivery??null:null;
 if(eligible(prior,next,device.updated_at)){
  const tag=`gracex-${symbol}-${INTERVAL}-${next.barTime}-${next.side}`;
  // Persist before transmission: concurrent invocations cannot double-send.
  // Ambiguous transport failures are not retried, to avoid duplicate alerts.
  const claim=await dbRun(db,'INSERT OR IGNORE INTO gx_signal_claim(tag,created_at) VALUES(?,?)',tag,now);
  if(claim.meta?.changes===1){
   const current=await dbFirst(db,'SELECT subscription,watchlist,updated_at FROM device WHERE id=1');
   if(current?.updated_at===device.updated_at&&current.subscription===device.subscription&&String(current.watchlist).split(',').includes(symbol)){
    try{const r=await send(subscription,{type:'gracex-signal-v1',title:`GRACEX · ${symbol} ${next.side.toUpperCase()}`,body:`15m closed-candle strategy signal at ${Number(next.close).toPrecision(7)}. Paper research only. No order placed.`,tag},env);delivery=r.ok?'accepted':`rejected_${r.status}`;if([404,410].includes(r.status))delivery='subscription_expired';}
    catch{delivery='transport_error';}
   }else delivery='registration_changed';
  }else delivery=delivery||'already_claimed';
 }
 // Keep last good candle across temporary outages; a new registration establishes its own baseline.
 const same=prior?.device_version===device.updated_at;
 const barTime=next.barTime??(same?prior?.bar_time:null)??null;
 const side=next.side??(same?prior?.side:null)??null;
 const summary=next.summary?JSON.stringify(next.summary):(same?prior?.summary:null)??null;
 await dbRun(db,`INSERT INTO gx_monitor(symbol,checked_at,bar_time,side,state,summary,device_version,delivery) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET checked_at=excluded.checked_at,bar_time=excluded.bar_time,side=excluded.side,state=excluded.state,summary=excluded.summary,device_version=excluded.device_version,delivery=excluded.delivery WHERE excluded.checked_at>=gx_monitor.checked_at`,symbol,now,barTime,side,next.state,summary,device.updated_at,delivery);
 // Keep deduplication history bounded; only the most recent closed bar is eligible.
 if(Math.floor(now/60000)%60===0)await dbRun(db,'DELETE FROM gx_signal_claim WHERE created_at<?',now-7*86400000);
}
export async function monitorStatus(db,device,now=Date.now()){
 if(!device)return [];
 const markets=String(device.watchlist).split(',').filter(supported);
 try{const {results=[]}=await db.prepare('SELECT symbol,checked_at,bar_time,side,state,summary,delivery FROM gx_monitor WHERE device_version=? ORDER BY symbol').bind(device.updated_at).all();return results.filter(r=>markets.includes(r.symbol)).map(r=>({...r,summary:r.summary?JSON.parse(r.summary):null,recent:now-r.checked_at<=12*60000}));}catch{return [];}
}
