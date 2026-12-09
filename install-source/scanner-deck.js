// GraceX scanner bar: one slim glass row of scanner chips above the chart with a sliding pill,
// and one status line with the scanner's backtest proof. Home gets the same chips.
import {PROOF} from './scanner-proof.js';
const doc=document,NS='http://www.w3.org/2000/svg';
const LIST=[['trinity','Trinity'],['flow','Flow'],['sniper','Sniper'],['squeeze','Squeeze'],['reversal','Reversal']];
const FULL={flow:'GraceX Flow',sniper:'Sniper',squeeze:'Squeeze',reversal:'Reversal',trinity:'GraceX Trinity'};
const h=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
const s=(tag,a)=>{const n=doc.createElementNS(NS,tag);for(const [k,v] of Object.entries(a))n.setAttribute(k,String(v));return n;};
function glyph(name){
 const g=s('svg',{viewBox:'0 0 24 24',class:'gx-chip-glyph','aria-hidden':'true'});
 if(name==='flow')for(const y of [9,15])g.append(s('path',{d:`M2 ${y}q3-3 6 0t6 0t6 0`}));
 if(name==='sniper'){g.append(s('circle',{cx:12,cy:12,r:7}),s('circle',{cx:12,cy:12,r:1.6,class:'gx-chip-dotfill'}));for(const d of ['M12 2v4','M12 18v4','M2 12h4','M18 12h4'])g.append(s('path',{d}));}
 if(name==='squeeze')g.append(s('path',{d:'M2 5q10 7 20 0'}),s('path',{d:'M2 19q10-7 20 0'}));
 if(name==='reversal')g.append(s('path',{d:'M4 6q3 14 8 12t8-12'}),s('path',{d:'M17 6l3 0 0 3'}));
 if(name==='trinity')g.append(s('path',{d:'M12 4L21 19H3Z'}),s('circle',{cx:12,cy:14,r:1.6,class:'gx-chip-dotfill'}));
 if(name==='aurum')g.append(s('path',{d:'M5 17h14l-2.5-6h-9Z'}),s('path',{d:'M9 11l1.2-4h3.6l1.2 4'}));
 return g;
}
function spark(curve){
 const svg=s('svg',{viewBox:'0 0 60 16',class:'gx-chip-spark','aria-hidden':'true',preserveAspectRatio:'none'});
 if(!curve?.length)return svg;
 const pts=[0,...curve],lo=Math.min(...pts),hi=Math.max(...pts),y=v=>14-(v-lo)/((hi-lo)||1)*12;
 svg.append(s('polyline',{points:pts.map((v,i)=>(i*60/(pts.length-1)).toFixed(1)+','+y(v).toFixed(1)).join(' '),class:pts.at(-1)>=0?'gx-spark-up':'gx-spark-down'}));
 return svg;
}
const proofFor=(key,name)=>{const [sym,iv]=String(key).split(':');const r=PROOF.results?.[String(sym).replace('XBT','BTC')+'|'+iv+'|'+name];return r&&{proven:r[0]===1,trades:r[1],winRate:r[2],netR:r[3],pf:r[4],curve:r[5]};};
const provenCount=name=>Object.entries(PROOF.results||{}).filter(([k,v])=>k.endsWith('|'+name)&&v[0]===1).length;
const fmt=n=>new Intl.NumberFormat(undefined,{maximumSignificantDigits:6}).format(n);
const quiet=()=>doc.documentElement.dataset.gxMotion==='reduced'||matchMedia('(prefers-reduced-motion: reduce)').matches;

