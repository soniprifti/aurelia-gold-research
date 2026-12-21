import {paperPractice,practiceTrade,readPaperPractice,practiceDue} from './practice-five.js';
import {chartFrames,normalizeOHLC,visualStudy} from './cockpit-study.js';
(()=>{
const get=x=>document.getElementById(x), host=get('gx-cockpit'), page=get('home-page');if(!host||!page)return;
const el=(tag,txt='',cls='')=>{const a=document.createElement(tag);a.textContent=txt;if(cls)a.className=cls;return a};
const practiceBox=paperPractice(el,{select:r=>select(r.symbol,r),refresh:force=>refreshPractice(force)});
get('gxm-practice').append(practiceBox);
const n=x=>typeof x==='number'&&Number.isFinite(x), ms=x=>n(x)?x:Date.parse(x||'')||0;
const px=x=>n(x)?x.toLocaleString('en-GB',{maximumFractionDigits:8}):'—';
const dollars=x=>n(x)?new Intl.NumberFormat('en-GB',{style:'currency',currency:'USD',signDisplay:'exceptZero'}).format(x):'—';
const stamp=t=>t?new Date(t).toLocaleString('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'})+' UK':'Not recorded';
const hourMin=t=>new Date(t).toLocaleTimeString('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit'})+' UK';
const day=t=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(t);
const pair=x=>typeof x==='string'&&/^[A-Z0-9]{2,14}USD$/.test(x)?x.slice(0,-3)+'/USD':null;
const pnl=r=>n(r?.pnlR)&&n(r?.paperRiskUsd)?r.pnlR*r.paperRiskUsd:null;
let pressTimer=0, j, picked=null, symbol='BTCUSD', feed='trades', step='scan', busy=false, token=0, socket, frame=1, marks=[], chartStatus='Loading market data', robotAt=0, snapshot=0, streamAt=0, chartKey='', raf=0, socketUp=false, retryTimer=0, delay=1000, lastFrameAt=0, follow=true, tapeMemo=new Set(), tape=[], followTimer=0, currentActivity=null, pricePending=null, focusView=null;
const layers=['robot','levels','trend','wave'];let chapter=0,showAllChecks=false,studyFrames={},studyMarket='',studyKey='',studyCache=null,studyRequested=0,studyPending=null;
const authored=q=>({time:q.t,open:q.o,high:q.h,low:q.l,close:q.c,volume:q.v??0});
function showStudy(next){
 chapter=next;host.dataset.study=layers[next];
 get('gxc-study-auto').setAttribute('aria-pressed',String(next===0));
 for(const btn of host.querySelectorAll('[data-study]'))btn.setAttribute('aria-pressed',String(btn.dataset.study===layers[next]));
 schedule();
}
function studyPaint(part,visible){
 const caption=get('gxc-study-caption'),summary=get('gxc-study-summary'),detail=get('gxc-study-detail');
 const followChecks=layers[chapter]==='robot';
 const check=recent();
 const robotCaption=picked?'Saved record · chart marker follows its recorded timestamp.':check?'Last '+(pair(check.symbol)||check.symbol)+' check · '+stamp(ms(check.checked_at))+' · '+(check.detail||'No reason recorded.'):'Waiting for a saved robot check on this market.';
 if(!part){caption.textContent=followChecks?robotCaption:picked?'Historical view · showing saved trade levels.':'Waiting for closed candles.';summary.textContent='No current reading';detail.replaceChildren();return}
 const f=frame+'m', key=layers[chapter];
 const hi=visible.reduce((a,b)=>!a||b.high>a.high?b:a,null),lo=visible.reduce((a,b)=>!a||b.low<a.low?b:a,null);
 const trend=part.lines.map(x=>x.points.at(-1)?.[1]),dir=trend.every(n)?trend[0]>trend[1]?'Fast EMA above slow':trend[0]<trend[1]?'Fast EMA below slow':'EMAs even':'Waiting for EMA history';
 const r=part.read,w=r?.wave;
 const msgs={robot:robotCaption,levels:hi&&lo?'Visible closed candles · High '+px(hi.high)+' · Low '+px(lo.low):'Waiting for visible closed candles.',
  trend:f+' closed candles · '+dir+' · EMA 20 '+px(trend[0])+' / 50 '+px(trend[1]),
  wave:w?w.tf+' '+w.side+' Supertrend flip · Wave line '+px(w.entry)+' · invalidation '+px(w.stop):part.wave.points.length?'5m Supertrend · '+(r?'no qualifying flip in the current window.':'waiting for full Trinity context.'):'Waiting for 5m Wave data.'};
 if(caption.textContent!==msgs[key])caption.textContent=msgs[key];
 const label=r?'Chart estimate · '+r.confirm.score+'/8':part.missing.length?'Waiting · '+part.missing.join(' / '):'Waiting for current price';
 if(summary.textContent!==label)summary.textContent=label;
 const lines=r?[
  'Chart estimate using Trinity rules and the displayed price; not a robot execution decision.',
  ...['15m','30m','1h','4h'].map(tf=>{const b=r.bias.rows[tf];return tf+' bias · '+b.direction+' · '+b.phase+' · '+b.strength}),
  'Confirm · '+r.confirm.boxes.map(b=>b.key+' '+(b.ok?'✓':'–')).join(' · '),
  '15m volume · '+r.confirm.volume.ratio.toFixed(2)+'× average',
  'Wave · '+r.decision.reason
 ]:['Needs consecutive closed candles for every required frame and a current chart price. The latest recorded robot action remains separate.'];
 const fingerprint=lines.join('|');if(detail.dataset.study!==fingerprint){detail.dataset.study=fingerprint;detail.replaceChildren(...lines.map(x=>el('p',x)))}
}
async function loadStudy(){
 if(!shown()||picked||!pair(symbol))return;
 if(studyMarket!==symbol){studyPending?.abort();studyPending=null;studyRequested=0;studyMarket=symbol;studyFrames={};studyKey='';studyCache=null}
 if(studyPending||Date.now()-studyRequested<90000)return;
 const market=symbol,controller=new AbortController();studyPending=controller;studyRequested=Date.now();
 const timer=setTimeout(()=>controller.abort(),9500);
 const results=await Promise.allSettled(Object.entries(chartFrames).map(async([tf,iv])=>{
  const u=new URL('https://api.kraken.com/0/public/OHLC');u.searchParams.set('pair',market);u.searchParams.set('interval',String(iv));
  const rsp=await fetch(u,{signal:controller.signal});if(!rsp.ok)throw Error('Market data unavailable');
  return [tf,normalizeOHLC(await rsp.json())];
 }));
 clearTimeout(timer);if(studyPending!==controller)return;
 studyPending=null;if(market!==symbol||!shown()||picked)return;
 studyFrames=Object.fromEntries(results.flatMap(x=>x.status==='fulfilled'?[x.value]:[]));studyKey='';schedule();
}
const shown=()=>!page.hidden&&!document.hidden;
const t0=r=>ms(r?.fillAt)||ms(r?.openedAt);
const trades=()=>j.trades.filter(x=>x.automatic===true&&x.strategy==='trinity'&&x.realOrders!==true).sort((a,b)=>t0(b)-t0(a));
const decisions=()=>[...j.trinity.records].sort((a,b)=>ms(b.checkedAt)-ms(a.checkedAt));
const recent=()=>j?.scans.find(r=>r.symbol===symbol);
let practice=null,practiceRows=[],practiceBusy=false,practiceCheckedAt=0,practiceFailed=false;
const percent=x=>n(x)?(x>0?'+':'')+(100*x).toFixed(3)+'%':'Not scored';
const practiceWhy=r=>r.learned?'Direction adapted from '+r.samples+' similar outcomes':'Baseline momentum rule'+(n(r.samples)?' · '+r.samples+' similar outcomes':'');
async function refreshPractice(force=false){
 if(!shown()||practiceBusy||!force&&(Date.now()-practiceCheckedAt<18000||!practiceFailed&&!practiceDue(practice,Date.now())))return;
 practiceBusy=true;practiceCheckedAt=Date.now();
 try{
  const d=await readPaperPractice(force);
  if(d!==practice){
   practice=d;practiceRows=d.continuous?d.rows.map(practiceTrade).filter(Boolean).reverse():[];
   if(picked?.practice){const updated=practiceRows.find(r=>r.id===picked.id);if(updated)picked=updated}
  }
  practiceFailed=false;
  practiceBox.receive(d);
  const acts=d.continuous?d.rows.flatMap(r=>{
   const t=practiceTrade(r);
   if(!t)return r.status==='skipped'?[{at:r.slot,text:'Skipped · '+(r.lesson||'No verified data')}]:[];
   return [{at:t.openedAt,text:t.side.toUpperCase()+' entry '+px(t.entry)+' · '+practiceWhy(t)},...(t.closedAt?[{at:t.closedAt,text:'Exit '+px(t.exitPrice)+' · '+percent(t.net)+' · '+t.exitReason}]:[])];
  }).sort((a,b)=>b.at-a.at):[];
  const latest=acts[0],line=latest?'Practice · Paper · '+stamp(latest.at)+' · '+acts.filter(e=>e.at===latest.at).slice(0,2).map(e=>e.text).join(' / '):'Practice · Paper · waiting for a saved event';
  const strip=get('gxc-practice-now');
  if(strip.textContent!==line)strip.textContent=line;
  get('gxc-practice-chart').disabled=!d.continuous;
  if(shown()){render();schedule()}
 }catch{
  practiceFailed=true;
  practiceBox.unavailable();
  const strip=get('gxc-practice-now');
  const line=practice?'Practice · Paper · refresh failed; marks are last saved records':'Practice · Paper · ledger unavailable';
  if(strip.textContent!==line)strip.textContent=line;
 }finally{practiceBusy=false}
}
const chartTrades=()=>j?trades().filter(r=>r.symbol===symbol):[];
const liveOpen=()=>chartTrades().find(r=>r.status==='OPEN');
function plot(canvas,draw){
 const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
 const d=Math.min(devicePixelRatio||1,2);canvas.width=w*d;canvas.height=h*d;const c=canvas.getContext('2d');c.scale(d,d);draw(c,w,h);
}
function equity(rs){
 plot(get('gxc-pnl-line'),(c,w,h)=>{
  if(!rs.length)return;const points=[0];for(const r of rs)points.push(points.at(-1)+pnl(r));
  const hi=Math.max(...points),lo=Math.min(...points),range=Math.max(.01,hi-lo);
  c.strokeStyle=points.at(-1)<0?'#ffa49c':'#75f5cc';c.lineWidth=1.6;c.beginPath();
  points.forEach((v,i)=>i?c.lineTo(i*w/(points.length-1),h-4-(v-lo)/range*(h-8)):c.moveTo(0,h-4-(v-lo)/range*(h-8)));c.stroke();
 });
}
function setStage(next){
 step=next;host.dataset.phase=next;
 for(const b of host.querySelectorAll('[data-step]'))b.setAttribute('aria-pressed',String(b.dataset.step===step));
}
function tapeEvents(){
 if(!j)return [];
 const scans=j.scans.map(r=>({id:'scan:'+r.symbol+':'+r.checked_at,t:ms(r.checked_at),symbol:r.symbol,kind:'scan',label:'Scan',body:r.detail||'Check recorded.'}));
 const setups=decisions().map(r=>({id:'setup:'+r.id+':'+r.checkedAt+':'+r.action,t:ms(r.checkedAt)||ms(r.at),symbol:r.symbol,kind:'setup',record:r.id,label:r.action==='skipped'?'Skip':'Setup',body:r.reason||'Decision recorded.'}));
 const fills=trades().flatMap(r=>[
  {id:'fill:'+r.id,t:t0(r),symbol:r.symbol,kind:'fill',record:r.id,label:'Paper fill',body:String(r.side||'').toUpperCase()+' at '+px(r.entry)},
  ...(r.status==='CLOSED'&&r.closedAt?[{id:'review:'+r.id,t:ms(r.closedAt),symbol:r.symbol,kind:'review',record:r.id,label:'Paper exit',body:(r.exitReason||'Closed')+' · '+dollars(pnl(r))}]:[])
 ]);
 return [...scans,...setups,...fills].filter(x=>x.t>0).sort((a,b)=>b.t-a.t||a.kind.localeCompare(b.kind));
}
function tapeLabel(x){return x.label+' · '+(pair(x.symbol)||x.symbol)}
function showTape(){
 get('gxc-tape').replaceChildren(...tape.slice(0,4).map(x=>{
  const a=el('li');a.dataset.kind=x.kind;
  const b=el('button',tapeLabel(x),'gxc-tape-open');b.type='button';b.onclick=()=>{
   const t=x.kind==='fill'||x.kind==='review';
   const r=x.record?(t?trades():decisions()).find(y=>y.id===x.record):null;
   select(x.symbol,r?{...r,type:t?'trade':'setup'}:null)
  };
  a.append(el('i'),b,el('time',stamp(x.t).split(',').at(-1).trim()));return a
 }));
 if(!tape.length)get('gxc-tape').append(el('li','No recorded paper fills or exits.','gxc-stamp'));
 get('gxc-market-hint').textContent=j?j.scans.length+' latest': '';
}
function showActivity(x,fresh){
 if(!x)return;
 currentActivity=x;
 const pipe=get('gxm-pipeline-state');
 const names={scan:'Market check',setup:x.label==='Skip'?'Setup skipped':'Setup recorded',risk:'Risk check',fill:'Paper fill',review:'Paper exit'};
 pipe.textContent=names[x.kind]||x.label;
 if((x.kind==='fill'||x.kind==='review')&&fresh&&x.symbol===symbol){
  const print=get('gxm-print');clearTimeout(pressTimer);
  print.textContent=x.label.toUpperCase()+' · '+x.body;
  print.dataset.kind=x.kind;print.hidden=false;
  pressTimer=setTimeout(()=>{print.hidden=true},4200);
 }
 const market=pair(x.symbol)||x.symbol;
 get('gxc-now-kind').textContent=x.label.toUpperCase()+' · '+market+(x.symbol===symbol?'':' · OTHER MARKET');
 get('gxc-now').textContent=x.body+' · '+stamp(x.t);
 if(fresh){
   schedule();
   const view=host.querySelector('.gxc-watch-strip');
   view.classList.remove('gxc-arrived');requestAnimationFrame(()=>view.classList.add('gxc-arrived'));
   window.dispatchEvent(new CustomEvent('gracex:cockpit-pulse',{detail:{kind:x.kind}}));
 }
 if(follow&&!picked&&x.symbol===symbol&&fresh){
  setStage(x.kind);reason()
 }
}
function syncTape(){
 const events=tapeEvents(),known=tapeMemo.size>0;
 // A burst of scans must not hide a newly recorded fill or exit.
 const unseen=known?events.filter(x=>!tapeMemo.has(x.id)&&x.t>Date.now()-120000):[];
 const fresh=[unseen.find(x=>x.kind==='fill'),unseen.find(x=>x.kind==='review')].filter(Boolean).sort((a,b)=>a.t-b.t);
 tape=events.filter(e=>e.kind==='fill'||e.kind==='review').slice(0,12);tapeMemo=new Set(events.map(x=>x.id));showTape();

 if(!shown()||picked||!follow){if(!currentActivity)showActivity(tape[0],false);return}
 clearTimeout(followTimer);let i=0;
 const animate=()=>{
  if(!shown()||!follow||picked)return;
  const next=fresh[i++];
  if(next){showActivity(next,true);followTimer=setTimeout(animate,1850)}
  else if(!fresh.length){if(tape[0])showActivity(tape[0],false);else{get('gxc-now').textContent='No paper fill or exit recorded.';get('gxm-pipeline-state').textContent='No paper event'}}
 };
 animate();
}
function reason(){
 if(!j)return;
 const open=liveOpen();
 const confirmed=focusView?.stage==='setup'&&focusView.symbol===symbol?j.signals?.find(s=>s.id===focusView.id):null;
 const stored=decisions().find(d=>d.symbol===symbol);
 const r=picked||(open?{...open,type:'trade'}:confirmed?{...confirmed.plan,reason:confirmed.reason,type:'setup'}:stored?{...stored,type:'setup'}:null);
 const sig=r?.type==='trade'&&j.signals?.find(s=>s.id===r.id), last=recent();
 const values={
  scan:last?'Latest '+(pair(last.symbol)||last.symbol)+' check: '+last.detail+' · '+stamp(ms(last.checked_at)):'No saved market check in the current feed.',
  setup:r?.type==='setup'?(r.reason||'No reason recorded.'):sig?.reason||'Select a setup to see why the robot entered or skipped.',
  risk:r?.type==='trade'?'Recorded paper risk '+dollars(r.paperRiskUsd)+' · stop '+px(r.stop)+' · target '+px(r.target)+'.':r?.type==='setup'?'Proposed stop '+px(r.stop)+'; no paper risk or fill is inferred.':'No risk plan selected.',
  fill:r?.type==='trade'?'Paper entry '+px(r.entry)+' · '+stamp(t0(r)):r?.action==='skipped'?'No paper fill: this setup was skipped.':'Select a paper trade to see the actual recorded fill.',
  review:r?.type==='trade'&&r.closedAt?(r.exitReason||'Closed')+' · net '+dollars(pnl(r))+' after modeled costs.':r?.type==='trade'?'This paper trade is still open.':'No closed paper result selected.'
 };
 if(r?.practice){
  values.setup=practiceWhy(r);
  values.risk='Timed practice sample. No protective stop, target or real order.';
  values.review=r.status==='CLOSED'?r.exitReason+' · '+percent(r.net)+' after costs.':r.status==='UNSCORED'?r.exitReason:'Waiting for the next verified quote.';
 }
 get('gxc-reason').textContent=!picked&&follow&&currentActivity?.symbol===symbol&&currentActivity.kind===step?currentActivity.body:values[step];
}
function levels(){
 const confirmed=focusView?.stage==='setup'&&focusView.symbol===symbol?j?.signals?.find(s=>s.id===focusView.id):null;
 const r=picked||liveOpen()||(confirmed?.plan?{...confirmed.plan,type:'setup'}:null),out=[];
 const closed=r?.status==='CLOSED', setup=r?.type==='setup';
 const line=(name,v,state,kind)=>{if(n(v)){const a=el('div','','gxm-order');a.dataset.kind=kind;a.append(el('span',name),el('strong',px(v)),el('small',state));out.push(a)}};
 if(r){
  line('Target',r.target,closed?'Plan':setup?'Proposed':'Selected','target');
  line('Entry',r.entry,setup?'Proposed':'Filled','entry');
  if(Array.isArray(r.exits))r.exits.forEach((v,i)=>{if(v!==r.target)line('Level '+(i+1),v,'Reference','target')});
  line('Stop',r.stop,closed?'Plan':setup?'Proposed':'Protection','stop');
  if(!setup)line('Exit',r.exitPrice,'Recorded','exit');
 }
 get('gxc-levels').replaceChildren(...(out.length?out:[el('p','No order is active for this market.','gxc-stamp')]));
 get('gxc-ladder-status').textContent=closed?'Closed paper':setup?'Proposed':r?'Open paper':'Standby';
}
function render(){
 if(!j)return;const tr=trades(),closed=tr.filter(r=>r.status==='CLOSED'&&ms(r.closedAt)&&day(ms(r.closedAt))===day(Date.now()));
 const dollar=closed.filter(r=>n(pnl(r))).sort((a,b)=>ms(a.closedAt)-ms(b.closedAt));const net=dollar.length?dollar.reduce((s,r)=>s+pnl(r),0):null;
 get('gxc-net').textContent=dollars(net);get('gxc-net').className=!n(net)?'':net<0?'gxc-down':'gxc-up';
 get('gxc-net-meta').textContent='Closed paper P&L'+(closed.length>dollar.length?' · some dollar results missing':'');
 get('gxc-open').textContent=tr.filter(r=>r.status==='OPEN').length;get('gxc-wl').textContent=closed.filter(r=>r.pnlR>0).length+' / '+closed.filter(r=>r.pnlR<0).length;
 get('gxc-market-count').textContent=j.scans.length;
 const ready=ms(j.lastReadyScan);
 const ok=j.enabled&&!j.scannerDown&&ready&&Date.now()-ready<180000;
 get('gxc-health').textContent=!j.enabled?'Robot disabled':ok?'Robot scanning':'Scanner delayed';
 get('gxc-checked').textContent='Last ready scan · '+stamp(ready);
 get('gxc-journal-clock').textContent='Ledger received · '+stamp(robotAt)+' · saved checks, not internal steps.';
 const checks=[...j.scans].sort((a,b)=>ms(b.checked_at)-ms(a.checked_at)).slice(0,30);
 const radar=get('gxc-scan-map');
 const signature=checks.map(r=>r.symbol+':'+r.state+':'+r.checked_at).join('|');
 if(radar.dataset.signature!==signature){
  radar.dataset.signature=signature;
  radar.replaceChildren(...checks.map((r,i)=>{
   const dot=el('i');dot.dataset.state=r.state==='ready'?'ready':r.state==='waiting'?'waiting':'unavailable';
   const rad=10+34*Math.sqrt((i+.5)/checks.length),angle=i*2.39996322972865;
   dot.style.left=(50+rad*Math.cos(angle))+'%';dot.style.top=(50+rad*Math.sin(angle))+'%';
   dot.dataset.latest=String(i===0&&Date.now()-ms(r.checked_at)<120000);return dot;
  }));
 }
 const limit=showAllChecks?30:5;
 get('gxc-check-more').hidden=checks.length<=5;
 get('gxc-check-more').textContent=showAllChecks?'Show fewer checks':'Show all '+checks.length+' checks';
 get('gxc-check-more').setAttribute('aria-expanded',String(showAllChecks));
 get('gxc-check-log').replaceChildren(...checks.slice(0,limit).map(r=>{
  const row=el('div','', 'gxc-check-entry');row.append(el('strong',(pair(r.symbol)||r.symbol)+' · '+stamp(ms(r.checked_at))),el('small',r.detail||'No reason recorded'));return row
 }));
 const lesson=j.trinityLearning;
 const title=get('gxm-learn-state'),score=get('gxm-learn-score'),log=get('gxm-learn-journal');
 if(lesson?.mode==='shadow'){
  title.textContent=n(lesson.cap)?'Testing a '+lesson.cap.toFixed(2)+'R cost cap':lesson.samples<lesson.minimum?'Learning from verified paper results':'No cost rule has passed the training gate';
  score.textContent=lesson.samples+' verified closes'+(lesson.samples<lesson.minimum?' / '+lesson.minimum+' needed before testing a change':'')+' · '+(lesson.compared?lesson.compared+' forward comparisons · '+lesson.skipped+' shadow skips · '+lesson.baselineR+'R baseline / '+lesson.candidateR+'R shadow':'No forward comparisons yet')+'. Trinity trades are unchanged.';
  const labels={cost_flipped_loss:'Costs turned it into a loss',beyond_stop:'Exit beyond stop',price_loss:'Market moved against the trade',win:'Win',near_flat:'Near flat'};
  log.replaceChildren(...(Array.isArray(lesson.recent)?lesson.recent.slice(0,3).map(r=>el('p',(pair(r.symbol)||r.symbol)+' · '+(labels[r.outcome]||'Closed')+' · '+r.netR+'R net'+(r.decision?' · shadow '+r.decision:''))):[]));
 }
 const events=feed==='practice'?practiceRows:feed==='trades'?[...tr].sort((a,b)=>Number(b.status==='OPEN')-Number(a.status==='OPEN')||t0(b)-t0(a)):decisions();
 get('gxc-scope').textContent=feed==='practice'?'Saved BTC/USD training samples. Separate from Trinity. Tap a row for its chart.':feed==='trades'?'Recorded automatic Trinity positions. Tap a row to see its levels.':'Latest recorded outcome per setup. A skip is not a paper fill.';
 get('gxc-events').replaceChildren(...(events.length?events.slice(0,9).map(r=>{
  if(feed==='practice'){
   const a=el('button','','gxc-event');a.type='button';a.setAttribute('aria-current',String(picked?.id===r.id));
   a.append(el('strong','BTC/USD · '+r.side.toUpperCase()),el('b',r.status==='CLOSED'?percent(r.net):r.status==='OPEN'?'Open':'Unscored',r.net<0?'gxc-down':r.net>0?'gxc-up':''),el('small',stamp(t0(r))+' · '+(r.exitReason||practiceWhy(r))));
   a.onclick=()=>select(r.symbol,r);return a;
  }
  const a=el('button','','gxc-event'), trade=feed==='trades', val=pnl(r);a.type='button';a.setAttribute('aria-current',String(r.id===picked?.id&&picked?.type===(trade?'trade':'setup')));
  a.append(el('strong',(pair(r.symbol)||r.symbol)+' · '+String(r.side||'').toUpperCase()),el('b',trade?(r.status==='CLOSED'?dollars(val):'Open'):r.action==='opened'?'Opened':'Skipped',trade&&n(val)?val<0?'gxc-down':'gxc-up':''),el('small',stamp(trade?t0(r):ms(r.checkedAt))+' · '+(trade?r.exitReason||r.status:r.reason||'No recorded reason')));
  a.onclick=()=>select(r.symbol,{...r,type:trade?'trade':'setup'});return a
 }):[el('p','No recorded rows in this view.','gxc-stamp')]));
 get('gxc-markets').replaceChildren(...j.scans.filter(r=>pair(r.symbol)).slice(0,30).map(r=>{
  const a=el('button',r.symbol.slice(0,-3));a.type='button';a.title=r.detail||'';a.dataset.state=r.state==='ready'?'ready':r.state==='waiting'?'waiting':'unavailable';a.setAttribute('aria-current',String(symbol===r.symbol));a.onclick=()=>select(r.symbol,null);return a
 }));
 equity(dollar);levels();reason();
}
function mode(on){
 follow=on;const b=get('gxc-follow');b.setAttribute('aria-pressed',String(on));b.textContent=on?'Robot focus':'Follow GRACEX';
 if(!on){focusView=null;clearTimeout(followTimer);get('gxc-focus-context').textContent='Manual market selection';}
}
function syncFocus(){
 if(!j||!follow||picked||typeof globalThis.GXCMarketFocus!=='function')return;
 const f=globalThis.GXCMarketFocus(j,symbol,Date.now());
 const changed=symbol!==f.symbol, same=focusView?.symbol===f.symbol&&focusView?.id===f.id&&focusView?.stage===f.stage;
 symbol=f.symbol;focusView=f;get('gxc-symbol').textContent=pair(symbol);
 get('gxc-focus-context').textContent=f.reason;
 if(!same)setStage(f.stage);
 if(changed&&shown()){
  const chart=host.querySelector('.gxc-chart-card');
  chart?.classList.remove('gxc-refocus');
  requestAnimationFrame(()=>chart?.classList.add('gxc-refocus'));
  window.dispatchEvent(new CustomEvent('gracex:cockpit-pulse',{detail:{kind:'focus'}}));
  load(true);
 }
}
function select(s,r,user=true){
 if(!pair(s))return;
 if(user){mode(false)}
 symbol=s;picked=r;setStage(r?.type==='trade'?'review':r?'setup':'scan');
 if(r)get('gxc-focus-context').textContent='Reviewing a recorded '+(r.type==='trade'?'paper trade':'setup');
 for(const b of host.querySelectorAll('[data-step]'))b.setAttribute('aria-pressed',String(b.dataset.step===step));
 clearTimeout(followTimer);get('gxc-go-live').hidden=!r;get('gxc-symbol').textContent=pair(symbol);get('gxc-chart-kicker').textContent=r?.practice?'PRACTICE · PAPER CHART':r?.type==='trade'?'PAPER TRADE CHART':r?.type==='setup'?'SETUP CONTEXT':'MARKET CHART';
 render();load(true);
}
function schedule(){if(!raf)raf=requestAnimationFrame(()=>{raf=0;draw()})}
function draw(){
 const m=picked, overlay=picked?.type==='trade'?picked:!picked?liveOpen():null, overlayAt=t0(overlay), anchor=m?.type==='trade'?t0(m):ms(m?.at)||ms(m?.checkedAt), end=ms(m?.closedAt)||anchor;
 let b=marks;
 if(anchor){const unit=frame*60000;b=b.filter(x=>x.t>=anchor-unit*36&&x.t<=Math.max(end,anchor+unit*24)+unit*5)}
 else b=b.slice(-76);
 const now=Date.now(),current=!m&&studyMarket===symbol;
 const closedTime=Math.floor(now/(frame*60000))*frame*60000;
 const closed=marks.filter(q=>q.t<closedTime);
 const fp=closed.at(-1),tail=fp?[fp.t,fp.o,fp.h,fp.l,fp.c,fp.v].join(':'):'';
 const quote=b.at(-1)?.c,priceOK=(streamAt&&now-streamAt<45000||snapshot&&now-snapshot<45000)&&b.at(-1)?.t>=now-150000;
 const closedKey=current?[symbol,frame,closedTime,closed.length,tail,priceOK?Math.floor(now/5000):'no-price'].join(':'):'';
 // Reuse the indicators within one closed-candle window; only the latest price comparison can change.
 if(current&&(closedKey!==studyKey||!studyCache)){
  studyKey=closedKey;studyCache=visualStudy({bars:marks.map(authored),frames:studyFrames,now,mark:priceOK?quote:null,step:frame*60000});
 }
 const beacons=[];
 const study=current?studyCache:null,visibleStudy=study&&b.length?study.closed.filter(q=>q.time>=b[0].t):[];
 studyPaint(study,visibleStudy);
 plot(get('gxc-price'),(c,w,h)=>{
  const right=w-73,left=8,top=12,bottom=h-56,volumeFloor=h-20;
  c.font='10px system-ui';c.fillStyle='#b5c0de';
  if(!b.length){c.fillText(chartStatus,10,30);return}
  const a=b[0].t,z=b.at(-1).t+frame*60000;
  const has=t=>t>=a&&t<z&&b.some(x=>t>=x.t&&t<x.t+frame*60000);
  const live=!m;
  const visible=live?[...chartTrades().slice(0,40),...(symbol==='BTCUSD'?practiceRows.slice(0,6):[])]:m.type==='trade'?[m]:[];
  const points=visible.flatMap(r=>{
    const t=t0(r),exit=ms(r.closedAt),a=[];
    if(has(t)&&n(r.entry))a.push({t,v:r.entry,kind:'entry',r});
    if(r.status==='CLOSED'&&has(exit)&&n(r.exitPrice))a.push({t:exit,v:r.exitPrice,kind:'exit',r});
    return a;
  });
  const show=overlay&&(live||has(overlayAt)), endLine=overlay?.status==='CLOSED'&&has(ms(overlay.closedAt))?ms(overlay.closedAt):z;
  const rawLo=Math.min(...b.map(q=>q.l)),rawHi=Math.max(...b.map(q=>q.h)),margin=Math.max((rawHi-rawLo)*.6,rawHi*.002);
  const lines=show?[[overlay.entry,'Entry','#9eb4ff'],[overlay.stop,'Stop','#ffa49c'],[overlay.target,'Target','#75f5cc']].filter(l=>n(l[0])&&(!live||(l[0]>=rawLo-margin&&l[0]<=rawHi+margin))):[];
  const floor=Math.min(rawLo,...lines.map(q=>q[0]),...points.map(q=>q.v)),ceil=Math.max(rawHi,...lines.map(q=>q[0]),...points.map(q=>q.v)),pad=Math.max((ceil-floor)*.1,ceil*.00004);
  const X=t=>left+(t-a)/(z-a)*(right-left),Y=p=>top+(ceil+pad-p)/(ceil-floor+pad*2)*(bottom-top);
  for(let i=0;i<5;i++){const y=top+(bottom-top)*i/4;c.strokeStyle='#9aa5ed24';c.beginPath();c.moveTo(left,y);c.lineTo(right,y);c.stroke();c.fillStyle='#aebad5';c.fillText(px(ceil+pad-(ceil-floor+2*pad)*i/4).slice(0,10),right+4,y+3)}
  const pin=(t,price,label)=>{const x=X(t),y=Y(price);if(n(x)&&n(y)&&x>=left&&x<=right&&y>=top&&y<=bottom)beacons.push({x,y,label})};
  const maxVol=Math.max(0,...b.map(q=>q.v||0));
  if(maxVol>0){
   c.fillStyle='#a594c9';c.fillText('VOL',left,bottom+15);c.globalAlpha=.46;
   for(const q of b){const x=X(q.t+frame*30000),vol=(q.v||0)/maxVol*22;c.fillStyle=q.c>=q.o?'#75f5cc':'#ffa49c';c.fillRect(x-1,volumeFloor-vol,3,vol)}
   c.globalAlpha=1;
  }
  const width=Math.max(1,Math.min(7,(right-left)*frame*60000/(z-a)*.56));
  for(const q of b){const x=X(q.t+frame*30000);c.fillStyle=c.strokeStyle=q.c>=q.o?'#75f5cc':'#ffa49c';c.beginPath();c.moveTo(x,Y(q.h));c.lineTo(x,Y(q.l));c.stroke();c.fillRect(x-width/2,Math.min(Y(q.o),Y(q.c)),width,Math.max(1,Math.abs(Y(q.o)-Y(q.c))))}
  if(study&&visibleStudy.length){
   c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
   const currentLayer=layers[chapter];
   if(currentLayer==='levels'){
    const high=visibleStudy.reduce((k,q)=>q.high>k.high?q:k),low=visibleStudy.reduce((k,q)=>q.low<k.low?q:k);
    for(const [q,v,label,col] of [[high,high.high,'HIGH','#ffd39b'],[low,low.low,'LOW','#88e7ff']]){
     pin(q.time+frame*30000,v,label);
     const x=X(q.time+frame*30000),y=Y(v);c.strokeStyle=c.fillStyle=col;c.setLineDash([3,3]);c.beginPath();c.moveTo(x,y);c.lineTo(right,y);c.stroke();c.setLineDash([]);
     c.beginPath();c.arc(x,y,3,0,7);c.fill();c.fillText(label,Math.min(right-27,x+6),Math.min(bottom-3,Math.max(top+10,y-4)));
    }
   }else if(currentLayer!=='robot')for(const layer of currentLayer==='trend'?study.lines:[study.wave]){
    const points=layer.points.filter(([t])=>t>=a&&t<=z);
    if(points.length<2)continue;
    const [t,p]=points.at(-1);pin(t,p,currentLayer==='wave'?'5m Supertrend':layer===study.lines[0]?'EMA 20':'EMA 50');
    c.lineWidth=1.5;c.strokeStyle=layer.color;c.beginPath();
    points.forEach(([t,p],i)=>i?c.lineTo(X(t),Y(p)):c.moveTo(X(t),Y(p)));c.stroke();
   }
   c.restore();
  }
  for(const [p,label,col] of lines){c.strokeStyle=col;c.setLineDash([4,4]);c.beginPath();c.moveTo(left,Y(p));c.lineTo(X(endLine),Y(p));c.stroke();c.setLineDash([]);c.fillStyle=col;c.fillText(label,left+3,Y(p)-4)}
  if(m?.type==='setup'&&has(anchor)){c.strokeStyle='#9eb4ff';c.setLineDash([3,3]);c.beginPath();c.moveTo(X(anchor),top);c.lineTo(X(anchor),bottom);c.stroke();c.setLineDash([])}
  for(const p of points){
    const x=X(p.t),y=Y(p.v);c.fillStyle=p.r.practice?'#d6a4ff':p.kind==='entry'?'#9eb4ff':p.r.pnlR<0?'#ffa49c':'#75f5cc';
    if(p.r.practice){
     c.beginPath();if(p.kind==='entry'){c.moveTo(x,y-5);c.lineTo(x+5,y);c.lineTo(x,y+5);c.lineTo(x-5,y);c.closePath();c.fill()}
     else{c.strokeStyle=p.r.net<0?'#ffa49c':p.r.net>0?'#75f5cc':'#d6a4ff';c.lineWidth=2;c.arc(x,y,6,0,Math.PI*2);c.stroke();c.lineWidth=1}
     continue
    }
    c.beginPath();if(p.kind==='entry'){const d=p.r.side==='short'?1:-1;c.moveTo(x,y+5*d);c.lineTo(x-4,y-3*d);c.lineTo(x+4,y-3*d);c.closePath()}else c.arc(x,y,4,0,Math.PI*2);c.fill();
  }
  if(live){
    const p=b.at(-1).c,y=Y(p);c.setLineDash([2,4]);c.strokeStyle='#8ed7ea83';c.beginPath();c.moveTo(left,y);c.lineTo(right,y);c.stroke();c.setLineDash([]);
    c.fillStyle='#a8eef2';c.fillText(px(p).slice(0,10),right+4,y+4);
  }
  if(m?.type==='trade'){
   for(const p of points)pin(p.t,p.v,p.r.practice?(p.kind==='entry'?'Recorded practice entry':'Recorded practice exit'):p.kind==='entry'?'Recorded paper entry':'Recorded paper exit');
  }else if(!m&&chapter===0){
   const action=currentActivity?.symbol===symbol?currentActivity:null;
   const event=action&&now-action.t<15000&&points.find(p=>p.r.id===action.record&&((p.kind==='entry'&&action.kind==='fill')||(p.kind==='exit'&&action.kind==='review')));
   if(event){beacons.length=0;pin(event.t,event.v,event.kind==='entry'?'Recorded paper entry':'Recorded paper exit')}
  }
  c.fillStyle='#9ca9c9';c.fillText(hourMin(a),left,h-6);c.fillText(hourMin(z),right-34,h-6);
 });
 const canvas=get('gxc-price');
 const pinned=beacons[0]?.label.startsWith('Recorded')?'record':layers[chapter];
 window.dispatchEvent(new CustomEvent('gracex:chart-pilot',{detail:{key:[symbol,picked?.id??'',pinned,beacons[0]?.key??''].join(':'),points:beacons,
   width:canvas.clientWidth,height:canvas.clientHeight}}));
 const clock=streamAt?stamp(streamAt):snapshot?stamp(snapshot):null;
 const fresh=streamAt&&Date.now()-streamAt<35000;
 get('gxc-last-price').textContent=n(quote)?px(quote):'—';
 get('gxc-price-state').textContent=picked?(snapshot?'Trade history':'No verified history'):fresh?'Live market':socketUp?'Waiting for next tick':snapshot?'Snapshot · reconnecting':'No verified price';
 get('gxc-chart-note').textContent=b.length?(picked?'Historical candles · live mode is paused for this record.':(clock?'Price received '+clock+' · ':'')+'▲ Trinity entry · ● exit.'+(symbol==='BTCUSD'&&practiceRows.length?' ◆ Practice entry · ○ exit.':'')+' Recent records only.'):chartStatus;
}
function stop(){clearTimeout(retryTimer);retryTimer=0;delay=1000;socketUp=false;lastFrameAt=0;const s=socket;socket=null;s?.close();++token}
function connect(){
 if(!shown()||picked||socket)return;
 const s=pair(symbol),key=symbol;if(!s)return;
 try {
  const ws=new WebSocket('wss://ws.kraken.com/v2');socket=ws;lastFrameAt=Date.now();
  ws.onopen=()=>ws.send(JSON.stringify({method:'subscribe',params:{channel:'ohlc',symbol:[s],interval:1,snapshot:false}}));
  ws.onmessage=event=>{if(socket!==ws||symbol!==key||picked)return;try{
   const v=JSON.parse(event.data);lastFrameAt=Date.now();
   if(v.method==='subscribe'){if(v.success===false){ws.close();return}if(v.success===true)socketUp=true;schedule();return}
   if(v.channel!=='ohlc'||v.type!=='update')return;
   for(const a of v.data||[])if(a.symbol===s){
    const t=Date.parse(a.interval_begin),now=Date.now();const q=candle(t,a.open,a.high,a.low,a.close);
    if(q&&t<=now+2000&&now-t<120000){marks=[...marks.filter(m=>m.t!==q.t),{...q,v:n(a.volume)&&a.volume>=0?a.volume:0}].sort((l,r)=>l.t-r.t).slice(-144);streamAt=now;socketUp=true;delay=1000}
   }schedule()
  }catch{}};
  ws.onerror=()=>ws.close();ws.onclose=()=>{if(socket!==ws)return;socket=null;socketUp=false;streamAt=0;schedule();
   if(shown()&&!picked){clearTimeout(retryTimer);retryTimer=setTimeout(()=>{retryTimer=0;connect()},delay);delay=Math.min(30000,delay*2)}
  };
 }catch{}
}
function candle(t,o,h,l,c){return [t,o,h,l,c].every(n)&&l>0&&l<=Math.min(o,c)&&h>=Math.max(o,c)?{t,o,h,l,c}:null}
async function load(reset=false){
 if(!shown())return;
 const r=picked,s=pair(symbol);if(!s)return;
 if(!r)loadStudy();
 const anchor=r?.type==='trade'?t0(r):ms(r?.at)||ms(r?.checkedAt);
 const age=anchor?Date.now()-anchor:0;
 const key=s+':'+(r?.id||'now');if(!reset&&pricePending?.key===key)return;
 if(!reset&&chartKey===key&&(!r&&(Date.now()-snapshot<16000||Date.now()-streamAt<35000)||r&&snapshot))return;
 if(reset||key!==chartKey){stop();marks=[];streamAt=snapshot=0}
 const gen=++token,started=Date.now();pricePending={key,gen};chartKey=key;frame=age<11.5*3600000?1:age<27*86400000?60:240;
 chartStatus='Loading market data';schedule();if(!r)connect();
 try{
  const u=new URL('https://api.kraken.com/0/public/OHLC');u.searchParams.set('pair',s.replace('/',''));u.searchParams.set('interval',String(frame));
  u.searchParams.set('since',String(Math.floor(((anchor||Date.now())-frame*60000*(r?80:140))/1000)));
  const resp=await fetch(u,{signal:AbortSignal.timeout(9000)}),d=await resp.json();if(gen!==token)return;
  const x=Object.entries(d.result||{}).filter(([k,v])=>k!=='last'&&Array.isArray(v));if(!resp.ok||d.error?.length||x.length!==1)throw Error();
  const rest=x[0][1].flatMap(v=>{const q=candle(+v[0]*1000,+v[1],+v[2],+v[3],+v[4]);return q&&n(+v[6])&&+v[6]>=0?[{...q,v:+v[6]}]:[]});
  marks=[...new Map((streamAt>=started?[...rest,...marks]:rest).map(x=>[x.t,x])).values()].sort((k,l)=>k.t-l.t);snapshot=Date.now();
  chartStatus='No exchange candles for this trade window.';
 }catch{if(gen!==token)return;chartStatus='Market price feed unavailable.'}
 finally{if(pricePending?.gen===gen)pricePending=null}
 schedule();
}
function accept(d){
 if(!Array.isArray(d?.trades)||!Array.isArray(d?.scans)||!Array.isArray(d?.trinity?.records))return false;
 j=d;robotAt=Date.now();
 if(picked){const newer=(picked.type==='trade'?trades():decisions()).find(x=>x.id===picked.id);if(newer)picked={...newer,type:picked.type}}
 syncFocus();
 if(shown()){render();schedule()}
 syncTape();
 return true;
}
window.addEventListener('gx-robot-data',event=>{accept(event.detail);});
async function refresh(force=false){
 if(!shown())return;
 refreshPractice(force);
 if(busy)return;
 if(!force&&j&&Date.now()-robotAt<18000){render();load();return}
 busy=true;
 try{
  const res=await fetch('/api/robot',{cache:'no-store',signal:AbortSignal.timeout(11000)}),d=await res.json();
  if(!res.ok||!accept(d))throw Error();
 }catch{get('gxc-health').textContent=j?'Refresh failed':'Robot ledger unavailable';get('gxc-checked').textContent=j?'Showing last received journal.':'No robot records received.'}
 finally{busy=false}
 load(force);
}
showStudy(0);
get('gxc-study-auto').onclick=()=>showStudy(0);
for(const btn of host.querySelectorAll('[data-study]'))btn.onclick=()=>showStudy(layers.indexOf(btn.dataset.study));
get('gxc-check-more').onclick=()=>{showAllChecks=!showAllChecks;render()};

