import test from 'node:test';
import assert from 'node:assert/strict';
import {marketBars} from './cloud-feed.mjs';
import {parseOHLC} from './market-feed.mjs';

const step=900_000, now=Math.floor(Date.now()/step)*step+250;
const market=['BTCUSD','kraken','XBTUSD'];
const rows=Array.from({length:720},(_,i)=>[(now-250-(719-i)*step)/1000,'100','101','99','100','100',String(i),'5']);
const body=bars=>({error:[],result:{XXBTZUSD:bars,last:1}});
const expected=(bars=rows)=>parseOHLC(body(bars),'15m').bars.filter(b=>!b.isOpen&&b.time+step<=now).slice(-120);

test('Kraken requests recent bars once, preserving exact full-history output and excluding open candle',async()=>{
 const calls=[];
 const actual=await marketBars(market,'15m',async u=>{
  const url=new URL(u);calls.push(url);
  return Response.json(body(rows.filter(r=>r[0]>Number(url.searchParams.get('since')))));
 },now);
 assert.equal(calls.length,1);
 assert.equal(Number(calls[0].searchParams.get('since')),Math.floor((now-124*step)/1000));
 assert.deepEqual(actual,expected());
});

test('Kraken restores full history for sparse markets with one fallback',async()=>{
 const sparse=rows.filter((_,i)=>i%2===1); const calls=[];
 const actual=await marketBars(market,'15m',async u=>{
  const url=new URL(u);calls.push(url.searchParams.has('since'));
  return Response.json(body(sparse.filter(r=>r[0]>Number(url.searchParams.get('since')))));
 },now);
 assert.deepEqual(calls,[true,false]);
 assert.deepEqual(actual,expected(sparse));
});

test('Kraken full response remains valid when Kraken ignores since; failures are not retried',async()=>{
 let calls=0;
 assert.deepEqual(await marketBars(market,'15m',async()=>{calls++;return Response.json(body(rows))},now),expected());
 assert.equal(calls,1);
 for(const res of [()=>new Response(null,{status:503}),()=>Response.json({error:['Unavailable']})]){
  calls=0;
  await assert.rejects(()=>marketBars(market,'15m',async()=>{calls++;return res()},now),e=>['http_503','invalid_candles'].includes(e.code));
  assert.equal(calls,1);
 }
});
