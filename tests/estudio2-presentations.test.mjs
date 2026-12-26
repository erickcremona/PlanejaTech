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
const start=(p,extra={})=>({action:'preparePresentation',operationId:id(),projectId:p.id,expectedRevision:p.revision,format:'pptx',...extra});
async function reject(r,payload){const res=await r(e,payload);assert.ok([400,409,422].includes(res.status),'unexpected status '+res.status);}
async function readExport(r,x){assert.equal(x.status,'ready');assert.equal(x.format,'pptx');assert.match(x.sha256,/^[a-f0-9]{64}$/);assert.ok(x.bytes>0&&x.bytes<16*1024*1024);const parts=[];
 for(let offset=0;offset<x.bytes;offset+=256*1024){const length=Math.min(256*1024,x.bytes-offset),q=await good(r,e,{action:'readPresentation',exportId:x.id,offset,length});assert.equal(q.offset,offset);assert.equal(q.sha256,x.sha256);parts.push(Buffer.from(q.data,'base64'));assert.equal(parts.at(-1).length,length);}const b=Buffer.concat(parts);assert.equal(sha(b),x.sha256);return b;}
async function approved(r,p){return good(r,e,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:p.revision});}
for(const mode of ['global','perSlide','none'])test('PPTX '+mode+': revisão aceita, textos editáveis distintos, relações/tempo local, hash e reabertura',async t=>{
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
 const s=await fixture(t,'perSlide'),r=s.f.r,accepted=await approved(r,s.p),x=await good(r,e,start(accepted));const bytes=await readExport(r,x);
 // Consent/save-picker failure is not a project mutation; the local artifact
 // remains available for explicit retry, but no success claim for destination.
 const op=id(),c=await good(r,e,{action:'cancelPresentation',operationId:op,exportId:x.id});
 assert.equal(c.saved??false,false);assert.equal((await good(r,e,{action:'cancelPresentation',operationId:op,exportId:x.id})).saved??false,false);
 const edit=await good(r,e,{action:'save',operationId:id(),projectId:s.p.id,expectedRevision:accepted.revision,draft:{...accepted.draft,title:'Nova revisão não aceita'}});
 assert.equal(edit.reviewed,false);await reject(r,start(edit));await reject(r,start(accepted));
 assert.deepEqual(await good(r,e,{action:'getRevision',projectId:s.p.id,revision:accepted.revision}),accepted);
 assert.equal(sha(bytes),x.sha256);for(let i=0;i<s.audios.length;i++)assert.deepEqual(await original(r,s.audios[i]),s.bytes[i]);
});

// Exact existing EC04 nonmusical diagnostic fixture, copied by hash; avoids adding an unowned fixture file.
const slideClip=()=>Buffer.from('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','base64');

