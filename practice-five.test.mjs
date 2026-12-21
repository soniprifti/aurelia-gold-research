import test from 'node:test';
import assert from 'node:assert/strict';
import {step,STEP,runPractice,practiceStatus,nonOverlapping} from './practice-five.mjs';
import {DatabaseSync} from 'node:sqlite';
import {api} from './worker.mjs';
const slot=Date.UTC(2026,11,20,21), now=slot+60000;
const feed=(until=slot,value=101)=>Array.from({length:12},(_,i)=>({time:until-(12-i)*STEP,close:value+i/100}));
const q={mid:100,localReceivedAt:now};
const initial={start:slot,rows:[],lastSlot:0};
test('the sample uses closed candles only, with current fill proxy',()=>{
 const s=step(initial,{slot,now,bars:[...feed(),{time:slot,close:1,isOpen:true}],quote:q});
 assert.equal(s.rows[0].direction,1);assert.equal(s.rows[0].entry,100);
 assert.equal(step(s,{slot,now,bars:[],quote:q}),s);
});
test('stale quotes and incomplete bars produce explicit skip; no invented entry',()=>{
 for(const [bars,quote] of [[feed().slice(1),q],[feed(),{...q,localReceivedAt:now-30000}],[feed(),null]])
  assert.equal(step(initial,{slot,now,bars,quote}).rows[0].status,'skipped');
});
test('settles only on full history and learns from three scored similar mistakes',()=>{
 const opened={...initial,rows:[0,1,2].map(i=>({slot:slot+i*STEP,status:'open',group:'1:1',entry:100,direction:1})),lastSlot:slot+2*STEP};
 const later=slot+8*STEP;
 const s=step(opened,{slot:later,now:later+60000,bars:feed(later,90),quote:{mid:90,localReceivedAt:later+60000}});
 assert.equal(s.rows[0].lesson,'Wrong direction');assert.equal(s.rows.at(-1).direction,-1);
 assert.equal(s.rows.at(-1).learned,true);
});
test('positive gross can lose after costs without being a direction error',()=>{
 const later=slot+6*STEP;
 const s=step({...initial,rows:[{slot,status:'open',entry:100,direction:1}]},{slot:later,now:later+60000,bars:feed(later,100)});
 assert.equal(s.rows[0].lesson,'Costs outweighed the move');
});
test('actual cron writes at most one entry; no orders or writes on public API',async()=>{
 const db=new DatabaseSync(':memory:');
 const DB={prepare(q){const p=db.prepare(q);const w=(...a)=>({first:async()=>p.get(...a),run:async()=>p.run(...a)});return {...w(),bind:w}}};
 const env={DB},load=async()=>({bars:feed(),quote:q});
 assert.equal((await practiceStatus(DB,now)).state,'starting');
 await runPractice(env,{now,clock:()=>now,load});await runPractice(env,{now,clock:()=>now,load});
 const d=await practiceStatus(DB,now);assert.equal(d.rows.length,1);assert.equal(d.realOrders,false);
 assert.equal((await api(new Request('https://gracex.soniprifti77.workers.dev/api/robot/practice-five',{method:'POST'}),env)).status,405);
 db.close();
});
test('after the absolute stop deadline, cron does not touch the database or feed',async()=>{
 await runPractice({DB:{prepare(){throw Error('Unexpected read')}}},{now:Date.UTC(2026,11,21,9,1),load(){throw Error('Unexpected feed')}});
});
test('recent outcomes with overlapping holding windows count as one piece of evidence',()=>{
 const rows=[0,1,2,8,9,15].map(i=>({slot:slot+i*STEP}));
 assert.deepEqual(nonOverlapping(rows).map(x=>(x.slot-slot)/STEP),[15,9,2]);
});
test('extended session uses its own ledger and retains the prior 12-slot session',async()=>{
 const db=new DatabaseSync(':memory:');
 const DB={prepare(q){const p=db.prepare(q);const w=(...a)=>({first:async()=>p.get(...a),run:async()=>p.run(...a)});return {...w(),bind:w}}};
 const env={DB};
 await runPractice(env,{now,clock:()=>now,load:async()=>({bars:feed(),quote:q})});
 const ext=Date.UTC(2026,11,21,0,25), at=ext+60000;
 await runPractice(env,{now:at,clock:()=>at,load:async()=>({bars:feed(ext),quote:{mid:100,localReceivedAt:at}})});
 const s=await practiceStatus(DB,at);assert.equal(s.plannedSlots,72);assert.equal(s.rows.length,1);
 assert.equal(s.previous.length,1);assert.equal(s.previous[0].slot,slot);
 assert.equal(s.endsAt,ext+78*STEP);assert.equal(s.realOrders,false);
 db.close();
});
