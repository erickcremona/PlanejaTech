import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const [root,manifestPath,kind] = process.argv.slice(2);
const manifest=JSON.parse(readFileSync(manifestPath));
const sha=b=>createHash('sha256').update(b).digest('hex');
if(kind==='oracles') {
 for(const p of manifest.oracles) assert.equal(sha(readFileSync(join(root,p.path))),p.sha256,p.path);
} else if(kind==='product'){
 const changed=['.github/workflows/windows-portatil.yml','frontend/src/main.jsx','frontend/tests/segmentos.a11y.spec.mjs','frontend/tests/segmentos.spec.mjs','packaging/homologacao/installed-smoke.mjs','src/modules/curriculo/segmentos.mjs','src/modules/curriculo/store.mjs','src/modules/planejamento/store.mjs','tests/segmentos.test.mjs'];
 for(const p of changed)assert.equal(sha(readFileSync(join(root,p))),sha(execFileSync('git',['show',manifest.source_commit+':'+p])),p);
} else throw Error('unknown check');
console.log('Identidade de '+kind+' verificada.');
