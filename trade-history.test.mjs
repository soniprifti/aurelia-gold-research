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
 assert.match(src('paper-desk.js'),/tradeHistoryRow\(p,\{label:marketName\(p.market\),hide:privateResults\(\)/);
 assert.match(src('paper-desk.js'),/reviewed=\{\.\.\.plan,market:selected,at:Date.now\(\),pendingEntry:trigger,paperRiskUsd\}/);
 assert.match(src('workspace-state.js'),/paperRisk:text\('paperRisk'\)/);
 assert.match(src('robot-desk.js'),/tradeHistoryRow\(p,\{label:displaySymbol\(p.symbol\),robot:true/);
});
