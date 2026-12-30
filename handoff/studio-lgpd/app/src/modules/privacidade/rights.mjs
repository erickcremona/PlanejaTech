import {createHash} from 'node:crypto';
import {openDatabase,studioMigrations} from '../../runtime/database.mjs';
import {shape,invalid,readTx,uuid,scoped} from '../acompanhamento/common.mjs';
import {preservationStore} from './backup.mjs';
import {studentInventoryV2} from './student-inventory-v2-lab.mjs';

const retention=()=>({status:'institution_decision_pending',automaticDeletion:false});
const selfKeys=['action','authority','confirmed'];
function confirm(input,authority){if(input.authority!==authority||input.confirmed!==true)invalid('authority');}
function field(value){
 let s=String(value);
 // Spreadsheet applications may evaluate formulas even in quoted CSV cells.
 // Apostrophe prefix is an export presentation escape, not a modification of
 // the personal data. Exact original values remain on the local rights view.
 if(/^\s*[=+\-@\t\r]/u.test(s))s="'"+s;
 return '"'+s.replaceAll('"','""')+'"';
}
function exportProfile(data){
 const p=data.profile,entries=[['Nome completo',p.fullName],['Nome de exibição',p.displayName],['Tratamento',p.role],['Identificação funcional',p.registration],['Incluir identificação funcional',p.includeRegistration?'Sim':'Não'],['Revisão',p.revision]];
 for(const a of data.acceptances)entries.push(['Versão de Termos',a.version],['SHA-256 do documento',a.sha256],['Aceite UTC',a.acceptedAt]);
 for(const a of data.releaseAcceptances??[])entries.push(['Versão do aplicativo',a.versionName],['Código da versão',a.versionCode],['Versão de Termos',a.termsVersion],['SHA-256 dos Termos',a.termsSha256],['Versão do aviso',a.noticeVersion],['SHA-256 do aviso',a.noticeSha256],['Aceite UTC',a.acceptedAt]);
 const bytes=Buffer.from('\uFEFF'+[['Campo','Valor'],...entries].map(row=>row.map(field).join(',')).join('\r\n')+'\r\n','utf8');
 return {fileName:'planejatech-privacidade-perfil.csv',mime:'text/csv;charset=utf-8',base64:bytes.toString('base64'),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
}
export function openRightsStore(dir,profile){
 const db=openDatabase(dir,{migrations:studioMigrations}),preserve=preservationStore(dir,db);
 function owner(){if(profile.inspect().status==='missing')invalid('profile')}
 function institution(){if(profile.inspect().status!=='ready')invalid('profile')}
 function inventory(input){
  return readTx(db,()=>{
   const scope=scoped(db,input),enrollmentId=uuid(input.enrollmentId,'enrollmentId');
   if(!db.prepare('SELECT 1 FROM class_enrollment WHERE class_id=? AND id=?').get(scope.classId,enrollmentId))invalid('enrollmentId');
   const args=[scope.classId,scope.subjectId,enrollmentId],count=sql=>db.prepare(sql).get(...args).n;
   return {scopeVerified:true,identityVerified:false,counts:{enrollments:1,
    attendance:count('SELECT count(*) n FROM attendance_marks m JOIN lesson_occurrences o ON o.id=m.occurrence_id WHERE o.class_id=? AND o.subject_id=? AND m.enrollment_id=?'),
    assessments:count('SELECT count(*) n FROM assessment_results r JOIN assessments a ON a.id=r.assessment_id WHERE a.class_id=? AND a.subject_id=? AND r.enrollment_id=?'),
    observations:count('SELECT count(*) n FROM student_observations WHERE class_id=? AND subject_id=? AND enrollment_id=?'),
    targetedReports:count('SELECT count(*) n FROM support_reports WHERE class_id=? AND subject_id=? AND enrollment_id=?')},
    retention:retention(),complete:false,limits:'Inventário de uma matrícula/disciplina. Relatos, históricos, outros vínculos, documentos derivados e cópias externas precisam de revisão pelo controlador.'};
  });
 }
 return {handle(x,{nativeContinue=false}={}){
  if(x?.action==='inspect'){shape(x,['action']);return {existingProfile:profile.inspect().status!=='missing',identityVerified:false,retention:retention(),activeRestore:false,preservationExternal:false};}
  if(x?.action==='readOwnProfile'||x?.action==='exportOwnProfile'){
   shape(x,selfKeys);confirm(x,'local_profile_owner');owner();const data=profile.readOwnRights();
   return x.action==='readOwnProfile'?data:exportProfile(data);
  }
  if(x?.action==='correctOwnProfile'){
   shape(x,[...selfKeys,'operationId','expectedRevision','fullName','displayName','role','registration','includeRegistration']);confirm(x,'local_profile_owner');owner();
   const {action,authority,confirmed,...fields}=x;return profile.correctOwnRights(fields,{nativeContinue});
  }
  if(x?.action==='studentInventoryV2'){
   shape(x,[...selfKeys,'classId','subjectId','enrollmentId']);confirm(x,'institution_authorized');institution();return studentInventoryV2(db,x);
  }
  if(x?.action==='studentInventory'){
   shape(x,[...selfKeys,'classId','subjectId','enrollmentId']);confirm(x,'institution_authorized');institution();return inventory(x);
  }
  if(x?.action==='listPreservation'){shape(x,selfKeys);confirm(x,'institution_authorized');institution();return preserve.list();}
  if(x?.action==='createPreservation'){shape(x,[...selfKeys,'operationId']);confirm(x,'institution_authorized');institution();return preserve.create(x.operationId);}
  if(x?.action==='verifyPreservation'){shape(x,[...selfKeys,'backupId','sha256']);confirm(x,'institution_authorized');institution();return preserve.verify(x.backupId,x.sha256);}
  if(x?.action==='restorePreservationCopy'){shape(x,[...selfKeys,'backupId','sha256','operationId']);confirm(x,'institution_authorized');institution();return preserve.restoreCopy(x.backupId,x.sha256,x.operationId);}
  invalid('action');
 },close(){db.close()}};
}
