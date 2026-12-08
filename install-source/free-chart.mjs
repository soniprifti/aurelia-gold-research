import assert from 'node:assert/strict';
const swap=(s,a,b)=>{assert.equal(s.split(a).length,2,'Free chart anchor: '+a.slice(0,80));return s.replace(a,()=>b);};
const periods=[['1m','1m','1 minute'],['5m','5m','5 minutes'],['15m','15m','15 minutes'],['45m','45m','45 minutes'],['1h','1h','1 hour'],['4h','4h','4 hours'],['1d','1D','Daily']];
export function installFreeChart({main,bundle,version}){
 const old=main.match(/<div class="chart-tabs" aria-label="Chart intervals">[\s\S]*?\n  <\/div>/)?.[0];assert.ok(old);
 const rail=periods.map(([key,label,full])=>`<button type="button" data-chart-time="${key}" aria-label="${full}" title="${full}" aria-pressed="${key==='5m'}">${label}</button>`).join('');
 main=swap(main,old,`<div class="chart-tabs gx-period-dock"><div class="chart-intervals" role="group" aria-label="Chart timeframe">${rail}</div><button type="button" id="gx-fit-chart" class="quiet" aria-label="Fit chart prices" aria-pressed="true" title="Fit prices to visible candles">Fit</button></div>`);
 const oldPopup=main.match(/<div class="quick-pick" id="interval-quick"[^\n]*<\/div>/)?.[0];assert.ok(oldPopup);
 main=swap(main,oldPopup,'');
 main=swap(main,'Candlestick chart. Swipe to pan, pinch to zoom, hold to inspect. Keyboard arrows move the crosshair.','Candlestick chart. Drag sideways or vertically, pinch to zoom, hold to inspect. Choose Fit to reset prices.');
 let w=bundle['workspace.js'];
 const picker=w.match(/const timeframePicker=quickWheel\([^;]+;/)?.[0];assert.ok(picker);
 w=swap(w,picker,'');
 w=swap(w,'timeframePicker.close();selectMarket(market,b.dataset.chartTime);','selectMarket(market,b.dataset.chartTime);');
 w=swap(w,'timeframePicker.sync(timeframe);assetPicker.sync(market);','assetPicker.sync(market);');
 w=swap(w,'timeframePicker.close();assetPicker.close();','assetPicker.close();');
 w=swap(w,'fetchCandles,fetchDayRange,intervals','fetchCandles,fetchDayRange,group45Candles,intervals');
 w=swap(w,"function startStream(){","let native45=[];\nfunction startStream(){");
 w=swap(w,`disconnect=streamCandles(market,timeframe,{onUpdate(rows){
  if(g!==epoch)return;
  lastTick=Date.now();streamed=overlayMarketRows(streamed,rows).slice(-3);`,`disconnect=streamCandles(market,timeframe==='45m'?'15m':timeframe,{onUpdate(rows){
  if(g!==epoch)return;
  if(timeframe==='45m'){
   native45=overlayMarketRows(native45,rows);
   const groups=group45Candles(native45);
   const latest=groups.at(-1);
   if(!latest||!rows.some(r=>r.time>=latest.time&&r.time<latest.time+2700000)||Date.now()-latest.time>=2700000+120000)return;
   rows=groups.slice(-2);
  }
  lastTick=Date.now();streamed=overlayMarketRows(streamed,rows).slice(-3);`);
 w=swap(w,'lastTick=0;streamed=[];viewport(true,[]);','lastTick=0;streamed=[];native45=[];viewport(true,[]);');
 w=swap(w,'await fetchCandles(sel,tf);if(g!==epoch)return;','await fetchCandles(sel,tf,{onNative45:base=>{if(g===epoch)native45=overlayMarketRows(base,native45);}});if(g!==epoch)return;');
 w=swap(w,"from './live-feed.js';","from './live-feed.js?v="+version+"';");
 w=swap(w,"from './workspace-state.js?v=24';","from './workspace-state.js?v="+version+"';");
 w=swap(w,"from './stream.js';","from './stream.js?v="+version+"';");
 bundle['workspace.js']=w;

 let feed=bundle['live-feed.js'];
 feed=swap(feed,"'15m':15,'1h':60,'4h':240","'15m':15,'45m':45,'1h':60,'4h':240,'1d':1440");
 feed=swap(feed,`export async function fetchCandles(market,interval,{fetcher=fetch,now=Date.now}={}){`,`export function group45Candles(rows,now=Date.now()){
 const step=15*60000,period=3*step,byTime=new Map(rows.map(r=>[r.time,r])),groups=[];
 for(const first of [...byTime.values()].sort((a,b)=>a.time-b.time)){
  const start=first.time;if(start%period!==0||start>now)continue;
  const isOpen=start+period>now,need=isOpen?Math.min(3,1+Math.floor((now-start)/step)):3;
  const parts=Array.from({length:need},(_,i)=>byTime.get(start+i*step));
  // Require consecutive native candles; do not invent a missing component.
  if(parts.some(r=>!r)||(!isOpen&&parts.some(r=>r.isOpen)))continue;
  const data={time:start,open:first.open,high:Math.max(...parts.map(r=>r.high)),low:Math.min(...parts.map(r=>r.low)),close:parts.at(-1).close,isOpen};
  for(const field of ['volume','trades'])if(parts.every(r=>Number.isFinite(r[field])))data[field]=parts.reduce((a,r)=>a+r[field],0);
  if(parts.every(r=>Number.isFinite(r.tick)))data.tick=Math.min(...parts.map(r=>r.tick));
  groups.push(data);
 }
 return groups;
}
export async function fetchCandles(market,interval,{fetcher=fetch,now=Date.now,onNative45}={}){`);
 feed=swap(feed,"String(intervals[interval])","String(interval==='45m'?15:intervals[interval])");
 feed=swap(feed,` return krakenBars(await r.json(),interval,now());`,` const payload=await r.json(),at=now();
 if(interval!=='45m')return krakenBars(payload,interval,at);
 const base=krakenBars(payload,'15m',at),groups=group45Candles(base,at);
 if(groups.length<2||at-groups.at(-1).time>=2700000+120000)throw Error('Latest complete 45-minute sequence unavailable');
 onNative45?.(base);
 return groups;`);
 bundle['live-feed.js']=feed;
 bundle['workspace-state.js']=swap(bundle['workspace-state.js'],"['1m','5m','15m','1h','4h']","['1m','5m','15m','45m','1h','4h','1d']");
 bundle['stream.js']=swap(bundle['stream.js'],"from './live-feed.js';","from './live-feed.js?v="+version+"';");

 let c=bundle['chart.js'];
 c=swap(c,`s.geometry=null;s.rows=[];s.source=null;s.key=null;}`,`s.geometry=null;s.rows=[];s.source=null;s.key=null;}const fit=doc.getElementById('gx-fit-chart');if(fit&&container.id==='market-chart'){fit.disabled=true;fit.setAttribute('aria-pressed','true');}`);
 c=swap(c,`    let cursor=null,lastRead=null;`,`    const fit=container.id==='market-chart'?byId('gx-fit-chart'):null;
    let cursor=null,lastRead=null;`);
 c=swap(c,`      s.geometry=g;s.context.onViewportChange`,`      s.geometry=g;
      if(fit){fit.disabled=false;const state=String(!s.manualPrice);if(fit.getAttribute('aria-pressed')!==state)fit.setAttribute('aria-pressed',state);}
      s.context.onViewportChange`);
 c=swap(c,`    s.reset=()=>reset(true);`,`    s.reset=()=>reset(true);
    fit?.addEventListener('click',()=>{s.cancelGesture();reset(false);});`);
 c=swap(c,`      // Drag history by time; when a manual price scale is active, vertical dragging shifts the price range too.
      if(s.manualPrice){s.manualPrice=priceViewport(g.min,g.max,1,.5,dy/(g.bottom-g.top));schedule();}
      viewport(gestureViewport(s.rows.length,g.count,g.edge,1,.5,.5,-dx/g.dx,maxCount(),true),dx>0);`,`      // Deliberate vertical travel leaves Fit; a horizontal swipe keeps autoscaling.
      if((s.context.deferPaint&&(base.freeY||Math.abs(dy)>=Math.max(7,Math.abs(dx)*.23)))||s.manualPrice){
        base.freeY=true;
        const next=priceViewport(g.min,g.max,1,.5,dy/(g.bottom-g.top));
        s.manualPrice=next.min>=0?next:{min:0,max:next.max-next.min};clearCross();schedule();
      }
      const edge=s.context.deferPaint?g.edge+((s.indices.get(g.visible[0].time)??g.start)-g.start):g.edge;
      if(Math.abs(dx)>=3||base.freeX){base.freeX=true;viewport(gestureViewport(s.rows.length,g.count,edge,1,.5,.5,-dx/g.dx,maxCount(),true),dx>0);}`);
 c=swap(c,`  // If data changes while a pointer is held, cancel its index-based baseline to avoid jumping across markets/history.
  if(s.rows.length&&(s.rows[0].time!==rows[0].time||s.rows.at(-1).time!==rows.at(-1).time))s.cancelGesture();`,`  // The live plot rebases a pan by its starting candle, so fresh rows do not interrupt it.
  if(s.rows.length&&!context.deferPaint&&(s.rows[0].time!==rows[0].time||s.rows.at(-1).time!==rows.at(-1).time))s.cancelGesture();`);
 c=swap(c,`if(pointers.size===2&&base.d&&current.d){const ratio=base.d/current.d;viewport(gestureViewport(s.rows.length,g.count,g.edge,`,`if(pointers.size===2&&base.d&&current.d){const ratio=base.d/current.d,edge=s.context.deferPaint?g.edge+((s.indices.get(g.visible[0].time)??g.start)-g.start):g.edge;viewport(gestureViewport(s.rows.length,g.count,edge,`);
 bundle['chart.js']=c;
 return main;
}
