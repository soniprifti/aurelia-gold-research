import {installChartRedesign} from './install-source/chart-redesign.mjs';
import {installGestureRefresh} from './install-source/gesture-refresh.mjs';
import {installClearChart} from './install-source/clear-chart.mjs';
import {installFreeChart} from './install-source/free-chart.mjs';
import {installLevelMark} from './install-source/level-mark.mjs';
import {installCompactChart} from './install-source/compact-chart.mjs';
import {installContextualTrade} from './install-source/contextual-trade.mjs';
import {installLearningEvidence} from './install-source/learning-evidence.mjs';
import {installUniqueRoutes} from './install-source/unique-routes.mjs';
import {installSuperpower} from './install-source/superpower-install.mjs';
import {installCleanDestinations} from './install-source/clean-destinations.mjs';
import {installDeskChart} from './install-source/desk-chart.mjs';
import {installDeskMotion} from './install-source/desk-motion.mjs';
import {installDeskWatch} from './install-source/desk-watch.mjs';
import {installDeskAccount} from './install-source/desk-account.mjs';
import {installObsidianSignal} from './install-source/obsidian-signal.mjs';
import {installTrustUX} from './install-source/trust-ux.mjs';
import {installAnalysisHome} from './install-source/analysis-home.mjs';
import {installScanners} from './install-source/scanners/install.mjs';
import {installTrial} from './install-source/trial-install.mjs';
import {installLiveIntel} from './install-source/live-intel.mjs';
import {installTouchFeel} from './install-source/touch-feel.mjs';
import {installTabMotion} from './install-source/tab-motion.mjs';
import {installScannerDeck} from './install-source/scanner-deck.mjs';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,rm,cp} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';

const output='build-public';
const version='2026.12.21.9';
const bundle=JSON.parse(gunzipSync(Buffer.from((await readFile('workspace-bundle.b64','utf8')).trim(),'base64'),{maxOutputLength:2_000_000}));
const update=(s,a,b)=>{assert.equal(s.split(a).length,2,'Missing or ambiguous workspace anchor: '+a.slice(0,80));return s.replace(a,()=>b);};
const legacy=await readFile('public/index.html','utf8');
assert.ok(legacy.includes("VERSION='2026.12.07.20'"));
await rm(output,{recursive:true,force:true});
await cp('public',output,{recursive:true});
const auxiliary='<link rel="stylesheet" href="/grace-utilities.css?v='+version+'"><script defer src="/grace-utilities.js?v='+version+'"></script>';
for(const page of ['phone-alerts.html','central.html','notification-setup.html']){
 const path=output+'/'+page;
 const html=await readFile(path,'utf8');
 await writeFile(path,update(html,'</head>',auxiliary+'</head>').replace('<body','<body class="gx-utility"'));
}

