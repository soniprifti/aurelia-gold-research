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
const waveURL=url(script('trendwave.js'));
const {trendWave,trendWaveChart}=await import(waveURL);
const patternURL=url(script('patterns.js'));
const {detectChartPattern}=await import(patternURL);
const visualsURL=url(script('wave-visuals.js'));
const {waveVisuals}=await import(visualsURL);
const {bindChartScanner}=await import(url(script('control.js').replace('./trendwave.js',waveURL).replace('./patterns.js',patternURL).replace('./wave-visuals.js',visualsURL).replace('./strategies.js',url(script('strategies.js'))).replace('./scanner-proof.js',url(script('scanner-proof.js'))).replace('./presets.js',url(script('presets.js'))).replace('./trinity.js',url(script('trinity.js')))));
const start=Date.UTC(2026,10,23);
const candles=(step,n=85)=>Array.from({length:n},(_,i)=>{
 const p=100+Math.sin(i/2)*4+i/5;
 return {time:start+i*step,open:p-.5,high:p+.8,low:p-.9,close:p,trades:13,isOpen:false};
});
const profilesKeys=['trend','clean','pattern','reversal','range','session'];
test('the retained internal scanner models work on each supported timeframe and have a separate visual grammar',()=>{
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
const setup=(step=60000,flip=false)=>{
 let u=4,close=100;
 const rand=()=>((u=(Math.imul(1664525,u)+1013904223)>>>0)/4294967296);
 const bars=Array.from({length:70},(_,i)=>{const open=close;close+=.19+(rand()-.5)*1.85;return {time:start+i*step,open,close,high:Math.max(open,close)+.26,low:Math.min(open,close)-.26,volume:100+rand()*15,trades:12};});
 const last=bars.at(-1);last.close=Math.max(...bars.slice(-9,-1).map(r=>r.high))+.19;last.high=last.close+.28;last.low=Math.min(last.open,last.close)-.2;last.volume=180;
 return flip?bars.map(r=>({...r,open:220-r.open,close:220-r.close,high:220-r.low,low:220-r.high})):bars;
};
test('TrendWave confirms BUY and SELL only at closed candles on every chart period with valid levels',()=>{
 for(const mins of [1,5,15,30,60,240,1440,10080]){
  const step=mins*60000;
  for(const dir of [1,-1]){
   const rows=setup(step,dir<0),b=rows.at(-1),m=trendWave(rows,step),s=m.signal;
   assert.equal(s.side,dir===1?'BUY':'SELL');assert.equal(s.confirmedAt,b.time+step);
   assert.equal(s.entry,b.close);assert.ok(dir*(s.entry-s.stop)>0);assert.ok(dir*(s.tp1-s.entry)>0&&dir*(s.tp2-s.tp1)>0);
   assert.equal(m.layers.length,1);assert.equal(m.layers[0].kind,'callout');assert.ok(m.checks.activity>=1.2);
   assert.equal(trendWave([...rows.slice(0,-1),{...b,isOpen:true}],step).signal,null);
   assert.equal(trendWave(rows,step,b.time-step).signal,null);
  }
 }
});
test('no fake signals on low volume, missing volume, gapped, stale or unavailable feed',()=>{
 const step=60000,rows=setup(step),last=rows.at(-1);
 assert.match(trendWave([...rows.slice(0,-1),{...last,volume:100}],step).reason,/volume/);
 assert.equal(trendWave([...rows.slice(0,-1),{...last,volume:undefined}],step).state,'Volume unverified');
 assert.equal(trendWave(rows.filter((_,i)=>i!==50),step).state,'Data unverified');
 assert.equal(trendWave(rows,step,Infinity,last.time+4*step).state,'Data unverified');
 assert.equal(trendWave(rows.slice(0,63),step).state,'Waiting');
 const open={...last,time:last.time+step,isOpen:true,close:last.close*2,volume:1e9};
 assert.deepEqual(trendWave([...rows,open],step),trendWave(rows,step));
});
test('a recent confirmation is kept visible but never called a fresh entry',()=>{
 const step=60000,rows=setup(),p=rows.at(-1);
 const next={...p,time:p.time+step,open:p.close,high:p.close+.1,low:p.close-.1,volume:120};
 const m=trendWaveChart([...rows,next],step);
 assert.equal(m.state,'Recent BUY');assert.equal(m.signal.at,p.time);
 assert.match(m.reason,/No fresh entry/);
 const hit=trendWaveChart([...rows,{...next,high:p.close+20}],step);
 assert.match(hit.reason,/reached a projected level/);
});
test('a nearby swing blocks the trade; farther confirmed resistance can set TP1',()=>{
 const rows=setup(),m=trendWave(rows,60000),risk=m.signal.entry-m.signal.stop;
 for(const [multiple,block] of [[.75,true],[1.2,false]]){
  const copy=rows.map(r=>({...r}));const pivot=m.signal.entry+multiple*risk;copy[27].high=pivot;
  const next=trendWave(copy,60000);
  if(block){assert.equal(next.signal,null);assert.match(next.reason,/too little room/);}
  else assert.equal(next.signal.tp1,pivot);
 }
});
test('the chart SVG label is clipped, readable and cannot intercept touches',()=>{
 const svg=new Node('svg'),rows=setup(),doc={createElementNS:(_,tag)=>new Node(tag)};
 const view={visible:rows.slice(-32),x:i=>10+i*5,dx:5,y:p=>145-p,left:8,right:220,top:0,bottom:100};
 paintScannerLayer(doc,svg,view,trendWave(rows,60000),'url(#plot)');
 const layer=svg.children[0];assert.equal(layer.attrs['pointer-events'],'none');assert.equal(layer.attrs['clip-path'],'url(#plot)');
 // With a drawn plan the Entry tag names the side instead of a separate BUY marker.
 assert.ok(layer.children.some(n=>n.tag==='text'&&/^Entry .* · Long$/.test(n.textContent)));
 assert.equal(layer.children.some(n=>n.tag==='polyline'),false);
});
test('GraceX Flow, once picked, is on, can be turned off, and clears levels on loss of data',()=>{
 const nodes=new Map(),doc={getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Node('p'));return nodes.get(id);}},step=60000,rows=setup();
 let saved=JSON.stringify({TESTUSD:{strategy:'flow',enabled:true}}),draws=0;
 const pick=doc.getElementById('gx-scanner-pick'),status=()=>doc.getElementById('gx-scanner-state').textContent,plan=doc.getElementById('gx-wave-plan');
 const proof={results:{'TESTUSD|1m|flow':[1,30,.5,5,1.5,[]]}};
 const scanner=bindChartScanner(doc,()=>draws++,{getItem:()=>saved,setItem:(_,v)=>saved=v},()=>rows.at(-1).time+step+1000,proof);
 scanner.reset('TESTUSD:1m');
 const read=scanner.read(rows,step);
 assert.equal(read(Infinity),null);assert.equal(pick.attrs['aria-pressed'],'true');assert.match(status(),/Waiting/);
 const on=()=>JSON.parse(saved).TESTUSD.enabled;
 pick.listeners.click();assert.equal(on(),false);assert.equal(pick.attrs['aria-pressed'],'false');
 pick.listeners.click();assert.equal(on(),true);assert.match(status(),/Waiting/);
 scanner.feed('live');assert.ok(read(Infinity).signal);assert.equal(plan.hidden,false);
 assert.equal(read(rows.at(-2).time).signal,null);assert.match(status(),/Historical/);
 read(Infinity);scanner.feed('unavailable');assert.equal(read(Infinity),null);assert.equal(status(),'Data unverified');assert.equal(plan.hidden,true);
 pick.listeners.click();assert.equal(on(),false);assert.equal(draws,3);assert.equal(read(Infinity),null);
});
test('installation ships only GraceX scanners; old overlays are not exposed in the bundle',()=>{
 const raw=readFileSync(new URL('workspace-bundle.b64',import.meta.url),'utf8');
 const bundle=JSON.parse(gunzipSync(Buffer.from(raw.trim(),'base64')));
 const result=installScanners({main:bundle['index.html'],bundle,version:'2026.12.07.30'});
 assert.match(result.main,/aria-controls="gx-scanner-note">GraceX Flow/);
 assert.doesNotMatch(result.main,/id="gx-scanner-pick" aria-describedby|Clean Entry|Pattern Map|Reversal Lab|Session Watch/);
 assert.equal(bundle['scanner-model.js'],undefined);
 assert.match(bundle['chart.js'],/paintScannerLayer\(doc,svg,g,scannerOverlay/);
 assert.match(bundle['workspace.js'],/scanner\.read\(rows,intervals\[timeframe\]/);
 assert.match(bundle['workspace.js'],/\.\/chart\.js\?v=2026\.12\.07\.30/);
});

test('scanner signals stay hidden where the backtest did not pass',()=>{
 const nodes=new Map(),doc={getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Node('p'));return nodes.get(id);}},step=60000,rows=setup();
 const at=()=>rows.at(-1).time+step+1000,store={getItem:()=>JSON.stringify({TESTUSD:{strategy:'flow',enabled:true}}),setItem(){}};
 const open=bindChartScanner(doc,()=>{},store,at,{results:{'TESTUSD|1m|flow':[1,30,.5,5,1.5,[]]}});
 open.reset('TESTUSD:1m');let read=open.read(rows,step);open.feed('live');assert.ok(read(Infinity).signal);
 const closed=bindChartScanner(doc,()=>{},store,at,{results:{'TESTUSD|1m|flow':[0,30,.4,-5,.8,[]]}});
 closed.reset('TESTUSD:1m');read=closed.read(rows,step);closed.feed('live');
 const m=read(Infinity);assert.equal(m.signal,null);assert.match(m.state,/not proven/);
 const untested=bindChartScanner(doc,()=>{},store,at,{results:{}});
 untested.reset('TESTUSD:1m');read=untested.read(rows,step);untested.feed('live');assert.equal(read(Infinity).signal,null);
});

