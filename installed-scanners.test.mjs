import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {installScanners} from './install-source/scanners/install.mjs';
const script=name=>readFileSync(new URL('install-source/scanners/'+name,import.meta.url),'utf8');
const url=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const modelURL=url(script('model.js'));
const {scanOverlay,profiles}=await import(modelURL);
const {paintScannerLayer}=await import(url(script('chart-layer.js')));
const {bindChartScanner}=await import(url(script('control.js').replace('./scanner-model.js',modelURL)));
const start=Date.UTC(2026,10,23);
const candles=(step,n=85)=>Array.from({length:n},(_,i)=>{
 const p=100+Math.sin(i/2)*4+i/5;
 return {time:start+i*step,open:p-.5,high:p+.8,low:p-.9,close:p,trades:13,isOpen:false};
});
const profilesKeys=['trend','clean','pattern','reversal','range','session'];
test('all installed scanners work on each supported timeframe and have a separate visual grammar',()=>{
 assert.deepEqual(Object.keys(profiles),profilesKeys);
 for(const mins of [1,5,15,60,240]){
  const step=mins*60000,rows=candles(step);
  rows.at(-1).low-=10;
  const byKey=Object.fromEntries(profilesKeys.map(p=>[p,scanOverlay(p,rows,step)]));
  for(const [name,view] of Object.entries(byKey)){
   assert.equal(view.asOf,rows.at(-1).time,name);
   assert.ok(view.layers.length,name+': '+view.reason);
  }
  const kinds=name=>new Set(byKey[name].layers.map(l=>l.kind));
  assert.ok(kinds('trend').has('ribbon'));
  assert.ok(kinds('clean').has('zone')&&byKey.clean.layers.some(x=>x.tag==='mid'));
  assert.ok(byKey.pattern.layers.some(x=>x.shape==='dot'));
  assert.ok(kinds('reversal').has('pin'));
  assert.ok(byKey.range.layers.some(x=>x.tag==='range'));
  assert.ok(kinds('session').has('session'));
 }
});
test('open, empty, missing and future bars cannot decide a scanner check',()=>{
 const step=60000,rows=candles(step),open={time:rows.at(-1).time+step,open:111,close:999,low:108,high:1000,trades:40,isOpen:true};
 assert.deepEqual(scanOverlay('range',[...rows,open],step),scanOverlay('range',rows,step));
 assert.equal(scanOverlay('range',[...rows,{...open,trades:0,isOpen:false}],step).state,'Unverified');
 assert.equal(scanOverlay('range',[...rows,{...open,time:open.time+step}],step).state,'Unverified');
 assert.equal(scanOverlay('clean',rows.filter((_,i)=>i!==80),step).state,'Unverified');
 const end=70;
 assert.deepEqual(scanOverlay('pattern',rows,step,rows[end].time),scanOverlay('pattern',rows.slice(0,end+1),step));
 assert.equal(scanOverlay('session',candles(86400000),86400000).state,'Unavailable on this period');
 assert.equal(scanOverlay('metals',rows,step),null);
});
test('breakout marks require a completed close, and keep range distinct from entry body',()=>{
 const step=300000,rows=candles(step),out=rows.at(-1);
 Object.assign(out,{open:115,close:145,high:146,low:114});
 const clean=scanOverlay('clean',rows,step),range=scanOverlay('range',rows,step);
 assert.equal(clean.state,'Break observed');assert.ok(clean.layers.some(r=>r.shape==='diamond'));
 assert.equal(range.state,'Break observed');assert.ok(range.layers.some(r=>r.shape==='triangle'));
 Object.assign(out,{open:144,close:145,high:146,low:114});
 assert.equal(scanOverlay('clean',rows,step).state,'Weak break');
 assert.equal(scanOverlay('range',rows,step).state,'Break observed');
});
class Node{
 constructor(tag){this.tag=tag;this.attrs={};this.children=[];this.dataset={};this.listeners={};this.textContent='';this.value='';}
 setAttribute(k,v){this.attrs[k]=v;}
 append(child){this.children.push(child);}
 addEventListener(k,f){this.listeners[k]=f;}
}
test('the chart SVG overlay is clipped and cannot intercept scroll or touch',()=>{
 const svg=new Node('svg'),rows=candles(60000),doc={createElementNS:(_,tag)=>new Node(tag)};
 const view={visible:rows.slice(-32),x:i=>i*5,dx:5,y:p=>145-p,top:0,bottom:100};
 paintScannerLayer(doc,svg,view,scanOverlay('trend',rows,60000),'url(#plot)');
 assert.equal(svg.children.length,1);
 const layer=svg.children[0];assert.equal(layer.attrs['pointer-events'],'none');assert.equal(layer.attrs['clip-path'],'url(#plot)');
 assert.ok(layer.children.some(n=>n.tag==='polygon')&&layer.children.some(n=>n.tag==='polyline'));
});
test('picker remains blank on offline data, and refresh stays on the selected scanner',()=>{
 const nodes=new Map(),doc={getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Node('p'));return nodes.get(id);}},step=60000,rows=candles(step);
 let saved='range',draws=0;
 const pick=doc.getElementById('gx-scanner-pick'),status=()=>doc.getElementById('gx-scanner-state').textContent;
 const scanner=bindChartScanner(doc,()=>draws++,{getItem:()=>saved,setItem:(_,v)=>saved=v});
 assert.equal(pick.value,'range');
 const read=scanner.read(rows,step);
 assert.equal(read(Infinity),null);
 assert.match(status(),/Waiting/);
 scanner.feed('live');
 assert.equal(read(Infinity).profile,'range');
 assert.equal(read(rows.at(-10).time).asOf,rows.at(-10).time);
 assert.match(status(),/earlier/);
 pick.value='trend';pick.listeners.change();assert.equal(saved,'trend');assert.equal(draws,1);
 scanner.feed('unavailable');assert.equal(read(Infinity),null);assert.equal(status(),'Not verified');
});
test('installation patches the actual embedded workspace bundle and includes six choices',()=>{
 const raw=readFileSync(new URL('workspace-bundle.b64',import.meta.url),'utf8');
 const bundle=JSON.parse(gunzipSync(Buffer.from(raw.trim(),'base64')));
 const result=installScanners({main:bundle['index.html'],bundle,version:'2026.12.07.25'});
 const choices=[...result.main.match(/<select id="gx-scanner-pick"[\s\S]+?<\/select>/)[0].matchAll(/<option value="([^"]*)"/g)].map(m=>m[1]);
 assert.deepEqual(choices,['',...profilesKeys]);
 assert.match(bundle['chart.js'],/paintScannerLayer\(doc,svg,g,scannerOverlay/);
 assert.match(bundle['workspace.js'],/scanner\.read\(rows,intervals\[timeframe\]/);
 assert.match(bundle['workspace.js'],/\.\/chart\.js\?v=2026\.12\.07\.25/);
});

test('generated workspace modules use one chart-state module identity',()=>{
 const paths=['workspace.js','paper-desk.js','robot-desk.js','signal-chart-panel.js'];
 const uris=paths.flatMap(p=>[...readFileSync(new URL('./build-public/workspace/'+p,import.meta.url),'utf8').matchAll(/'\.\/chart\.js(\?v=[^']+)?'/g)].map(m=>m[0]));
 assert.ok(uris.length>=3);
 assert.equal(new Set(uris).size,1);
 assert.match(uris[0],/v=2026\.12\.07\.24/);
});
