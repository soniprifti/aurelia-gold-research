import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {GRACEX,INTERVAL_MS,automaticPaperPlan,autoPaperSignalSide,unifiedAutoPaperSide,paperPnl} from './gracex-core.mjs';
import {timeframeRows} from './central.mjs';
import {stats} from './scanner-lab.mjs';
import {updateLedgerFile} from './trial-ledger.mjs';

// Research only: the live robot keeps the current rule.
// current = 4 of 5 timeframes agree AND 1h and 4h confirm. plain = any 4 of 5 agree.
export const RULES={current:{requireHigher:true},plain:{requireHigher:false}};
const LIVE_BARS=120;
// Build 4h and 1d candles from 1h, aligned to UTC, complete buckets only.
export function aggregate(bars,step){
 const out=[];let group=[];
 const flush=()=>{if(group.length===step/INTERVAL_MS['1h'])out.push({time:group[0].time,open:group[0].open,high:Math.max(...group.map(b=>b.high)),low:Math.min(...group.map(b=>b.low)),close:group.at(-1).close,volume:group.reduce((n,b)=>n+b.volume,0)});group=[];};
 for(const b of bars){if(group.length&&Math.floor(b.time/step)!==Math.floor(group[0].time/step))flush();group.push(b);}
 flush();return out;
}
// Replays the robot's 5m decision on every closed 5m candle with both rules. Same entry (the robot's own
// plan at the close, 0.01% half-spread), same exit (stop checked first, gaps fill at the open, else target),
// one position per rule, and 0.2% round-trip cost on every trade.
export function consensusBacktest(series,{costPct=.2}={}){
 const step5=INTERVAL_MS['5m'],data={...series,'4h':aggregate(series['1h'],INTERVAL_MS['4h']),'1d':aggregate(series['1h'],INTERVAL_MS['1d'])};
 const names=['1m','5m','15m','1h','4h','1d'],end=Object.fromEntries(names.map(i=>[i,0]));
 const model=GRACEX.modelFor('5m'),open={},trades={current:[],plain:[]};
 for(const bar of series['5m']){
  const T=bar.time+step5;
  for(const rule of Object.keys(RULES)){
   const t=open[rule];if(!t||bar.time<t.entryTime)continue;
   const d=t.side==='long'?1:-1,hitStop=d>0?bar.low<=t.stop:bar.high>=t.stop,hitTarget=d>0?bar.high>=t.target:bar.low<=t.target;
   if(!hitStop&&!hitTarget)continue;
   const exit=hitStop?(d>0?Math.min(t.stop,bar.open):Math.max(t.stop,bar.open)):t.target;
   trades[rule].push({at:t.entryTime,closedAt:T,side:t.side,r:paperPnl(t,exit,costPct).pnlR,reason:hitStop?'stop':'target'});open[rule]=null;
  }
  for(const i of names){const a=data[i]||[];while(end[i]<a.length&&a[end[i]].time+INTERVAL_MS[i]<=T)end[i]++;}
  if(open.current&&open.plain)continue;
  const map=new Map(names.map(i=>[i,(data[i]||[]).slice(Math.max(0,end[i]-LIVE_BARS),end[i])]));
  if(map.get('5m').length<100||map.get('4h').length<40)continue;
  const a=GRACEX.inspect(map.get('5m'),map.get('15m'),model,'5m','15m');if(!a)continue;
  const analysis={...a,bars:map.get('5m')},candidate=autoPaperSignalSide(analysis,'trend');
  if(candidate==='none')continue;
  const rows=timeframeRows(map),quote={bid:bar.close*(1-1e-4),ask:bar.close*(1+1e-4),mid:bar.close,last:bar.close,quoteAgeSeconds:0,localReceivedAt:Date.now(),marketState:'open',stale:false};
  for(const [rule,options] of Object.entries(RULES)){
   if(open[rule])continue;
   const side=unifiedAutoPaperSide(candidate,GRACEX.combineTimeframes(rows,{mode:'trend',selectedInterval:'5m',analysis,quoteFresh:true,...options}).side);
   const plan=side==='none'?null:automaticPaperPlan({...analysis,paperEntrySide:side},quote,{stopAtrMultiple:model.stopAtrMultiple,rewardRisk:model.rewardRisk});
   if(plan&&plan.risk>0)open[rule]={...plan,side,initialStop:plan.stop,entryTime:T};
  }
 }
 return trades;
}
export function summary(list){
 const s=stats([...list].sort((a,b)=>a.closedAt-b.closedAt));
 return {trades:s.trades,expectancyR:s.trades?+(s.netR/s.trades).toFixed(3):0,netR:+s.netR.toFixed(2),pf:+s.pf.toFixed(2),maxDrawdownR:+s.maxDrawdownR.toFixed(2),winRate:+s.winRate.toFixed(3)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const dir=process.argv[2];if(!dir)throw Error('Usage: node consensus-lab.mjs historyDir');
 const load=f=>existsSync(dir+'/'+f)?JSON.parse(readFileSync(dir+'/'+f,'utf8')):null;
 const coins=[...new Set(readdirSync(dir).filter(f=>/-1m\.json$/.test(f)).map(f=>f.split('-')[0]))].sort();
 const all={current:[],plain:[]};
 for(const c of coins){
  const series=Object.fromEntries(['1m','5m','15m','1h'].map(i=>[i,load(c+'-'+i+'.json')]));if(Object.values(series).some(v=>!v))continue;
  const t=consensusBacktest(series);for(const k in all)all[k].push(...t[k]);
  console.log(c.padEnd(9),'current',t.current.length,'plain',t.plain.length);
 }
 const out={current:summary(all.current),plain:summary(all.plain)};
 console.log(JSON.stringify({coins:coins.length,...out},null,1));
 const config='5m entry, 0.2% round-trip cost, '+coins.length+' coins, Coinbase candles';
 const ledger=updateLedgerFile(new URL('./trial-ledger.json',import.meta.url).pathname,'consensus',
  Object.entries(out).map(([rule,m])=>({key:'consensus|5m|'+rule,config,rule:rule==='plain'?'any 4 of 5 timeframes agree':'4 of 5 agree, 1h and 4h must confirm',...m})));
 console.log('trial ledger',ledger.count);
}