test('a scanner picked on one chart works only on that market',()=>{
 const nodes=new Map(),events={},doc={getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Node('p'));return nodes.get(id);},defaultView:{addEventListener:(t,f)=>events[t]=f,dispatchEvent(){},CustomEvent:class{}}};
 let saved=null;const scanner=bindChartScanner(doc,()=>{},{getItem:()=>saved,setItem:(_,v)=>saved=v},Date.now,{results:{}});
 scanner.reset('BTCUSD:1h');events['gx-scanner-select']({detail:{strategy:'flow'}});assert.equal(scanner.strategy(),'flow');
 scanner.reset('ETHUSD:1h');assert.equal(scanner.strategy(),'trinity','Trinity is the default scanner');
 doc.getElementById('gx-scanner-pick').listeners.click();
 scanner.reset('BTCUSD:15m');assert.equal(scanner.strategy(),'flow','same market keeps its scanner on any timeframe');
 assert.deepEqual(JSON.parse(saved),{BTCUSD:{strategy:'flow',enabled:true},ETHUSD:{strategy:'trinity',enabled:false}});
 // A removed scanner saved on a phone falls back to Trinity and can no longer be picked.
 saved=JSON.stringify({SOLUSD:{strategy:'sniper',enabled:true}});scanner.reset('SOLUSD:1h');assert.equal(scanner.strategy(),'trinity');
 events['gx-scanner-select']({detail:{strategy:'squeeze'}});assert.equal(scanner.strategy(),'trinity');
});

