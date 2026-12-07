import {installScanners} from './install-source/scanners/install.mjs';
import {installTrial} from './install-source/trial-install.mjs';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,rm,cp} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';

const output='build-public';
const version='2026.12.07.27';
const bundle=JSON.parse(gunzipSync(Buffer.from((await readFile('workspace-bundle.b64','utf8')).trim(),'base64'),{maxOutputLength:2_000_000}));
const update=(s,a,b)=>{assert.equal(s.split(a).length,2,'Missing or ambiguous workspace anchor: '+a.slice(0,80));return s.replace(a,()=>b);};
const legacy=await readFile('public/index.html','utf8');
assert.ok(legacy.includes("VERSION='2026.12.07.20'"));
await rm(output,{recursive:true,force:true});
await cp('public',output,{recursive:true});

let main=bundle['index.html'];
main=main.replaceAll('href="./','href="/workspace/').replaceAll('src="./','src="/workspace/');
main=update(main,'<meta name="color-scheme" content="dark light">','<meta name="color-scheme" content="dark light"><meta name="theme-color" content="#090d10"><link rel="manifest" href="/manifest.json"><link rel="icon" href="/icon-192.png">');
main=update(main,'GRACEX · Beta 1.27','GRACEX · Trading workspace');
main=update(main,'BETA 1.27 · PUBLIC',version);
main=update(main,'href="https://gracex.soniprifti77.workers.dev/phone-alerts.html" target="_blank" rel="noopener"','href="/phone-alerts.html"');
main=update(main,'<script type="module" src="/workspace/workspace.js"></script>','<script defer src="/workspace/installed-controls.js"></script><script type="module" src="/workspace/workspace.js"></script>');
main=update(main,'<a class="quiet guide" href="/workspace/journey.html">Walk through a historical signal</a>','<a class="quiet guide" href="/workspace/journey.html">Walk through a historical signal</a><a class="quiet guide" href="/classic.html#history">Original app and history</a><a class="quiet guide" href="/phone-alerts.html">Phone alert settings</a><button class="quiet" type="button" id="installed-update">Check for update</button><p class="fine" id="installed-update-note" role="status"></p>');
main=update(main,'<details id="paper-drafts"','<p class="fine">Your earlier practice trades remain in the original journal. <a class="quiet guide" href="/classic.html#journal">Open original Practice journal</a></p><details id="paper-drafts"');
main=update(main,'<p><strong>Still separate:</strong> Phone push stays in the live app. Older trade exports are not imported into this beta.</p>','<p><strong>Your records:</strong> Original Practice and History remain available on this device. New workspace practice uses a separate journal. Phone alert registration is unchanged.</p>');
main=update(main,'<p id="home-live-market" hidden></p><p id="home-live-summary" aria-live="polite">Waiting for the shared feed.</p>','<p id="home-live-market" hidden></p><p id="home-live-summary" aria-live="polite">Waiting for the shared feed.</p><details id="home-live-recent" hidden><summary>Recent robot checks</summary><ul id="home-live-checks"></ul></details>');
main=update(main,'<summary>What changed in Beta 1.27</summary>','<summary>What changed in this update</summary><p><strong>Main app:</strong> The complete five-tab workspace now runs on the installed app with its real scanner feed. Your original journal and alerts remain available.</p>');

