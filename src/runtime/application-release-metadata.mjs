import {createHash} from 'node:crypto';
import {validateReleaseIdentity} from './application-release.mjs';

const MAX_BYTES=1024;
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

/** Canonical, bounded bytes intended as an input to the existing manifest
 * sealing step. This function neither signs nor authenticates the package. */
export function encodeReleaseMetadata(identity,{expectedKind}={}){
 const validated=validateReleaseIdentity(identity,{expectedKind});
 const bytes=Buffer.from(JSON.stringify(validated)+'\n','utf8');
 if(bytes.length>MAX_BYTES)throw Error('invalid_release_metadata');
 return {bytes,sha256:sha256(bytes)};
}

/** The expected digest must be obtained from the package's already verified,
 * trusted integrity envelope. Merely knowing a local file hash does not
 * establish authority. Use the SAME bytes that were verified, not a second read. */
export function decodeReleaseMetadata(bytes,{expectedKind,expectedSha256,expectedNativeVersion}={}){
 if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>MAX_BYTES||typeof expectedSha256!=='string'||
    !(/^[a-f0-9]{64}$/u.test(expectedSha256))||sha256(bytes)!==expectedSha256)throw Error('invalid_release_metadata');
 const text=bytes.toString('utf8');
 if(!Buffer.from(text,'utf8').equals(bytes))throw Error('invalid_release_metadata');
 let raw;try{raw=JSON.parse(text)}catch{throw Error('invalid_release_metadata')}
 const identity=validateReleaseIdentity(raw,{expectedKind,expectedNativeVersion});
 // Exact canonical encoding rejects duplicate JSON keys and alternate
 // representations rather than letting an ambiguous encoding be interpreted.
 if(!encodeReleaseMetadata(identity,{expectedKind}).bytes.equals(bytes))throw Error('invalid_release_metadata');
 return identity;
}
