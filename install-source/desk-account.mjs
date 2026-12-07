import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const put=(s,a,b)=>{assert.equal(s.split(a).length,2,'Account anchor: '+a.slice(0,80));return s.replace(a,()=>b);};
const icon=(d)=>'<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="'+d+'"/></svg>';
const tray=icon('M5 5h14v14H5zM8 9h8m-8 3h8m-8 3h5');
const gear=icon('M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1M12 7.6a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8Z');
const chevron=icon('m9.5 5 7 7-7 7');
export async function installDeskAccount({main,bundle,version}){
 const account=main.match(/<dialog id="gx-account-sheet"[\s\S]*?<\/dialog>/)?.[0];
 const paper=main.match(/<button type="button" id="paper-open" [\s\S]*?<\/button>/)?.[0];
 const top=main.match(/<button class="quiet guide" id="help-open"[\s\S]*?<button type="button" class="quiet theme" id="theme"[\s\S]*?<\/button>/)?.[0];
 assert.ok(account&&paper&&top);
 main=put(main,paper,'');
 main=put(main,top,'<button class="quiet gx-settings-open" id="gx-settings-open" type="button" aria-haspopup="dialog">'+gear+'<span>Settings</span></button>');
 main=put(main,account,`<dialog id="gx-account-sheet" class="gx-preference-sheet" aria-labelledby="gx-account-title"><header><div><p class="gx-pref-kicker">GRACE OBSIDIAN</p><h2 id="gx-account-title">Account</h2></div><button type="button" class="quiet" data-close>Done</button></header><div class="sheet-body gx-pref-body">
 <p class="gx-pref-intro">Your personal practice stays on this device. Robot history is shared.</p>
 <button id="paper-open" class="gx-pref-row gx-pref-feature" type="button" aria-controls="paper-page" aria-label="Paper trading">${tray}<span><strong>Paper trading</strong><small>Trade ticket, positions, orders and analytics</small><small id="paper-count" hidden></small></span>${chevron}</button>
 <button id="gx-history-personal" class="gx-pref-row" type="button"><span><strong>Paper trade history</strong><small>Your saved practice results</small></span>${chevron}</button>
 <button id="gx-history-robot" class="gx-pref-row" type="button"><span><strong>Robot history</strong><small>Shared simulated results</small></span>${chevron}</button>
 <a class="gx-pref-row" href="/classic.html#history"><span><strong>Original journal</strong><small>Older records stay where they were saved</small></span>${chevron}</a>
 </div></dialog><dialog id="gx-settings-sheet" class="gx-preference-sheet" aria-labelledby="gx-settings-title"><header><div><p class="gx-pref-kicker">GRACE OBSIDIAN</p><h2 id="gx-settings-title">Settings</h2></div><button type="button" class="quiet" data-close>Done</button></header><div class="sheet-body gx-pref-body">
 <p class="gx-pref-intro">Make the workspace yours. These choices don’t change the robot’s rules.</p>
 <section class="gx-pref-group" aria-label="Theme and motion"><h3>Look &amp; feel</h3>
 <div class="gx-pref-line"><span><strong>Appearance</strong><small id="gx-theme-caption">Night · Grace Obsidian</small></span><button type="button" class="quiet theme" id="theme" aria-label="Switch to Day theme">Day mode</button></div>
 <label for="gx-motion" class="gx-pref-line"><span><strong>Motion</strong><small>Keep system preferences or use less animation</small></span><select id="gx-motion"><option value="system">System</option><option value="reduced">Reduced</option></select></label>
 </section>
 <section class="gx-pref-group" aria-label="Chart and paper privacy"><h3>Workspace</h3>
 <label for="gx-chart-room" class="gx-pref-line"><span><strong>Room after the last candle</strong><small>Allow a little space to the right</small></span><input type="checkbox" id="gx-chart-room"></label>
 <label for="gx-paper-privacy" class="gx-pref-line"><span><strong>Hide paper results</strong><small>Keep paper P&amp;L off the screen</small></span><input type="checkbox" id="gx-paper-privacy"></label>
 <button type="button" class="gx-pref-row" id="gx-settings-watch"><span><strong>Watchlist Focus Scan</strong><small>Choose which starred markets to check first</small></span>${chevron}</button></section>
 <section class="gx-pref-group" aria-label="Alerts and help"><h3>Alerts &amp; support</h3>
 <a class="gx-pref-row" href="/phone-alerts.html"><span><strong>Phone alerts</strong><small>Signal filters, heads-ups and delivery checks</small></span>${chevron}</a>
 <button class="gx-pref-row" id="help-open" type="button" aria-haspopup="dialog"><span><strong>Help &amp; updates</strong><small>Guides, app version and update checks</small></span>${chevron}</button>
 </section>
 <p class="fine" id="gx-pref-status" role="status" hidden></p>
 </div></dialog>`);
 main=put(main,'<p class="eyebrow">GRACEX PRACTICE</p>','<button type="button" class="quiet gx-paper-back" id="gx-paper-back">‹ Account</button><p class="eyebrow">SIMULATED ONLY</p>');
 for(const id of ['chart-sell-ticket','chart-buy-ticket','chart-paper-account','paper-picked','home-paper']){
  const anchor='id="'+id+'"';
  main=put(main,anchor,anchor+' data-gx-account-only hidden');
 }
 main=put(main,'The complete five-tab workspace now runs on the installed app with its real scanner feed. Your original journal and alerts remain available.','Settings, smoother navigation and a Focus Scan for your starred markets. Paper trading lives under Account.');
 main=put(main,'</head>','<link rel="stylesheet" href="/workspace/desk-account.css?v='+version+'"></head>');
 bundle['desk-account.css']=await readFile('install-source/desk-account.css','utf8');
 bundle['desk-account.js']=await readFile('install-source/desk-account.js','utf8');
 bundle['route-swipe.js']=put(bundle['route-swipe.js'],"'home','chart','watchlist','signals','paper'","'home','chart','watchlist','signals'");
 let w=bundle['workspace.js'];
 w="import {installDeskPreferences} from './desk-account.js?v="+version+"';\n"+w;
 w=put(w,"el('help-open').addEventListener('click',()=>show('help-sheet'));","el('help-open').addEventListener('click',()=>{el('gx-settings-sheet').close();show('help-sheet');});");
 w=put(w,"theme(desk.theme());","theme(desk.theme());\ninstallDeskPreferences({doc:document,navigate,storage,desk});");
 w=put(w," el('theme').textContent=next", " el('gx-theme-caption').textContent=(next==='day'?'Day':'Night')+' · Grace Obsidian';\n el('theme').textContent=next");
 bundle['workspace.js']=w;
 bundle['paper-desk.js']=put(bundle['paper-desk.js'],"return {options,rendered,applyQuote", "return {options,rendered,paperPrivacy:privateResults,setPaperPrivacy(value){return commit({...state,prefs:{...state.prefs,hidePaperResults:!!value}});},applyQuote");

 const boot=bundle['launch.js'];
 bundle['launch.js']=put(boot," const motion=matchMedia('(prefers-reduced-motion: reduce)');"," const motion=matchMedia('(prefers-reduced-motion: reduce)');\n try{if(window.localStorage?.getItem('gracex.motion.v1')==='reduced'){root.dataset.gxMotion='reduced';return;}}catch{}");
 return main;
}
