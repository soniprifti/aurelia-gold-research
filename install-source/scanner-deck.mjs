import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const put=(s,a,b)=>{assert.equal(s.split(a).length,2,'Missing scanner-deck anchor: '+a.slice(0,80));return s.replace(a,()=>b);};
export async function installScannerDeck({main,bundle,version}){
 assert.ok(bundle['scanner-proof.js'],'Scanner proof must be bundled first');
 bundle['scanner-deck.js']=(await readFile('install-source/scanner-deck.js','utf8')).replace("'./scanner-proof.js'","'./scanner-proof.js?v="+version+"'");
 bundle['scanner-deck.css']=await readFile('install-source/scanner-deck.css','utf8');
 return put(main,'</head>','<link rel="stylesheet" href="/workspace/scanner-deck.css?v='+version+'"><script type="module" src="/workspace/scanner-deck.js?v='+version+'"></script></head>');
}
