import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=resolve(process.env.GRACEX_DESK_BUILD||'build-public');
const {drawPrivateChart,returnToLatest,getChartGeometry}=await import(pathToFileURL(resolve(root,'workspace/chart.js')));
const start=Date.UTC(2026,11,7);
const bars=Array.from({length:100},(_,i)=>({time:start+i*60000,open:1+i/100,high:1.02+i/100,low:.98+i/100,close:1.01+i/100}));
class Element{
 constructor(){this.attrs={};this.children=[];this.events={};this.replacements=0;this.textContent='';}
 append(e){this.children.push(e);}
 setAttribute(k,v){this.attrs[k]=String(v);}
 getAttribute(k){return this.attrs[k]??null;}
 replaceChildren(...es){this.children=es;this.replacements++;}
 addEventListener(k,f){this.events[k]=f;}
 emit(k,data={}){this.events[k]?.({type:k,pointerType:'mouse',pointerId:1,button:0,clientX:0,clientY:100,preventDefault(){},...data});}
 getBoundingClientRect(){return {left:0,top:0,width:this.clientWidth,height:this.clientHeight};}
}
function harness(){
 const container=new Element(),frame=[],before=globalThis.requestAnimationFrame;
 container.ownerDocument={createElementNS:()=>new Element(),getElementById:()=>null};
 container.clientWidth=390;container.clientHeight=300;
 globalThis.requestAnimationFrame=task=>frame.push(task);
 return {container,frame,step(){for(const task of frame.splice(0))task();},restore(){globalThis.requestAnimationFrame=before;}};
}
test('workspace combines latest feed updates and crosshair activity into one frame paint',()=>{
 const h=harness();try{
  let rendered=0;
  const ctx={deferPaint:true,onRendered(){rendered++;}};
  assert.equal(drawPrivateChart(h.container,bars,'BTCUSD:1m',ctx),true);
  assert.equal(h.container.replacements,0);h.step();
  assert.equal(h.container.replacements,1);assert.equal(rendered,1);
  h.container.emit('pointermove',{clientX:100});
  for(let i=0;i<12;i++){
   const next=bars.slice();next.push({...bars.at(-1),time:bars.at(-1).time+(i+1)*60000});
   drawPrivateChart(h.container,next,'BTCUSD:1m',ctx);
  }
  assert.equal(h.frame.length,1);h.step();
  assert.equal(h.container.replacements,2);assert.equal(rendered,2);
  assert.equal(getChartGeometry(h.container).visible.at(-1).time,bars.at(-1).time+12*60000);
  h.container.clientWidth=0;
  drawPrivateChart(h.container,bars,'BTCUSD:1m',ctx);h.step();
  assert.equal(h.container.replacements,2,'hidden chart does not replace its SVG');
 }finally{h.restore();}
});
test('ongoing historical browsing survives a feed update, reopening follows newest candle and retains zoom',()=>{
 const h=harness();try{
  const ctx={deferPaint:true,restoreView:{count:23,ema:true}};
  drawPrivateChart(h.container,bars,'BTCUSD:1m',ctx);h.step();
  h.container.emit('keydown',{key:'PageUp'});h.step();
  const older=getChartGeometry(h.container).visible.at(-1).time;
  assert.ok(older<bars.at(-1).time);
  const appended=bars.concat({...bars.at(-1),time:bars.at(-1).time+60000});
  drawPrivateChart(h.container,appended,'BTCUSD:1m',ctx);h.step();
  assert.equal(getChartGeometry(h.container).visible.at(-1).time,older);
  returnToLatest(h.container,{keepZoom:true});h.step();
  assert.equal(getChartGeometry(h.container).visible.at(-1).time,appended.at(-1).time);
  assert.equal(getChartGeometry(h.container).count,23);
 }finally{h.restore();}
});
test('generated app goes live on ordinary chart visits instead of replacing explicit signal snapshots',()=>{
 const workspace=readFileSync(resolve(root,'workspace/workspace.js'),'utf8');
 const robot=readFileSync(resolve(root,'workspace/robot-desk.js'),'utf8');
 assert.match(workspace,/if\(next==='chart'\)openLiveChart\(\)/);
 assert.match(workspace,/current\(\)!=='chart'\|\|el\('gx-regular-market-chart'\)\.hidden/);
 assert.match(workspace,/restoreView:view\?\{\.\.\.view,anchor:null,phase:0,manualPrice:null\}/);
 assert.match(workspace,/returnToLatest\(plot,\{keepZoom:true\}\)/);
 assert.match(robot,/onRegular:onRegularChart/);
});
