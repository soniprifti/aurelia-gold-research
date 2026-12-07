import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
// Enforce exact tested scanner release.
for(const [path,hash] of Object.entries({"robot-work-ui.test.mjs":"68f6b829f82accb77c169d2c8ff912375c0654f2","chart-interaction.test.mjs":"cdf5b746124c5165b2d9a6e01e102e7ae3056e03","central.mjs":"fb722c189f136a65609167415f76f1c82051b515","central.test.mjs":"783001c94c889ff167cbf7c96c2781d8cd387f78","cloud-feed.mjs":"24032b2774368e4f22b4b87b04cc6cdf1bf13401","cloud-feed.test.mjs":"ac5f4f7974b5916df30c513a557c335c068ef70c","gracex-core.mjs":"4036923a12d1a91d7662208dea4ac298545e1fdb","market-feed.mjs":"5861d341f6b97a8547ef6545ee8ad786ec1db4d8","monitor.mjs":"bcbc9a51b1901e7e101680f017719e2690fac741","monitor.test.mjs":"dbb8d3679b40b6742b6fa3392e12a8756fb8b20a","signal-flow.mjs":"ad39eb7cc7f65011e3b3dfb3eff1b5268ce74c2c","signal-flow.test.mjs":"b7c3f6722949cbe815a3c8c0cca6868e8a6bab6f","webpush.mjs":"0b92e49a3b39ad2f5a7477bc012859108665d2ef","worker.mjs":"9f54eeb94674eeda31eadf1d9ec6e54d79a1b098","worker.test.mjs":"b418a1b287928bf8d9c48a3ba5cd4e8b01c7ed5b","wrangler.toml":"a49871e563048f1873a704a4d52c1bcdee9f887a"})){
 const bytes=readFileSync(path);
 assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),hash,path);
}
const {execFileSync}=await import('node:child_process');
execFileSync(process.execPath,['--test','worker.test.mjs','monitor.test.mjs','central.test.mjs','signal-flow.test.mjs','cloud-feed.test.mjs','chart-interaction.test.mjs','robot-work-ui.test.mjs'],{stdio:'inherit'});
for(const file of ['public/phone-alerts.js','public/central.js','public/shared-summary.js','public/signal-home.js','public/gracex-sw.js','public/appearance.js','public/app-polish.js','public/data-refresh.js'])execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
const expected = JSON.parse(readFileSync('release-checksums.json','utf8'));
assert.deepEqual(readdirSync('public').sort(),Object.keys(expected).sort());
for(const [name,sha] of Object.entries(expected)){
 const bytes=readFileSync('public/'+name);
 const actual=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 assert.equal(actual,sha,name+' checksum');
}
const index=readFileSync('public/index.html','utf8');
assert.ok(index.includes('href="/phone-alerts.html"'));
const marker = '<script id="gx-oneview-runtime">';
const markerAt = index.indexOf(marker);
assert.ok(markerAt >= 0 && index.indexOf(marker, markerAt + marker.length) === -1);
const runtimeStart = markerAt + marker.length;
const runtimeEnd = index.indexOf('</script>', runtimeStart);
assert.ok(runtimeEnd > runtimeStart);
const runtime = index.slice(runtimeStart, runtimeEnd);
assert.ok(runtime);
assert.ok(index.includes("'sha256-"+createHash('sha256').update(runtime).digest('base64')+"'"));
const release=JSON.parse(readFileSync('public/release.json','utf8'));
assert.match(release.version,/^\d{4}\.\d{2}\.\d{2}\.\d+$/);
assert.equal(release.path,'index.html');
assert.ok(index.includes("const VERSION='"+release.version+"'"));
assert.equal(JSON.parse(readFileSync('public/push-config.json','utf8')).enabled,false,'Legacy browser enrollment remains disabled; actual enrollment uses same-origin API');
console.log('Verified GRACEX central paper research release '+release.version);

for (const path of ['install-workspace.mjs','install-workspace.test.mjs','install-source/installed-controls.js','workspace-bundle.b64']) if(!readFileSync(path).length) throw Error('Incomplete workspace');
execFileSync(process.execPath,['install-workspace.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['--test','install-workspace.test.mjs','signal-chart-panel.test.mjs','trade-history.test.mjs','paper-trial.test.mjs','installed-scanners.test.mjs'],{stdio:'inherit'});

// Candidate regression suite; checksum verification is not historical validation.
execFileSync(process.execPath,['--test','strategy-intelligence.test.mjs','market-data-next/history-core.test.mjs','market-data-next/live-history.test.mjs','market-data-next/integration.test.mjs'],{stdio:'inherit'});
