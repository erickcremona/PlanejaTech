import {win32,resolve,dirname,join,relative} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {lstatSync,readFileSync,readdirSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {prepareCatalogOnlineBase,catalogOnlineFolderName,describeLaunchFailure} from './private-storage.mjs';
import {verifyNativeVault,verifyLiveCatalogEnvironment} from './catalog-native-proof.mjs';
const required=['runtime/node.exe','src/runtime/local-app.mjs','frontend/dist/index.html','frontend/dist/.vite/manifest.json','packaging/homologacao/catalog-native-proof.mjs','packaging/homologacao/catalog-online-launcher.mjs','Validar-Cofre.cmd','Abrir-Catalogo-Online.cmd'];
const hash=buf=>createHash('sha256').update(buf).digest('hex');
export function verifyPackageManifest(root,requiredPaths=required){
 try{
  root=resolve(root);const canonical=realpathSync(root);if(canonical.toLowerCase()!==root.toLowerCase())return false;
  const manifestPath=join(root,'SHA256SUMS.json'),manifestStat=lstatSync(manifestPath);if(!manifestStat.isFile()||manifestStat.isSymbolicLink()||manifestStat.size>262144)return false;
  const manifest=JSON.parse(readFileSync(manifestPath,'utf8'));if(!manifest||typeof manifest!=='object'||Array.isArray(manifest))return false;
  const names=Object.keys(manifest);if(names.length<1||names.length>300||requiredPaths.some(p=>!Object.hasOwn(manifest,p)))return false;
  for(const name of names)if(!/^[a-zA-Z0-9_./-]+$/.test(name)||name.split('/').some(p=>!p||p==='.'||p==='..')||name==='SHA256SUMS.json'||!(/^[a-f0-9]{64}$/.test(manifest[name])))return false;
  let count=0;function walk(dir){for(const item of readdirSync(dir,{withFileTypes:true})){
   const p=join(dir,item.name),rel=relative(root,p).split('\\').join('/');if(item.isSymbolicLink())throw Error('invalid_package');if(item.isDirectory()){walk(p);continue}if(!item.isFile())throw Error('invalid_package');if(rel==='SHA256SUMS.json')continue;
   const stat=lstatSync(p);if(!Object.hasOwn(manifest,rel)||stat.nlink!==1||stat.size>120*1024*1024||hash(readFileSync(p))!==manifest[rel])throw Error('invalid_package');count++;
  }}walk(root);return count===names.length;
 }catch{return false}
}
export function catalogOnlineDirectory(base){
 if(typeof base!=='string'||!/^[A-Za-z]:\\[^\\]/.test(base)||base.includes('\0')||base.slice(2).includes(':')||win32.normalize(base)!==base||win32.basename(base)!==catalogOnlineFolderName)throw Error('local_application_directory_unavailable');
 return win32.join(base,'catalogo-real','data');
}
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
 const mode=process.argv[2]==='--proof'?'proof':process.argv[2]==='--online'?'online':null;
 if(!mode||process.argv.length!==3||process.platform!=='win32'||!verifyLiveCatalogEnvironment()){console.error('BLOQUEADO. Requer Windows e ambiente Node/TLS seguro. Nao desative protecoes.');process.exitCode=1;return}
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');if(!verifyPackageManifest(root)){console.error(describeLaunchFailure('package'));process.exitCode=1;return}
 console.log('PlanejaTech - prova local do cofre - nenhum dado real, nenhuma chamada de IA.');
 const base=await prepareCatalogOnlineBase(process.env.LOCALAPPDATA,()=>ask('Criar pasta privada separada para este ensaio? [S/N] '));
 if(base.status==='cancelled'){console.log('Cancelado. Nenhum dado anterior alterado.');return}
 console.log('Conferindo protecao DPAPI, ACL, banco reaberto, troca e remocao de chaves ficticias. Aguarde...');
 let consent=false,sampleConsent=false;
 const result=await runCatalogGate({mode,prove:()=>verifyNativeVault(base.dir),confirm:async()=>{console.log('PROVA LOCAL DO COFRE: PASSOU (sentinelas ficticias).');console.log('Voce pode autorizar a conexao oficial com ChatGPT e consultar modelos da sua conta, ou usar chave dedicada do provedor. Nenhum cadastro ou dado docente. A geracao de um exemplo neutro exige outra autorizacao.');consent=await ask('Autorizar nesta sessao conexao e consulta de modelos, sem geracao? [S/N] ');return consent},confirmSample:async()=>{console.log('Opcional: uma unica tentativa de exemplo pedagogico neutro pelo plano ChatGPT. Confirme os creditos adicionais na conta antes de gerar. Nunca usa chave paga automaticamente.');sampleConsent=await ask('Habilitar uma tentativa de teste pelo plano ChatGPT nesta sessao? [S/N] ');return sampleConsent},start:async({sampleAuthorized})=>{const {startLocalApplication}=await import('../../src/runtime/local-app.mjs');return startLocalApplication({dataDirectory:catalogOnlineDirectory(base.dir),catalogOnly:true,requireAssets:true,modelCatalogAuthorization:()=>consent&&verifyLiveCatalogEnvironment(),planSampleAuthorization:()=>consent&&sampleAuthorized&&sampleConsent&&verifyLiveCatalogEnvironment()})}});
 if(result.status==='blocked'){console.error(formatVaultProofFailure(result.proof));process.exitCode=1;return}
 if(result.status==='verified'){console.log('PROVA LOCAL DO COFRE: PASSOU. Testes: '+result.proof.checks.join(', '));console.log('Nenhuma rede consultada. A prova nao substitui revisao de seguranca independente.');return}
 if(result.status==='cancelled'){console.log('Consulta cancelada. Nenhum modelo externo consultado.');return}
 const app=result.app;
 try{const exe=win32.join(process.env.SystemRoot||'C:\\Windows','explorer.exe');const child=spawn(exe,[app.launchUrl],{shell:false,stdio:'ignore',windowsHide:true});await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject)});child.unref()}catch{await app.close();console.error(describeLaunchFailure('browser'));process.exitCode=1;return}
 console.log('Ensaio exclusivo aberto. Nenhum acesso a dados docentes. A tentativa de geracao depende de autorizacao separada na interface.');
 console.log('Ao terminar, remova a chave no aplicativo se nao desejar mante-la e pressione Ctrl+C nesta janela.');
 const shutdown=()=>{consent=false;sampleConsent=false;app.close().then(()=>process.exit(0),()=>process.exit(1))};process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(()=>{console.error('BLOQUEADO. A verificacao nao foi concluida. Nenhuma credencial foi exibida.');process.exitCode=1});
