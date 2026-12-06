import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
// Permit only the tested database-binding stage; no cron or push activation.
assert.equal(createHash('sha1').update('blob '+readFileSync('wrangler.toml').length+'\0').update(readFileSync('wrangler.toml')).digest('hex'),'40b054444c034a4d1ead45bb70a72a0bb3b978c0');
for (const [path,hash] of Object.entries({'worker.mjs':'56b26a936716d511ba84928e50b9949f2cba7462','worker.test.mjs':'aeb8b1b141bb634618a5d0b9003c992cb5c4148b'})) {
 const bytes=readFileSync(path);
 assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),hash,path);
}
const {execFileSync}=await import('node:child_process');
execFileSync(process.execPath,['--test','worker.test.mjs'],{stdio:'inherit'});
const expected = JSON.parse(readFileSync('release-checksums.json','utf8'));
assert.deepEqual(readdirSync('public').sort(),Object.keys(expected).sort());
for(const [name,sha] of Object.entries(expected)){
 const bytes=readFileSync('public/'+name);
 const actual=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 assert.equal(actual,sha,name+' checksum');
}
const release=JSON.parse(readFileSync('public/release.json','utf8'));
assert.match(release.version,/^\d{4}\.\d{2}\.\d{2}\.\d+$/);
assert.equal(release.path,'index.html');
assert.equal(JSON.parse(readFileSync('public/push-config.json','utf8')).enabled,false,'Background push requires a separately tested server release');
console.log('Verified GRACEX database-binding stage for release '+release.version);
