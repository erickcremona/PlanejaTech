// The native entry point never accepts real credentials. All sentinels are generated internally.
import {mkdtempSync,readFileSync,readdirSync,rmSync,lstatSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {openDatabase,appMigrations,safeDataDirectory} from '../../src/runtime/database.mjs';
import {verifyWindowsStoragePermissions} from '../../src/runtime/windows-storage-permissions.mjs';
import {createWindowsProtector,probeWindowsVault,putCredential,getCredential,deleteCredential} from '../../src/modules/assistente-externo/vault.mjs';

export function verifyLiveCatalogEnvironment(env=process.env,args=process.execArgv){
 return env.NODE_TLS_REJECT_UNAUTHORIZED!=='0'&&!env.NODE_OPTIONS&&!env.NODE_USE_ENV_PROXY&&!args.length;
}
const insist=ok=>{if(!ok)throw Error('proof_failed')};
export function proveVaultPersistence(privateBase,protector){
 let dir=null,db=null,checks=[],status='blocked';
 const a='QA-'+randomBytes(32).toString('hex'),b='QA-'+randomBytes(32).toString('hex');
 const assertNoPlain=()=>{for(const name of readdirSync(dir)){
  const f=join(dir,name),s=lstatSync(f);insist(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<16*1024*1024);
  const bytes=readFileSync(f);insist(!bytes.includes(Buffer.from(a))&&!bytes.includes(Buffer.from(b)));
 }};
 try{
  safeDataDirectory(privateBase);insist(verifyWindowsStoragePermissions([privateBase])===true);
  dir=mkdtempSync(join(privateBase,'vault-proof-'));safeDataDirectory(dir);insist(verifyWindowsStoragePermissions([dir])===true);
  db=openDatabase(dir,{migrations:appMigrations});
  insist(putCredential(db,'openai',a,protector));const raw=db.prepare("SELECT ciphertext FROM external_credentials WHERE provider='openai'").get().ciphertext;
  insist(raw.length>0&&!Buffer.from(raw).includes(Buffer.from(a)));db.close();db=null;assertNoPlain();checks.push('persisted_ciphertext');
  db=openDatabase(dir,{migrations:appMigrations});insist(getCredential(db,'openai',protector)===a);checks.push('reopen');
  insist(getCredential(db,'google',protector)===null);db.prepare("INSERT INTO external_credentials(provider,ciphertext) VALUES('google',?)").run(raw);let denied=false;try{getCredential(db,'google',protector)}catch{denied=true}insist(denied);deleteCredential(db,'google');checks.push('provider_binding');
  insist(putCredential(db,'openai',b,protector));insist(getCredential(db,'openai',protector)===b);db.close();db=null;assertNoPlain();db=openDatabase(dir,{migrations:appMigrations});insist(getCredential(db,'openai',protector)===b);checks.push('rotation');
  deleteCredential(db,'openai');db.close();db=null;db=openDatabase(dir,{migrations:appMigrations});insist(getCredential(db,'openai',protector)===null);checks.push('removal');db.close();db=null;assertNoPlain();checks.push('no_plaintext');status='passed';
 }catch{status='blocked'}finally{
  try{db?.close()}catch{status='blocked'}
  if(dir){try{const s=lstatSync(dir);insist(s.isDirectory()&&!s.isSymbolicLink()&&realpathSync(dir).toLowerCase()===dir.toLowerCase());rmSync(dir,{recursive:true,force:false});checks.push('cleanup')}catch{status='blocked'}}
 }
 return {status,checks};
}
export function verifyNativeVault(privateBase){
 if(process.platform!=='win32')return {status:'unsupported',checks:[]};
 if(!verifyLiveCatalogEnvironment())return {status:'blocked',checks:[],stage:'environment'};
 const p=probeWindowsVault();if(p.status!=='verified')return {status:'blocked',checks:[],stage:p.stage||'prepare'};
 const result=proveVaultPersistence(privateBase,createWindowsProtector());
 return {...result,status:result.status==='passed'?'verified':'blocked',...(result.status==='passed'?{}:{stage:'persistence'})};
}
