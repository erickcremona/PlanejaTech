import test from 'node:test';
import assert from 'node:assert/strict';
import {artFileMatch} from '../android/qa-picker.mjs';
test('seleciona o cartão real da foto fictícia no DocumentsUI em grade, não o botão de prévia',()=>{
 // Attributes observed in the Android CI failure capture; fixture only.
 const xml='<node text="" content-desc="arte-ficticia-qa.png, 93 B, 1:55 AM" bounds="[54,522][306,774]"><node content-desc="Preview the file arte-ficticia-qa.png" bounds="[198,522][306,630]"/></node>';
 const matched=xml.match(artFileMatch)?.[0];
 assert.ok(matched,'selectable image card was not found');
 assert.match(matched,/bounds="\[54,522\]\[306,774\]"/);
 assert.doesNotMatch('<node content-desc="Preview the file arte-ficticia-qa.png" bounds="[198,522][306,630]"/>',artFileMatch);
 assert.doesNotMatch('<node text="arte-ficticia-qa.png.exe" bounds="[0,0][1,1]"/>',artFileMatch);
});
test('reconhece o nome exato na lista de arquivos',()=>{
 assert.match('<node text="arte-ficticia-qa.png" bounds="[0,0][1,1]"/>',artFileMatch);
});
