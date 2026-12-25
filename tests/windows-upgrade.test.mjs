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

test('desktop installer replaces program payload transactionally without overwriting or deleting teacher data',()=>{
 const s=readFileSync(new URL('../packaging/desktop/installer.iss',import.meta.url),'utf8');
 assert.match(s,/function PrepareToInstall\(var NeedsRestart: Boolean\): String;/);
 assert.match(s,/OldApp := ExpandConstant\('\{app\}\\payload\\resources\\app'\)/);
 assert.match(s,/RenameFile\(OldApp, BackupApp\)/);
 assert.match(s,/procedure DeinitializeSetup/);
 assert.match(s,/RenameFile\(BackupApp, OldApp\)/);
 assert.doesNotMatch(s,/\[InstallDelete\]|DelTree\(|DeleteFile\(/);
 assert.doesNotMatch(s,/PlanejaTech-Ensaio-Catalogo-v6|PlanejaTech-Catalogo-v6|\\vault/);
});

test('mixed Vite hashes are rejected; moving the old program tree preserves its contents and accepts clean replacement',async()=>{
 const {mkdtempSync,mkdirSync,writeFileSync,renameSync,rmSync,existsSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {createHash}=await import('node:crypto');
 const {verifyPackageManifest}=await import('../packaging/homologacao/catalog-online-launcher.mjs');
 const root=mkdtempSync(join(tmpdir(),'planeja-test-sealed-upgrade-'));
 const app=join(root,'app'),backup=join(root,'app.previous-1');
 const write=(dir,file,body)=>{mkdirSync(join(dir,'frontend','dist','assets'),{recursive:true});writeFileSync(join(dir,file),body);};
 const old='frontend/dist/assets/index-old.js',fresh='frontend/dist/assets/index-new.js',hash=x=>createHash('sha256').update(x).digest('hex');
 const manifest=(dir,obj)=>writeFileSync(join(dir,'SHA256SUMS.json'),JSON.stringify(obj));
 try{
  write(app,old,'old');manifest(app,{[old]:hash('old')});assert.equal(verifyPackageManifest(app,[]),true);
  write(app,fresh,'new');manifest(app,{[fresh]:hash('new')});assert.equal(verifyPackageManifest(app,[]),false);
  rmSync(join(app,fresh));manifest(app,{[old]:hash('old')});
  renameSync(app,backup);write(app,fresh,'new');manifest(app,{[fresh]:hash('new')});assert.equal(verifyPackageManifest(app,[]),true);assert.equal(verifyPackageManifest(backup,[]),true);assert.ok(existsSync(join(backup,old)));
 }finally{rmSync(root,{recursive:true,force:true})}
});
