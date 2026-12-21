import test from 'node:test';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(p,'utf8');
test('same app origin, five tabs, same live account and private journal escape hatch',()=>{
 const main=read('build-public/index.html'), transport=read('build-public/workspace/robot-transport.js');
 for(const id of ['home-open','chart-open','watch-open','signals-open','paper-open'])assert.ok(main.includes('id="'+id+'"'),id);
 for(const path of ['/manifest.json','/phone-alerts.html','/workspace/workspace.js?v=2026.12.21.12','/workspace/installed-controls.js'])assert.ok(main.includes(path),path);
 assert.match(transport,/const LIVE='\/api\/robot'/);
 assert.doesNotMatch(transport,/\bgx-feed\b/);
 assert.match(read('build-public/workspace/robot-desk.js'),/gracex-open-signal/);
 assert.match(read('build-public/workspace/workspace.js'),/\/workspace\/data\/robot-snapshot.json/);
 assert.match(main,/font|workspace\.css/);
 assert.equal(JSON.parse(read('build-public/release.json')).version,'2026.12.21.12');
 assert.equal(JSON.parse(read('build-public/manifest.json')).start_url,'./index.html');
});
test('original engine, service worker and alert enrollment are retained without private research',()=>{
 const a=read('public/index.html'),b=read('build-public/classic.html');
 const runtime=s=>s.match(/<script id="gx-oneview-runtime">([\s\S]*?)<\/script>/)[1];
 assert.equal(runtime(a).replace("VERSION='2026.12.07.20'","VERSION='2026.12.21.12'"),runtime(b));
 assert.ok(b.includes("'sha256-"+createHash('sha256').update(runtime(b)).digest('base64')+"'"));
 assert.match(b,/data-page="journal"/);
 for(const file of ['gracex-sw.js','manifest.json'])assert.equal(read('public/'+file),read('build-public/'+file));
 for(const file of ['book-lab.js','book-view.js','technical-replay.js'])assert.equal(existsSync('build-public/workspace/'+file),false);
});

test('production design and opening are present without replacing live routes',()=>{
 const main=read('build-public/index.html'), ui=read('build-public/workspace/launch.js');
 const ids=['gx-intelligence-home','gx-launch','gx-account-sheet'];
 for(const id of ids)assert.equal(main.split('id="'+id+'"').length,2,id);
 assert.match(main,/GraceX <em>Superpower/);
 assert.ok(main.indexOf('/workspace/launch.js?v=')<main.indexOf('</head>'));
 assert.match(ui,/animationend/);
 assert.doesNotMatch(read('build-public/workspace/analysis-home.js'),/function opening/);
 assert.match(ui,/url.searchParams.has\('signal'\)/);
 assert.match(read('build-public/workspace/workspace.js'),/read:robot.powerTrace/);
});

test('study details can collapse without hiding the TrendWave reason',()=>{
 const html=read('build-public/index.html');
 assert.match(html,/<details id="gx-wave-studies" hidden>/);
 assert.match(html,/id="back-live" class="quiet" data-view="latest"[^>]*>Back to live<\/button>/);
 assert.ok(html.indexOf('id="home-live-title"')<html.indexOf('id="gx-home-markets-title"'));
});

