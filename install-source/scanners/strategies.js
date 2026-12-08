// GraceX strategy scanners. Pure functions over completed candles: no network, no clock.
// Each returns {signal|null, reason}. signal: {side,at,entry,stop,tp1,tp2,tp3,manage}.
// Rules are GraceX's own, built from public trading methods, and must pass scanner-lab backtests
// (see proof.json) before the app shows their signals on a market.
const avg=a=>a.reduce((s,n)=>s+n,0)/a.length;
function emaSeries(v,n){const k=2/(n+1),o=[];let m=v[0];for(let i=0;i<v.length;i++){m=i?m+(v[i]-m)*k:v[i];o.push(m);}return o;}
function rsiSeries(v,n=14){const o=Array(v.length).fill(50);let g=0,l=0;for(let i=1;i<v.length;i++){const d=v[i]-v[i-1],up=Math.max(0,d),dn=Math.max(0,-d);if(i<=n){g+=up/n;l+=dn/n;}else{g=(g*(n-1)+up)/n;l=(l*(n-1)+dn)/n;}if(i>=n)o[i]=g+l?100*g/(g+l):50;}return o;}
function atrAt(b,i,n=14){const s=Math.max(1,i-n+1);let t=0;for(let j=s;j<=i;j++)t+=Math.max(b[j].high-b[j].low,Math.abs(b[j].high-b[j-1].close),Math.abs(b[j].low-b[j-1].close));return t/(i-s+1);}
function bandAt(c,i,n=20,w=2){const a=c.slice(i-n+1,i+1),m=avg(a),sd=Math.sqrt(avg(a.map(x=>(x-m)**2)));return {mid:m,up:m+w*sd,lo:m-w*sd};}
const hi=a=>Math.max(...a.map(r=>r.high)),lo=a=>Math.min(...a.map(r=>r.low));
function plan(side,bar,stop,atr,{min=.5,max=3}={}){
 const d=side==='BUY'?1:-1,entry=bar.close,risk=d*(entry-stop);
 if(!(atr>0&&risk>=min*atr&&risk<=max*atr&&stop>0))return null;
 return {side,at:bar.time,entry,stop,risk,tp1:entry+d*risk,tp2:entry+d*2*risk,tp3:entry+d*3*risk};
}
// Context arrays are computed once per replay; live callers pass only bars.
// p (from presets.js) swaps in the reference settings: trend EMAs, RSI length and minimum stop in ATR.
export function context(bars,p=null){const c=bars.map(b=>b.close);return p?{c,e20:emaSeries(c,p.mid),e50:emaSeries(c,p.slow),e55:emaSeries(c,p.slow),rsi:rsiSeries(c,p.rsi),stopAtr:p.stopAtr}:{c,e20:emaSeries(c,20),e50:emaSeries(c,50),e55:emaSeries(c,55),rsi:rsiSeries(c),stopAtr:1};}
const room=x=>({min:x.stopAtr,max:Math.max(3,x.stopAtr+1)});

// Sniper: trend on EMA 55, pullback into the middle band, RSI turns back through 50.
// One entry, then the stop steps up as the trade gains (managed in replay and paper).
export function sniper(bars,i=bars.length-1,x=context(bars)){
 if(i<80)return {signal:null,reason:'Needs 80 completed candles.'};
 const b=bars[i],e=x.e55,r=x.rsi,atr=atrAt(bars,i),slope=e[i]-e[i-5];
 const f=x.e20,dir=b.close>e[i]&&f[i]>e[i]&&slope>0&&f[i]>f[i-3]?1:b.close<e[i]&&f[i]<e[i]&&slope<0&&f[i]<f[i-3]?-1:0;
 if(!dir)return {signal:null,reason:'EMA 20, EMA 55 and price do not agree on one direction.'};
 let pulled=false;for(let j=i-4;j<i;j++){const band=bandAt(x.c,j);if(dir>0?bars[j].low<=band.mid:bars[j].high>=band.mid)pulled=true;}
 if(!pulled)return {signal:null,reason:'Waiting for a pullback to the middle band.'};
 if(!(dir>0?r[i-1]<50&&r[i]>=50:r[i-1]>50&&r[i]<=50))return {signal:null,reason:'Waiting for RSI to turn back through 50.'};
 if(dir*(b.close-b.open)<=0)return {signal:null,reason:'The trigger candle closed the wrong way.'};
 const swing=dir>0?Math.min(lo(bars.slice(i-6,i+1)),b.close-atr):Math.max(hi(bars.slice(i-6,i+1)),b.close+atr);
 const p=plan(dir>0?'BUY':'SELL',b,swing-dir*.1*atr,atr,room(x));
 return p?{signal:{...p,manage:'steps'},reason:'Trend, pullback and RSI turn agreed.'}:{signal:null,reason:'Stop would be too close or too far.'};
}

