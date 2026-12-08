const avg=a=>a.reduce((s,n)=>s+n,0)/a.length;
const high=rs=>Math.max(...rs.map(r=>r.high)),low=rs=>Math.min(...rs.map(r=>r.low));
const ema=(a,n)=>a.reduce((m,x,i)=>i?m+(x-m)*2/(n+1):x,0);
const valid=r=>r&&!r.isOpen&&r.trades!==0&&[r.time,r.open,r.high,r.low,r.close].every(Number.isFinite)&&r.low>0&&r.high>=Math.max(r.open,r.close)&&r.low<=Math.min(r.open,r.close);
// p (from presets.js) swaps in the reference settings; null keeps GraceX's own 20/50 EMA, RSI 14, 1.2× volume.
export function trendWave(input,step,cutoff=Infinity,now=null,p=null){
 const q=p||{mid:20,slow:50,rsi:14,rvol:1.2,pivot:2,stopAtr:.45},warm=q.slow>50?260:120;
 const done=(state,reason,signal=null,checks=null)=>({profile:'trend',state,reason,signal,checks,layers:signal?[{kind:'callout',time:signal.at,p:signal.anchor,d:signal.side==='BUY'?1:-1,label:signal.side}]:[]});
 if(!Number.isSafeInteger(step)||step<=0)return done('Waiting','Choose a chart period.');
 const scoped=(input||[]).filter(r=>r&&r.time<=cutoff);
 const last=scoped.at(-1),bars=scoped.slice(0,last?.isOpen?-1:undefined).slice(-warm),bar=bars.at(-1);
 if(bars.length<64)return done('Waiting','Needs 64 completed candles.');
 if(last?.isOpen&&last.time-bar.time!==step || (cutoff===Infinity&&Number.isFinite(now)&&(bar.time+step>now+2000||now-bar.time-step>step+30000)))
  return done('Data unverified','Waiting for a current completed candle.');
 // No invented candles or carried forward signals. The latest 64 must be consecutive.
 const recent=bars.slice(-64);
 if(recent.some((r,i)=>!valid(r)||(i&&r.time-recent[i-1].time!==step)))
  return done('Data unverified','Recent candles have a gap or no trades.');
 const prior=recent.slice(-21,-1);
 if([bar,...prior].some(r=>!Number.isFinite(r.volume)||r.volume<=0))
  return done('Volume unverified','No signal without actual traded volume.');
 const close=(q.slow>50?bars:recent).map(r=>r.close),fast=ema(close,q.mid),slow=ema(close,q.slow),priorFast=ema(close.slice(0,-4),q.mid);
 const direction=bar.close>fast&&fast>slow&&fast>priorFast?1:bar.close<fast&&fast<slow&&fast<priorFast?-1:0;
 const median=prior.map(r=>r.volume).sort((a,b)=>a-b).slice(9,11);
 const activity=bar.volume/avg(median);
 const deltas=close.slice(1).map((v,i)=>v-close[i]);
 let gain=avg(deltas.slice(0,q.rsi).map(d=>Math.max(0,d))),loss=avg(deltas.slice(0,q.rsi).map(d=>Math.max(0,-d)));
 for(const d of deltas.slice(q.rsi)){gain=((q.rsi-1)*gain+Math.max(0,d))/q.rsi;loss=((q.rsi-1)*loss+Math.max(0,-d))/q.rsi;}
 const rsi=gain+loss?100*gain/(gain+loss):50;
 const st=Array.from({length:5},(_,i)=>{const a=recent.slice(-18+i,i===4?undefined:-4+i),h=high(a),l=low(a);return h>l?100*(a.at(-1).close-l)/(h-l):50;});
 const k=avg(st.slice(-3)),d=avg([avg(st.slice(0,3)),avg(st.slice(1,4)),k]);
 const base=recent.slice(-9,-1),boundary=direction>0?high(base):low(base);
 const outcome={trend:direction,activity,rsi,k,d,boundary};
 const wait=why=>done('No confirmed signal',why,null,outcome);
 // Trend change: EMA 20 crossing EMA 50 on the latest close (the chart's Bull/Bear tag) is a signal by itself.
 const span=scoped.filter(r=>!r.isOpen).slice(q.slow>50?-260:-140);let fe=span[0].close,se=fe;const bulls=span.map(r=>(fe+=(r.close-fe)*2/(q.mid+1),se+=(r.close-se)*2/(q.slow+1),fe>=se));
 if(span.length>=51&&bulls.at(-1)!==bulls.at(-2)&&span.every((r,i)=>!i||r.time-span[i-1].time===step)){
  const flip=bulls.at(-1)?1:-1,tail=recent.slice(-15),atr=avg(tail.slice(1).map((r,i)=>Math.max(r.high-r.low,Math.abs(r.high-tail[i].close),Math.abs(r.low-tail[i].close))));
  const entry=bar.close,swing=flip>0?low(recent.slice(-6))-.15*atr:high(recent.slice(-6))+.15*atr,risk=Math.max(flip*(entry-swing),Math.max(1,q.stopAtr)*atr);
  if(atr>0&&entry-flip*risk>0){
   const signal={side:flip>0?'BUY':'SELL',at:bar.time,confirmedAt:bar.time+step,entry,stop:entry-flip*risk,tp1:entry+flip*1.5*risk,tp2:entry+flip*2.5*risk,anchor:flip>0?bar.low:bar.high,trendChange:true,targetMode:'Risk-based projections'};
   return done(signal.side,flip>0?'Trend changed to Bull: EMA 20 crossed above EMA 50 at the candle close.':'Trend changed to Bear: EMA 20 crossed below EMA 50 at the candle close.',signal,outcome);
  }
 }
 if(!direction)return wait('EMA 20 and EMA 50 don’t agree on direction.');
 const prev=recent.at(-2),previousBase=recent.slice(-10,-2),old=direction>0?high(previousBase):low(previousBase);
 if(direction*(bar.close-boundary)<=0||direction*(prev.close-old)>0||direction*(bar.close-bar.open)<=0)
  return wait(direction>0?'Waiting for a fresh close above resistance.':'Waiting for a fresh close below support.');
 if(activity<q.rvol)return wait('The breakout did not have enough traded volume.');
 if(direction>0? rsi<52||rsi>76||k<55||k<d : rsi>48||rsi<24||k>45||k>d)
  return wait('RSI and Stochastic did not confirm the move together.');
 const tail=recent.slice(-15),atr=avg(tail.slice(1).map((r,i)=>Math.max(r.high-r.low,Math.abs(r.high-tail[i].close),Math.abs(r.low-tail[i].close))));
 const entry=bar.close,stop=(direction>0?Math.min(boundary,low(recent.slice(-6))):Math.max(boundary,high(recent.slice(-6))))-direction*.15*atr;
 const risk=direction*(entry-stop);
 if(!(atr>0&&stop>0&&risk>=q.stopAtr*atr&&risk<=3.75*atr))return wait('Recent structure puts the stop too close or too far.');
 const pivots=[];
 for(let i=q.pivot;i<recent.length-q.pivot-1;i++){
  const b=recent[i],a=recent.slice(i-q.pivot,i+q.pivot+1).filter(x=>x!==b);
  if(direction>0?a.every(x=>x.high<b.high):a.every(x=>x.low>b.low))pivots.push(direction>0?b.high:b.low);
 }
 const levels=pivots.map(p=>direction*(p-entry)/risk).filter(r=>r>0).sort((a,b)=>a-b);
 if(levels.length&&levels[0]<1)return wait('The next support or resistance leaves too little room.');
 // Use observed reaction levels first; project risk multiples where no suitable pivot exists.
 const r1=Math.min(levels[0]??1.5,1.5);
 const r2=Math.min(levels.find(x=>x>=r1+.5)??2.5,2.5);
 const tp1=entry+direction*r1*risk,tp2=entry+direction*r2*risk;
 if(tp2<=0||!(direction*(tp2-tp1)>0))return wait('No valid target range.');
 const signal={side:direction>0?'BUY':'SELL',at:bar.time,confirmedAt:bar.time+step,entry,stop,tp1,tp2,anchor:direction>0?bar.low:bar.high,targetMode:(levels[0]<=1.5||levels.some(x=>x>=r1+.5&&x<=2.5))?'Structure with risk-based projections':'Risk-based projections (no nearer reaction level)'};
 return done(signal.side,'Trend, volume, structure, RSI and Stochastic agreed at the candle close.',signal,outcome);
}

// Keep the most recent completed setup visible at the right edge for three bars.
// It is explicitly historical, never a second signal or an executable order.
export function trendWaveChart(input,step,cutoff=Infinity,now=null,p=null){
 const latest=trendWave(input,step,cutoff,now,p);
 if(latest.signal||latest.state!=='No confirmed signal'||cutoff!==Infinity)return latest;
 const end=input.at(-1)?.isOpen?input.length-2:input.length-1;
 for(let i=end-1;i>=Math.max(0,end-3);i--){
  const old=trendWave(input,step,input[i].time,null,p);
  if(!old.signal)continue;
  const s=old.signal,up=s.side==='BUY';
  const hit=input.slice(i+1,end+1).some(b=>up?b.low<=s.stop||b.high>=s.tp1:b.high>=s.stop||b.low<=s.tp1);
  return {...old,state:'Recent '+s.side,reason:hit?'Earlier setup reached a projected level. Not a fresh entry.':'Earlier confirmed setup. No fresh entry on the latest close.'};
 }
 return latest;
}
