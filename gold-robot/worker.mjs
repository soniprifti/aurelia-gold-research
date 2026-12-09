// GraceX Aurum Worker: every minute reads XAUUSD 1m/4h/daily candles, runs the three engines, keeps one paper trade per engine, and alerts.
import { marketBars } from '../cloud-feed.mjs';
import { decide, COST, ENGINES } from './engine.mjs';

const MARKET = ['XAUUSD', 'biquote', 'XAUUSD'];
const toBar = b => ({ t: b.time, o: b.open, h: b.high, l: b.low, c: b.close });
const f2 = v => v.toFixed(2);
const NAME = { rider: 'Rider', swing: 'Swing', friday: 'Friday' };
const EXIT = { rider: 'the stop, or a daily change of character down', swing: 'the stop, or a 4h change of character against', friday: 'the stop, or before the Friday close' };

export async function init(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS gold_trades(id TEXT PRIMARY KEY, dir TEXT NOT NULL, entry REAL NOT NULL, stop REAL NOT NULL,
    opened INTEGER NOT NULL, status TEXT NOT NULL, exit REAL, reason TEXT, r REAL, closed INTEGER, note TEXT, engine TEXT NOT NULL DEFAULT 'rider')`).run();
  // Tables made before the three engines lack the column; their trades were all Rider-style.
  try { await db.prepare(`ALTER TABLE gold_trades ADD COLUMN engine TEXT NOT NULL DEFAULT 'rider'`).run(); } catch { /* already there */ }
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
  const [m1, h4, d1] = (await Promise.all(['1m', '4h', '1d'].map(i => marketBars(MARKET, i, fetcher, now)))).map(a => a.map(toBar));
  const log = (action, detail) => db.prepare(`INSERT INTO gold_log VALUES(?,?,?)`).bind(now, action, detail ?? null).run();
  const out = {};
  for (const engine of ENGINES) {
    const open = await db.prepare(`SELECT * FROM gold_trades WHERE status='open' AND engine=? LIMIT 1`).bind(engine).first();
    const d = out[engine] = decide({ m1, h4, d1, open, engine });
    if (d.action === 'open') {
      const id = `gold-${engine}-${d.at}-${d.dir}`;
      const res = await db.prepare(`INSERT OR IGNORE INTO gold_trades(id,dir,entry,stop,opened,status,note,engine) VALUES(?,?,?,?,?, 'open', ?, ?)`)
        .bind(id, d.dir, d.entry, d.stop, now, d.stopWhy, engine).run();
      if (res.meta?.changes) {
        await log('open', id);
        await notify(env, `GraceX Aurum · ${NAME[engine]}\nXAU/USD ${d.dir === 'up' ? 'BUY' : 'SELL'} (paper)\nEntry ${f2(d.entry)}\nStop ${f2(d.stop)} (${d.stopWhy})\nExit: ${EXIT[engine]}\nWhy: ${d.checks.map(c => c[1]).join(', ')}`, fetcher);
      }
    } else if (d.action === 'close') {
      await db.prepare(`UPDATE gold_trades SET status='closed', exit=?, reason=?, r=?, closed=? WHERE id=?`).bind(d.price, d.reason, d.r, now, open.id).run();
      await log('close', `${open.id} ${d.reason} ${d.r.toFixed(2)}R`);
      await notify(env, `GraceX Aurum · ${NAME[engine]}\nXAU/USD CLOSE ${open.dir === 'up' ? 'BUY' : 'SELL'} (paper)\nExit ${f2(d.price)} · ${d.reason}\nResult ${d.r >= 0 ? '+' : ''}${d.r.toFixed(2)}R after $${COST} cost`, fetcher);
    }
  }
  return out;
}

export default {
  async scheduled(_event, env, ctx) { ctx.waitUntil(run(env).catch(e => env.DB.prepare(`INSERT INTO gold_log VALUES(?,?,?)`).bind(Date.now(), 'error', String(e?.code || e?.message || e)).run())); },
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname !== '/status') return new Response('Gold robot · GET /status', { status: 404 });
    await init(env.DB);
    const trades = (await env.DB.prepare(`SELECT id,engine,dir,entry,stop,opened,status,exit,reason,r FROM gold_trades ORDER BY opened DESC LIMIT 50`).all()).results;
    const closed = trades.filter(t => t.status === 'closed');
    return Response.json({ paper: true, cost: COST, open: trades.filter(t => t.status === 'open'),
      closed: closed.length, won: closed.filter(t => t.r > 0).length, totalR: closed.reduce((a, t) => a + t.r, 0), trades });
  },
};