// Squeeze: Bollinger bands sit inside Keltner channels, then price breaks out with the trend.
export function squeeze(bars,i=bars.length-1,x=context(bars)){
 if(i<80)return {signal:null,reason:'Needs 80 completed candles.'};
 const inside=j=>{const b=bandAt(x.c,j),k=1.5*atrAt(bars,j,20),m=x.e20[j];return b.up<m+k&&b.lo>m-k;};
 let run=0;for(let j=i-1;j>i-30&&inside(j);j--)run++;
 if(run<6)return {signal:null,reason:'No volatility squeeze has formed.'};
 const b=bars[i],band=bandAt(x.c,i),atr=atrAt(bars,i),slope=x.e20[i]-x.e20[i-3];
 const dir=b.close>band.up&&slope>0?1:b.close<band.lo&&slope<0?-1:0;
 if(!dir)return {signal:null,reason:'Squeeze is coiling; waiting for the breakout.'};
 const box=bars.slice(i-run,i),edge=dir>0?lo(box):hi(box),mid=(hi(box)+lo(box))/2;
 const stop=dir>0?Math.min(edge,b.close-atr):Math.max(edge,b.close+atr);
 const p=plan(dir>0?'BUY':'SELL',b,stop,atr,room(x));
 return p?{signal:{...p,manage:'breakeven'},reason:'Volatility opened after a '+run+'-candle squeeze.'}:{signal:null,reason:'Stop would be too close or too far.'};
}

// Reversal: a fresh 40-candle extreme with RSI divergence, then a candle that takes out the prior bar.
export function reversal(bars,i=bars.length-1,x=context(bars)){
 if(i<80)return {signal:null,reason:'Needs 80 completed candles.'};
 const b=bars[i],p=bars[i-1],r=x.rsi,atr=atrAt(bars,i);
 for(const dir of [1,-1]){
  const w=bars.slice(i-40,i+1),ext=dir>0?lo(w):hi(w);
  const at=[i,i-1,i-2].find(j=>dir>0?bars[j].low===ext:bars[j].high===ext);
  if(at===undefined)continue;
  // Prior swing 8-30 candles back.
  let prior=-1;for(let j=at-8;j>=at-30;j--){const s=bars.slice(j-2,j+3);if(dir>0?bars[j].low===lo(s):bars[j].high===hi(s)){prior=j;break;}}
  if(prior<0)continue;
  const div=dir>0?r[at]>r[prior]+3&&r[at]<40:r[at]<r[prior]-3&&r[at]>60;
  if(!div)continue;
  if(!(dir>0?b.close>p.high&&b.close>b.open:b.close<p.low&&b.close<b.open))return {signal:null,reason:'Divergence found; waiting for the turn candle.'};
  const pl=plan(dir>0?'BUY':'SELL',b,ext-dir*.2*atr,atr,room(x));
  return pl?{signal:{...pl,manage:'breakeven'},reason:'New extreme with RSI divergence, then a turn candle.'}:{signal:null,reason:'Stop would be too close or too far.'};
 }
 return {signal:null,reason:'No exhausted extreme with RSI divergence.'};
}

export const STRATEGIES={sniper,squeeze,reversal};

// Chart lines each scanner reads, so switching scanner visibly changes the chart.
export function overlay(name,bars,x=context(bars),from=Math.max(80,bars.length-160)){
 const out=[];
 for(let i=from;i<bars.length;i++){
  const t=bars[i].time,band=bandAt(x.c,i);
  if(name==='sniper')out.push({time:t,lines:{ema55:x.e55[i],mid:band.mid}});
  else if(name==='squeeze'){const k=1.5*atrAt(bars,i,20),m=x.e20[i];out.push({time:t,lines:{bbUp:band.up,bbLo:band.lo,kcUp:m+k,kcLo:m-k},squeeze:band.up<m+k&&band.lo>m-k});}
  else if(name==='reversal')out.push({time:t,lines:{e50:x.e50[i]},rsi:x.rsi[i]});
 }
 return out;
}
// Past signals with their simulated result (stop first, target = 2R), for markers on the chart.
export function pastSignals(scan,bars,from=Math.max(80,bars.length-160)){
 const out=[];let busyUntil=-1;
 for(let i=from;i<bars.length;i++){
  if(i<=busyUntil)continue;
  const s=scan(i);if(!s)continue;
  const d=s.side==='BUY'?1:-1;let result=null,end=bars.length-1;
  for(let j=i+1;j<bars.length;j++){const b=bars[j];if(d>0?b.low<=s.stop:b.high>=s.stop){result=-1;end=j;break;}if(d>0?b.high>=s.tp2:b.low<=s.tp2){result=2;end=j;break;}}
  out.push({time:bars[i].time,side:s.side,price:d>0?bars[i].low:bars[i].high,result});busyUntil=end;
 }
 return out;
}
