// Gold robot rules (buys only, held for weeks): buy on a 4h break of structure up.
// Stop past the last 4h swing low (at least one 4h average range). Exit on that stop or a daily change of character down.
// Chosen by walk-forward: each year 2010-2025 picked from 24 rule sets using earlier years only (+89.6R, 168 trades), cost included.
// Pure functions on closed candles {t,o,h,l,c}, oldest first. No look-ahead.
export const COST = 0.3; // $ per ounce round trip, taken off every result
export const RULES = { stopAtr: 1, buffer: 0.4, entryWindowMin: 15 };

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

const H4 = 14_400_000;
const atr = (b, n = 14) => { const x = b.slice(-n); return x.reduce((a, c) => a + c.h - c.l, 0) / x.length; };

// One decision per closed 1m candle. Acts on a 4h candle only in the first minutes after it closes,
// so a robot that was down for hours never enters late. `open` is the robot's open trade or null.
export function decide({ m1, h4, d1, open = null, rules = RULES }) {
  if (m1.length < 1 || h4.length < 20 || d1.length < 20) return { action: 'wait', reason: 'not enough candles' };
  const last = m1[m1.length - 1], now = last.t + 60_000, b4 = h4[h4.length - 1], fresh = now - (b4.t + H4) <= rules.entryWindowMin * 60_000;
  if (open) {
    const up = open.dir === 'up', sg = up ? 1 : -1, rk = Math.abs(open.entry - open.stop);
    const close = (price, reason) => ({ action: 'close', price, reason, r: (price - open.entry) * sg / rk - COST / rk });
    if (up ? last.l <= open.stop : last.h >= open.stop) return close(up ? Math.min(last.o, open.stop) : Math.max(last.o, open.stop), 'protective stop');
    const bd = d1[d1.length - 1];
    if (now - (bd.t + 86_400_000) <= rules.entryWindowMin * 60_000 && bd.t + 86_400_000 > open.opened) {
      const AD = analyse(d1), e = AD.ev[AD.ev.length - 1];
      if (e && e.k === d1.length - 1 && e.type === 'CHoCH' && e.dir !== open.dir) return close(last.c, 'daily change of character against');
    }
    return { action: 'hold', live: (last.c - open.entry) * sg / rk };
  }
  if (!fresh) return { action: 'wait', reason: 'waiting for the next 4h candle to close' };
  const A4 = analyse(h4), e = A4.ev[A4.ev.length - 1];
  const checks = [[A4.trAt[h4.length - 1] === 'up', '4h bullish'],
    [!!e && e.k === h4.length - 1 && e.type === 'BOS' && e.dir === 'up' && e.stopRef != null, '4h break of structure up (buys only)']];
  const failed = checks.find(c => !c[0]);
  if (failed) return { action: 'wait', reason: 'needs ' + failed[1], checks };
  const dir = e.dir, sg = dir === 'up' ? 1 : -1, en = last.c, a4 = atr(h4);
  let stop = e.stopRef - sg * rules.buffer, stopWhy = 'past the last 4h swing';
  if ((en - stop) * sg < rules.stopAtr * a4) { stop = en - sg * rules.stopAtr * a4; stopWhy = rules.stopAtr + 'x the 4h range'; }
  return { action: 'open', dir, entry: en, stop, stopWhy, checks, at: b4.t };
}
