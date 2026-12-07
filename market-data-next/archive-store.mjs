// Local staging store. Uses Node's SQLite, not a deployed binding or paid service.
import {DatabaseSync} from 'node:sqlite';
import {normalizeBar,marketKey,fromArchiveRow} from './history-core.mjs';
import {bucketOpen} from './candle-clock.mjs';
export function openArchive(path){
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS candles(market TEXT,period TEXT,t INTEGER,o REAL,h REAL,l REAL,c REAL,v REAL,n INTEGER,PRIMARY KEY(market,period,t)) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS receipts(market TEXT,period TEXT,digest TEXT,licence TEXT,records INTEGER,PRIMARY KEY(market,period,digest)) WITHOUT ROWID;`);
 const get=db.prepare('SELECT * FROM candles WHERE market=? AND period=? AND t=?');
 const put=db.prepare('INSERT INTO candles VALUES(?,?,?,?,?,?,?,?,?)');
 const receipt=db.prepare('SELECT records FROM receipts WHERE market=? AND period=? AND digest=?');
 const save=db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)');
 const older=db.prepare('SELECT * FROM candles WHERE market=? AND period=? AND t<? ORDER BY t DESC LIMIT ?');
 const head=db.prepare('SELECT MIN(t) AS first,MAX(t) AS last,COUNT(*) AS count FROM candles WHERE market=? AND period=?');
 const gate=(m,p)=>{if(typeof m!=='string'||!/^[a-z0-9_-]+:[a-z0-9_-]+:[A-Z0-9_-]+:[A-Z0-9_-]+$/.test(m))throw Error('invalid market key');bucketOpen(0,p);};
 return {
  close:()=>db.close(),
  add({identity,period,digest,licence,rows,now=Date.now()}){
   const market=marketKey(identity);gate(market,period);
   if(!/^[a-f0-9]{64}$/.test(digest)||typeof licence!=='string'||!licence.trim()||licence.length>2048||!rows||typeof rows[Symbol.iterator]!=='function')throw Error('Verified source digest, terms reference and rows required');
   db.exec('BEGIN IMMEDIATE');
   try{
    const prior=receipt.get(market,period,digest);
    if(prior){db.exec('COMMIT');return {records:prior.records,inserted:0,alreadyImported:true};}
    let records=0,inserted=0;
    for(const raw of rows){
     const b=typeof raw==='string'?fromArchiveRow(raw,period,now):normalizeBar(raw,period,now);
     if(b.isOpen||b.time!==bucketOpen(b.time,period))throw Error('Incomplete or off-grid candle');
     const old=get.get(market,period,b.time),canon=[b.open,b.high,b.low,b.close,b.volume,b.trades??null];
     if(old&&['o','h','l','c','v','n'].some((k,i)=>old[k]!==canon[i]))throw Error('Conflicting archived candle');
     if(!old){put.run(market,period,b.time,...canon);inserted++;}
     records++;
    }
    if(records===0)throw Error('Empty archive');
    save.run(market,period,digest,licence,records);db.exec('COMMIT');return {records,inserted,alreadyImported:false};
   }catch(e){db.exec('ROLLBACK');throw e;}
  },
  page(market,interval,{before=Number.MAX_SAFE_INTEGER,limit=500}={}){
   gate(market,interval);
   if(!Number.isSafeInteger(limit)||limit<1||limit>2000||!Number.isSafeInteger(before)||before<=0)throw Error('invalid history request');
   const list=older.all(market,interval,before,limit+1),rows=list.slice(0,limit).reverse();
   const bars=rows.map(r=>({time:r.t,open:r.o,high:r.h,low:r.l,close:r.c,volume:r.v,...(r.n==null?{}:{trades:r.n}),isOpen:false}));
   return {market,interval,bars,nextBefore:list.length>limit?bars[0].time:null,earliestCached:head.get(market,interval).first,completeHistory:false};
  }
 };
}
