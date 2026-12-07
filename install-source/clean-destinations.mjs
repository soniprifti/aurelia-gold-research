import assert from 'node:assert/strict';
const swap=(s,a,b)=>{assert.equal(s.split(a).length,2,'Clean destination anchor: '+a.slice(0,70));return s.replace(a,()=>b);};
export function installCleanDestinations({main,bundle}){
 main=swap(main,'<button class="quiet" id="analyze-open" type="button" aria-controls="analyze-page">Intelligence</button>','');
 const demo=main.match(/<section class="home-demo" aria-labelledby="home-demo-title">[\s\S]*?<\/section>/)?.[0];
 const extras=main.match(/ <details class="gx-home-extras"><summary>Guides and alert settings<\/summary>[\s\S]*?\n<\/details>\n(?=<\/main>)/)?.[0];
 assert.ok(demo&&extras?.includes(demo));
 main=swap(main,extras,'');
 main=swap(main,'<a class="quiet guide" href="/workspace/journey.html">Walk through a historical signal</a><a class="quiet guide" href="/classic.html#history">Original app and history</a><a class="quiet guide" href="/phone-alerts.html">Phone alert settings</a>','<a class="quiet guide" href="/workspace/journey.html">Walk through a historical signal</a><details id="gx-help-demo"><summary>Interactive setup demo</summary>'+demo+'</details>');
 const extraHistory=main.match(/<button id="gx-history-personal" class="gx-pref-row" type="button">[\s\S]*?<\/button>/)?.[0];
 assert.ok(extraHistory);
 main=swap(main,extraHistory,'');
 main=swap(main,'Trade ticket, positions, orders and analytics','Trade ticket, positions, orders and history');
 const oldJournal=main.match(/<a class="gx-pref-row" href="\/classic.html#history">[\s\S]*?<\/a>/)?.[0];
 assert.ok(oldJournal);
 main=swap(main,oldJournal,oldJournal.replace('#history','#journal'));
 main=swap(main,'Older closed manual trades also appear in History. The original journal stays unchanged. <a class="quiet guide" href="/classic.html#journal">Open original Practice journal</a>','Older closed manual trades appear in History. The original journal is under Account.');
 main=swap(main,'<p><strong>Main app:</strong> Settings, smoother navigation and a Focus Scan for your starred markets. Paper trading lives under Account.</p>','<p><strong>Navigation:</strong> Intelligence stays on Home, paper trading stays in Account, and phone alerts stay in Settings.</p>');
 let w=bundle['workspace.js'];
 for(const line of ["el('analyze-open').onclick=()=>goAnalyze();","el('home-scan').onclick=()=>goAnalyze();","el('home-signals').onclick=()=>navigate('signals');","el('home-paper').onclick=()=>navigate('paper');"]){
  w=swap(w,line+'\n','');
 }
 w=swap(w,'const showHome=installHomeDemo();',"const loadHelpDemo=installHomeDemo();\nel('gx-help-demo').addEventListener('toggle',event=>{if(event.currentTarget.open)loadHelpDemo();});");
 w=swap(w,'showHomeMarkets();paintHomeSignal();showHome();','showHomeMarkets();paintHomeSignal();');
 bundle['workspace.js']=w;
 bundle['analysis-home.js']=swap(bundle['analysis-home.js'],"[['gx-history-personal','paper','data-paper-view'],['gx-history-robot','signals','data-signal-view']]","[['gx-history-robot','signals','data-signal-view']]");
 return main;
}
