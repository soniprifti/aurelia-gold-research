import {momentumSeries} from './market-data-next/study-momentum.mjs';
// GRACEX experimental evidence layer. VSA-inspired heuristics, not proprietary indicators.
// Thresholds are hypotheses; no performance or execution claim.
export function marketEvidence(bars,step,now=Infinity){
 const invalid=reason=>({state:'unverified',reason});
 if(!Array.isArray(bars)||!Number.isSafeInteger(step)||step<=0||!(Number.isFinite(now)||now===Infinity))return invalid('Invalid input');
 const rows=bars.slice(-64);
 if(rows.length<64||rows.some((b,i)=>!b||b.isOpen||b.trades===0||![b.time,b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||b.low<=0||b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close)||b.volume<=0||b.time+step>now||(i>0&&b.time-rows[i-1].time!==step)))return invalid('Needs 64 consecutive closed candles with traded volume');
 if(now!==Infinity&&now-rows.at(-1).time-step>step+30000)return invalid('Stale candles');
 const med=a=>{const s=[...a].sort((a,b)=>a-b);return (s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2;};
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
 return {state:'ready',vsa:{relativeVolume:volume,spreadRatio,closeLocation:location,direction,tags},momentum:momentumSeries(rows.map(x=>x.close)).at(-1)};
}

export function researchDecision(evidence,waveSide,consensusSide){
 const wait=reason=>({action:'WAIT',reason,execution:'research-only'});
 if(evidence?.state!=='ready')return wait('Market evidence not verified');
 if(!['long','short'].includes(waveSide)||waveSide!==consensusSide)return wait('TrendWave and multi-timeframe consensus must agree');
 const {vsa,momentum}=evidence,up=waveSide==='long';
 if(!Array.isArray(vsa?.tags)||![vsa.relativeVolume,vsa.direction,vsa.closeLocation,momentum?.stochRsiK,momentum?.stochRsiD].every(Number.isFinite))return wait('Research checks incomplete');
 if(vsa.tags.some(t=>['effort-without-result',up?'no-demand':'no-supply',up?'upper-rejection':'lower-rejection'].includes(t)))return wait('Conflicting volume-spread evidence');
 if(vsa.relativeVolume<1.2||vsa.direction!==(up?1:-1)||vsa.closeLocation<(up?.65:0)||(!up&&vsa.closeLocation>.35))return wait('Volume and close location do not support direction');
 if(momentum.flat||(up?momentum.stochRsiK<50||momentum.stochRsiK<momentum.stochRsiD:momentum.stochRsiK>50||momentum.stochRsiK>momentum.stochRsiD))return wait('Stochastic RSI does not confirm direction');
 return {action:up?'BUY':'SELL',reason:'TrendWave, consensus, VSA and Stochastic RSI agree; unvalidated research candidate',execution:'research-only'};
}