bundle['robot-transport.js']=update(bundle['robot-transport.js'],"const LIVE='https://gracex.soniprifti77.workers.dev/api/robot';","const LIVE='/api/robot';");
bundle['robot-transport.js']=update(bundle['robot-transport.js'],"const endpoints=id=>id?['/gx-feed/signal/'+encodeURIComponent(id),LIVE+'/signal/'+encodeURIComponent(id)]:['/gx-feed/status.json',LIVE];","const endpoints=id=>[id?LIVE+'/signal/'+encodeURIComponent(id):LIVE];");
bundle['robot-desk.js']=update(bundle['robot-desk.js']," section();"," navigator.serviceWorker?.addEventListener('message',event=>{const id=event.data?.id;if(event.data?.type==='gracex-open-signal'&&name(id)){showSignals?.();void byId(id);}});\n section();");
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"link.href='https://gracex.soniprifti77.workers.dev/';","link.href='/classic.html#history';");
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"return {update,selection:strip,resume:resumePanel,marketSummary,homeSignal,openHomeSignal,enter,leave};","return {update,selection:strip,resume:resumePanel,marketSummary,homeSignal,recentChecks:()=>fresh()?(data.scans||[]).slice(0,3).map(r=>({label:displaySymbol(r.symbol),time:time(r.checked_at),reason:r.state==='ready'?simple(r.detail):'Could not verify this check.'})):[],openHomeSignal,enter,leave};");
bundle['workspace.js']=update(bundle['workspace.js']," if(b.textContent!==text)b.textContent=text;"," if(b.textContent!==text)b.textContent=text;\n const recent=robot.recentChecks(), list=el('home-live-checks'), key=JSON.stringify(recent);\n el('home-live-recent').hidden=!recent.length;\n if(list.dataset.key!==key){list.dataset.key=key;list.replaceChildren(...recent.map(r=>{const li=document.createElement('li');li.textContent=r.label+' · '+r.time+(r.reason?' · '+r.reason:'');return li;}));}");
bundle['home.css']+='\n#home-live-recent{margin:0 0 10px}#home-live-recent summary{cursor:pointer;font-size:.875rem;padding:6px 0}#home-live-checks{font-size:.82rem;padding-left:1.25em}#home-live-checks li+li{margin-top:.4rem}\n';

main=update(main,'<section class="desk" aria-label="Market chart">',`<section class="gx-page-content" id="gx-signal-chart" aria-labelledby="gx-signal-chart-title" hidden>
 <header class="gx-signal-chart-head"><h1 id="gx-signal-chart-title" tabindex="-1">Signal chart</h1><button type="button" class="quiet" id="gx-signal-chart-close">Back to market chart</button></header>
 <p id="gx-signal-chart-state" role="status"></p><div id="gx-signal-chart-plot"></div><div id="gx-signal-chart-levels"></div><div id="gx-signal-chart-execution"></div>
 <button type="button" class="quiet" id="gx-signal-chart-strategy" aria-pressed="false" aria-controls="gx-signal-chart-reasons">Show strategy</button><section id="gx-signal-chart-reasons" hidden></section><p class="fine" id="gx-signal-chart-note"></p>
 </section><section class="desk" id="gx-regular-market-chart" aria-label="Market chart">`);
main=update(main,'<li><strong>Heads-up</strong><span id="strategy-watch-count">—</span><small>Watching for a break</small></li>',`<li><button type="button" id="gx-active-watch-button" disabled aria-controls="gx-active-watch-sheet"><strong>Heads-up</strong><span id="strategy-watch-count">—</span><small>Watching for a break</small></button></li>`);
main=update(main,'<div id="signal-body"></div>','<p class="fine" id="gx-active-watch-note" role="status"></p><div id="signal-body"></div>');
main=update(main,'<dialog id="signal-detail"',`<dialog id="gx-active-watch-sheet" aria-labelledby="gx-watch-title"><header><h2 id="gx-watch-title">Running Heads-ups</h2><button type="button" class="quiet" data-close>Done</button></header><div class="sheet-body" id="gx-watch-choices"></div></dialog><dialog id="signal-detail"`);
main=main.replace('</head>','<link rel="stylesheet" href="/workspace/signal-chart.css?v=24"></head>');
bundle['signal-chart-panel.js']=await readFile('install-source/signal-chart-panel.js','utf8');
bundle['signal-chart.css']=await readFile('install-source/signal-chart.css','utf8');

