import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, decide } from './engine.mjs';
import { run } from './worker.mjs';

const bars = (closes, step = 60_000, t0 = Date.UTC(2026, 11, 8, 9)) =>
  closes.map((c, i) => ({ t: t0 + i * step, o: i ? closes[i - 1] : c, h: Math.max(c, i ? closes[i - 1] : c) + 0.1, l: Math.min(c, i ? closes[i - 1] : c) - 0.1, c }));
const zig = (n, start, up) => { const out = []; let p = start; for (let i = 0; i < n; i++) { p += (i % 6 < 4 ? 1 : -1.2) * (up ? 1 : -1); out.push(p); } return out; };

test('structure: swings confirm late, breaks become BOS then CHoCH', () => {
  const a = analyse(bars([...zig(40, 100, true), ...zig(40, 116, false)]));
  assert.ok(a.ev.some(e => e.type === 'BOS' && e.dir === 'up'));
  const ch = a.ev.find(e => e.type === 'CHoCH');
  assert.equal(ch.dir, 'dn');
  for (const w of a.sw) assert.equal(w.conf, w.i + 2); // never reacts before 2 later candles close
});

test('no look-ahead: decisions on a prefix never change when later candles arrive', () => {
  const all = bars([...zig(60, 100, true), ...zig(60, 124, false)]);
  const a = analyse(all.slice(0, 70)), b = analyse(all);
  assert.deepEqual(a.trAt, b.trAt.slice(0, 70));
});

test('open trade closes at the protective stop with cost taken off', () => {
  const m = bars(zig(30, 100, true)), last = m[m.length - 1];
  const open = { dir: 'up', entry: last.c + 5, stop: last.c + 0.05, opened: m[0].t };
  const d = decide({ m1: m, h4: m, d1: m, open });
  assert.equal(d.action, 'close'); assert.equal(d.reason, 'protective stop');
  assert.ok(d.r < -1); // -1R minus cost
});

test('buys only right after a 4h break of structure up, never late, never sells', () => {
  const H4 = 14_400_000, t0 = Date.UTC(2026, 0, 1);
  const daily = bars(zig(40, 100, true), 86_400_000, t0 - 60 * 86_400_000);
  const all = bars(zig(80, 100, true), H4, t0);
  const n = [...Array(60).keys()].map(i => i + 20).find(n => { const ev = analyse(all.slice(0, n)).ev.at(-1); return ev && ev.k === n - 1 && ev.type === 'BOS'; });
  const h4 = all.slice(0, n), closeT = h4.at(-1).t + H4, m1 = t => [{ t, o: h4.at(-1).c, h: h4.at(-1).c, l: h4.at(-1).c, c: h4.at(-1).c }];
  const d = decide({ m1: m1(closeT), h4, d1: daily });
  assert.equal(d.action, 'open'); assert.equal(d.dir, 'up'); assert.ok(d.stop < d.entry);
  assert.equal(decide({ m1: m1(closeT + 60 * 60_000), h4, d1: daily }).action, 'wait'); // an hour late: no entry
  const down = bars(zig(80, 300, false), H4, t0);
  const nd = [...Array(60).keys()].map(i => i + 20).find(n => { const ev = analyse(down.slice(0, n)).ev.at(-1); return ev && ev.k === n - 1 && ev.type === 'BOS'; });
  const h4d = down.slice(0, nd), cd = h4d.at(-1).t + H4;
  assert.equal(decide({ m1: [{ t: cd, o: h4d.at(-1).c, h: h4d.at(-1).c, l: h4d.at(-1).c, c: h4d.at(-1).c }], h4: h4d, d1: daily }).action, 'wait'); // break down: no sell
});

