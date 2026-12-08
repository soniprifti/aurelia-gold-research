const NS='http://www.w3.org/2000/svg';
export function paintScannerLayer(doc,svg,g,model,clip){
 paintRibbon(doc,svg,g,model?.visuals,clip);
 paintPattern(doc,svg,g,model?.pattern,clip);
 // A drawn plan carries the side on its Entry tag, so the BUY/SELL marker is only for setups without one.
 paintStrategy(doc,svg,g,model?.layer,clip);
 // Unproven setups are drawn faded and labelled, so the scanner is visible but never looks like an entry.
 if(!paintPlan(doc,svg,g,model?.signal,clip)&&!(model?.preview&&paintPlan(doc,svg,g,model.preview,clip,true)))paintCallout(doc,svg,g,model,clip);
 paintScan(doc,svg,g,model?.scanStart,clip);
}

function paintCallout(doc,svg,g,model,clip){
 const l=model?.layers?.[0];
 if(l?.kind!=='callout')return;
 const index=g.visible.findIndex(b=>b.time===l.time);
 if(index<0)return;
 const x=g.x(index),y=g.y(l.p);
 if(x<g.left||x>g.right||y<g.top||y>g.bottom)return;
 const el=(tag,a)=>{const n=doc.createElementNS(NS,tag);for(const [k,v] of Object.entries(a))n.setAttribute(k,String(v));return n;};
 const group=el('g',{class:'gx-scanner-layer','clip-path':clip,'aria-hidden':true,'pointer-events':'none'});
 const bx=Math.max(g.left+23,Math.min(g.right-23,x)),by=Math.max(g.top+12,Math.min(g.bottom-12,y+(l.d>0?18:-18)));
 const style=l.d>0?'gx-scan-up':'gx-scan-down';
 group.append(el('line',{class:style,x1:x,y1:y,x2:bx,y2:by}));
 group.append(el('rect',{class:style,x:bx-21,y:by-9,width:42,height:18,rx:6}));
 const name=el('text',{class:'gx-wave-marker-label',x:bx,y:by+3.5,'text-anchor':'middle'});
 name.textContent=l.label;group.append(name);svg.append(group);
}

function paintPattern(doc,svg,g,pattern,clip){
 if(!pattern?.pattern||!pattern.points?.length)return;
 const points=pattern.points.map(p=>{const i=g.visible.findIndex(b=>b.time===p.time);return i<0?null:[g.x(i),g.y(p.p)];});
 if(points.some(p=>!p||p.some(v=>!Number.isFinite(v))))return;
 const el=(tag,a)=>{const n=doc.createElementNS(NS,tag);for(const [k,v] of Object.entries(a))n.setAttribute(k,String(v));return n;};
 const group=el('g',{class:'gx-scanner-pattern','clip-path':clip,'aria-hidden':true,'pointer-events':'none'});
 const color=pattern.direction>0?'var(--mint)':'var(--rust)';
 group.append(el('polyline',{points:points.map(p=>p.join(',')).join(' '),fill:'none',stroke:color,'stroke-width':1.5,'stroke-dasharray':pattern.status==='confirmed'?'none':'4 3'}));
 const [px,py]=points.at(-1), label=pattern.bias+' '+pattern.pattern+' · '+pattern.status;
 const x=Math.max(g.left+4,Math.min(g.right-4,px)),y=Math.max(g.top+14,Math.min(g.bottom-4,py+(pattern.direction>0?28:-28)));
 const name=el('text',{x,y,fill:color,'font-size':11,'font-weight':600,'text-anchor':x>(g.left+g.right)/2?'end':'start',stroke:'var(--surface)','stroke-width':3,'paint-order':'stroke'});
 name.textContent=label;group.append(name);svg.append(group);
}

function paintRibbon(doc,svg,g,values,clip){
 if(!values?.length)return;
 const lookup=new Map(values.map(v=>[v.time,v]));
 const rows=g.visible.map((b,i)=>({v:lookup.get(b.time),x:g.x(i)})).filter(r=>r.v);
 if(rows.length<2)return;
 const el=(tag,a)=>{const n=doc.createElementNS(NS,tag);for(const [k,v] of Object.entries(a))n.setAttribute(k,String(v));return n;};
 const group=el('g',{class:'gx-wave-ribbon','clip-path':clip,'aria-hidden':true,'pointer-events':'none'});
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1],b=rows[i],color=b.v.bull?'var(--gx-wave-bull)':'var(--gx-wave-bear)';
  const points=[[a.x,g.y(a.v.upper)],[b.x,g.y(b.v.upper)],[b.x,g.y(b.v.lower)],[a.x,g.y(a.v.lower)]];
  if(points.some(p=>p.some(v=>!Number.isFinite(v))))continue;
  group.append(el('polygon',{points:points.map(p=>p.join(',')).join(' '),fill:color,opacity:.12}));
 }
 // Bull/Bear tags where the ribbon changes direction. Visual study only, not a signal.
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1],b=rows[i];if(a.v.bull===b.v.bull)continue;
  const bar=g.visible[g.visible.findIndex(v=>v.time===b.v.time)];if(!bar)continue;
  const bull=b.v.bull,w=30,y=bull?Math.min(g.bottom-16,g.y(bar.low)+12):Math.max(g.top+2,g.y(bar.high)-26);
  const x=Math.max(g.left,Math.min(g.right-w,b.x-w/2));
  group.append(el('rect',{x,y,width:w,height:14,rx:4,class:bull?'gx-flip-bull':'gx-flip-bear'}));
  const t=el('text',{x:x+w/2,y:y+10.5,'text-anchor':'middle',class:'gx-flip-label'});t.textContent=bull?'Bull':'Bear';group.append(t);
 }
 for(const [key,color] of [['fast','var(--gx-wave-rsi)'],['slow','var(--gx-wave-stoch)']]){
  group.append(el('polyline',{points:rows.map(r=>r.x+','+g.y(r.v[key])).join(' '),fill:'none',stroke:color,'stroke-width':1.25,opacity:.9}));
 }
 svg.append(group);
}

