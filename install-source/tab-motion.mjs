import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const put=(s,a,b)=>{assert.equal(s.split(a).length,2,'Missing tab-motion anchor: '+a.slice(0,80));return s.replace(a,()=>b);};
export async function installTabMotion({main,bundle,version}){
 bundle['tab-motion.js']=await readFile('install-source/tab-motion.js','utf8');
 bundle['tab-motion.css']=await readFile('install-source/tab-motion.css','utf8');
 return put(main,'</head>','<link rel="stylesheet" href="/workspace/tab-motion.css?v='+version+'"><script defer src="/workspace/tab-motion.js?v='+version+'"></script></head>');
}
