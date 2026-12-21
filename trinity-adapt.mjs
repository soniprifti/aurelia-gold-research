// Online shadow selection. The main paper strategy never reads this output to execute.
export const ADAPT='trinity-cost-shadow-v1';
const caps=[.15,.30,.60], min=15, keptMin=6;
const num=Number.isFinite;
const time=x=>num(x)?x:Date.parse(x);
const round=x=>Math.round(x*1e4)/1e4;
const paper=t=>t?.strategy==='trinity'&&t.strategyVersion==='trinity-v1'&&t.mode==='paper'&&t.automatic===true&&t.realOrders===false&&!t.demo&&!t.test;
const cost=t=>paper(t)&&t.entryEvidence?.costModelVersion==='trinity-all-in-v1'&&num(t.entryEvidence.modeledCostR)&&t.entryEvidence.modeledCostR>=0?t.entryEvidence.modeledCostR:null;
function eligible(trades,before){
 const ids=new Set();
 return trades.filter(t=>paper(t)&&t.status==='CLOSED'&&t.review?.entryEvidence==='captured'&&typeof t.id==='string'&&t.id&&num(t.pnlR)&&cost(t)!==null&&num(time(t.fillAt))&&time(t.fillAt)<time(t.closedAt)&&time(t.closedAt)<before)
  .sort((a,b)=>time(b.closedAt)-time(a.closedAt)||a.id.localeCompare(b.id))
  .filter(t=>{if(ids.has(t.id))return false;ids.add(t.id);return true}).slice(0,60);
}
export function chooseCostCap(trades,before){
 const rows=eligible(trades,before),baseline=rows.reduce((a,t)=>a+t.pnlR,0);
 let cap=null,keep=rows.length,score=baseline;
 if(rows.length>=min)for(const c of [...caps].reverse()){
  const kept=rows.filter(t=>cost(t)<=c),net=kept.reduce((a,t)=>a+t.pnlR,0);
  // Any selectable threshold needs at least six comparable fills, two exclusions and positive estimated net after costs.
  if(kept.length>=keptMin&&rows.length-kept.length>=2&&net>0&&net>score+.5){cap=c;score=net;keep=kept.length}
 }
 return {version:ADAPT,cap,samples:rows.length,minimum:min,kept:keep,trainedThrough:rows[0]?.closedAt??null};
}
export function shadowAtFill(t,prior){
 const c=cost(t);if(c===null||!num(t.fillAt))return null;
 const p=chooseCostCap(prior,t.fillAt);
 return {...p,at:t.fillAt,costR:c,action:p.cap===null?'observe':c>p.cap?'skip':'keep'};
}
export function learningStatus(trades,now){
 const rows=eligible(trades,now),policy=chooseCostCap(trades,now);
 let compared=0,skipped=0,baseline=0,candidate=0;
 const recent=[];
 for(const t of rows){
  const s=t.shadowLearning;
  const valid=s?.version===ADAPT&&s.at===t.fillAt&&s.costR===cost(t)&&s.samples>=min&&caps.includes(s.cap)&&num(time(s.trainedThrough))&&time(s.trainedThrough)<s.at&&s.action===(s.costR>s.cap?'skip':'keep');
  if(valid){compared++;baseline+=t.pnlR;if(s.action==='skip')skipped++;else candidate+=t.pnlR}
  if(recent.length<4)recent.push({symbol:t.symbol,at:t.closedAt,outcome:t.review.outcome,costR:round(cost(t)),netR:round(t.pnlR),decision:valid?s.action:null});
 }
 return {...policy,mode:'shadow',compared,skipped,baselineR:round(baseline),candidateR:round(candidate),recent};
}
