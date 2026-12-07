import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const index=readFileSync('public/index.html','utf8');
const main=[...index.matchAll(/<script[^>]+src="data:[^"]+;base64,([A-Za-z0-9+/=]+)/g)]
 .map(([,s])=>Buffer.from(s,'base64').toString()).find(s=>s.includes('import { signalInputsCurrent'));
const embedded=main.match(/^import \{ signalInputsCurrent[^\n]*;base64,([A-Za-z0-9+/=]+)/m)[1];
const {chartGeometry,gestureViewport,candleReadout,drawPrivateChart}=await import('data:text/javascript;base64,'+embedded);
const start=Date.UTC(2026,11,7);
const bars=(mins,n=180)=>Array.from({length:n},(_,i)=>({time:start+i*mins*60000,open:1.23456789,high:1.23567891,low:1.23456781,close:i%2?1.23567886:1.23456783}));
class Element{
 constructor(tag){this.tag=tag;this.attrs={};this.children=[];this.events={};this.textContent='';this.replacements=0;}
 append(e){this.children.push(e);}
 setAttribute(k,v){this.attrs[k]=String(v);}
 getAttribute(k){return this.attrs[k]??null;}
 replaceChildren(...es){this.children=es;this.replacements++;}
 addEventListener(k,f){this.events[k]=f;}
 emit(k,detail={}){this.events[k]?.({type:k,pointerType:'mouse',pointerId:1,button:0,clientX:0,clientY:100,preventDefault(){},...detail});}
 getBoundingClientRect(){return {left:0,top:0,width:this.clientWidth,height:this.clientHeight};}
 group(){return this.children[0]?.children.find(el=>el.getAttribute('data-gx-cursor')!==null);}
}
function harness(){
 const chart=new Element('div'),info=new Element('p');
 chart.ownerDocument={createElementNS:(_,tag)=>new Element(tag),getElementById:k=>k==='gx-chart-ohlc'?info:null};
 chart.clientWidth=390;chart.clientHeight=300;let frames=[],id=0;
 const prev=globalThis.requestAnimationFrame;
 globalThis.requestAnimationFrame=f=>{frames.push(f);return ++id;};
 return {chart,info,frames,close(){globalThis.requestAnimationFrame=prev;},tick(){for(const fn of frames.splice(0))fn();}};
}

test('pan moves by sub-candle distance and pinch anchors to the same candle at a fractional zoom',()=>{
 const rows=bars(1),g=chartGeometry(rows,390,300,36,180);
 const small=gestureViewport(180,g.count,g.edge,1,.5,.5,-2/g.dx,100,true);
 const moved=chartGeometry(rows,390,300,small.count,small.end);
 const idx=moved.visible.findIndex(v=>v.time===g.visible[5].time);
 assert.ok(Math.abs(moved.x(idx)-g.x(5)-2)<1e-6);
 const v=gestureViewport(180,36,150,.982,.38,.38,0,100,true);
 assert.ok(v.count<36&&v.count>35);
 assert.ok(Math.abs(v.end-v.count*(1-.38)-(150-36*(1-.38)))<1e-8);
 assert.deepEqual(gestureViewport(180,36,36,1,.5,.5,-50,100,true),{count:36,end:36});
});
test('true candle prices are retained even when the chart price scale uses fewer decimals',()=>{
 assert.match(candleReadout({...bars(1)[0],low:7.89e-9,high:7.9e-9,open:7.895e-9,close:7.899e-9}),/O 0\.000000007895  H 0\.000000007900  L 0\.000000007890  C 0\.000000007899/);
});
test('coalesced crosshair keeps the candle layer intact and selects exact OHLC on every timeframe',()=>{
 const h=harness();try{
 for(const minutes of [1,5,15,30,60,240,1440,10080]){
  const rows=bars(minutes);drawPrivateChart(h.chart,rows,String(minutes));
  const g=chartGeometry(rows,390,300,36,rows.length), svg=h.chart.children[0],reps=h.chart.replacements;
  for(let i=0;i<80;i++)h.chart.emit('pointermove',{clientX:g.x(i%36),clientY:80+i});
  assert.equal(h.frames.length,1);h.tick();
  assert.equal(h.chart.children[0],svg);assert.equal(h.chart.replacements,reps);
  assert.equal(h.info.textContent,candleReadout(g.visible[79%36]));
  assert.equal(h.chart.group().getAttribute('visibility'),'visible');
  h.chart.emit('pointerleave');h.tick();assert.equal(h.chart.group().getAttribute('visibility'),'hidden');
  h.chart.emit('pointerdown',{pointerType:'touch',clientX:g.x(11)});h.chart.emit('pointerup',{pointerType:'touch',clientX:g.x(11)});h.tick();
  assert.equal(h.info.textContent,candleReadout(g.visible[11]));
  assert.equal(h.chart.children[0],svg);
 }
 }finally{h.close();}
});
test('a touch pan, two-finger pinch, and manual refresh keep valid candle alignment',()=>{
 const h=harness();try{
 const rows=bars(1),g=chartGeometry(rows,390,300,36,180);
 drawPrivateChart(h.chart,rows,'BTCUSD/1m');const latest=h.info.textContent;
 const candlePath=()=>h.chart.children[0].children.find(n=>n.getAttribute('class')==='gx-candle-up').getAttribute('d');
 const original=candlePath();
 h.chart.emit('pointerdown',{pointerType:'touch',clientX:120});
 h.chart.emit('pointermove',{pointerType:'touch',clientX:124});h.tick();
 assert.notEqual(candlePath(),original);
 h.chart.emit('pointerup',{pointerType:'touch',clientX:124});h.tick();
 const panned=candlePath();
 drawPrivateChart(h.chart,rows.concat([{...rows.at(-1),time:rows.at(-1).time+60000}]),'BTCUSD/1m');
 assert.equal(candlePath(),panned,'older viewport stays on the same timestamps through refresh');
 h.chart.emit('pointerdown',{pointerType:'touch',clientX:90});
 h.chart.emit('pointerdown',{pointerId:2,pointerType:'touch',clientX:190});
 h.chart.emit('pointermove',{pointerId:2,pointerType:'touch',clientX:210});h.tick();
 assert.notEqual(candlePath(),panned,'pinch redraws the viewport');
 h.chart.emit('pointerup',{pointerId:2,pointerType:'touch',clientX:210});
 h.chart.emit('pointerup',{pointerType:'touch',clientX:90});
 assert.equal(h.chart.group().getAttribute('visibility'),'hidden');
 h.chart.emit('keydown',{key:'Home'});h.tick();assert.notEqual(h.info.textContent,latest);
 assert.ok(g.dx>0);
 }finally{h.close();}
});
