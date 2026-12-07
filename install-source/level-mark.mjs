import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const swap=(s,a,b)=>{assert.equal(s.split(a).length,2,'Level mark anchor: '+a.slice(0,77));return s.replace(a,()=>b);};
export async function installLevelMark({main,bundle,version}){
 const old=main.match(/<section id="inline-edit"[\s\S]*?<\/section>/)?.[0];assert.ok(old);
 main=swap(main,old,'');
 const note='<p id="gx-chart-ohlc"';
 const icon=d=>'<svg aria-hidden="true" focusable="false" viewBox="0 0 20 20"><path d="'+d+'"/></svg>';
 main=swap(main,note,`<section id="inline-edit" class="inline-edit gx-level-approval" aria-label="Review paper level change" hidden><div class="visually-hidden"><strong id="inline-edit-label"></strong><span id="inline-edit-risk"></span></div><button type="button" class="quiet" id="inline-edit-cancel" aria-label="Cancel level change" title="Cancel level change">${icon('m6 6 8 8m0-8-8 8')}</button><button type="button" class="accent" id="inline-edit-save" aria-label="Save paper level" aria-describedby="inline-edit-label inline-edit-risk" title="Save paper level">${icon('m4 10 4 4 8-8')}</button><p id="inline-edit-error" role="alert" hidden></p></section>\n  `+note);
 main=swap(main,'</head>','<link rel="stylesheet" href="/workspace/level-mark.css?v='+version+'"></head>');
 bundle['level-mark.css']=await readFile('install-source/level-mark.css','utf8');
 bundle['level-mark.js']=await readFile('install-source/level-mark.js','utf8');
 let chart=bundle['chart.js'];
 chart=swap(chart,"name==='SL'&&workspace?'var(--gold)':name==='SL'?C.down:C.up","name==='SL'?'var(--gx-stop-level,#ff858f)':'var(--gx-target-level,#76e6b5)'");
 chart=swap(chart,"color=key==='stop'?(workspace?'var(--gold)':C.down):C.up","color=key==='stop'?'var(--gx-stop-level,#ff858f)':'var(--gx-target-level,#76e6b5)'");
 bundle['chart.js']=chart;
 let p=bundle['paper-desk.js'];
 p="import {levelApprovalPoint} from './level-mark.js?v="+version+"';\n"+p;
 p=swap(p,' function cancelInline(repaintNow=true){',` function placeApproval(){
  const badge=el('inline-edit'),edit=inlineEdit;
  if(!edit||badge.hidden)return;
  const handle=plot.querySelector('.gx-handle[data-level="'+edit.key+'"] .gx-level-dot'),host=badge.parentElement,chartRect=plot.getBoundingClientRect();
  const point=levelApprovalPoint({host:host.getBoundingClientRect(),chart:chartRect,marker:handle?.getBoundingClientRect(),height:badge.offsetHeight,width:badge.offsetWidth});
  badge.dataset.anchored=String(!!point);
  if(point){badge.style.left=point.left+'px';badge.style.top=point.top+'px';badge.dataset.nudge=point.nudge;}
 }
 el('inline-edit').addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();cancelInline();plot.focus({preventScroll:true});}});
 function cancelInline(repaintNow=true){`);
 p=swap(p,"  el('inline-edit-label').textContent=(key==='stop'?'Stop':'Target')+' · '+money(value);","  el('inline-edit').dataset.level=key;el('inline-edit').dataset.anchored='false';\n  el('inline-edit-label').textContent=(key==='stop'?'Stop-loss':'Take-profit')+' · '+money(value);");
 p=swap(p,' function rendered(){',' function rendered(){\n  placeApproval();');
 bundle['paper-desk.js']=p;
 return main;
}