test('vídeo autorizado de EC04 no slide, metadata real, bloqueio de ativos pendentes/inválidos e export externo não presumido',async t=>{
 const q=await fixture(t,'none'),{r}=q.f,raw=slideClip();assert.equal(sha(raw),'ecd8b40b4b9634e08fc5178b4a92bd410eeb85c248e55ed0958b6a7d10e3c466');
 const begin={action:'begin',operationId:id(),projectId:q.p.id,kind:'clip',mime:'video/webm',bytes:raw.length,sha256:sha(raw),authorization:'own',provenance:'Clipe próprio técnico EC04'};
 const rejectAsset=async input=>{const x=await r(a,input);assert.ok([400,409,422].includes(x.status),'invalid asset was accepted '+x.status)};
 await rejectAsset({...begin,authorization:'unknown'});await rejectAsset({...begin,kind:'image'});
 const pending=await good(r,a,{...begin,operationId:id()});
 const saveClip=x=>({action:'save',operationId:id(),projectId:q.p.id,expectedRevision:q.p.revision,draft:{...q.p.draft,slides:q.p.draft.slides.map((s,i)=>i===0?{...s,videoAssetId:x}:s)}});
 await reject(r,saveClip(pending.id));await reject(r,saveClip(q.photo.id));await reject(r,saveClip(id()));
 // Malformed content with correct declared SHA/MIME must still fail parser.
 const invalid=Buffer.from('Not a WebM container');const bad=await good(r,a,{...begin,operationId:id(),bytes:invalid.length,sha256:sha(invalid)});
 await good(r,a,{action:'append',assetId:bad.id,offset:0,data:invalid.toString('base64')});
 await rejectAsset({action:'complete',assetId:bad.id});await reject(r,saveClip(bad.id));
 assert.deepEqual(await good(r,e,{action:'get',projectId:q.p.id}),q.p);
 const clip=await upload(r,q.p,raw,'clip','video/webm');
 assert.equal(clip.sha256,sha(raw));assert.equal(clip.status,'ready');assert.equal(clip.validation,'structural');
 assert.equal(clip.videoCodec,'vp8');assert.equal(clip.audioCodec,'opus');assert.equal(clip.width,320);assert.equal(clip.height,180);assert.ok(clip.durationMs>=1900&&clip.durationMs<=2100);assert.ok(clip.frameCount>0);
 const saved=await good(r,e,saveClip(clip.id));assert.equal(saved.draft.slides[0].videoAssetId,clip.id);assert.equal(saved.reviewed,false);
 await reject(r,start(saved));const accepted=await approved(r,saved);
 // In this approved external-reader profile video support is unproved.
 // Default PPTX must refuse rather than silently discard visible/aural media.
 await reject(r,start(accepted));
 const {r:rr}=await q.f.restart();assert.deepEqual(await good(rr,e,{action:'get',projectId:q.p.id}),accepted);
 assert.deepEqual(await original(rr,clip),raw);assert.equal((await good(rr,a,{action:'inspect',assetId:clip.id})).sha256,sha(raw));
});

test('seleção de áudio de slides é global OU por slide: salvar modo exclusivo, mistura não autorizada não muda revisão',async t=>{
 const q=await fixture(t,'global'),{r}=q.f;
 const localBytes=tone(96000,3000),local=await upload(r,q.p,localBytes,'audio','audio/wav');
 const localSlides=q.p.draft.slides.map((s,i)=>i===0?{...s,audioAssetId:local.id}:s);
 const save=draft=>({action:'save',operationId:id(),projectId:q.p.id,expectedRevision:q.p.revision,draft});
 // Scope explicitly offers global OR slide; no implicit overlapping choice.
 await reject(r,save({...q.p.draft,slides:localSlides}));
 assert.deepEqual(await good(r,e,{action:'get',projectId:q.p.id}),q.p);
 const localOnly=await good(r,e,save({...q.p.draft,tracks:[],slides:localSlides}));
 assert.equal(localOnly.draft.tracks.length,0);assert.equal(localOnly.draft.slides[0].audioAssetId,local.id);
 assert.deepEqual(await original(r,q.audios[0]),q.bytes[0]);assert.deepEqual(await original(r,local),localBytes);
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
 try{const x=store.handle({action:'preparePresentation',operationId:id(),projectId,expectedRevision:1,format:'pptx'});assert.equal(x.status,'ready');assert.ok(x.bytes>0);}
 finally{store.close();}
 const backups=(await readdir(dir)).filter(n=>/^planejatech-before-v24-.*\.sqlite3$/.test(n));assert.equal(backups.length,1);
 const backupPath=join(dir,backups[0]),hash=sha(await readFile(backupPath)),backup=new DatabaseSync(backupPath,{readOnly:true});
 try{assert.equal(backup.prepare('PRAGMA user_version').get().user_version,version);assert.equal(backup.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.equal(backup.prepare('SELECT payload_json FROM studio_revisions WHERE project_id=?').get(projectId).payload_json,payload);assert.equal(backup.prepare("SELECT count(*) n FROM sqlite_master WHERE name='studio_presentation_exports'").get().n,0);}
 finally{backup.close();}
 assert.equal(sha(await readFile(backupPath)),hash);
 const active=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});try{assert.equal(active.prepare('PRAGMA user_version').get().user_version,24);assert.equal(active.prepare('SELECT payload_json FROM studio_projects WHERE id=?').get(projectId).payload_json,payload);assert.equal(active.prepare('SELECT count(*) n FROM studio_presentation_exports').get().n,1);assert.deepEqual(active.prepare('PRAGMA foreign_key_check').all(),[]);}finally{active.close();}
});

