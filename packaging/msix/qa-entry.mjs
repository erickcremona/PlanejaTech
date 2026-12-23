// This file is packaged only with the fictitious CI identity, never a Store build.
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {startHomologation} from './launcher.mjs';
const base=join(homedir(),'PlanejaTech-MSIX-CI-fixture');
const marker=join(base,'runner-only.txt'),ready=join(base,'ready.json'),stop=join(base,'stop');
if(!existsSync(marker)||readFileSync(marker,'utf8').trim()!=='fictitious-msix-ci-only'||existsSync(ready)||existsSync(stop))throw Error('qa_fixture_unavailable');
const app=await startHomologation(base);
try{
 const pending=join(base,'ready.tmp');
 writeFileSync(pending,JSON.stringify({url:app.launchUrl,origin:app.address}),{flag:'wx'});
 renameSync(pending,ready);
 const deadline=Date.now()+180_000;
 while(!existsSync(stop)&&Date.now()<deadline)await new Promise(r=>setTimeout(r,100));
}finally{await app.close()}
