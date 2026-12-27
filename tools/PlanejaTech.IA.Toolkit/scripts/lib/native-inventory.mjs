// Sealed P0 byte and assertion validator. No discovery, execution, filesystem
// resolution or host attestation. The explicit caller controls the stdin pipe.
import { createHash } from 'node:crypto';
const PE_MAX=128*1024*1024, MANIFEST_MAX=256*1024, MAX_ENTRIES=40;
const PROFILE='native-tool-inventory-pe-v1';
const DIGEST=/^[a-f0-9]{64}$/;
const ARCH=['x86','x64','arm64'];
const MACHINE=new Map([[0x14c,'x86'],[0x8664,'x64'],[0xaa64,'arm64']]);
const CATALOG=Object.freeze({
  'msvc-cl':{root_id:'visual-studio-tools',kind:'pe',version:'toolset_version'},
  'msvc-link':{root_id:'visual-studio-tools',kind:'pe',version:'toolset_version'},
  'windows-sdk':{root_id:'windows-kits',kind:'set',version:'sdk_version'},
  ffprobe:{root_id:'registered-media-tools',kind:'pe',version:'package_version'},
  ffmpeg:{root_id:'registered-media-tools',kind:'pe',version:'package_version'}
});
const hash=b=>createHash('sha256').update(b).digest('hex');
const CATALOG_SHA=hash(JSON.stringify(CATALOG));
const fail=code=>{throw Object.assign(new Error('Evidência P0 rejeitada.'),{nativeInventoryReason:code});};
const require=(ok,code='invalid_metadata')=>{if(!ok)fail(code);};
const digest=v=>typeof v==='string'&&DIGEST.exec(v)?.[0]===v;
const numericVersion=v=>typeof v==='string'&&v.length<=23&&/^\d{1,5}(?:\.\d{1,5}){1,3}$/.exec(v)?.[0]===v;
const fixedVersion=v=>numericVersion(v)&&v.split('.').length===4&&v.split('.').every(p=>Number(p)<=65535);
const exactKeys=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const common=()=>({profile_id:PROFILE,mode:'metadata_only',execution:'not_performed',network_isolation:'not_asserted',qualification:'not_established',physical_host_adapter:'not_verified',signature_status:'not_checked'});
export function inspectNativePE(bytes,expectedHash){
  require(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=PE_MAX,'resource_limit');
  require(digest(expectedHash),'invalid_binding');
  const computed=hash(bytes);require(computed===expectedHash,'hash_mismatch');
  const check=(o,n,limit=bytes.length)=>require(Number.isSafeInteger(o)&&Number.isSafeInteger(n)&&o>=0&&n>=0&&o<=limit&&n<=limit-o);
  const u16=o=>{check(o,2);return bytes.readUInt16LE(o);};
  const u32=o=>{check(o,4);return bytes.readUInt32LE(o);};
  require(u16(0)===0x5a4d);const pe=u32(0x3c);
  require(pe>=0x40&&pe<=1024*1024);check(pe,24);require(u32(pe)===0x4550);
  const machine=MACHINE.get(u16(pe+4));require(machine,'unsupported_machine');
  const sections=u16(pe+6),optSize=u16(pe+20),opt=pe+24;
  require(sections>=1&&sections<=96);check(opt,optSize);
  const magic=u16(opt),plus=magic===0x20b;
  require((plus&&machine!=='x86')||(magic===0x10b&&machine==='x86'));
  const directoryStart=plus?112:96,numOffset=plus?108:92;
  require(optSize>=directoryStart&&optSize<=512);
  const count=u32(opt+numOffset);require(count<=16&&directoryStart+8*count<=optSize);
  const headerSize=u32(opt+60),table=opt+optSize;
  check(table,sections*40);require(headerSize>=table+sections*40&&headerSize<=bytes.length);
  const ranges=[];
  for(let i=0;i<sections;i++){
    const p=table+i*40,virtualSize=u32(p+8),va=u32(p+12),rawSize=u32(p+16),raw=u32(p+20),span=Math.max(virtualSize,rawSize);
    require(span>0&&va>=headerSize&&va+span<=0x100000000);
    if(rawSize){require(raw>=headerSize);check(raw,rawSize);}
    for(const x of ranges){require(va+span<=x.va||x.va+x.span<=va);if(rawSize&&x.rawSize)require(raw+rawSize<=x.raw||x.raw+x.rawSize<=raw);}
    ranges.push({va,span,rawSize,raw});
  }
  const map=(rva,size)=>{
    require(Number.isSafeInteger(rva)&&Number.isSafeInteger(size)&&rva>=0&&size>0&&rva+size<=0x100000000);
    const matches=ranges.filter(x=>rva>=x.va&&rva-x.va<=x.rawSize&&size<=x.rawSize-(rva-x.va));
    require(matches.length===1);
    const x=matches[0],offset=x.raw+(rva-x.va);check(offset,size);return offset;
  };
  const baseReport={...common(),file_sha256:computed,size_bytes:bytes.length,machine,file_version:null,product_version:null};
  const absent=()=>({...baseReport,status:'version_unverified',reason_code:'version_resource_absent'});
  if(count<=2)return absent();
  const resRva=u32(opt+directoryStart+16),resSize=u32(opt+directoryStart+20);
  if(!resRva&&!resSize)return absent();
  require(resRva&&resRva%4===0&&resSize>=16&&resSize<=16*1024*1024);
  const rbase=map(resRva,resSize),used=[],pending=new Set();require(rbase%4===0);
  const disjoint=(offset,size)=>{
    require(used.every(x=>offset+size<=x[0]||x[0]+x[1]<=offset));
    for(const child of pending)require(offset+size<=child||child+16<=offset);
  };
  const reserveChild=offset=>{
    check(offset,16,resSize);disjoint(offset,16);pending.add(offset);
  };
  const resourceRange=(offset,size,claim=false)=>{
    check(offset,size,resSize);
    // Consume precisely the selected parent pointer; retain every unvisited
    // sibling's minimum region as a reservation, not as validated contents.
    if(claim)require(pending.delete(offset));
    disjoint(offset,size);
    used.push([offset,size]);return rbase+offset;
  };
  const directory=(offset,claim=false)=>{
    check(offset,16,resSize);const p=rbase+offset,named=u16(p+12),ids=u16(p+14);
    // The scoped fixed-version parser supports numeric resource IDs only.
    // Named resource tables are conservatively unsupported, never "absent".
    require(named===0,'unsupported_resource_layout');
    require(ids>0&&ids<=1024);resourceRange(offset,16+8*ids,claim);
    const result=[],names=new Set();
    for(let i=0;i<ids;i++){
      const name=u32(p+16+8*i),target=u32(p+20+8*i),isDir=target>=0x80000000;
      const child=target%0x80000000;
      require(name<=65535&&!names.has(name));
      require(child%4===0);reserveChild(child);
      names.add(name);
      result.push({id:name,child,isDir});
    }
    return result;
  };
  const roots=directory(0);const version=roots.find(x=>x.id===16);
  if(!version)return absent();
  require(version.isDir);
  const names=directory(version.child,true);require(names.length===1&&names[0].isDir);
  const languages=directory(names[0].child,true);require(languages.length===1&&!languages[0].isDir);
  const data=resourceRange(languages[0].child,16,true),dataRva=u32(data),dataSize=u32(data+4);
  require(u32(data+12)===0&&dataRva%4===0&&dataSize>=92&&dataSize<=256*1024&&dataRva>=resRva&&dataRva-resRva<=resSize&&dataSize<=resSize-(dataRva-resRva));
  const v=resourceRange(dataRva-resRva,dataSize);require(v%4===0&&v===map(dataRva,dataSize));
  const len=u16(v),valueLen=u16(v+2),kind=u16(v+4);
  require(len>=92&&len<=dataSize&&dataSize-len<=3&&valueLen===52&&kind===0);
  require(bytes.subarray(v+len,v+dataSize).every(x=>x===0));
  const key=Buffer.from('VS_VERSION_INFO\0','utf16le');
  require(bytes.subarray(v+6,v+6+key.length).equals(key));
  const fixed=v+40;require(bytes.subarray(v+6+key.length,fixed).every(x=>x===0));
  require(u32(fixed)===0xfeef04bd&&u32(fixed+4)===0x10000);
  // The fixed numeric field is not a localized string. Any producer can
  // forge these bytes; it is not authenticity evidence. Children can carry
  // strings; never read or emit them; check top-level length/alignment.
  let cursor=92;
  while(cursor<len){
    const aligned=Math.ceil(cursor/4)*4;
    require(aligned<=len&&bytes.subarray(v+cursor,v+aligned).every(x=>x===0));
    if(aligned===len)break;
    require(len-aligned>=6);
    const childLen=u16(v+aligned);require(childLen>=6&&childLen<=len-aligned);
    cursor=aligned+childLen;
  }
  const versionAt=p=>[u32(p)>>>16,u32(p)&65535,u32(p+4)>>>16,u32(p+4)&65535].join('.');
  return {...baseReport,status:'metadata_observed',file_version:versionAt(fixed+8),product_version:versionAt(fixed+16)};
}