// Existing single-teacher media library explicitly shares ready assets via
// saved references. An export must authorize exactly its reviewed revision,
// never arbitrary caller-supplied asset IDs or all media owned by source.
for(const mode of ['global','perSlide'])test('PPTX cópia '+mode+': mídia compartilhada somente por referências da revisão aprovada',async t=>{
 const q=await fixture(t,mode),{r}=q.f,source=await approved(r,q.p),originalExport=await good(r,e,start(source)),originalBytes=await readExport(r,originalExport);
 const unrelated=await good(r,e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{...source.draft,title:'Outro projeto QA',slides:[],characters:[],tracks:[]}});
 const alienBytes=tone(96000,12345),alien=await upload(r,unrelated,alienBytes,'audio','audio/wav');
 const unusedBytes=tone(96000,23456),unused=await upload(r,source,unusedBytes,'audio','audio/wav');
 const cp=await good(r,e,{action:'duplicate',operationId:id(),projectId:id(),sourceId:source.id,sourceRevision:source.revision});assert.equal(cp.reviewed,false);
 assert.deepEqual(cp.draft.slides,source.draft.slides);assert.deepEqual(cp.draft.characters,source.draft.characters);assert.deepEqual(cp.draft.tracks,source.draft.tracks);
 await reject(r,start(cp));const accepted=await approved(r,cp);
 // Confirm the existing media-library membership before export; no mutation
 // of owner, IDs, authorization or lineage is necessary.
 const list=await good(r,a,{action:'list',projectId:cp.id});assert.ok(list.some(x=>x.id===q.photo.id&&x.sha256===sha(q.png)));
 for(const x of q.audios)assert.ok(list.some(y=>y.id===x.id&&y.sha256===x.sha256));
 assert.ok(!list.some(x=>[alien.id,unused.id].includes(x.id)));
 for(const malicious of [{assetId:alien.id},{assetIds:[unused.id]},{sourceId:unrelated.id},{sourceRevision:1}])await reject(r,start(accepted,malicious));
 const req=start(accepted),copy=await good(r,e,req),bytes=await readExport(r,copy);
 assert.notEqual(copy.id,originalExport.id);
 const proof={titles,photoSha:sha(q.png),...(mode==='global'?{globalSha:sha(q.bytes[0])}:{slideAudioShas:q.bytes.map(sha)})};
 inspectPresentation(originalBytes,proof);inspectPresentation(bytes,proof);
 for(const b of zipEntries(bytes).values()){assert.notEqual(sha(b),sha(alienBytes));assert.notEqual(sha(b),sha(unusedBytes));}
 await reject(r,{action:'readPresentation',exportId:copy.id,offset:0,length:1,assetId:alien.id});
 const {r:rr}=await q.f.restart();
 assert.deepEqual(await good(rr,e,{action:'get',projectId:source.id}),source);
 assert.deepEqual(await good(rr,e,{action:'getRevision',projectId:source.id,revision:source.revision}),source);
 assert.deepEqual(await good(rr,e,{action:'get',projectId:cp.id}),accepted);
 assert.deepEqual(await good(rr,e,req),copy);
 assert.deepEqual(await readExport(rr,copy),bytes);assert.deepEqual(await readExport(rr,originalExport),originalBytes);
 assert.deepEqual(await original(rr,q.photo),q.png);
 for(let i=0;i<q.audios.length;i++)assert.deepEqual(await original(rr,q.audios[i]),q.bytes[i]);
 assert.deepEqual(await original(rr,alien),alienBytes);assert.deepEqual(await original(rr,unused),unusedBytes);
 for(const asset of [q.photo,...q.audios,alien,unused])assert.deepEqual(await good(rr,a,{action:'inspect',assetId:asset.id}),asset);
});