// Trade plan of the latest TrendWave setup: risk and reward zones, stop, entry and three
// targets with R multiple, distance and whether price has reached each level since the setup.
function paintPlan(doc,svg,g,s,clip,unproven=false){
 if(!s||![s.entry,s.stop,s.tp1,s.tp2].every(Number.isFinite))return false;
 const index=g.visible.findIndex(b=>b.time===s.at);if(index<0)return false;
 const risk=s.entry-s.stop;if(!risk)return false;
 const up=risk>0,tp3=s.exits?.at(-1)??s.entry+3*risk;
 const fmt=n=>new Intl.NumberFormat(undefined,{maximumSignificantDigits:7}).format(n);
 const el=(tag,a)=>{const n=doc.createElementNS(NS,tag);for(const [k,v] of Object.entries(a))n.setAttribute(k,String(v));return n;};
 const group=el('g',{class:'gx-wave-plan-layer'+(unproven?' gx-plan-unproven':''),'clip-path':clip,'aria-hidden':true,'pointer-events':'none'});
 const after=g.visible.slice(index+1);
 const reached=p=>after.some(b=>up?b.high>=p:b.low<=p);
 const stopped=after.findIndex(b=>up?b.low<=s.stop:b.high>=s.stop);
 const x0=g.x(index),xr=g.right,yE=g.y(s.entry),yS=g.y(s.stop),yT=g.y(tp3);
 const box=(ya,yb,cls)=>{const t=Math.max(g.top,Math.min(ya,yb)),h=Math.min(g.bottom,Math.max(ya,yb))-t;if(h>0&&Number.isFinite(t))group.append(el('rect',{x:x0,y:t,width:Math.max(0,xr-x0),height:h,class:cls}));};
 box(yE,yT,'gx-zone-reward');box(yE,yS,'gx-zone-risk');
 const pct=p=>{const v=(p-s.entry)/s.entry*100;return (v>0?'+':'')+v.toFixed(Math.abs(v)<1?2:1)+'%';};
 // Trinity draws its five exits and marks the robot's target (◎); other scanners draw TP1-TP3.
 const rows=s.exits?[{label:'Invalidation',p:s.stop,kind:'stop',note:pct(s.stop),done:stopped>=0,doneText:'Stopped'},{label:'Entry',p:s.entry,kind:'entry',note:s.side==='BUY'?'Long':'Short'},
  ...s.exits.map((p,k)=>({label:'Exit '+(k+1)+(p===s.target?' ◎':''),p,kind:'tp',note:pct(p)}))]:[
  {label:'Stop loss',p:s.stop,kind:'stop',note:pct(s.stop),done:stopped>=0,doneText:'Stopped'},
  {label:'Entry',p:s.entry,kind:'entry',note:s.side==='BUY'?'Long':'Short'},
  {label:'TP1',p:s.tp1,kind:'tp',note:((s.tp1-s.entry)/risk).toFixed(1)+'R · '+pct(s.tp1)},
  {label:'TP2',p:s.tp2,kind:'tp',note:((s.tp2-s.entry)/risk).toFixed(1)+'R · '+pct(s.tp2)},
  {label:'TP3',p:tp3,kind:'tp',note:'3R · '+pct(tp3)}
 ];
 for(const r of rows)if(r.kind==='tp'){r.done=reached(r.p);r.doneText='Hit';}
 const shown=rows.map(r=>({...r,y:g.y(r.p)})).filter(r=>Number.isFinite(r.y)&&r.y>=g.top&&r.y<=g.bottom).sort((a,b)=>a.y-b.y);
 // Lines stay at their prices; tags are nudged apart so close targets stay readable.
 let prev=-Infinity;for(const r of shown){r.ty=Math.max(r.y,prev+17);prev=r.ty;}
 group.append(el('circle',{cx:x0,cy:yE,r:4,class:'gx-plan-entry-dot'}));
 for(const r of shown){
  group.append(el('line',{x1:x0,x2:xr,y1:r.y,y2:r.y,class:'gx-plan-'+r.kind+(r.done?' gx-plan-done':'')}));
  const text=(r.done?'✓ ':'')+r.label+' '+fmt(r.p)+' · '+(r.done?r.doneText:r.note),w=text.length*5.3+10,x=Math.max(g.left+2,xr-w-2);
  group.append(el('rect',{x,y:r.ty-8,width:w,height:16,rx:4,class:'gx-plan-tag gx-plan-'+r.kind+(r.done?' gx-plan-done':'')}));
  const t=el('text',{x:x+5,y:r.ty+4,class:'gx-plan-text'});t.textContent=text;group.append(t);
 }
 if(unproven&&shown.length){const t=el('text',{x:g.left+6,y:g.top+14,class:'gx-plan-unproven-label'});t.textContent='Not proven here · analysis only';group.append(t);}
 svg.append(group);
 return shown.length>0;
}

