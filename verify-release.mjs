import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
// Ensure the first connected build deploys only the intended static test Worker.
const config = readFileSync('wrangler.toml','utf8');
assert.match(config, /^name = "gracex"$/m);
assert.match(config, /^directory = "\.\/public"$/m);
assert.doesNotMatch(config, /^\s*(?:main\s*=|\[\[?(?:triggers|d1_databases|kv_namespaces|services|durable_objects|r2_buckets|queues)\b)/m);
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
console.log('Verified GRACEX static release '+release.version);
