import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('./install-source/learning-evidence.js',import.meta.url),'utf8');
const {summarizeLearningEvidence}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const trade={id:'1',automatic:true,status:'CLOSED',exitReason:'STOP LOSS',openedAt:'2026-12-07T13:21:40.729Z',side:'short',entry:100,stop:101,exit:101.5,initialRisk:1,pnlR:-3};
test('uses only recorded automatic outcomes, deduplicates IDs and records priced costs and stop gaps',()=>{
 const result=summarizeLearningEvidence([trade,trade,{...trade,id:'2',pnlR:1,exitReason:'TAKE PROFIT',exit:98},{...trade,id:'3',pnlR:null},{...trade,id:'4',test:true},{...trade,id:'5',automatic:false},{...trade,id:'6',status:'OPEN'},{...trade,id:'7',exitReason:'MANUAL CLOSE'}]);
 assert.deepEqual([result.graded,result.ungraded,result.wins,result.losses,result.netR,result.days,result.costCount,result.costTotal,result.stopGapCount,result.stopGapTotal],[2,1,1,1,-2,1,2,2.5,1,.5]);
 assert.deepEqual(result.reasons,[['Stop loss',1],['Take profit',1]]);
});
test('reports concentration in entry days without claiming readiness',()=>{
 const t=Array.from({length:30},(_,i)=>({...trade,id:String(i)}));
 const result=summarizeLearningEvidence(t);
 assert.equal(result.graded,30);
 assert.equal(result.days,1);
 assert.equal(Object.hasOwn(result,'ready'),false);
});

test('demo trades never count as learning evidence',()=>{
 assert.equal(summarizeLearningEvidence([{...trade,demo:true}]).graded,0);assert.equal(summarizeLearningEvidence([trade]).graded,1);
});