// The robot's scan beam sweeps the chart once when a market or timeframe opens.
const SCAN_MS=2400;
function paintScan(doc,svg,g,start,clip){
 const age=Date.now()-start;
 if(!Number.isFinite(age)||age<0||age>=SCAN_MS)return;
 if(doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
 const el=(tag,a)=>{const n=doc.createElementNS(NS,tag);for(const [k,v] of Object.entries(a))n.setAttribute(k,String(v));return n;};
 const group=el('g',{class:'gx-scan-beam','clip-path':clip,'aria-hidden':true,'pointer-events':'none'});
 const move=el('g',{class:'gx-scan-move'});
 // CSSOM properties are allowed by the page's style-src CSP; a style attribute is not.
 move.style?.setProperty('--gx-scan-from',g.left+'px');move.style?.setProperty('--gx-scan-to',g.right+'px');if(move.style)move.style.animationDelay='-'+age+'ms';
 move.append(el('rect',{x:-40,y:g.top,width:40,height:g.bottom-g.top,class:'gx-scan-glow'}),el('line',{x1:0,x2:0,y1:g.top,y2:g.bottom,class:'gx-scan-line'}));
 group.append(move);svg.append(group);
}

// Each scanner's own lines (EMA 55 and middle band, squeeze channels, EMA 50) and its past
// signals in view with their simulated result: ✓ reached 2R first, ✗ stop first.
const LINE_CLASS={ema55:'gx-sl-gold',mid:'gx-sl-violet',bbUp:'gx-sl-violet',bbLo:'gx-sl-violet',kcUp:'gx-sl-gold gx-sl-dash',kcLo:'gx-sl-gold gx-sl-dash',e50:'gx-sl-gold'};
function paintStrategy(doc,svg,g,layer,clip){
 if(!layer)return;
 const el=(tag,a)=>{const n=doc.createElementNS(NS,tag);for(const [k,v] of Object.entries(a))n.setAttribute(k,String(v));return n;};
 const group=el('g',{class:'gx-strategy-layer gx-strategy-'+layer.name,'clip-path':clip,'aria-hidden':true,'pointer-events':'none'});
 const index=new Map(g.visible.map((b,i)=>[b.time,i]));
 const rows=(layer.lines||[]).filter(r=>index.has(r.time)).map(r=>({...r,x:g.x(index.get(r.time))}));
 if(rows.length>1){
  for(const key of Object.keys(rows[0].lines)){
   const pts=rows.map(r=>[r.x,g.y(r.lines[key])]).filter(p=>p.every(Number.isFinite));
   if(pts.length>1)group.append(el('polyline',{points:pts.map(p=>p.join(',')).join(' '),class:'gx-strategy-line '+(LINE_CLASS[key]||'gx-sl-violet')}));
  }
  for(const r of rows)if(r.squeeze)group.append(el('circle',{cx:r.x,cy:g.bottom-4,r:2.2,class:'gx-squeeze-dot'}));
 }
 for(const p of layer.past||[]){
  const i=index.get(p.time);if(i===undefined)continue;
  const x=g.x(i),up=p.side==='BUY',y=g.y(p.price)+(up?12:-12);if(!Number.isFinite(y))continue;
  const yy=Math.max(g.top+8,Math.min(g.bottom-8,y));
  group.append(el('path',{d:up?`M${x-5} ${yy+4}L${x} ${yy-4}L${x+5} ${yy+4}Z`:`M${x-5} ${yy-4}L${x} ${yy+4}L${x+5} ${yy-4}Z`,class:up?'gx-past-buy':'gx-past-sell'}));
  if(p.result!==null){const t=el('text',{x,y:up?yy+15:yy-8,'text-anchor':'middle',class:p.result>0?'gx-past-win':'gx-past-loss'});t.textContent=p.result>0?'✓':'✗';group.append(t);}
  if(p.label){const t=el('text',{x,y:up?yy+15:yy-8,'text-anchor':'middle',class:'gx-past-label'});t.textContent=p.label.split(' · ')[0];group.append(t);}
 }
 svg.append(group);
}
