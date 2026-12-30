import {decodeReleaseMetadata} from '../../src/runtime/application-release-metadata.mjs';
import {win32,resolve,dirname,join,relative} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {lstatSync,readFileSync,readdirSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import {prepareCatalogOnlineBase,catalogOnlineFolderName,describeLaunchFailure} from './private-storage.mjs';
import {verifyNativeVault,verifyLiveCatalogEnvironment} from './catalog-native-proof.mjs';
const required=['runtime/node.exe','src/runtime/local-app.mjs','frontend/dist/index.html','frontend/dist/.vite/manifest.json','packaging/homologacao/catalog-native-proof.mjs','packaging/homologacao/catalog-online-launcher.mjs','Validar-Cofre.cmd','Abrir-PlanejaTech.cmd'];
const hash=buf=>createHash('sha256').update(buf).digest('hex');
const metadataPath='src/runtime/installed-release.json';
const retiredShortcut='abrir-catalogo-online.cmd';
function scanPackage(root,requiredPaths,captureRelease=false){
 try{
  root=resolve(root);const canonical=realpathSync(root);if(canonical.toLowerCase()!==root.toLowerCase())return null;
  const manifestPath=join(root,'SHA256SUMS.json'),manifestStat=lstatSync(manifestPath);if(!manifestStat.isFile()||manifestStat.isSymbolicLink()||manifestStat.size>262144)return null;
  const manifest=JSON.parse(readFileSync(manifestPath,'utf8'));if(!manifest||typeof manifest!=='object'||Array.isArray(manifest))return null;
  const names=Object.keys(manifest);if(names.length<1||names.length>300||requiredPaths.some(p=>!Object.hasOwn(manifest,p)))return null;
  for(const name of names)if(!/^[a-zA-Z0-9_./-]+$/.test(name)||name.split('/').some(p=>!p||p==='.'||p==='..')||name==='SHA256SUMS.json'||name.split('/').at(-1).toLowerCase()===retiredShortcut||!(/^[a-f0-9]{64}$/.test(manifest[name])))return null;
  let count=0,releaseSnapshot=null;function walk(dir){for(const item of readdirSync(dir,{withFileTypes:true})){
   const p=join(dir,item.name),rel=relative(root,p).split('\\').join('/');if(item.isSymbolicLink())throw Error('invalid_package');if(item.isDirectory()){walk(p);continue}if(!item.isFile())throw Error('invalid_package');if(rel==='SHA256SUMS.json')continue;
   const stat=lstatSync(p);if(!Object.hasOwn(manifest,rel)||stat.nlink!==1||stat.size>120*1024*1024||captureRelease&&rel===metadataPath&&stat.size>1024)throw Error('invalid_package');
   const bytes=readFileSync(p);if(hash(bytes)!==manifest[rel])throw Error('invalid_package');
   if(captureRelease&&rel===metadataPath)releaseSnapshot={bytes,sha256:manifest[rel]};count++;
  }}walk(root);return count===names.length?{releaseSnapshot}:null;
 }catch{return null}
}
export function verifyPackageManifest(root,requiredPaths=required){return scanPackage(root,requiredPaths)!==null;}
// The identity is decoded from the exact verified bytes captured during the
// existing package scan; there is no second metadata file read. An unsigned
// local manifest proves consistency, not authenticity against a replacement
// of the whole package. Actual release provenance remains a separate gate.
export function readVerifiedPackageRelease(root,requiredPaths=required,{expectedVersionName}={}){
 const scan=scanPackage(root,[...new Set([...requiredPaths,metadataPath])],true);
 if(!scan?.releaseSnapshot)throw Error('invalid_package_release');
 const {bytes,sha256}=scan.releaseSnapshot;
 let identity;try{identity=decodeReleaseMetadata(bytes,{expectedKind:'packaged',expectedSha256:sha256});}catch{throw Error('invalid_package_release')}
 if(expectedVersionName!==undefined&&identity.versionName!==expectedVersionName)throw Error('release_identity_mismatch');
 return identity;
}

export function catalogOnlineDirectory(base){
 if(typeof base!=='string'||!/^[A-Za-z]:\\[^\\]/.test(base)||base.includes('\0')||base.slice(2).includes(':')||win32.normalize(base)!==base||win32.basename(base)!==catalogOnlineFolderName)throw Error('local_application_directory_unavailable');
 return win32.join(base,'catalogo-real','data');
}
// Historical pure contract retained for existing frozen tests. The packaged
// command below exposes proof only, never the retired online branch.
export async function runCatalogGate({mode,prove,confirm,confirmSample,start}){
 if(!['proof','online'].includes(mode))throw Error('invalid_mode');
 const proof=await prove();if(proof?.status!=='verified')return {status:'blocked',proof};
 if(mode==='proof')return {status:'verified',proof};
 if(await confirm()!==true)return {status:'cancelled',proof};
 const sampleAuthorized=typeof confirmSample==='function'&&await confirmSample()===true;
 return {status:'opened',proof,app:await start({sampleAuthorized})};
}
export function formatVaultProofFailure(proof){
 const stages=new Set(['environment','prepare','executable','utility_import','assembly_load','input_decode','dpapi_operation','output_encode','subprocess','invalid_output','roundtrip','persistence']);
 const allowedChecks=new Set(['persisted_ciphertext','reopen','provider_binding','rotation','removal','no_plaintext','cleanup']);
 const stage=stages.has(proof?.stage)?proof.stage:'indeterminada';const checks=Array.isArray(proof?.checks)?proof.checks.filter(x=>allowedChecks.has(x)):[];
 return 'PROVA LOCAL DO COFRE: BLOQUEADO | etapa='+stage+' | verificacoes='+ (checks.join(',')||'nenhuma')+'. Nenhuma chave real foi solicitada.';
}
async function ask(question){const rl=createInterface({input:process.stdin,output:process.stdout});try{return /^s$/i.test((await rl.question(question)).trim())}finally{rl.close()}}
async function main(){
 if(process.argv[2]==='--online'){console.error('Configure a IA dentro do PlanejaTech, apos aceitar os Termos de uso e cadastrar seu perfil. Este atalho isolado foi retirado.');process.exitCode=1;return}
 if(process.argv[2]!=='--proof'||process.argv.length!==3||process.platform!=='win32'||!verifyLiveCatalogEnvironment()){console.error('BLOQUEADO. Requer Windows e ambiente Node/TLS seguro. Nao desative protecoes.');process.exitCode=1;return}
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');try{readVerifiedPackageRelease(root)}catch{console.error(describeLaunchFailure('package'));process.exitCode=1;return}
 console.log('PlanejaTech - prova local do cofre - nenhum dado real, nenhuma chamada de IA.');
 const base=await prepareCatalogOnlineBase(process.env.LOCALAPPDATA,()=>ask('Criar pasta privada separada para esta prova offline? [S/N] '));
 if(base.status==='cancelled'){console.log('Cancelado. Nenhum dado anterior alterado.');return}
 console.log('Conferindo protecao DPAPI, ACL, banco reaberto, troca e remocao de chaves ficticias. Aguarde...');
 const result=await runCatalogGate({mode:'proof',prove:()=>verifyNativeVault(base.dir)});
 if(result.status==='blocked'){console.error(formatVaultProofFailure(result.proof));process.exitCode=1;return}
 console.log('PROVA LOCAL DO COFRE: PASSOU. Testes: '+result.proof.checks.join(', '));
 console.log('Nenhuma rede consultada. A prova nao substitui revisao de seguranca independente.');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(()=>{console.error('BLOQUEADO. A verificacao nao foi concluida. Nenhuma credencial foi exibida.');process.exitCode=1});
