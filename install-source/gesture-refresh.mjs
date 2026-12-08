import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const put=(s,a,b)=>{assert.equal(s.split(a).length,2,'Refresh build anchor: '+a.slice(0,80));return s.replace(a,()=>b);};
export function installGestureRefresh({main,bundle,version}){
 for(const name of ['gesture-refresh.js','gesture-refresh.css'])bundle[name]=readFileSync(new URL('./'+name,import.meta.url),'utf8');
 main=put(main,'</head>','<link rel="stylesheet" href="/workspace/gesture-refresh.css?v='+version+'"></head>');
 main=put(main,'</body>','<div class="gx-refresh-pull" id="gx-refresh-pull" data-state="idle" role="status"><i aria-hidden="true">GX</i><span></span></div><button class="quiet" type="button" id="gx-refresh-keyboard">Refresh GRACEX data</button></body>');
 let w="import {bindGestureRefresh} from './gesture-refresh.js?v="+version+"';\n"+bundle['workspace.js'];
 w=put(w,'async function refresh(){\n if(requesting!==null)return;',`let refreshFlight=null;
function refresh(){
 const key=epoch;if(refreshFlight?.key===key)return refreshFlight.promise;
 const promise=fetchMarketRefresh().finally(()=>{if(refreshFlight?.promise===promise)refreshFlight=null;});
 refreshFlight={key,promise};return promise;
}
async function fetchMarketRefresh(){`);
 w=put(w,"else describe('live','Updated '+clock.format(rec.at)+' UTC');","else describe('live','Updated '+clock.format(rec.at)+' UTC');return true;");
 w=put(w,"el('refresh-market').addEventListener('click',()=>{void updateDayRange(true);void refresh();void robot.update();});",`const refreshPage=bindGestureRefresh({doc:document,current:()=>pages.current(),refresh:async()=>{
 const page=pages.current(),selected=epoch;
 const [chartResult,robotResult]=await Promise.allSettled([refresh(),robot.update(),updateDayRange(true)]);
 let chartOK=chartResult.status==='fulfilled'&&chartResult.value===true;
 if(page==='analyze'&&page===pages.current()&&selected===epoch){
  const ok=analyzeMode==='technicals'?await openTechnical({force:true}):await openSecurity({keepDraft:true});
  chartOK=chartOK&&ok===true;
 }
 if(page==='watchlist'&&page===pages.current())renderMarkets({watch:true});
 const robotOK=robotResult.status==='fulfilled'&&robotResult.value===true;
 return chartOK&&robotOK?'done':chartOK||robotOK?'partial':'fail';
}});
el('refresh-market').addEventListener('click',()=>void refreshPage());`);
 bundle['workspace.js']=w;
 let r=bundle['robot-desk.js'];
 r=put(r,' async function update(){\n  if(busy)return;busy=true;if(visible())render();',` let refreshFlight=null;
 function update(){
  if(refreshFlight)return refreshFlight;
  refreshFlight=updateFeed().finally(()=>{refreshFlight=null;busy=false;});return refreshFlight;
 }
 async function updateFeed(){
  busy=true;if(visible())render();`);
 r=put(r,'\n }\n function detail(r){','\n  return live&&fresh();\n }\n function detail(r){');
 r=put(r,"   if(live&&!rows.length)host.append(node('p','No confirmed signal or active heads-up right now.'));",`   if(live&&!rows.length){
    const quiet=node('section');quiet.className='gx-row gx-signal-quiet';
    quiet.append(node('h3','No live entry right now'),node('p','See what the robot checked, or open the latest completed paper trade.'));
    for(const check of (data.scans||[]).filter(s=>Number.isFinite(s.checked_at)).slice(0,3)){
     const line=node('div');line.className='gx-signal-quiet-row';
     const copy=node('div');copy.append(node('strong',displaySymbol(check.symbol)+' · '+time(check.checked_at)),node('small',check.state==='ready'?(simple(check.detail)||'No entry recorded.'):'Market data could not be verified.'));
     line.append(copy);
     if(marketOK(check.symbol))line.append(button('Chart',()=>openMarket(check.symbol,Object.hasOwn(intervals,data.interval)?data.interval:'5m')));
     quiet.append(line);
    }
    const latest=(data.trades||[]).filter(t=>t?.status==='CLOSED'&&!isTest(t)).sort((a,b)=>recordTime(b.closedAt)-recordTime(a.closedAt))[0];
    if(latest){
     const recent=node('div');recent.className='gx-signal-quiet-last';
     recent.append(node('strong','Last paper trade · '+displaySymbol(latest.symbol)),node('small',latest.exitReason||latest.reason||'Closed'),button('Robot history',()=>el('signal-tabs').querySelector('[data-signal-view="history"]')?.click()));
     quiet.append(recent);
    }
    host.append(quiet);
   }`);
 r=put(r,"const displaySymbol=s=>marketOK(s)?marketName(s):String(s||'Market');","const displaySymbol=s=>marketOK(s)?marketName(s):/^[A-Z]{6}$/.test(s)?s.slice(0,3)+'/'+s.slice(3):String(s||'Market');");
 bundle['robot-desk.js']=r;
 let t=bundle['technical-panels.js'];
 t=put(t,'async function select(frame,{center=false}={})','async function select(frame,{center=false,force=false}={})');
 t=put(t,'if(hit&&Date.now()-hit.at<40000)','if(!force&&hit&&Date.now()-hit.at<40000)');
 t=put(t,'paint(rows);}\n  }catch{','paint(rows);}\n   return id===job&&!panel.hidden;\n  }catch{');
 t=put(t,'return function open({sync=false}={})','return function open({sync=false,force=false}={})');
 t=put(t,'void select(timeframe,{center:true});','return select(timeframe,{center:!force,force});');
 t=put(t,'return async function open(){','return async function open({keepDraft=false}={}){');
 t=put(t,"  el('security-note').value='';el('security-note-status').textContent='';\n  try{el('security-note').value=localStorage.getItem('gracex.market-note.'+symbol)||'';}catch{}", "  if(!keepDraft){el('security-note').value='';el('security-note-status').textContent='';\n  try{el('security-note').value=localStorage.getItem('gracex.market-note.'+symbol)||'';}catch{}}");
 t=put(t,'   seasonalPlot(season,data);','   seasonalPlot(season,data);return true;');
 bundle['technical-panels.js']=t;
 bundle['workspace.css']=bundle['workspace.css'].replaceAll(/\.dock(\s*>?\s*button:last-child)/g,'.dock:not(.gx-destinations)$1');
 return main;
}
