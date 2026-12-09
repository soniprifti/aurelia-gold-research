// Gold robot rules: trade with the 4h and 1h, from the right side of the 1h range,
// in London/New York hours, when the 1m changes character the same way.
// Pure functions on closed candles {t,o,h,l,c}, oldest first. No look-ahead.
export const COST = 0.3; // $ per ounce round trip, taken off every result
export const RULES = { session: [7, 17], stopAtr: 1.2, minRoom: 1, nyCloseHour: 21, round: 25 };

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

const hourUTC = t => new Date(t).getUTCHours();
const atr = (b, n = 14) => { const x = b.slice(-n); return x.reduce((a, c) => a + c.h - c.l, 0) / x.length; };

export function levels(h1, m15, now, round = RULES.round) {
  const day = new Date(now); day.setUTCHours(0, 0, 0, 0);
  const t0 = day.getTime(), p0 = t0 - 86_400_000, out = [];
  const prev = h1.filter(b => b.t >= p0 && b.t < t0);
  if (prev.length) out.push([Math.max(...prev.map(b => b.h)), 'yesterday high'], [Math.min(...prev.map(b => b.l)), 'yesterday low']);
  const asia = m15.filter(b => b.t >= t0 && b.t < t0 + 7 * 3_600_000);
  if (asia.length && now >= t0 + 7 * 3_600_000) out.push([Math.max(...asia.map(b => b.h)), 'Asia high'], [Math.min(...asia.map(b => b.l)), 'Asia low']);
  const last = m15.length ? m15[m15.length - 1].c : 0, r = Math.round(last / round) * round;
  for (let v = r - 3 * round; v <= r + 3 * round; v += round) out.push([v, 'round ' + v]);
  return out;
}

// One decision per closed 1m candle. `open` is the robot's open trade or null.
export function decide({ m1, m15, h1, h4, open = null, rules = RULES }) {
  if (m1.length < 20 || m15.length < 20 || h1.length < 20 || h4.length < 20) return { action: 'wait', reason: 'not enough candles' };
  const last = m1[m1.length - 1], now = last.t + 60_000, A15 = analyse(m15);
  if (open) {
    const up = open.dir === 'up', sg = up ? 1 : -1, rk = Math.abs(open.entry - open.stop);
    const close = (price, reason) => ({ action: 'close', price, reason, r: (price - open.entry) * sg / rk - COST / rk });
    if (up ? last.l <= open.stop : last.h >= open.stop) return close(open.stop, 'protective stop');
    const e15 = A15.ev[A15.ev.length - 1];
    if (e15 && e15.k === m15.length - 1 && e15.type === 'CHoCH' && e15.dir !== open.dir && m15[e15.k].t + 900_000 > open.opened) return close(m15[e15.k].c, '15m change of character against');
    if (hourUTC(last.t) === rules.nyCloseHour && hourUTC(last.t - 60_000) !== rules.nyCloseHour) return close(last.c, 'New York close');
    return { action: 'hold', live: (last.c - open.entry) * sg / rk };
  }
  const A1 = analyse(m1), e = A1.ev[A1.ev.length - 1];
  if (!e || e.k !== m1.length - 1 || e.type !== 'CHoCH' || e.stopRef == null) return { action: 'wait', reason: 'no 1m change of character' };
  const A1h = analyse(h1), A4 = analyse(h4), dir = e.dir, up = dir === 'up', sg = up ? 1 : -1, en = last.c;
  const H = A1h.hAt[h1.length - 1], L = A1h.lAt[h1.length - 1], eq = H && L ? (H.v + L.v) / 2 : null;
  const checks = [
    [A4.trAt[h4.length - 1] === dir, '4h ' + (up ? 'bullish' : 'bearish')],
    [A1h.trAt[h1.length - 1] === dir, '1h ' + (up ? 'bullish' : 'bearish')],
    [eq != null && (up ? en < eq : en > eq), up ? 'in 1h discount' : 'in 1h premium'],
    [hourUTC(last.t) >= rules.session[0] && hourUTC(last.t) < rules.session[1], 'London/New York hours'],
  ];
  const failed = checks.find(c => !c[0]);
  if (failed) return { action: 'wait', reason: 'needs ' + failed[1], checks };
  const ref15 = up ? A15.lAt[m15.length - 1] : A15.hAt[m15.length - 1];
  const refs = [e.stopRef].concat(ref15 && (ref15.v - en) * sg < 0 ? [ref15.v] : []);
  const ref = up ? Math.min(...refs) : Math.max(...refs), a15 = atr(m15);
  let stop = ref - sg * 0.4, stopWhy = ref15 && ref === ref15.v ? 'past the 15m swing' : 'past the 1m swing';
  if (Math.abs(en - stop) < rules.stopAtr * a15) { stop = en - sg * rules.stopAtr * a15; stopWhy = rules.stopAtr + 'x the 15m range'; }
  const rk = Math.abs(en - stop);
  if (rk > 40) return { action: 'wait', reason: 'stop too wide' };
  const next = levels(h1, m15, now, rules.round).filter(l => (l[0] - en) * sg > 0.3).sort((a, b) => (a[0] - b[0]) * sg)[0];
  const room = next ? (next[0] - en) * sg / rk : 9;
  if (room < rules.minRoom) return { action: 'wait', reason: 'level too close: ' + next[1] };
  return { action: 'open', dir, entry: en, stop, stopWhy, next, room, checks, at: last.t };
}
