import test from 'node:test';
import assert from 'node:assert/strict';
import {subscription,parseStream,connectionState,retryDelay} from './live-protocol.mjs';
import {historyPage,loadPreviousPage} from './history-page.mjs';
const now=Date.UTC(2026,11,7,12), t=now-600000;
const row={symbol:'BTC/USD',interval:1,interval_begin:new Date(now-60000).toISOString(),open:100,high:103,low:99,close:102,volume:7};
const market='kraken:spot:BTC:USD', interval='1m';
const series={market,interval,bars:Array.from({length:6},(_,i)=>({time:t+i*60000,open:100,high:103,low:99,close:102,volume:7,isOpen:false}))};
test('stream rejects unknown symbols and intervals',()=>{
 assert.deepEqual(subscription(['BTC/USD','BTC/USD'],'1m').params.symbol,['BTC/USD']);
 assert.throws(()=>subscription(['BTC/USD'],'12h'));
 assert.throws(()=>parseStream({channel:'ohlc',type:'update',data:[{...row,symbol:'ETH/USD'}]},['BTC/USD'],'1m',now));
 const e=parseStream({channel:'ohlc',type:'update',data:[row]},['BTC/USD'],'1m',now).bars[0];
 assert.equal(e.market,market);assert.equal(e.bar.isOpen,true);assert.equal(e.verifiedClosed,false);
});
test('connection health separates inactivity from stale and offline',()=>{
 assert.equal(connectionState({connected:false,now}),'offline');
 assert.equal(connectionState({connected:true,lastMessage:now,lastMarketEvent:now-60000,now}),'connected_no_recent_trade');
 assert.equal(connectionState({connected:true,lastMessage:now-60000,now}),'stale');
 assert.equal(retryDelay(20,()=>1),60000);
});
test('history cursors never overlap or claim full coverage',async()=>{
 const a=historyPage(series,{limit:3,now});
 const b=await loadPreviousPage(q=>historyPage(series,{...q,now}),{market,interval,before:a.nextBefore,limit:3});
 assert.equal(a.bars.length,3);assert.equal(b.bars.length,3);
 assert.ok(b.bars.at(-1).time<a.bars[0].time);
 assert.equal(b.nextBefore,null);assert.equal(b.completeHistory,false);
 await assert.rejects(loadPreviousPage(()=>({...a,market:'wrong'}),{market,interval,before:a.nextBefore,limit:3}));
});