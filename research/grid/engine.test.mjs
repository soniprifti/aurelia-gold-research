import test from 'node:test';
import assert from 'node:assert/strict';
import {planGrid,stepGrid,simulateGrid} from './engine.mjs';
const start=600000;
const grid=(x={})=>planGrid({id:'g',time:start,anchor:100,atr:1,...x});
const bar=(x={})=>({t:start,o:100,h:100.2,l:99.7,c:99.8,...x});
test('six weighted rungs at fixed half ATR intervals, with cash and all-in stop risk bounded',()=>{
 const g=grid();assert.deepEqual(g.rungs.map(x=>x.price),[99.5,99,98.5,98,97.5,97]);assert.equal(g.rungs[5].qty/g.rungs[0].qty,6);
 assert(g.modeledRisk<=25+1e-12);assert(g.cashReserved<=1000+1e-12);
 const event=stepGrid(g,bar({l:95,h:108})).at(-1);
 assert.equal(event.reason,'STOP');assert(Math.abs(event.pnl+g.modeledRisk)<1e-9);
});
test('cannot fill without a touch or before eligibility',()=>{
 const g=grid();assert.deepEqual(stepGrid(g,bar()),[]);assert.deepEqual(stepGrid(g,bar({t:start-60_000,l:98})),[]);
 assert.equal(stepGrid(g,bar({l:99.5}))[0].rung,'L1');
});
test('correct weighted entry and one basket target; no optimistic same-minute target',()=>{
 const g=grid();assert.deepEqual(stepGrid(g,bar({l:99,h:110})).map(x=>x.type),['FILL','FILL']);
 assert(Math.abs(g.average-(99.5+99*2)/3)<1e-10);assert(g.target>g.average);
 assert.equal(stepGrid(g,bar({t:start+60_000,o:100,h:110,l:99.6})).at(-1).reason,'TARGET');
});
test('stop gaps can exceed planned max, no future rungs fill after stop',()=>{
 const g=grid();stepGrid(g,bar({l:99}));const e=stepGrid(g,bar({t:start+60_000,o:58,h:110,l:50}));
 assert.equal(e.length,1);assert.equal(e[0].reason,'GAP_STOP');assert(e[0].netR< -1);
 assert.equal(g.rungs.filter(r=>r.status==='FILLED').length,2);
});
test('open through stop before first fill cancels; no gap into position',()=>{
 const g=grid();const e=stepGrid(g,bar({o:95,l:94}));assert.equal(e[0].type,'CANCEL');assert.equal(g.entries.length,0);
});
test('expired limits never fill; existing position may still hit stop',()=>{
 const g=grid();stepGrid(g,bar({l:99.4}));const rows=stepGrid(g,bar({t:g.expires,o:100,h:100.1,l:95}));
 assert.equal(rows.length,1);assert.equal(rows[0].reason,'STOP');assert.equal(g.entries.length,1);
});
test('flat data, duplicate minutes and impossible candles are handled',()=>{
 const flat=Array.from({length:600},(_,i)=>bar({t:start+i*60_000,o:100,l:100,h:100,c:100}));
 assert.equal(simulateGrid(flat).proposals,0);assert.throws(()=>simulateGrid([flat[0],flat[0]]));assert.throws(()=>simulateGrid([bar({h:98})]));
});
test('1.5x costs are explicitly booked and increase exit cost',()=>{
 const a=grid(),b=grid({fillCost:.001875,exitCost:.001875});
 assert(b.rungs[0].qty<a.rungs[0].qty);
 assert.throws(()=>planGrid({anchor:100,atr:1,risk:-1}));
});
test('wide settings preserve shared stop budget and reject rungs beyond stop',()=>{
 const g=grid({spacing:.8,stopAtr:6,targetAtr:2.7});
 assert.equal(g.stop,94);assert(Math.abs(g.rungs[5].price-95.2)<1e-9);
 assert(g.modeledRisk<=25+1e-12);assert(g.cashReserved<=1000+1e-12);
 assert.throws(()=>grid({spacing:2,stopAtr:6}));
});
