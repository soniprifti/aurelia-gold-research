// Paper robot learning. No market is blocked and no trade is skipped: the robot keeps testing
// every signal and adjusts how it trades each market from that market's own closed results.
export const START=Object.freeze({trades:0,wins:0,losses:0,netR:0,gaps:0,streak:0,stopMult:1,lessons:[]});
const MAX_MULT=4,round=n=>Math.round(n*1000)/1000;

// One closed paper trade updates the market's lesson state.
export function learnFromTrade(state,trade){
 const r=Number(trade?.pnlR);if(!Number.isFinite(r))return state||{...START};
 const s={...START,...state,lessons:[...(state?.lessons||[])]};
 s.trades++;s.netR=round(s.netR+r);
 let text='';
 if(r>0.05){
  s.wins++;s.streak=0;const before=s.stopMult;s.stopMult=round(Math.max(1,s.stopMult*.95));
  text=before>s.stopMult?`Won ${r.toFixed(1)}R. Stops eased back to ${s.stopMult.toFixed(2)}×.`:`Won ${r.toFixed(1)}R. Keeping the same stops.`;
 }else if(r< -1.5){
  // Lost far more than the planned 1R: the stop was jumped by a gap or a wide spread.
  s.losses++;s.gaps++;s.streak++;s.stopMult=round(Math.min(MAX_MULT,s.stopMult*1.5));
  text=`Stop was jumped (${r.toFixed(1)}R instead of −1R). Next stops ${s.stopMult.toFixed(2)}× wider.`;
 }else if(r< -.05){
  s.losses++;s.streak++;
  if(s.streak>=3){s.stopMult=round(Math.min(MAX_MULT,s.stopMult*1.2));s.streak=0;text=`Three stops in a row. Stops widened to ${s.stopMult.toFixed(2)}×.`;}
  else text=`Stopped (${r.toFixed(1)}R). Watching for a pattern.`;
 }else text='Closed at break-even.';
 s.lessons.unshift({at:trade.closedAt||null,id:trade.id||null,r:round(r),text});
 s.lessons=s.lessons.slice(0,5);
 return s;
}

// Apply what the robot learned to a new paper plan: widen the stop by the market's multiplier
// and never place it closer than five times the current spread, so round-trip spread cost stays at
// most 20% of the risk (trading reference, page 4). The target keeps its R multiple.
export function applyLearning(plan,state,quote,spreadMultiple=5){
 if(!plan||!['long','short'].includes(plan.side)||!(plan.risk>0))return plan;
 const d=plan.side==='long'?1:-1,mult=Number(state?.stopMult)>=1?Number(state.stopMult):1;
 const bid=Number(quote?.bid),ask=Number(quote?.ask),spread=bid>0&&ask>=bid?ask-bid:0;
 const risk=Math.max(plan.risk*mult,spread*spreadMultiple);
 if(!(risk>plan.risk))return {...plan,learnedStopMult:mult};
 const rr=Number(plan.rewardRisk)>0?Number(plan.rewardRisk):Math.abs(plan.target-plan.entry)/plan.risk;
 const stop=plan.entry-d*risk;if(!(stop>0))return {...plan,learnedStopMult:mult};
 return {...plan,stop,target:plan.entry+d*rr*risk,risk,baseRisk:plan.risk,learnedStopMult:mult,spreadFloor:spread*spreadMultiple>plan.risk*mult};
}
