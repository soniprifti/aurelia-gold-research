import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'Focus Scan patch anchor: '+a.slice(0,74));return s.replace(a,()=>b);};
export function installDeskWatch({main,bundle,version}){
 for(const name of ['desk-watch-analysis.js','desk-watch-ui.js','desk-watch.css']){
  bundle[name]=readFileSync(new URL('./'+name,import.meta.url),'utf8').replace("'./desk-watch-analysis.js'","'./desk-watch-analysis.js?v="+version+"'");
 }
 main=replace(main,'</head>','<link rel="stylesheet" href="/workspace/desk-watch.css?v='+version+'"></head>');
 const original='<section class="gx-page-content" aria-label="Saved and searchable markets">';
 main=replace(main,original,original+`
  <section id="gx-focus-scan" aria-labelledby="gx-focus-title">
   <div class="gx-focus-head"><div><p class="gx-focus-kicker">GRACEX INTELLIGENCE · PERSONAL</p><h2 id="gx-focus-title">Focus scan</h2></div><button id="gx-focus-run" type="button" class="quiet">Scan now</button></div>
   <p>Quick 5m checks for up to four starred markets. Setups also need 1h and 4h direction to agree. No trade or phone alert.</p>
   <details id="gx-focus-config"><summary>Choose markets</summary><div id="gx-focus-pick"></div><label class="gx-focus-repeat"><input id="gx-focus-repeat" type="checkbox"> Recheck every minute while open</label></details>
   <p id="gx-focus-status" role="status">Scan when you’re ready. A signal isn’t guaranteed.</p><ul id="gx-focus-results" aria-label="Personal scan results" hidden></ul>
  </section>`);
 let js=bundle['workspace.js'];
 js="import {bindFocusWatch} from './desk-watch-ui.js?v="+version+"';\n"+js;
 js=replace(js,'function renderMarkets({watch=false,focus=null}={}){',`const focusWatch=bindFocusWatch({root:el('gx-focus-scan'),storage,openMarket:chartMarket});
function renderMarkets({watch=false,focus=null}={}){`);
 js=replace(js," const all=[...new Set([...favs,...markets])];"," if(watch)focusWatch.sync(favs);\n const all=[...new Set([...favs,...markets])];");
 js=replace(js,"  if(next==='watchlist')renderMarkets({watch:true});","  if(next==='watchlist')renderMarkets({watch:true});\n  focusWatch.setActive(next==='watchlist');");
 bundle['workspace.js']=js;
 return main;
}
