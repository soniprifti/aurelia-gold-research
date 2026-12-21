import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseCostCap,shadowAtFill,learningStatus} from './trinity-adapt.mjs';
const t=(i,c=.1,r=1)=>({id:'test-'+i,symbol:'BTCUSD',strategy:'trinity',strategyVersion:'trinity-v1',status:'CLOSED',mode:'paper',automatic:true,realOrders:false,fillAt:2*i,closedAt:2*i+1,pnlR:r,entryEvidence:{costModelVersion:'trinity-all-in-v1',modeledCostR:c},review:{outcome:r<0?'price_loss':'win',entryEvidence:'captured'}});
const rows=Array.from({length:15},(_,i)=>t(i,i<8?.12:.8,i<8?1:-2));
test('waits for enough verified completed non-demo records; ignores duplicates and concurrent/future exits',()=>{
 assert.equal(chooseCostCap(rows,29).samples,14);
 assert.equal(chooseCostCap(rows,29).cap,null);
 assert.equal(chooseCostCap([...rows,rows[0],{...t(21),test:true}],100).samples,15);
 assert.equal(chooseCostCap([...rows.slice(0,14),{...rows[14],realOrders:true}],100).cap,null);
});
test('learns a threshold from earlier outcomes and stamps only a shadow decision',()=>{
 const fill={...t(20,.8),status:'OPEN'};
 assert.equal(shadowAtFill(fill,rows).action,'skip');
 const changed=rows.map(x=>({...x,pnlR:-x.pnlR}));
 assert.equal(shadowAtFill(fill,changed).action,'observe');
 assert.equal(fill.status,'OPEN');
});
test('scores frozen decisions but not retrospective, malformed or unevidenced records',()=>{
 const fresh=t(20,.8,-2), stamped={...fresh,shadowLearning:shadowAtFill(fresh,rows)};
 const s=learningStatus([...rows,stamped],100);
 assert.equal(s.compared,1);assert.equal(s.skipped,1);assert.equal(s.baselineR,-2);assert.equal(s.candidateR,0);
 assert.equal(learningStatus([...rows,{...stamped,shadowLearning:{...stamped.shadowLearning,trainedThrough:42}}],100).compared,0);
});
