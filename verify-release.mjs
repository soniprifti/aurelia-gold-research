import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
// Enforce exact tested scanner release.
for(const [path,hash] of Object.entries({"central.mjs":"26b780a977d572287e37cd1b7c208a31fad46993","central.test.mjs":"203c582587d1f8069e8834f7510549aca0e9481b","cloud-feed.mjs":"28f12a88dfebc9eb141b033c12b5a8b41b81dd1d","gracex-core.mjs":"4036923a12d1a91d7662208dea4ac298545e1fdb","market-feed.mjs":"65cbc21f71e76a8d8c9dc305ae6df20b034bc512","monitor.mjs":"bcbc9a51b1901e7e101680f017719e2690fac741","monitor.test.mjs":"dbb8d3679b40b6742b6fa3392e12a8756fb8b20a","webpush.mjs":"955defc552e237e938eb65a9ee69373491a3b28d","worker.mjs":"70f8e2aefa782f2caf452acda7b91bf9f964db56","worker.test.mjs":"205988281dc7f4daf4cd183a719767307eeee058","wrangler.toml":"8abc15ed5fe4f7bbe8433e83c04028f79f58b880"})){
 const bytes=readFileSync(path);
 assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),hash,path);
}
const {execFileSync}=await import('node:child_process');
execFileSync(process.execPath,['--test','worker.test.mjs','monitor.test.mjs','central.test.mjs'],{stdio:'inherit'});
for(const file of ['public/phone-alerts.js','public/central.js','public/shared-summary.js'])execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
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
