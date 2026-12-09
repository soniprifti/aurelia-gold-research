// Gold robot Worker: every minute reads XAUUSD 1m/15m/1h/4h candles, runs the rules, keeps one paper trade, and alerts.
import { marketBars } from '../cloud-feed.mjs';
import { decide, COST } from './engine.mjs';

const MARKET = ['XAUUSD', 'biquote', 'XAUUSD'];
const toBar = b => ({ t: b.time, o: b.open, h: b.high, l: b.low, c: b.close });
const f2 = v => v.toFixed(2);

export async function init(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS gold_trades(id TEXT PRIMARY KEY, dir TEXT NOT NULL, entry REAL NOT NULL, stop REAL NOT NULL,
    opened INTEGER NOT NULL, status TEXT NOT NULL, exit REAL, reason TEXT, r REAL, closed INTEGER, note TEXT)`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS gold_log(at INTEGER NOT NULL, action TEXT NOT NULL, detail TEXT)`).run();
}

async function notify(env, text, fetcher) {
  if (!env.TELEGRAM_TOKEN || !env.TELEGRAM_CHAT) return;
  try {
    await fetcher(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT, text }),
    });
  } catch { /* an alert failure must never stop the robot */ }
}

export async function run(env, { fetcher = (...a) => fetch(...a), now = Date.now() } = {}) {
  const db = env.DB; await init(db);
  const [m1, m15, h1, h4] = (await Promise.all(['1m', '15m', '1h', '4h'].map(i => marketBars(MARKET, i, fetcher, now)))).map(a => a.map(toBar));
  const open = await db.prepare(`SELECT * FROM gold_trades WHERE status='open' LIMIT 1`).first();
  const d = decide({ m1, m15, h1, h4, open });
  const log = (action, detail) => db.prepare(`INSERT INTO gold_log VALUES(?,?,?)`).bind(now, action, detail ?? null).run();
  if (d.action === 'open') {
    const id = `gold-${d.at}-${d.dir}`;
    const res = await db.prepare(`INSERT OR IGNORE INTO gold_trades(id,dir,entry,stop,opened,status,note) VALUES(?,?,?,?,?, 'open', ?)`)
      .bind(id, d.dir, d.entry, d.stop, now, `${d.stopWhy}; next level ${d.next ? d.next[1] : 'open'}`).run();
    if (res.meta?.changes) {
      await log('open', id);
      await notify(env, `XAU/USD ${d.dir === 'up' ? 'BUY' : 'SELL'} (paper)\nEntry ${f2(d.entry)}\nStop ${f2(d.stop)} (${d.stopWhy})\nExit: 15m change of character against, or New York close\nWhy: ${d.checks.map(c => c[1]).join(', ')}, 1m change of character`, fetcher);
    }
  } else if (d.action === 'close') {
    await db.prepare(`UPDATE gold_trades SET status='closed', exit=?, reason=?, r=?, closed=? WHERE id=?`).bind(d.price, d.reason, d.r, now, open.id).run();
    await log('close', `${open.id} ${d.reason} ${d.r.toFixed(2)}R`);
    await notify(env, `XAU/USD CLOSE ${open.dir === 'up' ? 'BUY' : 'SELL'} (paper)\nExit ${f2(d.price)} · ${d.reason}\nResult ${d.r >= 0 ? '+' : ''}${d.r.toFixed(2)}R after $${COST} cost`, fetcher);
  }
  return d;
}

export default {
  async scheduled(_event, env, ctx) { ctx.waitUntil(run(env).catch(e => env.DB.prepare(`INSERT INTO gold_log VALUES(?,?,?)`).bind(Date.now(), 'error', String(e?.code || e?.message || e)).run())); },
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname !== '/status') return new Response('Gold robot · GET /status', { status: 404 });
    await init(env.DB);
    const trades = (await env.DB.prepare(`SELECT id,dir,entry,stop,opened,status,exit,reason,r FROM gold_trades ORDER BY opened DESC LIMIT 50`).all()).results;
    const closed = trades.filter(t => t.status === 'closed');
    return Response.json({ paper: true, cost: COST, open: trades.find(t => t.status === 'open') || null,
      closed: closed.length, won: closed.filter(t => t.r > 0).length, totalR: closed.reduce((a, t) => a + t.r, 0), trades });
  },
};
