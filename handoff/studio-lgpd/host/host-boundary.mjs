// Host-only executable adapter to exact R2 C++ coordinator. Blocking pipe
// handles are deliberately confined to this Linux lab, not usable on Android.
import {spawn} from 'node:child_process';
import {readSync,writeSync} from 'node:fs';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
const line=(b)=>[b.mode,b.session,b.csrf,b.origin,b.release,b.terms,b.notice,b.flow,b.identity,b.revision,b.payload,b.operation,b.hostEpoch,b.releaseCode,b.releaseSource,b.releaseScope,b.termsVersion,b.noticeVersion].join(' ');
export async function createHostBoundary(){
 const p=spawn(fileURLToPath(new URL('./host-boundary-bin',import.meta.url)),[],{stdio:['pipe','pipe','ignore']});await once(p,'spawn');
 const input=p.stdin._handle,output=p.stdout._handle;input.setBlocking(true);output.setBlocking(true);
 // Synchronous exclusively owned pipes, no async listeners stealing bytes.
 p.stdout.pause();p.stdout._handle.readStop();
 const read=()=>{let s='';const byte=Buffer.alloc(1);while(s.length<32){if(readSync(output.fd,byte,0,1,null)!==1)throw Error('host_protocol');if(byte[0]===10)return s;s+=String.fromCharCode(byte[0]);}throw Error('host_protocol');};
 const rpc=(s,categorical=false)=>{if(typeof s!=='string'||s.length>4096||!/^[a-zA-Z0-9 ._:/-]+$/.test(s))throw Error('host_protocol');const bytes=Buffer.from(s+'\n');for(let i=0;i<bytes.length;)i+=writeSync(input.fd,bytes,i,bytes.length-i,null);const v=read();if(categorical){if(!['ack','pending','rejected','not_started','rolled_back','committed','none'].includes(v))throw Error('host_protocol');return v}if(v!=='yes'&&v!=='no')throw Error('host_protocol');return v==='yes'};
 if(read()!=='ready')throw Error('host_protocol');
 return {node:Object.freeze({holdJournalLock:path=>rpc('lockJournal '+Buffer.from(path,'utf8').toString('hex')),journalLockValid:()=>rpc('journalLockValid'),begin:(b,id)=>rpc('begin '+line(b)+' '+id),reserve:b=>rpc('reserve '+line(b)),guard:b=>rpc('guard '+line(b)),invalidate:op=>rpc('invalidate '+op),terminalStatus:op=>rpc('terminalStatus '+op,true),finish:(op,r)=>rpc('finish '+op+' '+r),readback:(op,v)=>rpc('readback '+op+' '+Number(v))}),ui:Object.freeze({mark:(id,v)=>rpc('mark '+id+' '+Number(v)),confirm:id=>rpc('confirm '+id),cancel:id=>rpc('cancel '+id),cancelResult:id=>rpc('cancelResult '+id,true)}),close:async()=>{const done=once(p,'exit');p.stdin.end('close\n');await done}};
}
