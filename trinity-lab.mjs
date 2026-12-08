import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {TRINITY,STEP,series,viewAt,trinityRead,trinityStep} from './install-source/scanners/trinity.js';
import {metrics} from './highwin-lab.mjs';
import {updateLedgerFile} from './trial-ledger.mjs';

// Fold candles into a longer UTC-aligned timeframe, complete buckets only.
export function fold(bars,step,to){
 const n=STEP[to]/step,out=[];let g=[];
 const flush=()=>{if(g.length===n)out.push({time:g[0].time,open:g[0].open,high:Math.max(...g.map(b=>b.high)),low:Math.min(...g.map(b=>b.low)),close:g.at(-1).close,volume:g.reduce((a,b)=>a+(b.volume||0),0)});g=[];};
 for(const b of bars){if(g.length&&Math.floor(b.time/STEP[to])!==Math.floor(g[0].time/STEP[to]))flush();g.push(b);}flush();return out;
}
// One coin's Trinity entries. Checked at every 5m close inside a live Wave window (the robot re-checks
// each coin about every 6 minutes); fill at the next 5m open; the 1m Trend box uses 5m (no 1m history).
export function coinEntries(symbol,frames){
 const sets=Object.fromEntries(Object.entries(frames).map(([tf,b])=>[tf,series(b)])),m5=frames['5m'],times=new Set();
 for(const tf of TRINITY.waveFrames){const {dir}=sets[tf].st,b=sets[tf].bars;for(let f=1;f<b.length;f++)if(dir[f]&&dir[f-1]&&dir[f]!==dir[f-1])for(let T=b[f].time+STEP[tf];T<b[f].time+TRINITY.expiryBars*STEP[tf];T+=STEP['5m'])times.add(T);}
 const at=new Map(m5.map((b,i)=>[b.time,i])),seen=new Set(),out=[],skips={};
 for(const T of [...times].sort((a,b)=>a-b)){
  const i=at.get(T);if(i===undefined)continue;
  const view=viewAt(sets,T);view['1m']=view['5m'];
  const r=trinityRead(view,m5[i].open);if(r.decision.action==='none')continue;
  const id=symbol+'-'+r.wave.tf+'-'+r.wave.at+'-'+r.wave.side;if(seen.has(id))continue;
  if(r.decision.action==='skip'){if(!seen.has('skip:'+id)){seen.add('skip:'+id);const k=r.decision.reason.replace(/[-\d.]+/g,'#');skips[k]=(skips[k]||0)+1;}continue;}
  seen.add(id);let t={...r.plan,symbol,id,signalAt:r.wave.at,fillAt:T,notes:r.notes,status:'OPEN'};
  for(let k=i;k<m5.length&&t.status==='OPEN';k++){t=trinityStep(t,m5[k],0);t.closedAt=m5[k].time+STEP['5m'];}
  if(t.status==='CLOSED')out.push(t);
 }
 return {entries:out,skips};
}
// Portfolio limits: at most 4 open, one per coin. costPct is charged on every result.
export function portfolio(entries,costPct=TRINITY.costPct){
 const open=[],taken=[];
 for(const t of [...entries].sort((a,b)=>a.fillAt-b.fillAt||a.symbol.localeCompare(b.symbol))){
  for(let k=open.length-1;k>=0;k--)if(open[k].closedAt<=t.fillAt)open.splice(k,1);
  if(open.length>=TRINITY.maxOpen||open.some(o=>o.symbol===t.symbol))continue;
  const pnlR=t.grossR-costPct/100*t.entry/t.risk;open.push(t);taken.push({...t,pnlR,win:pnlR>0});
 }
 return taken;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const dir=process.argv[2];if(!dir)throw Error('Usage: node trinity-lab.mjs historyDir');
 const load=f=>existsSync(dir+'/'+f)?JSON.parse(readFileSync(dir+'/'+f,'utf8')):null;
 const names=[...new Set(readdirSync(dir).filter(f=>/-15m\.json$/.test(f)).map(f=>f.split('-')[0]))].sort();
 const all=[],skips={};let from=Infinity,to=0;
 for(const symbol of names){
  const m5=load(symbol+'-5m.json'),m15=load(symbol+'-15m.json'),h1=load(symbol+'-1h.json');if(!m5||!m15||!h1)continue;
  from=Math.min(from,m15[0].time);to=Math.max(to,m15.at(-1).time+STEP['15m']);
  const r=coinEntries(symbol,{'5m':m5,'15m':m15,'30m':fold(m15,STEP['15m'],'30m'),'1h':h1,'4h':fold(h1,STEP['1h'],'4h'),'1d':fold(h1,STEP['1h'],'1d')});
  all.push(...r.entries);for(const [k,n] of Object.entries(r.skips))skips[k]=(skips[k]||0)+n;console.error(symbol,r.entries.length);
 }
 const base=metrics(portfolio(all)),dbl=metrics(portfolio(all,2*TRINITY.costPct)),none=metrics(portfolio(all,0));
 const report={generatedAt:new Date().toISOString(),method:'GraceX Trinity (install-source/scanners/trinity.js), '+names.length+' coins, Coinbase closed candles; 30m from 15m, 4h and 1d from 1h; checked every 5m inside a Wave window; fill at the next 5m open; stop checked before target inside a candle; max 4 open, 1 per coin. News filter OFF (no calendar history). 1m Trend box uses 5m (no year of 1m history). No spread data.',
  period:{from:new Date(from).toISOString(),to:new Date(to).toISOString()},cost02:base,cost04:dbl,noCost:none,skips:Object.entries(skips).sort((a,b)=>b[1]-a[1]).slice(0,12)};
 console.log(JSON.stringify(report,null,1));
 updateLedgerFile(new URL('./trial-ledger.json',import.meta.url).pathname,'trinity',[{key:'trinity|v1',config:'Trinity v1 rules, 0.2% cost, '+names.length+' coins, '+report.period.from.slice(0,10)+' to '+report.period.to.slice(0,10)+', news off',...base,doubleCostNetR:dbl.netR}]);
}
