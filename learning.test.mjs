import test from 'node:test';
import assert from 'node:assert/strict';
import {START,learnFromTrade,applyLearning} from './learning.mjs';
test('a jumped stop widens the next stops; wins ease them back; never above 4x',()=>{
 let s=learnFromTrade(START,{pnlR:-29.2,id:'a'});
 assert.equal(s.stopMult,1.5);assert.equal(s.gaps,1);assert.match(s.lessons[0].text,/jumped/);
 s=learnFromTrade(s,{pnlR:2});assert.equal(s.stopMult,1.425);assert.equal(s.wins,1);
 for(let i=0;i<10;i++)s=learnFromTrade(s,{pnlR:-5});
 assert.equal(s.stopMult,4);assert.equal(s.lessons.length,5);assert.equal(s.trades,12);
});
test('three ordinary stops in a row widen stops once',()=>{
 let s=START;for(let i=0;i<3;i++)s=learnFromTrade(s,{pnlR:-1});
 assert.equal(s.stopMult,1.2);assert.equal(s.streak,0);assert.equal(s.losses,3);
});
test('learned plans widen the stop, keep the R multiple and respect 3x spread',()=>{
 const plan={side:'short',entry:49.261,stop:49.265,target:49.253,risk:0.004,rewardRisk:2};
 const quote={bid:49.25,ask:49.29};
 const p=applyLearning(plan,START,quote);
 assert.ok(Math.abs(p.risk-0.12)<1e-9);assert.ok(p.stop>plan.stop);assert.ok(Math.abs((p.entry-p.target)/p.risk-2)<1e-9);assert.equal(p.spreadFloor,true);
 const wide=applyLearning({side:'long',entry:100,stop:99,target:102,risk:1,rewardRisk:2},{stopMult:1.5},{bid:99.99,ask:100.01});
 assert.equal(wide.risk,1.5);assert.equal(wide.stop,98.5);assert.equal(wide.target,103);
 const same=applyLearning({side:'long',entry:100,stop:99,target:102,risk:1,rewardRisk:2},START,{bid:99.99,ask:100.01});
 assert.equal(same.stop,99);
});
