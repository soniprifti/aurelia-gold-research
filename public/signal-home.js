'use strict';
(()=>{
const el=id=>document.getElementById(id);
const make=(tag,value)=>{const item=document.createElement(tag);if(value!=null)item.textContent=value;return item};
const fmt=n=>Number.isFinite(n)?Number(n.toPrecision(7)).toLocaleString(undefined,{maximumSignificantDigits:7}):'—';
const known=id=>typeof id==='string'&&/^(gx8-|gx9-watch-)[A-Z0-9a-z-]{5,110}$/.test(id);
const time=n=>Number.isFinite(n)?new Date(n).toLocaleString():'Time unavailable';
const side=r=>r.side==='long'?'BUY':'SELL';
const statusNames={confirmed:'Confirmed',unverified:'Status unverified',history:'History',watching:'Watching',watch_closed:'Watch ended'};
const sheet=el('gx9-detail'),body=el('gx9-detail-body');
let seq=0,fetchTask=null,lastDetail=null,lastSnapshot=null;
function chart(rows,label){
 const valid=(Array.isArray(rows)?rows:[]).slice(-30).filter(r=>['open','high','low','close'].every(k=>Number.isFinite(r[k])&&r[k]>0));
 if(valid.length<2)return label?null:make('p','No confirmation chart was saved for this signal.');
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
 function node(tag, attrs){
  const item=document.createElementNS(ns,tag);
  for(const [k,v] of Object.entries(attrs))item.setAttribute(k,v);
  svg.append(item);return item;
 }
 svg.setAttribute('viewBox','0 0 320 126');svg.setAttribute('role','img');
 svg.setAttribute('class','gx-candle-chart gx-candle-preview');
 svg.setAttribute('aria-label',(label||'Closed candles through signal confirmation')+'. Outlined teal for rising; solid coral for falling.');
 const low=Math.min(...valid.map(r=>r.low)),high=Math.max(...valid.map(r=>r.high)),px=v=>116-(v-low)/(high-low||1)*106;
 const step=302/valid.length;
 for(const y of [14,46,78,110])node('line',{x1:9,x2:311,y1:y,y2:y,class:'gx-candle-grid'});
 valid.forEach((r,i)=>{
  const x=9+(i+.5)*step,up=r.close>=r.open,c=up?'gx-candle-up':'gx-candle-down';
  node('line',{x1:x,x2:x,y1:px(r.low),y2:px(r.high),class:'gx-candle-wick '+c});
  const height=Math.max(1,Math.abs(px(r.open)-px(r.close)));
  node('rect',{x:x-step*.32,y:(px(r.open)+px(r.close)-height)/2,width:step*.64,height,class:'gx-candle-body '+c});
 });
 const out=make('figure');out.append(make('figcaption',label||'5-minute candles at confirmation · not a live chart'),svg);return out;
}
function renderDetail(r){
 lastDetail=r;
 el('gx9-detail-title').textContent=r.symbol+' · '+side(r);
 const watch=r.stage==='watch';
 const heading=make('strong',(statusNames[r.status]||'Status unavailable')+' · '+time(r.createdAt));
 const reason=make('p',r.reason||(watch?'Price approached the trigger. This was a heads-up, not a valid entry.':'Confirmed under the baseline strategy.'));
 body.replaceChildren(heading,reason);
 if(r.archiveReason)body.append(make('p',r.archiveReason));
 if(r.status==='unverified')body.append(make('p','Current feed status could not be verified. Do not treat this as a current entry.'));
 if(r.plan){
  const levels=make('dl');
  for(const [name,value] of [[watch?'Proposed trigger':r.entered?'Paper entry':'Paper reference',watch?r.trigger:r.plan.entry],[watch?'Proposed stop':'Stop loss',r.plan.stop],[watch?'Proposed target':'Target',r.plan.target]]){
   const cell=make('div');cell.append(make('dt',name),make('dd',fmt(value)));levels.append(cell);
  }
  body.append(levels);
 }
 if(!watch){
  body.append(make('p',r.entered?'Robot opened a paper position.':'Robot did not open a paper position.'));
  body.append(chart(r.candles));
  const details=make('details');details.append(make('summary','Show all checks'));
  if(Array.isArray(r.checks)&&r.checks.length){const list=make('ul');list.append(make('li','5m candle closed '+(r.side==='long'?'above the prior high.':'below the prior low.')));for(const c of r.checks)list.append(make('li',c.interval+': '+(c.aligned?'aligned':'not aligned')));list.append(make('li','Fresh quote and five usable timeframes were required.'));details.append(list);}
  else details.append(make('p','Detailed checks were not saved for this earlier signal.'));
  body.append(details);
 }
 if(known(r.confirmedId)){
  const b=make('button','Open confirmed signal');b.type='button';b.className='gx-sheet-button';b.onclick=()=>void openDetail(r.confirmedId);body.append(b);
 }
}
async function openDetail(id){
 if(!known(id))return;const version=++seq;lastDetail=null;
 el('gx9-detail-title').textContent='Signal details';
 body.replaceChildren(make('p','Loading…'));if(!sheet.open)sheet.showModal();
 try{
  const response=await fetch('/api/robot/signal/'+encodeURIComponent(id),{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(version!==seq)return;
  if(response.status===404){body.replaceChildren(make('p','This signal is no longer available.'));return;}
  if(!response.ok)throw Error();
  const row=await response.json();if(version===seq&&sheet.open)renderDetail(row);
 }catch{if(version===seq)body.replaceChildren(make('p','Signal details could not be checked. Try again when connected.'))}
}
function cards(id,rows,empty){
 const host=el(id);
 const key=JSON.stringify([empty,rows.map(r=>[r.id,r.status,r.archiveReason])]);if(host.dataset.drawn===key)return;host.dataset.drawn=key;
 if(!rows.length){const p=make('p',empty);p.className='gx9-empty';host.replaceChildren(p);return;}
 const active=document.activeElement?.dataset?.signal;
 const nodes=rows.filter(r=>known(r.id)).map(r=>{
  const b=make('button'),head=make('span'),direction=make('span',side(r));
  b.type='button';b.className='gx9-card';b.dataset.signal=r.id;head.className='gx9-line';
  direction.className='gx9-side';direction.dataset.side=r.side;
  head.append(make('strong',r.symbol),direction);
  b.append(head,make('small',(statusNames[r.status]||'')+' · '+time(r.createdAt)),make('p',r.archiveReason||r.reason||'Baseline signal confirmed.'));
  b.onclick=()=>void openDetail(r.id);return b;
 });
 host.replaceChildren(...nodes);
 nodes.find(node=>node.dataset.signal===active)?.focus({preventScroll:true});
}
function scanner(d){
 if(!d)return ['Scanner status unavailable.','warning'];
 if(!d.lastScan)return ['Waiting for the first scanner check.','warning'];
 const elapsed=Date.now()-d.lastScan;const age=elapsed>=60000?Math.floor(elapsed/60000)+' min ago':'just now';
 if(!Number.isFinite(elapsed)||elapsed<-30000||elapsed>180000)return ['Scanner status unverified · last checked '+age,'warning'];
 const recent=d.scans?.find(s=>s.checked_at===d.lastScan);
 if(!recent||recent.state!=='ready')return ['Last check: '+(recent?.symbol||'market')+' couldn’t be verified · '+age,'warning'];
 return ['Last checked '+recent.symbol+' · '+age+(d.enabled?'':' · entries paused'),'ok'];
}
function friendlyReason(reason){
 if(typeof reason!=='string')return '';
 return reason.replace(/^No aligned Trend watch on (\d+[mh])\.$/i,'No clear trend on the $1 chart yet.')
   .replace(/^(\d+[mh]) must confirm the selected direction\.$/,'The $1 chart doesn’t agree with the setup yet.');
}
function workState(d,now){
 const blank={stage:'Last check unavailable',reason:'Waiting for a verified scanner update.',recent:[]};
 const elapsed=now-d?.lastScan;
 if(!Number.isFinite(elapsed)||elapsed<-30000||elapsed>180000)return blank;
 const scans=Array.isArray(d.scans)?d.scans.filter(s=>s&&typeof s.symbol==='string'&&Number.isFinite(s.checked_at)&&s.checked_at<=now+30000):[];
 const row=scans.find(s=>s.checked_at===d.lastScan);
 const reasonFor=s=>s.state==='ready'?(friendlyReason(s.detail)||'Market check completed.'):s.state?.startsWith('stale')?'Waiting for usable market data.':'The check could not be completed.';
 const recent=scans.slice(0,3).map(s=>({label:s.symbol+' · '+(s.state==='ready'?'Checked':'Unverified'),at:s.checked_at,reason:reasonFor(s)}));
 if(!row)return {...blank,recent};
 if(row.state!=='ready')return {stage:'Market data unverified',reason:reasonFor(row),recent};
 const current=(Array.isArray(d.signals)?d.signals:[]).find(r=>known(r?.id)&&r.status==='confirmed'&&r.symbol===row.symbol&&r.expiresAt>now);
 const watching=d.watching?.symbol===row.symbol&&d.watching.expiresAt>now;
 return {stage:d.enabled===false?'New entries paused':current?'Signal confirmed':watching?'Watching a setup':'Checked · no confirmed entry',
  reason:current?'Open the confirmed signal below.':watching?'Potential setup only. The entry is not confirmed.':reasonFor(row),recent};
}
function renderWork(d){
 const w=workState(d,Date.now());
 el('gx20-work').hidden=false;
 if(el('gx20-stage').textContent!==w.stage)el('gx20-stage').textContent=w.stage;
 if(el('gx20-reason').textContent!==w.reason)el('gx20-reason').textContent=w.reason;
 const list=el('gx20-checks'),key=JSON.stringify(w.recent);
 el('gx20-recent').hidden=!w.recent.length;
 if(list.dataset.drawn===key)return;
 list.dataset.drawn=key;
 list.replaceChildren(...w.recent.map(r=>{
  const row=make('li');row.append(make('strong',r.label),make('small',new Date(r.at).toLocaleTimeString()+' · '+r.reason));return row;
 }));
}
function spotlight(d,rows){
 const host=el('gx10-spotlight');
 const freshClock=Number.isFinite(d?.lastScan)&&Date.now()-d.lastScan>=-30000&&Date.now()-d.lastScan<=180000;
 const confirmed=freshClock?rows.find(r=>r.status==='confirmed'&&r.expiresAt>Date.now()):null;
 const watching=freshClock&&d?.watching?.expiresAt>Date.now()?d.watching:null;
 const preview=d?.preview;
 const scan=d?.scans?.find(r=>r.state==='ready');
 const choice=confirmed||watching||preview||(scan?{symbol:scan.symbol,checkedAt:scan.checked_at,reason:scan.detail}:null);
 if(!choice){host.hidden=true;return;}
 host.hidden=false;
 const fresh=freshClock&&Number.isFinite(preview?.checkedAt)&&Date.now()-preview.checkedAt<180000;
 const type=confirmed?'Latest confirmed signal':watching?'Watching · not confirmed':fresh?'Market preview · not a signal':'Last usable chart · not a signal';
 const key=[choice.id,choice.symbol,choice.checkedAt,type,preview?.checkedAt].join('|');
 if(host.dataset.key===key)return;host.dataset.key=key;
 const header=make('div');header.className='gx9-line';
 const name=make('strong',choice.symbol);name.className='gx10-ticker';
 const shown=confirmed?choice.plan?.entry:watching?choice.observed:choice.price;
 const price=make('strong',Number.isFinite(shown)?fmt(shown):'');
 header.append(name,price);
 const priceLabel=confirmed?(choice.entered?'Confirmed paper entry':'Paper reference'):watching?'Price when setup was spotted':fresh?'Last checked price':'Last available price';
 const line=make('small',(Number.isFinite(shown)?priceLabel+' · ':'')+time(choice.checkedAt||choice.createdAt));
 const note=make('p',confirmed?(choice.reason||'Passed GRACEX’s confirmed checks.'):watching?'Watching '+fmt(choice.trigger)+'. Not an entry.':friendlyReason(choice.reason));
 const graph=chart(choice.candles,confirmed?'5-minute candles at confirmation':watching?'5-minute candles when setup was spotted':'Recent 5-minute candles · scanner snapshot');
 const button=make('button','Open market chart');button.type='button';button.className='gx-sheet-button';
 button.onclick=()=>window.dispatchEvent(new CustomEvent('gracex:open-market',{detail:{symbol:choice.symbol}}));
 const kicker=make('small',type);kicker.className='gx10-posture';
 host.replaceChildren(kicker,header,line,note);
 if(graph)host.append(graph);
 host.append(button);
}
function render(d){
 window.dispatchEvent(new CustomEvent("gracex:robot-status",{detail:d}));
 const [label,kind]=scanner(d);renderWork(d);el('gx9-scan').textContent=label;el('gx9-coverage').textContent=Number.isInteger(d?.scannedCount)&&Number.isInteger(d?.marketCount)?d.scannedCount+' of '+d.marketCount+' markets checked so far':'';el('gx9-scan').dataset.kind=kind;el('gx13-activity').textContent=Number.isInteger(d?.watchingCount)&&Number.isInteger(d?.activeConfirmedCount)?'Watching '+d.watchingCount+' · '+d.activeConfirmedCount+' currently confirmed':'';
 const dt=Date.now()-d?.lastScan;
 const fresh=Number.isFinite(dt)&&dt>=-30000&&dt<=180000;
 const rows=Array.isArray(d?.signals)?d.signals.filter(r=>known(r?.id)).map(r=>r.status==='confirmed'&&(!fresh||r.expiresAt<=Date.now())?{...r,status:'unverified'}:r):[];
 spotlight(d,rows);
 cards('gx9-feed',rows.filter(r=>r.status==='confirmed'),kind==='ok'?'No confirmed signals yet.':'No current signal could be verified.');
 cards('gx9-unverified',rows.filter(r=>r.status==='unverified'),'');
 el('gx9-unverified-block').hidden=!rows.some(r=>r.status==='unverified');
 cards('gx9-history',rows.filter(r=>r.status==='history'),d?'No past confirmed signals yet.':'History couldn’t load.');
 if(lastDetail&&sheet.open&&lastDetail.status!=='history'&&lastDetail.status!=='watch_closed'){
  const latest=rows.find(r=>r.id===lastDetail.id);
  if(latest&&latest.status!==lastDetail.status)renderDetail(latest);
  else if(!d&&lastDetail.status!=='unverified')renderDetail({...lastDetail,status:'unverified'});
  else if(lastDetail.stage==='watch'&&Date.now()>=lastDetail.expiresAt)void openDetail(lastDetail.id);
 }
}
function refresh(){
 if(fetchTask)return fetchTask;
 fetchTask=(async()=>{
  try{
   const response=await fetch('/api/robot',{cache:'no-store',signal:AbortSignal.timeout(10000)});
   if(!response.ok)throw Error();
   const snapshot=await response.json();if(!Array.isArray(snapshot?.scans)||!Array.isArray(snapshot?.signals))throw Error('Invalid robot response');
   lastSnapshot=snapshot;render(snapshot);return true;
  }catch{
   if(!lastSnapshot)render(null);
   else{
    render({...lastSnapshot,lastScan:null,watching:null});
    el('gx9-scan').textContent='Scanner refresh unavailable · showing the last loaded view';
    el('gx9-scan').dataset.kind='warning';
    window.dispatchEvent(new CustomEvent('gracex:robot-status',{detail:null}));
   }
   return false;
  }finally{fetchTask=null;}
 })();
 return fetchTask;
}
window.addEventListener('gracex:refresh-current-view',event=>{
 const task=event.detail;
 if(task?.page==='home'||task?.page==='history')task.jobs.push(refresh());
});
function checkLink(){
 const u=new URL(location.href),id=u.searchParams.get('signal');
 if(!known(id))return;
 u.searchParams.delete('signal');history.replaceState(history.state,'',u);void openDetail(id);
}
navigator.serviceWorker?.addEventListener('message',event=>{if(event.data?.type==='gracex-open-signal'&&known(event.data.id))void openDetail(event.data.id);});
sheet.addEventListener('close',()=>{seq++;lastDetail=null});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh()});
window.addEventListener('online',refresh);
el('gx12-open-replay').addEventListener('click',()=>{
 const replay=el('historical-replay');
 replay.open=true;
 requestAnimationFrame(()=>replay.scrollIntoView({block:'start'}));
});
void refresh();setInterval(()=>{if(!document.hidden)void refresh()},30000);checkLink();
})();