bundle['workspace.js']=update(bundle['workspace.js'],"showSignals:()=>navigate('signals'),getMarket", "showSignals:()=>navigate('signals'),showChart:opts=>navigate('chart',opts),getMarket");
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"import {readRobotFeed} from './robot-transport.js';","import {readRobotFeed} from './robot-transport.js';\nimport {activeHeadsUps,bindSignalChart,signalSymbol} from './signal-chart-panel.js';");
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"pickInitial,resume,showSignals}){","pickInitial,resume,showSignals,showChart}){");
bundle['robot-desk.js']=update(bundle['robot-desk.js']," const matches=()=>data?.signals",` const shot=()=>fresh()?activeHeadsUps(data):[];
 const signalChart=bindSignalChart({panel:el('gx-signal-chart'),normal:el('gx-regular-market-chart'),work:el('workspace-inline'),navigate:(_key,opts)=>showChart(opts),readDetail:id=>readRobotFeed({id}),readTrades:()=>data?.trades||[]});
 const watchSheet=el('gx-active-watch-sheet'),watchChoices=el('gx-watch-choices');
 function chooseWatch(id){
  const row=shot().find(r=>r.id===id);
  if(watchSheet.open)watchSheet.close();
  if(!row){el('gx-active-watch-note').textContent='That Heads-up is no longer verified as running.';return;}
  el('gx-active-watch-note').textContent='';
  signalChart.show({...row,status:'watching'});
 }
 el('gx-active-watch-button').onclick=()=>{
  const rows=shot();
  if(rows.length===1){chooseWatch(rows[0].id);return;}
  if(!rows.length){el('gx-active-watch-note').textContent='No verified running Heads-ups.';return;}
  watchChoices.replaceChildren(...rows.map(r=>button(displaySymbol(r.symbol)+' · '+r.side.toUpperCase()+' · '+time(r.createdAt),()=>chooseWatch(r.id))));
  if(!watchSheet.open)watchSheet.showModal();
 };
 const matches=()=>data?.signals`);
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"if(marketOK(value.symbol))actions.append(button('Open live chart'","if(!isTest(value)&&signalSymbol(value.symbol)&&name(value.id))actions.append(button('Open on chart',()=>{dialog.close();signalChart.show(value);}));\n   if(marketOK(value.symbol))actions.append(button('Open live chart'");
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"  const activeWatch=current?(Number.isInteger(data.watchingCount)?data.watchingCount:Number(Boolean(data.watching&&!isTest(data.watching)&&data.watching.expiresAt>Date.now()))):null;", "  const activeWatch=current?shot().length:null;\n  el('gx-active-watch-button').disabled=!activeWatch;");
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"if(view==='feed'&&live){const {watch}=activeRobotSetups(data);if(watch)rows.unshift(watch);}","if(view==='feed'&&live)rows.unshift(...shot().map(r=>({...r,status:'watching'})));");
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"button('Reason & chart',()=>detail(r)));host.append(row);","button(r.stage==='watch'?'Open chart':'Reason & chart',()=>r.stage==='watch'?chooseWatch(r.id):detail(r)));host.append(row);");
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"  strip();if(visible()){","  strip();signalChart.render();if(visible()){");

main=update(main,'<fieldset class="ticket-direction">','<label class="gx-risk-field">Paper risk (USD)<input name="paperRisk" value="25" inputmode="decimal" autocomplete="off"></label><fieldset class="ticket-direction">');
main=main.replace('</head>','<link rel="stylesheet" href="/workspace/trade-history.css?v=24"></head>');
bundle['trade-history.css']=await readFile('install-source/trade-history.css','utf8');
bundle['trade-history.js']=await readFile('install-source/trade-history.js','utf8');
bundle['workspace-state.js']=update(bundle['workspace-state.js'],"entry:text('entry'),stop:","entry:text('entry'),paperRisk:text('paperRisk'),stop:");
bundle['paper-desk.js']="import {tradeHistoryRow,parsePaperRisk} from './trade-history.js?v=24';\n"+bundle['paper-desk.js'];
bundle['paper-desk.js']=update(bundle['paper-desk.js'],"  else host.append(...rows.map(cardOf));",`  else if(view==='history'){
   const list=node('div');list.className='gx-history-list';
   list.append(...rows.map(p=>tradeHistoryRow(p,{label:marketName(p.market),hide:privateResults()})).filter(Boolean));host.append(list);
  }else host.append(...rows.map(cardOf));`);
bundle['paper-desk.js']=update(bundle['paper-desk.js'],"entry:form.elements.entry.value,stop:","entry:form.elements.entry.value,paperRisk:form.elements.paperRisk.value,stop:");
bundle['paper-desk.js']=update(bundle['paper-desk.js'],"form.elements.side.value=old.side;custom.open=old.custom;","form.elements.side.value=old.side;form.elements.paperRisk.value=old.paperRisk||'25';custom.open=old.custom;");
bundle['paper-desk.js']=update(bundle['paper-desk.js'],"  reviewed={...plan,market:selected,at:Date.now(),pendingEntry:trigger};",`  const paperRiskUsd=parsePaperRisk(form.elements.paperRisk.value);
  if(paperRiskUsd===null){fail('Enter a simulated dollar risk from $0.01 to $1,000,000.');return;}
  reviewed={...plan,market:selected,at:Date.now(),pendingEntry:trigger,paperRiskUsd};`);
