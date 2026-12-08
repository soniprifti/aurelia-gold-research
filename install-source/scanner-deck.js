// GraceX Scanner Deck: one glass card per scanner, with its backtest proof and live read.
// Chart: swipe the deck, tap a card to scan with it (tap again to turn scanning off).
// Home: a compact row of scanner orbs that opens Chart with that scanner.
import {PROOF} from './scanner-proof.js';
const doc=document,NS='http://www.w3.org/2000/svg';
const LIST=[
 ['flow','GraceX Flow','Reads trend direction from the EMA ribbon and a volume breakout.'],
 ['sniper','Sniper','Trend, pullback to the middle band, then RSI turns. One entry.'],
 ['squeeze','Squeeze','Volatility coils inside the channel, then breaks out.'],
 ['reversal','Reversal','A fresh extreme with RSI divergence, then a turn candle.']
];
const h=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
const s=(tag,a)=>{const n=doc.createElementNS(NS,tag);for(const [k,v] of Object.entries(a))n.setAttribute(k,String(v));return n;};
function glyph(name){
 const g=s('svg',{viewBox:'0 0 48 48',class:'gx-deck-glyph gx-glyph-'+name,'aria-hidden':'true'});
 if(name==='flow')for(const y of [18,24,30])g.append(s('path',{d:`M2 ${y} q6 -6 12 0 t12 0 t12 0 t12 0`,class:'gx-g-wave'}));
 if(name==='sniper'){g.append(s('circle',{cx:24,cy:24,r:15,class:'gx-g-ring'}),s('circle',{cx:24,cy:24,r:3,class:'gx-g-core'}));for(const d of ['M24 4v10','M24 34v10','M4 24h10','M34 24h10'])g.append(s('path',{d,class:'gx-g-line'}));}
 if(name==='squeeze'){g.append(s('path',{d:'M4 10 Q24 22 44 10',class:'gx-g-band gx-g-top'}),s('path',{d:'M4 38 Q24 26 44 38',class:'gx-g-band gx-g-bot'}),s('path',{d:'M8 24h32',class:'gx-g-line'}));}
 if(name==='reversal'){g.append(s('path',{d:'M8 12 Q14 40 24 36 T40 14',class:'gx-g-wave'}),s('path',{d:'M34 12l6 2-2 6',class:'gx-g-line'}));}
 return g;
}
function spark(curve){
 const svg=s('svg',{viewBox:'0 0 100 28',class:'gx-deck-spark','aria-hidden':'true',preserveAspectRatio:'none'});
 if(!curve?.length)return svg;
 const pts=[0,...curve],lo=Math.min(...pts),hi=Math.max(...pts),y=v=>24-(v-lo)/((hi-lo)||1)*20,x=i=>i*100/(pts.length-1);
 const line=pts.map((v,i)=>x(i).toFixed(1)+','+y(v).toFixed(1)).join(' ');
 svg.append(s('line',{x1:0,x2:100,y1:y(0),y2:y(0),class:'gx-spark-zero'}),s('polyline',{points:line,class:pts.at(-1)>=0?'gx-spark-up':'gx-spark-down'}));
 return svg;
}
const provenCount=name=>Object.entries(PROOF.results||{}).filter(([k,v])=>k.endsWith('|'+name)&&v[0]===1).map(([k])=>k.split('|'));
const pretty=sym=>sym.replace(/(USD|USDT|EUR)$/,'/$1');
const fmt=n=>new Intl.NumberFormat(undefined,{maximumSignificantDigits:6}).format(n);

