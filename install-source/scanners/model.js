export const profiles=Object.freeze({
 trend:['TrendWave','Ribbon: trend and volatility · amber: breakout · blue: retest · green: confirming close'],
 clean:['Clean Entry','Purple box: prior range · diamond: close beyond the range'],
 pattern:['Pattern Map','Gold links: confirmed swings · ring: inside candle'],
 reversal:['Reversal Lab','Teal/rose tails: long lower/upper rejection wicks'],
 range:['Range Breakout','Blue band: bounds of prior 20 candles · triangle: first close crossing a bound'],
 session:['Session Watch','Tinted areas: UTC sessions · dashed levels: current session range']
});
const hi=rs=>Math.max(...rs.map(r=>r.high)),lo=rs=>Math.min(...rs.map(r=>r.low));
const candle=r=>r&&!r.isOpen&&r.trades!==0&&Number.isFinite(r.time)&&[r.open,r.high,r.low,r.close].every(x=>Number.isFinite(x)&&x>0)&&r.high>=Math.max(r.open,r.close)&&r.low<=Math.min(r.open,r.close);
const point=(r,p)=>({time:r.time,p});
const segment=(a,b,level,tag)=>({kind:'line',points:[point(a,level),point(b,level)],tag});
const zone=(a,b,top,bottom,tag)=>({kind:'zone',a:a.time,b:b.time,high:top,low:bottom,tag});
function side(r,b){return r.close>b.high?1:r.close<b.low?-1:0;}
const inside=(a,b)=>a.high<b.high&&a.low>b.low;
const session=t=>{const date=new Date(t),h=date.getUTCHours();return [0,8,13,21].findLastIndex(x=>x<=h);};
const sessionKey=t=>Math.floor(t/86400000)*4+session(t);
const sessionNames=['Asia hours','Europe hours','US hours','Late UTC hours'];
export function scanOverlay(profile,input,step,cutoff=Infinity){
 if(!Object.hasOwn(profiles,profile))return null;
 const all=(input||[]).filter(r=>r&&r.time<=cutoff),raw=all.at(-1),rows=all.filter(candle).slice(-300),r=rows.at(-1),n=rows.length,layers=[];
 const done=(state,reason)=>({profile,state,reason,layers,asOf:r?.time??null});
 if(!n)return done('Waiting','No completed candles with trades.');
 if((raw&&!raw.isOpen&&!candle(raw))||(raw?.isOpen&&raw.time-r.time!==step))return done('Unverified','The latest completed interval is missing or has no trades.');
 const need={trend:22,clean:9,pattern:9,reversal:3,range:22,session:2}[profile];
 if(n<need)return done('Waiting','Needs '+need+' completed candles with trades.');
 if(profile==='session'&&step>=86400000)return done('Unavailable on this period','Choose an intraday timeframe for UTC session hours.');
 const sample=rows.slice(-need);
 if(!Number.isSafeInteger(step)||step<=0||sample.some((b,i)=>i&&b.time-sample[i-1].time!==step))return done('Unverified','Recent completed candles are not consecutive.');
 if(profile==='trend'){
  let ema=rows[0].close, atr=rows[0].high-rows[0].low, trend=[], band=[];
  for(let i=1;i<n;i++){
   const b=rows[i],p=rows[i-1];if(b.time-p.time!==step){ema=b.close;atr=b.high-b.low;continue;}
   ema+=(b.close-ema)*2/21;atr+=(Math.max(b.high-b.low,Math.abs(b.high-p.close),Math.abs(b.low-p.close))-atr)/14;
   if(i>=20){trend.push(point(b,ema));band.push({time:b.time,high:ema+atr,low:ema-atr});}
  }
  layers.push({kind:'ribbon',points:band},{kind:'line',points:trend});
  const drift=trend.at(-1).p-trend.at(-5)?.p||0,d=r.close>ema&&drift>0?'Rising':r.close<ema&&drift<0?'Falling':'Mixed';
  // A chart observation, not the live robot. Freeze the six-candle level before the break.
  for(let i=n-1;i>=Math.max(15,n-7);i--){
   const b=rows[i],p=rows.slice(i-6,i),high=hi(p),low=lo(p),v=side(b,{high,low});
   if(!v||v*(b.close-b.open)<.4*(b.high-b.low))continue;
   const level=v>0?high:low,sorted=rows.slice(i-13,i+1),tol=.2*sorted.reduce((sum,q)=>sum+q.high-q.low,0)/sorted.length;
   if(!(tol>0)||v*(b.close-level)>tol*3.75)continue;
   let retest=null,confirm=null,bad=false;
   for(const q of rows.slice(i+1)){
    if(v*(q.close-level)<-tol){bad=true;break;}
    if(!retest&&(v>0?q.low<=level+tol:q.high>=level-tol)&&v*(q.close-level)>=0){retest=q;continue;}
    if(retest&&v*(q.close-retest.close)>0&&v*(q.close-q.open)>0){confirm=q;break;}
   }
   if(bad)continue;
   layers.push(segment(b,r,level,'retest'),{kind:'marker',shape:'diamond',time:b.time,p:b.close,d:v,stage:'break'});
   if(retest)layers.push({kind:'marker',shape:'ring',time:retest.time,p:v>0?retest.low:retest.high,d:v,stage:'retest'});
   if(confirm)layers.push({kind:'marker',shape:'triangle',time:confirm.time,p:confirm.close,d:v,stage:'confirm'});
   break;
  }
  const stages=layers.filter(l=>l.stage);
  if(stages.some(l=>l.stage==='confirm'))return done('Retest confirmed','A separate candle closed in the breakout direction after a held retest. Chart observation only.');
  if(stages.some(l=>l.stage==='retest'))return done('Retest held','Waiting for a separate directional close. No entry confirmed.');
  if(stages.length)return done('Watching a breakout','Frozen breakout level marked; waiting for a retest. No entry confirmed.');
  return done(d,d==='Mixed'?'Price and the trend base do not agree.':'Price and the 20-candle trend base point the same way.');
 }
 if(profile==='clean'||profile==='range'){
  const window=profile==='clean'?8:20, prior=rows.slice(-window-1,-1),h=hi(prior),l=lo(prior),b={high:h,low:l},d=side(r,b),direction=d>0?'above':'below';
  if(profile==='clean'){
   layers.push(zone(prior[0],r,h,l,'base'),segment(prior[0],r,(h+l)/2,'mid'));
   if(d)layers.push({kind:'marker',shape:'diamond',time:r.time,p:r.close,d});
   const span=r.high-r.low,body=span>0?Math.abs(r.close-r.open)/span:0;
   const clean=Boolean(d&&body>=.5&&d*(r.close-r.open)>0);
   return done(clean?'Break observed':d?'Weak break':'No setup',clean?'Closed '+direction+' the 8-candle range with a directional body.':d?'Closed '+direction+' the range, but the candle body did not confirm.':'Last close remains inside the previous 8-candle range.');
  }
  layers.push(zone(prior[0],r,h,l,'range'),segment(prior[0],r,h,'edge'),segment(prior[0],r,l,'edge'));
  const p=rows.at(-2),old=rows.slice(-window-2,-2),priorSide=old.length===window?side(p,{high:hi(old),low:lo(old)}):0,cross=Boolean(d&&d!==priorSide);
  if(cross)layers.push({kind:'marker',shape:'triangle',time:r.time,p:r.close,d});
  return done(cross?'Break observed':d?'Outside range':'No setup',cross?'First close '+direction+' its rolling 20-candle range.':d?'Still '+direction+' its rolling 20-candle range.':'No close outside the prior 20-candle range.');
 }
 if(profile==='pattern'){
  const swings=[],limit=Math.max(2,n-90);
  for(let i=limit;i<n-2;i++){
   const b=rows[i],around=rows.slice(i-2,i+3).filter(c=>c!==b);if(rows[i+2].time-rows[i-2].time!==4*step)continue;
   const top=around.every(c=>c.high<b.high),bottom=around.every(c=>c.low>b.low);if(top===bottom)continue;
   const x={time:b.time,p:top?b.high:b.low,d:top?-1:1},prev=swings.at(-1);
   if(!prev||prev.d!==x.d)swings.push(x);
   else if((x.p-prev.p)*x.d<0)swings[swings.length-1]=x;
  }
  if(swings.length)layers.push({kind:'line',points:swings},...swings.map(s=>({...s,kind:'marker',shape:'dot'})));
  const isInside=inside(r,rows.at(-2));
  if(isInside)layers.push({kind:'marker',shape:'ring',time:r.time,p:r.close,d:0});
  return done(isInside?'Inside candle':swings.length?'Swings mapped':'No setup',isInside?'Last completed candle is entirely inside the prior candle.':swings.length?'Swing marks use two completed candles on either side.':'No confirmed swing in the available window.');
 }
 if(profile==='reversal'){
  let latest=0;
  for(const b of rows.slice(-28)){
   const size=b.high-b.low,top=b.high-Math.max(b.open,b.close),bottom=Math.min(b.open,b.close)-b.low;
   const d=size>0?(top>=.55*size?-1:bottom>=.55*size?1:0):0;
   if(d){layers.push({kind:'pin',time:b.time,p:d>0?b.low:b.high,to:d>0?Math.min(b.open,b.close):Math.max(b.open,b.close),d});if(b===r)latest=d;}
  }
  return done(latest?'Rejection observed':'No setup',latest?'The last '+(latest>0?'lower':'upper')+' wick covers at least 55% of the candle’s range. Not a reversal confirmation.':'No dominant rejection wick on the last completed candle.');
 }
 let group=[];
 for(const b of rows.slice(-110)){
  if(group.length&&sessionKey(b.time)!==sessionKey(group[0].time)){
   layers.push({kind:'session',a:group[0].time,b:group.at(-1).time,tag:session(group[0].time)});group=[];
  }
  group.push(b);
 }
 layers.push({kind:'session',a:group[0].time,b:r.time,tag:session(r.time)},segment(group[0],r,hi(group),'edge'),segment(group[0],r,lo(group),'edge'));
 return done(sessionNames[session(r.time)],'UTC blocks start 00:00, 08:00, 13:00 and 21:00. Each candle is grouped by its opening time.');
}

export function waveStudies(bars,cutoff=Infinity){
 const rows=(bars||[]).filter(b=>candle(b)&&b.time<=cutoff).slice(-48),rsi=[],stoch=[];
 for(let i=14;i<rows.length;i++){
  const p=rows.slice(i-14,i+1);let g=0,l=0;
  for(let j=1;j<p.length;j++){const d=p[j].close-p[j-1].close;g+=Math.max(0,d);l+=Math.max(0,-d);}
  rsi.push(g+l?100*g/(g+l):50);
  const q=p.slice(1),span=hi(q)-lo(q);stoch.push(span?100*(rows[i].close-lo(q))/span:50);
 }
 return {rsi,stoch};
}
