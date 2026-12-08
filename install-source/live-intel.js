// GraceX Intelligence on Home: replays the shared robot's latest real scan on its real candles.
(()=>{
 const NS='http://www.w3.org/2000/svg';
 const W=334,H=150,TOP=10,BOT=140;
 const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const h=(tag,attrs={},text)=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);if(text!=null)n.textContent=text;return n;};
 const s=(tag,attrs={},text)=>{const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!=null)n.textContent=text;return n;};
 const pretty=sym=>{const m=String(sym||'').match(/^([A-Z0-9]+?)(USD|EUR|GBP|JPY|CHF|CAD|AUD|NZD|USDT)$/);return m?m[1]+'/'+m[2]:/^[A-Z]{6}$/.test(sym)?sym.slice(0,3)+'/'+sym.slice(3):String(sym||'');};
 const ago=t=>{const s=Math.max(0,Math.round((Date.now()-t)/1000));return s<60?s+'s':s<3600?Math.round(s/60)+'m':Math.round(s/3600)+'h';};
 const STEPS=['Data','Timeframes','Spread','Decision'];
 const THINK=['Reading live candles','Checking the timeframes','Checking the spread for a safe stop'];
 let root,parts,data=null,key='',timer=0;

 function build(){
  root=h('section',{id:'gx-intel',class:'gx-intel','aria-labelledby':'gx-intel-title'});
  const top=h('div',{class:'gx-intel-top'});
  const orb=h('div',{class:'gx-orb','aria-hidden':'true'});orb.append(h('i',{class:'gx-orb-halo'}),h('i',{class:'gx-orb-ring'}),h('i',{class:'gx-orb-core'}));
  const info=h('div',{class:'gx-intel-info'});
  const head=h('div',{class:'gx-intel-head'});
  head.append(h('h2',{id:'gx-intel-title'},'GraceX Intelligence'),h('span',{class:'gx-intel-market'},''));
  const thought=h('p',{class:'gx-intel-thought','aria-live':'polite'},'Waiting for the shared feed.');
  const steps=h('div',{class:'gx-intel-steps','aria-label':'Analysis steps'});
  STEPS.forEach(l=>{const d=h('div');d.append(h('span'),h('small',{},l));steps.append(d);});
  info.append(head,thought,steps);top.append(orb,info);
  const box=h('div',{class:'gx-intel-chart'});
  const svg=s('svg',{viewBox:`0 0 ${W} ${H}`,preserveAspectRatio:'none',role:'img','aria-label':'GraceX replaying its latest scan on live candles'});
  const defs=s('defs');const g=s('linearGradient',{id:'gx-intel-beam',x1:0,x2:1});g.append(s('stop',{offset:0,'stop-color':'#e2b9fa','stop-opacity':0}),s('stop',{offset:1,'stop-color':'#e2b9fa','stop-opacity':.22}));defs.append(g);
  const layer=s('g'),beam=s('g',{class:'gx-intel-beam'}),bot=s('g',{class:'gx-intel-bot'});
  beam.append(s('rect',{x:-34,y:0,width:34,height:H,fill:'url(#gx-intel-beam)'}),s('line',{x1:0,x2:0,y1:0,y2:H,class:'gx-beam-line'}));
  bot.append(s('circle',{r:11,class:'gx-intel-ping'}),s('circle',{r:6,class:'gx-bot-core','stroke-width':1.5}),s('path',{d:'M-2.2-2.2l4.4 4.4M2.2-2.2l-4.4 4.4',class:'gx-bot-x','stroke-width':1.4,'stroke-linecap':'round'}));
  svg.append(defs,layer,beam,bot);
  const verdict=h('p',{class:'gx-intel-verdict',hidden:''});
  box.append(svg,verdict);
  const sigHead=h('div',{class:'gx-intel-sub'});sigHead.append(h('h3',{},'Latest signals'),h('small',{},'Ring = timeframes that agree'));
  const grid=h('div',{class:'gx-intel-grid'});
  const feedHead=h('div',{class:'gx-intel-sub'});const last=h('small',{class:'gx-intel-last'},'');feedHead.append(h('h3',{},'Live feed'),last);
  const feed=h('ul',{class:'gx-intel-feed'});
  root.append(top,box,sigHead,grid,feedHead,feed);
  parts={market:head.lastChild,thought,steps:[...steps.children],svg,layer,beam,bot,verdict,grid,feed,last,sigHead};
  return root;
 }

 function setStep(i){parts.steps.forEach((d,k)=>{d.dataset.state=k<i?'done':k===i?'now':'';});}
 function ema(xs,k){let e=xs[0];return xs.map(x=>(e+=k*(x-e)));}

 function play(){
  clearInterval(timer);
  const p=data.preview;const c=(p&&Array.isArray(p.candles)?p.candles:[]).filter(k=>[k.open,k.high,k.low,k.close].every(Number.isFinite)).slice(-30);
  parts.layer.replaceChildren();parts.verdict.hidden=true;
  if(c.length<5){parts.thought.textContent='Waiting for the next scan.';setStep(0);return;}
  parts.market.textContent=pretty(p.symbol)+(p.interval?' · '+p.interval:'');
  const hi=Math.max(...c.map(k=>k.high)),lo=Math.min(...c.map(k=>k.low)),span=hi-lo||1;
  const y=v=>TOP+(hi-v)/span*(BOT-TOP),step=(W-24)/c.length,x=i=>6+i*step;
  const fast=ema(c.map(k=>k.close),.4),slow=ema(c.map(k=>k.close),.15);
  const nodes=c.map((k,i)=>{
   const up=k.close>=k.open,g=s('g',{class:'gx-intel-candle '+(up?'gx-up':'gx-down')});
   const cx=x(i)+step*.3;
   g.append(s('line',{x1:cx,x2:cx,y1:y(k.high),y2:y(k.low),'stroke-width':1.2}),
    s('rect',{x:x(i),y:Math.min(y(k.open),y(k.close)),width:Math.max(2,step*.6),height:Math.max(1.5,Math.abs(y(k.open)-y(k.close))),rx:1.2}));
   return {g,cx,cy:y(k.close),bull:fast[i]>=slow[i],i};
  });
  const ribbon=s('g',{class:'gx-intel-ribbon'});parts.layer.append(ribbon);
  const flips=s('g');
  const draw=n=>{
   const a=nodes[n-1],b=nodes[n];
   if(b){
    parts.layer.insertBefore(b.g,flips.parentNode?flips:null);
    if(a){ribbon.append(s('polygon',{points:`${a.cx},${y(fast[n-1])} ${b.cx},${y(fast[n])} ${b.cx},${y(slow[n])} ${a.cx},${y(slow[n-1])}`,class:b.bull?'gx-rib-bull':'gx-rib-bear'}));
     if(n>3&&a.bull!==b.bull){const bull=b.bull,ty=bull?Math.min(BOT-2,y(c[n].low)+16):Math.max(12,y(c[n].high)-8);
      const t=s('g',{class:'gx-intel-pop'});t.append(s('rect',{x:b.cx-15,y:ty-10,width:30,height:14,rx:4,fill:bull?'#6c5ce7':'#d9435e'}),s('text',{x:b.cx,y:ty,'text-anchor':'middle','font-size':9,'font-weight':700,fill:'#fff'},bull?'Bull':'Bear'));flips.append(t);}}
    parts.beam.style.transform=`translateX(${b.cx}px)`;parts.bot.style.transform=`translate(${b.cx}px,${b.cy}px)`;
   }
  };
  parts.layer.append(flips);
  const total=nodes.length,scan=(data.scans||[]).find(r=>r.symbol===p.symbol&&r.state==='ready'),side=scan&&(scan.side==='long'||scan.side==='short')?scan.side:null;
  const finish=()=>{
   setStep(3);parts.beam.style.opacity=0;
   parts.thought.textContent=p.reason||'Scan complete.';
   parts.verdict.textContent=side?(side==='long'?'LONG':'SHORT')+' setup found':'No setup · keeps watching';
   parts.verdict.dataset.side=side||'none';parts.verdict.hidden=false;
  };
  parts.beam.style.opacity=1;
  if(reduce){for(let n=0;n<total;n++)draw(n);finish();return;}
  let n=0;setStep(0);parts.thought.textContent=pretty(p.symbol)+': '+THINK[0];
  timer=setInterval(()=>{
   draw(n++);const st=Math.min(2,Math.floor(n/total*3));setStep(st);parts.thought.textContent=pretty(p.symbol)+': '+THINK[st];
   if(n>=total){clearInterval(timer);finish();}
  },380);
 }

 function ring(checks){
  const svg=s('svg',{viewBox:'0 0 46 46',width:46,height:46,class:'gx-ring'}),g=s('g',{transform:'rotate(-90 23 23)'});
  const C=2*Math.PI*18,n=Math.max(1,checks.length),seg=C/n;
  checks.forEach((k,i)=>g.append(s('circle',{cx:23,cy:23,r:18,fill:'none','stroke-width':5,class:k.aligned?'gx-ring-on':'gx-ring-off','stroke-dasharray':`${seg-3} ${C-seg+3}`,'stroke-dashoffset':-i*seg})));
  const agree=checks.filter(k=>k.aligned).length;
  svg.append(g,s('text',{x:23,y:27,'text-anchor':'middle','font-size':12,'font-weight':700,class:'gx-ring-txt'},agree+'/'+checks.length));
  svg.setAttribute('role','img');svg.setAttribute('aria-label',agree+' of '+checks.length+' timeframes agree: '+checks.map(k=>k.interval+(k.aligned?' yes':' no')).join(', '));
  return svg;
 }

 function lists(){
  const sigs=(data.signals||[]).filter(r=>Array.isArray(r.checks)&&r.checks.length).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)).slice(0,4);
  parts.sigHead.hidden=parts.grid.hidden=!sigs.length;
  parts.grid.replaceChildren(...sigs.map(r=>{
   const b=h('button',{type:'button',class:'gx-intel-tile'});const t=h('div');
   t.append(h('strong',{},(r.demo?'DEMO · ':r.strategy==='trinity'?'TRINITY · ':'')+pretty(r.symbol)),h('span',{class:'gx-side','data-side':r.side},r.side==='long'?'LONG':'SHORT'),h('small',{},(r.interval||'5m')+' · '+ago(r.createdAt||r.barTime)+' ago'));
   b.append(ring(r.checks),t);b.addEventListener('click',()=>document.getElementById('home-live-open')?.click());return b;
  }));
  const scans=(data.scans||[]).slice(0,3);
  parts.feed.replaceChildren(...scans.map((r,i)=>{
   const li=h('li',{class:i===0?'gx-new':''});
   li.append(h('span',{class:'gx-dot','data-side':r.side||'none'}),h('strong',{},pretty(r.symbol)),h('span',{},r.state==='ready'?String(r.detail||''):'Could not verify this check.'),h('small',{},ago(r.checked_at)));
   return li;
  }));
 }
 function tick(){if(data&&Number.isFinite(data.lastReadyScan))parts.last.textContent=data.scannerDown?'Scanner paused':'Last scan '+ago(data.lastReadyScan)+' ago';}

 function mount(){
  const anchor=document.querySelector('#home-page .home-live');
  if(!anchor||document.getElementById('gx-intel'))return;
  anchor.before(build());setInterval(tick,1000);
 }
 addEventListener('gx-robot-data',e=>{
  data=e.detail;if(!root)mount();if(!root)return;
  lists();tick();
  const k=data.preview?data.preview.symbol+':'+data.preview.checkedAt:'';
  if(k!==key){key=k;play();}
 });
 if(document.readyState==='loading')addEventListener('DOMContentLoaded',mount);else mount();
})();
