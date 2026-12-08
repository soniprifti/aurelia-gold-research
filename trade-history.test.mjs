import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {historyValues,parsePaperRisk}=await import('data:text/javascript;base64,'+readFileSync('install-source/trade-history.js').toString('base64'));
test('robot USD uses only risk saved on the trade and its recorded results, including gaps',()=>{
 const p={status:'CLOSED',side:'short',entry:398.749,exit:398.982,pnlR:-3.50274,paperRiskUsd:25};
 assert.deepEqual(historyValues(p,{robot:true}),{entry:398.749,exit:398.982,side:'Short',tone:'loss',result:'-$87.57',note:''});
 delete p.paperRiskUsd;
 assert.equal(historyValues(p,{robot:true}).result,'-3.50R');
 assert.equal(historyValues(p,{robot:true}).note,'USD not recorded');
 assert.equal(historyValues({...p,pnlR:null,paperRiskUsd:25},{robot:true}).result,'Not recorded');
 assert.equal(historyValues({...p,status:'OPEN'},{robot:true}),null);
 assert.equal(historyValues({...p,test:true},{robot:true}),null);
});
test('manual closed results use saved simulated risk and observed fill and exit',()=>{
 const p={status:'closed',side:'long',entry:100,exit:110.5,risk:5,paperRiskUsd:25};
 assert.equal(historyValues(p).result,'+$52.50');
 assert.equal(historyValues({...p,side:'short'}).result,'-$52.50');
 assert.equal(historyValues({...p,exit:100}).result,'$0.00');
 assert.equal(historyValues({...p,paperRiskUsd:null}).result,'+2.10R');
 assert.equal(historyValues({...p,risk:null}).result,'Not recorded');
 assert.deepEqual(historyValues(p,{hide:true}),{entry:null,exit:null,side:'Long',tone:'neutral',result:'Hidden',note:''});
});
test('paper risk accepts an explicit USD amount rather than guessing invalid inputs',()=>{
 assert.equal(parsePaperRisk('25'),25);
 assert.equal(parsePaperRisk('25,50'),25.5);
 for(const input of ['','0','-25','1e3','1.000','1000001','Infinity'])assert.equal(parsePaperRisk(input),null);
});
test('installed histories use the same renderer and the reviewed manual risk is persisted',()=>{
 const src=p=>readFileSync('build-public/workspace/'+p,'utf8');
 assert.match(src('paper-desk.js'),/tradeHistoryRow\(p,\{label:label\(p\)\+\(p.archived[^}]+hide:privateResults\(\)/);
 assert.match(src('paper-desk.js'),/reviewed=\{\.\.\.plan,market:selected,at:Date.now\(\),pendingEntry:trigger,paperRiskUsd\}/);
 assert.match(src('workspace-state.js'),/paperRisk:text\('paperRisk'\)/);
 assert.match(src('robot-desk.js'),/tradeHistoryRow\(p,\{label:\(p.demo\?'DEMO · ':p.strategy==='trinity'\?'TRINITY · ':''\)\+displaySymbol\(p.symbol\),robot:true/);
 // Demo trades: labelled in the journal, chart and Home tiles, and left out of the open count.
 assert.ok(src('robot-desk.js').includes("r.status==='OPEN'&&r.test!==true&&r.demo!==true"));
 assert.ok(src('robot-desk.js').includes("(value.demo?'DEMO · ':value.strategy==='trinity'?'TRINITY · ':'')")&&src('robot-desk.js').includes("value.demo?'DEMO ENTRY':'ENTRY'"));
 assert.ok(src('live-intel.js').includes("(r.demo?'DEMO · ':r.strategy==='trinity'?'TRINITY · ':'')"));
});
test('older manual history is read-only, deduplicated, and does not reopen trades',async()=>{
 const {olderPaperTrades}=await import('./build-public/workspace/trust-data.js');
 const old={id:'legacy-123',status:'CLOSED',automatic:false,symbol:'BTCUSD',side:'SHORT',entry:100,exit:102,riskAmount:25,pnlR:-0.43,openedAt:'2026-12-07T11:30:00Z',closedAt:'2026-12-07T11:34:00Z'};
 const storage={getItem:k=>{assert.equal(k,'gracex.private.paperTrades.v1');return JSON.stringify([old,old,{...old,id:'open',status:'OPEN'},{...old,id:'robot',automatic:true}]);},setItem:()=>assert.fail('No writes')};
 const rows=olderPaperTrades(storage);const {historyValues:renderedHistory}=await import('./build-public/workspace/trade-history.js');assert.equal(rows.length,1);assert.equal(renderedHistory(rows[0]).result,'-$10.75');
 assert.equal(olderPaperTrades(storage,rows).length,0);
});
test('an older check is not reported as a current entry or as never checked',async()=>{
 const {recordedMarketCheck}=await import('./build-public/workspace/trust-data.js');
 const row={checked_at:1000,detail:'1h must confirm the selected direction.',state:'ready'};
 const old=recordedMarketCheck(row,999999);assert.equal(old.state,'old');assert.equal(old.at,1000);assert.match(old.reason,/Last recorded/);
 assert.equal(recordedMarketCheck(row,10000).state,'quiet');
});
