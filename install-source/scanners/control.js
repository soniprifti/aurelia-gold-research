import {trendWaveChart,trendWave} from './trendwave.js';
import {detectChartPattern} from './patterns.js';
import {waveVisuals} from './wave-visuals.js';
import {STRATEGIES,context,overlay,pastSignals} from './strategies.js';
import {PROOF} from './scanner-proof.js';
import {preset} from './presets.js';
import {HIGHWIN,STEP,highwinSignal,highwinPlan} from './highwin.js';
import {HIGHWIN_PROOF} from './highwin-proof.js';
export const SCANNERS={flow:'GraceX Flow',sniper:'Sniper',squeeze:'Squeeze',reversal:'Reversal',highwin:'GraceX HighWin'};
// What the robot did with a HighWin signal, from its record (same id as the robot uses).
export function highwinLabel(rec,T,now){
 if(rec)return rec.mode==='DEMO'?'DEMO':rec.action==='opened'?'PAPER':rec.action==='recorded'?'SHADOW':'SKIPPED · '+rec.reason;
 return now-T<10*60000?'Robot check pending':'NOT SEEN by the robot';
}
// HighWin on the chart: the robot's module on the robot's candle windows (120 closed candles per
// timeframe). The chart loads 240 candles, so the last 10 hours have full 5m windows and are shown.
export function highwinModel(market,pack,step,cutoff,now){
 const f15=(pack?.frames?.['15m']||[]).filter(b=>!b.isOpen),m5=(pack?.frames?.['5m']||[]).filter(b=>!b.isOpen);
 if(f15.length<100||m5.length<HIGHWIN.window)return {state:pack?.error?'Data unavailable':'Loading HighWin data',reason:pack?.error||'Loading 5m, 15m, 1h and 4h candles and BTC 4h.',signal:null,layer:{name:'highwin',lines:[],past:[]}};
 const end=cutoff===Infinity?now:cutoff+step,from=m5[HIGHWIN.window-1].time+STEP['5m'],records=new Map((pack.records||[]).map(r=>[r.id,r])),hits=[];
 for(const b of f15){const T=b.time+STEP['15m'];if(T<from||T>end)continue;const s=highwinSignal({frames:pack.frames,btc4h:pack.btc4h,T});if(s.side!=='none')hits.push({T,s,rec:records.get(`gx8-hw-${market}-${s.at}-${s.side}`)});}
 // A marker sits on the chart candle that holds the signal's close.
 const on=T=>Math.floor((T-1)/step)*step;
 const past=hits.map(h=>({time:on(h.T),side:h.s.side==='long'?'BUY':'SELL',price:h.s.close,result:null,label:highwinLabel(h.rec,h.T,now)}));
 const lastT=f15.filter(b=>b.time+STEP['15m']<=end).at(-1)?.time+STEP['15m'],h=hits.at(-1),layer={name:'highwin',lines:[],past};
 if(!h||h.T<lastT-3*STEP['15m'])return {state:'No HighWin signal',reason:'No HighWin signal in the last 4 closed 15m candles. Robot: '+(HIGHWIN_PROOF?.gate?.passed?'PAPER':'SHADOW')+'.',signal:null,layer};
 const fill=f15.find(b=>b.time===h.T),plan=h.rec?.plan||highwinPlan(h.s,fill?fill.open:h.s.close).plan,label=highwinLabel(h.rec,h.T,now);
 const side=h.s.side==='long'?'BUY':'SELL';
 if(!plan)return {state:label+' · '+side,reason:h.s.reason+' '+(h.rec?.reason||highwinPlan(h.s,fill?fill.open:h.s.close).reason),signal:null,layer};
 return {state:label+' · '+side,reason:h.s.reason+(h.rec?' Robot: '+h.rec.reason:fill?' Entry at the next 15m open.':' Entry at the next 15m open, not yet known; levels use the close.'),
  signal:{side,at:on(h.T),confirmedAt:h.T,entry:plan.entry,stop:plan.stop,tp1:plan.tp1,tp2:plan.tp2,targetMode:'+1R half, +2.5R rest'},layer};
}
// Loads HighWin's candles and the robot's records once a minute per market.
export async function loadHighwin(market,{fetcher=fetch}={}){
 const {fetchCandles}=await import('./live-feed.js');
 const [m5,m15,h1,h4,btc,robot]=await Promise.all([...HIGHWIN.frames.map(i=>fetchCandles(market,i,{fetcher})),market==='BTCUSD'?null:fetchCandles('BTCUSD','4h',{fetcher}),fetcher('/api/robot',{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null)]);
 return {frames:{'5m':m5,'15m':m15,'1h':h1,'4h':h4},btc4h:(btc||h4).filter(b=>!b.isOpen),records:(robot?.highwin?.records||[]).filter(r=>r.symbol===market)};
}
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
export function bindChartScanner(doc,onChange,storage,now=Date.now,proofTable=PROOF,loadHw=loadHighwin){
 const hw=new Map();
 const el=id=>doc.getElementById(id),toggle=el('gx-scanner-pick'),info=el('gx-scanner-note'),state=el('gx-scanner-state'),reason=el('gx-scanner-reason'),plan=el('gx-wave-plan'),checks=el('gx-wave-checks'),studies=el('gx-wave-studies'),studySvg=el('gx-wave-study-svg');
 let data=[],step=0,mode='loading',key='',memo=null,cutoff=Infinity,enabled=true,scanStart=now(),strategy='flow';
 // Each market keeps its own scanner: picking one applies only to the chart that is open.
 const market=k=>String(k).split(':')[0];
 const choices=()=>{try{return JSON.parse(storage?.getItem('gracex.chart.scanner.v2')||'{}')||{};}catch{return {};}};
 const recall=()=>{const c=choices()[market(key)];strategy=SCANNERS[c?.strategy]?c.strategy:'flow';enabled=c?.enabled!==false;};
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
  if(strategy==='highwin'){
   const mk=market(key),pack=hw.get(mk);
   if(!pack||!pack.loading&&at-pack.at>=60000){const keep=pack;hw.set(mk,{...keep,loading:true,at});loadHw(mk).then(p=>({...p,at:now()}),e=>({...keep,error:'HighWin data unavailable.',at:now()})).then(p=>{hw.set(mk,p);if(market(key)===mk&&strategy==='highwin'){update();onChange();}});}
   const m=highwinModel(mk,hw.get(mk),step,cutoff,at),s=m.signal;
   tell({strategy,name:SCANNERS[strategy],key,state:m.state,reason:m.reason,signal:s||null,proof:HIGHWIN_PROOF?.gate||null,proven:HIGHWIN_PROOF?.gate?.passed===true,enabled:true});
   info.dataset.side=s?.side||'';plan.hidden=!s;checks.hidden=true;studies.hidden=true;
   write(state,cutoff===Infinity?m.state:m.state+' · Historical');write(reason,m.reason);
   if(s)for(const k of ['entry','stop','tp1','tp2'])write(el('gx-wave-'+k),fmt(s[k]));
   return m;
  }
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