bundle['paper-desk.js']=update(bundle['paper-desk.js'],"  el('review-risk').textContent='Target '","  el('review-risk').textContent='Planned paper risk $'+money(paperRiskUsd)+' · Target '");
bundle['robot-desk.js']="import {tradeHistoryRow} from './trade-history.js?v=24';\n"+bundle['robot-desk.js'];
const oldResultsStart="  }else{\n   const results=(data?.trades||[]).filter(p=>p.test!==true);";
const oldResultsEnd="\n }\n function enter(){";
const resultsIndex=bundle['robot-desk.js'].indexOf(oldResultsStart);
assert.ok(resultsIndex>=0);
const resultsEnd=bundle['robot-desk.js'].indexOf(oldResultsEnd,resultsIndex);
assert.ok(resultsEnd>resultsIndex);
const oldResults=bundle['robot-desk.js'].slice(resultsIndex,resultsEnd);
bundle['robot-desk.js']=update(bundle['robot-desk.js'],oldResults,'  }');
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"  const rows=view==='history'?",`  if(view==='history'){
   const results=(data?.trades||[]).filter(p=>p.status==='CLOSED'&&!isTest(p)).sort((a,b)=>recordTime(b.closedAt)-recordTime(a.closedAt));
   host.append(node('h3','Robot paper results'));
   if(results.length){
    const list=node('div');list.className='gx-history-list';
    for(const p of results){
     const r=data.signals.find(r=>!isTest(r)&&executionRecord(r,[p]));
     list.append(tradeHistoryRow(p,{label:displaySymbol(p.symbol),robot:true,action:r?button('Chart',()=>signalChart.show(r)):null}));
    }
    host.append(list);
   }else if(online)host.append(node('p','No closed robot paper trades in this feed yet.'));
   host.append(node('h3','Archived signals'));
  }
  const rows=view==='history'?`);
for(const name of ['paper-desk','robot-desk','workspace-state']){
 const anchor="'./"+name+".js'";
 bundle['workspace.js']=update(bundle['workspace.js'],anchor,"'./"+name+".js?v=24'");
}

main=installTrial({main,bundle,version}).main;
main=installScanners({main,bundle,version}).main;

