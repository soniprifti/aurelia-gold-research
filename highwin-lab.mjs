import {readFileSync,readdirSync,writeFileSync,existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {HIGHWIN,STEP,highwinSignal,highwinPlan,highwinStep,highwinCanOpen,ema} from './install-source/scanners/highwin.js';
import {updateLedgerFile} from './trial-ledger.mjs';

// Build 4h candles from 1h, UTC-aligned, complete buckets only (Kraken's 4h candles use the same boundaries).
export function fourHour(h1){
 const out=[];let g=[];const flush=()=>{if(g.length===4)out.push({time:g[0].time,open:g[0].open,high:Math.max(...g.map(b=>b.high)),low:Math.min(...g.map(b=>b.low)),close:g[3].close,volume:g.reduce((n,b)=>n+b.volume,0)});g=[];};
 for(const b of h1){if(g.length&&Math.floor(b.time/STEP['4h'])!==Math.floor(g[0].time/STEP['4h']))flush();g.push(b);}flush();return out;
}
// Moves through each series once; at time T returns the last `size` closed candles (time + step <= T).
function cursor(bars,step,size){let end=0;return T=>{while(end<bars.length&&bars[end].time+step<=T)end++;return bars.slice(Math.max(0,end-size),end);};}
const W=HIGHWIN.window;

// Every HighWin signal of one coin: the shared module on exactly the candles the robot would hold at T.
export function coinSignals(symbol,frames,btc4h){
 const at={},out=[];for(const i of HIGHWIN.frames)at[i]=cursor(frames[i],STEP[i],W);const btc=cursor(btc4h,STEP['4h'],W);
 for(const b of frames['15m']){
  const T=b.time+STEP['15m'],f={};for(const i of HIGHWIN.frames)f[i]=at[i](T);
  const s=highwinSignal({frames:f,btc4h:btc(T),T});if(s.side!=='none')out.push({symbol,...s});
 }
 return out;
}
// Portfolio replay over all coins, in time order, with the module's limits and management.
// Fill at the open of the candle after the trigger; 15m candles only; costPct charged on every trade.
export function portfolio(coins,signals,{costPct=HIGHWIN.costPct}={}){
 const bySym=new Map(coins.map(c=>[c.symbol,{bars:c.frames['15m'],index:new Map(c.frames['15m'].map((b,i)=>[b.time,i]))}]));
 const queue=new Map();for(const s of signals){const k=s.T;if(!queue.has(k))queue.set(k,[]);queue.get(k).push(s);}
 const times=[...new Set(coins.flatMap(c=>c.frames['15m'].map(b=>b.time+STEP['15m'])))].sort((a,b)=>a-b);
 const open=[],closed=[],skipped=[];
 for(const T of times){
  // 1. Manage open trades on the candle that just closed.
  for(let k=open.length-1;k>=0;k--){
   const t=open[k],c=bySym.get(t.symbol),i=c.index.get(T-STEP['15m']);if(i===undefined||c.bars[i].time<t.fillAt)continue;
   const closes=c.bars.slice(Math.max(0,i+1-W),i+1).map(b=>b.close),next=highwinStep(t,c.bars[i],ema(closes,21).at(-1),costPct);
   if(next.status==='CLOSED'){open.splice(k,1);closed.push(next);}else open[k]=next;
  }
  // 2. New signals on this close, filled at the next candle's open.
  for(const s of (queue.get(T)||[]).sort((a,b)=>a.symbol.localeCompare(b.symbol))){
   const c=bySym.get(s.symbol),fill=c.bars[c.index.get(s.at)+1];
   if(!fill||fill.time!==T){skipped.push({...s,reason:'No next candle.'});continue;}
   const gate=highwinCanOpen({open,closed,symbol:s.symbol,side:s.side,T});if(!gate.ok){skipped.push({...s,reason:gate.reason});continue;}
   const {plan,reason}=highwinPlan(s,fill.open);if(!plan){skipped.push({...s,reason});continue;}
   open.push({...plan,symbol:s.symbol,signalAt:s.at,fillAt:fill.time,bars:0});
  }
 }
 return {closed,open,skipped};
}
export function metrics(trades){
 const list=[...trades].sort((a,b)=>a.closedAt-b.closedAt),n=list.length;
 const win=list.filter(t=>t.win).length,gain=list.filter(t=>t.pnlR>0).reduce((a,t)=>a+t.pnlR,0),loss=-list.filter(t=>t.pnlR<0).reduce((a,t)=>a+t.pnlR,0);
 let net=0,peak=0,dd=0;for(const t of list){net+=t.pnlR;peak=Math.max(peak,net);dd=Math.max(dd,peak-net);}
 const r=x=>+x.toFixed(3);
 return {trades:n,winRate:n?r(win/n):0,expectancyR:n?r(net/n):0,netR:r(net),profitFactor:loss?r(gain/loss):(gain?99:0),maxDrawdownR:r(dd)};
}
// Robot may trade on paper only when the out-of-sample record passes every bar here.
export const GATE={minTrades:100,minExpectancyR:0,minProfitFactor:1.3};
export function gate(oos,oosDouble,frozen){
 const fails=[];
 if(oos.trades<GATE.minTrades)fails.push('Only '+oos.trades+' out-of-sample trades; 100 needed.');
 if(!(oos.expectancyR>GATE.minExpectancyR))fails.push('Expectancy '+oos.expectancyR+'R after cost is not above 0.');
 if(!(oos.profitFactor>GATE.minProfitFactor))fails.push('Profit factor '+oos.profitFactor+' is not above 1.3.');
 if(!(oosDouble.netR>0))fails.push('Not positive at double cost ('+oosDouble.netR+'R).');
 if(!(frozen.expectancyR>0))fails.push('Frozen final test expectancy '+frozen.expectancyR+'R is not above 0.');
 return {passed:fails.length===0,fails};
}
// The rules have no fitted settings, so every fold is out of sample. The last 90 days are a frozen
// final test, set aside before the first run and reported separately.
export function walkForward(trades,from,to,{folds=5,frozenDays=90}={}){
 const cut=to-frozenDays*864e5,size=(cut-from)/folds,inside=(t,a,b)=>t.signalAt>=a&&t.signalAt<b;
 return {cut,folds:Array.from({length:folds},(_,k)=>{const a=from+k*size,b=a+size;return {from:a,to:b,...metrics(trades.filter(t=>inside(t,a,b)))};}),frozen:{from:cut,to,...metrics(trades.filter(t=>inside(t,cut,to+1)))}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const dir=process.argv[2],out=process.argv[3];if(!dir)throw Error('Usage: node highwin-lab.mjs historyDir [proof.js]');
 const load=f=>existsSync(dir+'/'+f)?JSON.parse(readFileSync(dir+'/'+f,'utf8')):null;
 const names=[...new Set(readdirSync(dir).filter(f=>/-15m\.json$/.test(f)).map(f=>f.split('-')[0]))].sort();
 const coins=[];for(const symbol of names){const h=load(symbol+'-1h.json'),m15=load(symbol+'-15m.json'),m5=load(symbol+'-5m.json');if(h&&m15&&m5)coins.push({symbol,frames:{'5m':m5,'15m':m15,'1h':h,'4h':fourHour(h)}});}
 const btc=coins.find(c=>c.symbol==='BTCUSD').frames['4h'];
 const signals=[];for(const c of coins){const s=coinSignals(c.symbol,c.frames,btc);signals.push(...s);console.log(c.symbol.padEnd(9),'signals',s.length);}
 const from=Math.min(...coins.map(c=>c.frames['15m'][0].time)),to=Math.max(...coins.map(c=>c.frames['15m'].at(-1).time+STEP['15m']));
 const base=portfolio(coins,signals),dbl=portfolio(coins,signals,{costPct:2*HIGHWIN.costPct});
 const wf=walkForward(base.closed,from,to),wfDouble=walkForward(dbl.closed,from,to);
 const oos=metrics(base.closed),oosDouble=metrics(dbl.closed),verdict=gate(oos,oosDouble,wf.frozen);
 const skips={};for(const s of base.skipped)skips[s.reason.replace(/[-\d.]+R today/,'xR today')]=(skips[s.reason.replace(/[-\d.]+R today/,'xR today')]||0)+1;
 const report={generatedAt:new Date().toISOString(),method:'GraceX HighWin rules (install-source/scanners/highwin.js), '+coins.length+' coins (Kraken top 30 by 24h volume with Coinbase history), Coinbase closed candles, 4h built from 1h, same 120-candle windows as the robot, fill at next 15m open, 0.2% round-trip cost (double: 0.4%), portfolio limits applied, no spread data. Walk-forward: 5 folds, then a frozen final 90 days.',
  period:{from:new Date(from).toISOString(),to:new Date(to).toISOString()},coins:coins.map(c=>c.symbol),signals:signals.length,
  outOfSample:oos,doubleCost:oosDouble,folds:wf.folds,frozen:wf.frozen,frozenDoubleCost:wfDouble.frozen,skipped:skips,gate:{...GATE,...verdict}};
 console.log(JSON.stringify(report,null,1));
 updateLedgerFile(new URL('./trial-ledger.json',import.meta.url).pathname,'highwin',[{key:'highwin|15m',config:'HighWin v1 rules, 0.2% cost, '+coins.length+' coins, '+report.period.from.slice(0,10)+' to '+report.period.to.slice(0,10),...oos,doubleCostNetR:oosDouble.netR,frozen:wf.frozen,passed:verdict.passed}]);
 if(out)writeFileSync(out,'// Generated by highwin-lab.mjs. The robot trades HighWin on paper only if gate.passed is true.\nexport const HIGHWIN_PROOF='+JSON.stringify(report)+';\n');
}
