// Temporary CI transport: hybrid authenticated encryption (RSA-OAEP SHA256 + AES-256-GCM).
// Only recipient public keys and ciphertext may leave the respective process.
import fs from 'node:fs';
import crypto from 'node:crypto';
const [op,...args]=process.argv.slice(2);
const MAX=8*1024*1024, sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function publicKey(p){const der=fs.readFileSync(p);return {der,key:crypto.createPublicKey({key:der,format:'der',type:'spki'})};}
function readJSON(p,max=16*1024){const b=fs.readFileSync(p);if(b.length>max)throw Error('size');return JSON.parse(b.toString('utf8'));}
function exactHeader(h){const keys=['schema_version','purpose','run_id','candidate_sha256','input_state_sha256','nonce','recipient_public_sha256'];if(!h||Object.keys(h).sort().join()!==keys.sort().join()||h.schema_version!==1||!['validation_input','validation_result'].includes(h.purpose)||!/^\d+$/.test(h.run_id)||!['candidate_sha256','input_state_sha256','nonce','recipient_public_sha256'].every(k=>/^[a-f0-9]{64}$/.test(h[k])))throw Error('header');return JSON.stringify(h);}
function b64(s,max){if(typeof s!=='string'||s.length>Math.ceil(max/3)*4)throw Error('encoded size');const b=Buffer.from(s,'base64');if(b.length>max||b.toString('base64')!==s)throw Error('encoding');return b;}
function write(p,b){fs.writeFileSync(p,b,{mode:0o600,flag:'wx'});}
try{
 if(op==='keygen'){
  const [pub,priv]=args;const k=crypto.generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'der'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
  write(pub,k.publicKey);write(priv,k.privateKey);
 }else if(op==='challenge'){
  const [pub,run,candidate,state,out]=args;
  const h={schema_version:1,purpose:'validation_input',run_id:run,candidate_sha256:candidate,input_state_sha256:state,nonce:crypto.randomBytes(32).toString('hex'),recipient_public_sha256:sha(fs.readFileSync(pub))};exactHeader(h);write(out,JSON.stringify(h));
 }else if(op==='result-header'){
  const [inputHeader,rootPub,out]=args;const h=readJSON(inputHeader);exactHeader(h);if(h.purpose!=='validation_input')throw Error('purpose');h.purpose='validation_result';h.recipient_public_sha256=sha(fs.readFileSync(rootPub));exactHeader(h);write(out,JSON.stringify(h));
 }else if(op==='seal'){
  const [input,pub,header,out]=args;const plain=fs.readFileSync(input);if(!plain.length||plain.length>MAX)throw Error('input size');const h=readJSON(header),aad=Buffer.from(exactHeader(h));const {der,key}=publicKey(pub);if(sha(der)!==h.recipient_public_sha256)throw Error('recipient');
  const session=crypto.randomBytes(32),iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',session,iv);cipher.setAAD(aad);const ciphertext=Buffer.concat([cipher.update(plain),cipher.final()]);const wrap=crypto.publicEncrypt({key,padding:crypto.constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},session);session.fill(0);
  write(out,JSON.stringify({header:h,wrapped_key:wrap.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext_sha256:sha(ciphertext),ciphertext:ciphertext.toString('base64')}));
 }else if(op==='open'){
  const [infile,priv,header,out]=args;const expected=readJSON(header),aad=Buffer.from(exactHeader(expected));const e=readJSON(infile,Math.ceil(MAX/3)*4+10000);if(exactHeader(e.header)!==aad.toString('utf8'))throw Error('header mismatch');
  const key=crypto.createPrivateKey(fs.readFileSync(priv)),pub=crypto.createPublicKey(key).export({type:'spki',format:'der'});if(sha(pub)!==expected.recipient_public_sha256)throw Error('recipient');
  const c=b64(e.ciphertext,MAX),iv=b64(e.iv,12),tag=b64(e.tag,16),wrap=b64(e.wrapped_key,384);if(iv.length!==12||tag.length!==16||wrap.length!==384||sha(c)!==e.ciphertext_sha256)throw Error('ciphertext');
  const session=crypto.privateDecrypt({key,padding:crypto.constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},wrap);if(session.length!==32)throw Error('key');const decipher=crypto.createDecipheriv('aes-256-gcm',session,iv);decipher.setAAD(aad);decipher.setAuthTag(tag);const plain=Buffer.concat([decipher.update(c),decipher.final()]);session.fill(0);write(out,plain);
 }else throw Error('operation');
}catch(e){console.error('Relay rejected: '+(e?.code??e?.name??'Error'));process.exitCode=1;}
