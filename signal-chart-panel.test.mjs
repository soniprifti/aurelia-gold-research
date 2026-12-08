import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {activeHeadsUps,signalViewData} from './build-public/workspace/signal-chart-panel.js';
const now=1_800_000_000_000,step=300_000,bar=now-step;
const signal={id:'gx9-watch-CHFJPY-123-short',symbol:'CHFJPY',stage:'watch',side:'short',createdAt:now-1000,expiresAt:now+step,barTime:bar,interval:'5m',trigger:100,observed:100.2,plan:{entry:100,stop:102,target:96},candles:[{time:bar-step,open:102,high:104,low:100,close:101},{time:bar,open:101,high:102,low:100,close:100.8},{time:now,open:103,high:104,low:100,close:101}],checks:[{interval:'4h',aligned:true}]};
const feed={lastScan:now-1000,enabled:true};
test('one or several current heads-ups include FX; expired, test and stale rows cannot route',()=>{
 assert.deepEqual(activeHeadsUps({...feed,watching:signal},now),[signal]);
 const second={...signal,symbol:'CHFDKK',id:'gx9-watch-CHFDKK-123-short'};
 assert.deepEqual(activeHeadsUps({...feed,activeWatches:[signal,second,signal,{...second,id:'gx9-watch-dead-row',expiresAt:now},{...second,id:'gx9-watch-test-case',test:true}]},now),[signal,second]);
 assert.deepEqual(activeHeadsUps({...feed,enabled:false,watching:signal},now),[]);
 assert.deepEqual(activeHeadsUps({...feed,lastScan:now-step,watching:signal},now),[]);
});
test('recorded FX watch shows proposed prices and no simulated fill, with only known candles and optional actual checks',()=>{
 const v=signalViewData(signal,[],{strategy:true});
 assert.equal(v.levels.label,'TRIGGER');assert.equal(v.levels.entry,100);assert.equal(v.trade,null);assert.equal(v.rows.length,2);
 assert.equal(v.analysis.price,100);assert.equal(v.focusAt,bar);assert.equal(v.checks[0].interval,'4h');
 assert.equal(signalViewData(signal,[]).analysis,null);
});
test('only the matching recorded paper trade can add execution markers',()=>{
 const rec={...signal,stage:undefined,id:'gx8-CHFJPY-5m-123-short',reason:'The candle closed below the prior low.'};
 const row={id:rec.id,symbol:rec.symbol,side:rec.side,status:'CLOSED',entry:100,exit:99,openedAt:now,closedAt:now+step};
 assert.equal(signalViewData(rec,[{...row,id:'another-record'}]).points.length,0);
 assert.deepEqual(signalViewData(rec,[row]).points.map(x=>x.kind),['entry','exit']);
 const outside=signalViewData(rec,[row]);
 assert.equal(outside.outsideExecution,true);assert.equal(outside.plotLevels,null);
 assert.equal(outside.plottedPoints.length,0);assert.equal(outside.levels.stop,102);
 const inside=signalViewData(rec,[{...row,openedAt:bar+1000,closedAt:bar+2000}]);
 assert.equal(inside.outsideExecution,false);assert.equal(inside.plotLevels.stop,102);assert.equal(inside.plottedPoints.length,2);
});
test('the built app includes an explicit chart route and keeps the overlay out of the normal chart',()=>{
 const html=readFileSync('build-public/index.html','utf8'), app=readFileSync('build-public/workspace/robot-desk.js','utf8');
 assert.match(html,/id="gx-signal-chart"[^>]+hidden/);
 assert.match(html,/id="gx-regular-market-chart"/);
 assert.match(app,/rows.length===1\)\{chooseWatch\(rows\[0\].id\)/);
 assert.match(app,/watchChoices.replaceChildren/);
});

test('a demo signal is labelled DEMO on the chart',()=>{
 const v=signalViewData({...signal,id:'gx8-BTCUSD-5m-1-long',stage:undefined,side:'long',demo:true,plan:{entry:100,stop:98,target:104}},[]);
 assert.equal(v.levels.label,'DEMO ENTRY');
});
