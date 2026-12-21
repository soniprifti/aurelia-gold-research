const el=id=>document.getElementById(id), C=el('chart'), ctx=C.getContext('2d');
const data=new Map(), won='#71e8c4', lost='#ff9c94', violet='#d3acff';
const market=el('market-status'), paper=el('paper-status'), fmt=n=>Number.isFinite(n)?n.toLocaleString('en-GB',{maximumFractionDigits:2,minimumFractionDigits:2}):'—';
const hms=t=>new Date(t).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'Europe/London'});
const hm=t=>new Date(t).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',timeZone:'Europe/London'});
const node=(tag,t,k)=>{const x=document.createElement(tag);x.textContent=t||'';if(k)x.className=k;return x};
let rows=[], socket, retry, reconnect=1000, marketAt=0, snapshotAt=0, pending=0, busy=false, ended=false, seedBusy=false;
let lastCheck=0, roundTrip=.0025, audio=null, soundOn=false, eventState;
let positionMarks=[], exampleSize=1000, lastLedger, checkedAt=0;
const sizeField=el('position-size');
try{const n=Number(localStorage.getItem('gx-live-paper-example-usd'));if(n>=1&&n<=1000000){exampleSize=n;sizeField.value=String(n)}}catch{}
const usd=(value,signedValue=false)=> (value<0?'−':signedValue&&value>0?'+':'')+'$'+fmt(Math.abs(value));
const breakdown=r=>usd(exampleSize)+' notional · '+(exampleSize/r.entry).toFixed(6)+' BTC at 1×';
function sizeSummary(){
 el('size-summary').textContent='1× example · Modeled round-trip cost: '+usd(exampleSize*roundTrip)+' ('+(roundTrip*100).toFixed(2)+'%) per trade';
}
function applySize(){
 const n=Number(sizeField.value);
 if(!Number.isFinite(n)||n<1||n>1000000){sizeField.setCustomValidity('Choose an example size from $1 to $1,000,000.');return;}
 sizeField.setCustomValidity('');exampleSize=n;
 try{localStorage.setItem('gx-live-paper-example-usd',String(n))}catch{}
 sizeSummary();if(lastLedger)render(lastLedger,false);else drawSoon();
}
sizeField.addEventListener('input',applySize);
sizeField.addEventListener('change',()=>{if(!sizeField.checkValidity()){sizeField.value=String(exampleSize);sizeField.setCustomValidity('')}});
sizeSummary();
const signed=n=>(n>0?'+':'')+(100*n).toFixed(2)+'%';
function markOpen(last){
 const now=Date.now(), live=Boolean(marketAt&&now-marketAt<25000), snapshot=Boolean(snapshotAt&&now-snapshotAt<30000);
 const label=live?'Live estimate':snapshot?'Snapshot estimate':'Waiting for a price';
 if(el('mark-status').textContent!==label)el('mark-status').textContent=label;
 for(const [r,n,percent] of positionMarks){
  const pnl=last&&Number.isFinite(last.c)&&(live||snapshot)?(last.c/r.entry-1)*r.direction-roundTrip:null;
  const value=pnl===null?'—':usd(pnl*exampleSize,true);
  if(n.textContent!==value)n.textContent=value;
  n.className=pnl===null?'':pnl<0?'mark-down':'mark-up';
  const p=pnl===null?'':signed(pnl);if(percent.textContent!==p)percent.textContent=p;
 }
}
function showPositions(open){
 const h=el('positions-list');positionMarks=[];
 const heading=node('div','','position pos-head');heading.append(node('span','Side'),node('span','Paper entry'),node('span','Open P/L'));
 h.replaceChildren(heading);
 for(const r of open.slice().reverse()){
  const pos=node('div','','position'),value=node('strong','—'),percent=node('small','','percent'),mark=node('span','','money-return');mark.append(value,percent);
  pos.append(node('strong',r.direction>0?'LONG':'SHORT',r.direction>0?'good':'bad'),node('span','$'+fmt(r.entry)),mark,
   node('span','Opened '+hm(r.openedAt)+' UK · Score at '+hm(r.slot+1800000)+' UK'+(r.learned?' · Adapted':'')+' · '+breakdown(r)+' · '+usd(roundTrip*exampleSize)+' modeled cost','detail'));
  h.append(pos);positionMarks.push([r,value,percent]);
 }
 if(!open.length)h.append(node('p','No open practice positions.','empty'));
}
function ping(kind){
 if(!soundOn||audio?.state!=='running'||document.hidden)return;
 const start=audio.currentTime, frequencies=kind==='entry'?[480,680]:kind==='win'?[620,830]:[480,320];
 frequencies.forEach((f,i)=>{
  const o=audio.createOscillator(),g=audio.createGain(),at=start+i*.12;
  o.frequency.value=f;o.type='sine';g.gain.setValueAtTime(0,at);g.gain.linearRampToValueAtTime(.055,at+.02);
  g.gain.exponentialRampToValueAtTime(.001,at+.14);o.connect(g);g.connect(audio.destination);o.start(at);o.stop(at+.15);
 });
}
el('sound').onclick=async()=>{
 try{
  if(!soundOn){const A=window.AudioContext||window.webkitAudioContext;if(!A)throw Error();audio??=new A();await audio.resume();soundOn=audio.state==='running'}
  else soundOn=false;
  el('sound').textContent=soundOn?'Sound on':'Sound off';
  el('sound').setAttribute('aria-pressed',String(soundOn));
  if(soundOn)ping('entry');
 }catch{el('sound').textContent='Sound unavailable';}
};
function hearChanges(records){
 const next=new Map(records.map(r=>[r.slot,r.status]));
 if(eventState){
  const entered=records.some(r=>r.status==='open'&&!eventState.has(r.slot));
  const result=records.filter(r=>r.status==='closed'&&eventState.get(r.slot)!=='closed');
  if(result.length)ping(result.some(r=>r.net<0)?'loss':result.some(r=>r.net>0)?'win':'entry');
  else if(entered)ping('entry');
 }
 eventState=next;
}
const add=b=>{if([b.t,b.o,b.h,b.l,b.c].every(Number.isFinite)&&b.l>0&&b.l<=Math.min(b.o,b.c)&&b.h>=Math.max(b.o,b.c))data.set(b.t,b)};
function drawSoon(){if(!pending)pending=requestAnimationFrame(()=>{pending=0;draw()})}
function draw(){
 const w=C.clientWidth,h=C.clientHeight;if(!w||!h)return;
 const d=Math.min(2,window.devicePixelRatio||1);C.width=w*d;C.height=h*d;ctx.scale(d,d);
 const bars=[...data.values()].sort((a,b)=>a.t-b.t).slice(-62);
 if(!bars.length){markOpen(null);ctx.fillStyle='#c0b4d0';ctx.font='13px system-ui';ctx.fillText('Waiting for verified market candles…',14,32);return}
 const lo=bars[0].t,hi=bars.at(-1).t+60000,l=12,right=w-64,top=18,bot=h-26;
 const points=rows.flatMap(r=>{
  if(r.status==='skipped')return [];
  const p=[{t:r.openedAt,p:r.entry,k:r.learned?'adapted':r.direction>0?'long':'short'}];
  if(r.status==='closed')p.push({t:r.slot+1800000,p:r.exit,k:r.net<0?'loss':r.net>0?'win':'flat'});
  return p;
 }).filter(p=>p.t>=lo&&p.t<hi&&Number.isFinite(p.p));
 const low=Math.min(...bars.map(b=>b.l),...points.map(p=>p.p)), high=Math.max(...bars.map(b=>b.h),...points.map(p=>p.p)), pad=Math.max(4,(high-low)*.09);
 const x=t=>l+(t-lo)/(hi-lo)*(right-l),y=p=>top+(high+pad-p)/(high-low+pad*2)*(bot-top);
 ctx.font='10px system-ui';ctx.textBaseline='middle';
 for(let i=0;i<5;i++){const cy=top+i*(bot-top)/4;ctx.strokeStyle='#8e7aa231';ctx.beginPath();ctx.moveTo(l,cy);ctx.lineTo(right+3,cy);ctx.stroke();ctx.fillStyle='#c0b4d0';ctx.fillText(fmt(high+pad-i*(high-low+2*pad)/4),right+7,cy)}
 if(lastCheck>=lo&&lastCheck<hi){
  const sx=x(lastCheck);ctx.strokeStyle='#c68df1a0';ctx.setLineDash([2,4]);
  ctx.beginPath();ctx.moveTo(sx,top);ctx.lineTo(sx,bot);ctx.stroke();ctx.setLineDash([]);
  ctx.fillStyle=violet;ctx.fillText('SCAN',Math.max(l,Math.min(right-28,sx+3)),top+8);
 }
 for(const r of rows)if(r.status==='open'&&Number.isFinite(r.entry)){
  const py=y(r.entry);if(py>=top&&py<=bot){ctx.strokeStyle=r.direction>0?'#71e8c477':'#ff9c9477';ctx.setLineDash([5,4]);ctx.beginPath();ctx.moveTo(Math.max(l,x(r.openedAt)),py);ctx.lineTo(right,py);ctx.stroke();ctx.setLineDash([])}
 }
 const cw=Math.max(1,Math.min(8,(right-l)/(hi-lo)*40000));
 for(const b of bars){const px=x(b.t+30000), color=b.c>=b.o?won:lost;ctx.fillStyle=ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(px,y(b.h));ctx.lineTo(px,y(b.l));ctx.stroke();ctx.fillRect(px-cw/2,Math.min(y(b.o),y(b.c)),cw,Math.max(1,Math.abs(y(b.o)-y(b.c))))}
 for(const p of points){const px=x(p.t),py=y(p.p);ctx.fillStyle=p.k==='win'||p.k==='long'?won:p.k==='loss'||p.k==='short'?lost:violet;ctx.strokeStyle='#15111f';ctx.lineWidth=1.5;
  ctx.beginPath();if(['long','short'].includes(p.k)){const d=p.k==='long'?-1:1;ctx.moveTo(px,py+6*d);ctx.lineTo(px-6,py-4*d);ctx.lineTo(px+6,py-4*d);ctx.closePath()}
  else if(p.k==='adapted'){ctx.moveTo(px,py-6);ctx.lineTo(px+6,py);ctx.lineTo(px,py+6);ctx.lineTo(px-6,py);ctx.closePath()}
  else ctx.arc(px,py,4,0,Math.PI*2);ctx.fill();ctx.stroke()}
 ctx.fillStyle='#c0b4d0';ctx.fillText(hm(lo),l,h-10);ctx.fillText(hm(hi),right-27,h-10);
 const last=bars.at(-1);el('price').textContent='$'+fmt(last.c);markOpen(last);
}
async function seed(){
 if(seedBusy)return;seedBusy=true;const started=Date.now();
 try{
  const u='https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1&since='+Math.floor(Date.now()/1000-4000);
  const r=await fetch(u,{signal:AbortSignal.timeout(8000)}),p=await r.json();
  if(!r.ok||p.error?.length||!Array.isArray(p.result?.XXBTZUSD))return;
  for(const v of p.result.XXBTZUSD.slice(-70)){const t=Number(v[0])*1000;if(!data.has(t)||marketAt<started&&started-marketAt>15000)add({t,o:+v[1],h:+v[2],l:+v[3],c:+v[4]})}
  snapshotAt=Date.now();
  if(snapshotAt-marketAt>15000)market.textContent='Price snapshot';
  drawSoon();
 }catch{}finally{seedBusy=false}
}
function connect(){
 if(document.hidden||socket)return;
 market.textContent='Connecting';let s;
 try{s=new WebSocket('wss://ws.kraken.com/v2')}catch{market.textContent='Market stream unavailable';return}
 socket=s;
 s.onopen=()=>s.send(JSON.stringify({method:'subscribe',params:{channel:'ohlc',symbol:['BTC/USD'],interval:1,snapshot:true}}));
 s.onmessage=m=>{
  let j;try{j=JSON.parse(m.data)}catch{return}
  if(j.channel!=='ohlc'||!Array.isArray(j.data))return;
  for(const q of j.data)if(q.symbol==='BTC/USD')add({t:Date.parse(q.interval_begin),o:q.open,h:q.high,l:q.low,c:q.close});
  if(data.size>100){const keys=[...data.keys()].sort((a,b)=>a-b);for(const k of keys.slice(0,-80))data.delete(k)}
  if(j.type==='update'){
   marketAt=Date.now();reconnect=1000;
   if(market.textContent!=='Live market')market.textContent='Live market';
  }
  drawSoon();
 };
 s.onerror=()=>s.close();
 s.onclose=()=>{if(socket!==s)return;socket=null;market.textContent=snapshotAt?'Price snapshot · reconnecting':'Market disconnected';clearTimeout(retry);if(!document.hidden){retry=setTimeout(connect,reconnect);reconnect=Math.min(30000,reconnect*2)}};
}
function render(j,fresh=true){
 lastLedger=j;if(fresh)checkedAt=Date.now();
 rows=Array.isArray(j.rows)?j.rows:[];
 lastCheck=Number.isFinite(j.lastCheck)?j.lastCheck:0;
 roundTrip=Number.isFinite(j.roundTripCost)?j.roundTripCost:.0025;
 if(fresh)hearChanges(rows);
 sizeSummary();
 ended=j.state==='ended'||j.state==='expired';
 const list=el('events'), counts=el('counts'), closed=rows.filter(r=>r.status==='closed'),open=rows.filter(r=>r.status==='open');
 showPositions(open);
 const wins=closed.filter(r=>r.net>0).length,losses=closed.filter(r=>r.net<0).length;
 const status={starting:'Waiting for the first scan',running:'Training running',settling:'Scoring remaining trades',ended:'Training complete',expired:'Training did not start'};
 paper.textContent=(status[j.state]||'Training state unavailable')+' · '+rows.length+'/'+(j.plannedSlots||12)+' slots recorded · Checked '+hm(checkedAt)+' UK';
 const row=rows.find(r=>r.slot===lastCheck);
 const scanType=row?.status==='skipped'?'Skipped: '+row.lesson:row?'Paper '+(row.direction>0?'long':'short')+(row.learned?' · adapted from similar outcomes':' · original direction rule'):'Scoring check; no scheduled entry recorded';
 el('scan').textContent=lastCheck?'Last scan slot '+hm(lastCheck)+' UK · '+scanType+(j.state==='running'?' · Next slot '+hm(lastCheck+300000)+' UK':''):'Waiting for the first reported scan.';
 counts.replaceChildren(...[[open.length,'Open','accent'],[wins,'Scored wins','good'],[losses,'Scored losses','bad'],[rows.filter(r=>r.learned).length,'Adapted','accent']].map(([n,t,k])=>{const a=node('div');a.append(node('strong',String(n),k),node('span',t));return a}));
 const events=[];
 for(const r of rows){
  if(r.status==='skipped'){events.push([r.slot,'Slot skipped','',r.lesson,'']);continue}
  const name=r.direction>0?'Long':'Short';
  events.push([r.openedAt,name+' opened','$'+fmt(r.entry),r.learned?'Adapted · similar completed setups leaned '+(r.direction>0?'up':'down')+' ('+r.up+' up / '+r.down+' down).':r.status==='open'?'Waiting for the 30-minute result.':'Original direction rule.','accent']);
  if(r.status==='closed')events.push([r.slot+1800000,name+' scored', usd(r.net*exampleSize,true)+' · '+signed(r.net),r.lesson+' · exit $'+fmt(r.exit)+' · '+breakdown(r)+' · Gross '+usd(r.gross*exampleSize,true)+' − '+usd(roundTrip*exampleSize)+' modeled costs',r.net<0?'bad':r.net>0?'good':'']);
 }
 list.replaceChildren(...events.sort((a,b)=>b[0]-a[0]).map(([t,n,p,d,k])=>{const a=node('li');a.append(node('time',hm(t)),node('strong',n),node('b',p,k),node('span',d,'detail'));return a}));
 if(!events.length)list.append(node('p','No actions recorded yet.'));
 drawSoon();
}
async function poll(){
 if(busy||document.hidden)return;busy=true;
 try{
  const r=await fetch('/api/robot/practice-five',{cache:'no-store',signal:AbortSignal.timeout(8000)}),j=await r.json();
  if(!r.ok||!Array.isArray(j.rows)||j.realOrders!==false)throw Error();
  render(j);
 }catch{paper.textContent=(rows.length?'Reconnect needed · showing last verified actions':'Practice ledger unavailable')+'.';}
 finally{busy=false}
}
el('refresh').onclick=()=>{poll();seed();if(!socket)connect()};
new ResizeObserver(drawSoon).observe(C);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){clearTimeout(retry);const s=socket;socket=null;s?.close();marketAt=0}
 else{poll();seed();connect()}
});
setInterval(()=>{if(!ended&&!document.hidden)poll()},20000);
setInterval(()=>{if(!document.hidden&&Date.now()-marketAt>15000)seed()},15000);
setInterval(()=>{
 if(document.hidden)return;
 if(marketAt&&Date.now()-marketAt>25000)market.textContent='Waiting for next market trade';
 drawSoon();
 el('chart-meta').textContent=marketAt?'Last streamed update '+hms(marketAt)+' UK · Paper journal checks every 20 sec.':snapshotAt?'Price snapshot received '+hms(snapshotAt)+' UK · Not streaming.':'No fresh tick yet · Paper journal checks every 20 sec.';
},4000);
drawSoon();poll();seed();connect();
