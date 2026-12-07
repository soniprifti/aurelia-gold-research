import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(p,'utf8');
test('same app origin, five tabs, same live account and private journal escape hatch',()=>{
 const main=read('build-public/index.html'), transport=read('build-public/workspace/robot-transport.js');
 for(const id of ['home-open','chart-open','watch-open','signals-open','paper-open','analyze-open'])assert.ok(main.includes('id="'+id+'"'),id);
 for(const path of ['/manifest.json','/phone-alerts.html','/classic.html#journal','/classic.html#history','/workspace/workspace.js?v=2026.12.07.30','/workspace/installed-controls.js'])assert.ok(main.includes(path),path);
 assert.match(transport,/const LIVE='\/api\/robot'/);
 assert.doesNotMatch(transport,/\bgx-feed\b/);
 assert.match(read('build-public/workspace/robot-desk.js'),/gracex-open-signal/);
 assert.match(read('build-public/workspace/workspace.js'),/\/workspace\/data\/robot-snapshot.json/);
 assert.match(main,/font|workspace\.css/);
 assert.equal(JSON.parse(read('build-public/release.json')).version,'2026.12.07.30');
 assert.equal(JSON.parse(read('build-public/manifest.json')).start_url,'./index.html');
});
test('original engine, service worker and alert enrollment are retained without private research',()=>{
 const a=read('public/index.html'),b=read('build-public/classic.html');
 const runtime=s=>s.match(/<script id="gx-oneview-runtime">([\s\S]*?)<\/script>/)[1];
 assert.equal(runtime(a).replace("VERSION='2026.12.07.20'","VERSION='2026.12.07.30'"),runtime(b));
 assert.ok(b.includes("'sha256-"+createHash('sha256').update(runtime(b)).digest('base64')+"'"));
 assert.match(b,/data-page="journal"/);
 for(const file of ['gracex-sw.js','manifest.json'])assert.equal(read('public/'+file),read('build-public/'+file));
 for(const file of ['book-lab.js','book-view.js','technical-replay.js'])assert.equal(existsSync('build-public/workspace/'+file),false);
});

test('production design and opening are present without replacing live routes',()=>{
 const main=read('build-public/index.html'), ui=read('build-public/workspace/analysis-home.js');
 const ids=['gx-intelligence-home','gx-launch','gx-account-sheet','gx-history-personal','gx-history-robot'];
 for(const id of ids)assert.equal(main.split('id="'+id+'"').length,2,id);
 assert.equal((main.match(/data-analysis-stage=/g)||[]).length,4);
 assert.match(ui,/animationend/);
 assert.match(ui,/url.searchParams.has\('signal'\)/);
 assert.match(read('build-public/workspace/workspace.js'),/read:robot.marketSummary/);
});

test('study details can collapse without hiding the TrendWave reason',()=>{
 const html=read('build-public/index.html');
 assert.match(html,/<details id="gx-wave-studies" hidden>/);
 assert.match(html,/Viewing history · Back to live/);
 assert.ok(html.indexOf('id="home-live-title"')<html.indexOf('id="gx-home-markets-title"'));
});
