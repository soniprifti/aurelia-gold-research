import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync('public/signal-home.js','utf8');
const work=runInNewContext(js.slice(js.indexOf('function friendlyReason'),js.indexOf('function renderWork'))+'\nworkState',{known:id=>typeof id==='string'&&id.startsWith('gx8-')});
const now=1000000;
const make=(state='ready',lastScan=now-2000)=>({enabled:true,lastScan,watching:null,signals:[],scans:[{checked_at:lastScan,symbol:'PIUSD',state,detail:'1h must confirm the selected direction.'}]});
test('fresh scan shows real reason and recent market; stale or failed scans do not claim setup',()=>{
 const d=make();assert.equal(work(d,now).stage,'Checked · no confirmed entry');assert.match(work(d,now).reason,/1h chart/);
 assert.equal(work(d,now).recent[0].label,'PIUSD · Checked');
 assert.equal(work(make('stale_or_insufficient'),now).stage,'Market data unverified');
 assert.equal(work(make('ready',now-180001),now).stage,'Last check unavailable');
 assert.equal(work(make('ready',now+30001),now).stage,'Last check unavailable');
});
test('heads-up, confirmed and paused states remain distinct',()=>{
 const d=make();d.watching={symbol:'PIUSD',expiresAt:now+20000};
 assert.equal(work(d,now).stage,'Watching a setup');
 d.signals=[{symbol:'PIUSD',status:'confirmed',id:'gx8-PIUSD-1-long',expiresAt:now+20000}];
 assert.equal(work(d,now).stage,'Signal confirmed');
 d.signals[0].expiresAt=now;
 assert.equal(work(d,now).stage,'Watching a setup');
 d.enabled=false;
 assert.equal(work(d,now).stage,'New entries paused');
});
