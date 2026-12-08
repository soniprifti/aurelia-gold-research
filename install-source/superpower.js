const symbols=/^[A-Z0-9]{3,18}$/;
const periods=/^(?:1m|5m|15m|45m|1h|4h|1d)$/;
const maxAge=180000;
const readTime=v=>typeof v==='string'?Date.parse(v):v;
export function traceStatus(data,{checked,fresh},now=Date.now()){
 if(!checked)return {state:'connecting',title:'Checking connection',reason:'Waiting for a verified robot check.'};
 if(!fresh)return {state:'offline',title:'Feed unverified',reason:'No current robot decision is shown. The app will check again.'};
 if(data?.enabled===false)return {state:'paused',title:'Robot paused',reason:'No new checks are being shown.'};
 const at=data?.lastScan;
 const r=Number.isFinite(at)&&at<=now+30000&&now-at<maxAge?data.scans?.find(s=>s?.checked_at===at&&symbols.test(s.symbol||'')):null;
 if(!r)return {state:'offline',title:'No verified recent check',reason:'The feed did not provide a matching decision record.'};
 const interval=periods.test(data.interval||'')?data.interval:null;
 function plain(s){return typeof s==='string'&&s.trim()?s.trim().slice(0,250):'';}
 const reason=plain(r.detail).replace(/^No aligned Trend watch on (\d+[mh])\.$/,'No clear trend on the $1 chart.').replace(/^(\d+[mh]) must confirm the selected direction\.$/,'The $1 chart did not confirm direction.');
 if(r.state!=='ready')return {state:'unverified',title:'Check unverified',reason:r.state==='stale_or_closed'?'The market quote wasn’t current. No signal from this check.':r.state==='stale_or_insufficient'?'Recent closed candles were incomplete. No signal from this check.':'GraceX could not verify the data or analysis for this check.',symbol:r.symbol,at,interval};
 const same=s=>s?.test!==true&&s?.symbol===r.symbol&&s?.createdAt===at;
 const signal=data.signals?.find(s=>same(s)&&s.status==='confirmed');
 const watch=data.activeWatches?.find(s=>same(s)&&s.expiresAt>now)??(same(data.watching)&&data.watching.expiresAt>now?data.watching:null);
 const fill=signal&&signal.entered===true&&data.trades?.some(t=>t?.test!==true&&t?.automatic===true&&t.id===signal.id&&t.symbol===r.symbol&&readTime(t.openedAt)===at);
 const outcome=fill?['filled','Paper position opened']:signal?['confirmed','Signal confirmed · no verified fill']:watch?['watch','Heads-up · not an entry']:['checked','Check complete'];
 const preview=data.preview;
 const step=interval?.endsWith('m')?Number.parseInt(interval,10)*60000:interval?.endsWith('h')?Number.parseInt(interval,10)*3600000:interval==='1d'?86400000:0;
 const candles=step&&preview?.checkedAt===at&&preview.symbol===r.symbol&&preview.interval===interval&&Array.isArray(preview.candles)?preview.candles.filter(b=>b&&b.time+step<=at):null;
 return {state:outcome[0],title:outcome[1],reason:plain((signal||watch)?.reason)||reason||'No further reason was recorded for this check.',symbol:r.symbol,interval,at,candles};
}
export function closedGraph(raw){
 if(!Array.isArray(raw))return [];
 const rows=raw.slice(-14);
 if(rows.length<2||rows.some((r,i)=>!Number.isFinite(r?.time)||(i&&r.time<=rows[i-1].time)||[r.open,r.high,r.low,r.close].some(v=>!Number.isFinite(v)||v<=0)||r.low>Math.min(r.open,r.close)||r.high<Math.max(r.open,r.close)||r.isOpen===true))return [];
 return rows;
}
export function bindSuperpower({root,read,openAnalyze,openChart,marketOK,marketName,intervals}){
 const doc=root.ownerDocument,win=doc.defaultView,el=id=>doc.getElementById('gx-power-'+id),graph=el('bars'),link=el('chart'),time=el('time');
 const clock=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZone:'UTC'});
 const quick=win.matchMedia('(prefers-reduced-motion: reduce)');
 let key='',seen=0,trace=null,animation=null;
 function paintGraph(raw){
  const bars=closedGraph(raw);
  graph.replaceChildren();graph.toggleAttribute('hidden',!bars.length);
  if(!bars.length)return;
  const low=Math.min(...bars.map(r=>r.low)),high=Math.max(...bars.map(r=>r.high));
  const y=v=>43-(v-low)/Math.max(high-low,high*.000001)*36;
  const svg='http://www.w3.org/2000/svg',node=(kind,attrs)=>{const n=doc.createElementNS(svg,kind);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
  bars.forEach((r,i)=>{const x=7+i*(104/(bars.length-1)),color=r.close<r.open?'fall':'rise',top=Math.min(y(r.close),y(r.open));
   graph.append(node('path',{d:'M'+x+' '+y(r.high)+'V'+y(r.low),class:color}),node('rect',{x:x-2.2,y:top,width:4.4,height:Math.max(1,Math.abs(y(r.close)-y(r.open))),rx:.7,class:color}));
  });
 }
 function refresh(){
  if(root.closest('[hidden]')||doc.hidden)return;
  trace=read();
  const next=JSON.stringify(trace);if(next===key)return;key=next;
  root.dataset.trace=trace.state;
  el('market').textContent=trace.symbol?(marketOK(trace.symbol)?marketName(trace.symbol):trace.symbol)+(trace.interval?' · '+trace.interval:''):'Latest robot scan';
  time.hidden=!trace.at;if(trace.at){time.dateTime=new Date(trace.at).toISOString();time.textContent=clock.format(trace.at)+' UTC';}
  el('state').textContent=trace.title;el('reason').textContent=trace.reason;
  paintGraph(trace.candles);
  link.hidden=!marketOK(trace.symbol);
  if(!link.hidden)link.textContent='Open '+marketName(trace.symbol)+' chart';
  if(trace.at>seen){
   seen=trace.at;animation?.cancel();
   if(!quick.matches&&doc.documentElement.dataset.gxMotion!=='reduced'){
    const far=trace.state!=='unverified';
    animation=root.querySelector('.gx-power-flow')?.animate([{strokeDashoffset:12,opacity:0},{opacity:1,offset:.12},{strokeDashoffset:far?-97:-40,opacity:.95,offset:.78},{strokeDashoffset:far?-104:-45,opacity:0}],{duration:far?2100:1400,easing:'ease-out'});
   }
  }
 }
 doc.getElementById('gx-open-analysis').onclick=openAnalyze;
 link.onclick=()=>{if(marketOK(trace?.symbol))openChart(trace.symbol,Object.hasOwn(intervals,trace.interval)?trace.interval:undefined);};
 win.addEventListener('gracex:scanner-status',refresh);
 doc.addEventListener('visibilitychange',()=>{if(doc.hidden)animation?.cancel();else refresh();});
 const stop=()=>{if(quick.matches||doc.documentElement.dataset.gxMotion==='reduced')animation?.cancel();};
 quick.addEventListener?.('change',stop);
 if(typeof MutationObserver==='function')new MutationObserver(stop).observe(doc.documentElement,{attributes:true,attributeFilter:['data-gx-motion']});
 return {show:refresh};
}
