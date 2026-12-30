import {encodeReleaseMetadata} from './application-release-metadata.mjs';
import {validateReleaseIdentity} from './application-release.mjs';
import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual,createHash,randomUUID} from 'node:crypto';
import {readFileSync,lstatSync,readdirSync,existsSync,realpathSync} from 'node:fs';
import {dirname,join,resolve,extname,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import {openCurriculumStore} from '../modules/curriculo/store.mjs';
import {openPlanningStore} from '../modules/planejamento/store.mjs';
import {openChatGPTPlan} from '../modules/assistente-chatgpt/store.mjs';
import {openModelCatalog} from '../modules/assistente-externo/model-catalog-store.mjs';
import {openExternalStore} from '../modules/assistente-externo/store.mjs';
import {openAssistantStore} from '../modules/assistente/store.mjs';
import {openDashboardStore} from '../modules/acompanhamento/dashboard.mjs';
import {openAgendaStore} from '../modules/acompanhamento/agenda.mjs';
import {openMaterialsStore} from '../modules/acompanhamento/materials.mjs';
import {openReportStore} from '../modules/documentos/reports.mjs';
import {openAssessmentStore} from '../modules/acompanhamento/assessment.mjs';
import {openFollowupStore} from '../modules/acompanhamento/followup.mjs';
import {openStudentRecordStore} from '../modules/acompanhamento/student-record.mjs';
import {openDiaryStore} from '../modules/acompanhamento/diary.mjs';
import {openStudentStore} from '../modules/acompanhamento/students.mjs';
import {openEssentialStore} from '../modules/curriculo/essential-store.mjs';
import {openProfileStore} from '../modules/perfil/store.mjs';
import {openRightsStore} from '../modules/privacidade/rights.mjs';
import {openNativeAttemptJournal} from '../modules/privacidade/native-attempt-journal.mjs';
import {openCreativeStore} from '../modules/criativo/store.mjs';
import {openAnimationStore} from '../modules/animacao/store.mjs';
import {openCreativeAssistant} from '../modules/estudio2/ai-proposals.mjs';
import {openStudioStore} from '../modules/estudio2/store.mjs';
import {openMediaStore} from '../modules/estudio2/assets.mjs';
import {openPresentationStore,presentationActions} from '../modules/estudio2/presentation.mjs';
import {openCompositionStore,compositionActions} from '../modules/estudio2/composition.mjs';
import {appMigrations} from './database.mjs';

// Blob preview bytes are created locally from validated media and can be
// decoded by the renderer. Blob access remains origin/storage-partition
// checked by the browser; no remote connect or media origin is allowed.
const CSP="default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self' blob:; img-src 'self' data:; media-src blob:; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const MAX_BODY=64*1024;
const token=()=>randomBytes(32).toString('base64url');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.ico':'image/x-icon'};
const defaultAssets=resolve(dirname(fileURLToPath(import.meta.url)),'../../frontend/dist');

function same(a,b){
 if(typeof a!=='string'||typeof b!=='string')return false;
 const x=Buffer.from(a),y=Buffer.from(b);
 return x.length===y.length&&timingSafeEqual(x,y);
}
function oneHeader(req,name){
 const n=req.rawHeaders.filter((_v,i)=>i%2===0).filter(k=>k.toLowerCase()===name).length;
 return n===1&&typeof req.headers[name]==='string'?req.headers[name]:null;
}
function sessionHeader(req){
 const header=oneHeader(req,'authorization');
 return typeof header==='string'&&/^Bearer [A-Za-z0-9_-]{43}$/.test(header)?header.slice(7):null;
}
function send(res,status,payload,extra={}){
 const body=Buffer.from(JSON.stringify(payload));
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':body.length,...extra});res.end(body);
}
async function input(req,maxBody=MAX_BODY){
 if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(oneHeader(req,'content-type')||''))throw Object.assign(new Error('content_type'),{status:415});
 const length=oneHeader(req,'content-length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>maxBody))throw Object.assign(new Error('body_limit'),{status:413});
 let size=0;const parts=[];
 for await(const chunk of req){if((size+=chunk.length)>maxBody)throw Object.assign(new Error('body_limit'),{status:413});parts.push(chunk);}
 try{const value=JSON.parse(Buffer.concat(parts).toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value;}catch{throw Object.assign(new Error('invalid_json'),{status:400});}
}
function inside(root,path){
 const left=process.platform==='win32'?root.toLowerCase():root;
 const right=process.platform==='win32'?path.toLowerCase():path;
 const rel=relative(left,right);
 return rel===''||(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+(process.platform==='win32'?'\\':'/')));
}
export function assertDataOutsideAssets(dataDirectory,assetsRoot=defaultAssets){
 if(typeof dataDirectory!=='string'||!isAbsolute(dataDirectory))throw Object.assign(new Error('storage_error'),{code:'storage_error'});
 const data=resolve(dataDirectory),assets=resolve(assetsRoot);
 if(inside(assets,data)||inside(data,assets))throw Object.assign(new Error('storage_error'),{code:'storage_error'});
}
function snapshotAssets(root){
 const assets=new Map();
 if(!existsSync(root))return assets;
 const base=lstatSync(root);
 if(!base.isDirectory()||base.isSymbolicLink()||realpathSync(root)!==root)throw Error('invalid_build');
 // The formal executor creates an empty output mount before Node tests.
 // An empty directory is not a built UI and serves no assets.
 if(readdirSync(root).length===0)return assets;
 let total=0;
 const verifiedRead=(name,max=8*1024*1024)=>{
  if(typeof name!=='string'||!name.split('/').every(n=>/^[A-Za-z0-9_.-]+$/.test(n)&&n!=='.'&&n!=='..'))throw Error('invalid_build');
  let file=root;const parts=name.split('/');
  for(let i=0;i<parts.length;i++){
   file=join(file,parts[i]);const stat=lstatSync(file);
   if(stat.isSymbolicLink()||(i===parts.length-1?(!stat.isFile()||stat.nlink!==1||stat.size>max):!stat.isDirectory()))throw Error('invalid_build');
  }
  const bytes=readFileSync(file);if(bytes.length>max)throw Error('invalid_build');return bytes;
 };
 const manifest=JSON.parse(verifiedRead('.vite/manifest.json',1024*1024).toString('utf8'));
 if(!manifest||typeof manifest!=='object'||Array.isArray(manifest)||!manifest['index.html']?.isEntry)throw Error('invalid_build');
 const paths=new Set(['index.html','livro-logo.jpg','estudo.jpg','livros.jpg','planejatech-icon.svg']);
 for(const entry of Object.values(manifest)){
  for(const path of [entry?.file,...(entry?.css??[]),...(entry?.assets??[])]){
   if(typeof path!=='string'||!path.startsWith('assets/'))throw Error('invalid_build');
   paths.add(path);
  }
 }
 if(paths.size>256)throw Error('invalid_build');
 for(const path of paths){
  const type=mime[extname(path).toLowerCase()];if(!type)throw Error('invalid_build');
  const bytes=verifiedRead(path);if((total+=bytes.length)>32*1024*1024)throw Error('invalid_build');
  assets.set('/'+path,{type,bytes});
 }
 assets.set('/',assets.get('/index.html'));
 return assets;
}

export async function startLocalApplication({dataDirectory,port=0,now=()=>performance.now(),requireAssets=false,catalogOnly=false,modelCatalogAuthorization=null,planSampleAuthorization=null,planIntegrationAuthorization=null,integrationDirectory=null,planInterface=false,nativeProtector=null,versionedTermsFixture=null,applicationRelease=null,nativeLegalHost=null,nativeAttemptJournal=false,nativeJournalBinding=null,prospectiveSharedPresentationFixture=false}={}){
 if(!Number.isInteger(port)||port<0||port>65535||typeof now!=='function'||typeof requireAssets!=='boolean'||typeof catalogOnly!=='boolean'||typeof planInterface!=='boolean'||nativeProtector!==null&&(process.platform!=='android'||!planIntegrationAuthorization||typeof nativeProtector.protect!=='function'||typeof nativeProtector.unprotect!=='function')||(!catalogOnly&&(modelCatalogAuthorization!==null||planSampleAuthorization!==null))||(planSampleAuthorization!==null&&typeof planSampleAuthorization!=='function'))throw Error('invalid_runtime');
 // Historical development-only integration: no packaged or live mode can
 // select this fixture. Final launchers must supply verified packaged identity
 // and remove the legacy path after final plan/schema rebind.
 if(applicationRelease!==null&&versionedTermsFixture!==null)throw Error('invalid_runtime');
 const packagedRelease=applicationRelease===null?null:validateReleaseIdentity(applicationRelease,{expectedKind:'packaged'});
 // Native host-only lab injection; no Android runtime or production launcher activation.
 if(nativeLegalHost!==null&&(process.platform!=='linux'||!versionedTermsFixture||applicationRelease!==null||!['begin','reserve','guard','invalidate','finish','readback'].every(k=>typeof nativeLegalHost[k]==='function')))throw Error('invalid_native_lab');
 if(typeof nativeAttemptJournal!=='boolean'||nativeAttemptJournal&&(nativeLegalHost===null||typeof nativeLegalHost.terminalStatus!=='function'))throw Error('invalid_native_journal_lab');
 if(nativeJournalBinding!==null&&(!['provision','required'].includes(nativeJournalBinding)||!nativeAttemptJournal||!['holdJournalLock','journalLockValid'].every(k=>typeof nativeLegalHost[k]==='function')))throw Error('invalid_native_journal_binding');

 let releaseFixture=null;
 if(versionedTermsFixture!==null){
  if(modelCatalogAuthorization!==null||planSampleAuthorization!==null||planIntegrationAuthorization!==null||nativeProtector!==null)throw Error('invalid_runtime');
  releaseFixture=validateReleaseIdentity(versionedTermsFixture,{expectedKind:'fixture'});
 }
 // Defense in depth for an installed payload: the ordinary package
 // launchers verified the manifest already. Even direct invocation of this
 // runtime cannot silently fall back to the historical terms-only path
 // when its installed identity marker exists. This is a consistency check,
 // not authentication of an unsigned local package against arbitrary rewrite.
 const marker=join(dirname(fileURLToPath(import.meta.url)),'installed-release.json');
 let markerStat=null;
 try{markerStat=lstatSync(marker)}catch(error){if(error?.code!=='ENOENT')throw Error('invalid_installed_release');}
 if(markerStat){
  if(!packagedRelease||releaseFixture||!markerStat.isFile()||markerStat.isSymbolicLink()||markerStat.nlink!==1||markerStat.size<1||markerStat.size>1024)throw Error('invalid_installed_release');
  const expected=encodeReleaseMetadata(packagedRelease,{expectedKind:'packaged'}).bytes;
  if(!readFileSync(marker).equals(expected))throw Error('invalid_installed_release');
 }
 if(process.platform==='android'&&!packagedRelease&&!releaseFixture)throw Error('invalid_installed_release');
 const integrated=planIntegrationAuthorization!==null;
 if(integrated&&(catalogOnly||typeof planIntegrationAuthorization!=='function'||typeof integrationDirectory!=='string'||!isAbsolute(integrationDirectory)||resolve(integrationDirectory)===resolve(dataDirectory)||!relative(resolve(dataDirectory),resolve(integrationDirectory)).startsWith('..'+(process.platform==='win32'?'\\':'/'))||!relative(resolve(integrationDirectory),resolve(dataDirectory)).startsWith('..'+(process.platform==='win32'?'\\':'/')))||!integrated&&integrationDirectory!==null)throw Error('invalid_runtime');
 if(integrated)assertDataOutsideAssets(integrationDirectory);
 assertDataOutsideAssets(dataDirectory);
 const assets=snapshotAssets(defaultAssets);
 if(requireAssets&&!assets.has('/'))throw Error('invalid_build');
 const iaDir=integrated?integrationDirectory:dataDirectory,iaAuth=integrated?planIntegrationAuthorization:modelCatalogAuthorization;
 const store=openCurriculumStore(dataDirectory,{migrations:appMigrations,enforceCatalog:true});
 let rights,creativeAssistant,studio2,studioMedia,composition,presentation,planning,profile,options,students,diary,assessments,followup,studentRecord,reports,agenda,materials,creative,animation,dashboard,assistant,external,modelCatalog,chatGPTPlan;try{studio2=openStudioStore(dataDirectory);creativeAssistant=openCreativeAssistant(dataDirectory);studioMedia=openMediaStore(dataDirectory);composition=openCompositionStore(dataDirectory);presentation=openPresentationStore(dataDirectory,{prospectiveSharedPresentationFixture});planning=openPlanningStore(dataDirectory,{enforceCatalog:true});profile=openProfileStore(dataDirectory,{versionedTermsFixture:releaseFixture,applicationRelease:packagedRelease});rights=openRightsStore(dataDirectory,profile);options=openEssentialStore(dataDirectory);students=openStudentStore(dataDirectory);diary=openDiaryStore(dataDirectory);assessments=openAssessmentStore(dataDirectory);followup=openFollowupStore(dataDirectory);studentRecord=openStudentRecordStore(dataDirectory);reports=openReportStore(dataDirectory);agenda=openAgendaStore(dataDirectory);materials=openMaterialsStore(dataDirectory);creative=openCreativeStore(dataDirectory);animation=openAnimationStore(dataDirectory);dashboard=openDashboardStore(dataDirectory);assistant=openAssistantStore(dataDirectory);external=openExternalStore(dataDirectory);modelCatalog=openModelCatalog(iaDir,iaAuth===null?{}:{mode:'live',authorizeLive:iaAuth,...(nativeProtector?{nativeProtector}:{})});chatGPTPlan=openChatGPTPlan(iaDir,{...(iaAuth===null?{}:{mode:'live',authorizeLive:iaAuth,...(nativeProtector?{nativeProtector}:{})}),authorizeGeneration:planSampleAuthorization??undefined,contextual:!catalogOnly})}catch(error){chatGPTPlan?.close();modelCatalog?.close();external?.close();assistant?.close();dashboard?.close();presentation?.close();composition?.close();studioMedia?.close();creativeAssistant?.close();studio2?.close();animation?.close();creative?.close();materials?.close();agenda?.close();reports?.close();studentRecord?.close();followup?.close();assessments?.close();diary?.close();students?.close();options?.close();rights?.close();profile?.close();planning?.close();store.close();throw error;}
 const bootstrap=token(),deadline=now()+5*60*1000;
 let used=false,session=null,csrf=null,origin,closed=false;
 let nativeUnknown=false,nativeUncertainOperation=null,nativeIntent=null;
 const deniedJournal=Object.freeze({status:()=>({valid:false,pending:null,full:true}),inventory:()=>({valid:false}),admit:()=>{throw Error('journal_unavailable')},terminal:()=>{throw Error('journal_unavailable')}});
 function createJournal(){
  if(!nativeAttemptJournal)return null;
  try{
   // Unbound R20 exists only as preserved historical host test mode, never
   // permitted to open a database carrying a bound instance marker.
   if(nativeJournalBinding===null)return profile.nativeJournalInstance().state==='missing'?openNativeAttemptJournal(dataDirectory):deniedJournal;
   if(!nativeLegalHost.holdJournalLock(dataDirectory)||!nativeLegalHost.journalLockValid())return deniedJournal;
   let anchor=profile.nativeJournalInstance(),createBound=false;
   if(anchor.state==='missing'&&nativeJournalBinding==='provision'){
    // Only explicit pristine provisioning. Never heal one-sided evidence.
    try{lstatSync(join(dataDirectory,'native-legal-attempts'));return deniedJournal}catch(error){if(error?.code!=='ENOENT')return deniedJournal}
    anchor=profile.nativeJournalProvision(randomUUID());createBound=true;
   }
   if(anchor.state!=='valid')return deniedJournal;
   const binding={instanceId:anchor.instanceId,anchorSha256:anchor.anchorSha256};
   const lockValid=()=>{const now=profile.nativeJournalInstance();return nativeLegalHost.journalLockValid()&&now.state==='valid'&&now.instanceId===binding.instanceId&&now.anchorSha256===binding.anchorSha256;};
   const raw=openNativeAttemptJournal(dataDirectory,{binding,createBound,lockValid});
   // Provision a zero head only with this same explicit fresh DB+FS
   // creation. Never infer an empty or prior head from journal contents.
   if(createBound&&profile.nativeJournalHeadInitialize(raw.inventory()).state!=='valid')return deniedJournal;
   function verifiedHead(){
    const i=raw.inventory(),h=profile.nativeJournalHead();
    return i.valid&&h.state==='valid'&&h.instanceId===i.instanceId&&h.anchorSha256===i.anchorSha256&&h.manifestSha256===i.manifestSha256&&h.inventorySha256===i.inventorySha256&&h.attempts===i.attempts&&h.closed===i.closed&&h.pending===i.pending?{head:h,inventory:i}:null;
   }
   function append(method,...args){
    const before=verifiedHead();if(!before)throw Error('journal_head_unavailable');
    const oldRecords=raw.corpus();if(hash(JSON.stringify(oldRecords))!==before.inventory.inventorySha256)throw Error('journal_head_unavailable');
    // Persist record + fsync first. Then advance SQLite head transactionally
    // against exact prior digest; no new native begin before both succeed.
    const result=raw[method](...args),after=raw.inventory(),newRecords=raw.corpus();
    if(!after.valid||hash(JSON.stringify(newRecords))!==after.inventorySha256)throw Error('journal_head_unavailable');
    const op=method==='admit'?args[0].operation:args[0].operationId,oldMap=new Map(oldRecords.map(x=>[x.operationId,x])),newMap=new Map(newRecords.map(x=>[x.operationId,x]));
    const prior=oldMap.get(op),next=newMap.get(op);
    const appendOnly=method==='admit'?!prior&&!!next&&next.terminalSha256===null&&newMap.size===oldMap.size+1:!!prior&&!!next&&prior.attemptSha256===next.attemptSha256&&prior.terminalSha256===null&&next.terminalSha256!==null&&newMap.size===oldMap.size;
    if(!appendOnly||oldRecords.some(x=>x.operationId!==op&&JSON.stringify(x)!==JSON.stringify(newMap.get(x.operationId))))throw Error('journal_head_unavailable');
    const advanced=profile.nativeJournalHeadAdvance(before.head.headSha256,after);
    if(advanced.state!=='valid'||!verifiedHead())throw Error('journal_head_unavailable');
    return result;
   }
   return Object.freeze({
    status:()=>verifiedHead()?raw.status():{valid:false,pending:null,full:true},
    inventory:()=>{const v=verifiedHead();return v?{...v.inventory,headSequence:v.head.sequence,headSha256:v.head.headSha256}:{valid:false}},
    admit:(...args)=>append('admit',...args),
    terminal:(...args)=>append('terminal',...args)
   });
  }catch{return deniedJournal}
 }
 const journal=createJournal();
 function boundEvidence(){
  if(profile.nativeJournalInstance().state!=='missing')return true;
  try{lstatSync(join(dataDirectory,'native-legal-attempts','instance.json'));return true}catch(e){return e?.code!=='ENOENT'}
 }
 const boundFallbackDenied=nativeJournalBinding===null&&boundEvidence();

 const journalStatus=()=>{const j=journal.status();return j.valid&&j.closed.every(x=>profile.nativeJournalClosed(x.attempt,x.terminal))?j:{valid:false,pending:null,full:true};};
 const journalClear=()=>{if(!journal)return true;const j=journalStatus();return j.valid&&!j.pending;};
 function journalResolveNegative(attempt){
  if(!journal||!attempt||nativeIntent?.operation!==attempt.operationId)return false;
  const state=nativeLegalHost.terminalStatus(attempt.operationId);
  if(!['not_started','rolled_back'].includes(state)||!profile.nativeOperationAbsent(attempt.operationId))return false;
  journal.terminal(attempt,state);nativeIntent=null;nativeUnknown=false;nativeUncertainOperation=null;return true;
 }
 function journalAdmitReady(){
  if(!journal)return true;
  try{const j=journalStatus();if(!j.valid||j.full)return false;if(!j.pending)return true;if(nativeIntent?.revoked===true)return false;return journalResolveNegative(j.pending);}catch{return false}
 }
 function journalSubmitEligible(binding){
  if(!journal)return true;
  const j=journalStatus(),a=j.pending;
  return j.valid&&a&&nativeIntent?.revoked!==true&&nativeIntent?.operation===binding.operation&&a.operationId===binding.operation&&a.scopeSha256===binding.releaseScope&&a.payloadSha256===binding.payload;
 }

 const hash=v=>createHash('sha256').update(v,'utf8').digest('hex');
 function nativeBinding(snapshot){
  const legal=profile.privacy(),r=releaseFixture;
  return Object.freeze({mode:snapshot.mode,session:hash(session),csrf:hash(csrf),origin,release:r.versionName,terms:legal.terms.sha256,notice:legal.notice.sha256,flow:snapshot.mode==='existing'?'existing_reaccept':snapshot.mode==='repair'?'profile_repair':'profile_first',identity:'teacher_profile:1',revision:snapshot.expectedRevision,payload:hash(JSON.stringify(snapshot)),operation:snapshot.operationId,hostEpoch:1,releaseCode:r.versionCode,releaseSource:r.source,releaseScope:legal.release.scopeSha256,termsVersion:legal.terms.version,noticeVersion:legal.notice.version});
 }

 const server=createServer({requestTimeout:10000,headersTimeout:8000,maxHeaderSize:8192},async(req,res)=>{
  res.setHeader('Content-Security-Policy',CSP);res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Permissions-Policy','microphone=(self), camera=(), display-capture=()');
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');res.setHeader('X-Frame-Options','DENY');
  if(oneHeader(req,'host')!==new URL(origin).host){send(res,403,{error:'forbidden'});return;}
  const path=req.url;
  if(typeof path!=='string'||!path.startsWith('/')||path.startsWith('//')||/[\\%?#]/.test(path)||path.includes('/../')||path.endsWith('/..')){send(res,400,{error:'invalid_path'});return;}
  const isSession=()=>session!==null&&same(sessionHeader(req),session);
  const correctOrigin=()=>oneHeader(req,'origin')===origin;
  try{
   if(path==='/session'&&req.method==='POST'){
    if(!correctOrigin()){send(res,403,{error:'forbidden'});return;}
    const body=await input(req);
    if(used||now()>=deadline||!same(body.token,bootstrap)){send(res,403,{error:'forbidden'});return;}
    // No async work occurs between the validation and consuming the token.
    used=true;session=token();csrf=token();
    // No browser cookie: cookies do not distinguish ports on loopback.
    send(res,200,{sessionToken:session,csrfToken:csrf,...(catalogOnly?{catalogOnly:true}:{}),...(integrated?{planOnline:true}:{}),...(planInterface?{planInterface:true}:{})});return;
   }
   if(path==='/session'&&req.method==='GET'){
    if(!isSession()){send(res,401,{error:'session_required'});return;}
    send(res,200,{csrfToken:csrf,...(catalogOnly?{catalogOnly:true}:{}),...(integrated?{planOnline:true}:{}),...(planInterface?{planInterface:true}:{})});return;
   }
   if(path.startsWith('/api/')){
    if(!isSession()){send(res,401,{error:'session_required'});return;}
    if(req.method==='POST'&&(!correctOrigin()||!same(oneHeader(req,'x-csrf-token'),csrf))){send(res,403,{error:'forbidden'});return;}
    if(path==='/api/privacy'&&req.method==='GET'){send(res,200,profile.privacy());return;}
    if(path==='/api/privacy/rights'&&req.method==='POST'){
     if(catalogOnly){send(res,403,{error:'catalog_only'});return;}
     const request=await input(req),knownCorrection=nativeLegalHost!==null&&!boundFallbackDenied&&!nativeUnknown&&journalClear()&&request.action==='correctOwnProfile'&&profile.nativeMayOpen();
     const nativeContinue=knownCorrection&&profile.nativeCapacity(),result=rights.handle(request,{nativeContinue});
     if(knownCorrection&&!nativeContinue){nativeUnknown=true;result.nativeLegalContinuation='capacity_exhausted';}
     // Rights are independent. A verified correction changes the profile
     // revision and revokes only the outstanding typed native intent.
     if(nativeLegalHost!==null&&nativeIntent&&request.action==='correctOwnProfile'&&result.profile?.revision!==nativeIntent.revision){
      // Preserve only the revoked attempt correlation for an exact durable
      // negative GET. It is explicitly ineligible for grant submission or
      // implicit admission; no new operation until authoritative resolution.
      const operation=nativeIntent.operation;
      if(journal)nativeIntent={operation,revision:nativeIntent.revision,revoked:true};
      try{nativeLegalHost.invalidate(operation);}catch{nativeUnknown=true;nativeUncertainOperation=operation;}
      if(!journal)nativeIntent=null;
     }
     send(res,200,result);return;
    }
    if(boundFallbackDenied){
     if(req.method==='GET'&&path.startsWith('/api/privacy/native-recovery/')){send(res,200,{state:'unknown'});return;}
     if(req.method==='POST'&&['/api/profile','/api/privacy/accept','/api/privacy/native-prepare'].includes(path)){send(res,403,{error:'native_legal_required'});return;}
     send(res,428,{error:'terms_required'});return;
    }
    if(nativeLegalHost!==null){
     if(path==='/api/privacy/native-prepare'&&req.method==='POST'){
      if(nativeUnknown){send(res,403,{error:'native_legal_required'});return;}
      const request=await input(req);
      if(nativeUnknown||!journalAdmitReady()){send(res,403,{error:'native_legal_required'});return;}
      if(!profile.nativeCapacity()){send(res,503,{error:'native_legal_capacity'});return;}
      let snapshot;try{snapshot=profile.nativeSnapshot(request);}catch{send(res,403,{error:'native_legal_required'});return;}
      const challenge=randomBytes(32).toString('hex'),binding=nativeBinding(snapshot);
      let attempt=null;try{if(journal)attempt=journal.admit(binding);}catch{send(res,403,{error:'native_legal_required'});return;}
      let begun;try{begun=nativeLegalHost.begin(binding,challenge);}catch{nativeUnknown=true;nativeUncertainOperation=snapshot.operationId;send(res,503,{error:'native_legal_required'});return;}
      if(!begun){
       // This exact newly-admitted operation was not begun; no SQLite mutation
       // was even invoked. The durable negative follows that authority.
       if(journal&&attempt)try{if(!profile.nativeOperationAbsent(attempt.operationId))throw Error('operation_exists');journal.terminal(attempt,'not_started');}catch{nativeUnknown=true;nativeUncertainOperation=attempt.operationId;}
       send(res,403,{error:'native_legal_required'});return;
      }
      nativeIntent={operation:snapshot.operationId,revision:snapshot.expectedRevision};
      send(res,200,{challenge});return;
     }
     if(req.method==='GET'&&path.startsWith('/api/privacy/native-recovery/')){
      const id=path.slice('/api/privacy/native-recovery/'.length);
      if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)){send(res,400,{error:'invalid_request'});return;}
      if(journal){
       const j=journalStatus(),closed=j.valid&&j.closed.find(x=>x.attempt.operationId===id);
       // Exact durable negative lookup is read-only, even while another
       // operation is pending. It never clears that operation or its unknown.
       if(closed&&['not_started','rolled_back'].includes(closed.terminal.state)){send(res,200,{state:'not_committed'});return;}
      }
      if(nativeUncertainOperation!==null&&nativeUncertainOperation!==id){send(res,200,{state:'unknown'});return;}
      if(journal){
       const j=journalStatus();
       if(!j.valid||j.pending&&j.pending.operationId!==id){send(res,200,{state:'unknown'});return;}
       if(j.pending){
        try{
         const result=profile.nativeReadback(id,j.pending);
         if(result.state==='committed'){journal.terminal(j.pending,'committed',result.acceptedAt);nativeIntent=null;nativeUnknown=false;nativeUncertainOperation=null;send(res,200,result);return;}
         if(journalResolveNegative(j.pending)){send(res,200,{state:'not_committed'});return;}
        }catch{}
        nativeUnknown=true;nativeUncertainOperation=id;send(res,200,{state:'unknown'});return;
       }
      }
      const result=profile.nativeReadback(id);
      // Unknown historical/random lookup is not evidence of an outstanding
      // transaction when a distinct, verified current acceptance chain exists.
      nativeUnknown=result.state!=='committed'&&(nativeUnknown||nativeIntent!==null||!profile.nativeMayOpen());
      if(!nativeUnknown)nativeUncertainOperation=null;
      send(res,200,result);return;
     }
     if((path==='/api/profile'||path==='/api/privacy/accept')&&req.method==='POST'){
      if(nativeUnknown){send(res,403,{error:'native_legal_required'});return;}
      const request=await input(req);
      if(nativeUnknown){send(res,403,{error:'native_legal_required'});return;}
      if(path==='/api/profile'&&journalClear()&&profile.nativeMayOpen()){
       if(!profile.nativeCapacity()){send(res,503,{error:'native_legal_capacity'});return;}
       if(Object.hasOwn(request,'acceptance')){send(res,403,{error:'native_legal_required'});return;}
       send(res,200,profile.save(request,{nativeContinue:true}));return;
      }
      let snapshot;try{snapshot=profile.nativeSnapshot(request);}catch{send(res,403,{error:'native_legal_required'});return;}
      if((snapshot.mode==='existing')!==(path==='/api/privacy/accept')){send(res,403,{error:'native_legal_required'});return;}
      const binding=nativeBinding(snapshot);
      if(!journalSubmitEligible(binding)){send(res,403,{error:'native_legal_required'});return;}
      let result;
      try{
       result=profile.nativeSave(snapshot,binding,nativeLegalHost);
       if(journal&&result.state==='committed'){
        const attempt=journal.status().pending,observed=profile.nativeReadback(snapshot.operationId,attempt);
        if(!attempt||observed.state!=='committed')throw Error('journal_readback');
        journal.terminal(attempt,'committed',observed.acceptedAt);
       }else if(journal&&result.state==='not_committed'&&!journalResolveNegative(journal.status().pending))throw Error('journal_negative');
      }catch{result={state:'unknown'};}
      if(result.state==='unknown'){nativeUnknown=true;nativeUncertainOperation=snapshot.operationId;}
      if(result.state==='committed'||result.state==='not_committed')nativeIntent=null;
      if(result.state!=='committed'){send(res,result.state==='unknown'?503:403,{error:'native_legal_required'});return;}
      send(res,200,snapshot.mode==='existing'?profile.privacy():profile.inspect().profile);return;
     }
     if(nativeUnknown||!journalClear()||!profile.nativeMayOpen()){send(res,428,{error:'terms_required'});return;}
    }
    if(path==='/api/privacy/accept'&&req.method==='POST'){
     if(catalogOnly){send(res,403,{error:'catalog_only'});return;}
     send(res,200,profile.acceptExisting(await input(req)));return;
    }
    if(!catalogOnly&&path==='/api/profile'&&req.method==='POST'){send(res,200,profile.save(await input(req)));return;}
    if(!profile.accepted()){
     if(catalogOnly&&path==='/api/profile'){send(res,403,{error:'catalog_only'});return;}
     send(res,428,{error:'terms_required'});return;
    }
    if(catalogOnly){
     if(req.method!=='POST'||!['/api/chatgptplan','/api/modelcatalog'].includes(path)){send(res,403,{error:'catalog_only'});return;}
     if(profile.inspect().status!=='ready'){send(res,428,{error:'profile_required'});return;}
     const handler=path==='/api/chatgptplan'?chatGPTPlan:modelCatalog;
     send(res,200,await handler.handle(await input(req)));return;
    }
    if(path==='/api/profile'&&req.method==='GET'){send(res,200,profile.inspect());return;}
    if(profile.inspect().status!=='ready'){send(res,428,{error:'profile_required'});return;}
    if(path==='/api/modelcatalog'&&req.method==='POST'){send(res,200,await modelCatalog.handle(await input(req)));return;}
    if(path==='/api/chatgptplan'&&req.method==='POST'){send(res,200,await chatGPTPlan.handle(await input(req)));return;}
    if(path==='/api/assistant-external'&&req.method==='POST'){send(res,200,await external.handle(await input(req)));return;}
    if(path==='/api/assistant'&&req.method==='POST'){send(res,200,assistant.handle(await input(req)));return;}
    if(path==='/api/dashboard'&&req.method==='POST'){send(res,200,dashboard.handle(await input(req)));return;}
    if(path==='/api/agenda'&&req.method==='POST'){send(res,200,agenda.handle(await input(req)));return;}
    if(path==='/api/creative'&&req.method==='POST'){send(res,200,creative.handle(await input(req,768*1024)));return;}
    if(path==='/api/animation'&&req.method==='POST'){send(res,200,animation.handle(await input(req)));return;}
    if(path==='/api/studio2'&&req.method==='POST'){const payload=await input(req,256*1024);send(res,200,presentationActions.has(payload.action)?presentation.handle(payload):compositionActions.has(payload.action)?composition.handle(payload):studio2.handle(payload));return;}
    if(prospectiveSharedPresentationFixture===true&&path==='/api/studio2/audio-presentation-lab'&&req.method==='POST'){send(res,200,presentation.audioLab(await input(req)));return;}
    if(path==='/api/studio2/ai'&&req.method==='POST'){send(res,200,await creativeAssistant.handle(await input(req,16*1024)));return;}
    if(path==='/api/studio2/assets'&&req.method==='POST'){send(res,200,studioMedia.handle(await input(req,1400*1024)));return;}
    if(path==='/api/materials'&&req.method==='POST'){send(res,200,materials.handle(await input(req)));return;}
    if(path==='/api/reports'&&req.method==='POST'){send(res,200,reports.handle(await input(req)));return;}
    if(path==='/api/assessments'&&req.method==='POST'){send(res,200,assessments.handle(await input(req)));return;}
    if(path==='/api/followup'&&req.method==='POST'){send(res,200,followup.handle(await input(req)));return;}
    if(path==='/api/studentrecord'&&req.method==='POST'){send(res,200,studentRecord.handle(await input(req)));return;}
    if(path==='/api/diary'&&req.method==='POST'){send(res,200,diary.handle(await input(req)));return;}
    if(path==='/api/students'&&req.method==='POST'){send(res,200,students.handle(await input(req)));return;}
    if(path==='/api/options'&&req.method==='GET'){send(res,200,options.list());return;}
    if(path==='/api/options'&&req.method==='POST'){send(res,200,options.save(await input(req)));return;}
    if(path==='/api/preferences'&&req.method==='GET'){send(res,200,store.preferences());return;}
    if(path==='/api/preferences'&&req.method==='POST'){send(res,200,store.savePreferences(await input(req)));return;}
    if(path==='/api/classdetails'&&req.method==='POST'){send(res,200,store.saveClassDetails(await input(req)));return;}
    if(path==='/api/classes'&&req.method==='GET'){send(res,200,store.listClassesAndSubjects());return;}
    if(path==='/api/classes'&&req.method==='POST'){
     if(!correctOrigin()||!same(oneHeader(req,'x-csrf-token'),csrf)){send(res,403,{error:'forbidden'});return;}
     const body=await input(req);const saved=store.saveClassAndSubject(body);
     send(res,201,saved);return;
    }
    if(path==='/api/plans'&&req.method==='GET'){send(res,200,planning.listPlans());return;}
    if(path==='/api/catalog'&&req.method==='GET'){send(res,200,planning.catalogInfo());return;}
    if(['/api/periods','/api/lessons'].includes(path)&&req.method==='POST'){
     if(!correctOrigin()||!same(oneHeader(req,'x-csrf-token'),csrf)){send(res,403,{error:'forbidden'});return;}
     const body=await input(req);const saved=path==='/api/periods'?planning.savePeriod(body):planning.saveLesson(body);send(res,200,saved);return;
    }
    send(res,404,{error:'not_found'});return;
   }
   if(req.method!=='GET'){send(res,405,{error:'method_not_allowed'});return;}
   const found=assets.get(path);
   if(!found){send(res,404,{error:'not_found'});return;}
   res.writeHead(200,{'Content-Type':found.type,'Content-Length':found.bytes.length});res.end(found.bytes);
  }catch(error){
   if(res.destroyed||res.writableEnded)return;
   if(error?.status){send(res,error.status,{error:'invalid_request'});return;}
   if(error?.code==='validation_error'){send(res,422,{error:'validation_error',...(error.field?{field:error.field}:{})});return;}
   if(error?.code==='operation_conflict'){send(res,409,{error:'operation_conflict'});return;}
   send(res,503,{error:'storage_unavailable'});
  }
 });
 server.maxHeadersCount=32;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});});
  origin='http://127.0.0.1:'+server.address().port;
 }catch(error){chatGPTPlan.close();modelCatalog.close();external.close();assistant.close();dashboard.close();presentation.close();composition.close();studioMedia.close();creativeAssistant.close();studio2.close();animation.close();creative.close();materials.close();agenda.close();reports.close();studentRecord.close();followup.close();assessments.close();diary.close();students.close();options.close();rights.close();profile.close();planning.close();store.close();throw error;}
 return {address:origin,launchUrl:origin+'/#'+bootstrap,nativeJournalInventory(){if(!journal||nativeJournalBinding===null||!journalStatus().valid)return {valid:false};return journal.inventory()},async close(){
  if(closed)return;closed=true;session=null;csrf=null;
  await new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections();});
  chatGPTPlan.close();modelCatalog.close();external.close();assistant.close();dashboard.close();presentation.close();composition.close();studioMedia.close();creativeAssistant.close();studio2.close();animation.close();creative.close();materials.close();agenda.close();reports.close();studentRecord.close();followup.close();assessments.close();diary.close();students.close();options.close();rights.close();profile.close();planning.close();store.close();
 }};
}
