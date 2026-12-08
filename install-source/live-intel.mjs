import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const put=(s,a,b)=>{assert.equal(s.split(a).length,2,'Missing live-intel anchor: '+a.slice(0,80));return s.replace(a,()=>b);};
// Adds the GraceX Intelligence card to Home. It reuses the robot feed the app already polls.
export async function installLiveIntel({main,bundle,version}){
 bundle['live-intel.js']=await readFile('install-source/live-intel.js','utf8');
 bundle['live-intel.css']=await readFile('install-source/live-intel.css','utf8');
 bundle['robot-desk.js']=put(bundle['robot-desk.js'],'if(d){data=d;catalogChanged(data.markets||[]);}','if(d){data=d;catalogChanged(data.markets||[]);dispatchEvent(new CustomEvent(\'gx-robot-data\',{detail:data}));}');
 return put(main,'</head>','<link rel="stylesheet" href="/workspace/live-intel.css?v='+version+'"><script defer src="/workspace/live-intel.js?v='+version+'"></script></head>');
}
