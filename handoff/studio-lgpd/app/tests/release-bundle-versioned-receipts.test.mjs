import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {prepareRelease,verifyBundle,makeIndex} from '../packaging/releases/prepare.mjs';
const version='6.5.100002', cert='773be03d4e351326b2ac3b5c6a887c43705fc7978ac486838e783798fc7f1256', androidIdentity={packageName:'br.com.planejatech.homologacao.atualizavel',versionCode:100002,certificateSha256:cert};
const sha='a'.repeat(40), repo='erickcremona/PlanejaTech';
const fileNames={web:'PlanejaTech-Homologacao-Portatil-x64.zip',desktop:'PlanejaTech-Desktop-Homologacao-x64.exe',android:'PlanejaTech-Android-v6.5-Homologacao.apk'};
function fixture(){const root=mkdtempSync(join(tmpdir(),'planeja-bundle-'));const input=join(root,'input'),out=join(root,'out');mkdirSync(input);for(const [s,n] of Object.entries(fileNames)){const p=join(input,s);mkdirSync(p);const b=Buffer.from('fictional compiled '+s);writeFileSync(join(p,n),b);const digest=createHash('sha256').update(b).digest('hex');const put=(f,v)=>writeFileSync(join(p,f),JSON.stringify(v));if(s==='web'){put('manifest.json',{source:sha,version,portable_zip_sha256:digest,portable_zip_bytes:b.length,product_installer:false,scope:'technical rehearsal only'});put('result.json',{extraction:'passed',bundled_runtime:'passed',journey:'passed',reopen:'passed',extraction_preserves_data:'passed',release:'blocked'})}if(s==='desktop'){put('manifest.json',{source:sha,version,setup_sha256:digest,setup_bytes:b.length,release:'blocked'});put('result.json',{install:'passed',native_shortcut:'passed',installed_e2e:'passed',reinstall:'passed',uninstall:'passed',same_database:'passed',release:'blocked'})}if(s==='android'){put(n+'.manifest.json',{source:sha,version,signingMode:'permanent',androidIdentity,sha256:digest,bytes:b.length,release:'homologation-only',physicalDevice:'not_run'});put('result.json',{status:'passed',platform:'Android emulator',provider:'fixture-only',modelReal:'not_run',production:'blocked',nativeVault:{vaultVerified:true,live:false},massUpgrade:{status:'passed',version:100002,previousVersion:66,plansPreserved:true,studentsPreserved:true,preferencesPreserved:true,creativePreserved:true,termsReaccepted:true,sameVersionReopened:true},scenarios:Array.from({length:15},(_,i)=>({name:i===13?'estudio criativo offline, revisão e impressão':i===14?'portfólio infantil e comunicado revisável':'scenario '+i,status:'passed'}))});writeFileSync(join(p,'release-security.txt'),'release manifest, run-as and DevTools endpoint checks passed\n');writeFileSync(join(p,'android-image-security.txt'),'build_type=user\nro.debuggable=0\n');writeFileSync(join(p,'apk-signature.txt'),'Verifies\nVerified using v2 scheme (APK Signature Scheme v2): true\nNumber of signers: 1\nSigner #1 certificate SHA-256 digest: '+cert+'\n');writeFileSync(join(p,'release-badging.txt'),"package: name='"+androidIdentity.packageName+"' versionCode='100002' versionName='"+version+"'\n");put('upgrade-result.json',{status:'passed',mode:'bootstrap',baselineSource:sha,before:{...androidIdentity,versionCode:100001},after:androidIdentity,installedWithoutUninstall:true,firstInstallTimePreserved:true,profilePreserved:true,versionVisible:true,termsReaccepted:true,sameVersionReopened:true})}else put('upgrade-result.json',{status:'passed',kind:s,source:sha,baselineSource:'b'.repeat(40),without_uninstall:true,profile_preserved:true,plan_preserved:true,preferences_preserved:true,terms_reaccepted:true,same_version_reopened:true})}return {root,input,out,cleanup:()=>rmSync(root,{recursive:true,force:true})}}
function modify(p,f){const x=JSON.parse(readFileSync(p,'utf8'));f(x);writeFileSync(p,JSON.stringify(x))}
test('versioned receipts: one source, three verified binaries, and direct index paths',()=>{const f=fixture();try{const r=prepareRelease({input:f.input,out:f.out,source:sha,repository:repo});assert.equal(r.files.length,3);assert.equal(r.source,sha);assert.equal(r.status,'homologation-only');for(const item of r.files){assert.equal(readFileSync(join(f.out,item.file)).toString(),'fictional compiled '+item.interface);assert.equal(item.url,`https://github.com/${repo}/releases/download/homologacao-${sha}/${item.file}`)}const index=makeIndex(r);for(const i of ['web','desktop','android'])assert.match(index[`interfaces/${i}/compilado/README.md`],/https:\/\/github\.com\/erickcremona\/PlanejaTech\/releases\/download\/homologacao-/)}finally{f.cleanup()}});
for(const [name,mutate] of [
 ['filesystem hash mismatch',f=>writeFileSync(join(f.input,'desktop',fileNames.desktop),'tampered')],
 ['wrong source',f=>modify(join(f.input,'web','manifest.json'),x=>x.source='b'.repeat(40))],
 ['missing receipt',f=>rmSync(join(f.input,'web','result.json'))],
 ['desktop failure',f=>modify(join(f.input,'desktop','result.json'),x=>x.reinstall='failed')],
 ['Android scenario failed',f=>modify(join(f.input,'android','result.json'),x=>x.scenarios[0].status='failed')],
 ['Android debug operating system',f=>writeFileSync(join(f.input,'android','android-image-security.txt'),'build_type=userdebug\nro.debuggable=1\n')],
 ['Android build only',f=>rmSync(join(f.input,'android','release-security.txt'))],
 ['Android receipt missing',f=>modify(join(f.input,'android','result.json'),x=>x.scenarios.pop())],
 ['Android previous signer differs',f=>modify(join(f.input,'android','upgrade-result.json'),x=>x.before.certificateSha256='b'.repeat(64))],
 ['Android missing update proof',f=>rmSync(join(f.input,'android','upgrade-result.json'))],
 ['Desktop update loses plan',f=>modify(join(f.input,'desktop','upgrade-result.json'),x=>x.plan_preserved=false)],
 ['Web update loses preferences',f=>modify(join(f.input,'web','upgrade-result.json'),x=>x.preferences_preserved=false)],
 ['version mismatch',f=>modify(join(f.input,'web','manifest.json'),x=>x.version='6.5.100003')],
 ['incomplete suite',f=>rmSync(join(f.input,'android',fileNames.android))]
 ])test('versioned receipts: promotion refuses '+name,()=>{const f=fixture();try{mutate(f);assert.throws(()=>prepareRelease({input:f.input,out:f.out,source:sha,repository:repo}));assert.throws(()=>readFileSync(join(f.out,'manifest.json')))}finally{f.cleanup()}});

