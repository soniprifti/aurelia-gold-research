// 13 months of closed Coinbase candles (5m, 15m, 1h) for the HighWin universe. 3 coins at a time.
import {writeFileSync,existsSync} from 'node:fs';
const out=(process.argv[2]||'hw').replace(/\/?$/,'/');
const coins='BTC ETH SOL XRP ZEC NEAR STRK ALGO HYPE LTC ADA DOGE LINK ENA SUI XLM TAO PEPE ZETA VVV AAVE CRV QNT TON AVAX PAXG TRUST BCH BNB PUMP'.split(' ');
const END=Date.parse('2026-12-08T00:00:00Z')/1000,DAYS=400,plan={'1h':3600,'15m':900,'5m':300};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function get(url){for(let a=0;a<6;a++){try{const r=await fetch(url,{headers:{'user-agent':'gracex-research'}});if(r.status===429){await sleep(1500*(a+1));continue;}if(!r.ok)return {err:r.status};return {data:await r.json()};}catch(e){await sleep(1000*(a+1));}}return {err:'net'};}
async function coin(c){for(const [iv,g] of Object.entries(plan)){
 const f=out+c+'USD-'+iv+'.json';if(existsSync(f))continue;
 const start=END-DAYS*86400;const rows=new Map();let bad=null;
 for(let t=start;t<END;t+=g*300){const e=Math.min(END,t+g*300);
  const r=await get(`https://api.exchange.coinbase.com/products/${c}-USD/candles?granularity=${g}&start=${new Date(t*1000).toISOString()}&end=${new Date(e*1000).toISOString()}`);
  if(r.err){bad=r.err;break;}for(const [ts,lo,hi,op,cl,vol] of r.data)if(ts+g<=END)rows.set(ts,{time:ts*1000,open:op,high:hi,low:lo,close:cl,volume:vol});await sleep(250);}
 if(bad){console.log(c,iv,'fail',bad);return;}
 const bars=[...rows.values()].sort((a,b)=>a.time-b.time);writeFileSync(f,JSON.stringify(bars));console.log(c,iv,bars.length);
}}
const queue=[...coins];await Promise.all([0,1,2].map(async()=>{while(queue.length)await coin(queue.shift());}));
console.log('DONE');
