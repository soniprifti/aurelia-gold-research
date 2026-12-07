import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {trendWave} from './install-source/scanners/trendwave.js';
import {detectChartPattern} from './install-source/scanners/patterns.js';

// Causal next-open execution, one simulated position, conservative stop-first
// assumption when both levels are crossed in a candle. No leverage or orders.
export function replayWave(bars,step,{feeBps=40,slippageBps=5}={}){
 if(!Number.isSafeInteger(step)||step<=0||!Array.isArray(bars)||bars.some((b,i)=>b.isOpen||![b.time,b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||b.low<=0||b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close)||b.volume<0||(i&&b.time-bars[i-1].time!==step)))throw Error('Invalid, missing or incomplete historical bars');
 if(![feeBps,slippageBps].every(n=>Number.isFinite(n)&&n>=0))throw Error('Invalid trading costs');
 const trades=[];let open=null,signals=0,eligible=0,skipped=0,peak=0,net=0,drawdown=0;
 for(let i=64;i<bars.length;i++){
  const b=bars[i],previous=bars[i-1];
  if(!open){
   const rows=bars.slice(Math.max(0,i-120),i);
   const w=trendWave(rows,step,Infinity,b.time);
   if(w.signal){
    signals++;
    const p=detectChartPattern(rows,step,Infinity,b.time),s=w.signal,d=s.side==='BUY'?1:-1;
    if(p.status==='confirmed'&&p.direction===d){
     eligible++;
     const entry=b.open*(1+d*slippageBps/10000),risk=Math.abs(s.entry-s.stop);
     if(d*(entry-s.stop)>0&&d*(s.tp1-entry)>0&&Math.abs(entry-s.entry)<=.25*risk)open={d,entry,stop:s.stop,target:s.tp2,risk:Math.abs(entry-s.stop),at:b.time,pattern:p.pattern};
     else skipped++;
    }
   }
  }
  if(!open)continue;
  const {d,entry,stop,target,risk}=open;
  const hitStop=d>0?b.low<=stop:b.high>=stop,hitTarget=d>0?b.high>=target:b.low<=target;
  if(!hitStop&&!hitTarget)continue;
  const level=hitStop?(d>0?Math.min(stop,b.open):Math.max(stop,b.open)):target;
  const exit=level*(1-d*slippageBps/10000);
  const pnlR=(d*(exit-entry)-(entry+exit)*feeBps/10000)/risk;
  net+=pnlR;peak=Math.max(peak,net);drawdown=Math.max(drawdown,peak-net);
  trades.push({...open,exit,closedAt:b.time,reason:hitStop?'stop':'target',pnlR});open=null;
 }
 return {bars:bars.length,signals,eligible,skipped,closed:trades.length,open:open?1:0,netR:net,maxDrawdownR:drawdown,winRate:trades.length?trades.filter(t=>t.pnlR>0).length/trades.length:null,feeBps,slippageBps,trades};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const file=process.argv[2],step=Number(process.argv[3]);if(!file)throw Error('Usage: node trendwave-backtest.mjs candles.json intervalMilliseconds');
 const bars=JSON.parse(readFileSync(file,'utf8'));console.log(JSON.stringify(replayWave(bars,step),null,2));
}
