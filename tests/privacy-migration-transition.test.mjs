import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase,studioMigrations,registerStudioCharacter} from '../src/runtime/database.mjs';
import {openStudioStore} from '../src/modules/estudio2/store.mjs';
import {openCompositionStore} from '../src/modules/estudio2/composition.mjs';
import {validateDraft} from '../src/modules/estudio2/validate.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),id=()=>randomUUID();
async function backupActive(dir,oldVersion,verify){
 const targetVersion=studioMigrations.at(-1).version;
 const backups=(await readdir(dir)).filter(n=>n.startsWith(`planejatech-before-v${targetVersion}-`)&&n.endsWith('.sqlite3'));
 assert.equal(backups.length,1);const location=join(dir,backups[0]),before=sha(await readFile(location)),backup=new DatabaseSync(location,{readOnly:true});
 try{assert.equal(backup.prepare('PRAGMA user_version').get().user_version,oldVersion);assert.equal(backup.prepare('PRAGMA quick_check').get().quick_check,'ok');verify(backup)}finally{backup.close()}
 assert.equal(sha(await readFile(location)),before);
 const active=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});try{assert.equal(active.prepare('PRAGMA user_version').get().user_version,targetVersion);assert.deepEqual(active.prepare('PRAGMA foreign_key_check').all(),[]);assert.equal(active.prepare('SELECT count(*) n FROM terms_acceptances').get().n,0);assert.equal(active.prepare('SELECT count(*) n FROM studio_ai_proposals').get().n,0);assert.equal(active.prepare('SELECT count(*) n FROM studio_presentation_exports').get().n,0);assert.equal(active.prepare('SELECT count(*) n FROM studio_clip_metadata').get().n,0)}finally{active.close()}
}
test('active schema preserves reviewed projects from each v23/v24/v25 base and the correct historical backup',async t=>{
 for(const version of [23,24,25]){
  const dir=await mkdtemp(join(tmpdir(),'planeja-v26-project-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const projectId=id(),character={id:id(),revision:1,name:'Personagem de papel fictício',description:'Personagem de papel azul',style:'Colagem',approvedAssetId:null};
  const draft=validateDraft({title:'Projeto fictício LGPD v26',age:'infantil-3',kind:'kit',theme:'Papel',objectives:'Imaginar',notes:'Texto local',characters:[character],scenes:[],slides:[],tracks:[],materials:[]}),payload=JSON.stringify(draft);
  const old=openDatabase(dir,{migrations:studioMigrations.filter(m=>m.version<=version)});
  try{registerStudioCharacter(old,character);old.prepare('INSERT INTO studio_projects VALUES(?,1,1,?)').run(projectId,payload);old.prepare('INSERT INTO studio_revisions VALUES(?,1,1,?)').run(projectId,payload);assert.equal(old.prepare('PRAGMA user_version').get().user_version,version)}finally{old.close()}
  const latest=openStudioStore(dir);try{assert.deepEqual(latest.handle({action:'get',projectId}),{id:projectId,revision:1,reviewed:true,draft})}finally{latest.close()}
  await backupActive(dir,version,b=>assert.equal(b.prepare('SELECT payload_json FROM studio_projects WHERE id=?').get(projectId).payload_json,payload));
 }
});
test('active schema direct v22 transition keeps completed calibration output bytes and immutable original snapshot',async t=>{
 // Reuse the exact pre-existing synthetic calibration fixture. No encode/playback.
 const frozen=await readFile(new URL('./estudio2-compose.test.mjs',import.meta.url),'utf8');
 const match=frozen.match(/^const clipFixtures=(\{.*\});$/m);assert.ok(match);
 const source=Buffer.from(JSON.parse(match[1])['calibration-720p-output.mp4'],'base64'),hash=sha(source);
 const dir=await mkdtemp(join(tmpdir(),'planeja-v26-job-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const projectId=id(),jobId=id(),draft={title:'Vídeo fictício QA',age:'infantil-3',kind:'video',theme:'Experiência fictícia',objectives:'Experimentar escuta e imaginação',scenes:[{id:id(),text:'História fictícia QA',duration:4,background:'plain',characterVersionId:null,imageAssetId:null,motion:'still'}],slides:[],tracks:[],characters:[],materials:[]};
 const payload=JSON.stringify(draft),snap=JSON.stringify({draft,assets:[],durationMs:4000}),result=JSON.stringify({width:1280,height:720,frameCount:96,durationMs:4000,videoCodec:'avc1',audioCodec:'mp4a',audioDurationMs:4021,audioPackets:189,format:'mp4-avc-aac',mime:'video/mp4',bytes:source.length,sha256:hash});
 const old=openDatabase(dir,{migrations:studioMigrations.filter(m=>m.version<=22)});
 try{assert.equal(old.prepare('PRAGMA user_version').get().user_version,22);old.prepare('INSERT INTO studio_projects(id,revision,checked_revision,payload_json) VALUES(?,1,1,?)').run(projectId,payload);old.prepare('INSERT INTO studio_revisions(project_id,revision,reviewed,payload_json) VALUES(?,1,1,?)').run(projectId,payload);old.prepare("INSERT INTO studio_composition_jobs(id,project_id,revision,snapshot_json,snapshot_hash,resolution,format,attempt,status,byte_count,received,sha256,result_json) VALUES(?,?,1,?,?,'720p','mp4-avc-aac',1,'completed',?,?,?,?)").run(jobId,projectId,snap,sha(Buffer.from(snap)),source.length,source.length,hash,result);old.prepare('INSERT INTO studio_composition_chunks VALUES(?,1,0,?)').run(jobId,source)}finally{old.close()}
 const latest=openCompositionStore(dir);
 try{const actual=latest.handle({action:'status',jobId});assert.equal(actual.status,'completed');assert.equal(actual.snapshotHash,sha(Buffer.from(snap)));assert.deepEqual(actual.snapshot,JSON.parse(snap));const read=latest.handle({action:'readOutput',jobId,attempt:1,offset:0,length:source.length});assert.deepEqual(Buffer.from(read.data,'base64'),source);assert.equal(read.sha256,hash)}finally{latest.close()}
 await backupActive(dir,22,b=>{assert.equal(b.prepare('SELECT snapshot_json FROM studio_composition_jobs WHERE id=?').get(jobId).snapshot_json,snap);assert.deepEqual(Buffer.from(b.prepare('SELECT bytes FROM studio_composition_chunks WHERE job_id=?').get(jobId).bytes),source)});
});
