import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const swap=(text,from,to)=>{
 assert.equal(text.split(from).length,2,'Expected one desk-motion anchor: '+from.slice(0,80));
 return text.replace(from,()=>to);
};

export async function installDeskMotion({main,bundle,version}){
 bundle['desk-motion.css']=await readFile('install-source/desk-motion.css','utf8');
 const sheet='/workspace/desk-motion.css?v='+version;
 main=swap(main,'</head>','<link rel="stylesheet" href="'+sheet+'"></head>');
 let analysis=bundle['analysis-home.js'];
 const from=analysis.indexOf('const pages='),to=analysis.indexOf('const stages=',from+1);
 assert.ok(from>=0&&to>from,'Existing workspace motion region');
 analysis=analysis.slice(0,from)+`const pages=['home','analyze','chart','watchlist','signals','paper','settings'];
const panel={home:'home-page',analyze:'analyze-page',chart:'chart-page',watchlist:'watch-page',signals:'signals-page',paper:'paper-page',settings:'settings-page'};
let anims=[];
function quietMotion(){return reduce.matches||document.documentElement.dataset.gxMotion==='reduced';}
function stopRouteMotion(){for(const a of anims)a.cancel();anims=[];}
export function playWorkspaceTransition(next,from){
 stopRouteMotion();
 if(quietMotion()||document.hidden)return;
 const page=id(panel[next]),glow=id('gx-route-glow');
 const dir=pages.indexOf(next)>=pages.indexOf(from)?1:-1;
 const enter={duration:245,easing:'cubic-bezier(.19,.76,.22,1)'};
 // Fade the chart instead of moving the coordinate plane used for hit testing.
 if(page?.animate){
  const start=next==='chart'?{opacity:.83}:{opacity:.78,transform:'translate3d('+(dir*9)+'px,4px,0)'};
  anims.push(page.animate([start,{opacity:1,transform:'none'}],enter));
 }
 if(glow?.animate&&next!==from){
  const travel=dir>0?['-26vw','100vw']:['100vw','-26vw'];
  anims.push(glow.animate([
   {opacity:0,transform:'translate3d('+travel[0]+',0,0)'},
   {opacity:.62,offset:.32},
   {opacity:0,transform:'translate3d('+travel[1]+',0,0)'}
  ],{duration:330,easing:'cubic-bezier(.18,.58,.32,1)'}));
 }
}
`+analysis.slice(to);
 analysis=swap(analysis,"root.closest('[hidden]')||document.hidden||reduce.matches","root.closest('[hidden]')||document.hidden||quietMotion()");
 analysis=swap(analysis," reduce.addEventListener('change',route);",` const onMotion=()=>{if(quietMotion())stopRouteMotion();route();};
 reduce.addEventListener('change',onMotion);
 if(typeof MutationObserver==='function')new MutationObserver(onMotion).observe(document.documentElement,{attributes:true,attributeFilter:['data-gx-motion']});`);
 bundle['analysis-home.js']=analysis;

 for(const name of ['workspace-motion.js','quick-pickers.js']){
  bundle[name]=swap(bundle[name],"const reduce=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;",
   "const reduce=()=>document.documentElement.dataset.gxMotion==='reduced'||matchMedia('(prefers-reduced-motion: reduce)').matches;");
 }
 let ui=bundle['workspace-motion.js'];
 ui=swap(ui,"let drag=null,returning=null,outsideStart=null,suppressUntil=0;","let drag=null,returning=null,outsideStart=null,suppressUntil=0,pullFrame=0;");
 ui=swap(ui,"   returning?.cancel();returning=null;","   if(pullFrame){cancelAnimationFrame(pullFrame);pullFrame=0;}\n   returning?.cancel();returning=null;");
 ui=swap(ui,"at:performance.now(),dy:0,claimed:false","at:performance.now(),dy:0,height:dialog.offsetHeight,claimed:false");
 ui=swap(ui,"   d.dy=clamp(dy,0,dialog.offsetHeight);\n   if(!reduce())dialog.style.setProperty('--gx-sheet-offset',d.dy+'px');",`   d.dy=clamp(dy,0,d.height);
   if(!reduce()&&!pullFrame)pullFrame=requestAnimationFrame(()=>{
    pullFrame=0;
    if(drag===d&&dialog.open&&!reduce())dialog.style.setProperty('--gx-sheet-offset',d.dy+'px');
   });`);
 ui=swap(ui,"   const {dy,at,claimed}=drag;drag=null;","   const {dy,at,claimed,height}=drag;drag=null;\n   if(pullFrame){cancelAnimationFrame(pullFrame);pullFrame=0;}");
 ui=swap(ui,"sheetShouldClose(dy,performance.now()-at,dialog.offsetHeight)","sheetShouldClose(dy,performance.now()-at,height)");
 ui=swap(ui,"{opacity:.45,transform:'translateX('+(side*11)+'px)'},{opacity:1,transform:'translateX(0px)'}],{duration:150,easing:'cubic-bezier(.2,.72,.24,1)'}","{opacity:.8,transform:'translate3d('+(side*7)+'px,0,0)'},{opacity:1,transform:'none'}],{duration:185,easing:'cubic-bezier(.19,.76,.22,1)'}");
 bundle['workspace-motion.js']=ui;
 let ripple=bundle['glass-ripple.js'];
 ripple=swap(ripple,"  let gesture, swallow;","  const quiet=()=>reduced.matches||doc.documentElement.dataset.gxMotion==='reduced';\n  let gesture, swallow;");
 ripple=swap(ripple,"if (reduced.matches || !isEnabled(tab))","if (quiet() || !isEnabled(tab))");
 ripple=swap(ripple,"if (reduced.matches) return;","if (quiet()) return;");
 bundle['glass-ripple.js']=ripple;

 for(const importer of ['workspace.js','robot-desk.js','paper-desk.js']) {
  const modules=importer==='workspace.js'?['workspace-motion.js','quick-pickers.js','glass-ripple.js']:['workspace-motion.js'];
  for(const name of modules){
   const bare="from './"+name+"'";
   bundle[importer]=swap(bundle[importer],bare,"from './"+name+"?v="+version+"'");
  }
 }
 return main;
}
