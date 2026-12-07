import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const swap=(s,a,b)=>{assert.equal(s.split(a).length,2,'Level mark anchor: '+a.slice(0,77));return s.replace(a,()=>b);};
export async function installLevelMark({main,bundle,version}){
 const old=main.match(/<section id="inline-edit"[\s\S]*?<\/section>/)?.[0];assert.ok(old);
 main=swap(main,old,'');
 const note='<p id="gx-chart-ohlc"';
 const icon=d=>'<svg aria-hidden="true" focusable="false" viewBox="0 0 20 20"><path d="'+d+'"/></svg>';
 main=swap(main,note,`<section id="inline-edit" class="inline-edit gx-level-approval" aria-label="Review paper level change" hidden><div class="visually-hidden"><strong id="inline-edit-label"></strong><span id="inline-edit-risk"></span></div><div id="gx-level-pnl" class="gx-level-pnl" hidden><small>Est. P&amp;L</small><strong id="gx-level-amount"></strong></div><button type="button" class="quiet" id="inline-edit-cancel" aria-label="Cancel level change" title="Cancel level change">${icon('m6 6 8 8m0-8-8 8')}</button><button type="button" class="accent" id="inline-edit-save" aria-label="Save paper level" aria-describedby="inline-edit-label inline-edit-risk" title="Save paper level">${icon('m4 10 4 4 8-8')}</button><p id="inline-edit-error" role="alert" hidden></p></section>\n  `+note);
 main=swap(main,'<p id="gx-scanner-reason"></p>','<p id="gx-scanner-reason"></p><p class="gx-chart-only-note">Chart timeframe only · No phone alert</p>');
 main=swap(main,'</head>','<link rel="stylesheet" href="/workspace/level-mark.css?v='+version+'"></head>');
 bundle['level-mark.css']=await readFile('install-source/level-mark.css','utf8');
 bundle['level-mark.js']=await readFile('install-source/level-mark.js','utf8');
 let chart="import {levelProfitPreview} from './level-mark.js?v="+version+"';\n"+bundle['chart.js'];
 chart=swap(chart,'crossPrice=null,drawings=[]','crossPrice=null,paperQuote=null,drawings=[]');
 const payoffStart="    if(workspace&&g.space>0){\n     const payoff=";
 const i=chart.indexOf(payoffStart),j=chart.indexOf('     const center=tagY(name,py)',i);
 assert.ok(i>=0&&j>i);
 chart=chart.slice(0,i)+`    const at=action?price:name==='ENTRY'&&isLatest?paperQuote:null;
    const pnl=workspace&&!hidePayoff&&position?.status==='OPEN'?levelProfitPreview(position,at):null;
    if(pnl){
     const text=name+' '+pnl.amount,width=Math.min(g.right-g.left-24,Math.max(53,text.length*5.7+12)),x=g.right-width-20;
     const textColor=pnl.tone==='profit'?'var(--gx-target-level,#76e6b5)':pnl.tone==='loss'?'var(--gx-stop-level,#ff858f)':C.axis;
     if(width>=40){
      node('rect',{x,y:ly-11,width,height:16,rx:5,fill:C.bg,stroke:color,'stroke-opacity':.84,...tagAttrs,...entryControl});
      txt(x+width/2,ly,text,{fill:textColor,'font-size':9,'font-weight':770,'text-anchor':'middle','data-level-pnl':name,...tagAttrs});
     }
    }
    if(workspace&&g.space>0){
`+chart.slice(j);
 chart=swap(chart,'...(pillW>=25?{}:entryControl)','...(pnl?{}:entryControl)');

 chart=swap(chart,"name==='SL'&&workspace?'var(--gold)':name==='SL'?C.down:C.up","name==='SL'?'var(--gx-stop-level,#ff858f)':'var(--gx-target-level,#76e6b5)'");
 chart=swap(chart,"color=key==='stop'?(workspace?'var(--gold)':C.down):C.up","color=key==='stop'?'var(--gx-stop-level,#ff858f)':'var(--gx-target-level,#76e6b5)'");
 bundle['chart.js']=chart;
 bundle['workspace.js']=swap(bundle['workspace.js'],'workspace:true,deferPaint:true,scannerOverlay','workspace:true,deferPaint:true,paperQuote:getQuote(),scannerOverlay');
 let p=bundle['paper-desk.js'];
 p="import {levelApprovalPoint,levelProfitPreview} from './level-mark.js?v="+version+"';\n"+p;
 p=swap(p,' function cancelInline(repaintNow=true){',` function placeApproval(){
  const badge=el('inline-edit'),edit=inlineEdit;
  if(!edit||badge.hidden)return;
  const readout=el('gx-level-pnl'), amount=el('gx-level-amount'), preview=levelProfitPreview(byId(edit.id),edit.value,{hide:privateResults()});
  readout.hidden=!preview;
  if(preview){readout.dataset.tone=preview.tone;if(amount.textContent!==preview.amount)amount.textContent=preview.amount;}
  else if(amount.textContent)amount.textContent='';
  const explain=el('inline-edit-risk'),description=preview?'Estimated paper profit or loss if filled at this level: '+preview.amount+(preview.amount!==preview.risk?' ('+preview.risk+')':''):'';
  if(explain.textContent!==description)explain.textContent=description;
  const handle=plot.querySelector('.gx-handle[data-level="'+edit.key+'"] .gx-level-dot'),host=badge.parentElement,chartRect=plot.getBoundingClientRect();
  const point=levelApprovalPoint({host:host.getBoundingClientRect(),chart:chartRect,marker:handle?.getBoundingClientRect(),height:badge.offsetHeight,width:badge.offsetWidth});
  badge.dataset.anchored=String(!!point);
  if(point){badge.style.left=point.left+'px';badge.style.top=point.top+'px';badge.dataset.nudge=point.nudge;}
 }
 el('inline-edit').addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();cancelInline();plot.focus({preventScroll:true});}});
 function cancelInline(repaintNow=true){`);
 p=swap(p,"  el('inline-edit-label').textContent=(key==='stop'?'Stop':'Target')+' · '+money(value);","  el('inline-edit').dataset.level=key;el('inline-edit').dataset.anchored='false';\n  el('inline-edit-label').textContent=(key==='stop'?'Stop-loss':'Take-profit')+' · '+money(value);");
 p=swap(p,"  el('inline-edit-risk').textContent='At this level: '+moveText(p,value);","  el('inline-edit-risk').textContent='';");
 p=swap(p,' function rendered(){',' function rendered(){\n  placeApproval();');
 bundle['paper-desk.js']=p;
 return main;
}
