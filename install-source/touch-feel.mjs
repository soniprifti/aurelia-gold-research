import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const put=(s,a,b)=>{assert.equal(s.split(a).length,2,'Missing touch-feel anchor: '+a.slice(0,80));return s.replace(a,()=>b);};
// Press, glass and water ripple on every control, not only the tab rows.
export async function installTouchFeel({main,bundle,version}){
 bundle['touch-feel.css']=await readFile('install-source/touch-feel.css','utf8');
 bundle['glass-ripple.js']=put(bundle['glass-ripple.js'],"const tabs = '.chart-intervals > button, .dock > button, .tabs > button';","const tabs = '.chart-intervals > button, .dock > button, .tabs > button, button:not(.gx-no-ripple), a.quiet, a.guide, summary, [role=tab], .gx-intel-tile, .home-widget';");
 return put(main,'</head>','<link rel="stylesheet" href="/workspace/touch-feel.css?v='+version+'"></head>');
}
