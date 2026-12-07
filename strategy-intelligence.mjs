// GRACEX experimental evidence layer. VSA-inspired heuristics, not proprietary indicators.
// Thresholds are hypotheses; no performance or execution claim.
export function marketEvidence(bars,step,now=Infinity){
 const invalid=reason=>({state:'unverified',reason});
 if(!Array.isArray(bars)||!Number.isSafeInteger(step)||step<=0||!(Number.isFinite(now)||now===Infinity))return invalid('Invalid input');
 const rows=bars.slice(-64);
 if(rows.length<64||rows.some((b,i)=>!b||b.isOpen||b.trades===0||![b.time,b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||b.low<=0||b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close)||b.volume<=0||b.time+step>now||(i>0&&b.time-rows[i-1].time!==step)))return invalid('Needs 64 consecutive closed candles with traded volume');
 if(now!==Infinity&&now-rows.at(-1).time-step>step+30000)return invalid('Stale candles');
 const avg=a=>a.reduce((s,v)=>s+v,0)/a.length,med=a=>{const s=[...a].sort((a,b)=>a-b);return (s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2;};
 const b=rows.at(-1),p=rows.at(-2),q=rows.at(-3),prior=rows.slice(-21,-1);
 const volume=b.volume/med(prior.map(x=>x.volume)),spread=b.high-b.low,typical=med(prior.map(x=>x.high-x.low));
 if(!(typical>0))return invalid('No usable price spread');
 const spreadRatio=spread/typical,location=spread>0?(b.close-b.low)/spread:.5,direction=Math.sign(b.close-p.close);
 const lowVolume=b.volume<p.volume&&b.volume<q.volume&&volume<1;
 const noDemand=direction>0&&lowVolume&&spreadRatio<.8;
 const noSupply=direction<0&&lowVolume&&spreadRatio<.8&&location>=.5;
 const effortWithoutResult=volume>=1.5&&(spreadRatio<.8||Math.abs(b.close-p.close)<.3*typical);
 const bearishRejection=volume>=1.5&&location<.3&&b.high>Math.max(...prior.map(x=>x.high));
 const bullishRejection=volume>=1.5&&location>.7&&b.low<Math.min(...prior.map(x=>x.low));
 const tags=[...(noDemand?['no-demand']:[]),...(noSupply?['no-supply']:[]),...(effortWithoutResult?['effort-without-result']:[]),...(bearishRejection?['upper-rejection']:[]),...(bullishRejection?['lower-rejection']:[])];
 const closes=rows.map(x=>x.close),deltas=closes.slice(1).map((x,i)=>x-closes[i]),rsiValues=[];
 let gain=avg(deltas.slice(0,14).map(d=>Math.max(0,d))),loss=avg(deltas.slice(0,14).map(d=>Math.max(0,-d)));
 const rsi=()=>gain+loss?100*gain/(gain+loss):50;
 rsiValues.push(rsi());
 for(const d of deltas.slice(14)){gain=(13*gain+Math.max(0,d))/14;loss=(13*loss+Math.max(0,-d))/14;rsiValues.push(rsi());}
 const raw=[];let flat=false;
 for(let i=13;i<rsiValues.length;i++){const w=rsiValues.slice(i-13,i+1),lo=Math.min(...w),hi=Math.max(...w);flat=hi-lo<1e-9;raw.push(flat?50:100*(w.at(-1)-lo)/(hi-lo));}
 const smooth=raw.slice(2).map((_,i)=>avg(raw.slice(i,i+3)));
 return {state:'ready',vsa:{relativeVolume:volume,spreadRatio,closeLocation:location,direction,tags},momentum:{rsi:rsiValues.at(-1),stochRsiK:smooth.at(-1),stochRsiD:avg(smooth.slice(-3)),flat}};
}

export function researchDecision(evidence,waveSide,consensusSide){
 const wait=reason=>({action:'WAIT',reason,execution:'research-only'});
 if(evidence?.state!=='ready')return wait('Market evidence not verified');
 if(!['long','short'].includes(waveSide)||waveSide!==consensusSide)return wait('TrendWave and multi-timeframe consensus must agree');
 const {vsa,momentum}=evidence,up=waveSide==='long';
 if(vsa.tags.some(t=>['effort-without-result',up?'no-demand':'no-supply',up?'upper-rejection':'lower-rejection'].includes(t)))return wait('Conflicting volume-spread evidence');
 if(vsa.relativeVolume<1.2||vsa.direction!==(up?1:-1)||vsa.closeLocation<(up?.65:0)||(!up&&vsa.closeLocation>.35))return wait('Volume and close location do not support direction');
 if(momentum.flat||(up?momentum.stochRsiK<50||momentum.stochRsiK<momentum.stochRsiD:momentum.stochRsiK>50||momentum.stochRsiK>momentum.stochRsiD))return wait('Stochastic RSI does not confirm direction');
 return {action:up?'BUY':'SELL',reason:'TrendWave, consensus, VSA and Stochastic RSI agree; unvalidated research candidate',execution:'research-only'};
}
