import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const hash=x=>createHash('sha256').update(x).digest('hex');
const base='a6c8b3c22eccc6fcd581e2a1fe680c3e1c6a2aa4';
const stage=process.argv[2];assert.equal(stage,'route-authorized');
const manifest=JSON.parse(readFileSync('.github/relay/ec06-dev/owned.json','utf8'));
assert.equal(manifest.length,14);
for(const f of manifest){const bytes=readFileSync(f.path);assert.equal(bytes.length,f.bytes,f.path);assert.equal(hash(bytes),f.sha256,f.path)}
assert.equal(hash(readFileSync('frontend/package.json')),'f0a518ea112445a490363ba06879270ac92cc5619f60004f177ecae50ad0eb78');
assert.equal(hash(readFileSync('frontend/package-lock.json')),'2a553c1398c46dcfcc50356e793ca9c0304b099cccc29b6a226bfb826315352e');
assert.equal(hash(readFileSync('frontend/src/main.jsx')),'49854685f7dbd89e4d7a456a092025aef1b2d5d07c8d53f1e3585a522d85a8bd');
// No remote update, source revision and complete delta are checked.
execFileSync('git',['merge-base','--is-ancestor',base,'HEAD']);
const diff=execFileSync('git',['diff','--name-only',base,'HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
const allowed=[...manifest.map(f=>f.path),'.github/relay/ec06-dev/owned.json','.github/relay/ec06-dev/verify.mjs','.github/relay/ec06-dev/assert-creative-route.mjs','.github/relay/ec06-dev/Dockerfile','.github/workflows/ec06-route-authorized-browser.yml'];
assert.deepEqual([...diff].sort(),allowed.sort(),'unexpected code outside exact EC06/product and diagnostic paths');
console.log(JSON.stringify({base,head:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),stage,owned:manifest.length,changed:diff.length,mainSha256:hash(readFileSync('frontend/src/main.jsx'))}));
