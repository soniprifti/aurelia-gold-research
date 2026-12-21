(()=>{
const get=x=>document.getElementById(x), host=get('gx-cockpit'), page=get('home-page');if(!host||!page)return;
const el=(tag,txt='',cls='')=>{const a=document.createElement(tag);a.textContent=txt;if(cls)a.className=cls;return a};
const n=x=>typeof x==='number'&&Number.isFinite(x), ms=x=>n(x)?x:Date.parse(x||'')||0;
const px=x=>n(x)?x.toLocaleString('en-GB',{maximumFractionDigits:8}):'—';
const dollars=x=>n(x)?new Intl.NumberFormat('en-GB',{style:'currency',currency:'USD',signDisplay:'exceptZero'}).format(x):'—';
const stamp=t=>t?new Date(t).toLocaleString('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' UK':'Not recorded';
const day=t=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(t);
const pair=x=>typeof x==='string'&&/^[A-Z0-9]{2,14}USD$/.test(x)?x.slice(0,-3)+'/USD':null;
const pnl=r=>n(r?.pnlR)&&n(r?.paperRiskUsd)?r.pnlR*r.paperRiskUsd:null;
let j, picked=null, symbol='BTCUSD', feed='trades', step='scan', busy=false, token=0, socket, frame=1, marks=[], chartStatus='Loading market data', lastReady=0, robotAt=0, snapshot=0, streamAt=0, chartKey='', raf=0;
const shown=()=>!page.hidden&&!document.hidden;
const t0=r=>ms(r?.fillAt)||ms(r?.openedAt);
const trades=()=>j.trades.filter(x=>x.automatic===true&&x.strategy==='trinity'&&x.realOrders!==true).sort((a,b)=>t0(b)-t0(a));
const decisions=()=>[...j.trinity.records].sort((a,b)=>ms(b.checkedAt)-ms(a.checkedAt));
const recent=()=>j.scans.find(r=>r.symbol===symbol);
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
function reason(){
 if(!j)return;const r=picked, sig=r?.type==='trade'&&j.signals?.find(s=>s.id===r.id), last=recent();
 const values={
  scan:last?'Latest '+(pair(last.symbol)||last.symbol)+' check: '+last.detail+' · '+stamp(ms(last.checked_at)):'No saved market check in the current feed.',
  setup:r?.type==='setup'?(r.reason||'No reason recorded.'):sig?.reason||'Select a setup to see why the robot entered or skipped.',
  risk:r?.type==='trade'?'Recorded paper risk '+dollars(r.paperRiskUsd)+' · stop '+px(r.stop)+' · target '+px(r.target)+'.':r?.type==='setup'?'Proposed stop '+px(r.stop)+'; no paper risk or fill is inferred.':'No risk plan selected.',
  fill:r?.type==='trade'?'Paper entry '+px(r.entry)+' · '+stamp(t0(r)):r?.action==='skipped'?'No paper fill: this setup was skipped.':'Select a paper trade to see the actual recorded fill.',
  review:r?.type==='trade'&&r.closedAt?(r.exitReason||'Closed')+' · net '+dollars(pnl(r))+' after modeled costs.':'No closed paper result selected.'
 };
 get('gxc-reason').textContent=values[step];
}
function levels(){
 const r=picked,out=[];
 const line=(name,v)=>{if(n(v)){const a=el('div','','gxc-level');a.append(el('span',name),el('strong',px(v)));out.push(a)}};
 if(r){line(r.type==='trade'?'Recorded entry':'Candidate entry',r.entry);line('Stop',r.stop);line('Selected target',r.target);
  if(Array.isArray(r.exits))r.exits.forEach((v,i)=>line('Target '+(i+1),v));if(r.type==='trade')line('Recorded exit',r.exitPrice)}
 get('gxc-levels').replaceChildren(...(out.length?out:[el('p','Choose a trade or setup from the journal.','gxc-stamp')]));
 get('gxc-ladder-status').textContent=r?.type==='trade'?'Paper ledger':r?.type==='setup'?'Proposed only':'No trade selected';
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
 get('gxc-checked').textContent='Last ready check · '+stamp(ready);
 if(ready&&ready!==lastReady){const core=host.querySelector('.gxc-core');core.classList.remove('is-new');requestAnimationFrame(()=>core.classList.add('is-new'));lastReady=ready}
 const events=feed==='trades'?tr:decisions();
 get('gxc-scope').textContent=feed==='trades'?'Recorded automatic Trinity positions. Tap a row to see its levels.':'Latest recorded outcome per setup. A skip is not a paper fill.';
 get('gxc-events').replaceChildren(...(events.length?events.slice(0,9).map(r=>{
  const a=el('button','','gxc-event'), trade=feed==='trades', val=pnl(r);a.type='button';a.setAttribute('aria-current',String(r.id===picked?.id&&picked?.type===(trade?'trade':'setup')));
  a.append(el('strong',(pair(r.symbol)||r.symbol)+' · '+String(r.side||'').toUpperCase()),el('b',trade?(r.status==='CLOSED'?dollars(val):'Open'):r.action==='opened'?'Opened':'Skipped',trade&&n(val)?val<0?'gxc-down':'gxc-up':''),el('small',stamp(trade?t0(r):ms(r.checkedAt))+' · '+(trade?r.exitReason||r.status:r.reason||'No recorded reason')));
  a.onclick=()=>select(r.symbol,{...r,type:trade?'trade':'setup'});return a
 }):[el('p','No recorded rows in this view.','gxc-stamp')]));
 get('gxc-markets').replaceChildren(...j.scans.filter(r=>pair(r.symbol)).slice(0,30).map(r=>{
  const a=el('button',r.symbol.slice(0,-3));a.type='button';a.title=r.detail||'';a.dataset.state=r.state==='ready'?'ready':r.state==='waiting'?'waiting':'unavailable';a.setAttribute('aria-current',String(symbol===r.symbol));a.onclick=()=>select(r.symbol,null);return a
 }));
 equity(dollar);levels();reason();
}
function select(s,r){
 if(!pair(s))return;symbol=s;picked=r;step=r?.type==='trade'?'review':r?'setup':'scan';
 for(const b of host.querySelectorAll('[data-step]'))b.setAttribute('aria-pressed',String(b.dataset.step===step));
 get('gxc-symbol').textContent=pair(symbol);get('gxc-chart-kicker').textContent=r?.type==='trade'?'PAPER TRADE CHART':r?.type==='setup'?'SETUP CONTEXT':'MARKET CHART';
 render();load(true);
}
function schedule(){if(!raf)raf=requestAnimationFrame(()=>{raf=0;draw()})}
function draw(){
 const m=picked, anchor=m?.type==='trade'?t0(m):ms(m?.at)||ms(m?.checkedAt), end=ms(m?.closedAt)||anchor;
 let b=marks;
 if(anchor){const unit=frame*60000;b=b.filter(x=>x.t>=anchor-unit*36&&x.t<=Math.max(end,anchor+unit*24)+unit*5)}
 else b=b.slice(-76);
 plot(get('gxc-price'),(c,w,h)=>{
  const right=w-58,left=8,top=12,bottom=h-21;
  c.font='11px system-ui';c.fillStyle='#b5c0de';
  if(!b.length){c.fillText(chartStatus,10,30);return}
  const a=b[0].t,z=b.at(-1).t+frame*60000;
  const has=t=>t>=a&&t<z&&b.some(x=>t>=x.t&&t<x.t+frame*60000);
  const show=m?.type==='trade'&&has(anchor);const close=show&&has(end)&&n(m.exitPrice)&&m.closedAt;
  const lines=show?[[m.entry,'Entry','#9eb4ff'],[m.stop,'Stop','#ffa49c'],[m.target,'Target','#75f5cc']].filter(l=>n(l[0])):[];
  const floor=Math.min(...b.map(q=>q.l),...lines.map(q=>q[0]),...(close?[m.exitPrice]:[])),ceil=Math.max(...b.map(q=>q.h),...lines.map(q=>q[0]),...(close?[m.exitPrice]:[])),pad=Math.max((ceil-floor)*.1,ceil*.00004);
  const X=t=>left+(t-a)/(z-a)*(right-left),Y=p=>top+(ceil+pad-p)/(ceil-floor+pad*2)*(bottom-top);
  for(let i=0;i<5;i++){const y=top+(bottom-top)*i/4;c.strokeStyle='#9aa5ed24';c.beginPath();c.moveTo(left,y);c.lineTo(right,y);c.stroke();c.fillStyle='#aebad5';c.fillText(px(ceil+pad-(ceil-floor+2*pad)*i/4).slice(0,10),right+4,y+3)}
  const width=Math.max(1,Math.min(7,(right-left)*frame*60000/(z-a)*.56));
  for(const q of b){const x=X(q.t+frame*30000);c.fillStyle=c.strokeStyle=q.c>=q.o?'#75f5cc':'#ffa49c';c.beginPath();c.moveTo(x,Y(q.h));c.lineTo(x,Y(q.l));c.stroke();c.fillRect(x-width/2,Math.min(Y(q.o),Y(q.c)),width,Math.max(1,Math.abs(Y(q.o)-Y(q.c))))}
  for(const [p,label,col] of lines){c.strokeStyle=col;c.setLineDash([4,4]);c.beginPath();c.moveTo(X(anchor),Y(p));c.lineTo(close?X(end):right,Y(p));c.stroke();c.setLineDash([]);c.fillStyle=col;c.fillText(label,left+3,Y(p)-4)}
  if(m?.type==='setup'&&has(anchor)){c.strokeStyle='#9eb4ff';c.setLineDash([3,3]);c.beginPath();c.moveTo(X(anchor),top);c.lineTo(X(anchor),bottom);c.stroke();c.setLineDash([])}
  if(close){c.fillStyle=m.pnlR<0?'#ffa49c':'#75f5cc';c.beginPath();c.arc(X(end),Y(m.exitPrice),4,0,Math.PI*2);c.fill()}
  c.fillStyle='#9ca9c9';c.fillText(stamp(a).slice(-8),left,h-6);c.fillText(stamp(z).slice(-8),right-34,h-6);
 });
 get('gxc-price-state').textContent=streamAt&&Date.now()-streamAt<35000?'Live price':snapshot?(picked?'History · '+frame+'m':'Price snapshot'):'No verified price';
 get('gxc-chart-note').textContent=b.length?(picked?'Markers only where candles cover the record.':stamp(b.at(-1).t)+' · '+frame+'m market candles'):chartStatus;
}
function stop(){const s=socket;socket=null;s?.close();++token}
function candle(t,o,h,l,c){return [t,o,h,l,c].every(n)&&l>0&&l<=Math.min(o,c)&&h>=Math.max(o,c)?{t,o,h,l,c}:null}
async function load(reset=false){
 if(!shown())return;
 const r=picked,s=pair(symbol);if(!s)return;
 const anchor=r?.type==='trade'?t0(r):ms(r?.at)||ms(r?.checkedAt);
 const age=anchor?Date.now()-anchor:0;
 const key=s+':'+(r?.id||'now');if(!reset&&chartKey===key&&(!r&&(Date.now()-snapshot<55000||Date.now()-streamAt<35000)||r&&snapshot))return;
 if(reset||key!==chartKey){stop();marks=[];streamAt=snapshot=0}
 const gen=++token;chartKey=key;frame=age<11.5*3600000?1:age<27*86400000?60:240;
 chartStatus='Loading market data';schedule();
 try{
  const u=new URL('https://api.kraken.com/0/public/OHLC');u.searchParams.set('pair',s.replace('/',''));u.searchParams.set('interval',String(frame));
  u.searchParams.set('since',String(Math.floor(((anchor||Date.now())-frame*60000*80)/1000)));
  const resp=await fetch(u,{signal:AbortSignal.timeout(9000)}),d=await resp.json();if(gen!==token)return;
  const x=Object.entries(d.result||{}).filter(([k,v])=>k!=='last'&&Array.isArray(v));if(!resp.ok||d.error?.length||x.length!==1)throw Error();
  marks=x[0][1].map(v=>candle(+v[0]*1000,+v[1],+v[2],+v[3],+v[4])).filter(Boolean).sort((k,l)=>k.t-l.t);snapshot=Date.now();
  chartStatus='No exchange candles for this trade window.';
 }catch{if(gen!==token)return;chartStatus='Market price feed unavailable.'}
 schedule();
 if(!r&&shown()&&!socket&&gen===token){
  try{const ws=new WebSocket('wss://ws.kraken.com/v2');socket=ws;
   ws.onopen=()=>ws.send(JSON.stringify({method:'subscribe',params:{channel:'ohlc',symbol:[s],interval:1,snapshot:false}}));
   ws.onmessage=event=>{if(socket!==ws)return;try{const v=JSON.parse(event.data);if(v.channel!=='ohlc'||v.type!=='update')return;
    for(const a of v.data||[])if(a.symbol===s){const q=candle(Date.parse(a.interval_begin),a.open,a.high,a.low,a.close);if(q){marks=[...marks.filter(m=>m.t!==q.t),q].sort((l,r)=>l.t-r.t).slice(-100);streamAt=Date.now()}}schedule()
   }catch{}};
   ws.onerror=()=>ws.close();ws.onclose=()=>{if(socket===ws){socket=null;streamAt=0;schedule()}};
  }catch{}
 }
}
function accept(d){
 if(!Array.isArray(d?.trades)||!Array.isArray(d?.scans)||!Array.isArray(d?.trinity?.records))return false;
 j=d;robotAt=Date.now();
 if(picked){const newer=(picked.type==='trade'?trades():decisions()).find(x=>x.id===picked.id);if(newer)picked={...newer,type:picked.type}}
 if(shown())render();
 return true;
}
window.addEventListener('gx-robot-data',event=>{accept(event.detail);});
async function refresh(force=false){
 if(!shown()||busy)return;
 if(!force&&j&&Date.now()-robotAt<60000){render();load();return}
 busy=true;
 try{
  const res=await fetch('/api/robot',{cache:'no-store',signal:AbortSignal.timeout(11000)}),d=await res.json();
  if(!res.ok||!accept(d))throw Error();
 }catch{get('gxc-health').textContent=j?'Refresh failed':'Robot ledger unavailable';get('gxc-checked').textContent=j?'Showing last received journal.':'No robot records received.'}
 finally{busy=false}
 load(force);
}
get('gxc-refresh').onclick=()=>refresh(true);get('gxc-all-signals').onclick=()=>get('signals-open')?.click();
get('gxc-full-chart').onclick=()=>window.dispatchEvent(new CustomEvent('gracex:cockpit-chart-request',{detail:{symbol}}));
for(const v of host.querySelectorAll('[data-step]'))v.onclick=()=>{step=v.dataset.step;for(const b of host.querySelectorAll('[data-step]'))b.setAttribute('aria-pressed',String(b===v));reason()};
for(const v of host.querySelectorAll('[data-feed]'))v.onclick=()=>{feed=v.dataset.feed;for(const b of host.querySelectorAll('[data-feed]'))b.setAttribute('aria-pressed',String(b===v));render()};
new MutationObserver(()=>{if(shown()){if(j){render();load()}else setTimeout(()=>refresh(),3500);schedule()}else stop()}).observe(page,{attributes:true,attributeFilter:['hidden']});
document.addEventListener('visibilitychange',()=>{if(shown()){refresh();schedule()}else stop()});
new ResizeObserver(()=>{schedule();if(j){const a=trades().filter(r=>r.status==='CLOSED'&&ms(r.closedAt)&&day(ms(r.closedAt))===day(Date.now())&&n(pnl(r))).sort((l,r)=>ms(l.closedAt)-ms(r.closedAt));equity(a)}}).observe(host);
setInterval(()=>refresh(),45000);
setTimeout(()=>refresh(),3500);
})();
