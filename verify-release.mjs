import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
// Enforce exact tested scanner release.
for(const [path,hash] of Object.entries({"robot-work-ui.test.mjs":"68f6b829f82accb77c169d2c8ff912375c0654f2","chart-interaction.test.mjs":"cdf5b746124c5165b2d9a6e01e102e7ae3056e03","central.mjs":"35f09411ce85aaeed00fec7f299aeabdd1b49065","central.test.mjs":"9f567be670aa0c1079eb3bfd8590bb91ea88229a","cloud-feed.mjs":"1721d577163f84b7b11c8f41d9041a87f89ec0b5","cloud-feed.test.mjs":"7af47d077f5231a14e462f6c7e3c11377be985d1","gracex-core.mjs":"8dab3f2bc74b740a314ddb56013dbcda8b808370","market-feed.mjs":"65cbc21f71e76a8d8c9dc305ae6df20b034bc512","monitor.mjs":"bcbc9a51b1901e7e101680f017719e2690fac741","monitor.test.mjs":"dbb8d3679b40b6742b6fa3392e12a8756fb8b20a","signal-flow.mjs":"b7c1f0de31758ed1aee78b4fa0a24f764acf0385","signal-flow.test.mjs":"4208cd822bed1a5c1395e68818c780a07719bf07","webpush.mjs":"0b92e49a3b39ad2f5a7477bc012859108665d2ef","worker.mjs":"f2000b4f4290b64ab8f64906290947942bc9d96b","worker.test.mjs":"b418a1b287928bf8d9c48a3ba5cd4e8b01c7ed5b","wrangler.toml":"a49871e563048f1873a704a4d52c1bcdee9f887a"})){
 const bytes=readFileSync(path);
 assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),hash,path);
}
const {execFileSync}=await import('node:child_process');
execFileSync(process.execPath,['--test','worker.test.mjs','monitor.test.mjs','central.test.mjs','learning.test.mjs','signal-flow.test.mjs','cloud-feed.test.mjs','chart-interaction.test.mjs','robot-work-ui.test.mjs'],{stdio:'inherit'});
for(const file of ['public/alert-receipts.js','public/phone-alerts.js','public/central.js','public/shared-summary.js','public/signal-home.js','public/gracex-sw.js','public/appearance.js','public/app-polish.js','public/data-refresh.js'])execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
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
execFileSync(process.execPath,['--test','install-workspace.test.mjs','signal-chart-panel.test.mjs','trade-history.test.mjs','paper-trial.test.mjs','installed-scanners.test.mjs','desk-chart.test.mjs','desk-watch.test.mjs','desk-motion.test.mjs','learning-evidence.test.mjs','scanner-lab.test.mjs','consensus-lab.test.mjs','highwin.test.mjs','highwin-robot.test.mjs'],{stdio:'inherit'});
