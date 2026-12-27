import test from 'node:test';
import assert from 'node:assert/strict';
import {findAccessibleControl} from './qa-upgrade-scroll-control.mjs';
const outer='<node class="android.webkit.WebView" scrollable="true" bounds="[0,48][900,1872]">';
const input=(b,c='true',checked='false')=>'<node text="Li e aceito os Termos de uso" class="android.widget.CheckBox" checkable="'+c+'" checked="'+checked+'" enabled="true" bounds="'+b+'"/>';
const wrap=n=>outer+n+'</node>';
const match=n=>n.includes('Li e aceito os Termos')&&n.includes('checkable="true"')&&n.includes('checked="false"')&&n.includes('enabled="true"');
const marker=n=>n.includes('Li e aceito os Termos')&&n.includes('class="android.widget.CheckBox"');
test('observed zero bounds and checkable false trigger one scroll, then strict exact control',async()=>{
 let i=0;const swipes=[];const dumps=[wrap(input('[0,0][0,0]','false')),wrap(input('[30,1100][70,1140]'))];
 const p=await findAccessibleControl({dump:()=>dumps[i],swipe:p=>{swipes.push(p);i++},settle:async()=>{},match,marker});
 assert.deepEqual(p,[50,1120]);assert.deepEqual(swipes,[[450,1416,450,504]]);
});
test('visible but noncheckable is not accepted or scrolled',async()=>{
 let moves=0;await assert.rejects(findAccessibleControl({dump:()=>wrap(input('[30,1100][70,1140]','false')),swipe:()=>{moves++},settle:async()=>{},match,marker}),/semantic/);assert.equal(moves,0);
});
test('wrong checked state fails and no tap point is produced',async()=>{
 await assert.rejects(findAccessibleControl({dump:()=>wrap(input('[30,1100][70,1140]','true','true')),swipe:()=>assert.fail('must not scroll'),settle:async()=>{},match,marker}),/semantic/);
});
test('bounded scroll never turns a missing or still hidden node into success',async()=>{
 let moves=0;await assert.rejects(findAccessibleControl({dump:()=>wrap(input('[0,0][0,0]','false')),swipe:()=>{moves++},settle:async()=>{},match,marker,maxScrolls:2}),/not visible/);assert.equal(moves,2);
 await assert.rejects(findAccessibleControl({dump:()=>wrap(''),swipe:()=>assert.fail('must not scroll'),settle:async()=>{},match,marker}),/missing/);
});
