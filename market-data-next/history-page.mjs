// GRACEX historical chart paging. Storage and transport are injected; no network or billing enabled.
import {mergeSeries} from './history-core.mjs';
export function historyPage(series,{before=Number.MAX_SAFE_INTEGER,limit=500,now=Date.now()}={}){
 if(!Number.isSafeInteger(before)||before<=0||!Number.isSafeInteger(limit)||limit<1||limit>2000||!series||typeof series.market!=="string"||!Array.isArray(series.bars))throw Error("invalid history request");
 const normalized=mergeSeries({market:series.market,interval:series.interval,bars:[]},series,now);
 const eligible=normalized.bars.filter(b=>!b.isOpen&&b.time<before);
 const bars=eligible.slice(-limit);
 return {market:series.market,interval:series.interval,bars,nextBefore:eligible.length>bars.length?bars[0].time:null,earliestCached:normalized.bars.find(b=>!b.isOpen)?.time??null,completeHistory:false};
}

export async function loadPreviousPage(fetchPage,query,{signal}={}){
 if(typeof fetchPage!=="function"||typeof query?.market!=="string"||typeof query.interval!=="string"||!Number.isSafeInteger(query.before)||query.before<=0||!Number.isSafeInteger(query.limit)||query.limit<1||query.limit>2000)throw Error("invalid chart query");
 if(signal?.aborted)throw Error("history request cancelled");
 const p=await fetchPage({...query,signal});
 if(signal?.aborted)throw Error("history request cancelled");
 if(p?.market!==query.market||p?.interval!==query.interval||!Array.isArray(p.bars)||p.bars.length>query.limit)throw Error("invalid history response");
 const bars=mergeSeries({market:query.market,interval:query.interval,bars:[]},{market:p.market,interval:p.interval,bars:p.bars}).bars;
 if(bars.length!==p.bars.length||bars.some(b=>b.isOpen||b.time>=query.before))throw Error("invalid history page");
 if(p.nextBefore!==null&&(!bars.length||p.nextBefore!==bars[0].time||p.nextBefore>=query.before))throw Error("invalid history cursor");
 return {market:p.market,interval:p.interval,bars,nextBefore:p.nextBefore,completeHistory:false};
}
