import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,rm,cp} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';

const output='build-public';
const version='2026.12.07.21';
const bundle=JSON.parse(gunzipSync(Buffer.from((await readFile('workspace-bundle.b64','utf8')).trim(),'base64'),{maxOutputLength:2_000_000}));
const update=(s,a,b)=>{assert.equal(s.split(a).length,2,'Missing or ambiguous workspace anchor: '+a.slice(0,80));return s.replace(a,()=>b);};
const legacy=await readFile('public/index.html','utf8');
assert.ok(legacy.includes("VERSION='2026.12.07.20'"));
await rm(output,{recursive:true,force:true});
await cp('public',output,{recursive:true});

let main=bundle['index.html'];
main=main.replaceAll('href="./','href="/workspace/').replaceAll('src="./','src="/workspace/');
main=update(main,'<meta name="color-scheme" content="dark light">','<meta name="color-scheme" content="dark light"><meta name="theme-color" content="#090d10"><link rel="manifest" href="/manifest.json"><link rel="icon" href="/icon-192.png">');
main=update(main,'GRACEX · Beta 1.27','GRACEX · Trading workspace');
main=update(main,'BETA 1.27 · PUBLIC','2026.12.07.21');
main=update(main,'href="https://gracex.soniprifti77.workers.dev/phone-alerts.html" target="_blank" rel="noopener"','href="/phone-alerts.html"');
main=update(main,'<script type="module" src="/workspace/workspace.js"></script>','<script defer src="/workspace/installed-controls.js"></script><script type="module" src="/workspace/workspace.js"></script>');
main=update(main,'<a class="quiet guide" href="/workspace/journey.html">Walk through a historical signal</a>','<a class="quiet guide" href="/workspace/journey.html">Walk through a historical signal</a><a class="quiet guide" href="/classic.html#history">Original app and history</a><a class="quiet guide" href="/phone-alerts.html">Phone alert settings</a><button class="quiet" type="button" id="installed-update">Check for update</button><p class="fine" id="installed-update-note" role="status"></p>');
main=update(main,'<details id="paper-drafts"','<p class="fine">Your earlier practice trades remain in the original journal. <a class="quiet guide" href="/classic.html#journal">Open original Practice journal</a></p><details id="paper-drafts"');
main=update(main,'<p><strong>Still separate:</strong> Phone push stays in the live app. Older trade exports are not imported into this beta.</p>','<p><strong>Your records:</strong> Original Practice and History remain available on this device. New workspace practice uses a separate journal. Phone alert registration is unchanged.</p>');
main=update(main,'<p id="home-live-market" hidden></p><p id="home-live-summary" aria-live="polite">Waiting for the shared feed.</p>','<p id="home-live-market" hidden></p><p id="home-live-summary" aria-live="polite">Waiting for the shared feed.</p><details id="home-live-recent" hidden><summary>Recent robot checks</summary><ul id="home-live-checks"></ul></details>');
main=update(main,'<summary>What changed in Beta 1.27</summary>','<summary>What changed in this update</summary><p><strong>Main app:</strong> The complete five-tab workspace now runs on the installed app with its real scanner feed. Your original journal and alerts remain available.</p>');

bundle['robot-transport.js']=update(bundle['robot-transport.js'],"const LIVE='https://gracex.soniprifti77.workers.dev/api/robot';","const LIVE='/api/robot';");
bundle['robot-transport.js']=update(bundle['robot-transport.js'],"const endpoints=id=>id?['/gx-feed/signal/'+encodeURIComponent(id),LIVE+'/signal/'+encodeURIComponent(id)]:['/gx-feed/status.json',LIVE];","const endpoints=id=>[id?LIVE+'/signal/'+encodeURIComponent(id):LIVE];");
bundle['robot-desk.js']=update(bundle['robot-desk.js']," section();"," navigator.serviceWorker?.addEventListener('message',event=>{const id=event.data?.id;if(event.data?.type==='gracex-open-signal'&&name(id)){showSignals?.();void byId(id);}});\n section();");
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"link.href='https://gracex.soniprifti77.workers.dev/';","link.href='/classic.html#history';");
bundle['robot-desk.js']=update(bundle['robot-desk.js'],"return {update,selection:strip,resume:resumePanel,marketSummary,homeSignal,openHomeSignal,enter,leave};","return {update,selection:strip,resume:resumePanel,marketSummary,homeSignal,recentChecks:()=>fresh()?(data.scans||[]).slice(0,3).map(r=>({label:displaySymbol(r.symbol),time:time(r.checked_at),reason:r.state==='ready'?simple(r.detail):'Could not verify this check.'})):[],openHomeSignal,enter,leave};");
bundle['workspace.js']=update(bundle['workspace.js']," if(b.textContent!==text)b.textContent=text;"," if(b.textContent!==text)b.textContent=text;\n const recent=robot.recentChecks(), list=el('home-live-checks'), key=JSON.stringify(recent);\n el('home-live-recent').hidden=!recent.length;\n if(list.dataset.key!==key){list.dataset.key=key;list.replaceChildren(...recent.map(r=>{const li=document.createElement('li');li.textContent=r.label+' · '+r.time+(r.reason?' · '+r.reason:'');return li;}));}");
bundle['home.css']+='\n#home-live-recent{margin:0 0 10px}#home-live-recent summary{cursor:pointer;font-size:.875rem;padding:6px 0}#home-live-checks{font-size:.82rem;padding-left:1.25em}#home-live-checks li+li{margin-top:.4rem}\n';

let original=update(legacy,'<main>\n<div class="gx-private"','<main>\n<p class="gx-control-note"><a href="/" class="gx-sheet-button">Back to new GRACEX</a></p><div class="gx-private"').replace("VERSION='2026.12.07.20'","VERSION='2026.12.07.21'");
const findRuntime=s=>s.match(/<script id="gx-oneview-runtime">([\s\S]*?)<\/script>/)?.[1];
const cspHash=s=>createHash('sha256').update(findRuntime(s)).digest('base64');
original=update(original,"'sha256-"+cspHash(legacy)+"'","'sha256-"+cspHash(original)+"'");
await writeFile(output+'/classic.html',original);
await writeFile(output+'/index.html',main);
await writeFile(output+'/release.json',JSON.stringify({version,path:'index.html'})+'\n');
bundle['installed-controls.js']=await readFile('install-source/installed-controls.js','utf8');
delete bundle['index.html'];
for(const [path,body] of Object.entries(bundle)){
 assert.match(path,/^(?:data\/)?[A-Za-z0-9._-]+\.(?:html|css|js|json)$/);
 assert.ok(!/book-(lab|view)|technical-replay/.test(path),'Private research is not part of the installed workspace');
 const adjusted=path.endsWith('.js')?body.replaceAll("'./data/","'/workspace/data/"):body;
 const target=resolve(output,'workspace',path);
 await mkdir(dirname(target),{recursive:true});await writeFile(target,adjusted);
}
console.log('Built GRACEX '+version+' with the complete workspace and original practice route.');