const rev='?v='+version;
for(const key of ['candle-clock','kraken-bars','live-merge','study-momentum','history-core','live-protocol','chart-history','forty-five']){
 bundle[key+'.js']=(await readFile('market-data-next/'+key+'.mjs','utf8')).replaceAll("'./candle-clock.mjs'","'./candle-clock.js"+rev+"'").replaceAll("'./history-core.mjs'","'./history-core.js"+rev+"'");
}
let rest=bundle['live-feed.js'];
rest=update(rest,"'15m':15,'1h':60,'4h':240","'15m':15,'45m':45,'1h':60,'4h':240,'1d':1440");
rest=update(rest,'{fetcher=fetch,now=Date.now}={}){','{fetcher=fetch,now=Date.now,limit=240}={}){');
rest=update(rest,"if(!marketOK(market)||!Object.hasOwn(intervals,interval))throw Error('Unsupported market');","if(!marketOK(market)||!Object.hasOwn(intervals,interval))throw Error('Unsupported market');\n if(interval==='45m'){const desired=limit===240?120:Math.min(240,limit);const rows=await fetchCandles(market,'15m',{fetcher,now,limit:Math.min(720,desired*3+6)});return fortyFiveBars(rows,now(),desired);}");
rest=update(rest,'krakenBars(await r.json(),interval,now())','krakenBars(await r.json(),interval,now(),Math.max(2,Math.min(720,limit)))');
const candleStart=rest.indexOf('export function krakenBars('),candleEnd=rest.indexOf('export async function fetchCandles',candleStart);
assert.ok(candleStart>=0&&candleEnd>candleStart);
bundle['live-feed.js']="import {krakenFreshChartBars} from './kraken-bars.js"+rev+"';\nimport {fortyFiveBars} from './forty-five.js"+rev+"';\n"+rest.slice(0,candleStart)+"export const krakenBars=krakenFreshChartBars;\n"+rest.slice(candleEnd);
bundle['stream.js']=(await readFile('market-data-next/browser-stream.js','utf8')).replace("'./live-protocol.js'","'./live-protocol.js"+rev+"'").replace("'./live-merge.js'","'./live-merge.js"+rev+"'");
bundle['workspace.js']=update(bundle['workspace.js'],'{overlayMarketRows,streamCandles}','{overlayMarketRows,streamCandles,retryDelay}');
bundle['workspace.js']=update(bundle['workspace.js'],'if(disconnect||retry!==null||document.hidden)return;',"if(timeframe==='45m'||disconnect||retry!==null||document.hidden)return;");
bundle['workspace.js']=update(bundle['workspace.js'],'roomy=true,volume=true','volume=true');
bundle['workspace.js']=update(bundle['workspace.js'],"roomy=storage?.getItem('gracex.chart.room.v1')!=='tight';",'');
bundle['workspace.js']=update(bundle['workspace.js'],'gutter:roomy ? .26 : 0','gutter:0');
const oldRoomStart=bundle['workspace.js'].indexOf('function refreshRoomButton(){'),oldRoomEnd=bundle['workspace.js'].indexOf('function ux(',oldRoomStart);
assert.ok(oldRoomStart>=0&&oldRoomEnd>oldRoomStart);
bundle['workspace.js']=bundle['workspace.js'].slice(0,oldRoomStart)+bundle['workspace.js'].slice(oldRoomEnd);
main=update(main,'<button type="button" class="quiet" id="chart-space" aria-pressed="true">Chart space: Roomy</button>','');
main=update(main,'<button data-chart-time="4h" aria-pressed="false">4h</button>','<button data-chart-time="4h" aria-pressed="false">4h</button><button data-chart-time="1d" aria-pressed="false" aria-label="Daily">1D</button>');
main=update(main,'<button data-chart-time="1h" aria-pressed="false">1h</button>','<button data-chart-time="45m" aria-pressed="false">45m</button><button data-chart-time="1h" aria-pressed="false">1h</button>');
bundle['workspace.css']+='\n.chart-intervals{min-width:0}.chart-intervals button{min-width:0;padding-inline:2px}.chart-tabs .quick-trigger{flex-shrink:0}@media(max-width:380px){.chart-intervals{gap:2px}.chart-intervals button{font-size:.7rem}}\n';

bundle['workspace.js']=update(bundle['workspace.js'],'let disconnect=null,retry=null,lastTick=0','let disconnect=null,retry=null,retryAttempts=0,lastTick=0');
bundle['workspace.js']=update(bundle['workspace.js'],'lastTick=Date.now();streamed=','retryAttempts=0;lastTick=Date.now();streamed=');
bundle['workspace.js']=update(bundle['workspace.js'],' },onDisconnect(){',' },onConnect(){if(g===epoch)void refresh();},onDisconnect(){');
bundle['workspace.js']=update(bundle['workspace.js'],'startStream()},4000);','startStream()},retryDelay(retryAttempts++));');
bundle['workspace.js']=update(bundle['workspace.js'],'lastTick=0;streamed=[];viewport','lastTick=0;retryAttempts=0;streamed=[];viewport');
bundle['workspace.js']="import {closedDecisionRows} from './live-merge.js"+rev+"';\n"+bundle['workspace.js'];
bundle['workspace.js']="import {prependHistory,retainChartHistory} from './chart-history.js"+rev+"';\n"+bundle['workspace.js'];
bundle['workspace.js']=update(bundle['workspace.js'],"function chart(rows){",`let historyJob=null,historyLoaded=false;
async function askOlderHistory(){
 if(!rec?.at||historyJob||historyLoaded)return;
 const token=Symbol(),g=epoch,m=market,tf=timeframe;
 historyJob=token;el('market-history-note').textContent='Loading earlier candles…';
 try{
  const archive=await fetchCandles(m,tf,{limit:720});if(g!==epoch||!rec?.rows)return;
  rec={...rec,rows:prependHistory(rec.rows,archive)};cache.set(m+':'+tf,rec);
  historyLoaded=true;chart(rec.rows);
  el('market-history-note').textContent='Loaded available recent history. Full archive not connected.';
 }catch{if(g===epoch)el('market-history-note').textContent='Earlier candles could not be verified. Try dragging again.';}
 finally{if(historyJob===token)historyJob=null;}
}
function chart(rows){`);
bundle['workspace.js']=update(bundle['workspace.js'],'const g=++epoch; market=sym;',"const g=++epoch;historyJob=null;historyLoaded=false;el('market-history-note').textContent=''; market=sym;");
bundle['workspace.js']=update(bundle['workspace.js'],'onViewportChange:viewport,','onViewportChange:viewport,requestOlder:askOlderHistory,');
bundle['workspace.js']=update(bundle['workspace.js'],'failed=false;rec={rows:active?overlayMarketRows(rows,streamed):rows,at:Date.now()};','const merged=historyLoaded?retainChartHistory(rec?.rows,rows):rows;failed=false;rec={rows:active?overlayMarketRows(merged,streamed):merged,at:Date.now()};');
main=update(main,'id="gx-chart-range" class="visually-hidden"></p>','id="gx-chart-range" class="visually-hidden"></p><p id="market-history-note" class="fine" role="status"></p>');

