// PROSPECTIVE TRANSITION: 4 general cases, explicit qualified silent structure/consent. Audio/reader obligations remain frozen.
// PROPOSTA RED EC05; contrato, labels e perfil de saída a reconciliar antes
// de congelar. API REAL, originais próprios, dois slides e revisão explícita.
// A checagem de pacote não afirma reprodução em leitor externo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {inflateRawSync,crc32} from 'node:zlib';
import {posix} from 'node:path';
import {setup,good} from './acomp-fixture.mjs';
const id=()=>randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex'),e='/api/studio2',a=e+'/assets';
// BEGIN_INDEPENDENT_ORACLE
// Independent ZIP central-directory parser for finite fictional artifacts:
// no dependency on production exporter, CRC/content/offset checked, deflate
// and store both supported. Bounds here are the small QA fixture, not a new
// product cap. ZIP64 is unnecessary for these small fixture files.
function zipEntries(bytes){
 assert.ok(Buffer.isBuffer(bytes)&&bytes.length>22&&bytes.length<16*1024*1024,'bounded fixture ZIP');
 const eocd=bytes.lastIndexOf(Buffer.from([0x50,0x4b,0x05,0x06]));assert.ok(eocd>=0&&eocd+22<=bytes.length);
 assert.equal(eocd+22+bytes.readUInt16LE(eocd+20),bytes.length);
 assert.equal(bytes.readUInt16LE(eocd+4),0);assert.equal(bytes.readUInt16LE(eocd+6),0);
 const count=bytes.readUInt16LE(eocd+10),cdSize=bytes.readUInt32LE(eocd+12),cdOffset=bytes.readUInt32LE(eocd+16);
 assert.equal(bytes.readUInt16LE(eocd+8),count);assert.ok(count>0&&count<=512&&cdOffset+cdSize===eocd);
 const out=new Map(),ranges=[];let p=cdOffset,sum=0;
 for(let i=0;i<count;i++){
  assert.equal(bytes.readUInt32LE(p),0x02014b50,'central signature');
  const flags=bytes.readUInt16LE(p+8),method=bytes.readUInt16LE(p+10),crc=bytes.readUInt32LE(p+16),packed=bytes.readUInt32LE(p+20),size=bytes.readUInt32LE(p+24),nameLen=bytes.readUInt16LE(p+28),extraLen=bytes.readUInt16LE(p+30),commentLen=bytes.readUInt16LE(p+32),off=bytes.readUInt32LE(p+42);
  assert.ok(!(flags&1)&&[0,8].includes(method)&&size<=16*1024*1024);
  const name=bytes.toString('utf8',p+46,p+46+nameLen);assert.ok(name&&!name.startsWith('/')&&!name.includes('\\')&&!name.includes('\0')&&!name.split('/').some(s=>s==='..'||s==='.'||!s));assert.ok(!out.has(name),'duplicate ZIP path');
  assert.ok(off+30<=cdOffset);assert.equal(bytes.readUInt32LE(off),0x04034b50);
  assert.equal(bytes.readUInt16LE(off+6),flags);assert.equal(bytes.readUInt16LE(off+8),method);
  const localNameLen=bytes.readUInt16LE(off+26),localExtra=bytes.readUInt16LE(off+28),start=off+30+localNameLen+localExtra,end=start+packed;
  assert.equal(bytes.toString('utf8',off+30,off+30+localNameLen),name);assert.ok(end<=cdOffset);
  for(const [lo,hi] of ranges)assert.ok(end<=lo||off>=hi,'overlapping ZIP entries');ranges.push([off,end]);
  if(!(flags&8)){assert.equal(bytes.readUInt32LE(off+14),crc);assert.equal(bytes.readUInt32LE(off+18),packed);assert.equal(bytes.readUInt32LE(off+22),size);}
  const content=method===0?Buffer.from(bytes.subarray(start,end)):inflateRawSync(bytes.subarray(start,end),{maxOutputLength:size||1});
  assert.equal(content.length,size);assert.equal(crc32(content),crc);sum+=size;assert.ok(sum<=32*1024*1024);
  out.set(name,content);p+=46+nameLen+extraLen+commentLen;assert.ok(p<=eocd);
 }
 assert.equal(p,eocd);return out;
}
// Tokenizer for the bounded producer XML, not a general-purpose XML engine.
// Resolve namespace-insensitive local names; relationship IDs selected by
// relationship namespace prefix declared by producer. Reject DTD/entities.
const decode=x=>x.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi,v=>{if(v[1]==='#')return String.fromCodePoint(v[2].toLowerCase()==='x'?parseInt(v.slice(3,-1),16):Number(v.slice(2,-1)));return {'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"}[v];});
function attrs(s){const out=new Map();for(const m of s.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu)){assert.ok(!out.has(m[1]),'duplicate XML attr');out.set(m[1],decode(m[2]??m[3]));}return out;}
function parseXml(buf){
 assert.ok(buf&&buf.length<=2*1024*1024);const xml=buf.toString('utf8');assert.ok(!/<!DOCTYPE|<!ENTITY/i.test(xml));
 const root={tag:'root',children:[],namespace:new Map(),text:''};const stack=[root];let consumed=0;
 for(const token of xml.matchAll(/<!--[^]*?-->|<\?[^]*?\?>|<!\[CDATA\[[^]*?\]\]>|<\/?[\w:.-]+(?:\s+(?:"[^"]*"|'[^']*'|[^"'>])*)?\/?\s*>|[^<]+/gu)){
  assert.equal(token.index,consumed,'unparsed XML bytes');const t=token[0];consumed+=t.length;if(t.startsWith('<!--')||t.startsWith('<?'))continue;
  if(t.startsWith('<![CDATA[')){stack.at(-1).text+=t.slice(9,-3);continue;}
  if(t.startsWith('</')){assert.ok(stack.length>1);assert.equal(stack.pop().tag,t.slice(2,-1).trim());continue;}
  if(t.startsWith('<')){const m=t.match(/^<([\w:.-]+)([^]*)>$/u);assert.ok(m);const a=attrs(m[2]),namespace=new Map(stack.at(-1).namespace);
   for(const [name,value] of a)if(name==='xmlns'||name.startsWith('xmlns:'))namespace.set(name==='xmlns'?'':name.slice(6),value);
   const n={tag:m[1],local:m[1].split(':').at(-1),ns:namespace.get(m[1].includes(':')?m[1].split(':')[0]:'')??'',a,namespace,children:[],text:''};stack.at(-1).children.push(n);if(!/\/\s*>$/u.test(t))stack.push(n);
  }else stack.at(-1).text+=decode(t);
 }
 assert.equal(consumed,xml.length);assert.equal(stack.length,1);assert.equal(root.children.length,1);return root.children[0];
}
const NS_P='http://schemas.openxmlformats.org/presentationml/2006/main',NS_A='http://schemas.openxmlformats.org/drawingml/2006/main',NS_R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
function* descendants(n,name,ns){if(n.local===name&&(!ns||n.ns===ns))yield n;for(const c of n.children)yield* descendants(c,name,ns);}
const all=(n,name,ns)=>[...descendants(n,name,ns)];
function relAttr(n,name){for(const [k,v] of n.a){if(k.includes(':')&&k.split(':').at(-1)===name&&n.namespace.get(k.split(':')[0])===NS_R)return v;}return undefined;}
function relPath(source){if(!source)return '_rels/.rels';return posix.join(posix.dirname(source),'_rels',posix.basename(source)+'.rels');}
function relationTarget(source,target){
 assert.ok(target&&typeof target==='string'&&!target.includes('\\')&&!target.includes('%')&&!/[?#:]/u.test(target),'internal plain OPC URI only');
 const normalized=target.startsWith('/')?posix.normalize(target.slice(1)):posix.normalize(posix.join(posix.dirname(source||'.'),target));
 assert.ok(normalized&&!normalized.startsWith('../')&&normalized!=='..'&&!normalized.startsWith('/'));return normalized;
}
function rels(entries,source){
 const root=parseXml(entries.get(relPath(source))),m=new Map();
 for(const r of all(root,'Relationship')){
  const key=r.a.get('Id'),target=r.a.get('Target'),type=r.a.get('Type');
  assert.ok(key&&type&&!m.has(key));assert.ok(!/\/(?:oleObject|package|control|activeXControl|vbaProject)$/i.test(type),'active relationship');assert.ok(!r.a.has('TargetMode')||r.a.get('TargetMode')==='Internal','external relationship');
  const path=relationTarget(source,target);assert.ok(entries.has(path),'unresolved relationship '+path);m.set(key,{path,type});
 }return m;
}
function wavInfo(b){
 assert.equal(b.toString('ascii',0,4),'RIFF');assert.equal(b.readUInt32LE(4),b.length-8);assert.equal(b.toString('ascii',8,16),'WAVEfmt ');assert.equal(b.readUInt32LE(16),16);
 assert.equal(b.readUInt16LE(20),1);assert.equal(b.readUInt16LE(34),16);assert.equal(b.toString('ascii',36,40),'data');assert.equal(b.readUInt32LE(40),b.length-44);
 const channels=b.readUInt16LE(22),rate=b.readUInt32LE(24);assert.ok([1,2].includes(channels)&&rate>=8000&&rate<=48000);
 const n=(b.length-44)/2;assert.ok(n>0&&n%channels===0);let sum=0;for(let i=44;i<b.length;i+=2)sum+=(b.readInt16LE(i)/32768)**2;
 return {durationMs:n/channels/rate*1000,rms:Math.sqrt(sum/n)};
}
function inspectPresentation(bytes,{titles,photoSha,globalSha,slideAudioShas=[]}){
 const z=zipEntries(bytes);
 assert.ok(![...z.keys()].some(k=>/vbaProject|activeX|embeddings\/|\.exe$/i.test(k)),'active content prohibited');
 // Traverse every relationship part, not just referenced pictures/audio.
 for(const k of z.keys())if(k.endsWith('.rels')){const source=k==='_rels/.rels'?'':k.replace(/(^|\/)_rels\/([^/]+)\.rels$/u,'$1$2');assert.ok(source===''||z.has(source));rels(z,source);}
 const content=parseXml(z.get('[Content_Types].xml'));
 assert.ok(all(content,'Override').some(n=>n.a.get('ContentType')==='application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml'),'PPTX editable, not macro-enabled');
 const rootRels=rels(z,''),main=[...rootRels.values()].find(r=>r.type.endsWith('/officeDocument'));assert.ok(main);
 const p=parseXml(z.get(main.path)),pr=rels(z,main.path);
 const sizes=all(p,'sldSz',NS_P);assert.equal(sizes.length,1);
 assert.ok(Math.abs(Number(sizes[0].a.get('cx'))/Number(sizes[0].a.get('cy'))-16/9)<.02,'16:9');
 const slides=all(p,'sldId',NS_P);assert.equal(slides.length,titles.length);const reports=[];
 for(let i=0;i<slides.length;i++){
  const ref=pr.get(relAttr(slides[i],'id'));assert.ok(ref&&ref.type.endsWith('/slide'));
  const sr=rels(z,ref.path),s=parseXml(z.get(ref.path));
  const texts=all(s,'t',NS_A).map(t=>t.text).join(' ');
  assert.ok(texts.includes(titles[i]),'editable text for slide '+(i+1));assert.ok(all(s,'sp',NS_P).length>0,'text shape, not flattened screenshot');
  assert.ok(!texts.includes(titles[1-i]),'distinct slide text');
  const imageRefs=all(s,'blip',NS_A).map(n=>sr.get(relAttr(n,'embed'))).filter(Boolean);
  assert.ok(imageRefs.some(r=>sha(z.get(r.path))===photoSha&&r.type.endsWith('/image')),'retained approved character image');
  // EC05 route demonstrated by actual LibreOffice V6 slide-show. The
  // timing-media alternative was observed to stop on slide change.
  // This verifies structure only; a reader receipt must bind these bytes.
  const direct=(node,name,ns)=>node.children.filter(c=>c.local===name&&c.ns===ns);
  const transitions=direct(s,'transition',NS_P),audio=[];
  assert.ok(transitions.length<=1,'one slide transition');
  assert.equal(all(s,'audio',NS_P).length,0,'no duplicate timing audio');
  assert.equal(all(s,'audioFile',NS_A).length,0,'no duplicate audio shape');
  const starts=transitions.flatMap(t=>direct(t,'sndAc',NS_P)).flatMap(t=>direct(t,'stSnd',NS_P));
  assert.ok(starts.length<=1,'one transition sound');
  assert.equal(all(s,'endSnd',NS_P).length,0,'no premature global end sound');
  for(const node of starts){
   assert.ok(['0','false'].includes(node.a.get('loop')),'explicit non-looping audio');
   const sounds=direct(node,'snd',NS_P);assert.equal(sounds.length,1,'sound start target');
   const sound=sounds[0],embed=relAttr(sound,'embed');
   assert.ok(embed&&!relAttr(sound,'link'),'embedded sound only');
   const r=sr.get(embed);assert.ok(r&&r.type===NS_R+'/audio','internal audio relationship');
   const b=z.get(r.path),info=wavInfo(b);assert.ok(info.rms>.005&&info.durationMs>0);
   audio.push({sha:sha(b),durationMs:info.durationMs});
  }
  assert.equal(all(s,'snd',NS_P).length,audio.length,'no extra sound target');
  assert.equal(all(s,'sndAc',NS_P).length,starts.length,'no extra sound action');
  assert.equal(all(s,'stSnd',NS_P).length,starts.length,'no nested/duplicate start');
  assert.equal([...sr.values()].filter(r=>r.type===NS_R+'/audio'||r.type.endsWith('/media')).length,audio.length,'no unused duplicate audio relationship');
  reports.push({text:texts,audio});
 }
 // The supported external profiles are exclusive. Global starts exactly
 // once on slide1 (reader continuity separately observed); local starts
 // exact expected asset once per slide. No silent mix or missing tracks.
 assert.ok(!globalSha||!slideAudioShas.some(Boolean),'combined external profile not verified');
 for(let i=0;i<reports.length;i++){
  const expected=globalSha?(i===0?globalSha:null):slideAudioShas[i]??null;
  assert.equal(reports[i].audio.length,expected?1:0,'exact transition audio cardinality');
  if(expected)assert.equal(reports[i].audio[0].sha,expected,'exact embedded WAV hash');
 }
 return reports;
}
// END_INDEPENDENT_ORACLE
function tone(frames,level){const b=Buffer.alloc(44+frames*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(48000,24);b.writeUInt32LE(96000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*2,40);for(let n=0;n<frames;n++)b.writeInt16LE((n%48<24?1:-1)*level,44+n*2);return b;}
const titles=['Primeiro quadro QA & imaginação','Segundo quadro QA < 3'];
async function upload(r,p,bytes,kind,mime){let x=await good(r,a,{action:'begin',operationId:id(),projectId:p.id,kind,mime,bytes:bytes.length,sha256:sha(bytes),authorization:'own',provenance:'Mídia própria QA não musical'});for(let offset=0;offset<bytes.length;offset+=256*1024)x=await good(r,a,{action:'append',assetId:x.id,offset,data:bytes.subarray(offset,offset+256*1024).toString('base64')});return good(r,a,{action:'complete',assetId:x.id});}
async function original(r,x){const pieces=[];for(let offset=0;offset<x.bytes;offset+=256*1024){const length=Math.min(256*1024,x.bytes-offset),p=await good(r,a,{action:'read',assetId:x.id,offset,length});assert.equal(p.sha256,x.sha256);assert.equal(p.offset,offset);pieces.push(Buffer.from(p.data,'base64'));assert.equal(pieces.at(-1).length,length)}return Buffer.concat(pieces);}
async function fixture(t,mode){const f=await setup(t);await f.profile();const p=await good(f.r,e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Apresentação fictícia QA',kind:'slides',age:'infantil-3',theme:'Imaginação',objectives:'Escuta',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
 const png=await readFile(new URL('./fixtures/arte-ficticia-qa.png',import.meta.url)),photo=await upload(f.r,p,png,'image','image/png'),character={id:id(),revision:1,name:'Personagem QA',description:'Fictício',style:'Próprio',approvedAssetId:photo.id};
 const bytes=mode==='global'?[tone(192000,1500)]:mode==='perSlide'?[tone(96000,3000),tone(96000,9000)]:[],audios=[];
 for(const b of bytes)audios.push(await upload(f.r,p,b,'audio','audio/wav'));
 const slides=titles.map((title,i)=>({id:id(),title,text:i===0?'Texto editável & seguro':'Pergunta fictícia?',imageAssetId:null,characterVersionId:character.id,videoAssetId:null,audioAssetId:mode==='perSlide'?audios[i].id:null,transition:i===1?'fade':'none',duration:2,question:''}));
 const tracks=mode==='global'?[{id:id(),assetId:audios[0].id,kind:'music',startMs:0,durationMs:4000,volume:100,fadeInMs:0,fadeOutMs:0,slideId:null,ducking:false}]:[];
 const q=await good(f.r,e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,slides,tracks,characters:[character]}});
 return {f,p:q,png,photo,audios,bytes};}
const start=(p,extra={})=>({action:'preparePresentation',operationId:id(),projectId:p.id,expectedRevision:p.revision,format:'pptx',readerProfile:'libreoffice-compatible',...extra});
async function reject(r,payload){const res=await r(e,payload);assert.ok([400,409,422].includes(res.status),'unexpected status '+res.status);}
async function readExport(r,x){assert.equal(x.status,'ready');assert.equal(x.format,'pptx');assert.match(x.sha256,/^[a-f0-9]{64}$/);assert.ok(x.bytes>0&&x.bytes<16*1024*1024);const parts=[];
 for(let offset=0;offset<x.bytes;offset+=256*1024){const length=Math.min(256*1024,x.bytes-offset),q=await good(r,e,{action:'readPresentation',exportId:x.id,offset,length});assert.equal(q.offset,offset);assert.equal(q.sha256,x.sha256);parts.push(Buffer.from(q.data,'base64'));assert.equal(parts.at(-1).length,length);}const b=Buffer.concat(parts);assert.equal(sha(b),x.sha256);return b;}
async function approved(r,p){return good(r,e,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:p.revision});}
for(const mode of ['none'])test('PPTX '+mode+': revisão aceita, textos editáveis distintos, relações/tempo local, hash e reabertura',async t=>{
 const s=await fixture(t,mode),r=s.f.r;await reject(r,start(s.p));const accepted=await approved(r,s.p),req=start(accepted),x=await good(r,e,req);
 const bytes=await readExport(r,x),expected={titles,photoSha:sha(s.png),...(mode==='global'?{globalSha:sha(s.bytes[0])}:{slideAudioShas:s.bytes.map(sha)})};
 inspectPresentation(bytes,expected);
 const replay=await good(r,e,req);assert.equal(replay.id,x.id);assert.equal(replay.sha256,x.sha256);
 await reject(r,{...req,format:'pdf'});await reject(r,start(accepted,{path:'../fora.pptx'}));
 await reject(r,{action:'readPresentation',exportId:x.id,offset:x.bytes,length:1});
 const latest=await good(r,e,{action:'get',projectId:s.p.id});assert.deepEqual(latest,accepted);
 const {r:rr}=await s.f.restart();assert.deepEqual(await good(rr,e,{action:'get',projectId:s.p.id}),accepted);
 assert.deepEqual(await readExport(rr,x),bytes);
 assert.deepEqual(await original(rr,s.photo),s.png);
 for(let i=0;i<s.audios.length;i++)assert.deepEqual(await original(rr,s.audios[i]),s.bytes[i]);
});
test('nova edição exige nova revisão e export cancelado não vira cópia entregue; original anterior permanece',async t=>{
 const s=await fixture(t,'perSlide'),r=s.f.r,accepted=await approved(r,s.p);
 await reject(r,start(accepted));await reject(r,start(accepted,{omitPerSlideAudioConfirmed:false}));
 const x=await good(r,e,start(accepted,{omitPerSlideAudioConfirmed:true}));const bytes=await readExport(r,x);
 inspectPresentation(bytes,{titles,photoSha:sha(s.png),slideAudioShas:[]});
 assert.ok(![...zipEntries(bytes).keys()].some(k=>/\.wav$/i.test(k)),'explicit omission contains no WAV');
 assert.deepEqual(await good(r,e,{action:'get',projectId:s.p.id}),accepted);
 // Consent/save-picker failure is not a project mutation; the local artifact
 // remains available for explicit retry, but no success claim for destination.
 const op=id(),c=await good(r,e,{action:'cancelPresentation',operationId:op,exportId:x.id});
 assert.equal(c.saved??false,false);assert.equal((await good(r,e,{action:'cancelPresentation',operationId:op,exportId:x.id})).saved??false,false);
 const edit=await good(r,e,{action:'save',operationId:id(),projectId:s.p.id,expectedRevision:accepted.revision,draft:{...accepted.draft,title:'Nova revisão não aceita'}});
 assert.equal(edit.reviewed,false);await reject(r,start(edit));await reject(r,start(accepted));
 assert.deepEqual(await good(r,e,{action:'getRevision',projectId:s.p.id,revision:accepted.revision}),accepted);
 assert.equal(sha(bytes),x.sha256);for(let i=0;i<s.audios.length;i++)assert.deepEqual(await original(r,s.audios[i]),s.bytes[i]);
});

// Successor migration oracle: historical v23 proof stays byte-for-byte intact.
// Here the actual source of each pre-target backup is independently opened,
// including direct v22→v24, not a copied filename or a re-labelled backup.
for(const version of [22,23])test('EC05 migration from actual v'+version+' preserves historical reviewed slide and restorable pre-v24 bytes',async t=>{
 const {mkdtemp,rm,readdir}=await import('node:fs/promises'),{join}=await import('node:path'),{tmpdir}=await import('node:os'),{DatabaseSync}=await import('node:sqlite');
 const {openDatabase,studioMigrations}=await import('../src/runtime/database.mjs'),{openPresentationStore}=await import('../src/modules/estudio2/presentation.mjs');
 const dir=await mkdtemp(join(tmpdir(),'ec05-migrate-'));t.after(()=>rm(dir,{recursive:true,force:true}));const projectId=id(),draft={title:'Histórico fictício',age:'infantil-3',kind:'slides',theme:'História',objectives:'Fictícios',scenes:[],tracks:[],characters:[],notes:'',materials:[],slides:[{id:id(),title:'Quadro histórico',text:'Texto histórico',imageAssetId:null,videoAssetId:null,characterVersionId:null,transition:'none',duration:4,audioAssetId:null,question:''}]},payload=JSON.stringify(draft);
 const historical=openDatabase(dir,{migrations:studioMigrations.slice(0,version)});
 assert.equal(historical.prepare('PRAGMA user_version').get().user_version,version);historical.prepare('INSERT INTO studio_projects VALUES(?,1,1,?)').run(projectId,payload);historical.prepare('INSERT INTO studio_revisions VALUES(?,1,1,?)').run(projectId,payload);historical.close();
 const store=openPresentationStore(dir);
 try{const x=store.handle({action:'preparePresentation',operationId:id(),projectId,expectedRevision:1,format:'pptx',readerProfile:'libreoffice-compatible'});assert.equal(x.status,'ready');assert.ok(x.bytes>0);}
 finally{store.close();}
 const backups=(await readdir(dir)).filter(n=>/^planejatech-before-v24-.*\.sqlite3$/.test(n));assert.equal(backups.length,1);
 const backupPath=join(dir,backups[0]),hash=sha(await readFile(backupPath)),backup=new DatabaseSync(backupPath,{readOnly:true});
 try{assert.equal(backup.prepare('PRAGMA user_version').get().user_version,version);assert.equal(backup.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.equal(backup.prepare('SELECT payload_json FROM studio_revisions WHERE project_id=?').get(projectId).payload_json,payload);assert.equal(backup.prepare("SELECT count(*) n FROM sqlite_master WHERE name='studio_presentation_exports'").get().n,0);}
 finally{backup.close();}
 assert.equal(sha(await readFile(backupPath)),hash);
 const active=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});try{assert.equal(studioMigrations.at(-1).version,24,'this pre-C01 transition fixture is bound to actual v24');assert.equal(active.prepare('PRAGMA user_version').get().user_version,24);assert.equal(active.prepare('SELECT payload_json FROM studio_projects WHERE id=?').get(projectId).payload_json,payload);assert.equal(active.prepare('SELECT count(*) n FROM studio_presentation_exports').get().n,1);assert.deepEqual(active.prepare('PRAGMA foreign_key_check').all(),[]);}finally{active.close();}
});

