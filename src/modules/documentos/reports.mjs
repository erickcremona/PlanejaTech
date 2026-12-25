import {createHash} from 'node:crypto';
import {openDatabase,appMigrations} from '../../runtime/database.mjs';
import {shape,invalid,conflict,uuid,text,yearDate,scoped,enrolled,roster,readTx,mutate,assertRevision} from '../acompanhamento/common.mjs';
import {isPortfolioObservation} from '../acompanhamento/portfolio-catalog.mjs';
import {studentRecord} from '../acompanhamento/student-record.mjs';
import {docx,csv} from './docx.mjs';
const types=['individual','attendance','grades','journal','plan','attendance_blank','descriptive','portfolio','family_note','agenda','materials'];
const labelStatus={present:'Presente',absent:'Falta',justified:'Justificada',pending:'Pendente',recorded:'Lançado',exempt:'Dispensado',delivered:'Entregue',not_delivered:'Não entregue',in_progress:'Em andamento'};
const resultLabel=a=>a.result.status!=='recorded'?labelStatus[a.result.status]:a.kind==='numeric'?String(a.result.value/100).replace('.',',')+'/'+String(a.maxScoreUnits/100).replace('.',','):a.kind==='concept'?a.result.label:labelStatus[a.result.value];
const heading={individual:'Relatório individual de acompanhamento',attendance:'Relatório de frequência',grades:'Relatório de avaliações',journal:'Registro de diário',plan:'Relatório de planejamento',attendance_blank:'Lista de chamada',descriptive:'Relatório descritivo',portfolio:'Portfólio pedagógico individual',family_note:'Comunicado à família — rascunho',agenda:'Agenda docente',materials:'Materiais e atividades'};
const join=xs=>xs.length?xs.join('\n'):'Nenhum registro no recorte.';
const block=(id,title,content)=>({id,title,text:content});
function modelFor(input){if(input===undefined)return {version:1,name:"Padrão do professor",school:"",layout:"portrait"};shape(input,["version","name","school","layout"]);if(input.version!==1||!["portrait","landscape"].includes(input.layout))invalid("model");return {version:1,name:text(input.name,"name",{required:true,max:100,multiline:false}),school:text(input.school,"school",{max:160,multiline:false}),layout:input.layout};}
function snapshot(db,report){
 const s=scoped(db,report),from=yearDate(report.from,s,'from'),to=yearDate(report.to,s,'to');if(to<from||!types.includes(report.type))invalid('type');
 const teacher=db.prepare('SELECT full_name,role,registration,include_registration FROM teacher_profile WHERE singleton=1').get();if(!teacher)invalid('profile');
 const teacherText=teacher.role+': '+teacher.full_name+(teacher.include_registration&&teacher.registration?'\nIdentificação funcional: '+teacher.registration:'');
 const model=modelFor(report.model);const header=block('header',heading[report.type],(model.school?model.school+' · ':'')+model.name+'\n'+teacherText+'\nTurma: '+s.className+' · '+s.subjectName+(s.schoolName?'\nEscola da turma: '+s.schoolName:'')+(s.shiftName?'\nTurno: '+s.shiftName:'')+'\nRecorte: '+from+' a '+to+'\nDocumento de apoio, sujeito à revisão docente e às regras da instituição.');
 const all=db.prepare('SELECT e.id AS enrollmentId,s.name,e.roll_no AS rollNo FROM class_enrollment e JOIN students s ON s.id=e.student_id WHERE e.class_id=? AND e.valid_from<=? AND (e.valid_to IS NULL OR e.valid_to>=?) ORDER BY COALESCE(e.roll_no,99999),s.name,e.id').all(s.classId,to,from);
 let blocks=[header];
 if(['individual','descriptive','portfolio','family_note'].includes(report.type)){
  const e=enrolled(db,s.classId,uuid(report.enrollmentId,'enrollmentId'));if(e.validFrom>to||e.validTo&&e.validTo<from)invalid('enrollmentId');
  const rec=studentRecord(db,{classId:s.classId,subjectId:s.subjectId,enrollmentId:e.enrollmentId,from,to});
  blocks.push(block('student','Identificação do estudante',e.name+(e.rollNo===null?'':'\nNúmero de chamada: '+e.rollNo)));
  if(['portfolio','family_note'].includes(report.type)){
   const portfolio=rec.observations.filter(isPortfolioObservation).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
   if(report.type==='family_note')blocks.push(block('intro','Mensagem à família','Prezada família, compartilhamos registros das experiências observadas no período. Revise este rascunho e adeque-o à comunicação da escola.'));
   blocks.push(block('portfolio','Produções, expressões e vivências',join(portfolio.map(o=>o.date+' · '+o.categoryLabel+': '+o.content))));
   if(report.type==='family_note')blocks.push(block('closing','Próximos passos','Espaço para o professor acrescentar sugestões ou combinar próximos passos, sem inferir informações não registradas.'));
  }else{
  blocks.push(block('frequency','Frequência registrada',join(rec.attendance.map(a=>a.date+' · Aula '+a.sequence+': '+labelStatus[a.status]))+'\nSomente chamadas fechadas; não equivale à frequência oficial.'));
  if(s.segment!=='infantil')blocks.push(block('assessment','Avaliações e tarefas',join(rec.assessments.map(a=>a.date+' · '+a.title+': '+resultLabel(a)))+'\nSem média oficial calculada.'));
  blocks.push(block('observations','Registros pedagógicos',join(rec.observations.filter(o=>o.kind==='observation').map(o=>o.date+' · '+o.categoryLabel+': '+o.content))));
  blocks.push(block('actions','Ações e próximos passos',join(rec.observations.filter(o=>o.kind==='action').map(o=>o.date+' · '+o.focus+': '+o.content+' · '+(o.status==='completed'?'Concluída: '+o.result:'Pendente até '+o.due)))));
  }
 }else{
  if(report.enrollmentId!==null)invalid('enrollmentId');
  if(report.type==='attendance_blank'){blocks.push(block('roster','Alunos elegíveis em '+from,join(roster(db,s,from).map(r=>r.name))))}
  else if(['attendance','grades'].includes(report.type)){
   if(report.type==='grades'&&s.segment==='infantil')invalid('type');
   if(all.length>500)invalid('scope');
   for(const e of all){const rec=studentRecord(db,{classId:s.classId,subjectId:s.subjectId,enrollmentId:e.enrollmentId,from,to});
    const rows=report.type==='attendance'?rec.attendance.map(a=>a.date+' · Aula '+a.sequence+': '+labelStatus[a.status]):rec.assessments.map(a=>a.date+' · '+a.title+': '+resultLabel(a));
    blocks.push(block(e.enrollmentId,e.name,join(rows)));}
   if(!all.length)blocks.push(block('empty','Estudantes','Nenhum vínculo elegível.'));
  }else if(report.type==='journal'){
   const rows=db.prepare("SELECT date,sequence,content FROM lesson_occurrences WHERE class_id=? AND subject_id=? AND date BETWEEN ? AND ? AND status='closed' ORDER BY date,sequence").all(s.classId,s.subjectId,from,to);blocks.push(block('journal','Aulas realizadas',join(rows.map(r=>r.date+' · Aula '+r.sequence+' — '+r.content))));
  }else if(report.type==='plan'){
   const periods=db.prepare('SELECT payload_json FROM periods WHERE class_id=? AND subject_id=? AND status=? ORDER BY id').all(s.classId,s.subjectId,'saved').map(r=>JSON.parse(r.payload_json)).filter(r=>r.startDate<=to&&r.endDate>=from).sort((a,b)=>a.startDate.localeCompare(b.startDate)||String(a.id).localeCompare(String(b.id)));const rows=db.prepare('SELECT l.payload_json FROM lessons l JOIN periods p ON p.id=l.period_id WHERE p.class_id=? AND p.subject_id=? AND l.status=? ORDER BY l.id').all(s.classId,s.subjectId,'saved').map(r=>JSON.parse(r.payload_json)).filter(r=>r.date>=from&&r.date<=to).sort((a,b)=>a.date.localeCompare(b.date)||String(a.id).localeCompare(String(b.id)));blocks.push(block('plan','Planejamento',join([...periods.map(r=>r.startDate+' a '+r.endDate+' · '+(r.periodicityLabel||r.periodicity)+' — '+r.objective+'\n'+r.content),...rows.map(r=>r.date+' · '+r.title+' — '+r.objective+'\n'+r.content)])));
  }else if(report.type==='agenda'||report.type==='materials'){
   if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='teacher_tasks'").get())invalid('type');
   if(report.type==='agenda'){const rows=db.prepare('SELECT date,title,notes,status FROM teacher_tasks WHERE class_id=? AND subject_id=? AND date BETWEEN ? AND ? ORDER BY date,id').all(s.classId,s.subjectId,from,to);const lessons=db.prepare('SELECT l.payload_json,l.status FROM lessons l JOIN periods p ON p.id=l.period_id WHERE p.class_id=? AND p.subject_id=?').all(s.classId,s.subjectId).map(r=>({...JSON.parse(r.payload_json),status:r.status})).filter(r=>r.date>=from&&r.date<=to).sort((a,b)=>a.date.localeCompare(b.date)||String(a.id).localeCompare(String(b.id)));blocks.push(block('agenda','Agenda docente',join([...lessons.map(l=>l.date+' · '+l.title+' — '+(l.status==='saved'?'Planejado':'Rascunho')),...rows.filter(r=>r.status!=='cancelled').map(r=>r.date+' · '+r.title+' · '+(r.status==='completed'?'Concluída':'Pendente')+' — '+r.notes)])))}
   else{const rows=db.prepare('SELECT title,kind,content FROM teaching_materials WHERE class_id=? AND subject_id=? AND active=1 ORDER BY title,id').all(s.classId,s.subjectId);blocks.push(block('materials','Materiais',join(rows.map(r=>r.title+' · '+r.kind+' — '+r.content))))}
  }
 }
 if(blocks.length>501||blocks.some(b=>b.text.length>18000)||Buffer.byteLength(JSON.stringify(blocks))>48000)invalid('scope');
 return {blocks,digest:createHash('sha256').update(JSON.stringify({scope:s,from,to,type:report.type,enrollmentId:report.enrollmentId,model,blocks})).digest('hex')};
}
export function openReportStore(dir){
 const db=openDatabase(dir,{migrations:appMigrations});
 function get(s,id){const row=db.prepare('SELECT id,class_id AS classId,subject_id AS subjectId,enrollment_id AS enrollmentId,type,from_date AS "from",to_date AS "to",model_json,source_digest AS sourceDigest,blocks_json,status,revision FROM support_reports WHERE id=? AND class_id=? AND subject_id=?').get(id,s.classId,s.subjectId);if(!row)invalid('reportId');const {blocks_json,model_json,...v}=row;return {...v,model:JSON.parse(model_json),blocks:JSON.parse(blocks_json)}}
 function saveVersion(s,id){const value=get(s,id);db.prepare('INSERT INTO report_versions VALUES(?,?,?,?,?)').run(id,value.revision,value.status,value.sourceDigest,JSON.stringify(value.blocks));return {value,receipt:{classId:s.classId,subjectId:s.subjectId,id,revision:value.revision}}}
 function replay(r){const value=get(r,r.id);if(value.revision!==r.revision)conflict();return value}
 function current(r){const live=snapshot(db,r);if(live.digest!==r.sourceDigest)conflict();return live;}
 return {handle(input){
  if(input?.action==='models'){shape(input,['action']);return readTx(db,()=>db.prepare('SELECT * FROM report_models ORDER BY name,id').all().map(r=>({...r})));}
  if(input?.action==='saveModel'){
   shape(input,['action','operationId','modelId','expectedRevision','name','school','layout']);const id=uuid(input.modelId,'modelId'),model=modelFor({version:1,name:input.name,school:input.school,layout:input.layout});
   return mutate(db,'reports.model',input,()=>{const old=db.prepare('SELECT * FROM report_models WHERE id=?').get(id);assertRevision(old,input.expectedRevision);db.prepare('INSERT INTO report_models VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,school=excluded.school,layout=excluded.layout,revision=excluded.revision').run(id,model.name,model.school,model.layout,input.expectedRevision+1);const value=db.prepare('SELECT * FROM report_models WHERE id=?').get(id);return {value:{...value},receipt:{id,revision:value.revision}}},r=>{const value=db.prepare('SELECT * FROM report_models WHERE id=?').get(r.id);if(!value||value.revision!==r.revision)conflict();return {...value}})
  }
  if(input?.action==='prepare'){
   shape(input,['action','classId','subjectId','operationId','reportId','type','enrollmentId','from','to','model']);
   return mutate(db,'reports.prepare',input,()=>{const s=scoped(db,input),id=uuid(input.reportId,'reportId');if(db.prepare('SELECT id FROM support_reports WHERE id=?').get(id))conflict();const model=modelFor(input.model),enrollmentId=input.enrollmentId===null?null:uuid(input.enrollmentId,'enrollmentId'),current=snapshot(db,{...input,enrollmentId,model});
    db.prepare("INSERT INTO support_reports VALUES(?,?,?,?,?,?,?,?,?,?,'draft',1)").run(id,s.classId,s.subjectId,enrollmentId,input.type,input.from,input.to,JSON.stringify(model),current.digest,JSON.stringify(current.blocks));return saveVersion(s,id)},replay)
  }
  if(input?.action==='review'||input?.action==='regenerate'){
   const review=input.action==='review';shape(input,['action','classId','subjectId','operationId','reportId','expectedRevision','confirmed',...(review?['blocks']:[])]);
   if(input.confirmed!==true)invalid('confirmed');
   return mutate(db,review?'reports.review':'reports.regenerate',input,()=>{
    const s=scoped(db,input),id=uuid(input.reportId,'reportId'),r=get(s,id);assertRevision(r,input.expectedRevision);
    let next;
    if(review){current(r);if(!Array.isArray(input.blocks)||input.blocks.length!==r.blocks.length)invalid('blocks');const blocks=input.blocks.map((b,i)=>{shape(b,['id','title','text']);if(b.id!==r.blocks[i].id||b.title!==r.blocks[i].title)invalid('blocks');return {id:b.id,title:b.title,text:text(b.text,'text',{max:18000})}});if(Buffer.byteLength(JSON.stringify(blocks))>48000)invalid('blocks');next={status:'reviewed',blocks,digest:r.sourceDigest};}
    else{const fresh=snapshot(db,r);next={status:'draft',...fresh};}
    db.prepare('UPDATE support_reports SET source_digest=?,blocks_json=?,status=?,revision=revision+1 WHERE id=?').run(next.digest,JSON.stringify(next.blocks),next.status,id);return saveVersion(s,id);
   },replay)
  }
  if(['detail','list','version','export'].includes(input?.action)){
   shape(input,['action','classId','subjectId',...(input.action==='list'?[]:['reportId']),...(input.action==='version'?['revision']:input.action==='export'?['expectedRevision','format']:[])]);
   return readTx(db,()=>{const s=scoped(db,input);if(input.action==='list')return db.prepare('SELECT id,type,from_date AS "from",to_date AS "to",status,revision FROM support_reports WHERE class_id=? AND subject_id=? ORDER BY rowid DESC LIMIT 100').all(s.classId,s.subjectId);const r=get(s,uuid(input.reportId,'reportId'));
    if(input.action==='detail'){let stale=false;try{current(r)}catch(e){if(e.code==='operation_conflict')stale=true;else throw e}return {...r,stale}}
    if(input.action==='version'){const v=db.prepare('SELECT revision,status,blocks_json FROM report_versions WHERE report_id=? AND revision=?').get(r.id,input.revision);if(!v)invalid('revision');return {revision:v.revision,status:v.status,blocks:JSON.parse(v.blocks_json)};}
    assertRevision(r,input.expectedRevision);if(r.status!=='reviewed')conflict();current(r);
    if(input.format==='print')return {blocks:r.blocks,revision:r.revision,model:r.model};const csvFormat=input.format==='csv';if(!csvFormat&&input.format!=='docx')invalid('format');
    const bytes=csvFormat?csv(r.blocks):docx(r.blocks,r.model);return {fileName:'PlanejaTech-relatorio-'+r.id.slice(0,8)+(csvFormat?'.csv':'.docx'),mime:csvFormat?'text/csv;charset=utf-8':'application/vnd.openxmlformats-officedocument.wordprocessingml.document',base64:bytes.toString('base64')};
   });
  }
  invalid('action');
 },close(){db.close()}};
}
