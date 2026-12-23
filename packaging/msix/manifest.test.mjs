import assert from 'node:assert/strict';
import test from 'node:test';
import {manifest, rehearsalIdentity} from './manifest.mjs';
test('manifest identifies only the technical rehearsal, with a desktop executable and no external resources',()=>{
 const result=manifest(rehearsalIdentity);
 assert.match(result,/Name="PlanejaTech\.Homologacao"/);
 assert.match(result,/Publisher="CN=PlanejaTech MSIX CI Test"/);
 assert.match(result,/ProcessorArchitecture="x64"/);
 assert.match(result,/MinVersion="10\.0\.19041\.0"/);
 assert.match(result,/Executable="PlanejaTechLauncher\.exe"/);
 assert.match(result,/runFullTrust/);
 assert.doesNotMatch(result,/unvirtualizedResources|internetClient|startupTask/i);
});
test('requires exact identity and rejects injected attributes or unsupported version',()=>{
 for(const v of [{name:'bad name'},{name:'x" /><Extension>'},{publisher:''},{publisher:'CN=Bad\u0000'},{version:'1.0.0'},{version:'1.0.0.65536'},{version:'1.0.0.1'}])
  assert.throws(()=>manifest({...rehearsalIdentity,...v}),/invalid_identity/);
 assert.match(manifest({...rehearsalIdentity,publisher:'CN=Demo & Co',publisherDisplayName:'Demo & Co'}),/CN=Demo &amp; Co/);
});

test('the alternate QA entry is permitted exclusively in the fictitious rehearsal',()=>{
 assert.doesNotMatch(manifest(rehearsalIdentity),/PlanejaTechQaLauncher/);
 assert.match(manifest(rehearsalIdentity,{rehearsal:true}),/Id="Qa" Executable="PlanejaTechQaLauncher.exe"/);
 assert.throws(()=>manifest({...rehearsalIdentity,name:'Other.Product'},{rehearsal:true}),/invalid_identity/);
});
