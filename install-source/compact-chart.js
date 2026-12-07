// Chart context only; does not run the shared robot or create signals.
export function chartContextCheck(rec,{period,failed=false,range,now=Date.now()}){
 if(!rec?.at&&!failed)return {state:'waiting',reason:'Waiting for verified market data.'};
 if(failed||!Number.isFinite(rec?.at)||now-rec.at>=30000||rec.at>now+3000||!Number.isFinite(period)||period<=0)return {state:'unverified',reason:'A fresh feed could not be verified. The chart will retry automatically.'};
 const current=rec.rows?.filter(r=>r&&r.isOpen!==true&&Number.isFinite(r.time)&&r.time+period<=now);
 const result=range(current);
 if(!result||result.count<2)return {state:'unverified',reason:'Not enough traded, closed candles for this market.'};
 const close=result.closedAt+period;
 if(!Number.isFinite(close)||close>now||close!==Math.floor(now/period)*period)return {state:'unverified',reason:'Waiting for the latest traded candle to close or arrive.'};
 return {...result,state:'ready',closedAt:close};
}