let last={strategy:'trinity',key:'',enabled:true};
let bar=null,pill=null,line=null,sp=null;const chips=new Map();
function movePill(){
 const on=chips.get(last.strategy);
 if(!bar||!on||last.enabled===false){if(pill)pill.style.opacity='0';return;}
 const b=bar.getBoundingClientRect(),r=on.getBoundingClientRect();
 if(!r.width)return;
 pill.style.opacity='1';pill.style.width=r.width+'px';pill.style.transform='translate3d('+(r.left-b.left+bar.scrollLeft)+'px,0,0)';
}
function paint(){
 for(const [name,chip] of chips){
  const p=proofFor(last.key,name);
  chip.setAttribute('aria-pressed',String(last.strategy===name&&last.enabled!==false));
  chip.dataset.proof=name==='trinity'?'proven':p?.proven?'proven':p?'failed':'untested';
 }
 movePill();
 if(!line)return;
 const mk=String(last.key).split(':')[0],name=FULL[last.strategy]+(mk?' · '+mk:''),p=proofFor(last.key,last.strategy),iv=String(last.key).split(':')[1]||'';
 const state=line.querySelector('.gx-scan-state'),proof=line.querySelector('.gx-scan-proof');
 if(last.enabled===false){state.textContent=name+' off · tap a scanner';state.dataset.side='';proof.textContent='';sp.replaceWith(sp=spark([]));return;}
 const sig=last.signal||null;
 state.dataset.side=sig?.side||'';
 state.textContent=sig?name+' '+sig.side+' · Entry '+fmt(sig.entry)+' · Stop '+fmt(sig.stop):name+' · '+(last.state||'Scanning')+(last.reason&&!sig?' — '+last.reason:'');
 proof.textContent=!p?'No backtest for '+(iv||'this chart')+' yet':p.proven?'Proven '+iv+' · '+Math.round(p.winRate*100)+'% · '+(p.netR>0?'+':'')+p.netR+'R / '+p.trades:'Not proven '+iv+' · '+(p.netR>0?'+':'')+p.netR+'R / '+p.trades+' trades';
 if(p)proof.textContent+=p.variant==='pdf'?' · PDF settings':' · GraceX settings';
 proof.dataset.proof=p?.proven?'proven':p?'failed':'untested';
 // HighWin has one portfolio backtest; its gate sets the robot mode.
 // Trinity is the robot's strategy: the chart shows what the robot did with each signal.
 if(last.strategy==='trinity'){proof.textContent='Robot strategy · TRINITY paper trades';proof.dataset.proof='proven';}
 sp.replaceWith(sp=spark(p?.curve));
}
function select(name,toggle){dispatchEvent(new CustomEvent('gx-scanner-select',{detail:{strategy:name,toggle}}));}
function chipRow(cls,onPick){
 const row=h('div',cls);row.setAttribute('role','toolbar');row.setAttribute('aria-label','GraceX scanners');
 for(const [name,label] of LIST){
  const c=h('button','gx-chip gx-no-ripple');c.type='button';c.dataset.strategy=name;
  c.append(glyph(name),h('span',null,label),h('i','gx-chip-proof'));
  c.setAttribute('aria-label',FULL[name]+' scanner');c.addEventListener('click',()=>onPick(name,c));row.append(c);
  // GraceX Aurum: the gold-only robot has its own page, opened from next to Trinity.
  if(name==='trinity'){const a=h('a','gx-chip gx-chip-aurum gx-no-ripple');a.href='/gold.html';a.setAttribute('aria-label','GraceX Aurum, the gold robot page');a.append(glyph('aurum'),h('span',null,'Aurum'));row.append(a);}
 }
 return row;
}
function mountChart(){
 const well=doc.querySelector('#chart-page .chart-well');if(!well)return false;if(doc.getElementById('gx-scan-bar'))return true;
 const wrap=h('div','gx-scan-wrap');wrap.id='gx-scan-bar';
 bar=chipRow('gx-scan-chips',(name,c)=>{select(name,true);c.scrollIntoView({behavior:quiet()?'auto':'smooth',inline:'nearest',block:'nearest'});});
 pill=h('i','gx-scan-pill');pill.setAttribute('aria-hidden','true');bar.prepend(pill);
 for(const c of bar.querySelectorAll('.gx-chip[data-strategy]'))chips.set(c.dataset.strategy,c);
 line=h('p','gx-scan-line');line.setAttribute('aria-live','polite');
 sp=spark([]);line.append(h('span','gx-scan-state'),h('span','gx-scan-proof'),sp);
 wrap.append(bar,line);well.before(wrap);
 addEventListener('resize',movePill);requestAnimationFrame(paint);return true;
}
function mountHome(){
 const intel=doc.getElementById('gx-intel');if(!intel)return false;if(doc.getElementById('gx-home-scanners'))return true;
 const box=h('div','gx-home-scanners');box.id='gx-home-scanners';
 const row=chipRow('gx-scan-chips gx-home-chips',name=>{doc.getElementById('chart-open')?.click();select(name,false);});
 for(const c of row.querySelectorAll('.gx-chip[data-strategy]')){const n=provenCount(c.dataset.strategy);c.dataset.proof=n?'proven':'failed';c.title=n?'Proven on '+n+' market timeframes':'Not proven yet';}
 const open=h('button','gx-home-open');open.type='button';open.textContent='Open Intelligence ↗';
 open.addEventListener('click',()=>doc.getElementById('gx-open-analysis')?.click());
 box.append(row,open);intel.append(box);return true;
}
addEventListener('gx-scanner-state',e=>{last={...last,...e.detail};paint();});
let tries=0;(function mount(){const a=mountChart(),b=mountHome();if((!a||!b)&&tries++<40)setTimeout(mount,250);else paint();})();
// The chart page is hidden at first; place the pill once it is shown.
new MutationObserver(()=>requestAnimationFrame(movePill)).observe(doc.body,{subtree:true,attributes:true,attributeFilter:['hidden']});
