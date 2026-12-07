import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const put=(s,a,b)=>{assert.equal(s.split(a).length,2,'Superpower anchor: '+a.slice(0,80));return s.replace(a,()=>b);};
export async function installSuperpower({main,bundle,version}){
 const src=path=>readFile('install-source/'+path,'utf8');
 const old=main.match(/<section class="gx-intelligence-home"[\s\S]*?<\/section>/)?.[0];
 const explain=main.match(/<dialog id="gx-explain-sheet"[\s\S]*?<\/dialog>/)?.[0];
 assert.ok(old&&explain);
 main=put(main,old,await src('superpower.html'));
 main=put(main,explain,'');
 main=put(main,'</head>','<link rel="stylesheet" href="/workspace/superpower.css?v='+version+'"></head>');
 bundle['superpower.js']=await src('superpower.js');
 bundle['superpower.css']=await src('superpower.css');
 const analysis=bundle['analysis-home.js'],cut=analysis.indexOf('const stages='),unused=analysis.indexOf("const svgNS=");
 assert.ok(cut>0&&unused>=0);
 bundle['analysis-home.js']=analysis.slice(0,cut).replace("const svgNS='http://www.w3.org/2000/svg',reduce=", "const reduce=")+`
export function installAccountLinks(navigate){
 const account=id('gx-account-sheet');
 id('gx-account-open').onclick=()=>account.showModal();
 id('gx-history-robot').onclick=()=>{account.close();navigate('signals');document.querySelector('[data-signal-view="history"]')?.click();};
}
const onMotion=()=>{if(quietMotion())stopRouteMotion();};
reduce.addEventListener('change',onMotion);
if(typeof MutationObserver==='function')new MutationObserver(onMotion).observe(document.documentElement,{attributes:true,attributeFilter:['data-gx-motion']});
`;
 let w=bundle['workspace.js'];
 w="import {bindSuperpower} from './superpower.js?v="+version+"';\n"+w;
 w=put(w,'import {installAnalysisUX,playWorkspaceTransition}','import {installAccountLinks,playWorkspaceTransition}');
 w=put(w,"const analysisUX=installAnalysisUX({read:robot.marketSummary,symbol:()=>marketName(market),openAnalyze:()=>goAnalyze(),navigate});",`installAccountLinks(navigate);
const power=bindSuperpower({root:el('gx-intelligence-home'),read:robot.powerTrace,openAnalyze:()=>goAnalyze(),openChart:chartMarket,marketOK,marketName,intervals});`);
 w=put(w,"  if(next==='home')analysisUX.show();","  if(next==='home')power.show();");
 w=put(w," b.dataset.state=state;"," b.dataset.state=state;\n b.hidden=!signal;");
 bundle['workspace.js']=w;
 let robot=bundle['robot-desk.js'];
 robot="import {traceStatus} from './superpower.js?v="+version+"';\n"+robot;
 robot=put(robot,'homeSignal,recentChecks:',"homeSignal,powerTrace:()=>traceStatus(data,{checked,fresh:fresh()}),recentChecks:");
 bundle['robot-desk.js']=robot;
 return main;
}
