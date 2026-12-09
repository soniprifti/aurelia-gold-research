// Replays the robot minute by minute on a 1m CSV, seeing only the last 120 closed candles per timeframe,
// exactly as the live feed delivers them. Usage: node gold-robot/backtest.mjs file.csv [utcOffsetHours|ny]
import { readFileSync } from 'node:fs';
import { decide } from './engine.mjs';

// US daylight saving: second Sunday of March to first Sunday of November (both at 07:00 UTC, near enough).
const usDst = t => { const y = new Date(t).getUTCFullYear(), sun = (m, n) => { const d = new Date(Date.UTC(y, m, 1)); return Date.UTC(y, m, 1 + (7 - d.getUTCDay()) % 7 + 7 * (n - 1), 7); }; return t >= sun(2, 2) && t < sun(10, 1); };
// offsetHours: a number, or 'ny' for broker files whose day starts at the New York close (UTC+2 winter, UTC+3 summer).
export function parseCsv(text, offsetHours = 0) {
  return text.trim().split(/\r?\n/).map(l => l.split(',')).filter(r => /^\d{4}[-.]\d{2}[-.]\d{2}$/.test(r[0]))
    .map(r => { const [Y, M, D] = r[0].split(/[-.]/).map(Number), [h, m] = r[1].split(':').map(Number);
      const raw = Date.UTC(Y, M - 1, D, h, m), off = offsetHours === 'ny' ? (usDst(raw - 2 * 3_600_000) ? 3 : 2) : offsetHours;
      return { t: raw - off * 3_600_000, o: +r[2], h: +r[3], l: +r[4], c: +r[5] }; })
    .sort((a, b) => a.t - b.t);
}
function bucket(m1, mins) {
  const out = [], ms = mins * 60_000; let cur = null;
  for (const b of m1) {
    const s = Math.floor(b.t / ms) * ms;
    if (!cur || cur.t !== s) { if (cur) out.push(cur); cur = { t: s, o: b.o, h: b.h, l: b.l, c: b.c, end: b.t }; }
    else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.end = b.t; }
  }
  if (cur) out.push(cur);
  return out;
}
export function replay(m1, { window = 120 } = {}) {
  const tf = { m15: bucket(m1, 15), h1: bucket(m1, 60), h4: bucket(m1, 240) }, ptr = { m15: 0, h1: 0, h4: 0 }, ms = { m15: 900_000, h1: 3_600_000, h4: 14_400_000 };
  const trades = []; let open = null;
  for (let k = 120; k < m1.length; k++) {
    const now = m1[k].t + 60_000, view = {};
    for (const key of ['m15', 'h1', 'h4']) { while (ptr[key] < tf[key].length && tf[key][ptr[key]].t + ms[key] <= now) ptr[key]++; view[key] = tf[key].slice(Math.max(0, ptr[key] - window), ptr[key]); }
    const d = decide({ m1: m1.slice(k - window + 1, k + 1), ...view, open });
    if (d.action === 'open') { open = { dir: d.dir, entry: d.entry, stop: d.stop, opened: now }; trades.push({ ...open, k }); }
    else if (d.action === 'close') { Object.assign(trades[trades.length - 1], { exit: d.price, reason: d.reason, r: d.r }); open = null; }
  }
  return trades;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const off = process.argv[3] === 'ny' ? 'ny' : Number(process.argv[3] ?? 0), m1 = parseCsv(readFileSync(process.argv[2], 'utf8'), off);
  const t = replay(m1).filter(x => x.r != null), sum = t.reduce((a, x) => a + x.r, 0), won = t.filter(x => x.r > 0).length;
  console.log(`${m1.length} candles · ${t.length} trades · ${t.length ? Math.round(won / t.length * 100) : 0}% won · ${sum >= 0 ? '+' : ''}${sum.toFixed(2)}R · avg ${(t.length ? sum / t.length : 0).toFixed(3)}R`);
  const by = {}; for (const x of t) (by[x.reason] ??= []).push(x.r);
  for (const [k, v] of Object.entries(by)) console.log(`  ${k}: ${v.length} · ${v.reduce((a, b) => a + b, 0).toFixed(2)}R`);
}
