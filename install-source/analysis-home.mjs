import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const put=(s,a,b)=>{assert.equal(s.split(a).length,2,'Missing home anchor: '+a.slice(0,80));return s.replace(a,()=>b);};
export async function installAnalysisHome({main,bundle,version}){
 const src=path=>readFile('install-source/'+path,'utf8');
 const fragment=await src('analysis-home.html');
 main=put(main,'<header class="home-intro">',fragment+'<header class="home-intro">');
 main=put(main,'<button class="quiet guide" id="help-open"', '<button class="quiet" id="gx-account-open" type="button" aria-haspopup="dialog">Account</button><button class="quiet guide" id="help-open"');
 main=put(main,'<body>','<body><div id="gx-launch" aria-hidden="true" hidden><svg viewBox="0 0 48 48"><path d="M24 4c2 11 9 18 20 20-11 2-18 9-20 20-2-11-9-18-20-20C15 22 22 15 24 4Z"/><circle cx="24" cy="24" r="2"/></svg><strong>GRACE<span>X</span></strong></div><div id="gx-route-glow" aria-hidden="true"></div>');
 main=put(main,'<dialog id="market-sheet"',`<dialog id="gx-account-sheet" aria-labelledby="gx-account-title"><header><h2 id="gx-account-title">Account</h2><button type="button" class="quiet" data-close>Done</button></header><div class="sheet-body gx-account-links"><p>Practice trades are saved on this device. Robot history is shared.</p><button id="gx-history-personal" type="button" class="quiet">Your paper trade history</button><button id="gx-history-robot" type="button" class="quiet">GraceX robot history</button><a href="/classic.html#history">Original app and history</a></div></dialog><dialog id="gx-explain-sheet" aria-labelledby="gx-explain-title"><header><h2 id="gx-explain-title">Analysis</h2><button type="button" class="quiet" data-close>Done</button></header><div class="sheet-body"><p id="gx-explain-text"></p><p id="gx-explain-result"></p><button id="gx-explain-open" type="button" class="quiet">Open Intelligence</button></div></dialog><dialog id="market-sheet"`);
 main=put(main,'</head>','<link rel="stylesheet" href="/workspace/analysis-home.css?v='+version+'"></head>');
 main=put(main,'id="analyze-open" type="button" aria-controls="analyze-page">Analyze','id="analyze-open" type="button" aria-controls="analyze-page">Intelligence');
 bundle['analysis-home.css']=await src('analysis-home.css');
 bundle['analysis-home.js']=await src('analysis-home.js');
 const w=bundle['workspace.js'];
 bundle['workspace.js']=put(w,"import {bindDestinations} from './page-nav.js';","import {bindDestinations} from './page-nav.js';\nimport {installAnalysisUX,playWorkspaceTransition} from './analysis-home.js?v="+version+"';");
 bundle['workspace.js']=put(bundle['workspace.js'],'pages=bindDestinations({defaultPage',`const analysisUX=installAnalysisUX({read:robot.marketSummary,symbol:()=>marketName(market),openAnalyze:()=>goAnalyze(),navigate});
pages=bindDestinations({defaultPage`);
 bundle['workspace.js']=put(bundle['workspace.js'],' onShow(next){',' onShow(next,from){\n  if(from)playWorkspaceTransition(next,from);\n  if(next===\'home\')analysisUX.show();');
 return main;
}
