import test from 'node:test';
import assert from 'node:assert/strict';
import {captureTrinityEntry,gradeTrinityClose,TRINITY_EVIDENCE_VERSION} from './trinity-evidence.mjs';
const now=1760000000000;
const paper={strategy:'trinity',strategyVersion:TRINITY_EVIDENCE_VERSION, mode:'paper',automatic:true,realOrders:false,side:'long',entry:100,initialStop:99,initialRisk:1,costPct:.2,fillAt:now};
const quote={bid:99.9,ask:100,source:'fixture',localReceivedAt:now-30,marketState:'open',stale:false};
test('capture observed spread and all-in charge separately',()=>{
 const e=captureTrinityEntry(paper,quote,now);assert.ok(Math.abs(e.spreadR-.1)<1e-12);assert.equal(e.modeledCostR,.2);
});
test('refuses stale, invalid, mismatched, and non-robot observations',()=>{
 for(const q of [{...quote,stale:true},{...quote,localReceivedAt:now-60_001},{...quote,localReceivedAt:now+5001},{...quote,ask:100.1},{...quote,bid:101}])assert.equal(captureTrinityEntry(paper,q,now),null);
 for(const t of [{...paper,realOrders:true},{...paper,demo:true},{...paper,automatic:false},{...paper,initialRisk:2}])assert.equal(captureTrinityEntry(t,quote,now),null);
});
test('reviews losses without inferring a mistake or adjusting stops',()=>{
 const close={...paper,status:'CLOSED',grossR:.1,pnlR:-.1,entryEvidence:captureTrinityEntry(paper,quote,now)};
 assert.equal(gradeTrinityClose(close).outcome,'cost_flipped_loss');
 assert.deepEqual(gradeTrinityClose(close).shadow,{rule:'modeled-cost-cap-v1',wouldSkip:true,baselineR:-.1,candidateR:0});
 const loss={...close,grossR:-1.2,pnlR:-1.4,stop:99,exitPrice:98.8,exitReason:'Invalidation'};
 assert.equal(gradeTrinityClose(loss).outcome,'beyond_stop');
 assert.equal(gradeTrinityClose({...loss,entryEvidence:null}).entryEvidence,'missing');
 assert.equal(gradeTrinityClose({...loss,realOrders:true}),null);
});