test('worker: closes an open paper trade at the stop and sends one GraceX push', async () => {
  const now = Date.UTC(2026, 11, 8, 10, 0), rows = [], sent = [];
  const db = { prepare(sql) { return { bind(...a) { this.a = a; return this; }, async run() {
        if (sql.startsWith('UPDATE')) { rows[0].status = 'closed'; rows[0].r = this.a[2]; } return { meta: { changes: 1 } }; },
      async first() { return rows.find(r => r.status === 'open' && (r.engine || 'rider') === this.a?.[0]) || null; }, async all() { return { results: rows }; } }; } };
  const feed = async (url, opts) => {
    const u = new URL(url), iv = u.searchParams.get('interval'), step = { '1m': 1, '4h': 240, '1d': 1440 }[iv] * 60_000;
    const start = Math.floor(now / step) * step - 60 * step;
    return Response.json({ symbol: 'XAUUSD', interval: iv, bars: Array.from({ length: 60 }, (_, i) => ({ openTime: new Date(start + i * step).toISOString(), open: 4000, high: 4001, low: 3990, close: 4000, volume: 1 })) });
  };
  rows.push({ id: 'gold-1-up', dir: 'up', entry: 4000, stop: 3995, opened: now - 3_600_000, status: 'open' });
  const d = (await run({ DB: db }, { fetcher: feed, now, push: async (_env, title) => sent.push(title) })).rider;
  assert.equal(d.action, 'close'); assert.equal(rows[0].status, 'closed');
  assert.equal(sent.length, 1); assert.match(sent[0], /AURUM · Rider CLOSE/);
});

test('Friday engine: buys at the Thursday close, sells before the Friday close', () => {
  const thu = Date.UTC(2026, 11, 10, 20, 47), d1 = bars(zig(30, 4000, true), 86_400_000, thu - 40 * 86_400_000), h4 = bars(zig(30, 4000, true), 14_400_000, thu - 40 * 14_400_000);
  const at = (t, c = 4100) => [{ t, o: c, h: c, l: c, c }];
  const d = decide({ m1: at(thu), h4, d1, engine: 'friday' });
  assert.equal(d.action, 'open'); assert.equal(d.dir, 'up'); assert.ok(d.stop < d.entry);
  assert.equal(decide({ m1: at(thu - 86_400_000), h4, d1, engine: 'friday' }).action, 'wait'); // Wednesday: nothing
  const open = { dir: 'up', entry: d.entry, stop: d.stop, opened: thu + 60_000 };
  assert.equal(decide({ m1: at(Date.UTC(2026, 11, 11, 12)), h4, d1, open, engine: 'friday' }).action, 'hold');
  const c = decide({ m1: at(Date.UTC(2026, 11, 11, 20, 46), 4110), h4, d1, open, engine: 'friday' });
  assert.equal(c.action, 'close'); assert.equal(c.reason, 'Friday close'); assert.ok(c.r > 0);
});

test('Swing engine sells a 4h break down when the daily is bearish', () => {
  const H4 = 14_400_000, t0 = Date.UTC(2026, 0, 1), down = bars(zig(80, 300, false), H4, t0);
  const n = [...Array(60).keys()].map(i => i + 20).find(n => { const ev = analyse(down.slice(0, n)).ev.at(-1); return ev && ev.k === n - 1 && ev.type === 'BOS'; });
  const h4 = down.slice(0, n), c = h4.at(-1).c, d1 = bars(zig(40, 400, false), 86_400_000, t0 - 60 * 86_400_000);
  const d = decide({ m1: [{ t: h4.at(-1).t + H4, o: c, h: c, l: c, c }], h4, d1, engine: 'swing' });
  assert.equal(d.action, 'open'); assert.equal(d.dir, 'dn'); assert.ok(d.stop > d.entry);
});

test('gold alerts: devices switch on and off, at most 10', async () => {
  const { setAlerts } = await import('./worker.mjs'), rows = new Map();
  const db = { prepare(sql) { return { bind(...a) { this.a = a; return this; },
    async run() { if (sql.startsWith('INSERT INTO gold_subs')) rows.set(this.a[0], this.a[1]); if (sql.startsWith('DELETE FROM gold_subs')) rows.delete(this.a[0]); return {}; },
    async first() { return { n: [...rows.keys()].filter(k => k !== this.a[0]).length }; } }; } };
  const sub = i => ({ endpoint: 'https://push.example/' + i, keys: { p256dh: 'p', auth: 'a' } });
  for (let i = 0; i < 10; i++) assert.deepEqual(await setAlerts(db, sub(i), true), { on: true });
  await assert.rejects(setAlerts(db, sub(10), true), /too_many_devices/);
  assert.deepEqual(await setAlerts(db, sub(3), true), { on: true }); // same device again is fine
  await setAlerts(db, sub(3), false); assert.equal(rows.size, 9);
});

