// CI-only real execution on public synthetic packages prepared by an explicitly
// authorized setup step. The toolkit validator itself restores offline.
import assert from 'node:assert/strict';
import fs, { mkdtemp, mkdir, writeFile, readFile, rm, cp, lstat, opendir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { dotnetSourceDigest, validateIsolated, validationEnvironment } from '../../../scripts/lib/isolated-validation.mjs';
const feed = resolve(process.argv[2] ?? '');
if (!process.argv[2]) throw new Error('Provide the prepared local feed path.');
const fixtureRoot = fileURLToPath(new URL('./', import.meta.url));
const root = await mkdtemp(join(tmpdir(),'planejatech-mstest-real-'));
const project='tests/deep/Atendimento.Tests/Atendimento.Tests.csproj';
// A fixture-only diagnostic, never an option to expose real validation logs.
// On a Windows restore failure replay the public synthetic project in a fresh
// directory with the same allowlisted environment and arguments as the validator.
// This second observation cannot change the actual validation verdict.
async function diagnosePublicFixtureRestore(){
  const staging=await mkdtemp(join(tmpdir(),'planejatech-validation-'));
  try{
    const candidate=join(staging,'candidate'),localFeed=join(staging,'local-nuget-source');
    const dotnetRoot=process.env.DOTNET_ROOT;
    if(!dotnetRoot){console.log('Synthetic diagnostic: DOTNET_ROOT unset');return;}
    for(const path of [project,'tests/deep/Atendimento.Tests/AtendimentoTests.cs']){
      const dest=join(candidate,path);await mkdir(dirname(dest),{recursive:true});
      await writeFile(dest,await readFile(join(fixtureRoot,path)),{flag:'wx',mode:0o600});
    }
    await cp(feed,localFeed,{recursive:true,errorOnExist:true,force:false});
    const config=join(staging,'nuget.config');
    const escape=value=>value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
    await writeFile(config,`<configuration><packageSources><clear/><add key="offline" value="${escape(localFeed)}"/></packageSources><fallbackPackageFolders><clear/></fallbackPackageFolders></configuration>`,{flag:'wx'});
    for(const path of ['qa-artifacts','.scratch',join(dirname(project),'bin'),join(dirname(project),'obj')])await mkdir(join(candidate,path),{recursive:true});
    const env=await validationEnvironment({staging,dotnetRoot});
    const executable=join(dotnetRoot,'dotnet.exe');
    const commands=[
      ['msbuild',project,'-getProperty:TargetFramework,TargetFrameworks','-p:UseSharedCompilation=false'],
      ['restore',project,'--source',localFeed,'--configfile',config,'--disable-build-servers','-p:UseSharedCompilation=false','-p:NuGetAudit=false','-p:RestoreAdditionalProjectSources=','-p:RestoreFallbackFolders=']
    ];
    for(const args of commands){
      const observation=spawnSync(executable,args,{cwd:candidate,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],shell:false,windowsHide:true,timeout:120000,maxBuffer:65536});
      const output=[observation.stdout??'',observation.stderr??''].join('\n');
      const errorLines=output.split(/\r?\n/).filter(line=>/error|exception|failed|denied|not found/i.test(line)).slice(0,12);
      console.log('Synthetic diagnostic',JSON.stringify({stage:args[0],exit:observation.status,spawn_error:observation.error?.code??null,errors:errorLines.map(line=>line.replace(/[\x00-\x1f\x7f]/g,' ').slice(0,500))}));
      if(observation.status!==0)break;
    }
  }catch(error){console.log('Synthetic diagnostic could not run',String(error.code??error.name));}
  finally{await rm(staging,{recursive:true,force:true});}
}
// Inspect metadata only at the real validator's cleanup boundary. This is
// restricted to the public synthetic hosted CI fixture; no user logs, paths,
// project contents or environment are included. Keep the real verdict unchanged.
async function validatePublicFixture(options){
  const hosted=process.platform==='win32'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&process.env.RUNNER_TEMP&&feed===resolve(process.env.RUNNER_TEMP,'fixture-feed');
  if(!hosted)return validateIsolated(options);
  const original=fs.rm,snapshots=[];
  fs.rm=async(path,...args)=>{
    try{
      if(typeof path==='string'&&dirname(resolve(path)).toLowerCase()===resolve(tmpdir()).toLowerCase()&&basename(path).startsWith('planejatech-validation-')){
        const entries=[],pending=['candidate','supplement','local-nuget-source','nuget.config'];
        while(pending.length&&entries.length<80){
          const rel=pending.shift(),full=join(path,rel);
          let st;try{st=await lstat(full);}catch{continue;}
          if(!/^[A-Za-z0-9_./-]{1,200}$/.test(rel))continue;
          entries.push({path:rel,entry_id:createHash('sha256').update(rel.replace(/^(?:candidate|supplement)\//,'')).digest('hex').slice(0,16),kind:st.isSymbolicLink()?'link':st.isDirectory()?'directory':st.isFile()?'file':'other',...(st.isFile()?{bytes:st.size,links:st.nlink}:{})});
          if(st.isDirectory()&&!/(?:^|\/)(?:bin|obj|qa-artifacts|\.scratch)$/.test(rel)){
            const dir=await opendir(full);
            for await(const entry of dir){if(entries.length+pending.length>=80)break;pending.push(rel+'/'+entry.name);}
          }
        }
        snapshots.push(entries);
      }
    }catch{snapshots.push([{kind:'metadata_unavailable'}]);}
    return original(path,...args);
  };
  syncBuiltinESMExports();
  let result;
  try{result=await validateIsolated(options);}
  finally{fs.rm=original;syncBuiltinESMExports();}
  if(result.reason_code==='staged_inventory_changed')console.log('Synthetic staging metadata:',JSON.stringify(snapshots));
  return result;
}
try {
  const files={};
  for(const path of [project,'tests/deep/Atendimento.Tests/AtendimentoTests.cs']){
    const bytes=await readFile(join(fixtureRoot,path));
    await mkdir(dirname(join(root,path)),{recursive:true});
    await writeFile(join(root,path),bytes,{flag:'wx'});
    files[path]=createHash('sha256').update(bytes).digest('hex');
  }
  const source=await dotnetSourceDigest(feed);
  assert.ok(source.packages>0);
  const result=await validatePublicFixture({repo:root,files,oracles:{root,files},requestedTests:[project],
    profile:'dotnet-mstest-offline-v1',dotnetPackageSource:{path:feed,sha256:source.sha256},timeoutMs:240000});
  console.log(JSON.stringify(result,null,2));
  if(process.platform==='win32'&&result.reason_code==='dotnet_restore_failed'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&process.env.RUNNER_TEMP&&feed===resolve(process.env.RUNNER_TEMP,'fixture-feed'))await diagnosePublicFixtureRestore();
  assert.equal(result.status,'passed',result.reason_code);
  assert.deepEqual(result.test_files,[{path:project,sha256:files[project],test_count:2}]);
  // Preserve and prove the older dedicated architectural console profile.
  const architectureRoot=join(root,'architecture-candidate');
  const architectureProject='tests/Architecture.Fixture/Architecture.Fixture.csproj';
  const architectureFiles={};
  for(const path of [architectureProject,'tests/Architecture.Fixture/Program.cs']){
    const bytes=await readFile(join(fixtureRoot,path));
    await mkdir(dirname(join(architectureRoot,path)),{recursive:true});
    await writeFile(join(architectureRoot,path),bytes,{flag:'wx'});
    architectureFiles[path]=createHash('sha256').update(bytes).digest('hex');
  }
  const architecture=await validatePublicFixture({repo:architectureRoot,files:architectureFiles,
    oracles:{root:architectureRoot,files:architectureFiles},requestedTests:[architectureProject],
    profile:'dotnet-offline-v1',timeoutMs:120000});
  console.log(JSON.stringify(architecture,null,2));
  assert.equal(architecture.status,'passed',architecture.reason_code);
  assert.deepEqual(architecture.test_files,[{path:architectureProject,sha256:architectureFiles[architectureProject]}]);
}finally{await rm(root,{recursive:true,force:true});}
