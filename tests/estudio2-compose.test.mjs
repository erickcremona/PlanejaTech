// EC04 oracle — reconciliar contrato/nomes antes de congelar; sem mocks do
// domínio. A API existente deve aceitar ações enumeradas somente autenticadas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {setup,good} from './acomp-fixture.mjs';
const e='/api/studio2',a=e+'/assets',id=()=>randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex');
const shaPattern=/^[a-f0-9]{64}$/;
const scene=(duration=2,extra={})=>({id:id(),text:'História fictícia QA',duration,background:'plain',characterVersionId:null,imageAssetId:null,motion:'still',...extra});
const draft=(scenes=[scene(),scene()],extra={})=>({title:'Vídeo fictício QA',age:'infantil-3',kind:'video',theme:'Experiência fictícia',objectives:'Experimentar escuta e imaginação',scenes,slides:[],tracks:[],characters:[],materials:[],...extra});
function tone(seconds=4){const n=48000*seconds,b=Buffer.alloc(44+n*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(48000,24);b.writeUInt32LE(96000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);
 for(let i=0;i<n;i++)b.writeInt16LE((i%48<24?1:-1)*(i<2*48000?1500:9000),44+i*2);return b;}
async function project(t){const f=await setup(t);await f.profile();const p=await good(f.r,e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:draft()});return {f,p};}
async function approved(r,p){return good(r,e,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:p.revision});}
function request(p,extra={}){return {action:'start',operationId:id(),projectId:p.id,expectedRevision:p.revision,resolution:'720p',format:'mp4-avc-aac',...extra};}
function job(j,p){assert.match(j.id,/^[0-9a-f-]{36}$/i);assert.equal(j.projectId,p.id);assert.equal(j.revision,p.revision);assert.match(j.snapshotHash,shaPattern);assert.ok(['queued','running'].includes(j.status),JSON.stringify(j));assert.ok(Number.isFinite(j.progress)&&j.progress>=0&&j.progress<1);assert.equal(j.result??null,null);assert.ok(Number.isSafeInteger(j.attempt)&&j.attempt>0);assert.deepEqual(j.snapshot.draft,p.draft);assert.ok(Array.isArray(j.snapshot.assets));assert.equal(j.snapshot.durationMs,p.draft.scenes.reduce((n,x)=>n+x.duration*1000,0));}
async function rejected(r,payload){const res=await r(e,payload);assert.ok([400,409,422].includes(res.status),'unexpected status '+res.status);}
const status=(r,j)=>good(r,e,{action:'status',jobId:j.id});
const cancel=(r,j,operationId=id())=>good(r,e,{action:'cancel',jobId:j.id,operationId});
const resume=(r,j,operationId=id())=>good(r,e,{action:'resume',jobId:j.id,operationId});
async function upload(r,p,bytes){let x=await good(r,a,{action:'begin',operationId:id(),projectId:p.id,kind:'audio',mime:'audio/wav',bytes:bytes.length,sha256:sha(bytes),authorization:'own',provenance:'Sinal de calibração próprio não musical'});for(let offset=0;offset<bytes.length;offset+=256*1024)x=await good(r,a,{action:'append',assetId:x.id,offset,data:bytes.subarray(offset,offset+256*1024).toString('base64')});return good(r,a,{action:'complete',assetId:x.id});}
async function read(r,x){const parts=[];for(let offset=0;offset<x.bytes;offset+=256*1024){const length=Math.min(256*1024,x.bytes-offset),q=await good(r,a,{action:'read',assetId:x.id,offset,length});assert.equal(q.offset,offset);assert.equal(q.sha256,x.sha256);parts.push(Buffer.from(q.data,'base64'));assert.equal(parts.at(-1).length,length)}return Buffer.concat(parts)}
test('somente revisão aceita e corrente inicia job: replay idempotente, concorrência global e opções estritas',async t=>{
 const {f,p}=await project(t);
 await rejected(f.r,request(p));
 const accepted=await approved(f.r,p);const req=request(accepted);const first=await good(f.r,e,req);job(first,accepted);
 const replay=await good(f.r,e,req);assert.equal(replay.id,first.id);assert.equal(replay.snapshotHash,first.snapshotHash);
 await rejected(f.r,{...req,resolution:'1080p'}); // operação idêntica com payload diferente
 await rejected(f.r,request(accepted)); // job pesado já ativo
 const p2=await good(f.r,e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:draft()});
 const other=await approved(f.r,p2);await rejected(f.r,request(other)); // concorrência entre projetos
 const canceled=await cancel(f.r,first);assert.equal(canceled.status,'cancelled');assert.equal(canceled.result??null,null);
 for(const invalid of [{resolution:'4k'},{format:'video/mp4'},{format:'mp4-avc-aac',path:'../fora.mp4'},{expectedRevision:accepted.revision+1}]){
  await rejected(f.r,request(accepted,invalid));
 }
 const second=await good(f.r,e,request(other));job(second,other);
 await cancel(f.r,second);
});
test('snapshot imutável, WAV original preservado, cancelamento/replay e retomada após reinício',async t=>{
 const {f,p}=await project(t),original=tone(),source=await upload(f.r,p,original),derived=await good(f.r,a,{action:'deriveAudio',originalAssetId:source.id,profile:'speech-mono-48k',operationId:id()});
 const revision=await good(f.r,e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,tracks:[{id:id(),assetId:derived.id,kind:'narration',startMs:0,durationMs:4000,volume:80,fadeInMs:100,fadeOutMs:100,slideId:null,ducking:false}]}});
 const accepted=await approved(f.r,revision),started=await good(f.r,e,request(accepted));job(started,accepted);
 const edited=await good(f.r,e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:accepted.revision,draft:{...accepted.draft,title:'Nova revisão, não aprovada'}});
 assert.equal(edited.reviewed,false);const current=await status(f.r,started);
 assert.equal(current.revision,accepted.revision);assert.equal(current.snapshotHash,started.snapshotHash);
 const operationId=id();const stopped=await cancel(f.r,started,operationId);
 assert.equal(stopped.status,'cancelled');assert.equal(stopped.result??null,null);
 assert.equal((await cancel(f.r,started,operationId)).status,'cancelled');
 assert.equal((await status(f.r,started)).result??null,null);
 const {r}=await f.restart();
 const resumed=await resume(r,started);assert.equal(resumed.id,started.id);assert.equal(resumed.snapshotHash,started.snapshotHash);assert.equal(resumed.revision,accepted.revision);assert.ok(resumed.attempt>started.attempt);
 assert.equal(resumed.result??null,null);
 const acknowledged=await good(r,e,{action:'getRevision',projectId:p.id,revision:accepted.revision});
 assert.deepEqual(acknowledged.draft,accepted.draft);assert.equal(acknowledged.reviewed,true);
 assert.deepEqual(await good(r,e,{action:'get',projectId:p.id}),edited);
 assert.deepEqual(await read(r,source),original);assert.equal(sha(await read(r,source)),source.sha256);
 // Cold restart without completing the restarted attempt must never promote partial.
 const reboot=await f.restart(),interrupted=await status(reboot.r,started);
 assert.equal(interrupted.status,'interrupted');assert.equal(interrupted.result??null,null);
 await cancel(reboot.r,started);
});
test('limites reais de 24 cenas/180s e rejeição de excesso; job permitido no limite sem publicar arquivo parcial',async t=>{
 const {f,p}=await project(t);const scenes=Array.from({length:24},(_,i)=>scene(i<12?7:8));
 assert.equal(scenes.reduce((n,s)=>n+s.duration,0),180);
 const atLimit=await good(f.r,e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:draft(scenes)});
 const a1=await approved(f.r,atLimit),job1=await good(f.r,e,request(a1));job(job1,a1);
 assert.equal(job1.result??null,null);await cancel(f.r,job1);
 const before=await good(f.r,e,{action:'get',projectId:p.id});
 await rejected(f.r,{action:'save',operationId:id(),projectId:p.id,expectedRevision:a1.revision,draft:draft([...scenes,scene(1)])});
 await rejected(f.r,{action:'save',operationId:id(),projectId:p.id,expectedRevision:a1.revision,draft:draft(scenes.map((s,i)=>i===0?{...s,duration:s.duration+1}:s))});
 assert.deepEqual(await good(f.r,e,{action:'get',projectId:p.id}),before);
 // Forged status/result with renderer-controlled path/metadata may not complete a job.
 const active=await good(f.r,e,request(a1));job(active,a1);
 await rejected(f.r,{action:'complete',jobId:active.id,operationId:id(),path:'../../foreign.mp4',sha256:'0'.repeat(64),bytes:1234,format:'mp4-avc-aac',durationMs:180000});
 assert.equal((await status(f.r,active)).result??null,null);
 await cancel(f.r,active);
});
test('transição editável da cena: enum seguro e compatibilidade do histórico sem transição',async t=>{
 const {f,p}=await project(t),first=await approved(f.r,p);
 const revisions={...p.draft,scenes:p.draft.scenes.map((s,i)=>i===0?s:{...s,transition:'fade'})};
 const next=await good(f.r,e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:revisions});
 assert.equal(next.draft.scenes[1].transition,'fade');assert.equal(next.reviewed,false);
 // Earlier accepted revision remains exactly as originally saved.
 assert.deepEqual(await good(f.r,e,{action:'getRevision',projectId:p.id,revision:first.revision}),first);
 const bad={...next.draft,scenes:next.draft.scenes.map((s,i)=>i===1?{...s,transition:'external-script'}:s)};
 await rejected(f.r,{action:'save',operationId:id(),projectId:p.id,expectedRevision:next.revision,draft:bad});
 assert.deepEqual(await good(f.r,e,{action:'get',projectId:p.id}),next);
});

