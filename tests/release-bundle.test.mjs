import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {prepareRelease,verifyBundle,makeIndex} from '../packaging/releases/prepare.mjs';
const sha='a'.repeat(40), repo='erickcremona/PlanejaTech';
const fileNames={web:'PlanejaTech-Homologacao-Portatil-x64.zip',desktop:'PlanejaTech-Desktop-Homologacao-x64.exe',android:'PlanejaTech-Android-v6.5-Homologacao.apk'};
function fixture(){const root=mkdtempSync(join(tmpdir(),'planeja-bundle-'));const input=join(root,'input'),out=join(root,'out');mkdirSync(input);for(const [s,n] of Object.entries(fileNames)){const p=join(input,s);mkdirSync(p);const b=Buffer.from('fictional compiled '+s);writeFileSync(join(p,n),b);const digest=createHash('sha256').update(b).digest('hex');const put=(f,v)=>writeFileSync(join(p,f),JSON.stringify(v));if(s==='web'){put('manifest.json',{source:sha,portable_zip_sha256:digest,portable_zip_bytes:b.length,product_installer:false,scope:'technical rehearsal only'});put('result.json',{extraction:'passed',bundled_runtime:'passed',journey:'passed',reopen:'passed',extraction_preserves_data:'passed',release:'blocked'})}if(s==='desktop'){put('manifest.json',{source:sha,setup_sha256:digest,setup_bytes:b.length,release:'blocked'});put('result.json',{install:'passed',native_shortcut:'passed',installed_e2e:'passed',reinstall:'passed',uninstall:'passed',same_database:'passed',release:'blocked'})}if(s==='android'){put(n+'.manifest.json',{source:sha,sha256:digest,bytes:b.length,release:'homologation-only',physicalDevice:'not_run'});put('result.json',{status:'passed',platform:'Android emulator',provider:'fixture-only',modelReal:'not_run',production:'blocked',nativeVault:{vaultVerified:true,live:false},scenarios:Array.from({length:13},(_,i)=>({name:'scenario '+i,status:'passed'}))});writeFileSync(join(p,'release-security.txt'),'release manifest, run-as and DevTools endpoint checks passed\n');writeFileSync(join(p,'android-image-security.txt'),'build_type=user\nro.debuggable=0\n');writeFileSync(join(p,'apk-signature.txt'),'Verifies\nVerified using v2 scheme (APK Signature Scheme v2): true\n')}}return {root,input,out,cleanup:()=>rmSync(root,{recursive:true,force:true})}}
function modify(p,f){const x=JSON.parse(readFileSync(p,'utf8'));f(x);writeFileSync(p,JSON.stringify(x))}
test('one source, three verified binaries, and direct index paths',()=>{const f=fixture();try{const r=prepareRelease({input:f.input,out:f.out,source:sha,repository:repo});assert.equal(r.files.length,3);assert.equal(r.source,sha);assert.equal(r.status,'homologation-only');for(const item of r.files){assert.equal(readFileSync(join(f.out,item.file)).toString(),'fictional compiled '+item.interface);assert.equal(item.url,`https://github.com/${repo}/releases/download/homologacao-${sha}/${item.file}`)}const index=makeIndex(r);for(const i of ['web','desktop','android'])assert.match(index[`interfaces/${i}/compilado/README.md`],/https:\/\/github\.com\/erickcremona\/PlanejaTech\/releases\/download\/homologacao-/)}finally{f.cleanup()}});
for(const [name,mutate] of [
 ['filesystem hash mismatch',f=>writeFileSync(join(f.input,'desktop',fileNames.desktop),'tampered')],
 ['wrong source',f=>modify(join(f.input,'web','manifest.json'),x=>x.source='b'.repeat(40))],
 ['missing receipt',f=>rmSync(join(f.input,'web','result.json'))],
 ['desktop failure',f=>modify(join(f.input,'desktop','result.json'),x=>x.reinstall='failed')],
 ['Android scenario failed',f=>modify(join(f.input,'android','result.json'),x=>x.scenarios[0].status='failed')],
 ['Android debug operating system',f=>writeFileSync(join(f.input,'android','android-image-security.txt'),'build_type=userdebug\nro.debuggable=1\n')],
 ['Android build only',f=>rmSync(join(f.input,'android','release-security.txt'))],
 ['Android receipt missing',f=>modify(join(f.input,'android','result.json'),x=>x.scenarios.pop())],
 ['incomplete suite',f=>rmSync(join(f.input,'android',fileNames.android))]
 ])test('promotion refuses '+name,()=>{const f=fixture();try{mutate(f);assert.throws(()=>prepareRelease({input:f.input,out:f.out,source:sha,repository:repo}));assert.throws(()=>readFileSync(join(f.out,'manifest.json')))}finally{f.cleanup()}});

test('verified combined artifact is rechecked before publishing',()=>{const f=fixture();try{const r=prepareRelease({input:f.input,out:f.out,source:sha,repository:repo});assert.deepEqual(verifyBundle(f.out,sha,repo),r);writeFileSync(join(f.out,fileNames.android),'tampered');assert.throws(()=>verifyBundle(f.out,sha,repo))}finally{f.cleanup()}});

test('joint workflow requires Web tests, portable ZIP, Desktop and Android, with a main-only publisher',()=>{const yaml=readFileSync(new URL('../.github/workflows/planeja-compilacoes.yml',import.meta.url),'utf8');for(const n of ['planeja-web.yml','windows-portatil.yml','planeja-desktop.yml','planeja-android.yml'])assert.ok(yaml.includes('uses: ./.github/workflows/'+n));assert.match(yaml,/needs: \[web, web-portatil, desktop, android\]/);assert.match(yaml,/publish:\s+needs: bundle\s+if: .*github\.ref == 'refs\/heads\/main'.*github\.event_name == 'push'/);assert.match(yaml,/branches-ignore: \[compilacoes\]/);assert.doesNotMatch(yaml,/planeja-android-build-only-not-validated/)});
