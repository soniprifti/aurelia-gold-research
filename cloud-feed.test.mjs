import test from 'node:test';
import assert from 'node:assert/strict';
import {marketBars} from './cloud-feed.mjs';
import {parseOHLC} from './market-feed.mjs';

const step=900_000, now=Math.floor(Date.now()/step)*step+250;
const market=['BTCUSD','kraken','XBTUSD'];
const rows=Array.from({length:720},(_,i)=>[(now-250-(719-i)*step)/1000,'100','101','99','100','100',String(i),'5']);
const body=bars=>({error:[],result:{XXBTZUSD:bars,last:1}});
const expected=(bars=rows)=>parseOHLC(body(bars),'15m',now).bars.filter(b=>!b.isOpen&&b.time+step<=now).slice(-120);

test('Kraken uses the stable full-history URL, reads the latest 120 closes, and makes a single request',async()=>{
 const calls=[];
 const actual=await marketBars(market,'15m',async u=>{
  const url=new URL(u);calls.push(url);
  // Fixture for the production request regression.
  if(url.searchParams.has('since'))return new Response(null,{status:526});
  return Response.json(body(rows));
 },now);
 assert.deepEqual(calls.map(String),['https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=15']);
 assert.equal(actual.length,120);
 assert.equal(actual.at(-1).time,now-250-step);
 assert.deepEqual(actual,expected());
});

test('Kraken does not fill missing candles or request sparse data more than once',async()=>{
 const sparse=rows.slice(-55).filter((_,i)=>i%2===0);let calls=0;
 const actual=await marketBars(market,'15m',async()=>{calls++;return Response.json(body(sparse))},now);
 assert.equal(calls,1);
 assert.deepEqual(actual,expected(sparse));
});

test('Kraken failures remain visible and are not retried',async()=>{
 let calls=0;
 assert.deepEqual(await marketBars(market,'15m',async()=>{calls++;return Response.json(body(rows))},now),expected());
 assert.equal(calls,1);
 for(const res of [()=>new Response(null,{status:503}),()=>new Response(null,{status:526}),()=>Response.json({error:['Unavailable']})]){
  calls=0;
  await assert.rejects(()=>marketBars(market,'15m',async()=>{calls++;return res()},now),e=>['http_503','http_526','invalid_candles'].includes(e.code));
  assert.equal(calls,1);
 }
});
