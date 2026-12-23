import { tmpdir } from 'node:os';
// Standalone recovery: no imports from potentially missing toolkit modules.
import { readFileSync, lstatSync, mkdirSync, linkSync, writeFileSync, unlinkSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, resolve, relative, isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const defaultRepo=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
const hash=(bytes,normalized=false)=>createHash('sha256').update(normalized?bytes.toString('utf8').replaceAll('\r\n','\n'):bytes).digest('hex');
function safe(path){
  for(let p=resolve(path);;p=dirname(p)){
    try{if(lstatSync(p).isSymbolicLink())throw new Error('Link/junction não permitido no reparo.');}
    catch(e){if(e.code!=='ENOENT')throw e;}
    if(dirname(p)===p)break;
  }
  return resolve(path);
}
function member(root,name){
  if(typeof name!=='string'||name.includes('\\')||name.includes(':')||name.split('/').some(p=>!p||p==='.'||p==='..')||isAbsolute(name))throw new Error('Caminho de recuperação inválido.');
  const path=safe(join(root,name)),rel=relative(root,path);
  if(!rel||rel.startsWith('..')||isAbsolute(rel))throw new Error('Caminho fora do destino.');
  return path;
}
function read(path,limit=2*1024*1024){
  const s=lstatSync(safe(path));
  if(!s.isFile()||s.size>limit)throw new Error('Arquivo de recuperação inválido ou acima do limite.');
  return readFileSync(path);
}
const json=path=>JSON.parse(read(path).toString('utf8'));
function writeExclusive(path,bytes){
  mkdirSync(dirname(path),{recursive:true});
  safe(path);
  const temp=path+'.repair-'+randomUUID()+'.tmp';
  writeFileSync(temp,bytes,{flag:'wx',mode:0o600});
  try{linkSync(temp,path);}finally{unlinkSync(temp);}
}
export function repairCore({repo=defaultRepo,source,journal,apply=false}={}){
  repo=safe(repo);
  const identity=json(member(repo,'project.json'));
  if(!/^[A-Z][A-Za-z0-9]{0,49}$/.test(identity.name??''))throw new Error('Identidade do toolkit inválida.');
  const prefix='tools/'+identity.name+'.IA.Toolkit/';
  const allowed=p=>p.startsWith(prefix+'scripts/')||p.startsWith(prefix+'fabrica/')&&!p.endsWith('/template-baseline.json')||
    (identity.is_model===true&&p==='package.json');
  let entries,normalized=false,sourceRoot=source?safe(source):null;
  if(identity.is_model===true){
    const p=prefix+'fabrica/template-baseline.json';
    const bytes=read(member(repo,p)),baseline=JSON.parse(bytes);
    if(baseline.version!==1||!baseline.files)throw new Error('Baseline inválido.');
    entries=baseline.files;normalized=true;
    if(sourceRoot&&hash(read(member(sourceRoot,p)),true)!==hash(bytes,true))throw new Error('Fonte não corresponde à versão da cópia; integridade não confirmada.');
  }else if(journal){
    const file=safe(journal),data=json(file);
    const dir=dirname(file),rel=relative(join(repo,'.scratch/adoptions'),dir);
    if(data.version!==1||data.status!=='applied'||resolve(data.repo)!==repo||!/^adopt-[A-Za-z0-9]+$/.test(rel)||!Array.isArray(data.operations))throw new Error('Journal de adoção não corresponde à cópia aplicada.');
    entries=Object.fromEntries(data.operations.filter(o=>o.after!==null).map(o=>[o.path,o.after]));
    sourceRoot=safe(join(dir,'after'));
  }else{
    const slug=identity.slug??identity.name.toLowerCase();
    if(!/^[a-z][a-z0-9-]{0,63}$/.test(slug))throw new Error('Identidade inválida.');
    const manifest=json(member(repo,'.'+slug+'-toolkit.json'));
    if(manifest.version!==1||!manifest.files)throw new Error('Manifesto instalado inválido.');
    entries=manifest.files;
  }
  if(typeof entries!=='object'||Array.isArray(entries)||Object.keys(entries).length>2000)throw new Error('Inventário inválido.');
  const missing=[],preserved=[];
  for(const [path,expected] of Object.entries(entries)){
    if(!allowed(path))continue;
    if(!/^[a-f0-9]{64}$/.test(expected))throw new Error('Hash de recuperação inválido.');
    const target=member(repo,path);
    if(existsSync(target)){
      if(hash(read(target),normalized)!==expected)preserved.push(path);
      continue;
    }
    missing.push({path,expected,target});
  }
  // Never pull main blindly. Git recovery uses only the version already checked out.
  const candidates=missing.map(m=>{
    let bytes;
    if(sourceRoot)bytes=read(member(sourceRoot,m.path));
    else if(existsSync(join(repo,'.git'))){
      try{bytes=execFileSync('git',['-C',repo,'show','HEAD:'+m.path],{maxBuffer:2*1024*1024,timeout:15000,windowsHide:true,stdio:['ignore','pipe','ignore']});}
      catch{throw new Error('Fonte local indisponível; indique cópia íntegra da mesma versão ou journal aplicado.');}
    }else throw new Error('Fonte de reparo ausente; obtenha uma cópia íntegra da mesma versão e indique --source.');
    if(hash(bytes,normalized)!==m.expected)throw new Error('Hash de integridade divergente: '+m.path);
    return {...m,bytes};
  });
  if(apply)for(const c of candidates)writeExclusive(c.target,c.bytes);
  return {status:apply?'repaired':'planned',missing:missing.map(m=>m.path),preserved_modified:preserved,restored:apply?missing.length:0,next_action:'Regenere adaptadores faltantes, execute doctor/dependencies e verify. A recuperação não certifica arquivos modificados.'};
}
// Explicit immutable release reference; never follow redirects or trust a downloaded baseline
// unless it matches the one already associated with the local model.
export async function repairCoreFromRelease({repo=defaultRepo,ref,apply=false,fetcher=fetch}={}){
  if(!/^[a-f0-9]{40}$/.test(ref??''))throw new Error('Informe o commit completo da versão oficial, nunca main ou uma tag mutável.');
  repo=safe(repo);
  const identity=json(member(repo,'project.json'));
  if(identity.is_model!==true||identity.name!== 'IntegraTech')throw new Error('Reparo online atende apenas o modelo original; projetos adotados usam seu journal/backup.');
  const prefix='tools/IntegraTech.IA.Toolkit/';
  const baselinePath=prefix+'fabrica/template-baseline.json';
  const local=read(member(repo,baselinePath)),baseline=JSON.parse(local);
  if(baseline.version!==1||baseline.canonical_repository!=='https://github.com/erickcremona/IntegraTech'||!baseline.files||Object.keys(baseline.files).length>2000)throw new Error('Baseline oficial inválido.');
  let total=0;
  async function download(path){
    member(repo,path); // Validate before constructing URL.
    const url='https://raw.githubusercontent.com/erickcremona/IntegraTech/'+ref+'/'+path.split('/').map(encodeURIComponent).join('/');
    const r=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(30000),credentials:'omit'});
    if(!r.ok||!r.body)throw new Error('Fonte oficial indisponível; nenhum arquivo foi restaurado.');
    const chunks=[];let size=0;
    for await(const chunk of r.body){
      size+=chunk.length;total+=chunk.length;
      if(size>2*1024*1024||total>32*1024*1024)throw new Error('Limite de recuperação excedido.');
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }
  const remote=await download(baselinePath);
  if(hash(remote,true)!==hash(local,true))throw new Error('Commit não corresponde ao baseline da cópia; nenhum arquivo foi restaurado.');
  const temp=mkdtempSync(join(tmpdir(),'ai-toolkit-repair-'));
  try{
    const store=(path,bytes)=>{const target=member(temp,path);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,bytes,{flag:'wx'});};
    store(baselinePath,remote);
    for(const [path,expected] of Object.entries(baseline.files)){
      if(!(path.startsWith(prefix+'scripts/')||path.startsWith(prefix+'fabrica/')&&!path.endsWith('/template-baseline.json')||path==='package.json'))continue;
      if(existsSync(member(repo,path)))continue;
      const bytes=await download(path);
      if(hash(bytes,true)!==expected)throw new Error('Hash de integridade divergente: '+path);
      store(path,bytes);
    }
    return repairCore({repo,source:temp,apply});
  }finally{rmSync(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    const options={};
    for(let i=2;i<process.argv.length;i++){
      const arg=process.argv[i];
      if(arg==='--apply')options.apply=true;
      else if(['--repo','--source','--journal','--ref'].includes(arg)&&process.argv[i+1]&&!process.argv[i+1].startsWith('--'))options[arg.slice(2)]=process.argv[++i];
      else throw new Error('Use --repo PATH [--source PATH | --journal PATH | --ref SHA] [--apply]. Sem --apply apenas prévia.');
    }
    if([options.source,options.journal,options.ref].filter(Boolean).length>1)throw new Error('Escolha uma fonte de recuperação.');
    console.log(JSON.stringify(options.ref?await repairCoreFromRelease(options):repairCore(options),null,2));
  }catch(e){console.error(e.message);process.exitCode=2;}
}
