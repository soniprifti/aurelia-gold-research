import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const swap=(s,a,b)=>{assert.equal(s.split(a).length,2,'Compact chart anchor: '+a.slice(0,75));return s.replace(a,()=>b);};
export async function installCompactChart({main,bundle,version}){
 const quick=main.match(/<div class="paper-quickbar" aria-label="Quick paper trading">[\s\S]*?<\/div>/)?.[0];assert.ok(quick);
 main=swap(main,quick,`<div class="gx-order-dock" aria-label="Simulated trading"><div class="gx-order-pill"><button type="button" id="chart-buy" class="quiet" aria-haspopup="dialog">Buy</button><button type="button" id="chart-sell" class="quiet" aria-haspopup="dialog">Sell</button></div><button type="button" class="quiet" id="chart-resume" hidden>Resume draft</button><span class="gx-order-mode">Simulation</span></div>`);
 main=swap(main,'<button type="button" id="work-check" class="quiet">Run check</button>','<span id="work-check" class="gx-chart-check-badge">Auto</span>');
 main=swap(main,'Read the recent closed candles.','Updates automatically from verified closed candles.');
 main=swap(main,'</head>','<link rel="stylesheet" href="/workspace/compact-chart.css?v='+version+'"></head>');
 bundle['compact-chart.css']=await readFile('install-source/compact-chart.css','utf8');
 bundle['compact-chart.js']=await readFile('install-source/compact-chart.js','utf8');
 let w=bundle['workspace.js'];
 w=swap(w,"import {workKey,runWorkCheck} from './work-check.js';","import {chartContextCheck} from './compact-chart.js?v="+version+"';");
 const a=w.indexOf('function paintChartDraft(){'),b=w.indexOf('paintChartDraft();\nlet visibleMarketRead',a);
 assert.ok(a>=0&&b>a);
 w=w.slice(0,a)+`function paintChartDraft(){
 const b=el('chart-resume'),draft=resume.draft(market);
 b.hidden=!draft;b.setAttribute('aria-label','Resume draft for '+marketName(market));
}
el('chart-resume').onclick=()=>{const draft=resume.draft(market);if(draft){selectMarket(draft.market,draft.interval);desk.resumeTicket(draft);}};
for(const [id,side] of [['chart-buy','long'],['chart-sell','short']])el(id).onclick=()=>desk.openTicket(undefined,side);
let workKey='';
function paintWorkJob(){
 if(document.hidden||pages?.current()!=='chart'||el('gx-regular-market-chart').hidden)return;
 const row=chartContextCheck(rec,{period:intervals[timeframe]*60000,failed,range:recentMarketRange}),sym=marketName(market),key=JSON.stringify([sym,timeframe,row]);
 if(key===workKey)return;workKey=key;
 const b=el('work-check'),stamp=el('work-job-time');
 el('work-job-title').textContent=sym+' · '+timeframe+' market check';
 b.dataset.check=row.state;b.textContent=row.state==='ready'?'Auto · current':row.state==='waiting'?'Auto · waiting':'Auto · unverified';
 stamp.hidden=row.state!=='ready';stamp.textContent=row.state==='ready'?'Candle closed '+date.format(row.closedAt)+' UTC · not a signal':'';
 el('work-job-result').textContent=row.state==='ready'?marketRangeLine(row)+' · Last close '+price.format(row.close):row.reason;
}
`+w.slice(b);
 w=swap(w,'startStream();void refresh();\n}\nfunction choose','startStream();paintWorkJob();void refresh();\n}\nfunction choose');
 w=swap(w,"finally{if(requesting===job){requesting=null;el('refresh-market').disabled=false;}}","finally{if(requesting===job){requesting=null;el('refresh-market').disabled=false;paintWorkJob();}}");
 w=swap(w," setInterval(()=>{if(!document.hidden){void updateDayRange();void refresh();}},12000);".trimStart(),"setInterval(()=>{if(!document.hidden){paintWorkJob();void updateDayRange();void refresh();}},12000);");
 bundle['workspace.js']=w;
 return main;
}
