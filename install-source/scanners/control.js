import {trendWaveChart} from './trendwave.js';
import {detectChartPattern} from './patterns.js';
import {waveVisuals} from './wave-visuals.js';
export function bindChartScanner(doc,onChange,storage,now=Date.now){
 const el=id=>doc.getElementById(id),toggle=el('gx-scanner-pick'),info=el('gx-scanner-note'),state=el('gx-scanner-state'),reason=el('gx-scanner-reason'),plan=el('gx-wave-plan'),checks=el('gx-wave-checks'),studies=el('gx-wave-studies'),studySvg=el('gx-wave-study-svg');
 let data=[],step=0,mode='loading',key='',memo=null,cutoff=Infinity,enabled=true,scanStart=now();
 // On by default so each chart opens with the robot's scan; the user can still turn it off.
 try{enabled=storage?.getItem('gracex.chart.trendwave.v3')!=='off';}catch{}
 const write=(n,s)=>{if(n.textContent!==s)n.textContent=s;};
 const fmt=n=>new Intl.NumberFormat(undefined,{minimumSignificantDigits:4,maximumSignificantDigits:9,maximumFractionDigits:14}).format(n);
 const live=()=>['stream','live'].includes(mode);
 const update=()=>{
  info.hidden=!enabled;toggle.setAttribute('aria-pressed',String(enabled));
  if(!enabled)return null;
  const last=data.at(-1),closed=last?.isOpen?data.at(-2):last,at=now();
  const stale=!!closed&&cutoff===Infinity&&at-closed.time-step>step+30000;
  if(!live()||stale){plan.hidden=checks.hidden=studies.hidden=true;info.dataset.side='';write(state,mode==='unavailable'||stale?'Data unverified':'Waiting for data');write(reason,'No signal until live candles are verified.');return null;}
  // Stream price/volume changes in the still-open candle cannot trigger TrendWave.
  const token=[key,cutoff,step,last?.time,data.length,closed?.time,closed?.open,closed?.high,closed?.low,closed?.close,closed?.volume].join('|');
  if(memo?.token!==token)memo={token,model:{...trendWaveChart(data,step,cutoff,at),pattern:detectChartPattern(data,step,cutoff,at),visuals:waveVisuals(data,step,cutoff,at)}};
  const m=memo.model,s=m.signal,c=m.checks;
  info.dataset.side=s?.side||'';plan.hidden=!s;checks.hidden=!c;
  studies.hidden=!m.visuals?.length;
  if(!studies.hidden)paintStudies(doc,studySvg,m.visuals);
  write(state,m.state+(cutoff===Infinity?'':' · Historical'));
  write(reason,m.reason+(m.pattern?.pattern?' · '+m.pattern.bias+' '+m.pattern.pattern+' ('+m.pattern.status+')':''));
  if(s)for(const k of ['entry','stop','tp1','tp2'])write(el('gx-wave-'+k),fmt(s[k]));
  if(c)write(el('gx-wave-check-text'),(c.trend>0?'EMA uptrend':c.trend<0?'EMA downtrend':'EMA mixed')+' · Volume '+c.activity.toFixed(2)+'× median · RSI '+c.rsi.toFixed(1)+' · Stoch '+c.k.toFixed(1)+' / '+c.d.toFixed(1)+(s?' · '+s.targetMode+' · Closed '+new Date(s.confirmedAt).toISOString().slice(0,16).replace('T',' ')+' UTC · Analysis only.':''));
  return m;
 };
 toggle.addEventListener('click',()=>{
  enabled=!enabled;
  try{storage?.setItem('gracex.chart.trendwave.v3',enabled?'on':'off');}catch{}
  update();onChange();
 });
 update();
 return {
  reset(next){if(next!==key)scanStart=now();key=next;data=[];step=0;cutoff=Infinity;mode='loading';memo=null;checks.open=false;update();},
  feed(next){if(mode===next)return false;mode=next;update();return enabled;},
  read(rows,interval){data=rows;step=interval;return at=>{cutoff=at;const m=update();return m&&{...m,scanStart};};}
 };
}

function paintStudies(doc,svg,values){
 if(!doc.createElementNS||!svg.replaceChildren)return;
 const rows=values.slice(-64),NS='http://www.w3.org/2000/svg';
 const el=(tag,a)=>{const n=doc.createElementNS(NS,tag);for(const [k,v] of Object.entries(a))n.setAttribute(k,String(v));return n;};
 const x=i=>4+i*312/Math.max(1,rows.length-1),scale=Math.max(.01,...rows.map(r=>Math.abs(r.momentum)));
 const children=[el('line',{x1:0,x2:320,y1:20,y2:20,class:'gx-wave-grid'})];
 rows.forEach((r,i)=>{const h=17*Math.abs(r.momentum)/scale;children.push(el('rect',{x:x(i)-1.6,y:r.momentum>=0?20-h:20,width:Math.min(3.2,310/rows.length),height:h,fill:r.momentum>=0?'var(--mint)':'var(--rust)'}));});
 const y=v=>84-v*.44;
 for(const v of [20,50,80])children.push(el('line',{x1:0,x2:320,y1:y(v),y2:y(v),class:'gx-wave-grid','stroke-dasharray':'3 3'}));
 for(const [key,color] of [['rsi','var(--gx-wave-rsi)'],['stoch','var(--gx-wave-stoch)']])children.push(el('polyline',{points:rows.map((r,i)=>x(i)+','+y(r[key])).join(' '),fill:'none',stroke:color,'stroke-width':1.4}));
 svg.replaceChildren(...children);
}
