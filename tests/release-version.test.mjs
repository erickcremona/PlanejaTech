import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {releaseVersion} from '../packaging/releases/version.mjs';
test('one release version across all surfaces; strictly increasing run number',()=>{assert.deepEqual(releaseVersion('31'),{code:100031,name:'6.5.100031'});assert.equal(releaseVersion('32').code,100032);assert.deepEqual(releaseVersion(),{code:66,name:'6.5.66-dev'});for(const bad of ['0','1.2','-1','x','2100000000'])assert.throws(()=>releaseVersion(bad));});
test('common UI exposes compiled version in settings and footer',()=>{const content=readFileSync(new URL('../frontend/src/main.jsx',import.meta.url),'utf8');assert.match(content,/Versão do aplicativo/);assert.match(content,/data-testid="app-version"/);assert.match(content,/__PLANEJA_VERSION__/);});