// A D1-shaped wrapper over in-memory SQLite, for the robot's real SQL.
async function d1() {
  const { DatabaseSync } = await import('node:sqlite'), sql = new DatabaseSync(':memory:');
  return { sql, prepare(q) { let a = []; const st = { bind(...x) { a = x; return st; },
    async run() { const r = sql.prepare(q).run(...a); return { meta: { changes: Number(r.changes) } }; },
    async first() { return sql.prepare(q).get(...a) ?? null; }, async all() { return { results: sql.prepare(q).all(...a) }; } }; return st; } };
}

test('health: one paused push after 90 minutes without gold prices while gold is open, one when back', async () => {
  const { run, goldOpen } = await import('./worker.mjs'), db = await d1(), sent = [];
  const wed = Date.UTC(2026, 11, 9, 10), bad = async () => { throw new Error('down'); };
  const at = t => async url => { const u = new URL(url), iv = u.searchParams.get('interval'), step = { '1m': 1, '4h': 240, '1d': 1440 }[iv] * 60_000, start = Math.floor(t / step) * step - 60 * step;
    return Response.json({ symbol: 'XAUUSD', interval: iv, bars: Array.from({ length: 60 }, (_, i) => ({ openTime: new Date(start + i * step).toISOString(), open: 4000, high: 4001, low: 3999, close: 4000, volume: 1 })) }); };
  const push = async (_e, title) => sent.push(title);
  assert.equal(goldOpen(Date.UTC(2026, 11, 12, 12)), false); assert.equal(goldOpen(wed), true); // Saturday shut, Wednesday open
  await run({ DB: db }, { fetcher: at(wed), now: wed, push }); // the feed works at 10:00
  for (const m of [30, 60, 100, 120]) await run({ DB: db }, { fetcher: bad, now: wed + m * 60_000, push }).catch(() => {});
  assert.deepEqual(sent, ['GRACEX AURUM · robot paused']);
  await run({ DB: db }, { fetcher: at(wed + 130 * 60_000), now: wed + 130 * 60_000, push });
  assert.deepEqual(sent, ['GRACEX AURUM · robot paused', 'GRACEX AURUM · robot back']);
});

test('one alert switch: gold alerts reach GraceX alert phones too, once each, respecting their filter', async () => {
  const { init, setAlerts } = await import('./worker.mjs'), db = await d1();
  await init(db);
  db.sql.exec(`CREATE TABLE gx8_subs(id TEXT, subscription TEXT, filter TEXT)`);
  const sub = n => JSON.stringify({ endpoint: 'https://push.example/' + n, keys: { p256dh: 'p', auth: 'a' } });
  db.sql.prepare(`INSERT INTO gx8_subs VALUES(?,?,?)`).run('a', sub('all'), '*');
  db.sql.prepare(`INSERT INTO gx8_subs VALUES(?,?,?)`).run('b', sub('btc'), 'BTCUSD,ETHUSD');
  db.sql.prepare(`INSERT INTO gx8_subs VALUES(?,?,?)`).run('c', sub('own'), '*');
  await setAlerts(db, JSON.parse(sub('own')), true);
  const { targets } = await import('./worker.mjs');
  assert.deepEqual((await targets(db)).map(r => r.endpoint).sort(), ['https://push.example/all', 'https://push.example/own']);
});

test('alert status: a phone with GraceX alerts on shows gold alerts on', async () => {
  const { alertsOn } = await import('./worker.mjs'), db = await d1();
  db.sql.exec(`CREATE TABLE gx8_subs(id TEXT, subscription TEXT, filter TEXT)`);
  db.sql.prepare(`INSERT INTO gx8_subs VALUES(?,?,?)`).run('a', JSON.stringify({ endpoint: 'https://push.example/me', keys: { p256dh: 'p', auth: 'a' } }), '*');
  assert.equal(await alertsOn(db, 'https://push.example/me'), true);
  assert.equal(await alertsOn(db, 'https://push.example/other'), false);
});
