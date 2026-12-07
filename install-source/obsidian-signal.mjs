import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'Obsidian patch anchor: '+a.slice(0,66));return s.replace(a,()=>b);};
export async function installObsidianSignal({main,bundle,version}){
 bundle['obsidian-signal.css']=await readFile('install-source/obsidian-signal.css','utf8');
 main=replace(main,'</head>','<link rel="stylesheet" href="/workspace/obsidian-signal.css?v='+version+'"></head>');
 const current=main.match(/<section class="home-live" aria-labelledby="home-live-title">[\s\S]*?<\/section>/)?.[0];
 assert.ok(current);
 const orbit='<svg class="gx-radar-dial" viewBox="0 0 100 100" fill="none" aria-hidden="true" focusable="false"><circle cx="50" cy="50" r="43"/><circle cx="50" cy="50" r="32"/><circle cx="50" cy="50" r="21"/><path d="M50 7v86M7 50h86"/><g class="gx-radar-sweep"><path d="M50 50 81 21a43 43 0 0 1 12 29Z"/><path d="M50 50h43"/></g><path class="gx-radar-core" d="m50 43 7 7-7 7-7-7Z"/><circle class="gx-radar-node" cx="68" cy="36" r="2"/><circle class="gx-radar-node" cx="29" cy="63" r="1.6"/></svg>';
 const arrow='<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M4 10h11m-4-4 4 4-4 4"/></svg>';
 const chevron='<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="m5 8 5 5 5-5"/></svg>';
 main=replace(main,current,`<section class="home-live gx-obsidian-signal" aria-labelledby="home-live-title">
  <div class="gx-obsidian-surface">
   <div class="gx-obsidian-top"><div class="gx-obsidian-brand"><span class="gx-obsidian-emblem"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m12 3 9 9-9 9-9-9Z"/><path d="M9 12h1.5l1.5-3 1.5 6 1.5-3h1"/></svg></span><div><p>GRACE OBSIDIAN</p><h2 id="home-live-title">Signal radar</h2></div></div><span id="home-live-state" class="badge">Checking</span></div>
   <div class="gx-obsidian-verdict" aria-live="polite"><p id="home-live-market" hidden></p><p id="home-live-verdict">Checking the feed</p><p id="home-live-summary">Waiting for the shared feed.</p></div>
   ${orbit}
   <button type="button" class="quiet" id="home-live-open"><span id="home-live-action">Open Signals</span>${arrow}</button>
  </div>
  <details id="home-live-recent" hidden><summary><span class="gx-recent-mark" aria-hidden="true"></span><span>Recent checks</span><time id="home-live-last"></time>${chevron}</summary><ul id="home-live-checks"></ul></details>
 </section>`);
 let w=bundle['workspace.js'];
 w=replace(w," const text=signal?'View setup':'Open Signals';\n if(b.textContent!==text)b.textContent=text;",` const verdict=el('home-live-verdict'),kind=signal?(state==='Confirmed'?'Confirmed signal':'Potential setup'):({Scanning:'No active setup',Checking:'Checking the feed',Unverified:'Feed unverified',Paused:'Scanner paused'}[state]||'Scanner status');
 if(verdict.textContent!==kind)verdict.textContent=kind;
 if(body.textContent!==(state==='Scanning'?'GraceX is still checking markets.':summary))body.textContent=state==='Scanning'?'GraceX is still checking markets.':summary;
 b.dataset.state=state;
 const text=signal?'View setup':'Open Signals',label=el('home-live-action');
 if(label.textContent!==text)label.textContent=text;`);
 w=replace(w,' if(body.textContent!==summary)body.textContent=summary;\n','');
 w=replace(w," if(list.dataset.key!==key){list.dataset.key=key;list.replaceChildren(...recent.map(r=>{const li=document.createElement('li');li.textContent=r.label+' · '+r.time+(r.reason?' · '+r.reason:'');return li;}));}",` const clock=el('home-live-last'),last=recent[0]?.time||'';
 if(clock.textContent!==last)clock.textContent=last;
 if(list.dataset.key!==key){list.dataset.key=key;list.replaceChildren(...recent.map(r=>{
  const li=document.createElement('li'),symbol=document.createElement('strong'),stamp=document.createElement('time'),reason=document.createElement('p');
  symbol.textContent=r.label;stamp.textContent=r.time;reason.textContent=r.reason||'No saved reason.';
  li.append(symbol,stamp,reason);return li;
 }));}`);
 bundle['workspace.js']=w;
 main=replace(main,'<p class="eyebrow">GRACEX STRATEGY</p><h1 id="signals-title"','<p class="eyebrow">GRACE OBSIDIAN · SIGNAL RADAR</p><h1 id="signals-title"');
 const robot=bundle['robot-desk.js'];
 bundle['robot-desk.js']=replace(robot,"row.className='gx-row';const head=", "row.className='gx-row gx-obsidian-record';row.dataset.record=r.status;const head=");
 return main;
}
