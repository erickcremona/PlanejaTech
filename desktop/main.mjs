import {app,BrowserWindow,dialog,Menu,session,shell} from 'electron';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {desktopRequired,desktopWindowOptions,localRequest,externalDestination,allowedDownload,allowedAudioCapture} from './policy.mjs';
import {readVerifiedPackageRelease} from '../packaging/homologacao/catalog-online-launcher.mjs';
import {prepareHomologationBase,describeLaunchFailure} from '../packaging/homologacao/private-storage.mjs';
import {startHomologation,runAutomaticIntegratedGate} from '../packaging/homologacao/launcher.mjs';
import {verifyLiveCatalogEnvironment,verifyNativeVault} from '../packaging/homologacao/catalog-native-proof.mjs';
import {acquireFrontendLease} from '../packaging/homologacao/session-lock.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
let runtime,lease,mainWindow,online=false,quitting=false,shutdownDone=false;
app.setName('PlanejaTech - Estúdio Desktop');
app.enableSandbox();
app.commandLine.appendSwitch('disable-background-networking');
const fail=stage=>{console.error('PLANEJATECH_DESKTOP_'+stage.toUpperCase());dialog.showErrorBox('PlanejaTech',describeLaunchFailure(stage));app.quit()};
async function shutdown(){
 if(quitting)return;quitting=true;online=false;
 try{await runtime?.close()}finally{try{lease?.close()}finally{shutdownDone=true;app.quit()}}
}
app.on('before-quit',event=>{if(!shutdownDone){event.preventDefault();shutdown().catch(()=>{console.error('PLANEJATECH_DESKTOP_SHUTDOWN');app.exit(1)})}});
app.on('window-all-closed',()=>app.quit());
if(!app.requestSingleInstanceLock()){shutdownDone=true;app.quit()}
else{
 app.on('second-instance',()=>{if(mainWindow&&!mainWindow.isDestroyed()){if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus()}});
 app.whenReady().then(start).catch(()=>fail('startup'));
}
async function start(){
 if(process.platform!=='win32'){fail('package');return}
 try{readVerifiedPackageRelease(root,desktopRequired,{expectedVersionName:app.getVersion()})}catch{fail('package');return}
 let base;
 try{
  base=await prepareHomologationBase(process.env.LOCALAPPDATA,async()=>{
   const result=await dialog.showMessageBox({type:'question',title:'Preparar PlanejaTech',message:'Preparar sua pasta privada de trabalho?',detail:'Os dados permanecem neste computador. Nesta versão de homologação, use somente dados fictícios. Nenhuma pasta anterior será substituída.',buttons:['Preparar pasta','Cancelar'],defaultId:0,cancelId:1,noLink:true});
   return result.response===0;
  });
  if(base.status==='cancelled'){app.quit();return}
  lease=acquireFrontendLease(base.dir);
 }catch(error){fail(error?.code==='session_in_use'?'session':'storage');return}
 // --offline can only reduce capability; it is useful for an ordinary offline
 // shortcut and for testing without any provider or native consent bypass.
 online=await runAutomaticIntegratedGate({available:()=>!app.commandLine.hasSwitch('offline')&&verifyLiveCatalogEnvironment(),prove:()=>verifyNativeVault(base.dir),start:value=>value});
 // Preparation is automatic; connecting an account and generating remain explicit user actions.
 if(online){
  try{runtime=await startHomologation(base.dir,()=>online&&verifyLiveCatalogEnvironment(),{interfaceKind:'desktop',expectedVersionName:app.getVersion()})}catch{online=false;console.warn('PLANEJATECH_DESKTOP_AI_UNAVAILABLE')}
 }
 if(!runtime)runtime=await startHomologation(base.dir,null,{interfaceKind:'desktop',expectedVersionName:app.getVersion()});
 const origin=runtime.address,partition=desktopWindowOptions().webPreferences.partition;
 const ses=session.fromPartition(partition);
 // All synchronous checks deny; every capture therefore requires a fresh
 // request-specific native confirmation. Never cache an origin grant.
 ses.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
 ses.setPermissionCheckHandler((_sender,permission)=>{
  if(permission==='media')console.info('PLANEJA_DESKTOP_AUDIO_CHECK default_deny');
  return false;
 });
 ses.setDevicePermissionHandler(()=>false);
 ses.webRequest.onBeforeRequest({urls:['<all_urls>']},(details,callback)=>callback({cancel:!localRequest(details.url,origin)}));
 Menu.setApplicationMenu(null);
 mainWindow=new BrowserWindow({...desktopWindowOptions(),icon:join(root,'desktop/planejatech.ico')});
 const wc=mainWindow.webContents;
 const ownTop=value=>{try{const u=new URL(value);return u.origin===origin&&u.pathname==='/'&&!u.search}catch{return false}};
 let pendingAudio=false,navigationEpoch=0;
 wc.on('did-start-navigation',()=>{navigationEpoch++});
 // Static diagnostic categories only (never origins, media names or user
 // content). They distinguish policy rejection from native dialog failure.
 const audioScopeFailure=(sender,permission,details)=>{try{
  if(permission!=='media')return 'not_media';
  if(mainWindow===null||mainWindow.isDestroyed()||wc.isDestroyed())return 'window_destroyed';
  if(sender!==wc)return 'not_main_webcontents';
  if(!details||details.isMainFrame!==true)return 'not_main_frame';
  if(!ownTop(wc.getURL()))return 'invalid_top_url';
  if(!ownTop(details.requestingUrl))return 'invalid_request_url';
  const requestingOrigin=new URL(details.requestingUrl).origin;
  if(details.securityOrigin!==undefined&&new URL(details.securityOrigin).origin!==requestingOrigin)return 'security_origin_mismatch';
  if(!Array.isArray(details.mediaTypes)||details.mediaTypes.length!==1||details.mediaTypes[0]!=='audio')return 'not_audio_only';
  return allowedAudioCapture({origin,requestingOrigin,isMainFrame:details.isMainFrame,isMainWebContents:sender===wc,permission,mediaTypes:details.mediaTypes,consentGranted:true})?null:'policy_denied';
 }catch{return 'invalid_details'}};
 ses.setPermissionRequestHandler((sender,permission,callback,details)=>{
  const reason=pendingAudio?'concurrent_request':audioScopeFailure(sender,permission,details)??(!mainWindow.isVisible()?'window_not_visible':!mainWindow.isFocused()?'window_not_focused':null);
  if(reason){if(permission==='media')console.info('PLANEJA_DESKTOP_AUDIO_REQUEST denied_'+reason);callback(false);return}
  // A native modal interaction is the trusted gesture, not a value from JS.
  pendingAudio=true;const epoch=navigationEpoch,window=mainWindow;
  console.info('PLANEJA_DESKTOP_AUDIO_REQUEST dialog_requested');
  const complete=(granted,category)=>{pendingAudio=false;console.info('PLANEJA_DESKTOP_AUDIO_REQUEST '+category);callback(granted)};
  void dialog.showMessageBox(window,{type:'question',title:'Microfone do PlanejaTech',message:'Autorizar gravação de voz neste momento?',detail:'Somente o microfone. Grave sua própria voz ou áudio autorizado; o arquivo permanece no seu dispositivo.',buttons:['Autorizar gravação','Cancelar'],defaultId:1,cancelId:1,noLink:true})
   .then(result=>{
    if(result.response!==0){complete(false,'native_cancelled');return}
    const changed=epoch!==navigationEpoch||mainWindow!==window||audioScopeFailure(sender,permission,details)!==null;
    complete(!changed,changed?'dialog_scope_lost':'native_granted');
   },()=>complete(false,'dialog_error'));
 });
 wc.on('will-navigate',(event,value)=>{if(!ownTop(event.url??value))event.preventDefault()});
 wc.on('will-redirect',(event,value)=>{if(!ownTop(event.url??value))event.preventDefault()});
 wc.on('will-frame-navigate',details=>{if(!details.isMainFrame||!ownTop(details.url))details.preventDefault()});
 wc.on('will-attach-webview',event=>event.preventDefault());
 wc.setWindowOpenHandler(details=>{
  const destination=externalDestination(details.url,online);
  if(destination)void dialog.showMessageBox(mainWindow,{type:'question',message:'Abrir o site oficial no navegador?',detail:'O PlanejaTech permanecerá nesta janela.',buttons:['Abrir site','Cancelar'],defaultId:1,cancelId:1,noLink:true}).then(r=>{if(r.response===0)return shell.openExternal(destination)}).catch(()=>{if(mainWindow&&!mainWindow.isDestroyed())void dialog.showMessageBox(mainWindow,{type:'warning',message:'Não foi possível abrir o navegador.',buttons:['OK']})});
  return {action:'deny'};
 });
 ses.on('will-download',(event,item,sender)=>{
  if(sender!==wc||item.getInitiatorOrigin()!==origin||!allowedDownload(item.getURL(),item.getFilename(),origin,item.getMimeType())){event.preventDefault();return}
  // Keep Chromium's Save As dialog; never choose a filesystem path for the user.
  item.setSaveDialogOptions({title:'Salvar documento do PlanejaTech',defaultPath:join(app.getPath('documents'),item.getFilename())});
 });
 mainWindow.once('ready-to-show',()=>mainWindow?.show());
 mainWindow.on('closed',()=>{mainWindow=null});
 await mainWindow.loadURL(runtime.launchUrl);
}