// Historical v23 used both fields legitimately. Seed real additive v23
// SQLite schema, exact canonical PCM originals and historical draft records;
// start the actual upgraded API, never alter the stored original to bypass
// the new mode rule. The prior implementation was additionally replayed
// separately against actual old API in the diagnostic package.
test('PPTX histórico misto v23 é lido, copiado e revisado sem perda; reprodução/exportação exige resolução explícita',async t=>{
 const {mkdtemp,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const {openDatabase,studioMigrations}=await import('../src/runtime/database.mjs'),{startLocalApplication}=await import('../src/runtime/local-app.mjs');
 const dir=await mkdtemp(join(tmpdir(),'ec05-legacy-mixed-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true});});
 const sourceId=id(),globalId=id(),localId=id(),g=tone(192000,1500),l=tone(96000,9000);
 const draft={title:'Apresentação histórica',kind:'slides',age:'infantil-3',theme:'Imaginação',objectives:'Escuta',scenes:[],characters:[],materials:[],slides:[{id:id(),title:'Quadro misto histórico',text:'Texto preservado',imageAssetId:null,videoAssetId:null,characterVersionId:null,transition:'none',duration:2,audioAssetId:localId,question:''}],tracks:[{id:id(),assetId:globalId,kind:'music',startMs:0,durationMs:4000,volume:100,fadeInMs:0,fadeOutMs:0,slideId:null,ducking:false}]};
 const legacy=openDatabase(dir,{migrations:studioMigrations.slice(0,23)});
 try{
  assert.equal(legacy.prepare('PRAGMA user_version').get().user_version,23);
  const payload=JSON.stringify(draft);legacy.prepare('INSERT INTO studio_projects VALUES(?,1,1,?)').run(sourceId,payload);legacy.prepare('INSERT INTO studio_revisions VALUES(?,1,1,?)').run(sourceId,payload);
  const insert=legacy.prepare("INSERT INTO studio_assets(id,project_id,kind,mime,byte_count,sha256,authorization,provenance,status,received,duration_ms) VALUES(?,?,'audio','audio/wav',?,?,'own','Calibração própria não musical histórica','ready',?,?)");
  for(const [asset,b,ms] of [[globalId,g,4000],[localId,l,2000]]){insert.run(asset,sourceId,b.length,sha(b),b.length,ms);legacy.prepare('INSERT INTO studio_asset_chunks VALUES(?,?,?)').run(asset,0,b);}
  assert.deepEqual(legacy.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{legacy.close();}
 app=await startLocalApplication({dataDirectory:dir});const base=app.address;
 const session=await fetch(base+'/session',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});const {sessionToken,csrfToken}=await session.json();
 const r=(path,data)=>fetch(base+path,{method:'POST',headers:{Origin:base,'Content-Type':'application/json','Authorization':'Bearer '+sessionToken,'X-CSRF-Token':csrfToken},body:JSON.stringify(data)});
 await good(r,'/api/profile',{operationId:id(),expectedRevision:0,fullName:'Docente QA Fictício',displayName:'QA',role:'Docente',registration:'',includeRegistration:false});
 const source={id:sourceId,revision:1,reviewed:true,draft};assert.deepEqual(await good(r,e,{action:'get',projectId:sourceId}),source);
 await reject(r,start(source));assert.deepEqual(await approved(r,source),source);
 const duplicate=await good(r,e,{action:'duplicate',operationId:id(),projectId:id(),sourceId,sourceRevision:1});assert.equal(duplicate.reviewed,false);
 assert.deepEqual(duplicate.draft,{...draft,title:draft.title+' — cópia'});await reject(r,start(duplicate));
 const copyApproved=await approved(r,duplicate);assert.equal(copyApproved.reviewed,true);await reject(r,start(copyApproved));
 const save=(p,draft)=>({action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft});
 await reject(r,save(copyApproved,{...copyApproved.draft,title:'Mudança sem resolução explícita'}));await reject(r,save(source,{...source.draft,title:'Outra mudança sem resolução'}));
 assert.deepEqual(await good(r,e,{action:'get',projectId:copyApproved.id}),copyApproved);
 const resolved=await good(r,e,save(copyApproved,{...copyApproved.draft,tracks:[]}));assert.equal(resolved.reviewed,false);await reject(r,start(resolved));
 const resolvedApproved=await approved(r,resolved),exp=await good(r,e,start(resolvedApproved)),z=zipEntries(await readExport(r,exp));
 const embedded=[...z].filter(([name])=>name.endsWith('.wav')).map(([,b])=>sha(b));assert.deepEqual(embedded,[sha(l)]);
 assert.deepEqual(await good(r,e,{action:'get',projectId:sourceId}),source);assert.deepEqual(await good(r,e,{action:'getRevision',projectId:copyApproved.id,revision:1}),copyApproved);
 for(const [asset,b] of [[globalId,g],[localId,l]]){const x=await good(r,a,{action:'inspect',assetId:asset});assert.equal(x.projectId,sourceId);assert.equal(x.authorization,'own');assert.equal(x.sha256,sha(b));assert.deepEqual(await original(r,x),b);}
});

// Browser-side loader with real API, same approved revision and shared asset
// boundary as PPTX. No mocked asset loader, no new backend permission.
test('PPTX cópia também carrega mídias efetivas para modo aula/impressão sem acesso a ativos arbitrários',async t=>{
 const s=await fixture(t,'perSlide'),{r}=s.f,source=await approved(r,s.p);
 const cp=await good(r,e,{action:'duplicate',operationId:id(),projectId:id(),sourceId:source.id,sourceRevision:source.revision}),accepted=await approved(r,cp);
 const unused=await upload(r,source,tone(96000,12345),'audio','audio/wav'),post=(path,input)=>good(r,path,input),signal=new AbortController().signal;
 const {presentationAssetBlob}=await import('../frontend/src/studio2/presentation-media.mjs');
 for(const [asset,b,kind] of [[s.photo,s.png,'image'],...s.audios.map((x,i)=>[x,s.bytes[i],'audio'])]){
  const blob=await presentationAssetBlob(post,asset.id,accepted,kind,signal);assert.deepEqual(Buffer.from(await blob.arrayBuffer()),b);
 }
 await assert.rejects(presentationAssetBlob(post,unused.id,accepted,'audio',signal));
 await assert.rejects(presentationAssetBlob(post,s.photo.id,accepted,'audio',signal));
 await assert.rejects(presentationAssetBlob(post,s.photo.id,{...accepted,reviewed:false},'image',signal));
 assert.deepEqual(await good(r,e,{action:'get',projectId:source.id}),source);assert.deepEqual(await good(r,e,{action:'get',projectId:cp.id}),accepted);
});

test('PPTX e impressão: imagem PNG autorizada decodificável sob CSP real sem abrir blob em img-src',async t=>{
 const q=await fixture(t,'none'),{r}=q.f,approvedProject=await approved(r,q.p),post=(path,input)=>good(r,path,input),signal=new AbortController().signal;
 const {presentationAssetBlob,presentationImageSource}=await import('../frontend/src/studio2/presentation-media.mjs');
 const blob=await presentationAssetBlob(post,q.photo.id,approvedProject,'image',signal);
 const response=await fetch(q.f.base+'/');const csp=response.headers.get('content-security-policy');assert.ok(csp);
 const directive=csp.split(';').map(x=>x.trim()).find(x=>x.startsWith('img-src '));assert.equal(directive,"img-src 'self' data:");
 const src=await presentationImageSource(blob,signal);
 assert.ok(src.startsWith('data:image/png;base64,'));assert.equal(new URL(src).protocol,'data:');
 assert.deepEqual(Buffer.from(src.split(',')[1],'base64'),q.png);
 await assert.rejects(presentationImageSource(new Blob([q.png],{type:'image/svg+xml'}),signal));
 await assert.rejects(presentationImageSource(new Blob([Buffer.alloc(8*1024*1024+1)],{type:'image/png'}),signal));
 await assert.rejects(presentationImageSource(new Blob([Buffer.alloc(33)],{type:'image/png'}),signal));
 const aborted=new AbortController();aborted.abort();await assert.rejects(presentationImageSource(blob,aborted.signal));
 assert.deepEqual(await original(r,q.photo),q.png);
});
