// Runs only in the trusted main CI publisher. Never publishes PR artifacts.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {verifyBundle,makeIndex,notes} from './prepare.mjs';
import {assertUpgrade,validateIdentity} from '../../android/release-identity.mjs';

const repository=process.env.GITHUB_REPOSITORY,source=process.env.GITHUB_SHA;
assert.equal(repository,'erickcremona/PlanejaTech');
assert.equal(process.env.GITHUB_REF,'refs/heads/main');
assert.ok(['push','workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME));
assert.ok(process.env.GH_TOKEN,'GitHub token unavailable');
const bundle=resolve(process.argv[2]||'');
const proposed=verifyBundle(bundle,source,repository), tag=proposed.tag;
const android=proposed.files.find(x=>x.interface==='android');
assert.equal(android.signingMode,'permanent','temporary APK must never be published');
validateIdentity(android.androidIdentity,{permanent:true});
assert.ok(['bootstrap','published'].includes(android.upgradeMode),'verified Android update required');
const api='repos/'+repository;
const indexBranch='compilacoes';
const assets=['manifest.json','SHA256SUMS.txt',...proposed.files.map(x=>x.file)].sort();
function gh(args,{input,missing=false}={}){
  const p=spawnSync('gh',args,{input:input===undefined?undefined:JSON.stringify(input),encoding:'utf8',maxBuffer:16*1024*1024,timeout:600000});
  if(p.status!==0){if(missing&&/HTTP 404|release not found/i.test(p.stderr??''))return null;throw new Error('GitHub operation failed: '+args.slice(0,3).join(' ')+'; '+String(p.stderr||p.error||'').slice(0,400))}
  return p.stdout;
}
function request(method,path,body,missing=false){const args=['api',path,'--method',method];if(body!==undefined)args.push('--input','-');const out=gh(args,{input:body,missing});return out===null?null:JSON.parse(out)}
function view(){const r=gh(['release','view',tag,'--repo',repository,'--json','isDraft,isPrerelease,tagName,targetCommitish,assets,body'],{missing:true});return r===null?null:JSON.parse(r)}
function current(){return request('GET',api+'/git/ref/heads/main').object.sha}
function assertCurrent(){assert.equal(current(),source,'main avançou; não promover candidato antigo')}
function assertPrevious(){
 const previous=request('GET',api+'/contents/manifest.json?ref='+indexBranch,undefined,true);
 assert.ok(previous,'previous public catalog unavailable');
 const c=JSON.parse(Buffer.from(previous.content,'base64').toString('utf8'));
 if(c.source===source)return; // immutable rerun; existing release is never overwritten
 for(const entry of proposed.files)if(entry.interface!=='android')assert.equal(entry.upgradeBaseline,c.source,'Windows previous-source proof stale');
 const old=c.files.find(x=>x.interface==='android');
 if(old?.androidIdentity){
  assertUpgrade(old.androidIdentity,android.androidIdentity,{permanent:true});
  assert.equal(android.upgradeMode,'published','actual published APK must be used for update test');
  assert.equal(android.upgradeBaseline,c.source,'Android previous-source proof stale');
 }else{
  assert.equal(c.source,'bda70d1d366840afa1ec3667464983d164637cfe','unknown legacy catalog');
  assert.equal(android.upgradeMode,'bootstrap');
 }
}
function publishedTag(){const r=request('GET',api+'/git/ref/tags/'+tag);assert.equal(r.object.type,'commit');assert.equal(r.object.sha,source,'release tag source mismatch')}
function verifyRemote(release,dir){
  assert.equal(release.isPrerelease,true);assert.equal(release.tagName,tag);
  assert.deepEqual(release.assets.map(x=>x.name).sort(),assets,'unexpected release assets');
  mkdirSync(dir,{recursive:true});
  gh(['release','download',tag,'--repo',repository,'--dir',dir]);
  return verifyBundle(dir,source,repository);
}
function indexRelease(r){
  assertCurrent();
  const ref=request('GET',api+'/git/ref/heads/'+indexBranch,undefined,true);
  if(ref){const old=request('GET',api+'/contents/README.md?ref='+indexBranch);assert.match(Buffer.from(old.content,'base64').toString('utf8'),/^# PlanejaTech: índice automático de homologação/,'branch already exists but is not the generated catalog')}
  const entries=makeIndex(r);
  const tree=request('POST',api+'/git/trees',{tree:Object.entries(entries).map(([path,content])=>({path,mode:'100644',type:'blob',content}))});
  const parent=ref?.object.sha??source;
  const commit=request('POST',api+'/git/commits',{message:'Compilações de homologação '+source,tree:tree.sha,parents:[parent]});
  assertCurrent();
  if(ref)request('PATCH',api+'/git/refs/heads/'+indexBranch,{sha:commit.sha,force:false});
  else request('POST',api+'/git/refs',{ref:'refs/heads/'+indexBranch,sha:commit.sha});
}
const temporary=mkdtempSync(join(tmpdir(),'planeja-publicacao-'));
try{
  assertCurrent();assertPrevious();let release=view();
  if(!release){
    const note=join(temporary,'release-notes.md');writeFileSync(note,notes(proposed));
    gh(['release','create',tag,...assets.map(x=>join(bundle,x)),'--repo',repository,'--target',source,'--draft','--prerelease','--title','PlanejaTech — homologação '+source.slice(0,12),'--notes-file',note]);
    release=view();
  }
  assert.ok(release);
  if(release.isDraft){
    assert.equal(release.targetCommitish,source);assert.match(release.body,new RegExp(source));
    // A retry may complete a partial draft; nothing public is replaced.
    if(JSON.stringify(release.assets.map(x=>x.name).sort())!==JSON.stringify(assets)){
      gh(['release','upload',tag,...assets.map(x=>join(bundle,x)),'--repo',repository,'--clobber']);release=view();
    }
    const r=verifyRemote(release,join(temporary,'verified'));
    assert.deepEqual(r,proposed,'draft binary differs from current verified bundle');
    assertCurrent();gh(['release','edit',tag,'--repo',repository,'--draft=false','--prerelease=true']);
    release=view();assert.equal(release.isDraft,false);publishedTag();indexRelease(r);
  }else {
    // Immutable prior successful release of this same SHA: never overwrite it.
    publishedTag();const r=verifyRemote(release,join(temporary,'verified-existing'));indexRelease(r);
  }
  console.log('Publicação verificada: https://github.com/'+repository+'/releases/tag/'+tag);
}finally{rmSync(temporary,{recursive:true,force:true})}
