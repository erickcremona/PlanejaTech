import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
export const identity=Object.freeze(JSON.parse(readFileSync(new URL('./release-identity.json',import.meta.url),'utf8')));
const hex=/^[a-f0-9]{64}$/;
export function validateIdentity(x,{permanent=false}={}){
 assert.equal(x?.packageName,identity.packageName,'Android package identity changed');
 assert.ok(Number.isSafeInteger(x.versionCode)&&x.versionCode>0&&x.versionCode<=2100000000,'invalid Android versionCode');
 assert.match(x.certificateSha256,hex,'invalid signing certificate');
 if(permanent)assert.equal(x.certificateSha256,identity.certificateSha256,'APK does not use pinned signing certificate');
 return x;
}
export function parseApkIdentity(badging,signing){
 const p=badging.match(/^package: name='([^']+)' versionCode='([0-9]+)'/m);
 assert.ok(p,'aapt package metadata missing');
 assert.match(signing,/^Verifies\r?$/m);
 assert.match(signing,/^Verified using v2 scheme \(APK Signature Scheme v2\): true\r?$/m);
 assert.match(signing,/^Number of signers: 1\r?$/m);
 const certs=[...signing.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([a-fA-F0-9]{64})\r?$/gm)];
 assert.equal(certs.length,1,'expected exactly one certificate');
 return validateIdentity({packageName:p[1],versionCode:Number(p[2]),certificateSha256:certs[0][1].toLowerCase()});
}
export function assertUpgrade(before,after,options={}){
 validateIdentity(before,options);validateIdentity(after,options);
 assert.equal(before.certificateSha256,after.certificateSha256,'APK signer changed');
 assert.ok(after.versionCode>before.versionCode,'Android versionCode must increase');
}
export function validateUpgradeReceipt(receipt,candidate,options={}){
 assert.equal(receipt?.status,'passed');
 assert.ok(['bootstrap','published','pr-fixture'].includes(receipt.mode));
 if(options.permanent)assert.notEqual(receipt.mode,'pr-fixture','PR fixture is not a release proof');
 assert.deepEqual(receipt.after,candidate);
 assertUpgrade(receipt.before,receipt.after,options);
 for(const k of ['installedWithoutUninstall','firstInstallTimePreserved','profilePreserved','versionVisible'])assert.equal(receipt[k],true,k);
}
