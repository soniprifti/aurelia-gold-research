const el=id=>document.getElementById(id), C=el('chart'), ctx=C.getContext('2d');
const data=new Map(), won='#71e8c4', lost='#ff9c94', violet='#d3acff';
const market=el('market-status'), paper=el('paper-status'), fmt=n=>Number.isFinite(n)?n.toLocaleString('en-GB',{maximumFractionDigits:2,minimumFractionDigits:2}):'—';
const hms=t=>new Date(t).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'Europe/London'});
const hm=t=>new Date(t).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',timeZone:'Europe/London'});
const node=(tag,t,k)=>{const x=document.createElement(tag);x.textContent=t||'';if(k)x.className=k;return x};
let rows=[], socket, retry, reconnect=1000, marketAt=0, snapshotAt=0, pending=0, busy=false, ended=false, seedBusy=false;
const add=b=>{if([b.t,b.o,b.h,b.l,b.c].every(Number.isFinite)&&b.l>0&&b.l<=Math.min(b.o,b.c)&&b.h>=Math.max(b.o,b.c))data.set(b.t,b)};
function drawSoon(){if(!pending)pending=requestAnimationFrame(()=>{pending=0;draw()})}
function draw(){
 const w=C.clientWidth,h=C.clientHeight;if(!w||!h)return;
 const d=Math.min(2,window.devicePixelRatio||1);C.width=w*d;C.height=h*d;ctx.scale(d,d);
 const bars=[...data.values()].sort((a,b)=>a.t-b.t).slice(-62);
 if(!bars.length){ctx.fillStyle='#c0b4d0';ctx.font='13px system-ui';ctx.fillText('Waiting for verified market candles…',14,32);return}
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
 const cw=Math.max(1,Math.min(8,(right-l)/(hi-lo)*40000));
 for(const b of bars){const px=x(b.t+30000), color=b.c>=b.o?won:lost;ctx.fillStyle=ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(px,y(b.h));ctx.lineTo(px,y(b.l));ctx.stroke();ctx.fillRect(px-cw/2,Math.min(y(b.o),y(b.c)),cw,Math.max(1,Math.abs(y(b.o)-y(b.c))))}
 for(const p of points){const px=x(p.t),py=y(p.p);ctx.fillStyle=p.k==='win'||p.k==='long'?won:p.k==='loss'||p.k==='short'?lost:violet;ctx.strokeStyle='#15111f';ctx.lineWidth=1.5;
  ctx.beginPath();if(['long','short'].includes(p.k)){const d=p.k==='long'?-1:1;ctx.moveTo(px,py+6*d);ctx.lineTo(px-6,py-4*d);ctx.lineTo(px+6,py-4*d);ctx.closePath()}
  else if(p.k==='adapted'){ctx.moveTo(px,py-6);ctx.lineTo(px+6,py);ctx.lineTo(px,py+6);ctx.lineTo(px-6,py);ctx.closePath()}
  else ctx.arc(px,py,4,0,Math.PI*2);ctx.fill();ctx.stroke()}
 ctx.fillStyle='#c0b4d0';ctx.fillText(hm(lo),l,h-10);ctx.fillText(hm(hi),right-27,h-10);
 const last=bars.at(-1);el('price').textContent='$'+fmt(last.c);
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
function render(j){
 rows=Array.isArray(j.rows)?j.rows:[];
 ended=j.state==='ended'||j.state==='expired';
 const list=el('events'), counts=el('counts'), closed=rows.filter(r=>r.status==='closed'),open=rows.filter(r=>r.status==='open');
 const wins=closed.filter(r=>r.net>0).length,losses=closed.filter(r=>r.net<0).length;
 const status={starting:'Waiting for the first scan',running:'Training running',settling:'Scoring remaining trades',ended:'Training complete',expired:'Training did not start'};
 paper.textContent=(status[j.state]||'Training state unavailable')+' · '+rows.length+'/'+(j.plannedSlots||12)+' slots recorded · Checked '+hm(Date.now())+' UK';
 counts.replaceChildren(...[[open.length,'Open','accent'],[wins,'Wins','good'],[losses,'Losses','bad'],[rows.filter(r=>r.learned).length,'Adapted','accent']].map(([n,t,k])=>{const a=node('div');a.append(node('strong',String(n),k),node('span',t));return a}));
 const events=[];
 for(const r of rows){
  if(r.status==='skipped'){events.push([r.slot,'Slot skipped','',r.lesson,'']);continue}
  const name=r.direction>0?'Long':'Short';
  events.push([r.openedAt,name+' opened','$'+fmt(r.entry),r.learned?'Adapted · similar completed setups leaned '+(r.direction>0?'up':'down')+' ('+r.up+' up / '+r.down+' down).':r.status==='open'?'Waiting for the 30-minute result.':'Original direction rule.','accent']);
  if(r.status==='closed')events.push([r.slot+1800000,name+' scored', (r.net>0?'+':'')+(r.net*100).toFixed(2)+'%',r.lesson+' · exit $'+fmt(r.exit)+' · after costs',r.net<0?'bad':r.net>0?'good':'']);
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
 el('chart-meta').textContent=marketAt?'Last streamed update '+hms(marketAt)+' UK · Paper journal checks every 20 sec.':snapshotAt?'Price snapshot received '+hms(snapshotAt)+' UK · Not streaming.':'No fresh tick yet · Paper journal checks every 20 sec.';
},4000);
drawSoon();poll();seed();connect();