test('versioned receipts: verified combined artifact is rechecked before publishing',()=>{const f=fixture();try{const r=prepareRelease({input:f.input,out:f.out,source:sha,repository:repo});assert.deepEqual(verifyBundle(f.out,sha,repo),r);writeFileSync(join(f.out,fileNames.android),'tampered');assert.throws(()=>verifyBundle(f.out,sha,repo))}finally{f.cleanup()}});

for(const [name,mutate] of [
 ['web missing reaccept',f=>modify(join(f.input,'web','upgrade-result.json'),x=>delete x.terms_reaccepted)],
 ['desktop false reaccept',f=>modify(join(f.input,'desktop','upgrade-result.json'),x=>x.terms_reaccepted=false)],
 ['Android native missing reaccept',f=>modify(join(f.input,'android','upgrade-result.json'),x=>delete x.termsReaccepted)],
 ['Android mass fixture missing reaccept',f=>modify(join(f.input,'android','result.json'),x=>delete x.massUpgrade.termsReaccepted)]
])test('versioned receipts: refuses '+name,()=>{const f=fixture();try{mutate(f);assert.throws(()=>prepareRelease({input:f.input,out:f.out,source:sha,repository:repo}));assert.throws(()=>readFileSync(join(f.out,'manifest.json')))}finally{f.cleanup()}});
test('versioned receipts: final bundle retains and rechecks observed reacceptance evidence',()=>{const f=fixture();try{const r=prepareRelease({input:f.input,out:f.out,source:sha,repository:repo});assert.ok(r.files.every(x=>x.termsReaccepted===true));modify(join(f.out,'manifest.json'),x=>delete x.files[0].termsReaccepted);assert.throws(()=>verifyBundle(f.out,sha,repo))}finally{f.cleanup()}});

for(const [name,mutate] of [
 ['web missing restart',f=>modify(join(f.input,'web','upgrade-result.json'),x=>delete x.same_version_reopened)],
 ['desktop unexpected renewed gate',f=>modify(join(f.input,'desktop','upgrade-result.json'),x=>x.same_version_reopened=false)],
 ['Android native restart missing',f=>modify(join(f.input,'android','upgrade-result.json'),x=>delete x.sameVersionReopened)],
 ['Android mass restart missing',f=>modify(join(f.input,'android','result.json'),x=>delete x.massUpgrade.sameVersionReopened)]
])test('same-version reopen: refuses '+name,()=>{const f=fixture();try{mutate(f);assert.throws(()=>prepareRelease({input:f.input,out:f.out,source:sha,repository:repo}));assert.throws(()=>readFileSync(join(f.out,'manifest.json')))}finally{f.cleanup()}});
test('same-version reopening evidence retained and rechecked before publication',()=>{const f=fixture();try{const r=prepareRelease({input:f.input,out:f.out,source:sha,repository:repo});assert.ok(r.files.every(x=>x.sameVersionReopened===true));modify(join(f.out,'manifest.json'),x=>delete x.files[0].sameVersionReopened);assert.throws(()=>verifyBundle(f.out,sha,repo))}finally{f.cleanup()}});
