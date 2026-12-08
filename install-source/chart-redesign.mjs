import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const put=(s,a,b)=>{assert.equal(s.split(a).length,2,'Chart redesign anchor: '+a.slice(0,85));return s.replace(a,()=>b);};
export function installChartRedesign({main,bundle,version}){
 for(const name of ['resistance.js','chart-redesign.css'])bundle[name]=readFileSync(new URL('./'+name,import.meta.url),'utf8');
 main=put(main,'</head>',`<link rel="stylesheet" href="/workspace/chart-redesign.css?v=${version}"></head>`);
 const range=main.match(/<div id="quick-stats"[\s\S]*?<\/dl><\/div>/)?.[0];
 const order=main.match(/  <div class="gx-order-dock"[^\n]+/m)?.[0];
 const tools=main.match(/  <div class="tools"><button[^\n]+\n[^\n]+<\/div>/m)?.[0];
 assert.ok(range&&order&&tools);
 main=put(main,range,range.replace('<p>24h range</p>','<p>24h</p>'));
 main=put(main,order+'\n','');
 const b=id=>{const button=tools.match(new RegExp('<button[^>]*id="'+id+'"[^>]*>.*?<\\/button>'))?.[0];assert.ok(button,id);return button;};
 main=put(main,tools,`  <div class="gx-chart-controls" aria-label="Chart controls">
   <div class="tools gx-chart-primary">
    <button type="button" id="gx-resistance" class="quiet" aria-pressed="false" aria-controls="gx-resistance-status" title="Show the closest confirmed swing highs">Resistance</button>${b('tools-open')}${b('chart-expand-quick')}${b('refresh-market')}${b('back-live')}
   </div>
   <p id="gx-resistance-status" role="status" hidden></p>
   <div class="gx-chart-actions-row">${order.trim()}${b('price-actions')}
    <details class="gx-chart-studies"><summary>Studies</summary><div class="tools">${b('chart-vol')}${b('gx-chart-ema')}${b('gx-scanner-pick')}</div></details>
   </div>
  </div>`);
 main=put(main,'<header class="work-header">\n   <div><p class="eyebrow">GRACEX</p><h2 id="work-title" tabindex="-1">Work</h2></div>','<header class="work-header">\n   <div><p class="eyebrow">GRACEX</p><h2 id="work-title" tabindex="-1">Market analysis</h2></div>');
 let chart="import {swingResistance} from './resistance.js?v="+version+"';\n"+bundle['chart.js'];
 chart=put(chart,'Math.min(rows.length-2,Math.floor(count*.62))','Math.min(rows.length-2,Math.ceil(count*.05),2)');
 chart=put(chart,'Math.min(total-2,Math.floor(nextCount*.62))','Math.min(total-2,Math.ceil(nextCount*.05),2)');
 chart=put(chart,'focusAt=null,scannerOverlay=null}={})','focusAt=null,scannerOverlay=null,resistanceLevels=[]}={})');
 chart=put(chart,"  drawOverlay({g,drawings,draft,step,line,txt,node,clipped});",`  for(let i=0;i<resistanceLevels.length;i++){
   const r=resistanceLevels[i];if(r.price<g.min||r.price>g.max)continue;
   const y=g.y(r.price),x0=g.visible.findIndex(b=>b.time===r.time),x=x0<0?g.left:g.x(x0);
   line(x,y,g.right-2,y,'var(--gx-resistance-ink,#e8b7ff)',{class:'gx-resistance-line','data-price':r.price,'stroke-width':1.3,'stroke-dasharray':'5 4','pointer-events':'none',...clipped});
   txt(g.left+5,clamp(y-4,g.top+10,g.bottom-3),'R'+(i+1),{class:'gx-resistance-label',fill:'var(--gx-resistance-ink,#e8b7ff)','font-size':10,'font-weight':800,'pointer-events':'none'});
  }
  drawOverlay({g,drawings,draft,step,line,txt,node,clipped});`);
 chart=put(chart,"const svg=paintCandles(doc,s.rows,g,{ema:s.ema,...s.context});",`const rr=s.context.resistance?swingResistance(s.rows.slice(Math.max(0,g.end-100),g.end),s.context.step):[];
      s.context.onResistance?.(rr,g);
      const svg=paintCandles(doc,s.rows,g,{ema:s.ema,...s.context,resistanceLevels:rr});`);
 bundle['chart.js']=chart;
 let w=bundle['workspace.js'];
 w=put(w,"epoch=0,requesting=null,rec=null,failed=false,roomy=true,volume=true;","epoch=0,requesting=null,rec=null,failed=false,roomy=false,volume=true,resistance=false;");
 w=put(w,"roomy=storage?.getItem('gracex.chart.room.v1')!=='tight';volume=", "roomy=storage?.getItem('gracex.chart.room.v2')==='roomy';resistance=storage?.getItem('gracex.chart.resistance.v1')==='on';volume=");
 w=put(w,"'gracex.chart.room.v1',roomy?", "'gracex.chart.room.v2',roomy?");
 w=put(w,'const paper=desk.options(),scannerOverlay=', 'const verified=Boolean(rec?.at&&!failed&&Date.now()-rec.at<26000);\n  const paper=desk.options(),scannerOverlay=');
 w=put(w,'scannerOverlay,volume,gutter:roomy ? .075 : 0,', 'scannerOverlay,volume,resistance:resistance&&verified,onResistance:showResistance,gutter:roomy ? .05 : 0,');
 w=put(w,'function chart(rows){',`function showResistance(levels=[],geometry=null){
 const note=el('gx-resistance-status');note.hidden=!resistance;
 if(!resistance)return;
 const text=!rec?.at||failed||Date.now()-rec.at>=26000?'Resistance needs current, verified candles.':
  !geometry?'Checking closed candles for resistance…':
  levels.length?levels.map((r,i)=>'R'+(i+1)+' '+price.format(r.price)+(r.price<geometry.min||r.price>geometry.max?' (off scale)':'')).join(' · ')+' · Confirmed swing highs':'No confirmed swing high above the last close in this view.';
 if(note.textContent!==text)note.textContent=text;
}
el('gx-resistance').setAttribute('aria-pressed',String(resistance));
el('gx-resistance').onclick=()=>{
 resistance=!resistance;el('gx-resistance').setAttribute('aria-pressed',String(resistance));
 try{storage?.setItem('gracex.chart.resistance.v1',resistance?'on':'off');}catch{}
 showResistance();if(rec?.rows)chart(rec.rows);
};
function chart(rows){`);
 w=put(w,"async function quoteForPaper(symbol){\n if(symbol===market&&positive(getQuote()))return getQuote();",`async function quoteForPaper(symbol,{liveOnly=false}={}){
 if(symbol===market&&positive(getQuote())&&(!liveOnly||lastTick&&Date.now()-lastTick<20000))return getQuote();`);
 w=put(w,"return last&&positive(last.close)?last.close:null;","return last&&positive(last.close)&&(!liveOnly||(last.isOpen===true&&last.trades>0&&Date.now()-last.time<60000))?last.close:null;");
 bundle['workspace.js']=w;
 let p=bundle['paper-desk.js'];
 p=put(p," function paperEntryActions(id){",` function chartCloseAction(id){
  const closeMarket=button('Close at market',async()=>{
   const p=byId(id);if(!p||p.market!==getMarket()||p.status!=='open'||directClosing.has(id))return;
   directClosing.add(id);closeMarket.disabled=true;closeMarket.textContent='Closing…';
   const fail=message=>{if(el('mark-sheet').open)closeMarket.textContent='Try close again';notify(message);};
   try{
    const exit=await quoteForPaper(p.market,{liveOnly:true});const latest=byId(id);
    if(!latest||latest.status!=='open'||latest.market!==getMarket()||!el('mark-sheet').open||!closeMarket.isConnected)return;
    if(!positive(exit)){fail('No current price. Your paper position is still open.');return;}
    if(replace(closePosition(latest,exit,'manual'),fail,event(latest,'close',{price:exit,reason:'Chart close'}))){
     close('mark-sheet');notify('Paper position closed at '+money(exit)+'.');
    }
   }catch{fail('Could not verify a current price. Your paper position is still open.');}
   finally{directClosing.delete(id);if(closeMarket.isConnected)closeMarket.disabled=false;}
  });closeMarket.classList.add('gx-chart-close-market');return closeMarket;
 }
 function paperEntryActions(id){`);
 p=put(p,"   [button(pending?'Show paper orders':'Show paper position',()=>{close('mark-sheet');view=pending?'orders':'positions';showPaper();})]);","   [...(pending?[]:[chartCloseAction(p.id)]),button(pending?'Show paper orders':'Show paper position',()=>{close('mark-sheet');view=pending?'orders':'positions';showPaper();})]);");
 p=put(p,"button('Close paper position…',()=>{close('mark-sheet');openClose(p);})","chartCloseAction(p.id)");
 bundle['paper-desk.js']=p;
 return main;
}
