import {terms,notice} from './terms.mjs';
import {normalizeAcceptance} from './validate.mjs';
import {storageProblem as problem} from '../../runtime/database.mjs';

// No duplicate profile PII in acceptance history. The singleton is not user
// authentication; the loopback session/CSRF boundary stays authoritative.
export function currentAcceptance(db){
 const row=db.prepare('SELECT accepted_at FROM terms_acceptances WHERE profile_singleton=1 AND document_version=? AND document_sha256=?').get(terms.version,terms.sha256)??null;
 if(row){const time=new Date(row.accepted_at);if(!Number.isFinite(time.getTime())||time.toISOString()!==row.accepted_at)throw problem();}
 return row;
}
export function saveAcceptance(db,value){
 normalizeAcceptance(value);
 if(!currentAcceptance(db))db.prepare('INSERT INTO terms_acceptances(profile_singleton,document_version,document_sha256,accepted_at) VALUES(1,?,?,?)').run(terms.version,terms.sha256,new Date().toISOString());
}
export function privacyState(db,profileStatus,revision=null){
 const acceptance=currentAcceptance(db);
 return {status:acceptance?'accepted':'acceptance_required',existingProfile:profileStatus!=='missing',...(acceptance?{acceptedAt:acceptance.accepted_at}:{}),...(profileStatus==='invalid'?{invalidProfileRevision:revision}:{}),terms,notice};
}
