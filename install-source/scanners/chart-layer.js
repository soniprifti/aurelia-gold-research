const NS='http://www.w3.org/2000/svg';
export function paintScannerLayer(doc,svg,g,model,clip){
 if(!model?.layers?.length)return;
 const group=doc.createElementNS(NS,'g');
 const attr=(n,a)=>{for(const [k,v] of Object.entries(a))n.setAttribute(k,String(v));return n;};
 attr(group,{class:'gx-scanner-layer','data-scanner':model.profile,'clip-path':clip,'aria-hidden':true,'pointer-events':'none'});
 const shape=(tag,a)=>group.append(attr(doc.createElementNS(NS,tag),a));
 const xByTime=new Map(g.visible.map((b,i)=>[b.time,g.x(i)]));
 const edgeX=t=>xByTime.get(t)??null;
 const path=ps=>ps.map(p=>[edgeX(p.time),g.y(p.p)]);
 const windowX=(a,b)=>{
  const start=g.visible.findIndex(c=>c.time>=a),end=g.visible.findLastIndex(c=>c.time<=b);
  if(start<0||end<start)return null;
  return [g.x(start)-g.dx*.5,g.x(end)+g.dx*.5];
 };
 const xy=([x,y])=>x.toFixed(2)+','+y.toFixed(2);
 for(const l of model.layers){
  if(l.kind==='zone'||l.kind==='session'){
   const win=windowX(l.a,l.b);if(!win)continue;
   const [left,right]=win,y=l.kind==='session'?g.top:g.y(l.high),bottom=l.kind==='session'?g.bottom:g.y(l.low);
   shape('rect',{class:l.kind==='session'?'gx-session gx-session-'+l.tag:'gx-scan-zone',x:left,y,width:right-left,height:Math.max(.5,bottom-y),rx:l.kind==='zone'?3:0});
  }else if(l.kind==='ribbon'){
   const hi=path(l.points.map(p=>({...p,p:p.high}))).filter(p=>p[0]!==null),lo=path(l.points.map(p=>({...p,p:p.low}))).filter(p=>p[0]!==null).reverse();
   if(hi.length>1)shape('polygon',{class:'gx-scan-band',points:[...hi,...lo].map(xy).join(' ')});
  }else if(l.kind==='line'){
   const win=l.tag&&windowX(l.points[0].time,l.points.at(-1).time);
   if(win){const y=g.y(l.points[0].p);shape('line',{class:'gx-scan-line gx-scan-'+l.tag,x1:win[0],x2:win[1],y1:y,y2:y});}
   else{const pts=path(l.points).filter(p=>p[0]!==null);if(pts.length>1)shape('polyline',{class:'gx-scan-line',points:pts.map(xy).join(' ')});}
  }else{
   const x=edgeX(l.time),y=g.y(l.p);if(x===null)continue;
   const style='gx-scan-mark'+(l.d>0?' gx-scan-up':l.d<0?' gx-scan-down':'')+(l.stage?' gx-wave-'+l.stage:'');
   if(l.kind==='pin'){const tail=x+Math.min(6,g.dx*.4);shape('line',{class:style,x1:tail,x2:tail,y1:y,y2:g.y(l.to)});shape('circle',{class:style,cx:tail,cy:y,r:2});}
   else if(l.shape==='diamond')shape('polygon',{class:style,points:[[x,y-5],[x+5,y],[x,y+5],[x-5,y]].map(xy).join(' ')});
   else if(l.shape==='triangle')shape('polygon',{class:style,points:[[x,y-6*l.d],[x+5,y+4*l.d],[x-5,y+4*l.d]].map(xy).join(' ')});
   else shape('circle',{class:style+(l.shape==='ring'?' gx-scan-ring':''),cx:x,cy:y,r:l.shape==='ring'?5:2});
  }
 }
 svg.append(group);
}