let main=bundle['index.html'];
main=main.replaceAll('href="./','href="/workspace/').replaceAll('src="./','src="/workspace/');
main=update(main,'<meta name="color-scheme" content="dark light">','<meta name="color-scheme" content="dark light"><meta name="theme-color" content="#090d10"><link rel="manifest" href="/manifest.json"><link rel="icon" href="/gx-obsidian-192.png">');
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
   host.append(paperPractice(node));
   host.append(node('h3','Robot paper results'));
   if(results.length){
    const list=node('div');list.className='gx-history-list';
    for(const p of results){
     const r=data.signals.find(r=>!isTest(r)&&executionRecord(r,[p]));
     list.append(tradeHistoryRow(p,{label:(p.demo?'DEMO · ':p.strategy==='trinity'?'TRINITY · ':'')+displaySymbol(p.symbol),robot:true,action:r?button('Chart',()=>signalChart.show(r)):null}));
    }
    host.append(list);
   }else if(online)host.append(node('p','No closed robot paper trades in this feed yet.'));
   host.append(node('h3','Archived signals'));
  }
  const rows=view==='history'?`);
bundle['robot-desk.js']=`import {paperPractice} from './practice-five.js?v=2';\n`+bundle['robot-desk.js'];
bundle['practice-five.js']=await readFile('install-source/practice-five.js','utf8');
// Demo trades are shown with a DEMO label and never counted.
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"data.trades.filter(r=>r.status==='OPEN'&&r.test!==true).length","data.trades.filter(r=>r.status==='OPEN'&&r.test!==true&&r.demo!==true).length");
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"node('strong',(test?'PRIVATE TEST · ':'')+","node('strong',(test?'PRIVATE TEST · ':'')+(value.demo?'DEMO · ':value.strategy==='trinity'?'TRINITY · ':'')+");
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"const levels=valid?{...prices,status:'OPEN',label:watch?'TRIGGER':'ENTRY'}:null;","const levels=valid?{...prices,status:'OPEN',label:watch?'TRIGGER':value.demo?'DEMO ENTRY':'ENTRY'}:null;");
for(const name of ['paper-desk','robot-desk','workspace-state']){
 const anchor="'./"+name+".js'";
 bundle['workspace.js']=update(bundle['workspace.js'],anchor,"'./"+name+".js?v=24'");
}

main=installTrial({main,bundle,version}).main;
main=installScanners({main,bundle,version}).main;
main=await installAnalysisHome({main,bundle,version});
main=await installTrustUX({main,bundle,version});
main=await installObsidianSignal({main,bundle,version});
main=await installDeskChart({main,bundle,version});
main=await installDeskMotion({main,bundle,version});
main=await installDeskWatch({main,bundle,version});
main=await installDeskAccount({main,bundle,version});
main=installCleanDestinations({main,bundle,version});
main=await installSuperpower({main,bundle,version});
main=installUniqueRoutes({main,bundle,version});
main=await installLearningEvidence({main,bundle,version});
main=await installContextualTrade({main,bundle,version});
main=await installCompactChart({main,bundle,version});
main=await installLevelMark({main,bundle,version});
main=installFreeChart({main,bundle,version});
main=installClearChart({main,bundle});
main=installGestureRefresh({main,bundle,version});
main=installChartRedesign({main,bundle,version});
main=await installLiveIntel({main,bundle,version});
main=await installTouchFeel({main,bundle,version});
main=await installTabMotion({main,bundle,version});
// Chart is always live: 10s after the last touch, scroll or zoom it returns to the newest candle with prices fitted.
bundle['chart.js']=update(bundle['chart.js'],"s.goLive=()=>{s.cancelGesture();s.anchor=null;s.phase=0;s.rightSpace=0;reset(false);};","s.goLive=()=>{s.cancelGesture();s.anchor=null;s.phase=0;s.rightSpace=0;reset(false);};\n    let liveTimer=null;const backToLive=()=>{clearTimeout(liveTimer);liveTimer=setTimeout(()=>{if(pointers.size)return backToLive();if(s.anchor!=null||s.manualPrice!=null||s.phase||s.rightSpace)s.goLive();},10000);};\n    for(const type of ['pointerup','pointercancel','wheel'])container.addEventListener(type,backToLive,{passive:true});");
main=await installScannerDeck({main,bundle,version});
const homeStart=main.indexOf('<main id="home-page"');
const homeInner=main.indexOf('>',homeStart)+1;
const homeEnd=main.indexOf('</main>',homeInner);
assert.ok(homeStart>=0&&homeInner>homeStart&&homeEnd>homeInner);
const cockpit=await readFile('install-source/cockpit.html','utf8');
const oldHome=update(main.slice(homeInner,homeEnd),'id="home-title"','id="gx-classic-home-title"');
main=main.slice(0,homeInner)+cockpit+'<details class="gxc-guide"><summary>Market overview and guides</summary>'+oldHome+'</details>'+main.slice(homeEnd);
main=update(main,'</head>','<link rel="stylesheet" href="/workspace/cockpit.css?v='+version+'"><script defer src="/workspace/cockpit-focus.js?v='+version+'"></script><script type="module" src="/workspace/cockpit.js?v='+version+'"></script><script defer src="/workspace/cockpit-orbit.js?v='+version+'"></script><script defer src="/workspace/cockpit-flight.js?v='+version+'"></script></head>');
bundle['cockpit.js']=(await readFile('install-source/cockpit.js','utf8')).replace("'./cockpit-study.js'","'./cockpit-study.js?v="+version+"'");
bundle['cockpit-study.js']=(await readFile('install-source/cockpit-study.js','utf8')).replace("'./trinity.js'","'./trinity.js?v="+version+"'");
bundle['cockpit-focus.js']=await readFile('install-source/cockpit-focus.js','utf8');
bundle['cockpit-orbit.js']=await readFile('install-source/cockpit-orbit.js','utf8');
bundle['cockpit-flight.js']=await readFile('install-source/cockpit-flight.js','utf8');
bundle['cockpit.css']=await readFile('install-source/cockpit.css','utf8');
const cockpitChartBridge="window.addEventListener('gracex:cockpit-chart-request',e=>{const s=e.detail?.symbol;if(marketOK(s))chartMarket(s,timeframe);else navigate('chart',{focus:false});});";
bundle['workspace.js']=update(bundle['workspace.js'],"function selectMarket(",""+cockpitChartBridge+"\nfunction selectMarket(");



let original=update(legacy,'<main>\n<div class="gx-private"','<main>\n<p class="gx-control-note"><a href="/" class="gx-sheet-button">Back to new GRACEX</a></p><div class="gx-private"').replace("VERSION='2026.12.07.20'","VERSION='"+version+"'");
const findRuntime=s=>s.match(/<script id="gx-oneview-runtime">([\s\S]*?)<\/script>/)?.[1];
const cspHash=s=>createHash('sha256').update(findRuntime(s)).digest('base64');
original=update(original,"'sha256-"+cspHash(legacy)+"'","'sha256-"+cspHash(original)+"'");
original=update(original,'</body>','<link rel="stylesheet" href="/grace-utilities.css?v='+version+'"></body>').replace('<body','<body class="gx-archive"');
await writeFile(output+'/classic.html',original);
main=main.replace('src="/workspace/workspace.js"','src="/workspace/workspace.js?v='+version+'"');
// Release notes for this version go first, above the earlier notes.
// Open the notes by default so they show without a tap.
main=update(main,'<details class="release-details"><summary>What changed in this update','<details class="release-details" open><summary>What changed in this update');
main=update(main,'<summary>What changed in this update</summary>','<summary>What changed in this update</summary><p><strong>Version '+version+':</strong></p><ul>'
 +'<li>Robot Focus keeps the Trading Desk on an open paper position or a confirmed setup. Manual selection stays in your hands. No change to trade execution.</li></ul><p><strong>Version 2026.12.21.5:</strong></p><ul>'
 +'<li>Trading Desk redesign: the GX visual core, connected decision path and compact chart layout. The path responds to actual recorded robot actions; presentation only.</li></ul><p><strong>Version 2026.12.21.4:</strong></p><ul>'
 +'<li>The Trading Desk follows the selected market live and overlays recorded paper entries and exits. Back to live returns from historical trade review. Separate timestamps show market data, scan and ledger freshness.</li></ul><p><strong>Version 2026.12.21.3:</strong></p><ul>'
 +'<li>Home is now the GRACEX Trading Desk: actual paper results, a chart and price ladder, robot check reasons, and a tap-to-review journal. No change to the robot strategy, account data or alerts.</li></ul><p><strong>Version 2026.12.21.2:</strong></p><ul>'
 +'<li>Optional Manager corner tab: enabled only on a device that chooses it. The separate dashboard still requires owner sign-in. No robot, paper positions, or alert rules changed.</li></ul><p><strong>Version 2026.12.21.1:</strong></p><ul>'
 +'<li>Signals → Robot history now includes a separate 5-minute paper training session. Six hours of BTC/USD practice entries, followed by scoring. The first session remains visible. No real orders or changes to Trinity.</li>'
 +'<li>Paper robot review now records the entry quote, planned risk and modeled charge for new Trinity paper positions. Review separates costs, price losses and exits beyond the stop. It does not change entry or exit rules.</li></ul><p><strong>Version 2026.12.08.65:</strong></p><ul>'
 +'<li>New: GraceX Trinity is now the robot\'s only strategy, paper only, labelled TRINITY. Bias (15m, 30m, 1h Trending and Strong in one direction), Confirm (8 boxes: trend on 1m, 5m, 15m, 30m, 4h and price against the volume POC on 15m, 30m, 1h, plus volume) and Wave (Supertrend flip on 15m, 30m, 1h or 5m; entry line, invalidation and exits 1–5). No new trades while a high-impact news event for the coin\'s currency is still to come today. The chart shows the Bias panel, the 8 Confirm boxes, the Wave levels and the robot\'s label (PAPER, or SKIPPED with the reason).</li>'
 +'<li>Faster robot: it now watches the top 30 coins by 24-hour volume (refreshed hourly, plus any coin with an open trade; no forex, no stablecoins) and checks up to 5 coins per minute, so every coin is re-checked about every 6 minutes instead of every 1–2 hours.</li>'
 +'<li>Trading cost is back: backtests and every robot paper result subtract a 0.2% round trip. With cost, 21 of 360 market/timeframe combinations are proven (86 without cost). The robot opens paper trades only on markets proven with cost.</li>'
 +'<li>The old core rule, scanner entries, Demo mode and GraceX HighWin no longer open trades; trades already open are still managed to the end.</li>'
 +'<li>Every GraceX-vs-reference settings comparison is now counted as a trial in the proof\'s trial ledger (360 trials).</li>'
 +'<li>The robot now also trades scanner signals. When GraceX Flow, Sniper, Squeeze or Reversal fires on a coin and timeframe (5m, 15m or 1h) where that scanner passed its backtest, the robot opens a paper trade with a 2R target and sends the alert. Before, only the strict five-timeframe rule could open trades, so the Home signals rarely changed.</li>'
 +'<li>Scanner backtests now count price moves only, with no trading cost. 86 of 360 market/timeframe combinations are now proven (was 21), so more scanner signals show in full.</li>'
 +'<li>GraceX intelligence now follows your trading reference on every timeframe. EMA 9/21/50 on 1m–15m and 20/50/200 on 1h–4h, RSI 7/9/14 and MACD 6-13-5 / 8-17-5 / 12-26-9 by timeframe, stops at 1.5–2 ATR. The robot now also checks structure (the slow EMA), ADX/DMI trend strength, VWAP, RSI and volume against its 20-bar average, and confirms an entry only when the candle closes 0.1 ATR beyond the prior bar. A trade is skipped when the spread costs more than 20% of the risk. Backtest on 30 coins: losses roughly halved on 5m and 15m and cut by about 80% on 1h; 11 of 30 coins profitable on 1h (was 4).</li>'
 +'<li>Scanners now also run with the settings from your trading reference (EMA 21/50 up to 15m and 50/200 on 1h, RSI 9 on 5m, breakout volume 1.5×, swings 3 bars each side, minimum stop 1.3–1.5 ATR). Both settings were backtested on 30 coins × 5m/15m/1h; each market and timeframe uses the winner, shown in the status line as PDF settings or GraceX settings. Proven combinations went from 11 to 21.</li>'
 +'<li>Robot paper stops are now at least 5× the spread away (was 3×), so the spread costs at most 20% of the risk.</li>'
 +'<li>GraceX Flow now gives a signal on every trend change: Bull (EMA 20 crosses above EMA 50) is a Buy, Bear is a Sell, with stop and targets. Backtest redone: Flow is now proven on AAVE, ATOM and SUI 1h; elsewhere the signal is drawn faded as not proven.</li>'
 +'<li>No Back to live button: the chart is always live. After you scroll back it returns by itself 10 seconds after your last touch, so you have time to look at past trades.</li>'
 +'<li>The chart is always live: after you scroll back or zoom, it returns to the newest candle with prices fitted after you let go. It opens live and fitted too.</li>'
 +'<li>New opening: just the GraceX name, lighting up in about 1.5 seconds.</li>'
 +'<li>Pull down to refresh now reloads the whole app, like a browser refresh: newest version and fresh data, on the same page and market.</li>'
 +'<li>Changing pages now slides: tabs to the right come in from the right, tabs to the left from the left. The scan beam is gone.</li>'
 +'<li>Opening animation fixed: no stray dot, it is shorter, and the app appears after the splash clears instead of showing through it. It plays only when the app really starts, not when you come back from Settings or another app.</li>'
 +'<li>Each scanner now works only on the market whose chart is open. Picking Sniper on BTC does not change ETH or any other chart. Each market remembers its own scanner on every timeframe, and the status line names the market.</li>'
 +'<li>The robot now learns from every closed paper trade, per market. After a loss where price jumped past the stop, its next stop on that market is 1.5× wider. After 3 stops in a row it widens 1.2×. Wins ease it back. The widest is 4×.</li>'
 +'<li>Every paper stop is now at least 3× the market\'s spread away, so tiny stops on wide-spread pairs no longer get jumped.</li>'
 +'<li>No daily limit and no blocked markets: the robot keeps testing everything and records the real result of every trade.</li>'
 +'<li>Scanners now change the chart. Sniper draws EMA 55 and the middle band. Squeeze draws the Bollinger and Keltner channels, with gold dots while it is squeezing. Reversal draws EMA 50. Every scanner marks its past signals with ✓ (reached 2R first) or ✗ (stopped first).</li>'
 +'<li>Setups on markets where a scanner is not proven are still drawn, faded and labelled Not proven here · analysis only.</li>'
 +'<li>New slim scanner bar above the chart: four small glass chips with a sliding pill and one status line with the backtest result. It replaces the big cards. A gold dot marks a scanner proven on the open market.</li>'
 +'<li>Paper robot: the 2% daily loss pause is removed, so it keeps testing every signal.</li></ul>'
 +'<p><strong>Version 2026.12.08.53:</strong></p><ul>'
 +'<li>New GraceX Scanner Deck on Chart: swipe glass cards for GraceX Flow, Sniper, Squeeze and Reversal, and tap one to scan the chart with it. Tap it again to turn scanning off.</li>'
 +'<li>Every scanner was backtested on real candles from 30 crypto markets (5m, 15m and 1h), after costs. A scanner only shows an entry plan on a market and timeframe where it passed. Elsewhere its card says Not proven here, and signals stay hidden.</li>'
 +'<li>Each card shows its backtest win rate, profit factor, result in R and a small results curve, plus where it is proven.</li>'
 +'<li>TrendWave is now called GraceX Flow.</li>'
 +'<li>Home: the Superpower card repeated the Intelligence card, so it is gone. Intelligence now has a Scanners row and the Open Intelligence button.</li>'
 +'<li>Chart: removed the repeated Market analysis cards and the old scanner box under the chart.</li></ul>'
 +'<p><strong>Version 2026.12.08.52:</strong></p><ul>'
 +'<li>New tab animation: a glass pill glides between the bottom tabs, a GraceX scan line reads the new page, and its sections rise into place. It follows Day mode and turns off with Reduce motion.</li></ul>'
 +'<p><strong>Version 2026.12.08.51:</strong></p><ul>'
 +'<li>New GraceX Intelligence on Home: watch the robot replay its latest real scan on live candles, with a trend ribbon and Bull/Bear flips, then see its decision.</li>'
 +'<li>Active signals now show a ring of the timeframes that agree, so you can see several signals at once.</li>'
 +'<li>A live feed of the latest checks, with the time since the last good scan.</li>'
 +'<li>Chart: GraceX Flow scanning (formerly TrendWave) is on by default. Each chart opens with the robot\'s scan sweep, a stronger trend ribbon and Bull/Bear tags where the trend flips.</li>'
 +'<li>Chart: when GraceX Flow finds a setup, it draws the full trade plan: shaded risk and reward zones, stop loss, entry (Long or Short) and three targets, each with its price, R multiple and % distance.</li>'
 +'<li>Chart: each level updates as price moves, with ✓ Hit on targets reached and Stopped if the stop was touched.</li>'
 +'<li>The new Home card also follows Day mode.</li>'
 +'<li>Every button and tab now presses in, catches the light and ripples like water when you tap it.</li>'
 +'<li>Cleaner pages: no focus box around page titles, and calmer empty paper lists.</li></ul>'
 +'<p><strong>Version 2026.12.08.50:</strong></p><ul>'
 +'<li>These update notes now open automatically in Help, so you can read them without a tap.</li></ul>'
 +'<p><strong>Version 2026.12.08.49:</strong></p><ul>'
 +'<li>The scanner now covers the 100 most liquid markets (top crypto by trading volume and the major currency pairs), so each market is checked about every 2 hours instead of every 12.</li>'
 +'<li>No signal or paper trade when the bid/ask spread is too wide for a safe stop. This caused the recent large paper losses on exotic currency pairs.</li>'
 +'<li>Crypto data switches to Coinbase automatically when Kraken is unavailable.</li>'
 +'<li>Alert subscribers get a phone alert if the scanner stops working, and another when it recovers.</li>'
 +'<li>A missing 1-minute feed no longer blocks a signal, unless you selected 1m.</li>'
 +'<li>Fixed the update notice that kept appearing after updating.</li></ul><p><strong>Earlier updates:</strong></p>');
await writeFile(output+'/index.html',main);
await writeFile(output+'/release.json',JSON.stringify({version,path:'index.html'})+'\n');
bundle['installed-controls.js']=update(await readFile('install-source/installed-controls.js','utf8'),"'__GRACEX_VERSION__'","'"+version+"'");
delete bundle['index.html'];
for(const [path,body] of Object.entries(bundle)){
 assert.match(path,/^(?:data\/)?[A-Za-z0-9._-]+\.(?:html|css|js|json)$/);
 assert.ok(!/book-(lab|view)|technical-replay/.test(path),'Private research is not part of the installed workspace');
 const adjusted=path.endsWith('.js')?body.replaceAll("'./data/","'/workspace/data/"):body;
 const target=resolve(output,'workspace',path);
 await mkdir(dirname(target),{recursive:true});await writeFile(target,adjusted);
}
console.log('Built GRACEX '+version+' with the complete workspace and original practice route.');
