// GraceX Aurum Worker: every minute reads XAUUSD 1m/4h/daily candles, runs the three engines, keeps one paper trade per engine, and alerts.
import { marketBars } from '../cloud-feed.mjs';
import { deliver } from '../webpush.mjs';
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
  await db.prepare(`CREATE TABLE IF NOT EXISTS gold_subs(endpoint TEXT PRIMARY KEY, subscription TEXT NOT NULL, updated_at INTEGER NOT NULL)`).run();
  try { await db.prepare(`ALTER TABLE gold_trades ADD COLUMN engine TEXT NOT NULL DEFAULT 'rider'`).run(); } catch { /* already there */ }
  await db.prepare(`CREATE TABLE IF NOT EXISTS gold_log(at INTEGER NOT NULL, action TEXT NOT NULL, detail TEXT)`).run();
}

// Aurum alerts: GraceX push to the devices that switched on gold alerts on the Aurum page (their own list,
// separate from GraceX's crypto alerts). A tap opens the Aurum page.
const MAX_SUBS = 10;
export async function setAlerts(db, sub, on, now = Date.now()) {
  await init(db);
  if (!on) { await db.prepare(`DELETE FROM gold_subs WHERE endpoint=?`).bind(sub.endpoint).run(); return { on: false }; }
  const n = (await db.prepare(`SELECT COUNT(*) AS n FROM gold_subs WHERE endpoint<>?`).bind(sub.endpoint).first())?.n || 0;
  if (n >= MAX_SUBS) throw Error('too_many_devices');
  const clean = JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
  await db.prepare(`INSERT INTO gold_subs VALUES(?,?,?) ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription, updated_at=excluded.updated_at`).bind(sub.endpoint, clean, now).run();
  return { on: true };
}
async function pushAll(env, title, body, send = deliver) {
  if (!env.VAPID_PRIVATE_JWK) return;
  const rows = (await env.DB.prepare(`SELECT endpoint, subscription FROM gold_subs LIMIT ${MAX_SUBS}`).all()).results || [];
  await Promise.all(rows.map(async row => {
    try {
      const r = await send(JSON.parse(row.subscription), { type: 'gracex-signal-v1', title, body, tag: 'gracex-aurum', signalId: null, ttl: 3600 }, env);
      if ([404, 410].includes(r.status)) await env.DB.prepare(`DELETE FROM gold_subs WHERE endpoint=?`).bind(row.endpoint).run();
    } catch { /* one device failing must not stop the others */ }
  }));
}

export async function run(env, { fetcher = (...a) => fetch(...a), now = Date.now(), push = pushAll } = {}) {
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
        try { await push(env, `GRACEX AURUM · ${NAME[engine]} ${d.dir === 'up' ? 'BUY' : 'SELL'} XAU/USD`, `Paper · Entry ${f2(d.entry)} · Stop ${f2(d.stop)} (${d.stopWhy}). Exit: ${EXIT[engine]}. Why: ${d.checks.map(c => c[1]).join(', ')}.`); } catch { /* an alert failure must never stop the robot */ }
      }
    } else if (d.action === 'close') {
      await db.prepare(`UPDATE gold_trades SET status='closed', exit=?, reason=?, r=?, closed=? WHERE id=?`).bind(d.price, d.reason, d.r, now, open.id).run();
      await log('close', `${open.id} ${d.reason} ${d.r.toFixed(2)}R`);
      try { await push(env, `GRACEX AURUM · ${NAME[engine]} CLOSE XAU/USD`, `Paper ${open.dir === 'up' ? 'buy' : 'sell'} closed at ${f2(d.price)} · ${d.reason} · ${d.r >= 0 ? '+' : ''}${d.r.toFixed(2)}R after $${COST} cost.`); } catch { /* an alert failure must never stop the robot */ }
    }
  }
  return out;
}