export function inspectNativeManifest(bytes,{manifestHash,contextHash,decisionHash,requirementsHash}={}){
  require(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=MANIFEST_MAX,'resource_limit');
  require([manifestHash,contextHash,decisionHash,requirementsHash].every(digest),'invalid_binding');
  const computed=hash(bytes);require(computed===manifestHash,'hash_mismatch');
  let value,text;
  try{
    // ignoreBOM true means preserve BOM and reject it, rather than silently stripping.
    text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    if(text.endsWith('\n'))text=text.slice(0,-1);
    value=JSON.parse(text);
    require(JSON.stringify(value)===text,'noncanonical_manifest');
  }catch{fail('noncanonical_manifest');}
  require(exactKeys(value,['schema_version','profile_id','context_sha256','decision_sha256','requirements_sha256','host','target','entries']),'invalid_manifest');
  require(value.schema_version===1&&value.profile_id===PROFILE,'invalid_manifest');
  require(value.context_sha256===contextHash&&value.decision_sha256===decisionHash&&value.requirements_sha256===requirementsHash,'binding_mismatch');
  for(const platform of [value.host,value.target])require(exactKeys(platform,['os','arch'])&&platform.os==='windows'&&ARCH.includes(platform.arch),'unsupported_platform');
  require(Array.isArray(value.entries)&&value.entries.length>0&&value.entries.length<=MAX_ENTRIES,'resource_limit');
  const ids=new Set(),counts=new Map(),out=[];
  const baseFields=['tool_id','root_id','candidate_logical_id','status'];
  for(const entry of value.entries){
    require(entry&&typeof entry.tool_id==='string'&&Object.hasOwn(CATALOG,entry.tool_id),'invalid_manifest');
    const def=CATALOG[entry.tool_id];
    const status=entry.status,observed=status==='metadata_observed';
    require(['metadata_observed','not_inspected','absent_in_inspected_roots','unreadable','access_denied','ambiguous','invalid_metadata','resource_limit','provenance_unverified','hash_mismatch','changed_during_read','version_unverified'].includes(status),'invalid_manifest');
    const fields=[...baseFields,def.version,...(observed?(def.kind==='pe'?['file_sha256','size_bytes','machine','file_version']:['set_sha256']):[])];
    require(exactKeys(entry,fields)&&entry.root_id===def.root_id&&numericVersion(entry[def.version]),'invalid_manifest');
    const target=def.kind==='set'?value.target.arch:value.host.arch+'/'+(entry.tool_id.startsWith('msvc-')?value.target.arch:value.host.arch);
    const logical=entry.tool_id+'/'+target+'/'+entry[def.version];
    require(entry.candidate_logical_id===logical&&!ids.has(logical),'invalid_manifest');
    ids.add(logical);
    const count=(counts.get(entry.tool_id)??0)+1;require(count<=8,'resource_limit');counts.set(entry.tool_id,count);
    if(observed&&def.kind==='pe')require(digest(entry.file_sha256)&&Number.isSafeInteger(entry.size_bytes)&&entry.size_bytes>0&&entry.size_bytes<=PE_MAX&&entry.machine===value.host.arch&&fixedVersion(entry.file_version),'invalid_manifest');
    if(observed&&def.kind==='set')require(digest(entry.set_sha256),'invalid_manifest');
    out.push({...entry,evidence_class:'assertion_only',provenance_status:'unverified',signature_status:'not_checked'});
  }
  require(out.reduce((sum,e)=>sum+(e.size_bytes??0),0)<=512*1024*1024,'resource_limit');
  return {...common(),status:'manifest_validated',manifest_sha256:computed,catalog_sha256:CATALOG_SHA,context_sha256:contextHash,decision_sha256:decisionHash,requirements_sha256:requirementsHash,host:value.host,target:value.target,entries:out,replay_protection:'binding_only_no_state',journal:[{stage:'manifest_hash_verified'},{stage:'context_decision_requirements_bound'},{stage:'logical_contract_validated'},{stage:'validation_complete'}]};
}

