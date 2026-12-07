const BLS='https://www.bls.gov/schedule/news_release/bls.ics';
const FED='https://www.federalreserve.gov/feeds/press_monetary.xml';
export const FED_CALENDAR='https://www.federalreserve.gov/newsevents/2026-December.htm';
export const BLS_CALENDAR='https://www.bls.gov/schedule/2026/12_sched_list.htm';
// Official ET times from the December schedule, finite to this 14-day experiment.
export const fedEvents=[
 {at:Date.parse('2026-12-09T19:00:00Z'),title:'FOMC decision',url:FED_CALENDAR},
 {at:Date.parse('2026-12-09T19:30:00Z'),title:'FOMC press conference',url:FED_CALENDAR}
];
const et=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function easternTime(stamp){
 const m=/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)\d\d$/.exec(stamp);
 if(!m)return NaN;
 const [y,mon,day,h,min]=m.slice(1).map(Number),naive=Date.UTC(y,mon-1,day,h,min);
 for(const off of [4,5]){
  const v=naive+off*3600000, parts=Object.fromEntries(et.formatToParts(v).map(p=>[p.type,Number(p.value)]));
  if(parts.year===y&&parts.month===mon&&parts.day===day&&parts.hour===h&&parts.minute===min)return v;
 }
 return NaN;
}
const material=new Set(['Consumer Price Index','Employment Situation','Producer Price Index']);
export function parseCalendar(raw){
 if(!/BEGIN:VCALENDAR/.test(raw)||!raw.includes('END:VCALENDAR'))throw Error('calendar_invalid');
 const calendar=raw.replace(/\r?\n[ \t]/g,'');const events=[];
 for(const m of calendar.matchAll(/BEGIN:VEVENT([\s\S]*?)END:VEVENT/g)){
  const title=/^SUMMARY:([^\r\n]+)/m.exec(m[1])?.[1]?.trim();
  if(!material.has(title))continue;
  const t=/^DTSTART(?:;TZID=(US-Eastern|America\/New_York))?:(\d{8}T\d{6}Z?)/m.exec(m[1]);
  if(!t)continue;
  const z=t[2].endsWith('Z'),x=t[2], at=z?Date.parse(x.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/,'$1-$2-$3T$4:$5:$6Z')):t[1]?easternTime(x):NaN;
  if(Number.isFinite(at))events.push({at,title,url:BLS_CALENDAR});
 }
 if(!events.length)throw Error('calendar_empty');
 return events;
}
const clean=x=>String(x??'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,'').replace(/&#39;|&apos;/g,"'").replace(/&quot;/g,'"').replace(/&amp;/g,'&').trim();
export function parseFed(raw,now){
 if(!/<rss\b/i.test(raw)||!raw.includes('</rss>'))throw Error('rss_invalid');
 const rows=[];
 for(const item of raw.matchAll(/<item>([\s\S]*?)<\/item>/gi)){
  const field=k=>clean(new RegExp('<'+k+'>([\\s\\S]*?)<\\/'+k+'>','i').exec(item[1])?.[1]);
  const title=field('title').slice(0,180),url=field('link'),at=Date.parse(field('pubDate'));
  if(title&&at<=now&&/^https:\/\/www\.federalreserve\.gov\/newsevents\/pressreleases\/monetary[a-z0-9]+\.htm$/i.test(url))rows.push({title,url,at});
 }
 if(!rows.length)throw Error('rss_empty');
 return rows.sort((a,b)=>b.at-a.at).slice(0,8);
}
async function text(url,fetcher){
 const signal=AbortSignal.timeout(7000);
 let response;
 try{response=await fetcher(url,{redirect:'error',signal,headers:{Accept:'text/calendar, application/rss+xml, text/xml, text/plain'}});}
 catch{throw Error(signal.aborted?'news_timeout':'news_connection');}
 if(!response.ok)throw Error(Number.isInteger(response.status)?'http_'+response.status:'news_unavailable');
 if(!response.body)throw Error('news_unavailable');
 const read=response.body.getReader();let s='',n=0;const decoder=new TextDecoder();
 try{while(true){const {value,done}=await read.read();if(done)break;n+=value.length;if(n>240000){await read.cancel();throw Error('news_too_large');}s+=decoder.decode(value,{stream:true});}return s+decoder.decode();}finally{read.releaseLock();}
}
// Map to bounded diagnostics only; never expose provider response bodies or raw errors.
const newsReason=r=>r.status==='fulfilled'?'ok':/^(?:http_[1-5][0-9]{2}|news_(?:timeout|connection|unavailable|too_large)|calendar_(?:empty|invalid)|rss_(?:empty|invalid))$/.test(r.reason?.message||'')?r.reason.message:'news_read_failed';
export async function refreshNews(old,now,fetcher){
 if(old?.checkedAt&&now-old.checkedAt<15*60000)return old;
 const [calendar,fed]=await Promise.allSettled([text(BLS,fetcher).then(parseCalendar),text(FED,fetcher).then(x=>parseFed(x,now))]);
 const cf=calendar.status==='fulfilled',rf=fed.status==='fulfilled';
 const events=cf?[...fedEvents,...calendar.value.filter(e=>e.at>=now-86400000&&e.at<=now+35*86400000)].sort((a,b)=>a.at-b.at):old?.events||fedEvents;
 const headlines=rf?fed.value:old?.headlines||[];
 return {checkedAt:now,calendarAt:cf?now:old?.calendarAt||0,fedAt:rf?now:old?.fedAt||0,events,headlines,diagnostics:{calendar:newsReason(calendar),federalReserve:newsReason(fed)}};
}
export function newsGate(news,now){
 const scheduled=(news?.events||fedEvents).find(e=>e.at>=now-45*60000&&e.at<=now+30*60000);
 if(scheduled)return {code:'news_window',event:scheduled};
 if(!news?.calendarAt||!news?.fedAt||now-news.calendarAt>60*60000||now-news.fedAt>60*60000)return {code:'news_unverified'};
 const item=news.headlines.find(e=>e.at<=now&&now-e.at<=45*60000&&/fomc statement|monetary policy|interest rate|discount rate|federal funds/i.test(e.title));
 return item?{code:'news_window',event:item}:{code:'clear'};
}
