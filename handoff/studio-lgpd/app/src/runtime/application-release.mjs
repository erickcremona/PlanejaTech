import {createHash} from 'node:crypto';

const SHA256=/^[0-9a-f]{64}$/u;
const SOURCE=/^[0-9a-f]{40}$/u;
const DOCUMENT_VERSION=/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/u;
const VERSION=/^(?:0|[1-9][0-9]{0,8})\.(?:0|[1-9][0-9]{0,8})\.(?:0|[1-9][0-9]{0,8})(?:-(?:dev|fixture))?$/u;
const ownShape=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const match=(pattern,value)=>typeof value==='string'&&pattern.test(value);

/**
 * Prospective shared runtime contract. The caller must obtain and verify the
 * identity from its own installed package before calling this function.
 * This validates structure/consistency; it does not authenticate a file,
 * signature, OS package or a renderer-provided value.
 */
export function validateReleaseIdentity(value,{expectedKind,expectedNativeVersion}={}){
 if(!['packaged','fixture'].includes(expectedKind)||!ownShape(value,['schema','kind','versionCode','versionName','source'])||
    value.schema!==1||value.kind!==expectedKind||!Number.isSafeInteger(value.versionCode)||value.versionCode<1||value.versionCode>2100000000||
    !match(VERSION,value.versionName)||value.kind==='packaged'&&value.versionName.includes('-')||!match(SOURCE,value.source)||value.kind==='packaged'&&value.source==='0'.repeat(40))throw Error('invalid_release_identity');
 if(expectedNativeVersion!==undefined&&(!ownShape(expectedNativeVersion,['versionCode','versionName'])||
    value.versionCode!==expectedNativeVersion.versionCode||value.versionName!==expectedNativeVersion.versionName))throw Error('release_identity_mismatch');
 return Object.freeze({schema:1,kind:value.kind,versionCode:value.versionCode,versionName:value.versionName,source:value.source});
}

function documentIdentity(doc){
 if(!doc||!match(DOCUMENT_VERSION,doc.version)||!match(SHA256,doc.sha256))throw Error('invalid_receipt_documents');
 return Object.freeze({version:doc.version,sha256:doc.sha256});
}

/** The exact context of a local receipt, not a receipt or evidence of consent. */
export function releaseReceiptScope(identity,documents,options){
 const release=validateReleaseIdentity(identity,options);
 if(!documents)throw Error('invalid_receipt_documents');
 const terms=documentIdentity(documents.terms),notice=documentIdentity(documents.notice);
 const binding=Object.freeze({schema:1,release,terms,notice});
 const sha256=createHash('sha256').update(JSON.stringify(binding),'utf8').digest('hex');
 return Object.freeze({binding,sha256});
}

/** Check only the last verified receipt; searching any historic receipt would
 * silently reopen a previously accepted version after an intervening update. */
export function isLastReceiptCurrent(lastScopeSha256,currentScopeSha256){
 return match(SHA256,lastScopeSha256)&&match(SHA256,currentScopeSha256)&&lastScopeSha256===currentScopeSha256;
}
