import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

// These immutable bytes are the approved homologation draft, not public legal
// documents. A new draft/version must preserve the earlier document history.
function document(file){
 const bytes=readFileSync(new URL('./documents/'+file,import.meta.url));
 const text=bytes.toString('utf8');
 if(!Buffer.from(text,'utf8').equals(bytes))throw Error('invalid_privacy_document');
 return Object.freeze({version:'0.1',date:'2026-12-26',status:'homologation_draft',sha256:createHash('sha256').update(bytes).digest('hex'),text});
}
export const terms=document('termo-v0.1.md');
export const notice=document('aviso-v0.1.md');
