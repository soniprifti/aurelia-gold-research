// GraceX Trinity: Bias, Confirm and Wave. One rule set shared by the robot (central.mjs), the chart
// (scanner-control.js) and the backtest (trinity-lab.mjs). Closed candles only: every caller passes the
// candles that had closed at time T and the live price; nothing after T is read.
export const TRINITY=Object.freeze({
 biasFrames:['15m','30m','1h','4h'],trendFrames:['1m','5m','15m','30m','4h'],pocFrames:['15m','30m','1h'],waveFrames:['15m','30m','1h','5m'],
 window:120,adxTrend:20,adxStrong:30,pocBars:100,pocBins:24,volumeBars:20,stPeriod:10,stMult:3,expiryBars:3,nearAtr:.1,
 exitsR:[.5,1,1.5,2,3],minRR:1,maxOpen:4,costPct:.2
});
export const STEP=Object.freeze({'1m':6e4,'5m':3e5,'15m':9e5,'30m':18e5,'1h':36e5,'4h':144e5,'1d':864e5});

export function ema(values,n){
 const out=new Array(values.length).fill(NaN);if(values.length<n)return out;
 let e=values.slice(0,n).reduce((a,b)=>a+b,0)/n;out[n-1]=e;const k=2/(n+1);
 for(let i=n;i<values.length;i++){e+=k*(values[i]-e);out[i]=e;}
 return out;
}
const wilder=(values,n,start)=>{const out=new Array(values.length).fill(NaN);if(values.length<start+n)return out;let s=0;for(let i=start;i<start+n;i++)s+=values[i];let w=s/n;out[start+n-1]=w;for(let i=start+n;i<values.length;i++){w=(w*(n-1)+values[i])/n;out[i]=w;}return out;};
const trueRange=bars=>bars.map((b,i)=>i?Math.max(b.high-b.low,Math.abs(b.high-bars[i-1].close),Math.abs(b.low-bars[i-1].close)):b.high-b.low);
export const atr=(bars,n=14)=>wilder(trueRange(bars),n,1);
export function adx(bars,n=14){
 const plus=bars.map((b,i)=>{if(!i)return 0;const u=b.high-bars[i-1].high,d=bars[i-1].low-b.low;return u>d&&u>0?u:0;});
 const minus=bars.map((b,i)=>{if(!i)return 0;const u=b.high-bars[i-1].high,d=bars[i-1].low-b.low;return d>u&&d>0?d:0;});
 const tr=wilder(trueRange(bars),n,1),p=wilder(plus,n,1),m=wilder(minus,n,1);
 const dx=tr.map((t,i)=>{if(!Number.isFinite(t)||t===0)return NaN;const a=100*p[i]/t,b=100*m[i]/t;return a+b?100*Math.abs(a-b)/(a+b):0;});
 const first=dx.findIndex(Number.isFinite);return first<0?dx:wilder(dx.map(v=>Number.isFinite(v)?v:0),n,first);
}
// Supertrend(10, 3): dir 1 up, -1 down; line is the trailing band (the invalidation level).
export function supertrend(bars,n=TRINITY.stPeriod,mult=TRINITY.stMult){
 const a=atr(bars,n),dir=new Array(bars.length).fill(0),line=new Array(bars.length).fill(NaN);let up=NaN,dn=NaN,d=0;
 for(let i=0;i<bars.length;i++){
  if(!Number.isFinite(a[i]))continue;
  const b=bars[i],mid=(b.high+b.low)/2,bu=mid+mult*a[i],bl=mid-mult*a[i],pc=i?bars[i-1].close:b.close;
  const u=Number.isFinite(up)&&bu>up&&pc<=up?up:bu,l=Number.isFinite(dn)&&bl<dn&&pc>=dn?dn:bl;
  d=d===0?(b.close>=mid?1:-1):d<0&&b.close>u?1:d>0&&b.close<l?-1:d;
  up=u;dn=l;dir[i]=d;line[i]=d>0?l:u;
 }
 return {dir,line};
}
// Point of control: the price bin (of 24) with the most volume over the last 100 candles up to index i.
export function poc(bars,i,n=TRINITY.pocBars,bins=TRINITY.pocBins){
 if(i+1<n)return NaN;const w=bars.slice(i+1-n,i+1),lo=Math.min(...w.map(b=>b.low)),hi=Math.max(...w.map(b=>b.high)),size=(hi-lo)/bins;
 if(!(size>0))return w.at(-1).close;const vol=new Array(bins).fill(0);
 for(const b of w)vol[Math.min(bins-1,Math.floor(((b.high+b.low+b.close)/3-lo)/size))]+=b.volume||0;
 return lo+(vol.indexOf(Math.max(...vol))+.5)*size;
}
// Every indicator of one timeframe. All causal: value i uses candles 0..i only.
export function series(bars){
 const c=bars.map(b=>b.close);
 return {bars,c,e20:ema(c,20),e21:ema(c,21),e50:ema(c,50),e55:ema(c,55),adx:adx(bars),atr:atr(bars),st:supertrend(bars)};
}
// Index of the last candle closed at T in each timeframe (-1 if none).
export function viewAt(sets,T){
 const v={};for(const [tf,s] of Object.entries(sets)){const b=s.bars,step=STEP[tf];let lo=0,hi=b.length-1,k=-1;while(lo<=hi){const m=(lo+hi)>>1;if(b[m].time+step<=T){k=m;lo=m+1;}else hi=m-1;}v[tf]={s,i:k};}
 return v;
}
// Robot and chart: indicators on the last 120 closed candles of each timeframe at T.
export function liveView(frames,T){
 const sets={};for(const [tf,bars] of Object.entries(frames||{})){if(!STEP[tf])continue;const closed=(bars||[]).filter(b=>!b.isOpen&&b.time+STEP[tf]<=T).slice(-TRINITY.window);sets[tf]=series(closed);}
 return viewAt(sets,T);
}
export const strengthOf=a=>!Number.isFinite(a)?'—':a>=40?'Very Strong':a>=30?'Strong':a>=20?'Neutral':a>=15?'Weak':'Very Weak';
export function biasRow(x){
 const s=x?.s,i=x?.i??-1,c=s?.c[i],a=s?.e21[i],b=s?.e55[i],k=s?.adx[i];
 if(![c,a,b,k].every(Number.isFinite))return {direction:'none',phase:'No data',strength:'—',adx:null};
 const direction=a>b&&c>b?'bullish':a<b&&c<b?'bearish':'none',d=direction==='bullish'?1:direction==='bearish'?-1:0;
 const phase=k<TRINITY.adxTrend?'Consolidating':d&&d*(c-a)>0?'Trending':(c-a)*(c-b)<=0?'Pulling Back':'Mixed';
 return {direction,phase,strength:strengthOf(k),adx:k};
}
export function trendRow(x){
 const s=x?.s,i=x?.i??-1,c=s?.c[i],f=s?.e20[i],l=s?.e50[i];
 if(![c,f,l].every(Number.isFinite))return 'none';
 return c>l&&f>l?'up':c<l&&f<l?'down':'flat';
}
// Supertrend flips still valid at T: the flip candle and the next two (3 candles of that timeframe).
export function waveCandidates(view){
 const out=[];
 for(const tf of TRINITY.waveFrames){
  const x=view[tf];if(!x||x.i<1)continue;const {dir,line}=x.s.st;
  for(let f=x.i;f>=Math.max(1,x.i-TRINITY.expiryBars+1);f--){
   if(dir[f]&&dir[f-1]&&dir[f]!==dir[f-1]){const b=x.s.bars[f];out.push({tf,side:dir[f]>0?'long':'short',at:b.time,closeAt:b.time+STEP[tf],expiresAt:b.time+TRINITY.expiryBars*STEP[tf],entry:b.close,stop:line[f],atr:x.s.atr[x.i],age:x.i-f});break;}
  }
 }
 return out;
}
const SIDE={bullish:'long',bearish:'short'};
// The full Trinity read at T for a live price. decision.action: 'none' (no Wave signal), 'skip' or 'enter'.
export function trinityRead(view,price){
 const rows=Object.fromEntries(TRINITY.biasFrames.map(tf=>[tf,biasRow(view[tf])]));
 const core=['15m','30m','1h'].map(tf=>rows[tf]),dir=core[0].direction;
 const same=dir!=='none'&&core.every(r=>r.direction===dir),trending=core.every(r=>r.phase==='Trending'),strong=core.every(r=>r.adx>=TRINITY.adxStrong);
 const side=same?SIDE[dir]:'none',h4=rows['4h'].direction===dir;
 const bias={rows,side,pass:same&&trending&&strong,h4Aligned:h4,
  reason:!same?'15m, 30m and 1h do not share one direction.':!trending?'Not all of 15m, 30m, 1h are Trending.':!strong?'Not all of 15m, 30m, 1h are Strong (ADX 30+).':'15m, 30m, 1h '+dir+', Trending, Strong'+(h4?'.':'; 4h not aligned.')};
 const candidates=waveCandidates(view),wave=candidates.find(w=>w.side===side)||candidates[0]||null;
 const want=side!=='none'?side:wave?.side||'none',d=want==='long'?1:want==='short'?-1:0;
 const trend=Object.fromEntries([...TRINITY.trendFrames,'1d'].map(tf=>[tf,trendRow(view[tf])]));
 const pocs=Object.fromEntries(TRINITY.pocFrames.map(tf=>{const x=view[tf],p=x&&x.i>=0?poc(x.s.bars,x.i):NaN;return [tf,{poc:Number.isFinite(p)?p:null,pos:!Number.isFinite(p)?'none':price>p?'above':price<p?'below':'at'}];}));
 const boxes=[...TRINITY.trendFrames.map(tf=>({key:'Trend '+tf,tf,ok:d!==0&&trend[tf]===(d>0?'up':'down')})),...TRINITY.pocFrames.map(tf=>({key:'POC '+tf,tf,ok:d!==0&&pocs[tf].pos===(d>0?'above':'below')}))];
 const score=boxes.filter(b=>b.ok).length,miss=boxes.filter(b=>!b.ok);
 const v=view['15m'],vb=v&&v.i>=TRINITY.volumeBars?v.s.bars:null,avg=vb?vb.slice(v.i-TRINITY.volumeBars,v.i).reduce((n,b)=>n+(b.volume||0),0)/TRINITY.volumeBars:0;
 const volume={ratio:vb&&avg>0?(vb[v.i].volume||0)/avg:0};volume.ok=volume.ratio>=1;
 const confirm={trend,pocs,boxes,score,day:trend['1d'],pass:score===8||score===7&&miss[0].tf==='4h'&&miss[0].key.startsWith('Trend'),volume};
 const notes=[];if(!h4||!boxes.find(b=>b.key==='Trend 4h').ok)notes.push('4h not aligned');
 const skip=reason=>({bias,confirm,wave,candidates,notes,decision:{action:'skip',reason}});
 if(!wave)return {bias,confirm,wave,candidates,notes,decision:{action:'none',reason:'No Wave signal.'}};
 if(!bias.pass)return skip('Bias: '+bias.reason);
 if(wave.side!==side)return skip('Wave: '+wave.tf+' Supertrend flipped '+wave.side+', against the Bias.');
 if(!confirm.pass)return skip('Confirm '+score+'/8: misses '+miss.map(b=>b.key).join(', ')+'.');
 if(!volume.ok)return skip('Volume low: last 15m candle is '+volume.ratio.toFixed(2)+'× its 20-candle average.');
 const s=wave.side==='long'?1:-1;
 if(!(s*(price-wave.stop)>0))return skip('Price is beyond the invalidation.');
 if(s*(price-wave.entry)>TRINITY.nearAtr*wave.atr)return skip('Price away from entry: '+(Math.abs(price-wave.entry)/wave.atr).toFixed(2)+' ATR past the entry line.');
 const plan=trinityPlan(wave,price);if(!plan)return skip('No exit gives 1:1 reward to risk from this price.');
 return {bias,confirm,wave,candidates,notes,plan,decision:{action:'enter',reason:'Bias, Confirm '+score+'/8, volume and Wave '+wave.tf+' agree.'+(notes.length?' '+notes.join('. ')+'.':'')}};
}
// Exits 1-5 at entry ± 0.5R, 1R, 1.5R, 2R, 3R (R from the entry line to the invalidation).
export const exitsOf=w=>{const s=w.side==='long'?1:-1,R=Math.abs(w.entry-w.stop);return TRINITY.exitsR.map(k=>w.entry+s*k*R);};
// Target: the nearest exit with at least 1:1 reward to risk from the actual fill.
export function trinityPlan(w,fill){
 const s=w.side==='long'?1:-1,risk=s*(fill-w.stop),exits=exitsOf(w);if(!(fill>0)||!(risk>0))return null;
 const k=exits.findIndex(x=>s*(x-fill)>=TRINITY.minRR*risk);if(k<0)return null;
 return {side:w.side,entry:fill,signalEntry:w.entry,stop:w.stop,initialStop:w.stop,risk,exits,target:exits[k],exit:k+1,rewardRisk:s*(exits[k]-fill)/risk};
}
// One closed candle (or a quote as {open,high,low} at one price) of an open Trinity trade. Stop first.
export function trinityStep(t,bar,costPct=TRINITY.costPct){
 const s=t.side==='long'?1:-1,close=(price,reason)=>{const gross=s*(price-t.entry)/t.risk;return {...t,status:'CLOSED',exitPrice:price,exitReason:reason,grossR:gross,pnlR:gross-costPct/100*t.entry/t.risk};};
 if(s>0?bar.low<=t.stop:bar.high>=t.stop)return close(s>0?Math.min(t.stop,bar.open):Math.max(t.stop,bar.open),'Invalidation');
 if(s>0?bar.high>=t.target:bar.low<=t.target)return close(s>0?Math.max(t.target,bar.open):Math.min(t.target,bar.open),'Exit '+t.exit);
 return t;
}
// High-impact news: block a market while a red event for one of its currencies is still to come today (UTC).
export function newsBlock(events,currencies,now){
 if(!Array.isArray(events))return 'News calendar unavailable.';
 const day=new Date(now).toISOString().slice(0,10);
 const e=events.filter(x=>String(x?.impact)==='High'&&currencies.includes(String(x?.country))).map(x=>({...x,t:Date.parse(x.date)})).filter(x=>x.t>now&&new Date(x.t).toISOString().slice(0,10)===day).sort((a,b)=>a.t-b.t)[0];
 return e?'News: '+e.country+' high-impact "'+e.title+'" at '+new Date(e.t).toISOString().slice(11,16)+' UTC.':'';
}
// Crypto counts as USD; a forex pair has both currencies.
export const currenciesOf=(symbol,crypto=true)=>crypto?['USD']:[String(symbol).slice(0,3),String(symbol).slice(3,6)];