get('gxc-practice-chart').onclick=()=>select('BTCUSD',null);
get('gxc-go-live').onclick=()=>select(symbol,null);
get('gxc-refresh').onclick=()=>refresh(true);
get('gxc-full-chart').onclick=()=>window.dispatchEvent(new CustomEvent('gracex:cockpit-chart-request',{detail:{symbol}}));
get('gxc-follow').onclick=()=>{
 if(follow){mode(false);reason();return}
 mode(true);if(picked)select(symbol,null,false);
 syncFocus();render();showActivity(tape[0],false);
};
for(const v of host.querySelectorAll('[data-step]'))v.onclick=()=>{
 clearTimeout(followTimer);setStage(v.dataset.step);reason();window.dispatchEvent(new CustomEvent('gracex:cockpit-pulse',{detail:{kind:v.dataset.step}}));
};
for(const a of host.querySelectorAll('.gxm-audit'))a.addEventListener('toggle',()=>{if(a.open&&j)render()});
for(const v of host.querySelectorAll('[data-feed]'))v.onclick=()=>{feed=v.dataset.feed;for(const b of host.querySelectorAll('[data-feed]'))b.setAttribute('aria-pressed',String(b===v));render()};
new MutationObserver(()=>{if(shown()){if(j){refresh();load()}else setTimeout(()=>refresh(),3500);schedule()}else{stop()}}).observe(page,{attributes:true,attributeFilter:['hidden']});
document.addEventListener('visibilitychange',()=>{if(shown()){refresh();schedule()}else{stop()}});
new ResizeObserver(()=>{schedule();if(j){const a=trades().filter(r=>r.status==='CLOSED'&&ms(r.closedAt)&&day(ms(r.closedAt))===day(Date.now())&&n(pnl(r))).sort((l,r)=>ms(l.closedAt)-ms(r.closedAt));equity(a)}}).observe(host);
setInterval(()=>refresh(),20000);
setInterval(()=>{if(!shown()||picked)return;if(socket&&lastFrameAt&&Date.now()-lastFrameAt>20000)socket.close();else if(!socket&&!retryTimer)connect();if(!streamAt||Date.now()-streamAt>35000)load();schedule()},5000);
setTimeout(()=>refresh(),3500);
})();