test('generated workspace modules use one chart-state module identity',()=>{
 const paths=['workspace.js','paper-desk.js','robot-desk.js','signal-chart-panel.js'];
 const uris=paths.flatMap(p=>[...readFileSync(new URL('./build-public/workspace/'+p,import.meta.url),'utf8').matchAll(/'\.\/chart\.js(\?v=[^']+)?'/g)].map(m=>m[0]));
 assert.ok(uris.length>=3);
 assert.equal(new Set(uris).size,1);
 const release=JSON.parse(readFileSync(new URL('./build-public/release.json',import.meta.url),'utf8')).version;
 assert.ok(uris[0].includes('v='+release),uris[0]);
});

test('closed-candle double patterns require a neckline break, reject gaps and do not look ahead',()=>{
 const step=60000,values=[104,103,102,100,98,100,103,106,104,102,100,98.2,100,103,105,107,108];
 const bars=values.map((v,i)=>({time:i*step,open:v,close:v,high:v+.3,low:v-.3,trades:10}));
 const bottom=detectChartPattern(bars,step);
 assert.equal(bottom.pattern,'Double Bottom');assert.equal(bottom.status,'confirmed');assert.equal(bottom.confirmedAt,16*step);
 const flip=bars.map(b=>({...b,open:220-b.open,close:220-b.close,high:220-b.low,low:220-b.high}));
 assert.equal(detectChartPattern(flip,step).pattern,'Double Top');
 const early=detectChartPattern(bars,step,bars[14].time);
 assert.notEqual(early.status,'confirmed');
 assert.deepEqual(early,detectChartPattern(bars.slice(0,15),step));
 assert.equal(detectChartPattern([...bars.slice(0,15),{...bars[15],isOpen:true}],step).status,'forming');
 assert.equal(detectChartPattern(bars.filter((_,i)=>i!==5),step).pattern,null);
 assert.equal(detectChartPattern(bars,step,Infinity,bars.at(-1).time+4*step).pattern,null);
});

test('visual studies only use completed contiguous bars and work in both directions',()=>{
 const rows=setup(),step=60000,visuals=waveVisuals(rows,step);
 assert.ok(visuals.length);assert.equal(visuals.at(-1).time,rows.at(-1).time);
 assert.deepEqual(waveVisuals([...rows,{...rows.at(-1),time:rows.at(-1).time+step,isOpen:true,close:999}],step),visuals);
 assert.equal(waveVisuals(rows.filter((_,i)=>i!==45),step).length,0);
 assert.ok(waveVisuals(setup(step,true),step).at(-1).momentum<0);
});

test('chart draws Bull/Bear flips, the stop, entry and three targets, and a one-time scan beam',()=>{
 const svg=new Node('svg'),rows=setup(),doc={createElementNS:(_,tag)=>new Node(tag)};
 const view={visible:rows.slice(-32),x:i=>10+i*5,dx:5,y:p=>145-p,left:8,right:220,top:-1000,bottom:1000};
 const model=trendWave(rows,60000);
 const vis=view.visible.map((b,i)=>({time:b.time,fast:b.close,slow:b.close,upper:b.close+1,lower:b.close-1,bull:i>=20}));
 paintScannerLayer(doc,svg,view,{...model,visuals:vis,scanStart:Date.now()},'url(#plot)');
 const texts=n=>n.children.flatMap(c=>c.tag==='text'?[c.textContent]:texts(c));
 const all=texts(svg);
 assert.ok(all.includes('Bull'));
 for(const label of ['Stop loss','Entry','TP1','TP2','TP3'])assert.ok(all.some(t=>t.replace('✓ ','').startsWith(label+' ')),label);
 assert.ok(all.some(t=>/^TP3 .* · 3R · [+-]/.test(t)));
 assert.ok(svg.children.some(n=>n.attrs.class==='gx-scan-beam'));
 const later=new Node('svg');paintScannerLayer(doc,later,view,{...model,scanStart:Date.now()-5000},'url(#plot)');
 assert.ok(!later.children.some(n=>n.attrs.class==='gx-scan-beam'));
});

test('every Bull/Bear tag on the chart is a GraceX Flow signal on that candle',()=>{
 const step=300000;let close=100;
 const bars=Array.from({length:160},(_,i)=>{const open=close;close+=Math.sin(i/14)*.9+Math.cos(i/3)*.3;return {time:start+i*step,open,close,high:Math.max(open,close)+.3,low:Math.min(open,close)-.3,volume:100+(i%7),trades:9};});
 // What the live chart shows at each close: the tag on the newest candle must come with a signal.
 const flips=bars.slice(70).map(b=>waveVisuals(bars,step,b.time).slice(-2)).filter(([a,b])=>a.bull!==b.bull).map(([,b])=>b);
 assert.ok(flips.length>=2,'fixture has trend changes');
 for(const f of flips){
  const r=trendWave(bars,step,f.time);
  assert.equal(r.signal?.trendChange,true,'signal at '+f.time);assert.equal(r.signal.side,f.bull?'BUY':'SELL');
  assert.ok(f.bull?r.signal.stop<r.signal.entry&&r.signal.tp1>r.signal.entry:r.signal.stop>r.signal.entry&&r.signal.tp1<r.signal.entry);
 }
});
