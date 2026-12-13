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
  await db.prepare(`CREATE TABLE IF NOT EXISTS gold_health(id INTEGER PRIMARY KEY CHECK(id=1), last_ok INTEGER, down_since INTEGER)`).run();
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
// One switch: phones with GraceX phone alerts on (for every market, or with XAUUSD in their filter) get gold alerts too.
// Whether this phone gets gold alerts (own switch or GraceX phone alerts). The endpoint is known only to that phone.
export async function alertsOn(db, endpoint) { await init(db); return (await targets(db)).some(r => r.endpoint === endpoint); }
export async function targets(db) {
  const rows = (await db.prepare(`SELECT endpoint, subscription, 1 AS own FROM gold_subs LIMIT ${MAX_SUBS}`).all()).results || [];
  try {
    for (const g of (await db.prepare(`SELECT subscription, filter FROM gx8_subs LIMIT 12`).all()).results || []) {
      const sub = JSON.parse(g.subscription), f = String(g.filter || '*');
      if (sub?.endpoint && (f === '*' || f.split(',').includes('XAUUSD')) && !rows.some(r => r.endpoint === sub.endpoint)) rows.push({ endpoint: sub.endpoint, subscription: g.subscription, own: 0 });
    }
  } catch { /* GraceX alerts table not there yet */ }
  return rows;
}
async function pushAll(env, title, body, send = deliver) {
  if (!env.VAPID_PRIVATE_JWK) return;
  const rows = await targets(env.DB);
  await Promise.all(rows.map(async row => {
    try {
      const r = await send(JSON.parse(row.subscription), { type: 'gracex-signal-v1', title, body, tag: 'gracex-aurum', signalId: null, ttl: 3600 }, env);
      if ([404, 410].includes(r.status) && row.own) await env.DB.prepare(`DELETE FROM gold_subs WHERE endpoint=?`).bind(row.endpoint).run();
    } catch { /* one device failing must not stop the others */ }
  }));
}

// Gold trades Sunday 22:00 UTC to Friday 21:00 UTC. The daily 21:00-22:00 pause is covered by the 90-minute wait.
export const goldOpen = t => { const d = new Date(t), day = d.getUTCDay(), h = d.getUTCHours(); return !(day === 6 || (day === 5 && h >= 21) || (day === 0 && h < 22)); };
const DOWN_MS = 90 * 60_000;
// Health: one push when no gold prices have arrived for 90 minutes while gold is open, one when they come back.
async function health(db, env, ok, now, push) {
  const h = await db.prepare(`SELECT last_ok, down_since FROM gold_health WHERE id=1`).first();
  const say = (title, body) => push(env, title, body).catch(() => {});
  if (ok) {
    if (h?.down_since != null) await say('GRACEX AURUM · robot back', `Gold prices are arriving again. The robot was blind since ${new Date(h.down_since).toISOString().slice(0, 16).replace('T', ' ')} UTC.`);
    await db.prepare(`INSERT INTO gold_health VALUES(1,?,NULL) ON CONFLICT(id) DO UPDATE SET last_ok=excluded.last_ok, down_since=NULL`).bind(now).run();
  } else if (h?.last_ok && h.down_since == null && now - h.last_ok > DOWN_MS && goldOpen(now) && goldOpen(now - DOWN_MS)) {
    await db.prepare(`UPDATE gold_health SET down_since=? WHERE id=1`).bind(h.last_ok).run();
    await say('GRACEX AURUM · robot paused', 'No gold prices for 90 minutes while gold is open, so the robot cannot trade or close trades. You will get a message when it is back.');
  }
}

export async function run(env, { fetcher = (...a) => fetch(...a), now = Date.now(), push = pushAll } = {}) {
  const db = env.DB; await init(db);
  let m1, h4, d1;
  try { [m1, h4, d1] = (await Promise.all(['1m', '4h', '1d'].map(i => marketBars(MARKET, i, fetcher, now)))).map(a => a.map(toBar)); }
  catch (e) { await health(db, env, false, now, push); throw e; }
  await health(db, env, true, now, push);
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
