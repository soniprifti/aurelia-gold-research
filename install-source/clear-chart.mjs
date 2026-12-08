import assert from 'node:assert/strict';
const swap=(s,a,b)=>{assert.equal(s.split(a).length,2,'Clear chart anchor: '+a.slice(0,90));return s.replace(a,()=>b);};
export function installClearChart({main,bundle}){
 const old='<button type="button" id="back-live" class="quiet smaller" hidden aria-label="Viewing earlier candles. Back to live">Viewing history · Back to live</button>';
 main=swap(main,old,'');
 main=swap(main,'<button type="button" id="refresh-market"',`<button type="button" id="back-live" class="quiet" data-view="latest" title="Return to the latest candle">Back to live</button><button type="button" id="refresh-market"`);
 let c=bundle['chart.js'];
 c=swap(c,'gutter=0,volume=false){','gutter=0,volume=false,allowRightSpace=false){');
 c=swap(c,'const edge=clamp(end||rows.length,count,rows.length);','const edge=clamp(end||rows.length,count,rows.length+(allowRightSpace?Math.min(rows.length-2,Math.floor(count*.62)):0));');
 c=swap(c,'end=Math.ceil(edge-1e-9);const visible=','end=Math.min(rows.length,Math.ceil(edge-1e-9));const visible=');
 c=swap(c,'maxCount=total,smooth=false){','maxCount=total,smooth=false,allowRightSpace=false){');
 c=swap(c,'const nextEnd=clamp(snap(anchorIndex+nextCount*(1-clamp(to,0,1))+dx),nextCount,total);','const nextEnd=clamp(snap(anchorIndex+nextCount*(1-clamp(to,0,1))+dx),nextCount,total+(allowRightSpace?Math.max(0,Math.min(total-2,Math.floor(nextCount*.62))):0));');
 c=swap(c,'Outlined teal for rising; solid coral for falling.','Solid green for rising; solid red for falling.');
 c=swap(c,"fill:rising?C.bg:color,...(rising?{stroke:color,'stroke-width':Math.min(1.1,bw*.5)}:{})","fill:color");
 c=swap(c,'const bw=clamp(g.dx*.76,.85,36);','const bw=clamp(g.dx*.80,1.15,36);');
 c=swap(c,'const last=g.visible.at(-1),isLatest=g.edge===rows.length;','const last=g.visible.at(-1),isLatest=g.end===rows.length;');
 c=swap(c,'anchor:null,phase:0,selected:null','anchor:null,phase:0,rightSpace:0,selected:null');
 c=swap(c,'s.rows.findLastIndex(r=>r.time<=s.anchor))+1)-s.phase;','s.rows.findLastIndex(r=>r.time<=s.anchor))+1)-s.phase+s.rightSpace;');
 c=swap(c,'s.context.gutter,s.context.volume);if(!g)return;','s.context.gutter,s.context.volume,s.context.deferPaint);if(!g)return;');
 c=swap(c,'s.context.onViewportChange?.(g.edge===s.rows.length,g.visible);','s.context.onViewportChange?.(g.edge===s.rows.length,g.visible,g.edge>s.rows.length);');
 c=swap(c,"?'Latest':'Earlier history'","?'Latest':g.edge>s.rows.length?'Right margin':'Earlier history'");
 c=swap(c,`    const viewport=(v,older=false)=>{const slot=Math.ceil(v.end-1e-9),anchor=v.end===s.rows.length?null:s.rows[slot-1].time,phase=Math.max(0,slot-v.end);if(s.count!==v.count||s.anchor!==anchor||s.phase!==phase||s.selected!==null){s.count=v.count;s.anchor=anchor;s.phase=phase;clearCross();schedule();}if(older&&Math.abs(v.end-v.count)<1e-9)requestOlder();};`,`    const viewport=(v,older=false)=>{
      const realEnd=Math.min(v.end,s.rows.length),slot=Math.ceil(realEnd-1e-9),rightSpace=Math.max(0,v.end-realEnd);
      const anchor=v.end===s.rows.length?null:s.rows[slot-1].time,phase=Math.max(0,slot-realEnd);
      if(s.count!==v.count||s.anchor!==anchor||s.phase!==phase||s.rightSpace!==rightSpace||s.selected!==null){
        s.count=v.count;s.anchor=anchor;s.phase=phase;s.rightSpace=rightSpace;clearCross();schedule();
      }
      if(older&&Math.abs(v.end-v.count)<1e-9)requestOlder();
    };
    const shiftView=(total,count,end,ratio,from,to,dx,max,smooth)=>gestureViewport(total,count,end,ratio,from,to,dx,max,smooth,Boolean(s.context.deferPaint));`);
 c=c.replaceAll('viewport(gestureViewport(s.rows.length','viewport(shiftView(s.rows.length');
 c=swap(c,'s.count=null;s.anchor=null;s.phase=0;}clearCross()','s.count=null;s.anchor=null;s.phase=0;s.rightSpace=0;}clearCross()');
 c=swap(c,'s.cancelGesture();s.anchor=null;s.phase=0;reset(false);','s.cancelGesture();s.anchor=null;s.phase=0;s.rightSpace=0;reset(false);');
 c=swap(c,'s.manualPrice=view?.manualPrice||null;s.ema','s.rightSpace=0;s.manualPrice=view?.manualPrice||null;s.ema');
 c=swap(c,`      // Deliberate vertical travel leaves Fit; a horizontal swipe keeps autoscaling.
      if((s.context.deferPaint&&(base.freeY||Math.abs(dy)>=Math.max(7,Math.abs(dx)*.23)))||s.manualPrice){
        base.freeY=true;
        const next=priceViewport(g.min,g.max,1,.5,dy/(g.bottom-g.top));
        s.manualPrice=next.min>=0?next:{min:0,max:next.max-next.min};clearCross();schedule();
      }`,`      // A plot drag is a grab in both directions, not a new automatic price fit.
      if(s.context.deferPaint||s.manualPrice){
        const next=priceViewport(g.min,g.max,1,.5,dy/(g.bottom-g.top));
        s.manualPrice=next.min>=0?next:{min:0,max:next.max-next.min};clearCross();schedule();
      }`);
 c=swap(c,`const i=clamp(Math.floor((p.x-g.left)/g.dx+g.offset),0,g.visible.length-1);s.selected=g.visible[i].time;`,`const i=Math.floor((p.x-g.left)/g.dx+g.offset);if(i<0||i>=g.visible.length){clearCross();schedule(false);return;}s.selected=g.visible[i].time;`);
 bundle['chart.js']=c;
 let w=bundle['workspace.js'];
 w=swap(w,'function viewport(atLive,visible){','function viewport(atLive,visible,rightSpace=false){');
 w=swap(w,` const inspecting=!atLive;
 if(inspecting===historyMode)return;`,` const inspecting=!atLive;
 const back=el('back-live'),view=atLive?'latest':rightSpace?'right-margin':'history';
 if(back.dataset.view!==view){
  back.dataset.view=view;
  back.title=view==='history'?'Viewing history. Return to the latest candle':view==='right-margin'?'Viewing right margin. Return to the latest candle':'Return to the latest candle';
 }
 if(inspecting===historyMode)return;`);
 w=swap(w,` historyMode=inspecting;
 el('back-live').hidden=!inspecting;`,' historyMode=inspecting;');
 bundle['workspace.js']=w;
 const layer=bundle['scanner-layer.js'];
 bundle['scanner-layer.js']=swap(layer,'fill:color,opacity:.12','fill:color,opacity:.055');
 return main;
}
