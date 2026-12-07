// On-demand bounded history from the same pair and venue. Do not imply that a
// recent REST window is a beginning-of-market archive.
export function prependHistory(current,older,{cap=720}={}){
 if(!Array.isArray(current)||!Array.isArray(older)||!current.length||!Number.isSafeInteger(cap)||cap<1)throw Error('invalid chart history');
 const before=current[0].time;
 const head=older.filter(b=>b.verifiedClosed===true&&!b.isOpen&&b.time<before);
 if(head.some((b,i)=>i&&b.time<=head[i-1].time))throw Error('unordered history page');
 return [...head,...current].slice(-cap);
}
export function retainChartHistory(previous,latest){
 return previous?.length&&latest?.length?prependHistory(latest,previous):latest;
}
