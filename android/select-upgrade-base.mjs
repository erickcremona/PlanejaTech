import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {readCatalog,downloadPrevious,previousAsset} from '../packaging/releases/previous.mjs';
import {identity,parseApkIdentity,assertUpgrade} from './release-identity.mjs';

const root=resolve(process.argv[2]),out=join(root,'planeja-android-evidence');
const manifest=JSON.parse(readFileSync(join(out,'PlanejaTech-Android-v6.5-Homologacao.apk.manifest.json'),'utf8'));
const permanent=manifest.signingMode==='permanent';
let path=join(root,'planeja-baseline.apk'),mode=permanent?'bootstrap':'pr-fixture';
let baselineSource=manifest.source;
if(permanent){
 const catalog=await readCatalog(),prior=previousAsset(catalog,'android');
 if(prior.androidIdentity&&catalog.source!==manifest.source){
  assertUpgrade(prior.androidIdentity,manifest.androidIdentity,{permanent:true});
  const record=await downloadPrevious('android',join(root,'previous-android'),catalog);
  path=record.path;mode='published';baselineSource=record.source;
 }else if(!prior.androidIdentity){
  // Single known legacy lineage; never silently reset the new identity.
  assert.equal(catalog.source,'bda70d1d366840afa1ec3667464983d164637cfe','unexpected legacy catalog');
 }else{
  assert.equal(prior.androidIdentity.certificateSha256,identity.certificateSha256);
  assert.equal(catalog.source,manifest.source);
  mode='bootstrap'; // rerun of the immutable already published source
 }
}
const tools=join(process.env.ANDROID_HOME,'build-tools','35.0.0');
const before=parseApkIdentity(execFileSync(join(tools,'aapt'),['dump','badging',path],{encoding:'utf8'}),execFileSync(join(tools,'apksigner'),['verify','--verbose','--print-certs',path],{encoding:'utf8'}));
assertUpgrade(before,manifest.androidIdentity,{permanent});
writeFileSync(join(out,'upgrade-base.json'),JSON.stringify({path,mode,before,baselineSource},null,2));
