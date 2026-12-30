// Disposable CER02 projection. Never return raw rows, names, identities, points,
// criterion identifiers, or arbitrary backend text to the component.
const need=x=>{if(!x)throw Error('Prévia do recorte não confirmada.');};
const plain=x=>!!x&&Object.getPrototypeOf(x)===Object.prototype;
const sorted=x=>plain(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,sorted(x[k])])):x;
const equal=(a,b)=>JSON.stringify(sorted(a))===JSON.stringify(sorted(b));
const keys=(v,k)=>plain(v)&&Object.keys(v).sort().join('|')===k.slice().sort().join('|');
const count=(n,max=5000)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const names=['vale_conferir','sem_sinal','inconclusivo','progresso_observado','dados_insuficientes'];
const reasons=new Set(['unlinked','incomparable','outside_window','source_revision_changed','stale_link_integrity_changed','stale_authority_receipt_missing_or_changed','stale_source_integrity_changed','stale_source_revision_changed','stale_policy_version_changed','stale_policy_integrity_changed']);
const sum=xs=>xs.reduce((a,b)=>a+b,0);
export function previewView(d,expected){
 need(keys(d,['classification','approved','teacher_decision','scope','criterion','policy','asOf','digest','eligible','analyzable','insufficient','valid_evidence','sufficient_series_evidence','scoped_rows','categories','exclusions','assessment_exclusions','students','guidance']));
 need(d.classification==='prospective_preview_unapproved'&&d.approved===false&&d.teacher_decision===false&&equal(d.scope,expected.scope)&&equal(d.criterion,expected.criterion)&&equal(d.policy,expected.policy)&&d.asOf===expected.asOf&&/^[a-f0-9]{64}$/.test(d.digest));
 const allowed=names.filter(n=>expected.policy.fifth_label||n!=='progresso_observado');
 need(keys(d.categories,allowed)&&Object.values(d.categories).every(n=>count(n,500)));
 for(const n of ['eligible','analyzable','insufficient'])need(count(d[n],500));
 for(const n of ['valid_evidence','sufficient_series_evidence','scoped_rows'])need(count(d[n]));
 need(d.eligible===d.analyzable+d.insufficient&&sum(Object.values(d.categories))===d.eligible&&d.categories.dados_insuficientes===d.insufficient&&d.sufficient_series_evidence<=d.valid_evidence);
 need(plain(d.exclusions)&&Object.entries(d.exclusions).every(([k,n])=>['pending','absent','exempt'].includes(k)&&count(n)));
 need(plain(d.assessment_exclusions)&&Object.entries(d.assessment_exclusions).every(([k,n])=>reasons.has(k)&&count(n)));
 const omitted=sum(Object.values(d.exclusions)),excludedAssessments=sum(Object.values(d.assessment_exclusions));
 need(d.valid_evidence+omitted===d.scoped_rows&&excludedAssessments<=5000&&Array.isArray(d.students)&&d.students.length===d.eligible);
 const actual=Object.fromEntries(allowed.map(k=>[k,0])),seen=new Set();let valid=0,sufficient=0;
 for(const s of d.students){need(plain(s)&&typeof s.enrollmentId==='string'&&!seen.has(s.enrollmentId)&&allowed.includes(s.label)&&Array.isArray(s.points)&&s.points.length<=5000);seen.add(s.enrollmentId);actual[s.label]++;valid+=s.points.length;if(s.label!=='dados_insuficientes')sufficient+=s.points.length;}
 need(equal(actual,d.categories)&&valid===d.valid_evidence&&sufficient===d.sufficient_series_evidence);
 // Explicit closed projection only; raw response becomes unreachable after parse.
 return {eligible:d.eligible,analyzable:d.analyzable,insufficient:d.insufficient,validEvidence:d.valid_evidence,categories:Object.fromEntries(allowed.map(k=>[k,d.categories[k]])),pending:d.exclusions.pending??0,absent:d.exclusions.absent??0,exempt:d.exclusions.exempt??0,excludedAssessments};
}
