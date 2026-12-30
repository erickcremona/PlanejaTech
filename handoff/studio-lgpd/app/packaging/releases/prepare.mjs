// Promotion is a pure, fail-closed operation; no GitHub write happens here.
import assert from 'node:assert/strict';
import {readFileSync,lstatSync,mkdirSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {parseApkIdentity,validateIdentity,validateUpgradeReceipt} from '../../android/release-identity.mjs';

export const packages = {
  web:{file:'PlanejaTech-Homologacao-Portatil-x64.zip',manifest:'manifest.json',digest:'portable_zip_sha256',size:'portable_zip_bytes',receipt:['extraction','bundled_runtime','journey','reopen','extraction_preserves_data']},
  desktop:{file:'PlanejaTech-Desktop-Homologacao-x64.exe',manifest:'manifest.json',digest:'setup_sha256',size:'setup_bytes',receipt:['install','native_shortcut','installed_e2e','reinstall','uninstall','same_database']},
  android:{file:'PlanejaTech-Android-v6.5-Homologacao.apk',manifest:'PlanejaTech-Android-v6.5-Homologacao.apk.manifest.json',digest:'sha256',size:'bytes'}
};
export function digest(path){return createHash('sha256').update(readFileSync(path)).digest('hex')}
function file(path){const s=lstatSync(path);assert.ok(s.isFile()&&!s.isSymbolicLink(), 'expected regular file: '+path);return s}
function json(path){file(path);return JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))}
function plain(path){file(path);return readFileSync(path,'utf8').trim()}
export function validateCoordinates(source,repository){assert.match(source,/^[a-f0-9]{40}$/);assert.match(repository,/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)}
function validatePackage(dir,kind,source,repository){
  const spec=packages[kind],path=join(dir,spec.file),st=file(path),manifest=json(join(dir,spec.manifest)),receipt=json(join(dir,'result.json'));
  assert.equal(manifest.source,source,kind+' source mismatch');assert.match(manifest.version,/^6\.5\.[1-9][0-9]+$/);
  const upgrade=json(join(dir,'upgrade-result.json'));let identityFields={};
  const sha256=digest(path);assert.equal(sha256,manifest[spec.digest],kind+' hash mismatch');assert.equal(st.size,manifest[spec.size],kind+' size mismatch');assert.ok(st.size>0);
  if(kind==='android'){
    assert.equal(manifest.release,'homologation-only');assert.equal(manifest.physicalDevice,'not_run');
    assert.equal(receipt.status,'passed');assert.equal(receipt.platform,'Android emulator');assert.equal(receipt.provider,'fixture-only');assert.equal(receipt.modelReal,'not_run');assert.equal(receipt.production,'blocked');assert.equal(receipt.nativeVault?.vaultVerified,true);assert.equal(receipt.nativeVault?.live,false);assert.equal(receipt.massUpgrade?.status,'passed');for(const key of ['plansPreserved','studentsPreserved','preferencesPreserved','creativePreserved'])assert.equal(receipt.massUpgrade[key],true);assert.ok(receipt.massUpgrade.version>receipt.massUpgrade.previousVersion);assert.equal(receipt.massUpgrade.termsReaccepted,true,'Android mass update did not attest new Terms acceptance');assert.equal(receipt.massUpgrade.sameVersionReopened,true,'Android mass update did not attest same-version reopen');
    assert.ok(Array.isArray(receipt.scenarios)&&receipt.scenarios.length>=15);
    assert.ok(receipt.scenarios.some(x=>x.name==='estudio criativo offline, revisão e impressão'&&x.status==='passed'));
    assert.ok(receipt.scenarios.some(x=>x.name==='portfólio infantil e comunicado revisável'&&x.status==='passed'));
    assert.equal(new Set(receipt.scenarios.map(x=>x.name)).size,receipt.scenarios.length);
    assert.ok(receipt.scenarios.every(x=>typeof x.name==='string'&&x.name&&x.status==='passed'));
    assert.equal(plain(join(dir,'release-security.txt')),'release manifest, run-as and DevTools endpoint checks passed');
    assert.equal(plain(join(dir,'android-image-security.txt')).replaceAll('\r',''),'build_type=user\nro.debuggable=0');
    assert.ok(['permanent','fixture'].includes(manifest.signingMode));
    const androidIdentity=parseApkIdentity(plain(join(dir,'release-badging.txt')),plain(join(dir,'apk-signature.txt')));
    assert.deepEqual(androidIdentity,manifest.androidIdentity);
    assert.equal(manifest.version,'6.5.'+androidIdentity.versionCode);assert.equal(receipt.massUpgrade.version,androidIdentity.versionCode);
    validateIdentity(androidIdentity,{permanent:manifest.signingMode==='permanent'});
    validateUpgradeReceipt(upgrade,androidIdentity,{permanent:manifest.signingMode==='permanent'});
    assert.equal(upgrade.termsReaccepted,true,'Android native update did not attest new Terms acceptance');assert.equal(upgrade.sameVersionReopened,true,'Android native update did not attest same-version reopen');
    assert.match(upgrade.baselineSource,/^[a-f0-9]{40}$/);
    identityFields={androidIdentity,signingMode:manifest.signingMode,upgradeMode:upgrade.mode};
  }else {
    assert.equal(upgrade.terms_reaccepted,true,kind+' update did not attest new Terms acceptance');assert.equal(upgrade.same_version_reopened,true,kind+' update did not attest same-version reopen');
    assert.equal(upgrade.status,'passed');assert.equal(upgrade.kind,kind);assert.equal(upgrade.source,source);assert.match(upgrade.baselineSource,/^[a-f0-9]{40}$/);
    for(const key of ['without_uninstall','profile_preserved','plan_preserved','preferences_preserved'])assert.equal(upgrade[key],true,kind+' '+key);
    assert.equal(receipt.release,'blocked');for(const field of spec.receipt)assert.equal(receipt[field],'passed',kind+' '+field);
    if(kind==='web'){assert.equal(manifest.scope,'technical rehearsal only');assert.equal(manifest.product_installer,false)}else assert.equal(manifest.release,'blocked');
  }
  return {interface:kind,file:spec.file,sha256,bytes:st.size,version:manifest.version,termsReaccepted:true,sameVersionReopened:true,upgradeBaseline:upgrade.baselineSource,...identityFields,url:`https://github.com/${repository}/releases/download/homologacao-${source}/${spec.file}`};
}
export function prepareRelease({input,out,source,repository}){
  validateCoordinates(source,repository);assert.ok(!existsSync(out),'output must be new');
  // Validate ALL inputs before writing any release output.
  const files=Object.keys(packages).map(i=>validatePackage(join(input,i),i,source,repository));
  assert.equal(new Set(files.map(x=>x.version)).size,1,'interfaces have divergent versions');
  const result={schema:1,version:files[0].version,status:'homologation-only',source,repository,tag:'homologacao-'+source,files,physicalDevice:'not_run',realAI:'not_run',production:'blocked'};
  mkdirSync(out,{recursive:true});
  for(const x of files)copyFileSync(join(input,x.interface,x.file),join(out,x.file));
  writeFileSync(join(out,'manifest.json'),JSON.stringify(result,null,2)+'\n');
  writeFileSync(join(out,'SHA256SUMS.txt'),files.map(x=>x.sha256+'  '+x.file).join('\n')+'\n');
  writeFileSync(join(out,'release-notes.md'),notes(result));
  return result;
}
export function verifyBundle(out,source,repository){
  validateCoordinates(source,repository);const r=json(join(out,'manifest.json'));
  assert.equal(r.schema,1);assert.equal(r.status,'homologation-only');assert.equal(r.source,source);assert.equal(r.repository,repository);assert.equal(r.tag,'homologacao-'+source);assert.equal(r.production,'blocked');assert.equal(r.physicalDevice,'not_run');assert.equal(r.realAI,'not_run');assert.equal(r.files.length,3);assert.match(r.version,/^6\.5\.[1-9][0-9]+$/);
  const android=r.files.find(x=>x.interface==='android');assert.ok(android);assert.ok(['fixture','permanent'].includes(android.signingMode));validateIdentity(android.androidIdentity,{permanent:android.signingMode==='permanent'});assert.equal(android.version,'6.5.'+android.androidIdentity.versionCode);
  assert.deepEqual(r.files.map(x=>x.interface),Object.keys(packages));
  for(const x of r.files){assert.equal(x.termsReaccepted,true,'versioned update evidence missing');assert.equal(x.sameVersionReopened,true,'same-version reopen evidence missing');assert.equal(x.version,r.version);assert.match(x.upgradeBaseline,/^[a-f0-9]{40}$/);assert.equal(x.file,packages[x.interface].file);assert.equal(x.url,`https://github.com/${repository}/releases/download/${r.tag}/${x.file}`);assert.equal(file(join(out,x.file)).size,x.bytes);assert.equal(digest(join(out,x.file)),x.sha256)}
  assert.equal(plain(join(out,'SHA256SUMS.txt')).replaceAll('\r',''),r.files.map(x=>x.sha256+'  '+x.file).join('\n'));
  return r;
}
const label={web:'Web — portátil para Windows x64',desktop:'Desktop — instalador Windows x64',android:'Android — APK arm64/x86_64'};
const instructions={web:'Feche o programa antigo, extraia o ZIP inteiro em uma pasta nova e abra Abrir-PlanejaTech.cmd. A pasta privada de dados é preservada.',desktop:'Feche o programa, execute o novo instalador de homologação sobre a instalação anterior, sem desinstalar. Não desative as proteções do Windows.',android:'Baixe o APK diretamente no celular. A identidade PlanejaTech Atualizável mantém a instalação antiga separada; dados do legado não migram automaticamente. A partir da primeira instalação atualizável, aceite Atualizar sem desinstalar. Não desative o Play Protect.'};
export function notes(r){return [
  'PlanejaTech — pré-versão pública de homologação, não é liberação de produção.',
  'Versão '+r.version+' · origem única: `'+r.source+'`.',
  'As três interfaces passaram nas validações do mesmo CI. Use SOMENTE dados fictícios. Windows cliente, dispositivo físico Android, pareceres formais e consulta real de IA permanecem separados.',
  ...r.files.map(x=>'- **'+label[x.interface]+'**: '+x.file+' — '+instructions[x.interface]),
  'As assinaturas são de homologação, não comerciais. Não envie credenciais ou dados de alunos em ensaios. Confira SHA256SUMS.txt antes da instalação.'
].join('\n\n')+'\n'}
export function makeIndex(r){
  const root='https://github.com/'+r.repository+'/releases/tag/'+r.tag;
  const h='# PlanejaTech: índice automático de homologação\n\nVersão '+r.version+' · origem validada: `'+r.source+'`\n\n[Pré-versão e checksums]('+root+')\n\n';
  const entries={'README.md':h+r.files.map(x=>'- ['+label[x.interface]+']('+x.url+')').join('\n')+'\n\n'+notes(r),'manifest.json':JSON.stringify(r,null,2)+'\n'};
  for(const x of r.files)entries['interfaces/'+x.interface+'/compilado/README.md']='# '+label[x.interface]+' — compilado\n\n[Baixar '+x.file+']('+x.url+')\n\n'+instructions[x.interface]+'\n\nOrigem: `'+r.source+'` · SHA-256: `'+x.sha256+'` · '+x.bytes+' bytes.\n\n[Pré-versão e checksums]('+root+')\n\nSomente homologação fictícia, não é produção.\n';
  return entries;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const [, ,input,out,source,repository]=process.argv;prepareRelease({input,out,source,repository})}
