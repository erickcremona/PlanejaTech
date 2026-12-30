// Separate C02 successor lab under C01 durable intent routes; original frozen test untouched.
// Independent structural ZIP/XML/media oracle below is byte-identical.
// Historical ZIP/XML oracle extracted verbatim; source remains unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,posix} from 'node:path';
import {inflateRawSync,crc32} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {openPresentationStore} from '../src/modules/estudio2/presentation.mjs';
const id=()=>randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex');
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
const fixtures=[
 ['global-asset1.png','3bf5e93ec97017d07d55e3165c05d0eaf745aefb285b578cc665807c95a79b8a'],
 ['perSlide-asset2.wav','67c37607213190aff085652616cac965a3a9256e29884e356f01284c3e47e3da'],
 ['perSlide-asset3.wav','e467738325682e3c1a5db7fa03e321156b8153a9a6e3909d39c9063447debccc']
].map(([name,hash])=>{const b=readFileSync(new URL('./fixtures/ec05-profile-r3/'+name,import.meta.url));assert.equal(sha(b),hash);return b;});
const titles=['Primeiro quadro QA & imaginação','Segundo quadro QA < 3'];
const compat={readerProfile:'libreoffice-compatible'};
const omit={...compat,omitPerSlideAudioConfirmed:true};
function fixture(t,mode='perSlide'){
 const dir=mkdtempSync(join(tmpdir(),'ec05-offline-preflight-'));let store; t.after(()=>{store?.close();rmSync(dir,{recursive:true,force:true});});
 const project=id(),photo=id(),audio=[id(),id()];
 const slides=titles.map((title,i)=>({id:id(),title,text:i===0?'Texto editável & seguro':'Pergunta fictícia?',imageAssetId:photo,characterVersionId:null,videoAssetId:null,audioAssetId:mode==='perSlide'?audio[i]:null,transition:i===1?'fade':'none',duration:2,question:''}));
 const draft={title:'Apresentação prospectiva QA',kind:'slides',age:'infantil-3',theme:'Imaginação',objectives:'Escuta',scenes:[],slides,tracks:[],characters:[],materials:[]};
 const db=openDatabase(dir,{migrations:studioMigrations});
 try{
  const payload=JSON.stringify(draft);db.prepare('INSERT INTO studio_projects VALUES(?,1,1,?)').run(project,payload);db.prepare('INSERT INTO studio_revisions VALUES(?,1,1,?)').run(project,payload);
  const insert=db.prepare("INSERT INTO studio_assets(id,project_id,kind,mime,byte_count,sha256,authorization,provenance,status,received,duration_ms) VALUES(?,?,?,?,?,?,'own','Mídia técnica fictícia preservada','ready',?,?)");
  const put=(asset,b,kind,mime,ms)=>{insert.run(asset,project,kind,mime,b.length,sha(b),b.length,ms);db.prepare('INSERT INTO studio_asset_chunks VALUES(?,?,?)').run(asset,0,b);};
  put(photo,fixtures[0],'image','image/png',null);
  if(mode==='perSlide')for(let i=0;i<2;i++)put(audio[i],fixtures[i+1],'audio','audio/wav',2000);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{db.close();}
 store=openPresentationStore(dir);
 const snapshot=()=>{
  const ro=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});
  try{
   const tables=['studio_projects','studio_revisions','studio_assets','studio_asset_chunks','studio_presentation_exports','operations','studio_presentation_intents','studio_presentation_slot'];
   return Object.fromEntries(tables.map(table=>[table,ro.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()]));
  }finally{ro.close();}
 };
 const request=(fields={})=>({action:'reservePresentationIntent',intentId:id(),expectedGeneration:store.handle({action:'presentationIntentStatus'}).generation,projectId:project,expectedRevision:1,format:'pptx',...fields});
 const prepare=req=>store.handle({action:'prepareReservedPresentation',intentId:req.intentId,expectedGeneration:req.expectedGeneration});
 const exportRead=(out,req)=>{let pieces=[];for(let off=0;off<out.bytes;off+=256*1024){const len=Math.min(256*1024,out.bytes-off),p=store.handle({action:'readReservedPresentation',intentId:req.intentId,expectedGeneration:req.expectedGeneration,exportId:out.id,offset:off,length:len});assert.equal(p.sha256,out.sha256);assert.equal(p.offset,off);const b=Buffer.from(p.data,'base64');assert.equal(b.length,len);pieces.push(b);}const bytes=Buffer.concat(pieces);assert.equal(sha(bytes),out.sha256);return bytes;};
 return {snapshot,request,prepare,exportRead,call:x=>store.handle(x)};
}
const rejected=(f,fields)=>{
 const before=f.snapshot();
 assert.throws(()=>f.call(f.request(fields)),{code:'validation_error'});
 assert.deepEqual(f.snapshot(),before,'denied request must not mutate any source/export/receipt');
};
const fields=[
 ['missing profile',{}],['standard unqualified individual',{readerProfile:'standard'}],['unknown',{readerProfile:'not-qualified'}],
 ['null',{readerProfile:null}],['array',{readerProfile:[]}],['numeric',{readerProfile:1}],['record',{readerProfile:{}}],
 ['case',{readerProfile:'Libreoffice-compatible'}],['space',{readerProfile:'libreoffice-compatible '}],
 ['no consent',compat],['false',{...compat,omitPerSlideAudioConfirmed:false}],['string',{...compat,omitPerSlideAudioConfirmed:'true'}],
 ['numeric consent',{...compat,omitPerSlideAudioConfirmed:1}],['null consent',{...compat,omitPerSlideAudioConfirmed:null}],
 ['video-only consent',{...compat,videoOmission:true}],['extra after consent',{...omit,extra:'deny'}]
];
for(const [name,fieldsValue] of fields)test('EC05 C02-S3/S6 '+name+' denies before writes',t=>rejected(fixture(t),fieldsValue));
// Test-only media closure. An unused OOXML Default declaration is not a
// payload; every actual non-metadata part must have a resolved content type.
// Declared type alone is insufficient: every retained image byte must match
// the exact authorised fixture and no opaque/unknown binary part is permitted.
function assertOnlyApprovedImageMedia(z){
 const NS_CT='http://schemas.openxmlformats.org/package/2006/content-types';
 const ct=parseXml(z.get('[Content_Types].xml'));assert.equal(ct.local,'Types');assert.equal(ct.ns,NS_CT);
 const defaults=new Map(),overrides=new Map();
 for(const child of ct.children){
  assert.equal(child.ns,NS_CT);
  const type=child.a.get('ContentType');assert.equal(typeof type,'string');assert.ok(type);
  if(child.local==='Default'){
   const ext=child.a.get('Extension');assert.match(ext,/^[a-z0-9]+$/i);const key=ext.toLowerCase();
   assert.ok(!defaults.has(key),'duplicate default');defaults.set(key,type);
  }else{
   assert.equal(child.local,'Override');const name=child.a.get('PartName');
   assert.ok(name?.startsWith('/')&&z.has(name.slice(1))&&!overrides.has(name.slice(1)),'invalid/duplicate override');
   overrides.set(name.slice(1),type);
  }
 }
 const seen=[];
 for(const [name,b] of z){
  assert.ok(!(b.subarray(0,4).toString('ascii')==='RIFF'&&b.subarray(8,12).toString('ascii')==='WAVE'),'WAV magic in any part');
  if(name==='[Content_Types].xml')continue;
  const ext=name.split('.').at(-1).toLowerCase(),type=overrides.get(name)??defaults.get(ext);
  assert.equal(typeof type,'string','part requires resolved content type');
  assert.doesNotMatch(type,/^(?:audio|video)\//i,'audio/video MIME in actual part');
  if(name.toLowerCase().startsWith('ppt/media/')||type.toLowerCase().startsWith('image/')){
   assert.ok(name.startsWith('ppt/media/')&&type==='image/png','only approved PNG media');
   assert.equal(sha(b),sha(fixtures[0]),'retained image not the approved source bytes');seen.push(name);
  }else{
   assert.ok(type==='application/vnd.openxmlformats-package.relationships+xml'||/^application\/vnd\.openxmlformats-officedocument\.presentationml\.(?:presentation\.main|slide|slideMaster|slideLayout)\+xml$/.test(type),'unexpected opaque part');
   parseXml(b);
  }
  for(const wav of fixtures.slice(1))assert.notEqual(sha(b),sha(wav),'no omitted individual audio even as orphan');
 }
 assert.ok(seen.length>0,'retained image must exist');
}
// Independent small stored ZIP generator for adversarial test inputs only;
// no writer import, no product audio generation or reader. CRC and local/CD
// offsets are verified by the unchanged independent ZIP reader above.
function syntheticZip(parts){
 const local=[],central=[];let offset=0;
 for(const [name,b] of parts){
  const n=Buffer.from(name),c=crc32(b),l=Buffer.alloc(30),d=Buffer.alloc(46);
  l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt32LE(c,14);l.writeUInt32LE(b.length,18);l.writeUInt32LE(b.length,22);l.writeUInt16LE(n.length,26);
  d.writeUInt32LE(0x02014b50);d.writeUInt16LE(20,4);d.writeUInt16LE(20,6);d.writeUInt32LE(c,16);d.writeUInt32LE(b.length,20);d.writeUInt32LE(b.length,24);d.writeUInt16LE(n.length,28);d.writeUInt32LE(offset,42);
  local.push(l,n,b);central.push(d,n);offset+=l.length+n.length+b.length;
 }
 const cd=Buffer.concat(central),e=Buffer.alloc(22);e.writeUInt32LE(0x06054b50);e.writeUInt16LE(parts.length,8);e.writeUInt16LE(parts.length,10);e.writeUInt32LE(cd.length,12);e.writeUInt32LE(offset,16);
 return Buffer.concat([...local,cd,e]);
}
function syntheticMedia(extra=[],decl=''){
 const ct=Buffer.from('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png"/><Default Extension="wav" ContentType="audio/wav"/>'+decl+'</Types>');
 return zipEntries(syntheticZip([['[Content_Types].xml',ct],['ppt/media/approved.png',fixtures[0]],...extra]));
}
test('oracle independent positive: exact image bytes, unused default WAV not a payload',()=>assertOnlyApprovedImageMedia(syntheticMedia()));
test('oracle adversarial ZIP rejects renamed historical WAV with PNG MIME',()=>assert.throws(()=>assertOnlyApprovedImageMedia(syntheticMedia([['ppt/media/renamed.png',fixtures[1]]])),/WAV magic/));
test('oracle adversarial ZIP rejects substituted opaque media even with PNG MIME',()=>assert.throws(()=>assertOnlyApprovedImageMedia(syntheticMedia([['ppt/media/orphan.png',Buffer.from('synthetic opaque fixture')]])),/not the approved source bytes/));
test('oracle adversarial ZIP rejects audio override on exact image outside media',()=>assert.throws(()=>assertOnlyApprovedImageMedia(syntheticMedia([['ppt/orphan.bin',fixtures[0]]],'<Override PartName="/ppt/orphan.bin" ContentType="audio/ogg"/>')),/audio\/video MIME/));
test('oracle adversarial ZIP rejects opaque unapproved binary outside media',()=>assert.throws(()=>assertOnlyApprovedImageMedia(syntheticMedia([['ppt/orphan.bin',Buffer.from('synthetic opaque fixture')]],'<Default Extension="bin" ContentType="application/octet-stream"/>')),/unexpected opaque part/));
test('oracle adversarial ZIP rejects unknown type on media part',()=>assert.throws(()=>assertOnlyApprovedImageMedia(syntheticMedia([['ppt/media/orphan.bin',fixtures[0]]],'<Default Extension="bin" ContentType="application/octet-stream"/>')),/only approved PNG/));
function positive(f,options){
 const before=f.snapshot(),request=f.request(options),reserved=f.call(request);assert.equal(reserved.status,'reserved');assert.equal(reserved.current,true);assert.equal(reserved.manifest,undefined);const ready=f.prepare(request),out=ready.manifest;assert.equal(out.format,'pptx');assert.equal(out.status,'ready');
 const bytes=f.exportRead(out,request),z=zipEntries(bytes);
 inspectPresentation(bytes,{titles,photoSha:sha(fixtures[0]),slideAudioShas:[]});
 assertOnlyApprovedImageMedia(z);
 for(const i of [1,2]){const xml=parseXml(z.get('ppt/slides/slide'+i+'.xml'));const transitions=all(xml,'transition',NS_P);assert.equal(transitions.length,1);assert.equal(transitions[0].a.get('advTm'),'2000');assert.equal(all(transitions[0],'cut',NS_P).length,1);assert.equal(all(transitions[0],'fade',NS_P).length,0);assert.match(all(xml,'t',NS_A).map(x=>x.text).join(' '),i===1?/Texto editável & seguro/:/Pergunta fictícia\?/);}
 const after=f.snapshot();for(const k of ['studio_projects','studio_revisions','studio_assets','studio_asset_chunks'])assert.deepEqual(after[k],before[k]);
 assert.equal(after.studio_presentation_exports.length,before.studio_presentation_exports.length+1);assert.deepEqual(after.operations,before.operations,'durable slot does not consume generic operation receipt');assert.equal(after.studio_presentation_intents.length,before.studio_presentation_intents.length+1);assert.equal(after.studio_presentation_intents[0].status,'ready');assert.equal(after.studio_presentation_intents[0].export_id,out.id);assert.equal(after.studio_presentation_slot[0].active_intent_id,request.intentId);
 assert.deepEqual(f.call(request),ready);assert.deepEqual(f.prepare(request),ready);assert.deepEqual(f.snapshot(),after);assert.deepEqual(f.exportRead(out,request),bytes);assert.throws(()=>f.call({action:'readPresentation',exportId:out.id,offset:0,length:1}));assert.throws(()=>f.call({action:'cancelPresentation',operationId:id(),exportId:out.id}));assert.deepEqual(f.snapshot(),after);
 assert.throws(()=>f.call({...request,readerProfile:'standard'}),{code:'operation_conflict'});assert.deepEqual(f.snapshot(),after);
 if(options.omitPerSlideAudioConfirmed){const missing={...request};delete missing.omitPerSlideAudioConfirmed;assert.throws(()=>f.call(missing),{code:'operation_conflict'});assert.deepEqual(f.snapshot(),after);assert.throws(()=>f.call({...request,omitPerSlideAudioConfirmed:false}),{code:'operation_conflict'});assert.deepEqual(f.snapshot(),after);}
}
test('EC05 C02-S2/S4 silent compatible structural copy',t=>positive(fixture(t,'none'),compat));
test('EC05 C02-S2/S4 consented omission structure source preservation and exact replay',t=>positive(fixture(t),omit));
