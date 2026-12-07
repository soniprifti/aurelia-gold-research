import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const update=(s,a,b)=>{assert.equal(s?.split(a).length,2,'Missing/ambiguous scanner anchor: '+a.slice(0,100));return s.replace(a,()=>b);};
export function installScanners({main,bundle,version}){
 assert.match(version,/^[0-9.]+$/);
 const tag=encodeURIComponent(version);
 main=update(main,'</head>','<link rel="stylesheet" href="/workspace/chart-scanners.css?v='+tag+'"></head>');
 main=update(main,'<button type="button" id="tools-open"',`<label class="gx-scanner-control"><span>Scanner</span><select id="gx-scanner-pick" aria-describedby="gx-scanner-legend"><option value="">Off</option><option value="trend">TrendWave</option><option value="clean">Clean Entry</option><option value="pattern">Pattern Map</option><option value="reversal">Reversal Lab</option><option value="range">Range Breakout</option><option value="session">Session Watch</option></select></label><button type="button" id="tools-open"`);
 main=update(main,'  <div id="trade-strip"',`  <p id="gx-scanner-note" hidden><strong id="gx-scanner-state"></strong><span id="gx-scanner-legend"></span><span id="gx-scanner-reason"></span></p><div id="gx-wave-studies" hidden></div>
  <div id="trade-strip"`);
 const add=(name,str)=>{assert.ok(!Object.hasOwn(bundle,name),'Duplicate scanner asset '+name);bundle[name]=str;};
 add('chart-scanners.css',source('scanners.css'));
 add('scanner-model.js',source('model.js'));
 add('scanner-layer.js',source('chart-layer.js'));
 add('scanner-control.js',source('control.js').replace("'./scanner-model.js'","'./scanner-model.js?v="+tag+"'"));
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
