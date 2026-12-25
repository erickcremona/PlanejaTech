import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('desktop upgrade QA prepares isolated private storage using installed code before opening native window',()=>{
 const s=readFileSync(new URL('../packaging/releases/qa-windows-upgrade.mjs',import.meta.url),'utf8');
 const desktop=s.slice(s.indexOf("if(kind==='desktop'){"),s.indexOf('}else{'));
 const privatePreparation=desktop.indexOf('await prepareHomologationBase(local,async()=>true)');
 assert.ok(privatePreparation>=0,'private storage preparation missing before native startup');
 assert.ok(privatePreparation<desktop.indexOf('_electron.launch'),'native startup would wait on modal');
 assert.match(desktop,/resources.*app/);
});
