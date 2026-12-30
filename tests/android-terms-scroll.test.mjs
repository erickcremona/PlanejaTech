import test from 'node:test';
import assert from 'node:assert/strict';
import {termsControlAction} from '../android/qa-terms-scroll.mjs';

const web='<node class="android.webkit.WebView" scrollable="true" bounds="[0,48][900,1872]"/>';
const terms=(attributes)=>'<node text="Li e aceito os Termos de uso, versão 0.1" class="android.widget.CheckBox" enabled="true" '+attributes+'/>';
const identify=n=>n.includes('class="android.widget.CheckBox"')&&n.includes('Li e aceito os Termos');
const ready=n=>n.includes('checkable="true"')&&n.includes('checked="false"')&&n.includes('enabled="true"');

test('offscreen terms checkbox observed in the failed native run needs a bounded swipe, never a tap',()=>{
 const xml=web+terms('checkable="false" checked="false" bounds="[0,0][0,0]"');
 assert.deepEqual(termsControlAction(xml,identify,ready),{kind:'scroll',points:[450,1507,450,504,350]});
});
test('visible genuinely checkable unchecked control may be tapped',()=>{
 const xml=web+terms('checkable="true" checked="false" bounds="[32,700][868,900]"');
 assert.deepEqual(termsControlAction(xml,identify,ready),{kind:'tap',points:[450,800]});
});
test('visible invalid checkbox or absent control must not be tapped or scrolled',()=>{
 assert.equal(termsControlAction(web+terms('checkable="false" checked="false" bounds="[32,700][868,900]"'),identify,ready),null);
 assert.equal(termsControlAction(web,identify,ready),null);
 assert.equal(termsControlAction(terms('checkable="false" checked="false" bounds="[0,0][0,0]"'),identify,ready),null);
});
test('visible but disabled confirmation is not an actionable tap',()=>{
 const btn='<node text="Aceitar e cadastrar meu perfil" enabled="false" bounds="[12,800][600,880]"/>';
 assert.equal(termsControlAction(web+btn,n=>n.includes('Aceitar e cadastrar meu perfil'),n=>n.includes('enabled="true"')),null);
});
