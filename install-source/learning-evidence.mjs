import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const put=(s,a,b)=>{assert.equal(s.split(a).length,2,'Learning evidence anchor: '+a.slice(0,70));return s.replace(a,()=>b);};
export async function installLearningEvidence({main,bundle,version}){
 for(const name of ['learning-evidence.js','learning-evidence.css'])bundle[name]=await readFile('install-source/'+name,'utf8');
 main=put(main,'</head>','<link rel="stylesheet" href="/workspace/learning-evidence.css?v='+version+'"></head>');
 let robot="import {learningEvidencePanel} from './learning-evidence.js?v="+version+"';\n"+bundle['robot-desk.js'];
 robot=put(robot,"  const host=el('signal-body');host.replaceChildren();","  const host=el('signal-body'),evidence=host.querySelector('#gx-learning-evidence'),reviewOpen=evidence?.open===true,reviewFocus=evidence?.querySelector('summary')===document.activeElement;host.replaceChildren();");
 robot=put(robot,"   host.append(node('h3','Archived signals'));",`   const evidencePanel=learningEvidencePanel({doc:document,trades:data?.trades,online,open:reviewOpen});
   host.append(evidencePanel);
   if(reviewFocus)evidencePanel.querySelector('summary')?.focus({preventScroll:true});
   host.append(node('h3','Archived signals'));`);
 bundle['robot-desk.js']=robot;
 return main;
}
