import {releaseReceiptScope,isLastReceiptCurrent} from '../../runtime/application-release.mjs';

// Prototype SQL; final product migration number must be assigned only against
// the approved, consolidated schema. Never applied automatically by this module.
export const RELEASE_TERMS_SCHEMA=`
 CREATE TABLE release_terms_acceptances(
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_singleton INTEGER NOT NULL REFERENCES teacher_profile(singleton) CHECK(profile_singleton=1),
  release_kind TEXT NOT NULL CHECK(release_kind IN('packaged','fixture')),
  version_code INTEGER NOT NULL CHECK(version_code BETWEEN 1 AND 2100000000),
  version_name TEXT NOT NULL CHECK(length(version_name) BETWEEN 1 AND 64),
  release_source TEXT NOT NULL CHECK(length(release_source)=40 AND release_source NOT GLOB '*[^a-f0-9]*'),
  terms_version TEXT NOT NULL CHECK(length(terms_version) BETWEEN 1 AND 32),
  terms_sha256 TEXT NOT NULL CHECK(length(terms_sha256)=64 AND terms_sha256 NOT GLOB '*[^a-f0-9]*'),
  notice_version TEXT NOT NULL CHECK(length(notice_version) BETWEEN 1 AND 32),
  notice_sha256 TEXT NOT NULL CHECK(length(notice_sha256)=64 AND notice_sha256 NOT GLOB '*[^a-f0-9]*'),
  scope_sha256 TEXT NOT NULL CHECK(length(scope_sha256)=64 AND scope_sha256 NOT GLOB '*[^a-f0-9]*'),
  accepted_at TEXT NOT NULL CHECK(length(accepted_at)=24 AND substr(accepted_at,24,1)='Z')
 );
`;

function approvalMatches(approval,expected){
 return approval!==null&&typeof approval==='object'&&!Array.isArray(approval)&&Object.keys(approval).length===2&&
  Object.hasOwn(approval,'accepted')&&Object.hasOwn(approval,'scopeSha256')&&approval.accepted===true&&approval.scopeSha256===expected;
}

function validUTC(value){
 if(typeof value!=='string')return false;
 const t=new Date(value);return Number.isFinite(t.getTime())&&t.toISOString()===value;
}

/**
 * Candidate store for local, version-bound acceptance. The owner of the
 * transaction must combine initial teacher profile save and acceptance; the
 * actual HTTP/session/CSRF and effective package checks are outside this module.
 */
export function openReleaseTermsStore(db,{release,documents,expectedKind,expectedNativeVersion}){
 const scope=releaseReceiptScope(release,documents,{expectedKind,expectedNativeVersion});
 const {release:bound,terms,notice}=scope.binding;
 function validatedReceipt(row){
  if(!row)return null;
  let reconstructed;
  try{
   if(!Number.isSafeInteger(row.seq)||row.seq<1||!validUTC(row.accepted_at)||!db.prepare('SELECT 1 FROM teacher_profile WHERE singleton=1').get())throw Error('invalid');
   reconstructed=releaseReceiptScope({schema:1,kind:row.release_kind,versionCode:row.version_code,versionName:row.version_name,source:row.release_source},
    {terms:{version:row.terms_version,sha256:row.terms_sha256},notice:{version:row.notice_version,sha256:row.notice_sha256}},{expectedKind:row.release_kind});
   if(!isLastReceiptCurrent(row.scope_sha256,reconstructed.sha256))throw Error('invalid');
  }catch{throw Error('invalid_stored_release_receipt')}
  return Object.freeze({sequence:row.seq,scopeSha256:row.scope_sha256,acceptedAt:row.accepted_at,binding:reconstructed.binding});
 }
 function last(){
  return validatedReceipt(db.prepare('SELECT * FROM release_terms_acceptances WHERE profile_singleton=1 ORDER BY seq DESC LIMIT 1').get());
 }
 function history(){
  const rows=db.prepare('SELECT * FROM release_terms_acceptances WHERE profile_singleton=1 ORDER BY seq LIMIT 1001').all();
  if(rows.length>1000)throw Error('release_receipt_history_limit');
  return rows.map(row=>{
   const {binding,acceptedAt}=validatedReceipt(row);
   return {versionCode:binding.release.versionCode,versionName:binding.release.versionName,
    termsVersion:binding.terms.version,termsSha256:binding.terms.sha256,noticeVersion:binding.notice.version,noticeSha256:binding.notice.sha256,acceptedAt};
  });
 }
 function current(){
  const receipt=last();
  return isLastReceiptCurrent(receipt?.scopeSha256,scope.sha256)?receipt:null;
 }
 function accept(approval){
  if(db.isTransaction!==true)throw Error('receipt_transaction_required');
  if(!approvalMatches(approval,scope.sha256))throw Error('invalid_release_acceptance');
  if(!db.prepare('SELECT 1 FROM teacher_profile WHERE singleton=1').get())throw Error('invalid_profile_receipt');
  const existing=current();if(existing)return existing;
  db.prepare('INSERT INTO release_terms_acceptances(profile_singleton,release_kind,version_code,version_name,release_source,terms_version,terms_sha256,notice_version,notice_sha256,scope_sha256,accepted_at) VALUES(1,?,?,?,?,?,?,?,?,?,?)')
   .run(bound.kind,bound.versionCode,bound.versionName,bound.source,terms.version,terms.sha256,notice.version,notice.sha256,scope.sha256,new Date().toISOString());
  const saved=current();if(!saved)throw Error('invalid_stored_release_receipt');return saved;
 }
 return Object.freeze({scope,current,accept,history});
}
