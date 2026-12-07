const NS='http://www.w3.org/2000/svg';
export function paintScannerLayer(doc,svg,g,model,clip){
 paintRibbon(doc,svg,g,model?.visuals,clip);
 paintPattern(doc,svg,g,model?.pattern,clip);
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
  const a=rows[i-1],b=rows[i],color=b.v.bull?'var(--mint)':'var(--rust)';
  const points=[[a.x,g.y(a.v.upper)],[b.x,g.y(b.v.upper)],[b.x,g.y(b.v.lower)],[a.x,g.y(a.v.lower)]];
  if(points.some(p=>p.some(v=>!Number.isFinite(v))))continue;
  group.append(el('polygon',{points:points.map(p=>p.join(',')).join(' '),fill:color,opacity:.12}));
 }
 for(const [key,color] of [['fast','var(--gx-wave-rsi)'],['slow','var(--gx-wave-stoch)']]){
  group.append(el('polyline',{points:rows.map(r=>r.x+','+g.y(r.v[key])).join(' '),fill:'none',stroke:color,'stroke-width':1.25,opacity:.9}));
 }
 svg.append(group);
}
