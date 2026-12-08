// GraceX HighWin: one rule set shared by the robot (central.mjs), the chart (scanner-control.js)
// and the backtest (highwin-lab.mjs). Closed candles only. Every caller passes candles and the
// time T at which the decision is made; nothing at or after T is ever read.
export const HIGHWIN=Object.freeze({
 entry:'15m',
 // 1m is optional in the rule and left out: a year of 1m history is not available to test it,
 // and the live rule must be the tested rule. With 1m out, "4 of 5" means all four of these agree.
 frames:['5m','15m','1h','4h'],agree:4,window:120,
 pullbackBars:6,volumeBars:20,adxMin:20,rsiLong:[45,70],rsiShort:[30,55],
 stopAtr:1.5,maxStopAtr:3,maxSpreadOfStop:.1,
 partialR:1,targetR:2.5,timeStopBars:12,timeStopR:.5,
 maxOpen:4,maxPerSide:2,cooldownBars:6,dailyStopR:-3,costPct:.2
});
export const STEP=Object.freeze({'1m':6e4,'5m':3e5,'15m':9e5,'1h':36e5,'4h':144e5});

// Closed candles at time T, newest last, at most `window` of them.
export function closedAt(bars,step,T,window=HIGHWIN.window){
 let end=(bars||[]).length;while(end>0&&bars[end-1].time+step>T)end--;
 return bars.slice(Math.max(0,end-window),end).filter(b=>!b.isOpen);
}
export function ema(values,n){
 const out=new Array(values.length).fill(NaN);if(values.length<n)return out;
 let e=values.slice(0,n).reduce((a,b)=>a+b,0)/n;out[n-1]=e;const k=2/(n+1);
 for(let i=n;i<values.length;i++){e+=k*(values[i]-e);out[i]=e;}
 return out;
}
const wilder=(values,n,start)=>{const out=new Array(values.length).fill(NaN);if(values.length<start+n)return out;let s=0;for(let i=start;i<start+n;i++)s+=values[i];let w=s/n;out[start+n-1]=w;for(let i=start+n;i<values.length;i++){w=(w*(n-1)+values[i])/n;out[i]=w;}return out;};
const trueRange=bars=>bars.map((b,i)=>i?Math.max(b.high-b.low,Math.abs(b.high-bars[i-1].close),Math.abs(b.low-bars[i-1].close)):b.high-b.low);
export const atr=(bars,n=14)=>wilder(trueRange(bars),n,1);
export function rsi(closes,n=14){
 const up=closes.map((c,i)=>i?Math.max(0,c-closes[i-1]):0),dn=closes.map((c,i)=>i?Math.max(0,closes[i-1]-c):0);
 const u=wilder(up,n,1),d=wilder(dn,n,1);return u.map((x,i)=>Number.isFinite(x)?(d[i]===0?100:100-100/(1+x/d[i])):NaN);
}
export function adx(bars,n=14){
 const plus=bars.map((b,i)=>{if(!i)return 0;const u=b.high-bars[i-1].high,d=bars[i-1].low-b.low;return u>d&&u>0?u:0;});
 const minus=bars.map((b,i)=>{if(!i)return 0;const u=b.high-bars[i-1].high,d=bars[i-1].low-b.low;return d>u&&d>0?d:0;});
 const tr=wilder(trueRange(bars),n,1),p=wilder(plus,n,1),m=wilder(minus,n,1);
 const dx=tr.map((t,i)=>{if(!Number.isFinite(t)||t===0)return NaN;const a=100*p[i]/t,b=100*m[i]/t;return a+b?100*Math.abs(a-b)/(a+b):0;});
 const first=dx.findIndex(Number.isFinite);return first<0?dx:wilder(dx.map(v=>Number.isFinite(v)?v:0),n,first);
}
// A timeframe points long when close > EMA21 > EMA55, short when close < EMA21 < EMA55.
export function direction(bars){
 if(bars.length<55)return 'none';
 const c=bars.map(b=>b.close),e21=ema(c,21).at(-1),e55=ema(c,55).at(-1),x=c.at(-1);
 return x>e21&&e21>e55?'long':x<e21&&e21<e55?'short':'none';
}
// BTC 4h close above EMA50 allows longs, below allows shorts.
export function btcRegime(btc4h){
 if(btc4h.length<50)return 'none';const c=btc4h.map(b=>b.close),e=ema(c,50).at(-1);
 return c.at(-1)>e?'long':c.at(-1)<e?'short':'none';
}