let last={strategy:'flow',key:'',enabled:true};
try{const v=localStorage.getItem('gracex.chart.scanner.v1');if(LIST.some(([n])=>n===v))last.strategy=v;last.enabled=localStorage.getItem('gracex.chart.trendwave.v3')!=='off';}catch{}
const cards=new Map();
function proofText(p,key){
 const iv=String(key).split(':')[1]||'';
 if(!p)return ['untested','Not tested on '+(iv||'this chart'),'No signals: this market or timeframe has no backtest yet.'];
 if(p.proven)return ['proven','Proven here · '+iv,'Win '+Math.round(p.winRate*100)+'% · PF '+p.pf+' · '+(p.netR>0?'+':'')+p.netR+'R over '+p.trades+' trades'];
 return ['failed','Not proven here','Backtest: '+p.trades+' trades, '+(p.netR>0?'+':'')+p.netR+'R. Signals hidden.'];
}
function proofFor(key,name){const [sym,iv]=String(key).split(':');const r=PROOF.results?.[String(sym).replace('XBT','BTC')+'|'+iv+'|'+name];return r&&{proven:r[0]===1,trades:r[1],winRate:r[2],netR:r[3],pf:r[4],curve:r[5]};}
function paint(){
 for(const [name,c] of cards){
  const active=last.strategy===name&&last.enabled!==false,p=proofFor(last.key,name),[kind,title,detail]=proofText(p,last.key);
  c.card.setAttribute('aria-pressed',String(active));c.card.dataset.proof=kind;
  c.badge.textContent=title;c.detail.textContent=detail;c.spark.replaceWith(c.spark=spark(p?.curve));
  const where=provenCount(name);c.where.textContent=where.length?'Proven on '+where.slice(0,3).map(([sym,iv])=>pretty(sym)+' '+iv).join(' · ')+(where.length>3?' +'+(where.length-3):''):'Not proven on any market yet';
  if(active){
   const sig=last.signal;
   c.live.textContent=sig?sig.side+' · Entry '+fmt(sig.entry)+' · Stop '+fmt(sig.stop)+' · TP1 '+fmt(sig.tp1):(last.state||'Scanning')+(last.reason?' · '+last.reason:'');
   c.live.dataset.side=sig?.side||'';
  }else{c.live.textContent=last.strategy===name?'Scanner off · tap to scan':'Tap to scan this chart';c.live.dataset.side='';}
 }
}
function mountChart(){
 const anchor=doc.getElementById('gx-scanner-note');if(!anchor||doc.getElementById('gx-deck'))return !!anchor;
 const deck=h('section','gx-deck');deck.id='gx-deck';deck.setAttribute('aria-label','GraceX scanners');
 const head=h('div','gx-deck-head');head.append(h('h3',null,'GraceX Scanners'),h('small',null,'Signals only where proven'));
 const track=h('div','gx-deck-track');track.setAttribute('role','group');
 for(const [name,title,blurb] of LIST){
  const card=h('button','gx-deck-card gx-no-ripple');card.type='button';card.dataset.strategy=name;
  const top=h('div','gx-deck-top'),txt=h('div');txt.append(h('strong',null,title),h('span',null,blurb));top.append(glyph(name),txt);
  const badge=h('span','gx-deck-badge'),detail=h('small','gx-deck-detail'),where=h('small','gx-deck-where'),live=h('p','gx-deck-live');
  const sp=spark([]);card.append(top,badge,sp,detail,live,where);track.append(card);
  cards.set(name,{card,badge,detail,where,live,spark:sp});
  card.addEventListener('click',()=>{dispatchEvent(new CustomEvent('gx-scanner-select',{detail:{strategy:name,toggle:true}}));card.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',inline:'center',block:'nearest'});});
 }
 deck.append(head,track);anchor.before(deck);paint();return true;
}
function mountHome(){
 const intel=doc.getElementById('gx-intel');if(!intel||doc.getElementById('gx-home-deck'))return !!intel;
 const box=h('div','gx-home-deck');box.id='gx-home-deck';
 const sub=h('div','gx-intel-sub');sub.append(h('h3',null,'Scanners'),h('small',null,'Proven = passed the backtest'));
 const row=h('div','gx-home-orbs');
 for(const [name,title] of LIST){
  const n=provenCount(name).length,b=h('button','gx-home-orb'+(n?' gx-orb-proven':''));b.type='button';
  const label=h('span');label.append(h('strong',null,title),h('small',null,n?'Proven on '+n:'Not proven yet'));
  b.append(glyph(name),label);b.setAttribute('aria-label',title+' scanner, '+(n?'proven on '+n+' markets':'not proven yet')+'. Opens Chart.');
  b.addEventListener('click',()=>{doc.getElementById('chart-open')?.click();dispatchEvent(new CustomEvent('gx-scanner-select',{detail:{strategy:name}}));});
  row.append(b);
 }
 const open=h('button','gx-home-open');open.type='button';open.textContent='Open Intelligence ↗';
 open.addEventListener('click',()=>doc.getElementById('gx-open-analysis')?.click());
 box.append(sub,row,open);intel.append(box);return true;
}
addEventListener('gx-scanner-state',e=>{last={...last,...e.detail};if(!last.enabled&&e.detail.strategy)last.strategy=e.detail.strategy;paint();});
let tries=0;(function mount(){const a=mountChart(),b=mountHome();if((!a||!b)&&tries++<40)setTimeout(mount,250);})();
