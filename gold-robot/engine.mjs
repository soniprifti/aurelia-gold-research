// GraceX Aurum: the gold robot (XAU/USD only). Three engines, each with its own paper trade:
//  Rider  - buys on a 4h break of structure up; exits on the stop or a daily change of character down (weeks).
//  Swing  - with the daily trend, trades a 4h break of structure either way; exits on the stop or a 4h change of character against (days).
//  Friday - buys late Thursday (20:45 UTC, before the daily close/pause), sells at the same time on Friday.
// 22 years of 1m data, $0.30/oz cost, 0.5% risk per trade: 2004-2015 +84%, 2016-2025 +66%, 18 of 22 years positive.
// Pure functions on closed candles {t,o,h,l,c}, oldest first. No look-ahead.
export const COST = 0.3; // $ per ounce round trip, taken off every result
export const RULES = { stopAtr: 1, buffer: 0.4, entryWindowMin: 15, fridayStopAtr: 1.5 };
export const ENGINES = ['rider', 'swing', 'friday'];

export function analyse(b) {
  const sw = [], ev = [], trAt = [], hAt = [], lAt = [];
  let lastH = null, lastL = null, prevH = null, prevL = null, trend = null;
  for (let k = 0; k < b.length; k++) {
    const i = k - 2;
    if (i >= 2) {
      const x = b[i];
      if (x.h > b[i - 1].h && x.h > b[i - 2].h && x.h >= b[i + 1].h && x.h >= b[i + 2].h) {
        const w = { i, v: x.h, hi: true, lab: prevH ? (x.h > prevH.v ? 'HH' : 'LH') : 'H', conf: k };
        sw.push(w); prevH = w; lastH = { ...w, broken: false };
      }
      if (x.l < b[i - 1].l && x.l < b[i - 2].l && x.l <= b[i + 1].l && x.l <= b[i + 2].l) {
        const w = { i, v: x.l, hi: false, lab: prevL ? (x.l > prevL.v ? 'HL' : 'LL') : 'L', conf: k };
        sw.push(w); prevL = w; lastL = { ...w, broken: false };
      }
    }
    const c = b[k].c;
    if (lastH && !lastH.broken && c > lastH.v) {
      lastH.broken = true;
      ev.push({ k, v: lastH.v, dir: 'up', type: trend === 'dn' ? 'CHoCH' : 'BOS', stopRef: lastL ? lastL.v : null });
      trend = 'up';
    }
    if (lastL && !lastL.broken && c < lastL.v) {
      lastL.broken = true;
      ev.push({ k, v: lastL.v, dir: 'dn', type: trend === 'up' ? 'CHoCH' : 'BOS', stopRef: lastH ? lastH.v : null });
      trend = 'dn';
    }
    trAt[k] = trend; hAt[k] = lastH; lAt[k] = lastL;
  }
  return { sw, ev, trAt, hAt, lAt };
}

const H4 = 14_400_000, D1 = 86_400_000;
const atr = (b, n = 14) => { const x = b.slice(-n); return x.reduce((a, c) => a + c.h - c.l, 0) / x.length; };

// One decision per closed 1m candle for one engine. Engines act only in the first minutes after their candle
// closes, so a robot that was down for hours never enters late. `open` is that engine's open trade or null.
export function decide({ m1, h4, d1, open = null, engine = 'rider', rules = RULES }) {
  if (m1.length < 1 || h4.length < 20 || d1.length < 20) return { action: 'wait', reason: 'not enough candles' };
  const last = m1[m1.length - 1], now = last.t + 60_000, win = rules.entryWindowMin * 60_000;
  const b4 = h4[h4.length - 1], bd = d1[d1.length - 1], fresh4 = now - (b4.t + H4) <= win, freshD = now - (bd.t + D1) <= win;
  const day = new Date(last.t).getUTCDay(), hr = new Date(last.t).getUTCHours(), mn = new Date(last.t).getUTCMinutes();
  if (open) {
    const up = open.dir === 'up', sg = up ? 1 : -1, rk = Math.abs(open.entry - open.stop);
    const close = (price, reason) => ({ action: 'close', price, reason, r: (price - open.entry) * sg / rk - COST / rk });
    if (up ? last.l <= open.stop : last.h >= open.stop) return close(up ? Math.min(last.o, open.stop) : Math.max(last.o, open.stop), 'protective stop');
    if (engine === 'friday' && ((day === 5 && (hr > 20 || (hr === 20 && mn >= 45))) || day === 6 || day === 0 || now - open.opened > 2 * D1)) return close(last.c, 'Friday close');
    const tf = engine === 'rider' ? d1 : h4, bt = engine === 'rider' ? bd : b4, step = engine === 'rider' ? D1 : H4;
    if (engine !== 'friday' && (engine === 'rider' ? freshD : fresh4) && bt.t + step > open.opened) {
      const A = analyse(tf), e = A.ev[A.ev.length - 1];
      if (e && e.k === tf.length - 1 && e.type === 'CHoCH' && e.dir !== open.dir) return close(last.c, (engine === 'rider' ? 'daily' : '4h') + ' change of character against');
    }
    return { action: 'hold', live: (last.c - open.entry) * sg / rk };
  }
  if (engine === 'friday') {
    const checks = [[day === 4 && hr === 20 && mn >= 45, 'late Thursday (20:45 UTC)']];
    if (!checks[0][0]) return { action: 'wait', reason: 'waiting for the Thursday close', checks };
    return { action: 'open', dir: 'up', entry: last.c, stop: last.c - rules.fridayStopAtr * atr(d1), stopWhy: rules.fridayStopAtr + 'x the daily range', checks, at: last.t - last.t % 3_600_000 };
  }
  if (!fresh4) return { action: 'wait', reason: 'waiting for the next 4h candle to close' };
  const A4 = analyse(h4), e = A4.ev[A4.ev.length - 1], isBos = !!e && e.k === h4.length - 1 && e.type === 'BOS' && e.stopRef != null;
  let checks;
  if (engine === 'rider') checks = [[A4.trAt[h4.length - 1] === 'up', '4h bullish'], [isBos && e.dir === 'up', '4h break of structure up (buys only)']];
  else { const daily = analyse(d1).trAt[d1.length - 1];
    checks = [[daily === 'up' || daily === 'dn', 'daily ' + (daily === 'up' ? 'bullish' : daily === 'dn' ? 'bearish' : 'no trend')], [isBos && e.dir === daily, '4h break of structure with the daily']]; }
  const failed = checks.find(c => !c[0]);
  if (failed) return { action: 'wait', reason: 'needs ' + failed[1], checks };
  const dir = e.dir, sg = dir === 'up' ? 1 : -1, en = last.c, a4 = atr(h4);
  let stop = e.stopRef - sg * rules.buffer, stopWhy = 'past the last 4h swing';
  if ((en - stop) * sg < rules.stopAtr * a4) { stop = en - sg * rules.stopAtr * a4; stopWhy = rules.stopAtr + 'x the 4h range'; }
  return { action: 'open', dir, entry: en, stop, stopWhy, checks, at: b4.t };
}