test('opening runs once on fresh Home and never waits on the market feed',()=>{
 const script=read('build-public/workspace/launch.js');
 function boot({path='/',navigation='navigate',reduce=false,hidden=false,session}={}){
  const attr=new Set(),watch=new Map(),win=new Map(),timers=[];
  runInNewContext(script,{
   URL,location:{href:'https://example.test'+path},matchMedia:()=>({matches:reduce}),
   performance:{getEntriesByType:()=>[{type:navigation}]},
   document:{hidden,documentElement:{setAttribute:key=>attr.add(key),removeAttribute:key=>attr.delete(key)},addEventListener:(name,cb)=>watch.set(name,cb)},
   window:{addEventListener:(name,cb)=>win.set(name,cb)},setTimeout:(fn,ms)=>timers.push({fn,ms}),...(session?{sessionStorage:session}:{})
  });
  return {attr,watch,win,timers};
 }
 const start=boot();
 const store=new Map(),session={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
 assert.equal(boot({session}).attr.has('data-gx-opening'),true);
 assert.equal(boot({session}).attr.has('data-gx-opening'),false,'returning to the app in the same session does not replay the opening');
 assert.equal(start.attr.has('data-gx-opening'),true);
 start.watch.get('animationend')({target:{id:'elsewhere'},animationName:'gx-launch-release'});
 assert.equal(start.attr.has('data-gx-opening'),true);
 start.watch.get('animationend')({target:{id:'gx-launch'},animationName:'gx-launch-release'});
 assert.equal(start.attr.size,0);
 const fallback=boot();
 assert.equal(fallback.timers[0].ms,2000);
 fallback.timers[0].fn();
 assert.equal(fallback.attr.size,0);
 const departing=boot();
 departing.win.get('pagehide')();
 assert.equal(departing.attr.size,0);
 for(const state of [{reduce:true},{hidden:true},{navigation:'reload'},{navigation:'back_forward'},{path:'/index.html?signal=sample'},{path:'/#chart'}]) {
  const skipped=boot(state);
  assert.equal(skipped.attr.size,0,JSON.stringify(state));
  assert.equal(skipped.timers.length,0);
 }
});

test('Grace Obsidian preserves signal routes and gives quiet and unverified feeds distinct states',()=>{
 const html=read('build-public/index.html');
 for(const id of ['home-live-state','home-live-open','home-live-market','home-live-verdict','home-live-last','home-live-checks','signals-title'])assert.equal(html.split('id="'+id+'"').length,2,id);
 assert.match(html,/GRACE OBSIDIAN/);
 assert.match(html,/<details id="home-live-recent" hidden>/);
 const ui=read('build-public/workspace/workspace.js');
 assert.match(ui,/Scanning:'No active setup'/);
 assert.match(ui,/Unverified:'Feed unverified'/);
 assert.match(ui,/home-live-open'\)\.onclick=robot.openHomeSignal/);
 assert.match(read('build-public/workspace/obsidian-signal.css'),/prefers-reduced-motion:reduce/);
});

test('Obsidian install assets preserve Android app identity, start URL and push worker',()=>{
 const manifest=JSON.parse(read('build-public/manifest.json'));
 assert.deepEqual([manifest.name,manifest.short_name,manifest.id,manifest.start_url,manifest.scope,manifest.display,manifest.background_color],['GRACEX','GRACEX','./','./index.html','./','standalone','#090d10']);
 assert.deepEqual(manifest.icons.map(x=>x.src),['gx-obsidian-192.png','gx-obsidian-512.png']);
 for(const item of manifest.icons){
  const bytes=readFileSync('build-public/'+item.src),size=Number(item.sizes.split('x')[0]);
  assert.equal(bytes.subarray(1,4).toString(),'PNG');
  assert.equal(bytes.readUInt32BE(16),size);
  assert.equal(bytes.readUInt32BE(20),size);
 }
 assert.match(read('build-public/index.html'),/rel="icon" href="\/gx-obsidian-192\.png"/);
 assert.equal(read('build-public/gracex-sw.js'),read('public/gracex-sw.js'));
});

test('Grace Obsidian launch has a distinct core, link, and chart with a slower handoff',()=>{
 const html=read('build-public/index.html'),css=read('build-public/workspace/analysis-home.css');
 assert.match(html,/<strong class="gx-launch-name">Grace<span>X<\/span><\/strong>/);
 assert.match(css,/animation:gx-launch-release 1500ms/);
 assert.doesNotMatch(html,/id="gx-launch"[^>]+aria-live=/);
});

test('Account owns paper trading; Settings links use real saved controls',()=>{
 const main=read('build-public/index.html'),dock=main.match(/<nav class="bottom dock gx-destinations"[\s\S]*?<\/nav>/)[0];
 assert.doesNotMatch(dock,/paper-open|paper-count/);
 assert.equal((dock.match(/aria-controls=/g)||[]).length,4);
 const account=main.match(/<dialog id="gx-account-sheet"[\s\S]*?<\/dialog>/)[0];
 assert.match(account,/id="paper-open"/); assert.match(account,/Shared robot results are in Signals/);
 const settings=main.match(/<dialog id="gx-settings-sheet"[\s\S]*?<\/dialog>/)[0];
 for(const id of ['theme','gx-motion','gx-chart-room','gx-paper-privacy','gx-settings-watch','help-open'])assert.match(settings,new RegExp('id="'+id+'"'));
 assert.match(settings,/href="\/phone-alerts.html"/);
 assert.match(read('build-public/workspace/desk-account.js'),/desk.setPaperPrivacy/);
 assert.match(read('build-public/workspace/launch.js'),/gracex.motion.v1/);
});

test('one top-level home for each repeated shortcut; Help retains the simulation',()=>{
 const html=read('build-public/index.html'),home=html.match(/<main id="home-page"[\s\S]*?<\/main>/)?.[0],help=html.match(/<dialog id="help-sheet"[\s\S]*?<\/dialog>/)?.[0];
 assert.doesNotMatch(html,/id="(?:analyze-open|home-scan|home-signals|gx-history-personal)"/);
 assert.match(home,/id="gx-open-analysis"/);
 assert.match(home,/id="home-live-open"/);
 assert.doesNotMatch(home,/\/phone-alerts\.html|id="home-demo-chart"/);
 assert.match(help,/id="gx-help-demo"[\s\S]*?id="home-demo-chart"/);
 assert.equal((html.match(/href="\/phone-alerts\.html"/g)||[]).length,1);
 assert.equal((html.match(/href="\/classic\.html#journal"/g)||[]).length,0);
 const ui=read('build-public/workspace/workspace.js');
 assert.match(ui,/if\(event.currentTarget.open\)loadHelpDemo\(/);
});

test('Superpower separates real decision evidence, confirmed alerts and paper fills',async()=>{
 const js=read('build-public/workspace/superpower.js');
 const {traceStatus,closedGraph}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
 const now=1_800_000_000_000,at=now-1200,ready={checked:true,fresh:true};
 const bar=(time,open=10)=>({time,open,high:open+1,low:open-1,close:open+.5});
 const saved={enabled:true,lastScan:at,interval:'5m',scans:[{symbol:'ETHUSD',checked_at:at,state:'ready',detail:'1h must confirm the selected direction.'}],preview:{symbol:'ETHUSD',checkedAt:at,interval:'5m',candles:[bar(at-610000),bar(at-310000),bar(at-10000)]}};
 const scan=traceStatus(saved,ready,now);
 assert.equal(scan.title,'Check complete');
 assert.match(scan.reason,/1h chart did not confirm/);
 assert.equal(closedGraph(scan.candles).length,2);
 assert.equal(traceStatus({...saved,preview:{...saved.preview,symbol:'BTCUSD'}},ready,now).candles,null);
 assert.equal(traceStatus(saved,{...ready,fresh:false},now).state,'offline');
 assert.equal(traceStatus(saved,ready,now+360000).symbol,undefined);
 assert.equal(traceStatus({...saved,enabled:false},ready,now).state,'paused');
 const signal={id:'shared',symbol:'ETHUSD',createdAt:at,status:'confirmed',entered:true};
 assert.equal(traceStatus({...saved,signals:[signal]},ready,now).state,'confirmed');
 assert.equal(traceStatus({...saved,signals:[signal],trades:[{id:'shared',symbol:'ETHUSD',openedAt:new Date(at).toISOString(),automatic:true}]},ready,now).state,'filled');
 assert.equal(traceStatus({...saved,signals:[{...signal,test:true}]},ready,now).state,'checked');
 assert.equal(traceStatus({...saved,activeWatches:[{symbol:'ETHUSD',createdAt:at,expiresAt:now+1000}]},ready,now).state,'watch');
 assert.equal(traceStatus({...saved,scans:[{...saved.scans[0],state:'feed_error'}]},ready,now).state,'unverified');
});

test('Signals keeps contextual evidence without duplicating Intelligence navigation',()=>{
 const html=read('build-public/index.html'),w=read('build-public/workspace/workspace.js');
 assert.doesNotMatch(html,/id="(?:strategy-tech|strategy-security|tech-open-signals|gx-history-robot|home-logo)"/);
 assert.doesNotMatch(w,/uxButton\('Open Signals'/);
 assert.match(html,/id="gx-open-analysis"/);
 const sig=html.match(/<main id="signals-page"[\s\S]*?<\/main>/)?.[0];
 assert.match(sig,/id="gx-active-watch-button"/);
 assert.match(sig,/data-signal-view="history"/);
 assert.match(read('build-public/workspace/robot-desk.js'),/Open chart/);
 assert.match(read('build-public/workspace/desk-account.js'),/config\.open=true/);
 assert.match(read('build-public/workspace/robot-desk.js'),/learningEvidencePanel/);
});

test('Chart has one market-scoped paper ticket and the original journal link is gone',()=>{
 const html=read('build-public/index.html'),w=read('build-public/workspace/workspace.js');
 assert.match(html,/id="chart-buy"/); assert.match(html,/id="chart-sell"/);
 assert.doesNotMatch(html,/id="(?:chart-buy-ticket|chart-sell-ticket|chart-resume-draft|chart-paper-account)"/);
 assert.doesNotMatch(html,/href="\/classic.html#journal"/);
 assert.match(w,/desk.openTicket\(undefined,side\)/);
 assert.match(html,/id="gx-signal-chart-live" hidden/);
 assert.match(read('build-public/workspace/desk-watch-ui.js'),/openMarket\(symbol,'5m'\)/);
 assert.match(read('build-public/workspace/robot-desk.js'),/else if\(hasChart\)signalChart\.show\(r\)/);
});

test('Automatic chart check rejects missing, stale and open candles',async()=>{
 const load=async file=>import('data:text/javascript;base64,'+Buffer.from(read('build-public/workspace/'+file)).toString('base64'));
 const {chartContextCheck}=await load('compact-chart.js'),{recentMarketRange}=await load('market-read.js');
 const now=1_800_000_030_000,period=300000,edge=Math.floor(now/period)*period;
 const bar=time=>({time,open:10,close:11,high:12,low:9,trades:1});
 const frame={rows:[bar(edge-2*period),bar(edge-period),{...bar(edge),isOpen:true}],at:now-1000},opts={period,range:recentMarketRange,now};
 assert.equal(chartContextCheck(frame,opts).closedAt,edge);
 assert.equal(chartContextCheck({...frame,at:now-40000},opts).state,'unverified');
 assert.equal(chartContextCheck({at:null,rows:frame.rows},opts).state,'waiting');
 assert.equal(chartContextCheck(frame,{...opts,failed:true}).state,'unverified');
 assert.equal(chartContextCheck({...frame,rows:frame.rows.slice(0,1)},opts).state,'unverified');
 const html=read('build-public/index.html'),w=read('build-public/workspace/workspace.js');
 assert.match(html,/<span id="work-check" class="gx-chart-check-badge">Auto/);
 assert.match(html,/id="chart-buy"[^>]*>Buy/);assert.match(html,/id="chart-sell"[^>]*>Sell/);
 assert.match(html,/class="gx-order-mode">Simulation/);
 assert.doesNotMatch(w,/runWorkCheck\(/);
});

test('Level approval sits inside the chart by its handle and uses fixed stop/target colors',async()=>{
 const html=read('build-public/index.html'),chart=read('build-public/workspace/chart.js');
 assert.match(html,/<div class="chart-well">[\s\S]*?id="market-chart"[\s\S]*?id="inline-edit"[\s\S]*?id="gx-chart-ohlc"/);
 assert.match(chart,/key==='stop'\?'var\(--gx-stop-level,#ff858f\)'\:'var\(--gx-target-level,#76e6b5\)'/);
 const {levelApprovalPoint}=await import('data:text/javascript;base64,'+Buffer.from(read('build-public/workspace/level-mark.js')).toString('base64'));
 const base={host:{left:8,top:60},chart:{left:10,top:65,width:320,height:240},width:80,height:40};
 assert.deepEqual(levelApprovalPoint({...base,marker:{left:278,top:155,width:12,height:12}}),{left:184,top:81,nudge:'center'});
 assert.deepEqual(levelApprovalPoint({...base,marker:{left:278,top:65,width:12,height:12}}),{left:184,top:9,nudge:'below'});
 assert.equal(levelApprovalPoint({...base,marker:{left:278,top:400,width:12,height:12}}),null);
});

test('Level P&L uses the saved paper risk, side and privacy setting',async()=>{
 const {levelProfitPreview}=await import('data:text/javascript;base64,'+Buffer.from(read('build-public/workspace/level-mark.js')).toString('base64'));
 const p={side:'long',entry:100,risk:5,paperRiskUsd:25};
 assert.deepEqual(levelProfitPreview(p,110),{amount:'+$50.00',risk:'+2.00R',tone:'profit'});
 assert.deepEqual(levelProfitPreview(p,95),{amount:'-$25.00',risk:'-1.00R',tone:'loss'});
 assert.deepEqual(levelProfitPreview({...p,side:'short'},90),{amount:'+$50.00',risk:'+2.00R',tone:'profit'});
 assert.equal(levelProfitPreview({...p,paperRiskUsd:undefined},95).amount,'-1.00R');
 assert.equal(levelProfitPreview(p,100).amount,'$0.00');
 assert.equal(levelProfitPreview(p,110,{hide:true}),null);
 assert.equal(levelProfitPreview({...p,risk:0},110),null);
});

test('On-chart P&L labels use verified live quotes for entry and keep position privacy',()=>{
 const chart=read('build-public/workspace/chart.js'),w=read('build-public/workspace/workspace.js');
 assert.match(chart,/action\?price:name==='ENTRY'&&isLatest\?paperQuote:null/);
 assert.match(chart,/workspace&&!hidePayoff&&position\?\.status==='OPEN'/);
 assert.match(chart,/'data-level-pnl':name/);
 assert.match(w,/paperQuote:getQuote\(\)/);
});

test('the chart timeframe rail shows each supported period once and restores the selection',async()=>{
 const {intervals}=await import('./build-public/workspace/live-feed.js');
 const html=read('build-public/index.html');
 const keys=[...html.matchAll(/data-chart-time="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(keys,['1m','5m','15m','45m','1h','4h','1d']);
 assert.deepEqual(keys,Object.keys(intervals));
 assert.equal(intervals['45m'],45);
 assert.equal(intervals['1d'],1440);
 assert.match(html,/id="gx-fit-chart"[^>]+aria-pressed="true"/);
});

test('45-minute candles use complete native components and never fill gaps',async()=>{
 const {group45Candles,fetchCandles}=await import('./build-public/workspace/live-feed.js');
 const step=900000,start=Math.floor(Date.UTC(2026,11,7)/2700000)*2700000;
 const rows=Array.from({length:9},(_,i)=>({time:start+i*step,open:100+i,high:102+i,low:99+i,close:101+i,volume:5,trades:3,isOpen:i===8}));
 assert.deepEqual(group45Candles(rows,start+8*step+10),[
  {time:start,open:100,high:104,low:99,close:103,volume:15,trades:9,isOpen:false},
  {time:start+3*step,open:103,high:107,low:102,close:106,volume:15,trades:9,isOpen:false},
  {time:start+6*step,open:106,high:110,low:105,close:109,volume:15,trades:9,isOpen:true},
 ]);
 assert.deepEqual(group45Candles(rows.filter((_,i)=>i!==1&&i!==7),start+8*step+10).map(r=>r.time),[start+3*step]);
 const fetcher=async submitted=>{
  assert.equal(new URL(submitted).searchParams.get('interval'),'15');
  return {ok:true,json:async()=>({error:[],result:{pair:rows.map(r=>[r.time/1000,r.open,r.high,r.low,r.close,0,r.volume,r.trades])}})};
 };
 assert.equal((await fetchCandles('BTCUSD','45m',{fetcher,now:()=>start+8*step+10})).length,3);
});

test('the live chart limits extra right space to two candles',async()=>{
 const {gestureViewport,chartGeometry}=await import('./build-public/workspace/chart.js');
 const rows=Array.from({length:100},(_,i)=>({time:i*60000,open:100,high:105,low:95,close:101}));
 const bounded=gestureViewport(rows.length,30,100,1,.5,.5,15,100,true);
 const free=gestureViewport(rows.length,30,100,1,.5,.5,15,100,true,true);
 assert.equal(bounded.end,100);assert.equal(free.end,102);
 const before=chartGeometry(rows,390,260,30);
 const after=chartGeometry(rows,390,260,30,free.end,{min:before.min,max:before.max},0,false,true);
 assert.equal(after.visible.at(-1),rows.at(-1));assert.equal(after.visible.length,28);
 assert.ok(after.x(after.visible.length-1)<before.x(before.visible.length-1));
 assert.equal(after.dx,before.dx);assert.equal(after.min,before.min);
});

test('installed refresh, activity and watchlist retain independent app actions',async()=>{
 const main=read('build-public/index.html'),ws=read('build-public/workspace/workspace.js');
 const gesture=read('build-public/workspace/gesture-refresh.js'),css=read('build-public/workspace/workspace.css');
 const {refreshPull}=await import('./install-source/gesture-refresh.js');
 assert.equal(refreshPull(90,25),0);assert.equal(refreshPull(0,-60),0);assert.equal(refreshPull(0,90)<49,true);assert.equal(refreshPull(12,115)>=49,true);
 assert.doesNotMatch(ws,/timeframePicker/);
 assert.match(gesture,/scrollY>1/);assert.match(gesture,/touchcancel/);assert.match(gesture,/\.plot,\.chart-well/);
 assert.match(ws,/Promise\.allSettled\(\[refresh\(\),robot\.update\(\),updateDayRange\(true\)\]\)/);
 assert.doesNotMatch(css,/\.dock\s*>?\s*button:last-child/);
 assert.ok(main.indexOf('id="signal-body"')<main.indexOf('id="gx-trial"'));
 assert.match(read('build-public/workspace/desk-watch-ui.js'),/stars\.length\?selected:STARTER_MARKETS/);
 assert.match(read('build-public/workspace/superpower.css'),/gx-power-breathe/);
});

test('resistance uses confirmed closed swing highs and skips an unverified gap',async()=>{
 const {swingResistance}=await import('./install-source/resistance.js');
 const step=60000,start=1796724000000;
 const rows=[101,103,110,105,103,106,118,103,102,130].map((high,i)=>({time:start+i*step,high,close:100,isOpen:i===9,trades:2}));
 assert.deepEqual(swingResistance(rows,step,start+10*step).map(r=>r.price),[110,118]);
 assert.deepEqual(swingResistance(rows,step,start+8*step).map(r=>r.price),[110]);
 assert.deepEqual(swingResistance(rows.filter((_,i)=>i!==7),step,start+10*step).map(r=>r.price),[110]);
 const html=read('build-public/index.html');assert.match(html,/id="gx-resistance"[^>]+aria-pressed="false"/);
 assert.match(read('build-public/workspace/paper-desk.js'),/quoteForPaper\(p\.market,\{liveOnly:true\}\)/);
});

test('the update check knows its own release version, so it never offers the installed version again', async () => {
  const { readFileSync } = await import('node:fs');
  const release = JSON.parse(readFileSync('build-public/release.json', 'utf8')).version;
  const controls = readFileSync('build-public/workspace/installed-controls.js', 'utf8');
  assert.ok(controls.includes("const version='" + release + "';"), 'installed-controls.js must carry ' + release);
  assert.ok(!controls.includes('__GRACEX_VERSION__'));
});

test('Home carries the GraceX Intelligence card fed by the shared robot feed',async()=>{
 const {readFile}=await import('node:fs/promises');
 const main=await readFile('build-public/index.html','utf8');
 assert.ok(main.includes('/workspace/live-intel.js?v=2026.12.21.12'));
 assert.ok(main.includes('/workspace/tab-motion.js?v=2026.12.21.12'));
 const desk=await readFile('build-public/workspace/robot-desk.js','utf8');
 assert.ok(desk.includes("dispatchEvent(new CustomEvent('gx-robot-data'"));
});

test('in-app Trading Desk extends Home and preserves all workspace routes',()=>{
 const root=read('build-public/index.html');
 assert.ok(root.includes('/workspace/cockpit.js?v=2026.12.21.12'));
 assert.ok(root.includes('/workspace/cockpit-flight.js?v=2026.12.21.12'));
 assert.ok(root.includes('GRACEX Trading Machine')&&root.includes('gxc-flight-line'));
 assert.ok(root.includes("gxc-screen")&&root.includes("gxm-terminal"));
 assert.ok(!root.includes('/workspace/manager-corner.js'));
 const home=root.slice(root.indexOf('<main id="home-page"'),root.indexOf('<main id="chart-page"'));
 for(const id of ['home-title','gx-cockpit','gxc-price','gxc-levels','gxc-reason','gxc-events','gxc-go-live','gxc-follow','gxc-tape','gxc-journal-clock','gxc-flight-line','gxc-focus-context','gxc-replay','gx-home-market-list'])assert.equal(home.split('id="'+id+'"').length,2,id);
 for(const id of ['home-open','chart-open','signals-open','watch-open'])assert.equal(root.split('id="'+id+'"').length,2,id);
});

test('Robot Focus follows an actual open paper position, then a fresh setup, else a stable market',async()=>{
 const {createRequire}=await import('node:module');
 const {focus}=createRequire(import.meta.url)('./install-source/cockpit-focus.js');
 const now=2_000_000;
 const base={enabled:true,scannerDown:false,lastReadyScan:now-1000,trades:[],
  scans:[{symbol:'ETHUSD',state:'ready',checked_at:now-10},{symbol:'BTCUSD',state:'ready',checked_at:now-20}],signals:[]};
 assert.equal(focus(base,'BTCUSD',now).symbol,'BTCUSD');
 const setup={id:'a',symbol:'ETHUSD',strategy:'trinity',entered:false,status:'confirmed',expiresAt:now+3000,createdAt:now-1000};
 assert.equal(focus({...base,signals:[setup]},'BTCUSD',now).stage,'setup');
 const open={id:'b',symbol:'SOLUSD',strategy:'trinity',automatic:true,status:'OPEN',fillAt:now-1000,realOrders:false};
 assert.equal(focus({...base,signals:[setup],trades:[open]},'BTCUSD',now).symbol,'SOLUSD');
 assert.equal(focus({...base,signals:[setup],trades:[{...open,realOrders:true}]},'BTCUSD',now).symbol,'ETHUSD');
 assert.equal(focus({...base,scannerDown:true,signals:[setup]},'BTCUSD',now).symbol,'BTCUSD');
 assert.equal(focus({...base,signals:[{...setup,expiresAt:now-1}]},'BTCUSD',now).symbol,'BTCUSD');
 assert.equal(focus({...base,trades:[{...open,fillAt:now+1}]},'BTCUSD',now).symbol,'BTCUSD');
});

test('Home studies use the installed Trinity algorithm and require consecutive closed data',async()=>{
 const {visualStudy,verifiedFrame,chartFrames}=await import('./build-public/workspace/cockpit-study.js');
 const {liveView,trinityRead,STEP}=await import('./build-public/workspace/trinity.js');
 const now=STEP['4h']*200;
 const mk=tf=>Array.from({length:121},(_,i)=>({time:now+(i-120)*STEP[tf],open:200+i,high:202+i,low:199+i,close:201+i,volume:200+i}));
 const bars=mk('1m'),frames=Object.fromEntries(Object.keys(chartFrames).map(tf=>[tf,mk(tf)]));
 assert.equal(verifiedFrame(bars,STEP['1m'],now).length,120);
 const ready=visualStudy({bars,frames,now,mark:320});
 assert.equal(ready.high.high,321);
 assert.equal(ready.low.low,199);
 assert.equal(ready.lines.length,2);assert.ok(ready.lines[0].points.length);
 const all={...frames,'1m':bars};
 assert.deepEqual(ready.read,trinityRead(liveView(all,now),320));
 const incomplete=visualStudy({bars,frames:{...frames,'1h':frames['1h'].filter((_,i)=>i!==110)},now,mark:320});
 assert.equal(incomplete.read,null);assert.ok(incomplete.missing.includes('1h'));
 assert.equal(visualStudy({bars,frames,now,mark:null}).read,null);
 assert.match(read('build-public/index.html'),/gxc-study-caption/);
 assert.match(read('build-public/index.html'),/<canvas class="gxc-chart"[^>]*><\/canvas>\s*<svg class="gxc-flight-path"[^]*?<div class="gxc-pilot"/);
});
