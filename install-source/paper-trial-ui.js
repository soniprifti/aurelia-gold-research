const box=document.getElementById('gx-trial');
const time=n=>Number.isFinite(n)?new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'UTC',hourCycle:'h23'}).format(n)+' UTC':'—';
const price=n=>Number.isFinite(n)?new Intl.NumberFormat('en-GB',{maximumFractionDigits:6}).format(n):'—';
const cash=n=>Number.isFinite(n)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',signDisplay:'exceptZero'}).format(n):'—';
const make=(tag,value)=>{const n=document.createElement(tag);if(value)n.textContent=value;return n;};
const labels={market_unverified:'Market feed unverified',no_trend:'4h direction not clear',no_setup:'No matching setup','heads-up':'Watching a sweep',confirmed:'Confirmation seen',paper_open:'Paper position opened',news_window:'Paused around official news',news_unverified:'News check unverified; no new entry',trial_paused:'Trial paused',trial_ended:'Trial ended',entry_not_available:'Price moved or quote not verified',before_trial:'Pre-trial example; not entered',risk_limit:'Paper position limit'};
if(box){
 let working=false;
 const host=id=>document.getElementById(id);
 const clear=(id,children)=>host(id).replaceChildren(...children);
 const link=x=>{const a=make('a',x.title);try{const u=new URL(x.url);if(u.protocol==='https:'&&['www.bls.gov','www.federalreserve.gov'].includes(u.hostname)){a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';}}catch{}return a;};
 async function load(){
  if(working)return;working=true;
  try{
   const res=await fetch('/api/robot/trial',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!res.ok)throw Error();
   const d=await res.json();if(d.kind!=='paper-experiment'||!Array.isArray(d.scans))throw Error();
   const latest=Math.max(0,...d.scans.map(x=>x.checkedAt||0)),quiet=latest&&Date.now()-latest>80*60000;
   host('gx-trial-status').textContent=d.state==='running'?(quiet?'Last scan is out of date':'Paper trial running'):d.state==='paused'?'Paper trial paused':d.state==='ended'?'Paper trial ended':'Waiting for the first scan';
   host('gx-trial-clock').textContent=(latest?'Last scan '+time(latest)+' · ':'')+'New entries end '+time(d.endsAt);
   const n=d.news||{},g=n.gate||{};host('gx-trial-news-status').textContent=g.code==='news_window'?'News window: '+g.event?.title:g.code==='clear'?'Official feeds checked · no listed event in the entry window':'Official feeds not verified · new entries held';
   clear('gx-trial-news',[...(n.upcoming||[]).slice(0,2),...(n.headlines||[]).slice(0,1)].map(x=>{const li=make('li');li.append(link(x),make('small',time(x.at)));return li;}));
   clear('gx-trial-scans',d.scans.map(s=>{const li=make('li');li.append(make('strong',s.symbol.replace(/USD$/,'/USD')),make('span',labels[s.code]||'No verified decision'));return li;}));
   clear('gx-trial-trades',d.trades?.length?d.trades.slice(0,8).map(t=>{const li=make('li'),dollar=make('strong',t.status==='CLOSED'?cash(t.pnlUsd):'Open · paper');
    if(Number.isFinite(t.pnlUsd))dollar.dataset.tone=t.pnlUsd<0?'loss':t.pnlUsd>0?'win':'flat';
    li.append(make('div',t.symbol.replace(/USD$/,'/USD')+' · '+(t.side==='long'?'Long':'Short')),dollar,make('small','Entry '+price(t.entry)+(t.status==='CLOSED'?' · Exit '+price(t.exit):' · Stop '+price(t.stop))));return li;}):[make('li','No paper positions recorded yet.')]);
  }catch{host('gx-trial-status').textContent='Trial feed unavailable';host('gx-trial-clock').textContent='No new status could be confirmed.';}
  finally{working=false;}
 }
 box.addEventListener('toggle',()=>{if(box.open)void load();});setInterval(()=>{if(box.open&&!document.hidden)void load();},45000);
}
