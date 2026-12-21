import {readFileSync} from 'node:fs';
import {simulateGrid} from './engine.mjs';
const data=process.argv.slice(2).flatMap(p=>readFileSync(p,'utf8').trim().split(/\r?\n/).map(l=>{const [t,o,h,low,c]=l.split(',').map(Number);return {t:t/1000,o,h,l:low,c}}));
const variants=[
 {id:'Original',config:{}},
 {id:'Cost floor 1× ATR',config:{minAtrCost:1}},
 {id:'Cost floor 0.5× ATR',config:{minAtrCost:.5}},
 {id:'Wide steps',config:{spacing:.8,stopAtr:6,targetAtr:2.7}},
 {id:'Wide target',config:{spacing:.5,stopAtr:4,targetAtr:3.5}},
 {id:'Wide steps and cost gate',config:{spacing:.8,stopAtr:6,targetAtr:3,minAtrCost:.5}},
];
function run(cfg,a,b,base=false){
 const from=Date.parse(a),to=Date.parse(b);
 return [1,1.5].map(costMultiple=>({costMultiple,...simulateGrid(data,{from,to,config:cfg,costMultiple,baseline:base})}));
}
const development=variants.map(v=>({...v,results:run(v.config,'2026-08-01','2026-10-01')}));
const sorted=development.filter(v=>v.results[1].trades>=100).sort((a,b)=>b.results[1].net/b.results[1].trades-a.results[1].net/a.results[1].trades);
const winner=sorted[0];
const validation=winner?{selected:winner.id,selectionRule:'Highest stress net per completed basket among development variants with 100 or more stressed completions',window:'2026-10-01 through 2026-11-30 UTC',status:'Second-look evaluation: this period was already examined for the original grid',selectedConfig:winner.config,results:run(winner.config,'2026-10-01','2026-12-01'),control:run(winner.config,'2026-10-01','2026-12-01',true)}:null;
console.log(JSON.stringify({source:'BTCUSDT spot 1m; modeled cost 0.25% RT / 0.375% stressed',developmentWindow:'2026-08-01 through 2026-09-30 UTC',development,validation},null,2));
