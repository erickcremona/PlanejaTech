// QA-only byte recovery from the immutable Git object, not EOL normalization.
// No product/runtime configuration change, no expected digest rewrite.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,lstatSync,realpathSync} from 'node:fs';
import {join,resolve,relative,isAbsolute,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
const hash=b=>createHash('sha256').update(b).digest('hex');
const git=(cwd,...a)=>execFileSync('git',a,{cwd,maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']});
const commit=cwd=>git(cwd,'rev-parse','HEAD').toString().trim();
function validatePath(p){
 if(typeof p!=='string'||!/^[A-Za-z0-9._/-]+$/.test(p)||p.startsWith('/')||p.split('/').some(x=>!x||x==='.'||x==='..'||x.toLowerCase()==='.git'))throw Error('invalid closure path');
 return p;
}
function regular(root,path){
 let cur=root;
 for(const [i,part] of path.split('/').entries()){
  cur=join(cur,part);const stat=lstatSync(cur),last=i===path.split('/').length-1;
  if(stat.isSymbolicLink()||(last?(!stat.isFile()||stat.nlink!==1):!stat.isDirectory()))throw Error('not a regular isolated closure file: '+path);
  const rel=relative(root,realpathSync(cur));
  if(isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep))throw Error('path escapes fixture');
 }
 return cur;
}
function blob(cwd,head,path){
 const row=git(cwd,'ls-tree',head,'--',path).toString().trim();
 if(!/^(100644|100755) blob [0-9a-f]{40}\t/.test(row)||row.split('\t')[1]!==path)throw Error('not a regular committed blob: '+path);
 return git(cwd,'cat-file','blob',head+':'+path);
}
export function materializeExact({cwd,head,entries}){
 cwd=realpathSync(cwd);
 if(!/^[0-9a-f]{40}$/.test(head)||commit(cwd)!==head)throw Error('HEAD mismatch');
 if(!Array.isArray(entries)||!entries.length||entries.length>500)throw Error('closure size mismatch');
 const seen=new Set(),plan=[];let total=0;
 for(const e of entries){
  const path=validatePath(e.path),key=path.toLowerCase();
  if(seen.has(key))throw Error('duplicate closure path');seen.add(key);
  if(!/^[0-9a-f]{64}$/.test(e.sha256))throw Error('invalid digest');
  const file=regular(cwd,path),bytes=blob(cwd,head,path);total+=bytes.length;
  if(total>128*1024*1024||hash(bytes)!==e.sha256)throw Error('blob digest mismatch: '+path);
  if(hash(readFileSync(file))!==e.sha256)plan.push({path,bytes,sha256:e.sha256});
 }
 // Complete preflight before any writes; required hashes are from the exact archived manifest.
 if(commit(cwd)!==head)throw Error('HEAD changed');
 for(const item of plan){
  const file=regular(cwd,item.path);writeFileSync(file,item.bytes);
  if(hash(readFileSync(file))!==item.sha256)throw Error('materialization failed: '+item.path);
 }
 for(const e of entries)if(hash(readFileSync(regular(cwd,e.path)))!==e.sha256)throw Error('closure mismatch: '+e.path);
 if(commit(cwd)!==head)throw Error('HEAD changed');
 return {status:'exact',entries:entries.length,restored:plan.length,source:head};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_OS!=='Windows'||realpathSync(process.cwd())!==realpathSync(process.env.GITHUB_WORKSPACE??'.')||process.argv.length!==2)throw Error('disposable Windows CI only');
 const cwd=realpathSync(process.cwd()),head=process.env.GITHUB_SHA;
 if(commit(cwd)!==head)throw Error('HEAD mismatch');
 const expected=[['web',181,'9a553d3d1157e5d1e8bb54e8be15b34f882b665f633f6a031fc67463278bf8d1'],['windows',27,'85abc14ffcd3cad22fe61d6f3e8da644e0fbcabb7c60f5dedd73df1c4f749c6d']];
 const entries=[];
 for(const [name,count,digest] of expected){
  const bytes=blob(cwd,head,'.github/relay/privacy-r16/'+name+'-closure.json');
  if(hash(bytes)!==digest)throw Error('archived manifest digest mismatch');
  const closure=JSON.parse(bytes).closure;
  if(closure.length!==count)throw Error('archived manifest count mismatch');
  entries.push(...closure);
 }
 console.log(JSON.stringify(materializeExact({cwd,head,entries})));
}
