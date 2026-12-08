const skipReasons=new Set(['MANUAL CLOSE','KILL SWITCH']);
const knownReasons=new Map([['STOP LOSS','Stop loss'],['TAKE PROFIT','Take profit'],['BREAKEVEN STOP','Breakeven stop'],['TRAILING STOP','Trailing stop'],['TIME EXIT','Time exit']]);
const positive=v=>Number.isFinite(v)&&v>0;
const time=v=>Number.isFinite(v)?v:typeof v==='string'?Date.parse(v):NaN;
const reason=t=>String(t.exitReason||t.reason||'').trim().toUpperCase();
export function summarizeLearningEvidence(trades){
 const seen=new Set(),dates=new Set(),reasons=new Map();
 const counts={graded:0,ungraded:0,wins:0,losses:0,breakeven:0,netR:0,costCount:0,costTotal:0,stopGapCount:0,stopGapTotal:0};
 for(const t of Array.isArray(trades)?trades:[]){
  if(!t||t.automatic!==true||t.test===true||t.demo===true||t.status!=='CLOSED'||typeof t.id!=='string'||!t.id||seen.has(t.id)||skipReasons.has(reason(t)))continue;
  seen.add(t.id);
  if(!Number.isFinite(t.pnlR)){counts.ungraded++;continue;}
  counts.graded++;counts.netR+=t.pnlR;
  counts[t.pnlR>.05?'wins':t.pnlR<-.05?'losses':'breakeven']++;
  const opened=time(t.openedAt);
  if(Number.isFinite(opened)&&opened>=0&&opened<8.64e15)dates.add(Math.floor(opened/86400000));
  const why=knownReasons.get(reason(t))||'Other / not recorded';
  reasons.set(why,(reasons.get(why)||0)+1);
  const risk=t.initialRisk??t.risk,side=t.side==='long'?1:t.side==='short'?-1:0;
  if(!side||![risk,t.entry,t.exit].every(positive))continue;
  const gross=side*(t.exit-t.entry)/risk,gap=gross-t.pnlR;
  if(Number.isFinite(gap)&&gap>=0){counts.costCount++;counts.costTotal+=gap;}
  if(/stop/i.test(why)&&positive(t.stop)){
   const slip=side*(t.stop-t.exit)/risk;
   if(Number.isFinite(slip)&&slip>0){counts.stopGapCount++;counts.stopGapTotal+=slip;}
  }
 }
 return {...counts,days:dates.size,reasons:[...reasons.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))};
}
const fmt=(n,d=2)=>n.toFixed(d)+'R';
export function learningEvidencePanel({doc,trades,online,open=false}){
 const make=(tag,txt)=>{const n=doc.createElement(tag);if(txt)n.textContent=txt;return n;};
 const details=make('details');details.id='gx-learning-evidence';details.className='gx-learning-evidence';details.open=open;
 const s=summarizeLearningEvidence(trades);
 details.append(make('summary','Paper learning evidence'));
 const body=make('div');details.append(body);
 if(!online){body.append(make('p','The current paper journal could not be reached. No outcome review is shown.'));return details;}
 body.append(make('p','Collecting evidence from simulated fills. This review does not change the robot’s rules.'));
 body.append(make('p',s.graded+' graded paper '+(s.graded===1?'exit':'exits')+' across '+s.days+' UTC entry '+(s.days===1?'day':'days')+'. This is the available journal sample, not a prediction.'));
 if(s.graded){
  body.append(make('p',s.wins+' wins · '+s.losses+' losses · '+s.breakeven+' near flat · '+fmt(s.netR)+' total. R means the position’s initial planned risk. Plus or minus 0.05R counts as near flat.'));
  const list=make('ul');
  for(const [why,num] of s.reasons)list.append(make('li',why+': '+num));
  body.append(list);
 }
 if(s.ungraded)body.append(make('p',s.ungraded+' closed '+(s.ungraded===1?'record has':'records have')+' no saved risk-unit result and did not enter these totals.'));
 if(s.costCount)body.append(make('p','Recorded outcomes averaged '+fmt(s.costTotal/s.costCount)+' below price-only results across '+s.costCount+' comparable '+(s.costCount===1?'exit':'exits')+'. This reflects the paper cost model, not actual fees.'));
 if(s.stopGapCount)body.append(make('p',s.stopGapCount+' recorded '+(s.stopGapCount===1?'exit was':'exits were')+' beyond the stop, by '+fmt(s.stopGapTotal/s.stopGapCount)+' on average before any modeled cost.'));
 body.append(make('p','Any potential improvement must be tested on unseen data before the strategy changes. No trades are forced.'));
 return details;
}