const REASONS=new Set(['invalid_metadata','unsupported_machine','unsupported_resource_layout','invalid_binding','hash_mismatch','resource_limit','noncanonical_manifest','invalid_manifest','binding_mismatch','unsupported_platform','stdin_unavailable','stdin_timeout','stdin_required']);
export function nativeInventoryFailure(error){
  const code=error?.nativeInventoryReason;
  return {...common(),status:'blocked',reason_code:REASONS.has(code)?code:'invalid_arguments',journal:[{stage:'validation_rejected'}]};
}
async function boundedStdin(stream,limit){
  return new Promise((resolve,reject)=>{
    const chunks=[];let size=0,done=false;
    const finish=(error)=>{if(done)return;done=true;clearTimeout(timer);stream.off('data',data);stream.off('end',end);stream.off('error',errorEvent);stream.pause();if(error){stream.destroy();reject(Object.assign(new Error('Evidência P0 rejeitada.'),{nativeInventoryReason:error.message}));}else resolve(Buffer.concat(chunks,size));};
    function data(chunk){if(!Buffer.isBuffer(chunk)||chunk.length>limit-size)return finish(new Error('resource_limit'));size+=chunk.length;chunks.push(chunk);}
    function end(){finish();}
    function errorEvent(){finish(new Error('stdin_unavailable'));}
    const timer=setTimeout(()=>finish(new Error('stdin_timeout')),5000);
    if(stream.isTTY)return finish(new Error('stdin_required'));
    stream.on('data',data);stream.once('end',end);stream.once('error',errorEvent);
  });
}
export async function nativeInventoryCommand(command,options,stream=process.stdin){
  const manifest=command==='native-inventory-check',keys=manifest?['manifest-sha256','context-sha256','decision-sha256','requirements-sha256']:['sha256'];
  require(exactKeys(options,keys)&&keys.every(k=>digest(options[k])),'invalid_binding');
  const b=await boundedStdin(stream,manifest?MANIFEST_MAX:PE_MAX);
  return manifest?inspectNativeManifest(b,{manifestHash:options['manifest-sha256'],contextHash:options['context-sha256'],decisionHash:options['decision-sha256'],requirementsHash:options['requirements-sha256']}):inspectNativePE(b,options.sha256);
}
