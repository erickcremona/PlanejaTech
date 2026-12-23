import {test} from 'node:test';
import assert from 'node:assert/strict';
import {homologationDirectory} from './launcher.mjs';
test('separates rehearsal storage from production even under a path with spaces',()=>{
 assert.equal(homologationDirectory('C:\\Users\\Example Name\\AppData\\Local'),'C:\\Users\\Example Name\\AppData\\Local\\PlanejaTech-MSIX-Homologacao\\data');
});
test('rejects relative, UNC, root and ambiguous directories',()=>{
 for(const value of [undefined,'relative','C:\\','\\\\server\\share','C:\\Data\\..\\Other','C:\\Path\\','C:\\Bad\0Path','C:\\Data:stream'])assert.throws(()=>homologationDirectory(value),/local_application_directory_unavailable/);
});
