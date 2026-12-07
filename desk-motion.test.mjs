import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';

const output=process.env.GX_MOTION_BUILD||path.resolve('build-public');
const get=name=>readFile(path.join(output,'workspace',name),'utf8');

test('Grace Obsidian route motion cancels previous transitions and leaves chart coordinates anchored',async()=>{
 const source=await get('analysis-home.js');
 const cut=source.indexOf('export function installAccountLinks');
 assert.ok(cut>0);
 const calls=[],elements=new Map();
 const root={dataset:{}},media={matches:false};
 const document={hidden:false,documentElement:root,getElementById:id=>{
  if(!elements.has(id))elements.set(id,{animate:(frames,timing)=>{
   const call={id,frames,timing,canceled:false,cancel(){this.canceled=true;}};
   calls.push(call);return call;
  }});
  return elements.get(id);
 }};
 const play=runInNewContext(source.slice(0,cut).replace('export function','function')+'\nplayWorkspaceTransition',{document,matchMedia:()=>media});
 play('watchlist','home');
 assert.deepEqual(calls.map(x=>x.id),['watch-page','gx-route-glow']);
 assert.equal(calls[0].timing.duration,245);
 assert.match(calls[0].frames[0].transform,/translate3d/);
 play('chart','watchlist');
 assert.ok(calls[0].canceled&&calls[1].canceled);
 assert.equal(calls[2].id,'chart-page');
 assert.equal(calls[2].frames[0].transform,undefined);
 root.dataset.gxMotion='reduced';play('watchlist','chart');
 assert.equal(calls.length,4);
 assert.ok(calls[2].canceled&&calls[3].canceled);
 delete root.dataset.gxMotion;media.matches=true;
 play('home','chart');
 assert.equal(calls.length,4);
});

test('sheet dragging coalesces compositor writes and respects both reduced-motion sources',async()=>{
 const sheet=await get('workspace-motion.js'),css=await get('desk-motion.css');
 assert.match(sheet,/!reduce\(\)&&!pullFrame\)pullFrame=requestAnimationFrame/);
 assert.match(sheet,/if\(drag===d&&dialog.open&&!reduce\(\)\)dialog.style.setProperty/);
 assert.match(sheet,/dataset.gxMotion==='reduced'\|\|matchMedia/);
 assert.match(css,/animation-timeline:scroll\(root block\)/);
 assert.doesNotMatch(css,/scroll-behavior:/);
 assert.match(css,/--gx-sheet-descend:16px/);
});
