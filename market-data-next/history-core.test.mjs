import test from 'node:test';
import assert from 'node:assert/strict';
import {marketKey,normalizeBar,fromArchiveRow,mergeSeries,coverage} from './history-core.mjs';
const t=Date.UTC(2026,0,1), now=t+600000;
const market=marketKey({venue:'kraken',base:'BTC',quote:'USD'});
const b=fromArchiveRow(`${t/1000},100,103,99,102,4,12`,'1m',now);
const s={market,interval:'1m',bars:[b]};
test('archive validation and identity',()=>{
 assert.equal(market,'kraken:spot:BTC:USD');
 assert.equal(b.close,102);
 assert.equal(b.isOpen,false);
 assert.throws(()=>normalizeBar({...b,high:90},'1m',now));
 assert.throws(()=>normalizeBar({...b,volume:null},'1m',now));
});
test('deduplication and missing history',()=>{
 const merged=mergeSeries(s,{...s,bars:[{...b,time:t+120000},b]},now);
 assert.equal(merged.bars.length,2);
 assert.equal(coverage(merged,now).gaps[0].missing,1);
 assert.equal(coverage(merged,now).complete,false);
});
test('reject mixed venues and contradictory closed candles',()=>{
 assert.throws(()=>mergeSeries(s,{...s,market:'other:spot:BTC:USD'},now));
 assert.throws(()=>mergeSeries(s,{...s,bars:[{...b,close:101}]},now));
 assert.equal(mergeSeries(s,{...s,bars:[{...b,isOpen:true,close:101}]},now).bars[0].close,102);
});