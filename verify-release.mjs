import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
// Enforce exact tested enrollment release. No scheduled scanner enabled.
for(const [path,hash] of Object.entries({"wrangler.toml":"76144d74aa72681e62c6ba83598489a49c5d51e1","worker.mjs":"29aecd3b9e9214c41860336660574192412ec2a7","worker.test.mjs":"ae3f432be24d25fe061eabd0ebbcc3728e2dcf5e","webpush.mjs":"955defc552e237e938eb65a9ee69373491a3b28d"})){
 const bytes=readFileSync(path);
 assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),hash,path);
}
const {execFileSync}=await import('node:child_process');
execFileSync(process.execPath,['--test','worker.test.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['--check','public/phone-alerts.js'],{stdio:'inherit'});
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
assert.equal(JSON.parse(readFileSync('public/push-config.json','utf8')).enabled,false,'Background push requires a separately tested server release');
console.log('Verified GRACEX database-binding stage for release '+release.version);