const no=(reason,checks={})=>({side:'none',reason,checks});
// The HighWin read on the 15m candle that closes at T. frames: {'5m','15m','1h','4h'} candles, btc4h: BTC 4h candles.
export function highwinSignal({frames,btc4h,T}){
 const f=Object.fromEntries(HIGHWIN.frames.map(i=>[i,closedAt(frames?.[i]||[],STEP[i],T)]));
 const btc=closedAt(btc4h||[],STEP['4h'],T),bars=f['15m'],L=bars.length-1;
 if(bars.length<100||f['4h'].length<60||f['1h'].length<60||f['5m'].length<60||bars.at(-1).time+STEP['15m']!==T)return no('Waiting for enough closed candles.');
 const dirs=Object.fromEntries(HIGHWIN.frames.map(i=>[i,direction(f[i])]));
 const d=dirs['1h']===dirs['4h']?dirs['1h']:'none',checks={dirs};
 if(d==='none')return no('1h and 4h do not agree.',checks);
 const agree=HIGHWIN.frames.filter(i=>dirs[i]===d).length;checks.agree=agree;
 if(agree<HIGHWIN.agree)return no(agree+' of '+HIGHWIN.frames.length+' timeframes agree; '+HIGHWIN.agree+' needed.',checks);
 const regime=btcRegime(btc);checks.btc=regime;
 if(regime!==d)return no('BTC 4h trend does not allow '+d+'s.',checks);
 const strength=adx(f['4h']).at(-1);checks.adx=strength;
 if(!(strength>HIGHWIN.adxMin))return no('4h ADX '+(Number.isFinite(strength)?strength.toFixed(1):'n/a')+' is not above '+HIGHWIN.adxMin+'.',checks);
 const c=bars.map(b=>b.close),e21=ema(c,21),e55=ema(c,55),a=atr(bars),r=rsi(c),s=d==='long'?1:-1,b=bars[L];
 const win=bars.slice(L-HIGHWIN.pullbackBars,L),from=L-HIGHWIN.pullbackBars;
 const touched=win.some((x,k)=>s>0?x.low<=e21[from+k]:x.high>=e21[from+k]);
 const broke=win.some((x,k)=>s>0?x.close<e55[from+k]:x.close>e55[from+k]);
 checks.pullback=touched&&!broke;
 if(!touched)return no('No pullback to EMA21 in the last '+HIGHWIN.pullbackBars+' candles.',checks);
 if(broke)return no('The pullback closed beyond EMA55.',checks);
 if(!(s*(b.close-e21[L])>0&&s*(b.close-(s>0?bars[L-1].high:bars[L-1].low))>0))return no('No close beyond EMA21 and the prior candle '+(s>0?'high':'low')+'.',checks);
 const avg=bars.slice(L-HIGHWIN.volumeBars,L).reduce((n,x)=>n+(x.volume||0),0)/HIGHWIN.volumeBars;checks.volume=avg>0?b.volume/avg:0;
 if(!(b.volume>avg))return no('Trigger volume is not above its 20-candle average.',checks);
 const [lo,hi]=s>0?HIGHWIN.rsiLong:HIGHWIN.rsiShort;checks.rsi=r[L];
 if(!(r[L]>=lo&&r[L]<=hi))return no('RSI '+r[L].toFixed(1)+' is outside '+lo+'–'+hi+'.',checks);
 const extreme=s>0?Math.min(...[...win,b].map(x=>x.low)):Math.max(...[...win,b].map(x=>x.high));
 return {side:d,at:b.time,T,close:b.close,atr:a[L],ema21:e21[L],extreme,stop:extreme-s*HIGHWIN.stopAtr*a[L],checks,
  reason:(d==='long'?'Long':'Short')+': '+agree+'/'+HIGHWIN.frames.length+' timeframes, BTC 4h '+regime+', 4h ADX '+strength.toFixed(1)+', pullback to EMA21, trigger volume '+checks.volume.toFixed(2)+'×, RSI '+r[L].toFixed(1)+'.'};
}
// Entry, stop and targets once the fill price (the next candle's open) is known. Null = skip, with the reason.
export function highwinPlan(signal,entry,quote=null){
 const s=signal.side==='long'?1:-1,risk=s*(entry-signal.stop);
 if(!(entry>0)||!(risk>0))return {plan:null,reason:'Price is already beyond the stop.'};
 if(risk>HIGHWIN.maxStopAtr*signal.atr)return {plan:null,reason:'Stop is wider than '+HIGHWIN.maxStopAtr+' ATR.'};
 if(quote&&Number(quote.ask)-Number(quote.bid)>HIGHWIN.maxSpreadOfStop*risk)return {plan:null,reason:'Spread is above 10% of the stop distance.'};
 return {plan:{side:signal.side,entry,stop:signal.stop,initialStop:signal.stop,risk,tp1:entry+s*HIGHWIN.partialR*risk,tp2:entry+s*HIGHWIN.targetR*risk,target:entry+s*HIGHWIN.targetR*risk},reason:''};
}
// One closed 15m candle of an open HighWin trade. ema21 is EMA21 at that candle's close.
// Stop first. +1R closes half and moves the stop to entry; the rest exits at +2.5R, on a close back
// through EMA21, or after 12 candles that never reached +0.5R. Cost is charged once on the whole size.
export function highwinStep(t,bar,ema21,costPct=HIGHWIN.costPct){
 const s=t.side==='long'?1:-1,R=p=>s*(p-t.entry)/t.risk,x={...t,bars:(t.bars||0)+1};
 const close=(price,reason)=>{
  const rest=R(price),gross=(x.half?.5*HIGHWIN.partialR:0)+(x.half?.5:1)*rest,cost=costPct/100*t.entry/t.risk;
  return {...x,status:'CLOSED',exit:price,closedAt:bar.time+STEP['15m'],exitReason:reason,grossR:gross,pnlR:gross-cost,win:x.half||gross>0};
 };
 const fav=R(s>0?bar.high:bar.low),adv=s>0?bar.low<=x.stop:bar.high>=x.stop;
 if(adv)return close(s>0?Math.min(x.stop,bar.open):Math.max(x.stop,bar.open),x.half?'Breakeven stop':'Stop loss');
 if(!x.half&&fav>=HIGHWIN.partialR){
  x.half=true;x.stop=t.entry;
  // Path guess: a candle that closed against the trade went to its high (low) first, then back through entry.
  if(s*(bar.close-bar.open)<0&&(s>0?bar.low<=t.entry:bar.high>=t.entry)&&fav<HIGHWIN.targetR)return close(t.entry,'Breakeven stop');
 }
 if(fav>=HIGHWIN.targetR)return close(t.tp2,'Target +'+HIGHWIN.targetR+'R');
 if(Number.isFinite(ema21)&&s*(bar.close-ema21)<0)return close(bar.close,'Closed back through EMA21');
 x.best=Math.max(x.best||0,fav);
 if(x.bars>=HIGHWIN.timeStopBars&&x.best<HIGHWIN.timeStopR)return close(bar.close,'Time stop');
 return x;
}
// Portfolio limits, checked before every new entry.
export function highwinCanOpen({open=[],closed=[],symbol,side,T}){
 if(open.length>=HIGHWIN.maxOpen)return {ok:false,reason:'Limit reached: '+HIGHWIN.maxOpen+' open trades.'};
 if(open.filter(t=>t.side===side).length>=HIGHWIN.maxPerSide)return {ok:false,reason:'Limit reached: '+HIGHWIN.maxPerSide+' '+side+'s open.'};
 if(open.some(t=>t.symbol===symbol))return {ok:false,reason:'A trade on this coin is already open.'};
 const loss=closed.filter(t=>t.symbol===symbol&&t.pnlR<0&&t.closedAt<=T).sort((a,b)=>b.closedAt-a.closedAt)[0];
 if(loss&&T<loss.closedAt+HIGHWIN.cooldownBars*STEP['15m'])return {ok:false,reason:'Cooldown: '+HIGHWIN.cooldownBars+' candles after a loss on this coin.'};
 const day=Math.floor(T/864e5),today=closed.filter(t=>Math.floor(t.closedAt/864e5)===day&&t.closedAt<=T).reduce((n,t)=>n+t.pnlR,0);
 if(today<=HIGHWIN.dailyStopR)return {ok:false,reason:'Daily stop: '+today.toFixed(2)+'R today.'};
 return {ok:true,reason:''};
}