test('staging de bytes: tentativa vinculada, offsets estritos, resultado parcial/truncado e encoder falho nunca publicados',async t=>{
 const {f,p}=await project(t),accepted=await approved(f.r,p),j=await good(f.r,e,request(accepted));job(j,accepted);
 const bytes=Buffer.from('QA inválido: nenhuma faixa audiovisual real'),base={jobId:j.id,attempt:j.attempt};
 await good(f.r,e,{action:'beginOutput',...base,operationId:id(),bytes:bytes.length,sha256:sha(bytes)});
 await rejected(f.r,{action:'appendOutput',...base,offset:1,data:bytes.toString('base64')});
 await rejected(f.r,{action:'appendOutput',...base,attempt:j.attempt+1,offset:0,data:bytes.toString('base64')});
 await good(f.r,e,{action:'appendOutput',...base,offset:0,data:bytes.subarray(0,8).toString('base64')});
 await rejected(f.r,{action:'readOutput',...base,offset:0,length:8});
 await rejected(f.r,{action:'completeOutput',...base,operationId:id()});
 assert.equal((await status(f.r,j)).result??null,null);
 // Cancel any nonterminal partial explicitly, then resume the exact snapshot.
 const st=await status(f.r,j);if(!['failed','cancelled'].includes(st.status))await cancel(f.r,j);
 const next=await resume(f.r,j);assert.ok(next.attempt>j.attempt);assert.equal(next.snapshotHash,j.snapshotHash);
 const b2={jobId:j.id,attempt:next.attempt};
 await rejected(f.r,{action:'appendOutput',...base,offset:8,data:bytes.subarray(8).toString('base64')});
 await good(f.r,e,{action:'beginOutput',...b2,operationId:id(),bytes:bytes.length,sha256:sha(bytes)});
 await good(f.r,e,{action:'appendOutput',...b2,offset:0,data:bytes.toString('base64')});
 await rejected(f.r,{action:'completeOutput',...b2,operationId:id()});
 assert.equal((await status(f.r,j)).result??null,null);
 const current=await status(f.r,j);if(!['failed','cancelled'].includes(current.status)){
  const failed=await good(f.r,e,{action:'fail',...b2,operationId:id(),reason:'encoder_failed'});assert.equal(failed.status,'failed');
 }
 await rejected(f.r,{action:'readOutput',...b2,offset:0,length:bytes.length});
 assert.deepEqual(await good(f.r,e,{action:'get',projectId:p.id}),accepted);
});
