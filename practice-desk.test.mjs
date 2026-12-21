import test from 'node:test';
import assert from 'node:assert/strict';
import {practiceDue,practiceTrade,readPaperPractice} from './install-source/practice-five.js';

test('practice chart uses saved times and quotes and never draws missing exits or invented stops',()=>{
 const open={slot:300000,openedAt:398000,status:'open',entry:45000,direction:-1,samples:3};
 const r=practiceTrade(open);
 assert.equal(r.openedAt,398000);
 assert.equal(r.side,'short');
 assert.equal(r.exitPrice,null);
 assert.equal(r.stop,undefined);
 assert.equal(practiceTrade({...open,status:'unscored',exit:1}).exitPrice,null);
 assert.equal(practiceTrade({...open,status:'skipped'}),null);
 assert.equal(practiceTrade({...open,status:'closed'}),null);
 const exit=practiceTrade({...open,status:'closed',closedAt:698000,exit:45100,net:-0.004});
 assert.equal(exit.closedAt,698000);
 assert.equal(exit.exitPrice,45100);
 assert.equal(exit.net,-0.004);
});
test('foreground waits for the next due slot once the current slot has been recorded',()=>{
 assert.equal(practiceDue(null,645000),true);
 assert.equal(practiceDue({continuous:true,lastCheck:300000},659999),false);
 assert.equal(practiceDue({continuous:true,lastCheck:300000},660000),true);
 assert.equal(practiceDue({continuous:true,lastCheck:600000},720000),false);
});
test('deduplicates overlapping dashboard and panel ledger requests; failed reads can retry',async()=>{
 const original=globalThis.fetch;
 let calls=0;
 globalThis.fetch=async()=>{calls++;await Promise.resolve();return calls===1?{ok:false}:{ok:true,json:async()=>({rows:[],continuous:true})}};
 try{
  const a=readPaperPractice(),b=readPaperPractice(true);
  assert.equal((await Promise.allSettled([a,b])).every(r=>r.status==='rejected'),true);
  assert.equal(calls,1);
  assert.equal((await readPaperPractice()).continuous,true);
  assert.equal((await readPaperPractice()).continuous,true);
  assert.equal(calls,2);
 }finally{globalThis.fetch=original}
});
