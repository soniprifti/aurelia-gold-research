import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {continuousStep,START_CONTINUOUS,STEP} from './practice-continuous.mjs';
import {runPractice,practiceStatus} from './practice-five.mjs';
const s=START_CONTINUOUS;
const bars=slot=>Array.from({length:12},(_,i)=>({time:slot-(12-i)*STEP,close:100+i}));
const q=(slot,bid=100,ask=100.1)=>({bid,ask,stale:false,marketState:'open',localReceivedAt:slot+60000});
const input=(slot,bid,ask)=>({slot,now:slot+60000,bars:bars(slot),quote:q(slot,bid,ask)});
test('starts once, requires verified closed candles and does not guess fills',()=>{
 const x=continuousStep([],input(s));
 assert.equal(x.sample.entry,100.1);assert.equal(x.sample.direction,1);
 assert.equal(continuousStep([x],input(s)),null);
 assert.equal(continuousStep([],{...input(s),bars:bars(s).slice(1)}).sample.status,'skipped');
 assert.equal(continuousStep([],{...input(s),quote:{...q(s),stale:true}}).sample.status,'skipped');
});
test('closes at the next observed bid/ask; charges both fees; missed exits are unscored',()=>{
 const x=continuousStep([],input(s));
 const y=continuousStep([x],input(s+STEP,101,101.1));
 assert.equal(y.result.exit,101);assert.equal(y.result.status,'closed');assert.equal(y.totals.scored,1);
 assert.ok(y.result.net<y.result.gross);assert.notEqual(y.result.long,-y.result.short);
 const z=continuousStep([x],input(s+2*STEP));
 assert.equal(z.result.status,'unscored');assert.equal(z.totals.scored,0);assert.equal(z.totals.unscored,1);
});
test('only earlier scored outcomes can change a new entry',()=>{
 const now=s+10*STEP;
 const prior=Array.from({length:8},(_,i)=>({slot:s+i*STEP,result:{status:'closed',group:'1:1',closedAt:s+(i+1)*STEP+60000,long:-.006,short:.004}})).reverse();
 assert.equal(continuousStep(prior.slice(0,7),input(now)).sample.learned,false);
 const a=continuousStep(prior,input(now));assert.equal(a.sample.direction,-1);assert.equal(a.sample.baseline,1);assert.equal(a.sample.learned,true);
 assert.equal(continuousStep(prior.map(x=>({...x,result:{...x.result,closedAt:now+99999}})),input(now)).sample.learned,false);
});
test('scheduled worker path saves distinct practice slots exactly once and preserves prior mode',async()=>{
 const sql=new DatabaseSync(':memory:');
 const DB={prepare(sqlText){const p=sql.prepare(sqlText);const w=(...a)=>({all:async()=>({results:p.all(...a)}),first:async()=>p.get(...a),run:async()=>p.run(...a)});return {...w(),bind:w}}};
 try{
  const tick=slot=>runPractice({DB},{now:slot+60000,clock:()=>slot+60000,load:async()=>({bars:bars(slot),quote:q(slot,101,101.1)})});
  await tick(s);await tick(s);await tick(s+STEP);
  const view=await practiceStatus(DB,s+STEP+60001);
  assert.equal(view.state,'running');assert.equal(view.continuous,true);assert.equal(view.realOrders,false);
  assert.equal(view.rows.length,2);assert.equal(view.rows[0].status,'closed');assert.equal(view.totals.scored,1);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM gx_practice_continuous_1').get().n,2);
 }finally{sql.close()}
});
