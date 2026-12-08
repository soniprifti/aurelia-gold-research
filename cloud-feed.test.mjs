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
  // Kraken itself is never retried; one Coinbase backup attempt is separate.
  await assert.rejects(()=>marketBars(market,'15m',async url=>{if(new URL(url).hostname==='api.kraken.com')calls++;return res()},now),e=>['http_503','http_526','invalid_candles'].includes(e.code));
  assert.equal(calls,1);
 }
});

test('Kraken failure falls back to Coinbase candles and quote; 4h is built from complete 1h candles', async () => {
  const { marketBars, marketQuote, coinbaseProduct } = await import('./cloud-feed.mjs');
  assert.equal(coinbaseProduct('BTCUSD'), 'BTC-USD');
  assert.equal(coinbaseProduct('ETHUSDT'), 'ETH-USDT');
  assert.equal(coinbaseProduct('USD'), null);
  const hour = 3600000, now = Math.floor(Date.UTC(2026, 11, 8, 14, 42) / hour) * hour + 42 * 60000;
  const coinbase = async url => {
    const u = new URL(url);
    if (u.hostname === 'api.kraken.com') return new Response(null, { status: 503 });
    if (u.pathname.endsWith('/ticker')) return Response.json({ bid: '100', ask: '100.5', price: '100.2' });
    const sec = Number(u.searchParams.get('granularity')), end = u.searchParams.get('end') ? Date.parse(u.searchParams.get('end')) : now;
    const last = Math.floor(end / (sec * 1000)) * sec;
    return Response.json(Array.from({ length: 300 }, (_, i) => { const t = last - i * sec; return [t, 98 - (t % 7), 103 + (t % 5), 100, 101, 10]; }));
  };
  const m = ['BTCUSD', 'kraken', 'XBTUSD'];
  const five = await marketBars(m, '5m', coinbase, now);
  assert.equal(five.length, 120);
  assert.ok(five.every(b => b.time + 300000 <= now && !b.isOpen));
  const four = await marketBars(m, '4h', coinbase, now);
  assert.equal(four.length, 120);
  assert.ok(four.every(b => b.time % (4 * hour) === 0 && b.volume === 40 && b.open === 100 && b.close === 101));
  const q = await marketQuote(m, coinbase);
  assert.deepEqual([q.bid, q.ask, q.source], [100, 100.5, 'Coinbase spot · backup']);
  const allDown = async () => new Response(null, { status: 503 });
  await assert.rejects(marketBars(m, '5m', allDown, now), e => e.code === 'http_503');
  const fx = async url => new URL(url).hostname === 'api.exchange.coinbase.com' ? assert.fail('FX must not use Coinbase') : new Response(null, { status: 502 });
  await assert.rejects(marketBars(['EURUSD', 'fx', 'EURUSD'], '5m', fx, now), e => e.code === 'http_502');
});
