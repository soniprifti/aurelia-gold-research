import {trendWaveChart,trendWave} from './trendwave.js';
import {detectChartPattern} from './patterns.js';
import {waveVisuals} from './wave-visuals.js';
import {STRATEGIES,context,overlay,pastSignals} from './strategies.js';
import {PROOF} from './scanner-proof.js';
import {preset} from './presets.js';
import {STEP,liveView,trinityRead,exitsOf} from './trinity.js';
// Sniper, Squeeze and Reversal were removed from the app (2026-12-13): 5, 5 and 1 of 90 backtests passed, about what luck gives.
export const SCANNERS={trinity:'GraceX Trinity',flow:'GraceX Flow'};
// Backtest verdict for one market, timeframe and scanner. Untested combinations never show signals.
export function proofFor(key,strategy,proof=PROOF){const [sym,iv]=String(key).split(':');const row=proof.results?.[String(sym).replace('XBT','BTC')+'|'+iv+'|'+strategy];return row?{proven:row[0]===1,trades:row[1],winRate:row[2],netR:row[3],pf:row[4],curve:row[5]||[],variant:row[6]||'gracex',otherNetR:row[7],otherTrades:row[8]}:null;}
// Latest closed-candle signal for a strategy, or one from the previous three candles shown as recent.
function strategyModel(name,rows,cutoff,p=null){
 const bars=rows.filter(r=>!r.isOpen&&r.time<=cutoff);if(bars.length<90)return {state:'Waiting',reason:'Needs 90 completed candles.',signal:null,layer:{name,lines:[],past:[]}};
 const f=STRATEGIES[name],x=context(bars,p),end=bars.length-1,now=f(bars,end,x);
 const layer={name,lines:overlay(name,bars,x),past:pastSignals(i=>f(bars,i,x).signal,bars)};
 if(now.signal)return {state:now.signal.side,reason:now.reason,signal:now.signal,layer};
 for(let i=end-1;i>=end-3;i--){const o=f(bars,i,x);if(o.signal)return {state:'Recent '+o.signal.side,reason:'Earlier setup. No fresh entry on the latest close.',signal:o.signal,layer};}
 return {state:'No confirmed signal',reason:now.reason,signal:null,layer};
}
function flowPast(rows,step,cutoff,p=null){
 const bars=rows.filter(r=>!r.isOpen&&r.time<=cutoff);
 return pastSignals(i=>trendWave(bars.slice(Math.max(0,i-(p?.slow>50?259:119)),i+1),step,Infinity,bars[i].time+step,p).signal,bars,Math.max(64,bars.length-160));
}
// What the robot did with a Trinity signal, from its record (same id as the robot uses).
export function trinityLabel(rec,closeAt,now){
 if(rec)return rec.action==='opened'?'PAPER':'SKIPPED · '+rec.reason;
 return now-closeAt<8*60000?'Robot check pending':'NOT SEEN by the robot';
}
// Trinity on the chart: the robot's module on the robot's windows (120 closed candles per timeframe) at T.
export function trinityModel(market,pack,step,cutoff,now){
 const empty={name:'trinity',lines:[],past:[]};
 if(!pack?.frames)return {state:pack?.error?'Data unavailable':'Loading Trinity data',reason:pack?.error||'Loading 1m to 1D candles.',signal:null,layer:empty};
 const T=cutoff===Infinity?now:cutoff+step,m1=(pack.frames['1m']||[]).filter(b=>b.time+STEP['1m']<=T);
 const price=cutoff===Infinity&&pack.price>0?pack.price:m1.at(-1)?.close;
 const on=t=>Math.floor((t-1)/step)*step,records=new Map((pack.records||[]).map(r=>[r.id,r]));
 const read=trinityRead(liveView(pack.frames,T),price),w=read.wave;
 const past=(pack.records||[]).filter(r=>r.at+STEP[r.tf]<=T).map(r=>({time:on(r.at+STEP[r.tf]),side:r.side==='long'?'BUY':'SELL',price:r.entry,result:null,label:trinityLabel(r,0,now).split(' · ')[0]}));
 if(!w)return {state:'No Wave signal',reason:'Bias '+(read.bias.side==='none'?'not aligned':read.bias.side)+' · Confirm '+read.confirm.score+'/8. Robot: PAPER.',signal:null,layer:{...empty,past},trinity:{read,label:null}};
 const id=`gx8-tri-${market}-${w.tf}-${w.at}-${w.side}`,rec=records.get(id),label=trinityLabel(rec,w.closeAt,now),plan=rec?.plan;
 const exits=plan?.exits||exitsOf(w),side=w.side==='long'?'BUY':'SELL';
 return {state:'TRINITY · '+side+' · '+label.split(' · ')[0],reason:(rec?rec.reason:read.decision.reason)+(read.notes.length?' · '+read.notes.join(' · '):''),
  signal:{side,at:on(w.closeAt),confirmedAt:w.closeAt,entry:plan?.entry??w.entry,stop:w.stop,tp1:exits[1],tp2:plan?.target??exits[4],exits,target:plan?.target??null},layer:{...empty,past},trinity:{read,label,rec}};
}
// Kraken candles (the open candle included, so its close is the live price) and the robot's records.
export async function loadTrinity(market,{fetcher=fetch}={}){
 const pair=market==='BTCUSD'?'XBTUSD':market,frames={};let price=null;
 await Promise.all(Object.entries({'1m':1,'5m':5,'15m':15,'30m':30,'1h':60,'4h':240,'1d':1440}).map(async([tf,n])=>{
  const r=await fetcher('https://api.kraken.com/0/public/OHLC?pair='+pair+'&interval='+n,{cache:'no-store',credentials:'omit'});if(!r.ok)throw Error('Market data unavailable');
  const j=await r.json(),rows=Object.entries(j.result||{}).find(([k])=>k!=='last')?.[1]||[];
  frames[tf]=rows.map(x=>({time:x[0]*1000,open:+x[1],high:+x[2],low:+x[3],close:+x[4],volume:+x[6]})).filter(b=>[b.time,b.open,b.high,b.low,b.close].every(Number.isFinite)).slice(-240);
  if(tf==='1m')price=frames[tf].at(-1)?.close??null;
 }));
 const robot=await fetcher('/api/robot',{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);
 return {frames,price,records:(robot?.trinity?.records||[]).filter(r=>r.symbol===market)};
}
const DIR={bullish:'Bullish',bearish:'Bearish',none:'—'};
// Bias, Confirm (8 boxes) and Wave under the chart.
export function paintTrinityPanel(doc,host,model){
 let box=doc.getElementById?.('gx-trinity-panel');
 if(!model){if(box)box.hidden=true;return;}
 if(!doc.createElement||!host?.append)return;
 if(!box){box=doc.createElement('div');box.id='gx-trinity-panel';box.className='gx-trinity';host.append(box);}
 box.hidden=false;const t=model.trinity,h=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
 if(!t){box.replaceChildren(h('p','gx-tri-note',model.reason));return;}
 const r=t.read,fmt=n=>Number.isFinite(n)?new Intl.NumberFormat(undefined,{maximumSignificantDigits:7}).format(n):'—';
 const bias=h('div','gx-tri-block');bias.append(h('h4',null,'Bias'));
 for(const [tf,row] of Object.entries(r.bias.rows)){const line=h('div','gx-tri-row');line.dataset.dir=row.direction;line.append(h('span','gx-tri-tf',tf),h('span',null,DIR[row.direction]),h('span',null,row.phase),h('span',null,row.strength+(row.adx!=null?' '+row.adx.toFixed(0):'')));bias.append(line);}
 bias.append(h('p','gx-tri-note',r.bias.pass?'Pass'+(r.bias.h4Aligned?'':' · 4h not aligned'):r.bias.reason));
 const conf=h('div','gx-tri-block');conf.append(h('h4',null,'Confirm '+r.confirm.score+'/8'));
 const boxes=h('div','gx-tri-boxes');for(const b of r.confirm.boxes){const c=h('span','gx-tri-box',b.key);c.dataset.ok=String(b.ok);boxes.append(c);}conf.append(boxes);
 conf.append(h('p','gx-tri-note','Volume '+(r.confirm.volume.ok?'Good':'Low')+' ('+r.confirm.volume.ratio.toFixed(2)+'×) · 1D '+r.confirm.day+' (bonus)'));
 const wave=h('div','gx-tri-block');wave.append(h('h4',null,'Wave'));
 const s=model.signal;
 if(s){wave.append(h('p',null,r.wave.tf+' Supertrend '+(s.side==='BUY'?'up':'down')+' · Entry '+fmt(s.entry)+' · Invalidation '+fmt(s.stop)));wave.append(h('p',null,s.exits.map((p,k)=>'Exit '+(k+1)+' '+fmt(p)+(p===s.target?' ◎':'')).join(' · ')));const lab=h('p','gx-tri-label',t.label);lab.dataset.label=t.label.split(' ')[0];wave.append(lab);}
 else wave.append(h('p','gx-tri-note','No Supertrend flip in the last 3 candles of 15m, 30m, 1h or 5m.'));
 box.replaceChildren(bias,conf,wave);
}
export function bindChartScanner(doc,onChange,storage,now=Date.now,proofTable=PROOF,loadTri=loadTrinity){
 const tri=new Map();
 const el=id=>doc.getElementById(id),toggle=el('gx-scanner-pick'),info=el('gx-scanner-note'),state=el('gx-scanner-state'),reason=el('gx-scanner-reason'),plan=el('gx-wave-plan'),checks=el('gx-wave-checks'),studies=el('gx-wave-studies'),studySvg=el('gx-wave-study-svg');
 let data=[],step=0,mode='loading',key='',memo=null,cutoff=Infinity,enabled=true,scanStart=now(),strategy='trinity';
 // Each market keeps its own scanner: picking one applies only to the chart that is open.
 const market=k=>String(k).split(':')[0];
 const choices=()=>{try{return JSON.parse(storage?.getItem('gracex.chart.scanner.v2')||'{}')||{};}catch{return {};}};
 const recall=()=>{const c=choices()[market(key)];strategy=SCANNERS[c?.strategy]?c.strategy:'trinity';enabled=c?.enabled!==false;};
 const remember=()=>{if(!key)return;const c=choices();c[market(key)]={strategy,enabled};try{storage?.setItem('gracex.chart.scanner.v2',JSON.stringify(c));}catch{}};
 const tell=detail=>{try{doc.defaultView?.dispatchEvent(new doc.defaultView.CustomEvent('gx-scanner-state',{detail}));}catch{}};
 const write=(n,s)=>{if(n.textContent!==s)n.textContent=s;};
 const fmt=n=>new Intl.NumberFormat(undefined,{minimumSignificantDigits:4,maximumSignificantDigits:9,maximumFractionDigits:14}).format(n);
 const live=()=>['stream','live'].includes(mode);
 const update=()=>{
  info.hidden=!enabled;toggle.setAttribute('aria-pressed',String(enabled));
  if(!enabled){tell({strategy,name:SCANNERS[strategy],key,enabled:false,proof:proofFor(key,strategy)});return null;}
  const last=data.at(-1),closed=last?.isOpen?data.at(-2):last,at=now();
  const stale=!!closed&&cutoff===Infinity&&at-closed.time-step>step+30000;
  if(!live()||stale){tell({strategy,name:SCANNERS[strategy],key,enabled:true,state:'Waiting for data',reason:'No signal until live candles are verified.',proof:proofFor(key,strategy)});plan.hidden=checks.hidden=studies.hidden=true;info.dataset.side='';write(state,mode==='unavailable'||stale?'Data unverified':'Waiting for data');write(reason,'No signal until live candles are verified.');return null;}
  // Stream price/volume changes in the still-open candle cannot trigger TrendWave.
  const token=[key,cutoff,step,last?.time,data.length,closed?.time,closed?.open,closed?.high,closed?.low,closed?.close,closed?.volume].join('|');
  // Each scanner runs with the settings that won its backtest on this market and timeframe.
  const settings=name=>proofFor(key,name,proofTable)?.variant==='pdf'?preset(step):null,pf=settings('flow');
  if(memo?.token!==token)memo={token,model:{...trendWaveChart(data,step,cutoff,at,pf),pattern:detectChartPattern(data,step,cutoff,at),visuals:waveVisuals(data,step,cutoff,at,pf)}};
  if(strategy==='trinity'){
   const mk=market(key),pack=tri.get(mk);
   if(!pack||!pack.loading&&at-pack.at>=60000){const keep=pack;tri.set(mk,{...keep,loading:true,at});loadTri(mk).then(p=>({...p,at:now()}),()=>({...keep,error:'Trinity data unavailable.',at:now()})).then(p=>{tri.set(mk,p);if(market(key)===mk&&strategy==='trinity'){update();onChange();}});}
   const m=trinityModel(mk,tri.get(mk),step,cutoff,at),s=m.signal;
   tell({strategy,name:SCANNERS[strategy],key,state:m.state,reason:m.reason,signal:s||null,proof:null,proven:true,enabled:true});
   info.dataset.side=s?.side||'';plan.hidden=!s;checks.hidden=true;studies.hidden=true;
   write(state,cutoff===Infinity?m.state:m.state+' · Historical');write(reason,m.reason);
   if(s)for(const k of ['entry','stop','tp1','tp2'])write(el('gx-wave-'+k),fmt(s[k]));
   paintTrinityPanel(doc,info,m);
   return m;
  }
  paintTrinityPanel(doc,info,null);
  if(memo.strategy!==strategy){
   const base=memo.flow||(memo.flow=memo.model);
   memo.strategy=strategy;memo.model=strategy==='flow'?{...base,layer:{name:'flow',lines:[],past:flowPast(data,step,cutoff,pf)}}:{...base,...strategyModel(strategy,data,cutoff,settings(strategy)),visuals:[],pattern:null,checks:null,layers:[]};
  }
  const proof=proofFor(key,strategy,proofTable),proven=proof?.proven===true;
  // Only scanners that passed the backtest on this market and timeframe may show an entry plan.
  const m=proven?memo.model:{...memo.model,signal:null,preview:memo.model.signal,layers:[],state:memo.model.signal?memo.model.state+' · not proven here':memo.model.state},s=m.signal,c=m.checks;
  tell({strategy,name:SCANNERS[strategy],key,state:m.state,reason:m.reason,signal:s||null,proof,proven,enabled:true});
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
  enabled=!enabled;remember();
  update();onChange();
 });
 const view=doc.defaultView;
 view?.addEventListener?.('gx-scanner-select',e=>{const next=e.detail?.strategy;if(next===strategy&&enabled&&e.detail?.toggle){enabled=false;}else if(SCANNERS[next]){strategy=next;enabled=true;}else return;remember();update();onChange();});
 update();
 return {
  strategy:()=>strategy,
  reset(next){if(next!==key){scanStart=now();key=next;recall();}key=next;data=[];step=0;cutoff=Infinity;mode='loading';memo=null;checks.open=false;update();},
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
