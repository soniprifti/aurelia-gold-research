import assert from 'node:assert/strict';

const change=(source,needle,replacement)=>{
 assert.equal(source.split(needle).length,2,'Desk chart anchor: '+needle.slice(0,90));
 return source.replace(needle,()=>replacement);
};

export function installDeskChart({main,bundle}){
 let chart=bundle['chart.js'];
 chart=change(chart,`  const rows=cleanCandles(bars),doc=container.ownerDocument;
  const maxCount=()=>Math.max(5,Math.min(220,Math.floor(((container.clientWidth||380)-84)/2.8)));
  let s=store.get(container);`,`  let s=store.get(container);
  const previous=s&&s.source===bars&&context.deferPaint&&s.rows.length>=2;
  const rows=previous?s.rows:cleanCandles(bars),doc=container.ownerDocument;
  const maxCount=()=>Math.max(5,Math.min(220,Math.floor(((container.clientWidth||380)-84)/2.8)));`);
 chart=change(chart,'s.cancelGesture();s.geometry=null;s.rows=[];s.key=null;', 's.cancelGesture();s.geometry=null;s.rows=[];s.source=null;s.key=null;');
 chart=change(chart,`    const schedule=(full=true)=>{fullFrame=fullFrame||full;if(typeof requestAnimationFrame==='function'){if(s.frame===null)s.frame=requestAnimationFrame(flush);}else flush();};`,`    const schedule=(full=true)=>{fullFrame=fullFrame||full;if(typeof requestAnimationFrame==='function'){if(s.frame===null)s.frame=requestAnimationFrame(flush);}else flush();};
    s.schedule=schedule;`);
 chart=change(chart,`      if(s.rows.length<2)return;
      const width=container.clientWidth||380,height=container.clientHeight||300;`,`      if(s.rows.length<2||(s.context.deferPaint&&(!container.clientWidth||!container.clientHeight)))return;
      const width=container.clientWidth||380,height=container.clientHeight||300;`);
 chart=change(chart,"cursor=cursorLayer(doc,svg);container.replaceChildren(svg);lastRead=null;inspectFrame();","cursor=cursorLayer(doc,svg);container.replaceChildren(svg);lastRead=null;inspectFrame();s.context.onRendered?.();");
 chart=change(chart,'    s.reset=()=>reset(true);',`    s.reset=()=>reset(true);
    s.goLive=()=>{s.cancelGesture();s.anchor=null;s.phase=0;reset(false);};`);
 chart=change(chart,`  s.rows=rows;s.indices=new Map(rows.map((r,i)=>[r.time,i]));s.context=context;s.render();return true;`,`  s.rows=rows;s.source=bars;if(!previous)s.indices=new Map(rows.map((r,i)=>[r.time,i]));s.context=context;
  if(context.deferPaint)s.schedule();else s.render();
  return true;`);
 chart=change(chart,`export function returnToLatest(container){store.get(container)?.reset?.();}`,`export function returnToLatest(container,{keepZoom=false}={}){const s=store.get(container);if(keepZoom)s?.goLive?.();else s?.reset?.();}`);
 bundle['chart.js']=chart;

 let workspace=bundle['workspace.js'];
 workspace=change(workspace,`const chartMarket=(market,tf)=>{robot.closeSignalChart();navigate('chart',{focus:false});selectMarket(market,tf);};`,`const chartMarket=(market,tf)=>{const wasChart=pages?.current()==='chart';selectMarket(market,tf);robot.closeSignalChart();navigate('chart',{focus:false});if(wasChart)openLiveChart();};`);
 workspace=change(workspace,`showChart:opts=>navigate('chart',opts),getMarket`,`showChart:opts=>navigate('chart',opts),onRegularChart:()=>{if(pages?.current()==='chart')openLiveChart();},getMarket`);
 workspace=change(workspace,` const paper=desk.options(),scannerOverlay=scanner.read(rows,intervals[timeframe]*60000);
 drawPrivateChart(plot,rows,market+':'+timeframe,{livePrice:last.isOpen?last.close:null,onViewportChange:viewport,
  workspace:true,scannerOverlay,volume,gutter:roomy ? .075 : 0,restoreView:resume.view(market,timeframe),onViewState:v=>{if(rec?.at)resume.setView(market,timeframe,v);},...paper});desk.rendered();paintMarketGlance();
}`,` if(pages?.current()==='chart'&&!el('gx-regular-market-chart').hidden){
  const paper=desk.options(),scannerOverlay=scanner.read(rows,intervals[timeframe]*60000),view=resume.view(market,timeframe);
  drawPrivateChart(plot,rows,market+':'+timeframe,{livePrice:last.isOpen?last.close:null,onViewportChange:viewport,
   workspace:true,deferPaint:true,scannerOverlay,volume,gutter:roomy ? .075 : 0,restoreView:view?{...view,anchor:null,phase:0,manualPrice:null}:null,onViewState:saveLiveChartPreferences,onRendered:desk.rendered,...paper});
 }
 paintMarketGlance();
}
let viewSaveTimer=null,pendingView=null;
function flushLiveChartPreferences(){
 if(viewSaveTimer!==null)clearTimeout(viewSaveTimer);viewSaveTimer=null;
 const next=pendingView;pendingView=null;if(next)resume.setView(next.market,next.timeframe,next.view);
}
function saveLiveChartPreferences({count,ema}){
 if(!rec?.at)return;
 const old=resume.view(market,timeframe);
 if(pendingView?.market===market&&pendingView?.timeframe===timeframe&&pendingView.view.count===count&&pendingView.view.ema===ema)return;
 if(viewSaveTimer!==null)clearTimeout(viewSaveTimer);viewSaveTimer=null;pendingView=null;
 if(old?.count===count&&old.ema===ema&&!old.anchor&&!old.manualPrice&&!old.phase)return;
 pendingView={market,timeframe,view:{count,ema}};viewSaveTimer=setTimeout(flushLiveChartPreferences,170);
}
function openLiveChart(){
 if(pages?.current()!=='chart'||el('gx-regular-market-chart').hidden)return;
 returnToLatest(plot,{keepZoom:true});
 if(rec?.rows)chart(rec.rows);
 startStream();void refresh();
}`);
 // bindDestinations invokes the initial onShow before pages is assigned. choose() later
 // loads that initial route; subsequent nav visits use openLiveChart immediately.
 workspace=change(workspace,`  if(next==='chart'&&rec?.rows)chart(rec.rows);`,`  if(next==='chart')openLiveChart();`);
 workspace=change(workspace,`  if(from==='signals')robot.leave(scroll);`,`  if(from==='signals')robot.leave(scroll);
  if(from==='chart')robot.closeSignalChart();`);
 workspace=change(workspace,`el('back-live').addEventListener('click',()=>returnToLatest(plot));`,`el('chart-open').addEventListener('click',()=>{if(!el('gx-signal-chart').hidden)robot.closeSignalChart();else if(historyMode)openLiveChart();});
el('back-live').addEventListener('click',openLiveChart);
window.addEventListener('pagehide',flushLiveChartPreferences);`);
 bundle['workspace.js']=workspace;

 let robot=bundle['robot-desk.js'];
 robot=change(robot,'resume,showSignals,showChart}){','resume,showSignals,showChart,onRegularChart}){');
 robot=change(robot,`navigate:(_key,opts)=>showChart(opts),readDetail:`,`navigate:(_key,opts)=>showChart(opts),onRegular:onRegularChart,readDetail:`);
 bundle['robot-desk.js']=robot;
 let detail=bundle['signal-chart-panel.js'];
 detail=change(detail,'  ++seq;current=null;strategy=false;panel.hidden=true;normal.hidden=false;work.hidden=false;onRegular?.();','  const wasOpen=!panel.hidden;++seq;current=null;strategy=false;panel.hidden=true;normal.hidden=false;work.hidden=false;if(wasOpen)onRegular?.();');
 bundle['signal-chart-panel.js']=detail;
 return main;
}
