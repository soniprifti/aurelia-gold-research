import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {researchDecision,paperOpen,handlePaperExit,runTrial,trialStatus} from './paper-trial.mjs';
import {parseCalendar,parseFed,newsGate,refreshNews} from './trial-news.mjs';
import {api} from './worker.mjs';
const raw=JSON.parse(readFileSync(new URL('./trial-fixture.json',import.meta.url)));
const rows=(key,at,step)=>raw[key].filter(x=>x[0]+step<=at).map(([t,o,h,l,c,v])=>({t,o,h,l,c,volume:v}));
const wire=a=>a.map(x=>({time:x.t*1000,open:x.o,high:x.h,low:x.l,close:x.c,volume:x.volume}));
const goodNews=(n)=>({checkedAt:n,calendarAt:n,fedAt:n,events:[],headlines:[]});
test('news parses actual time zone, checks sources and blocks scheduled releases, no directional vote',()=>{
 const c=parseCalendar('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;TZID=US-Eastern:20261210T083000\r\nSUMMARY:Consumer Price Index\r\nEND:VEVENT\r\nEND:VCALENDAR');
 assert.equal(new Date(c[0].at).toISOString(),'2026-12-10T13:30:00.000Z');
 const n=c[0].at-25*60000;assert.equal(newsGate({...goodNews(n),events:c},n).code,'news_window');
 assert.equal(newsGate(null,n).code,'news_unverified');
 assert.equal(newsGate(goodNews(n),n+61*60000).code,'news_unverified');
 const xml='<rss><item><title>Federal Reserve issues FOMC statement</title><link><![CDATA[https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm]]></link><pubDate>Wed, 09 Dec 2026 19:00:00 GMT</pubDate></item></rss>';
 const t=Date.parse('2026-12-09T19:02Z');assert.equal(newsGate({...goodNews(t),headlines:parseFed(xml,t)},t).code,'news_window');
});
test('actual fixture transitions watch to separate confirmation, rejects stale quotes and never uses the old open',()=>{
 const [watchAt,conf]=raw.times;const w=researchDecision(rows('candles',watchAt,3600),rows('higher',watchAt,14400),watchAt);assert.equal(w.code,'heads-up');
 const d=researchDecision(rows('candles',conf,3600),rows('higher',conf,14400),conf);assert.equal(d.code,'confirmed');
 const now=conf*1000+120000, q={bid:78431,ask:78435,localReceivedAt:now};const p=paperOpen(d,q,now,'BTCUSD');assert.ok(p);assert.equal(p.entry,78435);assert.equal(p.paperRiskUsd,25);
 assert.equal(paperOpen(w,q,now,'BTCUSD'),null);assert.equal(paperOpen(d,q,now+20000,'BTCUSD'),null);
 const entryHour={t:conf,o:p.entry,h:p.target+20,l:p.stop-20,c:p.entry};
 const after={...entryHour,t:conf+3600,o:p.stop-10};
 assert.equal(handlePaperExit(p,[entryHour],now+3600000).status,'OPEN');
 const closed=handlePaperExit(p,[entryHour,after],now+7200000);
 assert.equal(closed.status,'CLOSED');assert.equal(closed.exit,p.stop-10);assert.ok(closed.pnlUsd<0);
});
function dbFixture(){
 const s=new DatabaseSync(':memory:');s.exec('CREATE TABLE gx8_control(id INTEGER PRIMARY KEY, enabled INTEGER);INSERT INTO gx8_control VALUES(1,1)');
 const DB={prepare(q){const st=s.prepare(q);const wrap=(...a)=>({async run(){return{meta:{changes:Number(st.run(...a).changes)}}},async first(){return st.get(...a)||null}});return {...wrap(),bind:wrap}}};
 return {s,DB};
}
test('durable trial is separate, locks duplicate cron runs and opens only after verified news',async()=>{
 const {s,DB}=dbFixture();const env={DB}, scan=t=>t*1000+120000;
 let quotes=0;
 const run=(t,news)=>runTrial(env,{now:scan(t),clock:()=>scan(t),bars:async(_m,period)=>wire(rows(period==='1h'?'candles':'higher',t,period==='1h'?3600:14400)),quote:async()=>{quotes++;return{bid:78431,ask:78435,localReceivedAt:scan(t)}},news});
 const [w,c]=raw.times;
 // Start before both setup and confirmation; initial historical makes no retroactive position.
 await run(w-3600,async()=>goodNews(scan(w-3600)));
 await run(w,async()=>goodNews(scan(w)));
 await Promise.all([run(c,async()=>goodNews(scan(c))),run(c,async()=>goodNews(scan(c)))]);
 const d=await trialStatus(DB,scan(c));assert.equal(d.trades.length,1);assert.equal(quotes,1);assert.equal(d.realOrders,false);
 assert.equal((await api(new Request('https://gracex.soniprifti77.workers.dev/api/robot/trial',{method:'POST'}),env)).status,405);
 assert.deepEqual(s.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'gx8_trades'").all(),[]);
 s.close();
});

test('official news diagnostics separate HTTP errors from bad content without bypassing the gate',async()=>{
 const now=Date.parse('2026-12-07T23:00Z');
 const report=await refreshNews(null,now,async url=>url.includes('bls.gov')
  ?new Response('private provider body',{status:403}):new Response('<html>not RSS</html>'));
 assert.deepEqual(report.diagnostics,{calendar:'http_403',federalReserve:'rss_invalid'});
 assert.equal(report.calendarAt,0);assert.equal(report.fedAt,0);
 assert.equal(newsGate(report,now).code,'news_unverified');
 assert.ok(!JSON.stringify(report).includes('private provider body'));
});
