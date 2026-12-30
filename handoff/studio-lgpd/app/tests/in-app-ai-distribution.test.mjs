import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {verifyPackageManifest,readVerifiedPackageRelease,runCatalogGate} from '../packaging/homologacao/catalog-online-launcher.mjs';
import {writeInstalledRelease} from '../packaging/releases/installed-release.mjs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const launcher=fileURLToPath(new URL('../packaging/homologacao/catalog-online-launcher.mjs',import.meta.url));
test('retired online CLI fails before reaching platform, private storage, native proof or credentials',t=>{
 const dir=mkdtempSync(join(tmpdir(),'planeja-retired-online-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const local=join(dir,'never-create');
 const r=spawnSync(process.execPath,[launcher,'--online'],{env:{...process.env,LOCALAPPDATA:local},encoding:'utf8',timeout:5000});
 assert.equal(r.status,1);assert.match(r.stderr,/Configure a IA dentro do PlanejaTech/);assert.equal(existsSync(local),false);assert.doesNotMatch(r.stdout,/chave|autorizar|cofre/i);
 const main=read('packaging/homologacao/catalog-online-launcher.mjs').split('async function main()')[1];assert.doesNotMatch(main,/startLocalApplication|explorer\.exe|modelCatalogAuthorization|planSampleAuthorization/);
});
test('every teacher portable or installer workflow omits old live shortcut and preserves offline proof with release metadata',()=>{
 for(const p of ['.github/workflows/windows-portatil.yml','.github/workflows/windows-homologacao.yml']){
  const workflow=read(p);assert.doesNotMatch(workflow,/Abrir-Catalogo-Online\.cmd/);assert.match(workflow,/Validar-Cofre\.cmd/);
  const identity=workflow.indexOf('node packaging/releases/installed-release.mjs $stage');assert.ok(identity>=0&&identity<workflow.indexOf('node packaging/homologacao/write-manifest.mjs $stage'));
 }
 const old=read('packaging/homologacao/Abrir-Catalogo-Online.cmd');assert.doesNotMatch(old,/node\.exe|--online/);assert.match(old,/Configure a IA dentro do PlanejaTech/);
 const guide=read('packaging/homologacao/LEIA-ME.txt');assert.doesNotMatch(guide,/Abrir-Catalogo-Online\.cmd|catalogo-real\\data/);assert.match(guide,/aceitar os Termos de uso novamente/i);assert.match(guide,/Validar-Cofre\.cmd/);
});
test('manifest and identity reject stale standalone shortcut even with correct hashes and mixed case',t=>{
 const dir=mkdtempSync(join(tmpdir(),'planeja-retired-manifest-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const marker='src/runtime/installed-release.json',source='src/runtime/local-app.mjs',stale='extras/aBRIR-cATALOGO-oNLINE.CMD';
 mkdirSync(join(dir,'src/runtime'),{recursive:true});mkdirSync(join(dir,'extras'));writeFileSync(join(dir,source),'fixture');
 const identity=writeInstalledRelease(dir,{run:'42',source:'4'.repeat(40)});
 const seal=names=>writeFileSync(join(dir,'SHA256SUMS.json'),JSON.stringify(Object.fromEntries(names.map(n=>[n,createHash('sha256').update(readFileSync(join(dir,n))).digest('hex')]))));
 seal([marker,source]);assert.equal(verifyPackageManifest(dir,[source]),true);assert.deepEqual(readVerifiedPackageRelease(dir,[source]),identity);
 writeFileSync(join(dir,stale),'fixture obsolete');seal([marker,source,stale]);assert.equal(verifyPackageManifest(dir,[source]),false);assert.throws(()=>readVerifiedPackageRelease(dir,[source]),/invalid_package_release/);
 rmSync(join(dir,stale));seal([marker,source]);assert.deepEqual(readVerifiedPackageRelease(dir,[source]),identity);
});
test('offline vault proof never starts an app or asks online consent, installed smoke must not autoaccept on same-release restart',async()=>{
 let proved=0;const proof=await runCatalogGate({mode:'proof',prove:()=>{proved++;return {status:'verified',checks:['roundtrip']}},confirm:()=>assert.fail('unexpected consent'),start:()=>assert.fail('unexpected app')});
 assert.equal(proof.status,'verified');assert.equal(proved,1);assert.match(read('packaging/homologacao/Validar-Cofre.cmd'),/--proof/);
 const main=read('packaging/homologacao/catalog-online-launcher.mjs').split('async function main()')[1];assert.match(main,/verifyNativeVault\(base\.dir\)/);
 const smoke=read('packaging/homologacao/installed-smoke.mjs');assert.match(smoke,/ensureTerms\(page,\{forbid:opened/);
});
test('actual portable manifest writer seals only main app plus offline proof and rejects an obsolete bundled shortcut',t=>{
 const dir=mkdtempSync(join(tmpdir(),'planeja-teacher-manifest-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 // Manifest-only fixture; no fake binary is loaded or represented as installed.
 const paths=['runtime/node.exe','src/runtime/local-app.mjs','frontend/dist/index.html','frontend/dist/.vite/manifest.json','packaging/homologacao/catalog-native-proof.mjs','packaging/homologacao/catalog-online-launcher.mjs','Validar-Cofre.cmd','Abrir-PlanejaTech.cmd'];
 for(const f of paths){const p=join(dir,f);mkdirSync(join(p,'..'),{recursive:true});writeFileSync(p,'fixture:'+f)}
 const identity=writeInstalledRelease(dir,{run:'42',source:'4'.repeat(40)});
 const writer=fileURLToPath(new URL('../packaging/homologacao/write-manifest.mjs',import.meta.url));
 const run=()=>spawnSync(process.execPath,[writer,dir],{encoding:'utf8',timeout:10000});
 assert.equal(run().status,0);assert.deepEqual(readVerifiedPackageRelease(dir),identity);
 writeFileSync(join(dir,'Abrir-Catalogo-Online.cmd'),'retired fixture');
 assert.notEqual(run().status,0);assert.throws(()=>readVerifiedPackageRelease(dir),/invalid_package_release/);
 rmSync(join(dir,'Abrir-Catalogo-Online.cmd'));assert.equal(run().status,0);assert.equal(verifyPackageManifest(dir),true);
});
