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
  const d = decide({ m1: m, m15: m, h1: m, h4: m, open });
  assert.equal(d.action, 'close'); assert.equal(d.reason, 'protective stop');
  assert.ok(d.r < -1); // -1R minus cost
});

test('outside London/New York hours the robot waits', () => {
  const m = bars(zig(60, 100, true), 60_000, Date.UTC(2026, 11, 8, 2));
  const d = decide({ m1: m, m15: m, h1: m, h4: m });
  assert.equal(d.action, 'wait');
});

test('worker: closes an open paper trade at the stop and sends one alert', async () => {
  const now = Date.UTC(2026, 11, 8, 10, 0), rows = [], sent = [];
  const db = { prepare(sql) { return { bind(...a) { this.a = a; return this; }, async run() {
        if (sql.startsWith('UPDATE')) { rows[0].status = 'closed'; rows[0].r = this.a[2]; } return { meta: { changes: 1 } }; },
      async first() { return rows.find(r => r.status === 'open') || null; }, async all() { return { results: rows }; } }; } };
  const feed = async (url, opts) => {
    if (String(url).includes('telegram')) { sent.push(JSON.parse(opts.body).text); return new Response('{}'); }
    const u = new URL(url), iv = u.searchParams.get('interval'), step = { '1m': 1, '15m': 15, '1h': 60, '4h': 240 }[iv] * 60_000;
    const start = Math.floor(now / step) * step - 60 * step;
    return Response.json({ symbol: 'XAUUSD', interval: iv, bars: Array.from({ length: 60 }, (_, i) => ({ openTime: new Date(start + i * step).toISOString(), open: 4000, high: 4001, low: 3990, close: 4000, volume: 1 })) });
  };
  rows.push({ id: 'gold-1-up', dir: 'up', entry: 4000, stop: 3995, opened: now - 3_600_000, status: 'open' });
  const d = await run({ DB: db, TELEGRAM_TOKEN: 't', TELEGRAM_CHAT: 'c' }, { fetcher: feed, now });
  assert.equal(d.action, 'close'); assert.equal(rows[0].status, 'closed');
  assert.equal(sent.length, 1); assert.match(sent[0], /CLOSE BUY/);
});
