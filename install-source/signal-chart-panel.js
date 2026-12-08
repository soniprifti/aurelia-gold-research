import {cleanCandles,chartGeometry,paintCandles} from './chart.js';
import {candleIndex,executionPoints,executionRecord,signalBreakout} from './signal-sketch.js';
import {intervals,marketName,marketOK} from './live-feed.js';
import {positive,validPlan} from './desk-model.js';
export const signalName=id=>typeof id==='string'&&/^gx(?:8-|9-watch-)[A-Za-z0-9-]{5,110}$/.test(id);
export const signalSymbol=s=>typeof s==='string'&&/^[A-Z0-9]{3,18}$/.test(s);
export function activeHeadsUps(feed,now=Date.now()){
 if(!feed||feed.enabled===false||!Number.isFinite(feed.lastScan)||now-feed.lastScan>=180000||feed.lastScan-now>30000)return [];
 const list=Array.isArray(feed.activeWatches)?feed.activeWatches:[feed.watching];
 return [...new Map(list.filter(r=>r&&r.test!==true&&signalName(r.id)&&r.id.startsWith('gx9-watch-')&&signalSymbol(r.symbol)&&['long','short'].includes(r.side)&&r.expiresAt>now&&(!r.status||r.status==='watching')).map(r=>[r.id,r])).values()];
}
const price=p=>Number(p.toPrecision(8)).toString();
const title=s=>marketOK(s)?marketName(s):/^[A-Z]{6}$/.test(s)?s.slice(0,3)+'/'+s.slice(3):s;
const stamp=t=>Number.isFinite(t)?new Date(t).toISOString().slice(0,19).replace('T',' ')+' UTC':'Time not recorded';
const node=(t,txt)=>{const e=document.createElement(t);if(txt!==undefined)e.textContent=txt;return e;};
export function signalViewData(signal,trades,{strategy=false}={}){
 const watch=signal.stage==='watch'||signal.id.startsWith('gx9-watch-'),tf=Object.hasOwn(intervals,signal.interval)?signal.interval:'5m',step=intervals[tf]*60000;
 const trade=watch?null:executionRecord(signal,trades),points=executionPoints(trade);
 const rows=cleanCandles(signal.candles).filter(r=>!Number.isFinite(signal.barTime)||r.time<=signal.barTime).slice(-42);
 const candidate={...signal.plan,entry:watch?signal.trigger:signal.plan?.entry,side:signal.side};
 const valid=validPlan(candidate), levels=valid?{...candidate,status:'OPEN',label:watch?'TRIGGER':signal.demo?'DEMO ENTRY':'ENTRY'}:null;
 const plottedPoints=points.filter(p=>candleIndex(rows,p.time,step)>=0);
 const outsideExecution=points.length>plottedPoints.length;
 const plotLevels=outsideExecution?null:levels;
 const analysis=strategy?(watch&&positive(signal.trigger)?{price:signal.trigger,time:signal.barTime,label:'Heads-up trigger'}:signalBreakout(signal,rows,step)):null;
 return {rows,step,tf,watch,trade,points,levels,plottedPoints,outsideExecution,plotLevels,analysis,focusAt:strategy?signal.barTime:null,checks:Array.isArray(signal.checks)?signal.checks:[]};
}
export function bindSignalChart({panel,normal,work,navigate,readDetail,readTrades,onRegular}){
 let current=null,seq=0,strategy=false;
 const get=id=>panel.querySelector('#'+id),heading=get('gx-signal-chart-title'),content=get('gx-signal-chart-plot'),reasons=get('gx-signal-chart-reasons'),toggle=get('gx-signal-chart-strategy');
 const banner=get('gx-signal-chart-state'), levels=get('gx-signal-chart-levels');
 function render(){
  if(!current)return;
  const {signal,detailVerified}=current;
  const v=signalViewData(signal,readTrades(),{strategy});
  heading.textContent=(signal.demo?'DEMO · ':signal.strategy==='trinity'?'TRINITY · ':'')+title(signal.symbol)+' · '+signal.side.toUpperCase();
  const status=v.watch?(signal.status==='watch_closed'?'Heads-up ended':!detailVerified||signal.status==='unverified'?'Heads-up · status unverified':signal.expiresAt>Date.now()?'Running heads-up':'Heads-up expired'):v.trade?(v.trade.status==='CLOSED'?'Paper position closed':'Paper position recorded'):signal.status==='history'?'Archived signal':'Confirmed signal · no fill shown';
  banner.textContent=status+' · '+v.tf+' · '+(v.outsideExecution?'Pre-trade chart':'Recorded chart');
  content.replaceChildren();levels.replaceChildren();
  if(v.rows.length>=2){
   const base=chartGeometry(v.rows,580,332,v.rows.length);
   const values=[v.plotLevels?.entry,v.plotLevels?.stop,v.plotLevels?.target,v.analysis?.price,...v.plottedPoints.map(p=>p.price)].filter(positive);
   const lo=Math.min(base.min,...values),hi=Math.max(base.max,...values),pad=(hi-lo)*.06;
   const g=chartGeometry(v.rows,580,332,v.rows.length,v.rows.length,{min:Math.max(0,lo-pad),max:hi+pad},.1);
   content.append(paintCandles(document,v.rows,g,{position:v.plotLevels,timeline:v.plottedPoints,analysis:v.analysis,focusAt:v.focusAt,step:v.step}));
  }else content.append(node('p','No chart candles were saved for this record.'));
  if(v.levels)for(const [label,val] of [[v.watch?'Potential trigger':'Planned entry',v.levels.entry],[v.watch?'Proposed stop':'Planned stop',v.levels.stop],[v.watch?'Proposed target':'Planned target',v.levels.target]]){
   const cell=node('div');cell.append(node('small',label),node('strong',price(val)));levels.append(cell);
  }
  const execution=get('gx-signal-chart-execution');execution.replaceChildren();
  if(v.watch){execution.append(node('p','Heads-up only. No entry or paper fill.'));if(signal.confirmedId&&signalName(signal.confirmedId)){
   const b=node('button','Open confirmation');b.type='button';b.className='quiet';b.onclick=async()=>{const from=current,id=signal.confirmedId;b.disabled=true;try{const confirmed=await readDetail(id);if(current===from&&confirmed?.id===id)show(confirmed);else b.disabled=false;}catch{b.disabled=false;}};execution.append(b);
  }}else if(v.trade&&v.points.length){
   for(const p of v.points)execution.append(node('p',(p.kind==='entry'?'Paper fill ':'Paper exit ')+price(p.price)+' · '+stamp(p.time)));
   if(v.outsideExecution)execution.append(node('small','The saved candles do not cover the fill and exit. Prices and times below the chart are from the paper trade record, not the chart.'));
  }else execution.append(node('p',signal.entered?'Paper entry recorded; fill details are unavailable.':'No paper fill recorded.'));
  toggle.setAttribute('aria-pressed',String(strategy));toggle.textContent=strategy?'Hide strategy':'Show strategy';
  reasons.hidden=!strategy;reasons.replaceChildren();
  if(strategy){
   reasons.append(node('h2','How the robot read it'),node('p',signal.reason||(v.watch?'A potential break is being watched. A confirming close is still required.':'The reason was not recorded.')));
   if(v.analysis)reasons.append(node('p',v.analysis.label+' '+price(v.analysis.price)+' is the gold line. The dotted box marks the recorded decision candle.'));
   if(v.watch&&positive(signal.observed)&&positive(signal.trigger))reasons.append(node('p','Observed quote '+price(signal.observed)+' · '+price(Math.abs(signal.trigger-signal.observed))+' away from the trigger.'));
   if(v.checks.length){
    const list=node('ul');for(const x of v.checks)if(typeof x.interval==='string'&&typeof x.aligned==='boolean')list.append(node('li',x.interval+' · '+(x.aligned?'Aligned':'Did not align')));reasons.append(list);
   }else reasons.append(node('p','The individual timeframe checks were not saved with this record.'));
   reasons.append(node('small',stamp(signal.createdAt)+' · Saved analysis, not a live quote.'));
  }
  const stopExit=v.trade?.exitReason==='STOP LOSS'&&positive(v.trade.exit)&&positive(v.levels?.stop)&&Math.abs(v.trade.exit-v.levels.stop)>Math.max(v.levels.stop*1e-9,1e-10);
  get('gx-signal-chart-note').textContent=stopExit?'Stop crossed. Simulated exit '+price(v.trade.exit)+' differs from planned stop '+price(v.levels.stop)+'.':signal.archiveReason||'Prices and candles are the snapshot saved by the robot.';
 }
 function close(){
  ++seq;current=null;strategy=false;panel.hidden=true;normal.hidden=false;work.hidden=false;onRegular?.();
 }
 function show(signal){
  if(!signalName(signal?.id)||!signalSymbol(signal.symbol)||!['long','short'].includes(signal.side)||signal.test===true)return false;
  const visit=++seq;current={signal,detailVerified:false};strategy=false;
  normal.hidden=true;work.hidden=true;panel.hidden=false;
  navigate('chart',{focus:false});render();requestAnimationFrame(()=>{if(visit===seq&&current){heading.focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'});}});
  void Promise.resolve().then(()=>readDetail(signal.id)).then(value=>{
   if(visit!==seq||!current||value?.id!==signal.id||value.symbol!==signal.symbol||value.side!==signal.side||value.test===true)return;
   current={signal:{...signal,...value},detailVerified:true};render();
  }).catch(()=>{});
  return true;
 }
 get('gx-signal-chart-close').onclick=close;
 toggle.onclick=()=>{strategy=!strategy;render();};
 return {show,close,render};
}
