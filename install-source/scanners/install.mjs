import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const update=(s,a,b)=>{assert.equal(s?.split(a).length,2,'Missing/ambiguous scanner anchor: '+a.slice(0,100));return s.replace(a,()=>b);};
export function installScanners({main,bundle,version}){
 assert.match(version,/^[0-9.]+$/);
 const tag=encodeURIComponent(version);
 main=update(main,'</head>','<link rel="stylesheet" href="/workspace/chart-scanners.css?v='+tag+'"></head>');
 main=update(main,'<button type="button" id="tools-open"',`<button type="button" class="gx-wave-toggle" id="gx-scanner-pick" aria-pressed="false" aria-controls="gx-scanner-note">GraceX Flow</button><button type="button" id="tools-open"`);
 main=update(main,'  <div id="trade-strip"',`  <section id="gx-scanner-note" hidden aria-label="GraceX Flow chart analysis"><div class="gx-wave-head"><span id="gx-scanner-name">GraceX Flow</span><strong id="gx-scanner-state"></strong></div><dl id="gx-wave-plan" hidden><div><dt>Entry close</dt><dd id="gx-wave-entry"></dd></div><div><dt>Stop-loss</dt><dd id="gx-wave-stop"></dd></div><div><dt>TP1</dt><dd id="gx-wave-tp1"></dd></div><div><dt>TP2</dt><dd id="gx-wave-tp2"></dd></div></dl><p id="gx-scanner-reason"></p><div id="gx-wave-studies" hidden><div class="gx-wave-study-label">EMA momentum · RSI 14 · Stochastic 14</div><svg id="gx-wave-study-svg" viewBox="0 0 320 88" role="img" aria-label="GraceX Flow momentum, RSI and stochastic studies"></svg></div><details id="gx-wave-checks" hidden><summary>Checks</summary><p id="gx-wave-check-text"></p></details></section>
  <div id="trade-strip"`);
 const add=(name,str)=>{assert.ok(!Object.hasOwn(bundle,name),'Duplicate scanner asset '+name);bundle[name]=str;};
 add('chart-scanners.css',source('scanners.css'));
 add('trendwave.js',source('trendwave.js'));
 add('patterns.js',source('patterns.js'));
 add('wave-visuals.js',source('wave-visuals.js'));
 add('scanner-layer.js',source('chart-layer.js'));
 add('strategies.js',source('strategies.js'));
 add('scanner-proof.js',source('scanner-proof.js'));
 add('presets.js',source('presets.js'));
 add('highwin.js',source('highwin.js'));
 add('highwin-proof.js',source('highwin-proof.js'));
 add('scanner-control.js',source('control.js').replace("'./trendwave.js'","'./trendwave.js?v="+tag+"'").replace("'./patterns.js'","'./patterns.js?v="+tag+"'").replace("'./wave-visuals.js'","'./wave-visuals.js?v="+tag+"'").replace("'./strategies.js'","'./strategies.js?v="+tag+"'").replace("'./scanner-proof.js'","'./scanner-proof.js?v="+tag+"'").replace("'./presets.js'","'./presets.js?v="+tag+"'").replace("'./highwin.js'","'./highwin.js?v="+tag+"'").replace("'./highwin-proof.js'","'./highwin-proof.js?v="+tag+"'"));
 let work="import {bindChartScanner} from './scanner-control.js?v="+tag+"';\n"+bundle['workspace.js'];
 work=update(work,'const resume=createResumeStore(storage);','const resume=createResumeStore(storage);\nconst scanner=bindChartScanner(document,()=>{if(rec?.rows)chart(rec.rows);},storage);');
 work=update(work,'function describe(kind,msg){','function describe(kind,msg){\n if(scanner.feed(kind)&&rec?.rows)chart(rec.rows);');
 work=update(work,' const paper=desk.options();',' const paper=desk.options(),scannerOverlay=scanner.read(rows,intervals[timeframe]*60000);');
 work=update(work,'workspace:true,volume,gutter:','workspace:true,scannerOverlay,volume,gutter:');
 work=update(work," const k=market+':'+timeframe;"," const k=market+':'+timeframe;scanner.reset(k);");

 bundle['workspace.js']=work;
 let chart="import {paintScannerLayer} from './scanner-layer.js?v="+tag+"';\n"+bundle['chart.js'];
 chart=update(chart,'guides=[],focusAt=null}={}){','guides=[],focusAt=null,scannerOverlay=null}={}){');
 chart=update(chart,'  if(ema)for(const [period,color]',`  if(typeof scannerOverlay==='function')paintScannerLayer(doc,svg,g,scannerOverlay(isLatest?Infinity:last.time),clipped['clip-path']);
  if(ema)for(const [period,color]`);
 bundle['chart.js']=chart;
 // One module identity for the chart store shared by paper, robot, and drawing tools.
 for(const name of Object.keys(bundle).filter(x=>x.endsWith('.js'))){
  bundle[name]=bundle[name].replace(/(['"])\.\/chart\.js(?:\?v=[^'"]+)?\1/g,(_all,q)=>q+'./chart.js?v='+tag+q);
 }
 return {main,bundle};
}
