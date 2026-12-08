import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {STRATEGIES,context} from './install-source/scanners/strategies.js';
import {trendWave} from './install-source/scanners/trendwave.js';
import {preset} from './install-source/scanners/presets.js';
import {updateLedgerFile} from './trial-ledger.mjs';

// Causal replay: signal at candle close, entry at next open, one position, stop checked before target.
// costPct is the round-trip cost (fees + slippage) charged on every trade.
const STEPS=[[1,0],[1.5,.5],[2,1],[3,2]];
// p: settings from presets.js; null runs GraceX's own settings.
export function replay(bars,step,name,{costPct=Number(process.env.LAB_COST??.2),p=null}={}){
 if(!Array.isArray(bars)||bars.length<100)throw Error('Needs at least 100 bars');
 const scan=name==='flow'
  ?(b,i)=>{const w=trendWave(b.slice(Math.max(0,i-(p?.slow>50?259:119)),i+1),step,Infinity,b[i].time+step,p);return w.signal?{...w.signal,manage:'fixed',tp2:w.signal.tp2}:null;}
  :(()=>{const f=STRATEGIES[name];if(!f)throw Error('Unknown strategy '+name);const x=context(bars,p);return (b,i)=>f(b,i,x).signal;})();
 const trades=[];let open=null;
 for(let i=80;i<bars.length;i++){
  const b=bars[i];
  if(open){
   const {d,entry,risk}=open;
   const hitStop=d>0?b.low<=open.stop:b.high>=open.stop;
   const target=open.manage==='steps'?entry+d*4*risk:open.target;
   const hitTarget=d>0?b.high>=target:b.low<=target;
   if(hitStop||hitTarget){
    // Gaps through the stop fill at the open, never better than the stop.
    const exit=hitStop?(d>0?Math.min(open.stop,b.open):Math.max(open.stop,b.open)):target;
    const r=(d*(exit-entry)-entry*costPct/100)/risk;
    trades.push({at:open.at,closedAt:b.time,side:d>0?'BUY':'SELL',r,reason:hitStop?'stop':'target'});open=null;
   }else{
    const best=d*((d>0?b.high:b.low)-entry)/risk;
    if(open.manage==='steps'){for(const [at,lock] of STEPS)if(best>=at)open.stop=d>0?Math.max(open.stop,entry+lock*risk):Math.min(open.stop,entry-lock*risk);}
    else if(open.manage==='breakeven'&&best>=1)open.stop=d>0?Math.max(open.stop,entry):Math.min(open.stop,entry);
   }
   if(open)continue;
  }
  if(i+1>=bars.length)break;
  const s=scan(bars,i);if(!s)continue;
  const d=s.side==='BUY'?1:-1,entry=bars[i+1].open,risk=d*(entry-s.stop);
  // Skip if the next open already moved more than a quarter of the risk away.
  if(!(risk>0)||Math.abs(entry-s.entry)>.25*Math.abs(s.entry-s.stop))continue;
  open={d,entry,risk,stop:s.stop,target:s.tp2,manage:s.manage||'fixed',at:bars[i+1].time};
 }
 return stats(trades);
}
export function stats(trades){
 const wins=trades.filter(t=>t.r>0),gross=wins.reduce((s,t)=>s+t.r,0),loss=-trades.filter(t=>t.r<=0).reduce((s,t)=>s+t.r,0);
 let net=0,peak=0,dd=0;for(const t of trades){net+=t.r;peak=Math.max(peak,net);dd=Math.max(dd,peak-net);}
 return {trades:trades.length,winRate:trades.length?wins.length/trades.length:0,netR:net,pf:loss?gross/loss:(gross?99:0),maxDrawdownR:dd,list:trades};
}
// Proven = enough trades, profit factor 1.3+, and profitable in both the first 60% and the unseen last 40%.
export function verdict(all,bars,split=.6){
 const cut=bars[Math.floor(bars.length*split)].time;
 const a=stats(all.list.filter(t=>t.at<cut)),b=stats(all.list.filter(t=>t.at>=cut));
 const proven=all.trades>=20&&all.pf>=1.3&&a.netR>0&&b.netR>0&&all.netR/all.trades>=.1;
 return {proven,inSampleR:a.netR,outSampleR:b.netR,outTrades:b.trades};
}
// Both settings run on the same candles; the proven one wins, else the one with more net R.
// Every GraceX-vs-reference comparison is one trial in the ledger: picking the better of two inflates results.
export function compareSettings(bars,step,name,key,ledger){
 const runs=[['gracex',null],['pdf',preset(step)]].map(([variant,p])=>{const r=replay(bars,step,name,{p});return {variant,r,v:verdict(r,bars)};});
 ledger.push([key,...runs.map(x=>+x.r.netR.toFixed(2)),runs.map(x=>x.v.proven?1:0).join('')]);
 return [...runs].sort((a,b)=>(b.v.proven-a.v.proven)||(b.r.netR-a.r.netR));
}
const STEP={'5m':300000,'15m':900000,'1h':3600000};
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const dir=process.argv[2],out=process.argv[3];if(!dir)throw Error('Usage: node scanner-lab.mjs historyDir [proof.json]');
 const rows=[],ledger=[];
 for(const f of readdirSync(dir).filter(f=>/^[A-Z0-9]+-(5m|15m|1h)\.json$/.test(f)).sort()){
  const [symbol,iv]=f.replace('.json','').split('-'),bars=JSON.parse(readFileSync(dir+'/'+f,'utf8'));
  // Keep only the longest gap-free tail; gaps would invent price paths.
  let s=bars.length-1;while(s>0&&bars[s].time-bars[s-1].time===STEP[iv])s--;const clean=bars.slice(s);
  if(clean.length<300)continue;
  for(const name of ['flow','sniper','squeeze','reversal']){
   const [win,lose]=compareSettings(clean,STEP[iv],name,symbol+'|'+iv+'|'+name,ledger);const {r,v,variant}=win;
   const curve=[];let acc=0;const L=r.list;for(let k=0;k<L.length;k++){acc+=L[k].r;if(L.length<=24||k%Math.ceil(L.length/24)===0||k===L.length-1)curve.push(+acc.toFixed(1));}
   rows.push({variant,otherNetR:+lose.r.netR.toFixed(2),otherTrades:lose.r.trades,otherProven:lose.v.proven,curve,symbol,interval:iv,strategy:name,bars:clean.length,from:clean[0].time,to:clean.at(-1).time,trades:r.trades,winRate:+r.winRate.toFixed(3),netR:+r.netR.toFixed(2),pf:+r.pf.toFixed(2),maxDrawdownR:+r.maxDrawdownR.toFixed(2),...v,inSampleR:+v.inSampleR.toFixed(2),outSampleR:+v.outSampleR.toFixed(2)});
  }
 }
 const proven=rows.filter(r=>r.proven),cost=Number(process.env.LAB_COST??.2);
 updateLedgerFile(new URL('./trial-ledger.json',import.meta.url).pathname,'scanner',ledger.map(([key,gracexNetR,referenceNetR,proven])=>({key,config:'GraceX vs reference settings, '+cost+'% round-trip cost',gracexNetR,referenceNetR,proven})));
 console.log('combos',rows.length,'proven',proven.length,'trials',ledger.length);
 console.log('pdf wins',rows.filter(r=>r.variant==='pdf').length,'of',rows.length);
 for(const n of ['flow','sniper','squeeze','reversal']){const g=rows.filter(r=>r.strategy===n);const t=g.reduce((s,r)=>s+r.trades,0),R=g.reduce((s,r)=>s+r.netR,0);console.log(n.padEnd(9),'trades',t,'netR',R.toFixed(1),'proven',g.filter(r=>r.proven).length);}
 for(const r of proven.sort((a,b)=>b.netR-a.netR))console.log(r.strategy.padEnd(9),r.symbol.padEnd(9),r.interval.padEnd(4),'T',r.trades,'W',r.winRate,'R',r.netR,'PF',r.pf,'out',r.outSampleR);
 const method='GraceX settings and the reference (PDF) settings both tested, the better one kept per market and timeframe; Coinbase closed candles; next-open entry; stop checked first; 0.2% round-trip cost; proven = 20+ trades, profit factor 1.3+, profitable in the first 60% and the unseen last 40%, 0.1R+ per trade.';
 if(out?.endsWith('.js')){
  const results={};for(const r of rows)results[r.symbol+'|'+r.interval+'|'+r.strategy]=[r.proven?1:0,r.trades,r.winRate,r.netR,r.pf,r.curve,r.variant,r.otherNetR,r.otherTrades];
  writeFileSync(out,'// Generated by scanner-lab.mjs. Backtest verdicts that gate GraceX scanner signals.\nexport const PROOF='+JSON.stringify({generatedAt:new Date().toISOString(),method,trials:{count:ledger.length,columns:['market|timeframe|scanner','gracexNetR','referenceNetR','proven gracex/reference'],ledger},results})+';\n');
 }else if(out)writeFileSync(out,JSON.stringify({generatedAt:new Date().toISOString(),method,trials:{count:ledger.length,ledger},results:rows},null,1));
}
