import {app,BrowserWindow,dialog,Menu,session,shell} from 'electron';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {desktopRequired,desktopWindowOptions,localRequest,externalDestination,allowedDownload} from './policy.mjs';
import {verifyPackageManifest} from '../packaging/homologacao/catalog-online-launcher.mjs';
import {prepareHomologationBase,describeLaunchFailure} from '../packaging/homologacao/private-storage.mjs';
import {startHomologation} from '../packaging/homologacao/launcher.mjs';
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
 if(process.platform!=='win32'||!verifyPackageManifest(root,desktopRequired)){fail('package');return}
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
 if(!app.commandLine.hasSwitch('offline')&&verifyLiveCatalogEnvironment()){
  const result=await dialog.showMessageBox({type:'question',title:'Assistência de IA opcional',message:'Como deseja abrir o PlanejaTech?',detail:'Offline funciona sem conta, rede ou cobrança. A opção online apenas permite a configuração e consultas desta sessão; cada geração ainda exige confirmação.',buttons:['Abrir offline','Disponibilizar IA online'],defaultId:0,cancelId:0,noLink:true});
  if(result.response===1){
   online=verifyNativeVault(base.dir)?.status==='verified';
   if(!online)await dialog.showMessageBox({type:'warning',message:'O cofre não pôde ser verificado. O PlanejaTech será aberto offline.',buttons:['Continuar']});
  }
 }
 if(online){
  try{runtime=await startHomologation(base.dir,()=>online&&verifyLiveCatalogEnvironment())}catch{online=false;await dialog.showMessageBox({type:'warning',message:'A IA online não está disponível nesta sessão. Continuar offline.',buttons:['Continuar']})}
 }
 if(!runtime)runtime=await startHomologation(base.dir);
 const origin=runtime.address,partition=desktopWindowOptions().webPreferences.partition;
 const ses=session.fromPartition(partition);
 ses.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
 ses.setPermissionCheckHandler(()=>false);
 ses.setDevicePermissionHandler(()=>false);
 ses.webRequest.onBeforeRequest({urls:['<all_urls>']},(details,callback)=>callback({cancel:!localRequest(details.url,origin)}));
 Menu.setApplicationMenu(null);
 mainWindow=new BrowserWindow(desktopWindowOptions());
 const wc=mainWindow.webContents;
 const ownTop=value=>{try{const u=new URL(value);return u.origin===origin&&u.pathname==='/'&&!u.search}catch{return false}};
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
  if(sender!==wc||item.getInitiatorOrigin()!==origin||!allowedDownload(item.getURL(),item.getFilename(),origin)){event.preventDefault();return}
  // Keep Chromium's Save As dialog; never choose a filesystem path for the user.
  item.setSaveDialogOptions({title:'Salvar documento do PlanejaTech',defaultPath:join(app.getPath('documents'),item.getFilename())});
 });
 mainWindow.once('ready-to-show',()=>mainWindow?.show());
 mainWindow.on('closed',()=>{mainWindow=null});
 await mainWindow.loadURL(runtime.launchUrl);
}
