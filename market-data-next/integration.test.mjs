import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {krakenSpotBars,krakenFreshChartBars} from './kraken-bars.mjs';
import {parseOHLC} from '../market-feed.mjs';
import {overlayLiveBars,closedDecisionRows} from './live-merge.mjs';
import {aggregateSeries} from './aggregate.mjs';
import {openArchive} from './archive-store.mjs';
import {connectCandles} from './connection.mjs';
import {momentumSeries} from './study-momentum.mjs';

const step=60000, t=Date.UTC(2024,1,1),now=t+3*step+2000;
const row=i=>[ (t+i*step)/1000,'100.05','101','99','100.25','100','4','12'];
const msg=rows=>({error:[],result:{XXBTZUSD:rows,last:1234}});
const identity={venue:'kraken',base:'BTC',quote:'USD'}, market='kraken:spot:BTC:USD';
test('chart and robot share exact exchange candles and do not close the last REST bar',()=>{
 const data=msg([row(0),row(1),row(2)]),bars=krakenFreshChartBars(data,'1m',now);
 assert.deepEqual(bars,parseOHLC(data,'1m',now).bars);
 assert.equal(bars[1].verifiedClosed,true);assert.equal(bars[1].trades,12);
 assert.equal(bars[2].verifiedClosed,false);assert.equal(bars[2].isOpen,true);
 assert.throws(()=>krakenSpotBars(msg([row(0),row(0),row(1)]),'1m',now),/unordered/);
 const damaged=row(1);damaged[6]=null;assert.throws(()=>krakenSpotBars(msg([row(0),damaged]),'1m',now),/Invalid/);
});
test('stream ticks never replace verified bars or promote to closed during an outage',()=>{
 const data=msg([row(0),row(1),row(2)]),bars=krakenFreshChartBars(data,'1m',now);
 const overlay=overlayLiveBars(bars,[{...bars[1],close:101,trades:90,receivedAt:now}, {...bars[2],time:t+3*step,receivedAt:now,trades:19}]);
 assert.deepEqual(overlay[1],bars[1]);assert.equal(overlay[3].verifiedClosed,false);
 assert.equal(closedDecisionRows(overlay,step,now),null);
 const recovered=overlayLiveBars(krakenFreshChartBars(msg([row(0),row(1),row(2),row(3)]),'1m',now),[overlay[3]]);
 assert.equal(closedDecisionRows(recovered,step,now).at(-1).time,t+2*step);
});
test('February monthly bars use calendar boundaries and refuse aggregates with missing source days',()=>{
 const daily=Array.from({length:29},(_,i)=>({time:t+i*86400000,open:100,high:103,low:98,close:101+i/100,volume:4,trades:5,isOpen:false}));
 const args={market,interval:'1d',bars:daily},after=Date.UTC(2024,2,1);
 const m=aggregateSeries(args,'1M',after);assert.equal(m.bars.length,1);assert.equal(m.bars[0].volume,116);
 assert.equal(m.bars[0].trades,145);assert.equal(m.bars[0].close,101.28);
 const bad=aggregateSeries({...args,bars:daily.filter((_,i)=>i!==10)},'1M',after);
 assert.equal(bad.bars.length,0);assert.deepEqual(bad.missing,[t]);assert.equal(m.completeHistory,false);
});
test('durable archive paging persists, resumes by checksum and rolls back conflicts',()=>{
 const dir=mkdtempSync(join(tmpdir(),'gx-archive-')),path=join(dir,'stage.db');
 let store=openArchive(path);
 const csv=(i,v=100)=>[ (t+i*step)/1000,v,103,98,101,4,12].join(',');
 const importFirst={identity,period:'1m',digest:'a'.repeat(64),licence:'test fixture generated locally',rows:[csv(0),csv(1)],now};
 try{
  assert.equal(store.add(importFirst).inserted,2);store.close();store=openArchive(path);
  assert.equal(store.add(importFirst).alreadyImported,true);
  assert.throws(()=>store.add({...importFirst,digest:'b'.repeat(64),rows:[csv(2),csv(0,102)]}),/Conflicting/);
  const a=store.page(market,'1m',{limit:1});assert.equal(a.bars[0].time,t+step);assert.equal(a.bars[0].trades,12);assert.equal(a.nextBefore,t+step);
  const b=store.page(market,'1m',{before:a.nextBefore,limit:1});assert.equal(b.bars[0].time,t);assert.equal(b.nextBefore,null);assert.equal(b.completeHistory,false);
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
test('the connection recovers after a disconnect without treating heartbeat as price or WS as closed',async()=>{
 const sockets=[],states=[],updates=[],jobs=[],ticks=new Set();let when=now,syncs=0;
 class Transport extends EventTarget{
  constructor(){super();sockets.push(this);}
  send(data){this.sent=JSON.parse(data);}
  emit(type,data){this.dispatchEvent(type==='message'?new MessageEvent(type,{data:JSON.stringify(data)}):new Event(type));}
  close(){}
 }
 const close=connectCandles({pairs:['BTC/USD'],interval:'1m',Socket:Transport,readClosed:async()=>{syncs++;return new Map([['BTC/USD',[{time:t,verifiedClosed:true,isOpen:false}]]]);},
  onUpdate:(_,v)=>updates.push(v),onState:s=>states.push(s),now:()=>when,random:()=>.5,timers:{setInterval:f=>{ticks.add(f);return f;},clearInterval:f=>ticks.delete(f),setTimeout:f=>(jobs.push(f),f),clearTimeout(){}}});
 sockets[0].emit('open');await Promise.resolve();assert.equal(syncs,1);assert.equal(sockets[0].sent.params.symbol[0],'BTC/USD');
 sockets[0].emit('message',{channel:'heartbeat'});assert.equal(states.at(-1),'connected_no_recent_trade');
 sockets[0].emit('message',{channel:'ohlc',type:'update',data:[{symbol:'BTC/USD',interval:1,interval_begin:new Date(t+3*step).toISOString(),open:100,high:101,low:99,close:100,volume:8,trades:12}]});
 assert.equal(states.at(-1),'streaming');assert.equal(updates.at(-1).at(-1).verifiedClosed,false);
 sockets[0].emit('close');assert.equal(states.at(-1),'offline');jobs.shift()();
 sockets[1].emit('open');await Promise.resolve();assert.equal(syncs,2);
 close();when+=30001;for(const f of ticks)f();assert.equal(ticks.size,0);
});
test('Wilder RSI and Stochastic RSI calculations have a shared non-lookahead result',()=>{
 const prices=Array.from({length:95},(_,i)=>100+.2*i+2*Math.sin(i/3));
 const m=momentumSeries(prices);assert.deepEqual(m[63],momentumSeries(prices.slice(0,64)).at(-1));
 const k=m.at(-1);assert.ok([k.rsi,k.stochRsiK,k.stochRsiD].every(v=>v>=0&&v<=100));
 assert.deepEqual(momentumSeries(prices.map(()=>100)).at(-1),{rsi:50,stochRsiK:50,stochRsiD:50,flat:true});
});

test('chart pages older verified candles without overlap or loss on refresh',async()=>{
 const {prependHistory,retainChartHistory}=await import('./chart-history.mjs');
 const a=[0,1,2,3,4].map(i=>({time:t+i*step,isOpen:i===0,verifiedClosed:i!==0}));
 const visible=a.slice(3),extended=prependHistory(visible,a);
 assert.deepEqual(extended.map(x=>x.time),a.slice(1).map(x=>x.time));
 assert.deepEqual(retainChartHistory(extended,[{...a[3],fixed:true},a[4]]).map(x=>x.fixed||false),[false,false,true,false]);
});

test('instrument discovery preserves every quote and never guesses a delisting',async()=>{
 const {instrumentSnapshot,reconcileCatalog}=await import('./catalog.mjs');
 const assets=['BTC','USD','EUR'].map(id=>({id}));
 const pairs=[{base:'BTC',quote:'USD',symbol:'BTC/USD',status:'online'},{base:'BTC',quote:'EUR',symbol:'BTC/EUR',status:'online'}];
 const data=x=>({channel:'instrument',type:'snapshot',data:{assets,pairs:x}});
 const markets=instrumentSnapshot(data(pairs));assert.deepEqual(markets.map(x=>x.market),['kraken:spot:BTC:USD','kraken:spot:BTC:EUR']);
 const next=reconcileCatalog(markets,instrumentSnapshot(data(pairs.slice(0,1))));
 assert.equal(next[1].status,'not_in_snapshot');assert.equal(next[1].liveEligible,false);
 assert.throws(()=>instrumentSnapshot({...data(pairs),type:'update'}));
});
