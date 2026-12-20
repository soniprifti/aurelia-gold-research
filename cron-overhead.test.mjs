import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {init,runCentral,SCAN_PER_RUN} from './central.mjs';
test('batch only reads active catalog symbols and prunes each journal once',async()=>{
 const sql=new DatabaseSync(':memory:'),reads=[],runs=[];
 const DB={prepare(q){
  const stmt=sql.prepare(q),wrap=(...args)=>({
   async run(){runs.push(q);return {meta:{changes:Number(stmt.run(...args).changes)}}},
   async first(){return stmt.get(...args)||null},
   async all(){const results=stmt.all(...args);reads.push({q,results});return {results}}
  });
  return {...wrap(),bind:wrap};
 },async batch(b){return Promise.all(b.map(x=>x.run()))}};
 await init(DB);
 const now=Date.UTC(2026,11,20),markets=Array.from({length:30},(_,i)=>['LIVE'+String(i).padStart(2,'0'),'kraken','P'+i]);
 const addScan=sql.prepare('INSERT INTO gx8_scans VALUES(?,?,?,?,?,?)');
 for(const [sym] of markets)addScan.run(sym,now-3600000,null,'ready',null,'none');
 for(let i=0;i<740;i++)addScan.run('OLD'+i,now-3600000,null,'ready',null,'none');
 sql.prepare('INSERT INTO gx12_scan_log VALUES(?,?,?,?,?,?)').run('OLD0',now-8*864e5,null,'ready',null,'none');
 sql.prepare('INSERT INTO gx15_trinity VALUES(?,?,?,?)').run('old','OLD0',now-15*864e5,'{}');
 sql.prepare("INSERT INTO gx15_news VALUES(1,?,?, '[]')").run(now,now);
 const scanned=[];
 await runCentral({DB},{now,catalog:async()=>markets,analyze:async([symbol])=>{scanned.push(symbol);return {state:'ready',frames:{},barTime:now-300000}}});
 assert.deepEqual(scanned,markets.slice(0,SCAN_PER_RUN).map(m=>m[0]));
 const scheduling=reads.filter(x=>x.q.startsWith('SELECT symbol,checked_at,bar_time,state FROM gx8_scans'));
 assert.equal(scheduling.length,1);
 assert.equal(scheduling[0].results.length,30);
 assert.equal(runs.filter(q=>q.startsWith('DELETE FROM gx12_scan_log')).length,1);
 assert.equal(runs.filter(q=>q.startsWith('DELETE FROM gx15_trinity')).length,1);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM gx12_scan_log').get().n,SCAN_PER_RUN);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM gx15_trinity').get().n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM gx8_scans').get().n,770);
 sql.close();
});