bundle['workspace.js']=update(bundle['workspace.js'],'scanner.read(rows,intervals[timeframe]*60000)','scanner.read(closedDecisionRows(rows,intervals[timeframe]*60000,Date.now())||[],intervals[timeframe]*60000)');
bundle['workspace.js']=update(bundle['workspace.js'],"Connecting to Kraken","Connecting to the market feed");
main=update(main,'Opening BTC/USD and checking Kraken spot prices.','Opening BTC/USD and checking the market feed.');
main=update(main,'id="installed-update-note" role="status"></p>','id="installed-update-note" role="status"></p><details id="gx-source-credits"><summary>Data Sources &amp; Licences</summary><p>Crypto spot quotes and candles: Kraken. FX coverage where available: biquote. A market uses one venue at a time. Chart history starts where verified data is available; no missing candles are invented.</p></details>');
for(const name of Object.keys(bundle).filter(n=>n.endsWith('.js'))){
 bundle[name]=bundle[name].replace(/(['"])\.\/(live-feed|stream)\.js(?:\?v=[^'"]+)?\1/g,(_all,q,mod)=>q+'./'+mod+'.js'+rev+q);
}


let original=update(legacy,'<main>\n<div class="gx-private"','<main>\n<p class="gx-control-note"><a href="/" class="gx-sheet-button">Back to new GRACEX</a></p><div class="gx-private"').replace("VERSION='2026.12.07.20'","VERSION='"+version+"'");
const findRuntime=s=>s.match(/<script id="gx-oneview-runtime">([\s\S]*?)<\/script>/)?.[1];
const cspHash=s=>createHash('sha256').update(findRuntime(s)).digest('base64');
original=update(original,"'sha256-"+cspHash(legacy)+"'","'sha256-"+cspHash(original)+"'");
await writeFile(output+'/classic.html',original);
main=main.replace('src="/workspace/workspace.js"','src="/workspace/workspace.js?v='+version+'"');
await writeFile(output+'/index.html',main);
await writeFile(output+'/release.json',JSON.stringify({version,path:'index.html'})+'\n');
bundle['installed-controls.js']=await readFile('install-source/installed-controls.js','utf8');
delete bundle['index.html'];
for(const [path,body] of Object.entries(bundle)){
 assert.match(path,/^(?:data\/)?[A-Za-z0-9._-]+\.(?:html|css|js|json)$/);
 assert.ok(!/book-(lab|view)|technical-replay/.test(path),'Private research is not part of the installed workspace');
 const adjusted=path.endsWith('.js')?body.replaceAll("'./data/","'/workspace/data/"):body;
 const target=resolve(output,'workspace',path);
 await mkdir(dirname(target),{recursive:true});await writeFile(target,adjusted);
}
console.log('Built GRACEX '+version+' with the complete workspace and original practice route.');
