// Data for the GraceX Aurum page: live XAU/USD candles per timeframe plus the gold robot's own trades.
import { marketBars } from '../cloud-feed.mjs';
import { init } from './worker.mjs';
import { COST, RULES } from './engine.mjs';

const MARKET = ['XAUUSD', 'biquote', 'XAUUSD'], TFS = ['1m', '5m', '15m', '1h', '4h', '1d'];
let cache = null; // shortcut: per-isolate 30 s cache, enough while one robot runs per minute

export async function goldFeed(env, { fetcher = (...a) => fetch(...a), now = Date.now() } = {}) {
  if (!cache || now - cache.at > 30_000) {
    const sets = await Promise.all(TFS.map(i => marketBars(MARKET, i, fetcher, now).then(b => b.map(x => ({ t: x.time, o: x.open, h: x.high, l: x.low, c: x.close })))));
    cache = { at: now, bars: Object.fromEntries(TFS.map((t, i) => [t, sets[i]])) };
  }
  await init(env.DB);
  const trades = (await env.DB.prepare(`SELECT id,engine,dir,entry,stop,opened,status,exit,reason,r,closed,note FROM gold_trades ORDER BY opened DESC LIMIT 60`).all()).results;
  const log = (await env.DB.prepare(`SELECT at,action,detail FROM gold_log ORDER BY at DESC LIMIT 1`).all()).results[0] || null;
  return { symbol: 'XAUUSD', paper: true, cost: COST, rules: RULES, now, bars: cache.bars, trades, lastRun: log };
}
