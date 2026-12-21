import {readFileSync} from 'node:fs';
import {simulateGrid} from './engine.mjs';
const months=process.argv.slice(2);
if(!months.length)throw Error('Pass sorted, contiguous BTCUSDT 1m CSV files from one venue');
const bars=months.flatMap(p=>readFileSync(p,'utf8').trim().split(/\r?\n/).map(l=>{
 const [t,o,h,low,c]=l.split(',').map(Number);
 return {t:t>10**14?t/1000:t,o,h,l:low,c};
}));
const periods=[['Reference check','2026-08-01','2026-10-01'],['Later holdout','2026-10-01','2026-12-01']];
for(const [period,start,end] of periods){
 if(!bars.some(b=>b.t>=Date.parse(start)&&b.t<Date.parse(end)))continue;
 for(const multiple of [1,1.5])for(const baseline of [false,true]){
  const out=simulateGrid(bars,{from:Date.parse(start),to:Date.parse(end),baseline,costMultiple:multiple});
  console.log(JSON.stringify({period,start,endExclusive:end,numberOfMinutes:bars.filter(x=>x.t>=Date.parse(start)&&x.t<Date.parse(end)).length,strategy:baseline?'One-rung control':'Six-rung grid',costMultiple:multiple,...out}));
 }
}
