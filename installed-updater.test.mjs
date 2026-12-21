import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {readFileSync} from 'node:fs';
const current='2026.12.08.65', next='2026.12.21.14';
function simulate(release, href='https://fixture.test/?signal=gx8-DEMO123&extra=ignored#signals'){
 const source=readFileSync('build-public/workspace/installed-controls.js','utf8').replace(next,current);
 const note={textContent:''};let click,moved=null;
 const button={textContent:'Check for update',addEventListener(_e,cb){click=cb;}};
 runInNewContext(source,{navigator:{},isSecureContext:true,URL,AbortSignal,
  document:{getElementById:id=>id==='installed-update'?button:note},
  location:{origin:'https://fixture.test',href,assign(v){moved=String(v);}},
  fetch:async(url,opts)=>{assert.equal(url,'/release.json');assert.equal(opts.cache,'no-store');return {ok:true,json:async()=>release};}
 });
 return {button,note,click:()=>click(),destination:()=>moved};
}
test('in-app update uses the same origin and preserves a valid signal and page',async()=>{
 const s=simulate({version:next,path:'index.html'});await s.click();
 assert.equal(s.button.textContent,'Apply update');assert.equal(s.destination(),null);
 await s.click();assert.equal(s.destination(),'https://fixture.test/index.html?signal=gx8-DEMO123&v='+next+'#signals');
});
test('failed check does not clear data or open an external path',async()=>{
 const s=simulate({version:next,path:'https://example.com'});await s.click();
 assert.match(s.note.textContent,/Nothing was changed/);assert.equal(s.destination(),null);
});
test('current published version is not offered again',async()=>{
 const s=simulate({version:current,path:'index.html'});await s.click();
 assert.match(s.note.textContent,/latest published version/);assert.equal(s.destination(),null);
});
