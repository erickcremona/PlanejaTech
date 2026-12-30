import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {join,resolve,win32} from 'node:path';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {_electron,chromium,expect} from '../frontend/node_modules/@playwright/test/index.mjs';
import {ensureProfile,ensureTerms} from '../frontend/tests/profile-fixture.mjs';
import {prepareHomologationBase} from '../packaging/homologacao/private-storage.mjs';
import {homologationDirectory,startHomologation} from '../packaging/homologacao/launcher.mjs';
import {acquireFrontendLease} from '../packaging/homologacao/session-lock.mjs';
import {DatabaseSync} from 'node:sqlite';
import {studioMigrations} from '../src/runtime/database.mjs';
import {verifyPackageManifest} from '../packaging/homologacao/catalog-online-launcher.mjs';
import {desktopRequired} from './policy.mjs';

const [exeArg,localArg,outArg]=process.argv.slice(2);
if(process.platform!=='win32'||!exeArg||!localArg||!outArg)throw Error('Windows and isolated fixture paths required');
const exe=resolve(exeArg),local=resolve(localArg),out=resolve(outArg);
await mkdir(local,{recursive:true});await mkdir(out,{recursive:true});
const root=join(resolve(exe,'..'),'resources','app');
assert.equal(verifyPackageManifest(root,desktopRequired),true);
const base=await prepareHomologationBase(local,async()=>true);assert.equal(base.status,'ready');
const data=homologationDirectory(base.dir),dbPath=join(data,'planejatech.sqlite3');
let desktop,web,lease,browser,microphoneFailure=null,desktopOpened=false;const evidence=[];
function mark(s){evidence.push(s);console.log('PASS '+s)}
async function openDesktop({syntheticMic=false}={}){
 desktop=await _electron.launch({executablePath:exe,args:['--offline',...(syntheticMic?['--use-fake-device-for-media-stream']:[])],env:{...process.env,LOCALAPPDATA:local,ELECTRON_RUN_AS_NODE:'1'},timeout:120000});
 const page=await desktop.firstWindow({timeout:120000});page.setDefaultTimeout(30000);
 await ensureTerms(page,{forbid:desktopOpened,timeout:90000});desktopOpened=true;
 const p=await desktop.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0],pref=w.webContents.getLastWebPreferences();return {node:process.versions.node,electron:process.versions.electron,visible:w.isVisible(),sandbox:pref.sandbox,contextIsolation:pref.contextIsolation,nodeIntegration:pref.nodeIntegration,webSecurity:pref.webSecurity,webviewTag:pref.webviewTag}});
 assert.equal(p.electron,'45.8.2');assert.equal(p.sandbox,true);assert.equal(p.contextIsolation,true);assert.equal(p.nodeIntegration,false);assert.equal(p.webSecurity,true);assert.equal(p.webviewTag,false);
 await expect.poll(async()=>desktop.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isVisible()),{timeout:30000}).toBe(true);
 assert.equal(await page.evaluate(()=>typeof require), 'undefined');assert.equal(await page.evaluate(()=>typeof process),'undefined');
 assert.match(page.url(),/^http:\/\/127\.0\.0\.1:\d+\/$/);
 assert.throws(()=>acquireFrontendLease(base.dir),/session_in_use/);
 return page;
}
// EC04 actual installed render and native Save As, independent of the
// historical download-path simulation. The only editable pathname here is
// the QA output path in the verified modal's existing filename control.
async function desktopSaveVideoDialog(destination,expectedName,imageName){
 assert.equal(resolve(destination,'..'),out,'QA copy must remain in evidence directory');
 assert.match(expectedName,/\.(mp4|webm)$/i);
 const identity=await desktop.evaluate(({BrowserWindow})=>{const ws=BrowserWindow.getAllWindows();if(ws.length!==1)throw Error('one window required');const h=ws[0].getNativeWindowHandle();return {pid:process.pid,hwnd:(h.length===8?h.readBigUInt64LE():BigInt(h.readUInt32LE())).toString()}});
 const script=String.raw`
 $ErrorActionPreference='Stop'
 Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Drawing,System.Windows.Forms
 Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class PlanejaSaveDialog {
 delegate bool Visit(IntPtr h,IntPtr l);
 [DllImport("user32.dll")]static extern bool EnumWindows(Visit v,IntPtr l);
 [DllImport("user32.dll")]static extern bool EnumChildWindows(IntPtr h,Visit v,IntPtr l);
 [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
 [DllImport("user32.dll")]static extern IntPtr GetWindow(IntPtr h,uint cmd);
 [DllImport("user32.dll")]public static extern bool IsWindow(IntPtr h);
 [DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")]public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")]public static extern bool IsWindowEnabled(IntPtr h);
 [DllImport("user32.dll")]public static extern bool IsChild(IntPtr p,IntPtr c);
 [DllImport("user32.dll")]public static extern int GetDlgCtrlID(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr h,StringBuilder b,int n);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetClassName(IntPtr h,StringBuilder b,int n);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern IntPtr SendMessageTimeout(IntPtr h,uint m,UIntPtr w,StringBuilder l,uint flags,uint timeout,out UIntPtr r);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern IntPtr SendMessageTimeout(IntPtr h,uint m,UIntPtr w,string l,uint flags,uint timeout,out UIntPtr r);
 [DllImport("user32.dll")]static extern IntPtr SendMessageTimeout(IntPtr h,uint m,UIntPtr w,IntPtr l,uint flags,uint timeout,out UIntPtr r);
 [StructLayout(LayoutKind.Sequential)]public struct Rect{public int Left,Top,Right,Bottom;public int Width{get{return Right-Left;}}public int Height{get{return Bottom-Top;}}}
 [DllImport("user32.dll")]static extern bool GetWindowRect(IntPtr h,out Rect r);
 public static Rect Bounds(IntPtr h){Rect r;GetWindowRect(h,out r);return r;}
 [StructLayout(LayoutKind.Sequential)]struct GuiThreadInfo{public uint cbSize,flags;public IntPtr hwndActive,hwndFocus,hwndCapture,hwndMenuOwner,hwndMoveSize,hwndCaret;public Rect rcCaret;}
 [DllImport("user32.dll")]static extern bool GetGUIThreadInfo(uint thread,ref GuiThreadInfo g);
 [StructLayout(LayoutKind.Sequential)]struct Point{public int X,Y;}
 [DllImport("user32.dll")]static extern IntPtr WindowFromPoint(Point p);
 [DllImport("user32.dll")]static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")]static extern void mouse_event(uint flags,uint dx,uint dy,uint data,UIntPtr extra);
 public static bool Focused(IntPtr popup,IntPtr edit,uint pid){if(GetForegroundWindow()!=popup||!IsChild(popup,edit)||Pid(edit)!=pid||Class(edit)!="Edit"||!IsWindowVisible(edit)||!IsWindowEnabled(edit))return false;uint ownerPid;uint t=GetWindowThreadProcessId(popup,out ownerPid);var g=new GuiThreadInfo();g.cbSize=(uint)Marshal.SizeOf(typeof(GuiThreadInfo));return ownerPid==pid&&t!=0&&GetGUIThreadInfo(t,ref g)&&g.hwndActive==popup&&g.hwndFocus==edit;}
 public static bool FocusByObservedClick(IntPtr owner,IntPtr popup,IntPtr edit,uint pid){if(!Owns(owner,popup,pid)||GetForegroundWindow()!=popup||Title(popup)!="Salvar documento do PlanejaTech"||!IsChild(popup,edit)||Pid(edit)!=pid||Class(edit)!="Edit"||GetDlgCtrlID(edit)!=1001||!IsWindowVisible(edit)||!IsWindowEnabled(edit))return false;Rect r;if(!GetWindowRect(edit,out r)||r.Width<4||r.Height<4)return false;var p=new Point{X=r.Left+r.Width/2,Y=r.Top+r.Height/2};if(WindowFromPoint(p)!=edit||!SetCursorPos(p.X,p.Y)||GetForegroundWindow()!=popup||WindowFromPoint(p)!=edit)return false;mouse_event(2,0,0,0,UIntPtr.Zero);mouse_event(4,0,0,0,UIntPtr.Zero);return true;}

 public static uint Pid(IntPtr h){uint p;GetWindowThreadProcessId(h,out p);return p;}
 public static string Title(IntPtr h){var b=new StringBuilder(256);GetWindowText(h,b,b.Capacity);return b.ToString();}
 public static string Class(IntPtr h){var b=new StringBuilder(128);GetClassName(h,b,b.Capacity);return b.ToString();}
 public static bool Owns(IntPtr owner,IntPtr popup,uint pid){if(!IsWindow(popup)||popup==owner||Pid(popup)!=pid)return false;for(int i=0;i<8;i++){popup=GetWindow(popup,4);if(popup==IntPtr.Zero||Pid(popup)!=pid)return false;if(popup==owner)return true;}return false;}
 public static IntPtr[] Popups(IntPtr owner,uint pid){var a=new List<IntPtr>();EnumWindows((h,l)=>{if(Owns(owner,h,pid)&&IsWindowVisible(h)&&Title(h)=="Salvar documento do PlanejaTech"&&a.Count<3)a.Add(h);return true;},IntPtr.Zero);return a.ToArray();}
 public static IntPtr[] Children(IntPtr popup,uint pid){var a=new List<IntPtr>();EnumChildWindows(popup,(h,l)=>{if(Pid(h)==pid&&IsChild(popup,h)&&a.Count<128)a.Add(h);return a.Count<128;},IntPtr.Zero);return a.ToArray();}
 public static string Text(IntPtr popup,IntPtr child,uint pid){if(!IsChild(popup,child)||Pid(child)!=pid)return "";var b=new StringBuilder(512);UIntPtr r;return SendMessageTimeout(child,13,new UIntPtr((uint)b.Capacity),b,3,500,out r)==IntPtr.Zero?"":b.ToString();}
 public static bool SetFile(IntPtr popup,IntPtr child,uint pid,string before,string after){if(!IsChild(popup,child)||Pid(child)!=pid||Class(child)!="Edit"||!IsWindowVisible(child)||!IsWindowEnabled(child)||Text(popup,child,pid)!=before)return false;UIntPtr r;return SendMessageTimeout(child,12,UIntPtr.Zero,after,3,2000,out r)!=IntPtr.Zero&&Text(popup,child,pid)==after;}
 public static bool Click(IntPtr owner,IntPtr popup,IntPtr child,uint pid){if(!Owns(owner,popup,pid)||Title(popup)!="Salvar documento do PlanejaTech"||!IsChild(popup,child)||Pid(child)!=pid||Class(child)!="Button"||!IsWindowVisible(child)||!IsWindowEnabled(child))return false;string title=Text(popup,child,pid).Replace("&","").Trim();if(title!="Save"&&title!="Salvar")return false;UIntPtr r;return SendMessageTimeout(child,0xf5,UIntPtr.Zero,IntPtr.Zero,3,5000,out r)!=IntPtr.Zero;}
}
'@
 $appPid=[uint32]$env:PLANEJA_SAVE_PID
 $owner=[IntPtr]::new([long]$env:PLANEJA_SAVE_HWND)
 if(![PlanejaSaveDialog]::IsWindow($owner) -or [PlanejaSaveDialog]::Pid($owner) -ne $appPid -or (Get-Process -Id ([int]$appPid)).SessionId -ne (Get-Process -Id $PID).SessionId){throw 'Unverified native Save As owner'}
 $deadline=[DateTime]::UtcNow.AddSeconds(35);$popup=[IntPtr]::Zero;$edit=[IntPtr]::Zero;$button=[IntPtr]::Zero;$previous='';$records=@();$pickMethod='none';$uiaEdit=$null;$uiaButton=$null
 do{
  $popups=[PlanejaSaveDialog]::Popups($owner,$appPid)
  if($popups.Count -eq 1){
   $popup=$popups[0];$edits=@();$buttons=@();$records=@()
   foreach($child in [PlanejaSaveDialog]::Children($popup,$appPid)){
    $class=[PlanejaSaveDialog]::Class($child);$caption=''
    if($class -eq 'Edit' -or $class -eq 'Button'){$caption=[PlanejaSaveDialog]::Text($popup,$child,$appPid)}
    if($records.Count -lt 30){$records+=@{class=$class;id=[PlanejaSaveDialog]::GetDlgCtrlID($child);exactFilename=(($caption -ceq $env:PLANEJA_SAVE_NAME -or $caption -ceq [IO.Path]::GetFileNameWithoutExtension($env:PLANEJA_SAVE_NAME)));saveButton=($caption.Replace('&','').Trim() -in @('Save','Salvar'));visible=[PlanejaSaveDialog]::IsWindowVisible($child);enabled=[PlanejaSaveDialog]::IsWindowEnabled($child)}}
    if([PlanejaSaveDialog]::IsWindowVisible($child) -and [PlanejaSaveDialog]::IsWindowEnabled($child)){
     if($class -eq 'Edit' -and ($caption -ceq $env:PLANEJA_SAVE_NAME -or $caption -ceq [IO.Path]::GetFileNameWithoutExtension($env:PLANEJA_SAVE_NAME))){$edits+=,$child}
     if($class -eq 'Button' -and $caption.Replace('&','').Trim() -in @('Save','Salvar')){$buttons+=,$child}
    }
   }
   if($edits.Count -eq 1 -and $buttons.Count -eq 1){$edit=$edits[0];$button=$buttons[0];$previous=[PlanejaSaveDialog]::Text($popup,$edit,$appPid);$pickMethod='win32';break}
   if($edits.Count -le 1 -and $buttons.Count -le 1){
    try{
     $element=[System.Windows.Automation.AutomationElement]::FromHandle($popup)
     $pidCondition=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ProcessIdProperty,[int]$appPid)
     $editType=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Edit)
     $buttonType=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Button)
     $ue=@();$ub=@()
     foreach($control in $element.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.AndCondition]::new($pidCondition,$editType))){
      if(!$control.Current.IsEnabled -or $control.Current.IsOffscreen){continue}
      try{$vp=$control.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern);if(!$vp.Current.IsReadOnly -and ($vp.Current.Value -ceq $env:PLANEJA_SAVE_NAME -or $vp.Current.Value -ceq [IO.Path]::GetFileNameWithoutExtension($env:PLANEJA_SAVE_NAME))){$ue+=,$control}}catch{}
     }
     foreach($control in $element.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.AndCondition]::new($pidCondition,$buttonType))){
      if($control.Current.IsEnabled -and !$control.Current.IsOffscreen -and $control.Current.Name.Replace('&','').Trim() -in @('Save','Salvar')){$ub+=,$control}
     }
     if($ue.Count -eq 1 -and $ub.Count -eq 1){$uiaEdit=$ue[0];$uiaButton=$ub[0];$previous=$uiaEdit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value;$pickMethod='uia';break}
    }catch{}
   }
  }
  Start-Sleep -Milliseconds 400
 }while([DateTime]::UtcNow -lt $deadline)
 @{ownerVerified=$true;popupObserved=($popup -ne [IntPtr]::Zero);method=$pickMethod;controls=$records} | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 $env:PLANEJA_SAVE_DIAGNOSTIC
 if($pickMethod -eq 'none' -or ![PlanejaSaveDialog]::Owns($owner,$popup,$appPid) -or ![PlanejaSaveDialog]::IsWindowVisible($popup) -or [PlanejaSaveDialog]::Title($popup) -cne 'Salvar documento do PlanejaTech'){throw 'Unverified native Save As controls'}
 $r=[PlanejaSaveDialog]::Bounds($popup);if($r.Width -lt 1 -or $r.Height -lt 1){throw 'Save As not visible'}
 $bitmap=[System.Drawing.Bitmap]::new($r.Width,$r.Height);$graphics=[System.Drawing.Graphics]::FromImage($bitmap)
 try{$graphics.CopyFromScreen($r.Left,$r.Top,0,0,$bitmap.Size);$bitmap.Save($env:PLANEJA_SAVE_IMAGE,[System.Drawing.Imaging.ImageFormat]::Png)}finally{$graphics.Dispose();$bitmap.Dispose()}
 # A real key event updates the shell dialog model, not just displayed edit text.
 $entry=if($pickMethod -eq 'win32'){[System.Windows.Automation.AutomationElement]::FromHandle($edit)}else{$uiaEdit}
 if($entry.Current.ProcessId -ne $appPid -or !$entry.Current.IsEnabled -or $entry.Current.IsOffscreen){throw 'Unverified filename input'}
 $null=[PlanejaSaveDialog]::SetForegroundWindow($popup)
 $focusClick=$false;$focusedBefore=$false
 if($pickMethod -eq 'win32'){
  $focusedBefore=[PlanejaSaveDialog]::Focused($popup,$edit,$appPid)
  if(!$focusedBefore){
   if(![PlanejaSaveDialog]::FocusByObservedClick($owner,$popup,$edit,$appPid)){throw 'Exact native filename focus not established'}
   $focusClick=$true
   for($i=0;$i -lt 20 -and ![PlanejaSaveDialog]::Focused($popup,$edit,$appPid);$i++){Start-Sleep -Milliseconds 50}
  }
  if(![PlanejaSaveDialog]::Focused($popup,$edit,$appPid)){throw 'Exact native filename focus not established'}
 }else{
  $entry.SetFocus()
  $focused=[System.Windows.Automation.AutomationElement]::FocusedElement
  if([PlanejaSaveDialog]::GetForegroundWindow() -ne $popup -or $focused.Current.ProcessId -ne $appPid -or ![System.Windows.Automation.Automation]::Compare($focused,$entry)){throw 'Native filename focus not established'}
 }
 if($env:PLANEJA_SAVE_DESTINATION -notmatch '^[A-Za-z]:\\(?:[A-Za-z0-9_. -]+\\)+[A-Za-z0-9_. -]+\.(mp4|webm)$'){throw 'Unexpected isolated QA destination'}
 [System.Windows.Forms.SendKeys]::SendWait('^a')
 if($pickMethod -eq 'win32' -and ![PlanejaSaveDialog]::Focused($popup,$edit,$appPid)){throw 'Filename focus lost before typing'}
 [System.Windows.Forms.SendKeys]::SendWait($env:PLANEJA_SAVE_DESTINATION)
 Start-Sleep -Milliseconds 100
 $observed=if($pickMethod -eq 'win32'){[PlanejaSaveDialog]::Text($popup,$edit,$appPid)}else{$entry.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value}
 if($observed -cne $env:PLANEJA_SAVE_DESTINATION -or [PlanejaSaveDialog]::GetForegroundWindow() -ne $popup){throw 'Native filename readback failed'}
 [System.Windows.Forms.SendKeys]::SendWait('{TAB}')
 if(![PlanejaSaveDialog]::Owns($owner,$popup,$appPid) -or [PlanejaSaveDialog]::GetForegroundWindow() -ne $popup){throw 'Native save owner changed'}
 $observedAfter=if($pickMethod -eq 'win32'){[PlanejaSaveDialog]::Text($popup,$edit,$appPid)}else{$entry.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value}
 if($observedAfter -cne $env:PLANEJA_SAVE_DESTINATION){throw 'Native filename changed on focus exit'}
 @{ownerVerified=$true;popupObserved=$true;method='keyboard';focusedBefore=$focusedBefore;verifiedFocusClick=$focusClick;focusedExact=$true;typedExact=$true;afterTabExact=$true;controls=$records} | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 $env:PLANEJA_SAVE_DIAGNOSTIC
 if($pickMethod -eq 'win32'){
  if(![PlanejaSaveDialog]::Click($owner,$popup,$button,$appPid)){throw 'Verified native Save button failed'}
 }else{
  if(!$uiaButton.Current.IsEnabled -or $uiaButton.Current.ProcessId -ne $appPid -or $uiaButton.Current.Name.Replace('&','').Trim() -notin @('Save','Salvar')){throw 'Native Save button changed'}
  $uiaButton.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
 }
 Write-Output 'native-save-dialog-observed-and-invoked'
 `;
 const systemPowerShell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),diagnostic=join(out,imageName.replace(/\.png$/,'-diagnostic.json'));
 try{
  const result=execFileSync(systemPowerShell,['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',timeout:50000,env:{...process.env,PLANEJA_SAVE_PID:String(identity.pid),PLANEJA_SAVE_HWND:identity.hwnd,PLANEJA_SAVE_NAME:expectedName,PLANEJA_SAVE_DESTINATION:destination,PLANEJA_SAVE_IMAGE:join(out,imageName),PLANEJA_SAVE_DIAGNOSTIC:diagnostic}});
  assert.match(result,/native-save-dialog-observed-and-invoked/);
 }catch(e){
  try{const details=JSON.parse((await readFile(diagnostic,'utf8')).replace(/^\uFEFF/,''));console.log('DESKTOP_EC04_SAVE_DIAGNOSTIC '+JSON.stringify(details));}catch{}
  throw Error('Native EC04 Save As was not observed or could not be completed');
 }
}
async function desktopVideoJourney(page,{title,profile,width,height,scenes,seconds,key,allowCancel=false}){
 const ep='/api/studio2',assets=ep+'/assets',id=()=>crypto.randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex');
 const api=async(path,body)=>page.evaluate(async({path,body})=>{const h={Authorization:'Bearer '+sessionStorage.getItem('planejatech.session.v2')};const s=await(await fetch('/session',{headers:h})).json();const r=await fetch(path,{method:'POST',headers:{...h,'X-CSRF-Token':s.csrfToken,'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw Error('EC04 QA '+r.status);return r.json();},{path,body});
 const click=name=>page.getByRole('button',{name,exact:true}).click(),panel=()=>page.getByRole('region',{name:'Vídeo do projeto',exact:true});
 const p=await api(ep,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title,age:'infantil-3',kind:'video',theme:'Experiência fictícia QA',objectives:'Escuta e imaginação',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
 async function upload(bytes,kind,mime){let q=await api(assets,{action:'begin',operationId:id(),projectId:p.id,kind,mime,bytes:bytes.length,sha256:sha(bytes),authorization:'own',provenance:'Sinal e desenho fictícios QA'});for(let off=0;off<bytes.length;off+=128*1024)q=await api(assets,{action:'append',assetId:q.id,offset:off,data:bytes.subarray(off,off+128*1024).toString('base64')});return api(assets,{action:'complete',assetId:q.id});}
 const duration=Math.min(seconds,4),samples=duration*48000,wave=Buffer.alloc(44+samples*2);wave.write('RIFF');wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);wave.writeUInt32LE(48000,24);wave.writeUInt32LE(96000,28);wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(samples*2,40);for(let i=0;i<samples;i++)wave.writeInt16LE((i%48<24?1:-1)*(i<samples/2?1500:9000),44+i*2);
 const original=await upload(wave,'audio','audio/wav'),derived=await api(assets,{action:'deriveAudio',originalAssetId:original.id,profile:'speech-mono-48k',operationId:id()}),image=await readFile(resolve('tests/fixtures/arte-ficticia-qa.png')),photo=await upload(image,'image','image/png');
 const c={id:id(),revision:1,name:'Personagem fictício QA',description:'Personagem de calibração QA',style:'Próprio',approvedAssetId:photo.id};
 const track=startMs=>({id:id(),assetId:derived.id,kind:'narration',startMs,durationMs:duration*1000,volume:80,fadeInMs:0,fadeOutMs:0,slideId:null,ducking:false}),tracks=[track(0)];if(seconds>duration)tracks.push(track((seconds-duration)*1000));
 await api(ep,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,scenes:scenes.map((n,i)=>({id:id(),text:i%2?'Segundo quadro fictício':'Primeiro quadro fictício',duration:n,background:i%2?'sea':'forest',characterVersionId:c.id,imageAssetId:null,motion:'still',transition:'none'})),characters:[c],tracks}});
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Início',exact:true}).click();await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();await expect(page.getByRole('heading',{name:'Estúdio Criativo',exact:true})).toBeVisible();await click('Estúdio Criativo 2.2');await click('Biblioteca de projetos');await click('Abrir '+title);await click('Vídeo');
 await panel().getByLabel('Resolução do vídeo',{exact:true}).selectOption(profile);await expect(panel().getByRole('button',{name:'Compor vídeo',exact:true})).toBeDisabled();await page.getByLabel('Conferi o projeto para uso pedagógico').check();await click('Confirmar revisão');
 await expect.poll(async()=> (await api(ep,{action:'get',projectId:p.id})).reviewed).toBe(true);const accepted=await api(ep,{action:'get',projectId:p.id});
 const formatControl=panel().getByLabel('Formato do vídeo',{exact:true}),available=await formatControl.locator('option').evaluateAll(v=>v.filter(o=>!o.disabled).map(o=>o.value));
 const format=available.includes('mp4-avc-aac')?'mp4-avc-aac':'webm-vp8-opus';assert.ok(available.includes(format),'No proved local desktop format');await formatControl.selectOption(format);
 if(allowCancel){await click('Compor vídeo');await expect(panel().getByRole('button',{name:'Cancelar composição',exact:true})).toBeVisible();await click('Cancelar composição');await expect(panel().getByText(/Composição cancelada/)).toBeVisible();await expect(panel().getByRole('button',{name:'Salvar cópia',exact:true})).toHaveCount(0);assert.deepEqual(await api(ep,{action:'get',projectId:p.id}),accepted);await click('Retomar composição');}else await click('Compor vídeo');
 await expect(panel().getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:seconds>4?360000:120000});
 const job=(await api(ep,{action:'jobs',projectId:p.id,limit:10})).find(j=>j.status==='completed');assert.ok(job);assert.equal(job.result.format,format);assert.equal(job.result.width,width);assert.equal(job.result.height,height);assert.ok(Math.abs(job.result.frameCount-seconds*24)<=1);assert.match(job.result.videoCodec,format==='mp4-avc-aac'?/avc1|h264/i:/vp8/i);assert.match(job.result.audioCodec,format==='mp4-avc-aac'?/mp4a|aac/i:/opus/i);
 const video=panel().locator('video');await expect(video).toBeVisible();await expect.poll(()=>video.evaluate(v=>v.readyState)).toBeGreaterThanOrEqual(2);assert.deepEqual(await video.evaluate(v=>[v.videoWidth,v.videoHeight]),[width,height]);assert.ok(Math.abs(await video.evaluate(v=>v.duration)-seconds)<.25);await page.screenshot({path:join(out,'desktop-ec04-'+key+'-preview.png')});
 if(seconds<=4){await click('Reproduzir prévia');await expect.poll(()=>video.evaluate(v=>v.ended),{timeout:15000}).toBe(true);}
 const preview=await video.evaluate(async v=>{const b=await(await fetch(v.currentSrc||v.src)).arrayBuffer();return {bytes:b.byteLength,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('')};});assert.equal(preview.sha256,job.result.sha256);assert.equal(preview.bytes,job.result.bytes);
 const extension=format==='mp4-avc-aac'?'mp4':'webm',artifact='media-ec04-desktop-'+key+'.'+extension,dest=join(out,artifact);
 // Observe real filename from native download event without selecting a
 // path programmatically. The actual native Save As does the selection.
 await desktop.evaluate(({BrowserWindow})=>{globalThis.__planejaEC04Download=null;BrowserWindow.getAllWindows()[0].webContents.session.once('will-download',(_e,item)=>{globalThis.__planejaEC04Download={filename:item.getFilename(),state:'started'};item.once('done',(_e,state)=>{globalThis.__planejaEC04Download.state=state;globalThis.__planejaEC04Download.savePath=item.getSavePath();});});});
 await click('Salvar cópia');await expect.poll(()=>desktop.evaluate(()=>globalThis.__planejaEC04Download?.filename??null)).not.toBeNull();
 const filename=await desktop.evaluate(()=>globalThis.__planejaEC04Download.filename);assert.match(filename,format==='mp4-avc-aac'?/\.mp4$/i:/\.webm$/i);assert.ok(!/[\\/]/.test(filename));await desktopSaveVideoDialog(dest,filename,'desktop-ec04-'+key+'-save-dialog.png');
 await expect.poll(()=>desktop.evaluate(()=>globalThis.__planejaEC04Download?.state),{timeout:30000}).toBe('completed');
 const receipt=await desktop.evaluate(()=>globalThis.__planejaEC04Download),actualPath=receipt?.savePath??'',same=(a,b)=>win32.normalize(a).toLowerCase()===win32.normalize(b).toLowerCase();
 const requestedFile=await lstat(dest).catch(()=>null),saveCheck={sameRequestedPath:!!actualPath&&same(actualPath,dest),sameRequestedDirectory:!!actualPath&&same(win32.dirname(actualPath),win32.dirname(dest)),sameFilename:!!actualPath&&win32.basename(actualPath).toLowerCase()===win32.basename(dest).toLowerCase(),expectedExtension:'.'+extension,actualExtension:win32.extname(actualPath).toLowerCase(),requestedFileExists:!!requestedFile?.isFile()};
 console.log('DESKTOP_EC04_SAVE_RESULT '+JSON.stringify(saveCheck));assert.ok(saveCheck.sameRequestedPath&&saveCheck.sameFilename&&saveCheck.requestedFileExists&&saveCheck.actualExtension===saveCheck.expectedExtension,'Native Save As destination mismatch');const copied=await readFile(dest);assert.equal(copied.length,preview.bytes);assert.equal(sha(copied),preview.sha256);
 await desktop.close();desktop=null;page=await openDesktop();await ensureProfile(page);await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();await click('Estúdio Criativo 2.2');await click('Biblioteca de projetos');await click('Abrir '+title);await click('Vídeo');await panel().getByRole('button',{name:'Conferir vídeo guardado',exact:true}).click();await expect(panel().getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:120000});assert.deepEqual(await api(ep,{action:'get',projectId:p.id}),accepted);assert.equal((await api(ep,{action:'status',jobId:job.id})).result.sha256,preview.sha256);
 async function originalHash(q){const digest=createHash('sha256');for(let off=0;off<q.bytes;off+=128*1024){const length=Math.min(128*1024,q.bytes-off),v=await api(assets,{action:'read',assetId:q.id,offset:off,length});assert.equal(v.offset,off);const b=Buffer.from(v.data,'base64');assert.equal(b.length,length);digest.update(b);}return digest.digest('hex');}
 assert.equal(await originalHash(original),sha(wave));assert.equal(await originalHash(photo),sha(image));await page.screenshot({path:join(out,'desktop-ec04-'+key+'-reopened.png')});await writeFile(join(out,'media-ec04-desktop-'+key+'.json'),JSON.stringify({artifact,jobId:job.id,snapshotHash:job.snapshotHash,revision:accepted.revision,format,preview,bytes:copied.length,sha256:sha(copied),width,height,frameCount:job.result.frameCount,reopened:true,originalsPreserved:true,nativeSaveAs:true},null,2));
 return page;
}


// Dedicated installed Electron clip path, with the same own synthetic source
// as the Android path: red then blue frames, a nonmusical calibration signal.
async function desktopClipJourney(page){
 const ep='/api/studio2',ap=ep+'/assets',id=()=>crypto.randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex'),title='Clipe próprio Desktop QA';
 const fixture=Buffer.from('AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAlWbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwAAA9B0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAUAAAAC0AAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAAAAAAABAAAAAANIbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAwAAAAYABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAAC821pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAArNzdGJsAAAAu3N0c2QAAAAAAAAAAQAAAKthdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAUAAtABIAAAASAAAAAAAAAABFUxhdmM2MS4xOS4xMDEgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAAMWF2Y0MBQsAM/+EAGWdCwAzZAUGfnwEQAAADABAAAAMDAPFCpIABAAVoy4PLIAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAABg4AAAAAAAAABhzdHRzAAAAAAAAAAEAAAAwAAACAAAAABhzdHNzAAAAAAAAAAIAAAABAAAAGQAAABxzdHNjAAAAAAAAAAEAAAABAAAAAQAAAAEAAADUc3RzegAAAAAAAAAAAAAAMAAAA0QAAAALAAAACwAAAAsAAAALAAAACwAAAAsAAAALAAAACwAAAAsAAAALAAAACwAAAAsAAAALAAAACwAAAAsAAAALAAAACwAAAAsAAAALAAAACwAAAAsAAAALAAAACwAAANAAAAALAAAACwAAAAsAAAALAAAACwAAAAsAAAALAAAACwAAAAsAAAALAAAACwAAAAsAAAALAAAACwAAAAsAAAALAAAACwAAAAsAAAALAAAACwAAAAsAAAALAAAACwAAANBzdGNvAAAAAAAAADAAAAsLAAAQgQAAEkkAABQ0AAAWfAAAGGUAABqKAAAckQAAHpQAACCsAAAiwwAAJLwAACbVAAAo3wAAKtkAACz1AAAvAgAAMREAADMZAAA1KgAANzoAADkxAAA6RwAAPGIAAD5VAABBIQAAQ0EAAEVGAABHQQAASVQAAEtfAABNnAAAT50AAFGcAABTrAAAVbkAAFe5AABZzwAAW+QAAF31AABf8gAAYf8AAGQCAABlDgAAZwcAAGkqAABrQAAAbUoAAASxdHJhawAAAFx0a2hkAAAAAwAAAAAAAAAAAAAAAgAAAAAAAAfQAAAAAAAAAAAAAAABAQAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAJGVkdHMAAAAcZWxzdAAAAAAAAAABAAAH0AAABAAAAQAAAAAEKW1kaWEAAAAgbWRoZAAAAAAAAAAAAAAAAAAAu4AAAXsAVcQAAAAAAC1oZGxyAAAAAAAAAABzb3VuAAAAAAAAAAAAAAAAU291bmRIYW5kbGVyAAAAA9RtaW5mAAAAEHNtaGQAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAA5hzdGJsAAAAfnN0c2QAAAAAAAAAAQAAAG5tcDRhAAAAAAAAAAEAAAAAAAAAAAABABAAAAAAu4AAAAAAADZlc2RzAAAAAAOAgIAlAAIABICAgBdAFQAAAAABeuEAAXrhBYCAgAURiFblAAaAgIABAgAAABRidHJ0AAAAAAABeuEAAXrhAAAAIHN0dHMAAAAAAAAAAgAAAF4AAAQAAAAAAQAAAwAAAABYc3RzYwAAAAAAAAAGAAAAAQAAAAEAAAABAAAAAgAAAAIAAAABAAAAFwAAAAEAAAABAAAAGAAAAAIAAAABAAAALAAAAAEAAAABAAAALQAAAAIAAAABAAABkHN0c3oAAAAAAAAAAAAAAF8AAAGFAAABcAAAAMIAAADQAAAA7QAAAP8AAADhAAABKQAAARQAAAD0AAAA6gAAAQgAAAESAAAA9wAAAQUAAAD4AAABAAAAAQIAAAELAAAA/AAAARAAAAD9AAAA8QAAAQ4AAAEAAAAA8wAAAQwAAADtAAABAgAAAO8AAAEiAAABBgAAAPwAAAENAAAA9wAAAQMAAAD6AAAA9QAAAREAAAECAAABAwAAAO8AAAD9AAABCwAAARMAAAD9AAAA7wAAAPkAAAEMAAAA8AAAARIAAAEDAAAA/wAAAPsAAAEGAAAA6gAAAP0AAAELAAABDwAAAPEAAAEhAAABEQAAAPsAAAD7AAAA/AAAAPgAAAENAAAA+AAAAPQAAAEOAAAA9gAAAP8AAAEGAAABBQAAAQsAAAD/AAABAAAAAQYAAAD4AAAA+gAAAQcAAAD7AAABAgAAAPYAAAEBAAABCQAAAOUAAAEVAAABAwAAAQQAAAEHAAAA+wAAAQQAAAEFAAAA9QAAANRzdGNvAAAAAAAAADEAAAmGAAAOTwAAEIwAABJUAAAUPwAAFocAABhwAAAalQAAHJwAAB6fAAAgtwAAIs4AACTHAAAm4AAAKOoAACrkAAAtAAAALw0AADEcAAAzJAAANTUAADdFAAA5PAAAOlIAADxtAAA/JQAAQSwAAENMAABFUQAAR0wAAElfAABLagAATacAAE+oAABRpwAAU7cAAFXEAABXxAAAWdoAAFvvAABeAAAAX/0AAGIKAABkDQAAZRkAAGcSAABpNQAAa0sAAG1VAAAAGnNncGQBAAAAcm9sbAAAAAIAAAAB//8AAAAcc2JncAAAAAByb2xsAAAAAQAAAF8AAAABAAAAYXVkdGEAAABZbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAsaWxzdAAAACSpdG9vAAAAHGRhdGEAAAABAAAAAExhdmY2MS43LjEwMwAAAAhmcmVlAABl0W1kYXTeAgBMYXZjNjEuMTkuMTAxAAI4q1Bi2isWisOhsdD0Vkf6zv2Vnnm7pVxMmqic1lTjMjJSNZY7L0oJ03wLLUoimUEuCZdxouO2lelZnzzxSa+Y2g3cTAtoWdvs/DLHd+HpKn7bRFCJV4MSTPNllQ2HaA39ew7IyNwYjy6qLPN+fnfYipM5HjLwH6eqON0OSC8X8Z8l58o2Nob9T2tnCSHzrDdvNetPR73m/WGXeS7oB3It33yXiFHxJ85dyVrQ/+bj8VxPz6RyRzBctVYQwRSCNNtweHzZIt57gjzxv8PvyeZDYJzTev836QtiqfyeZJ57f+13BRshX6fNStNaeH/I6nisx3tnum0+Z4fo/tHXKOi9U/MbT5nZJqQkvfPqHmHWcHm3IOxx0LxfW7HncdcJ+A8X39Joj3nrbqo+btmHUaamHP1JWAK89I6T/Mwmeph5vvjWkj8ef4fNuTPdPZciEeU3ni8EEQ5gsi5Lh2XJPVenkwA3l4pPDS4o0z/Tex8jZcjDgAAAAnEGBf//bdxF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjQgcjMxMDggMzFlMTlmOSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjMgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0wIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDE6MHgxMTEgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTAgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz02IGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTI1MCBrZXlpbnRfbWluPTI0IHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTE6MS4wMACAAAAAy2WIhAzxGKAAJPccAARN44AAntScnJycnJycnJycnJycnJycnJyddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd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','base64'),hash=sha(fixture);
 assert.equal(hash,'0bbadcb428197223cfd7b7b0fd723a307a100848e734f6ca112e8d96e7482d27');
 const localPath=join(out,'qa-source-clip.mp4');await writeFile(localPath,fixture);
 const api=async(path,body)=>page.evaluate(async({path,body})=>{const h={Authorization:'Bearer '+sessionStorage.getItem('planejatech.session.v2')};const s=await(await fetch('/session',{headers:h})).json();const r=await fetch(path,{method:'POST',headers:{...h,'X-CSRF-Token':s.csrfToken,'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw Error('EC04 clip QA '+r.status);return r.json();},{path,body});
 const btn=name=>page.getByRole('button',{name,exact:true}),click=name=>btn(name).click(),label=name=>page.getByLabel(name,{exact:true}),panel=()=>page.getByRole('region',{name:'Vídeo do projeto',exact:true});
 const p=await api(ep,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title,age:'infantil-3',kind:'video',theme:'Cores',objectives:'Observar',scenes:[{id:id(),text:'Cores de papel',duration:2,background:'plain',characterVersionId:null,imageAssetId:null,motion:'still'}],slides:[],tracks:[],characters:[],materials:[]}});
 async function open(){
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Início',exact:true}).click();
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Estúdio Criativo',exact:true})).toBeVisible();await click('Estúdio Criativo 2.2');await click('Biblioteca de projetos');await click('Abrir '+title);
 }
 await open();await label('Autorização do clipe').selectOption('own');await label('Proveniência do clipe').fill('Calibração fictícia própria não musical');
 const chooserPromise=page.waitForEvent('filechooser');await label('Importar clipe da cena 1').click();const chooser=await chooserPromise;await chooser.setFiles(localPath);
 await expect(page.getByText('Clipe pronto para revisão',{exact:true})).toBeVisible({timeout:90000});await page.screenshot({path:join(out,'desktop-ec04-clip-import.png')});
 const original=(await api(ap,{action:'list',projectId:p.id})).find(a=>a.kind==='clip'&&a.sha256===hash);assert.ok(original);assert.equal(original.bytes,fixture.length);
 const originalBytes=async()=>Buffer.from((await api(ap,{action:'read',assetId:original.id,offset:0,length:fixture.length})).data,'base64');
 assert.deepEqual(await originalBytes(),fixture);
 async function accept(seconds,start,mode){
  await label('Duração da cena 1 (s)').fill(String(seconds));await label('Início do clipe da cena 1 (ms)').fill(String(start));await label('Áudio original do clipe da cena 1').selectOption(mode);await click('Usar clipe nesta cena 1');await click('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
  await label('Conferi o projeto para uso pedagógico').check();await click('Confirmar revisão');await click('Vídeo');
  await expect.poll(async()=> (await api(ep,{action:'get',projectId:p.id})).reviewed).toBe(true);
  const accepted=await api(ep,{action:'get',projectId:p.id}),scene=accepted.draft.scenes[0];assert.equal(scene.clipAssetId,original.id);assert.equal(scene.clipAudio,mode);assert.equal(scene.clipStartMs,start);assert.equal(scene.duration,seconds);
  return accepted;
 }
 async function compose(seconds,mode,accepted){
  const formatControl=panel().getByLabel('Formato do vídeo',{exact:true}),available=await formatControl.locator('option').evaluateAll(v=>v.filter(o=>!o.disabled).map(o=>o.value));
  const format=available.includes('mp4-avc-aac')?'mp4-avc-aac':'webm-vp8-opus';assert.ok(available.includes(format));await panel().getByLabel('Resolução do vídeo',{exact:true}).selectOption('720p');await formatControl.selectOption(format);
  await click('Compor vídeo');await expect(panel().getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:120000});
  const v=panel().locator('video');await expect(v).toBeVisible();await expect.poll(()=>v.evaluate(x=>x.readyState)).toBeGreaterThanOrEqual(2);
  const actual=await v.evaluate(async el=>{
   const ctx=new OfflineAudioContext(1,1,48000),bytes=await(await fetch(el.currentSrc||el.src)).arrayBuffer();
   // Web Audio consumes/detaches the buffer passed to decodeAudioData. Keep
   // the actual preview bytes immutable while independently decoding a copy.
   const byteLength=bytes.byteLength,hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join(''),audio=await ctx.decodeAudioData(bytes.slice(0));
   const rms=(begin,end)=>{let q=0,n=0;for(let c=0;c<audio.numberOfChannels;c++){const a=audio.getChannelData(c);for(let i=Math.floor(begin*audio.sampleRate);i<Math.min(a.length,Math.floor(end*audio.sampleRate));i++){q+=a[i]*a[i];n++;}}return Math.sqrt(q/Math.max(1,n));};
   let peak=0;for(let c=0;c<audio.numberOfChannels;c++)for(const sample of audio.getChannelData(c))peak=Math.max(peak,Math.abs(sample));
   return {duration:el.duration,width:el.videoWidth,height:el.videoHeight,bytes:byteLength,hash,firstRms:rms(.2,.75),lastRms:rms(1.25,1.75),peak};
  });
  assert.equal(actual.width,1280);assert.equal(actual.height,720);assert.ok(Math.abs(actual.duration-seconds)<.15);
  if(mode==='mix')assert.ok(actual.firstRms>.01&&actual.lastRms>.01);else assert.ok(actual.peak<.001);
  await v.evaluate(el=>{const c=document.createElement('canvas');c.width=8;c.height=8;const ctx=c.getContext('2d',{willReadFrequently:true}),q=[],timer=setInterval(()=>{if(el.paused||el.ended)return;ctx.drawImage(el,0,0,8,8);const b=ctx.getImageData(0,0,8,8).data;const mean=k=>Array.from(b).filter((_,i)=>i%4===k).reduce((a,x)=>a+x,0)/64;q.push({t:el.currentTime,red:mean(0),blue:mean(2)});},25);window.qaClipPixels={q,stop:()=>clearInterval(timer)}});
  await click('Reproduzir prévia');await expect.poll(()=>v.evaluate(x=>x.ended),{timeout:15000}).toBe(true);
  const pixels=await page.evaluate(()=>{const {q,stop}=window.qaClipPixels;stop();delete window.qaClipPixels;return q});assert.ok(pixels.length>3);
  if(mode==='mix')assert.ok(pixels.some(x=>x.t>.2&&x.t<.8&&x.red-x.blue>80)&&pixels.some(x=>x.t>1.2&&x.t<1.8&&x.blue-x.red>80));else assert.ok(pixels.some(x=>x.t>.2&&x.t<.8&&x.blue-x.red>80));
  const jobs=await api(ep,{action:'jobs',projectId:p.id,limit:10});
  console.log('DESKTOP_CLIP_ACTUAL '+JSON.stringify({mode,preview:{bytes:actual.bytes,sha256:actual.hash,rms:[actual.firstRms,actual.lastRms],peak:actual.peak},jobs:jobs.map(x=>({status:x.status,sha256:x.result?.sha256??null,bytes:x.result?.bytes??null}))}));
  const job=jobs.find(x=>x.status==='completed'&&x.result.sha256===actual.hash);assert.ok(job);assert.equal(job.result.frameCount,seconds*24);assert.equal(job.result.bytes,actual.bytes);
  const extension=format==='mp4-avc-aac'?'mp4':'webm',artifact='media-ec04-desktop-clip-'+mode+'.'+extension,dest=join(out,artifact);
  await desktop.evaluate(({BrowserWindow})=>{globalThis.__planejaEC04Download=null;BrowserWindow.getAllWindows()[0].webContents.session.once('will-download',(_e,item)=>{globalThis.__planejaEC04Download={filename:item.getFilename(),state:'started'};item.once('done',(_e,state)=>{globalThis.__planejaEC04Download.state=state;globalThis.__planejaEC04Download.savePath=item.getSavePath();});});});
  await click('Salvar cópia');await expect.poll(()=>desktop.evaluate(()=>globalThis.__planejaEC04Download?.filename??null)).not.toBeNull();
  const filename=await desktop.evaluate(()=>globalThis.__planejaEC04Download.filename);assert.ok(filename.endsWith('.'+extension)&&!/[\\/]/.test(filename));await desktopSaveVideoDialog(dest,filename,'desktop-ec04-clip-'+mode+'-save-dialog.png');
  await expect.poll(()=>desktop.evaluate(()=>globalThis.__planejaEC04Download?.state),{timeout:30000}).toBe('completed');
  const receipt=await desktop.evaluate(()=>globalThis.__planejaEC04Download);assert.equal(win32.normalize(receipt.savePath).toLowerCase(),win32.normalize(dest).toLowerCase());assert.ok((await lstat(dest)).isFile());const copied=await readFile(dest);assert.equal(copied.length,actual.bytes);assert.equal(sha(copied),actual.hash);
  await page.screenshot({path:join(out,'desktop-ec04-clip-'+mode+'-preview.png')});
  await writeFile(join(out,'media-ec04-desktop-clip-'+mode+'.json'),JSON.stringify({artifact,format,actual,pixels,sha256:actual.hash,original:hash,frameCount:job.result.frameCount,jobId:job.id,snapshotHash:job.snapshotHash,revision:accepted.revision,nativeSaveAs:true},null,2));
  assert.deepEqual(await originalBytes(),fixture);return job;
 }
 const mix=await accept(2,0,'mix'),mixJob=await compose(2,'mix',mix);mark('EC04 desktop own MP4 clip import, actual mix and native Save As');
 await desktop.close();desktop=null;page=await openDesktop();await ensureProfile(page);await open();assert.deepEqual(await api(ep,{action:'get',projectId:p.id}),mix);assert.equal((await api(ep,{action:'status',jobId:mixJob.id})).result.sha256,mixJob.result.sha256);
 await page.getByRole('combobox',{name:'Conferir clipe guardado da cena 1',exact:true}).selectOption(original.id);await expect(page.getByText('Clipe pronto para revisão',{exact:true})).toBeVisible();
 const silent=await accept(1,1000,'silent');const silentJob=await compose(1,'silent',silent);mark('EC04 desktop reopened original, explicit trim, silent audio, native Save As');
 await desktop.close();desktop=null;page=await openDesktop();await ensureProfile(page);await open();assert.deepEqual(await api(ep,{action:'get',projectId:p.id}),silent);assert.equal((await api(ep,{action:'status',jobId:silentJob.id})).result.sha256,silentJob.result.sha256);assert.deepEqual(await originalBytes(),fixture);assert.deepEqual(await readFile(localPath),fixture);
 await page.screenshot({path:join(out,'desktop-ec04-clip-reopened.png')});mark('EC04 desktop both saved results and source SHA preserved after reopen');
 return page;
}

try{
 let page=await openDesktop();mark('installed native window, sandbox, renderer isolation, exclusive lease');
 await ensureProfile(page);
 if(process.env.PLANEJA_EC04_DESKTOP_CLIP_ONLY==='1'){
  page=await desktopClipJourney(page);
  await writeFile(join(out,'desktop-e2e.json'),JSON.stringify({status:'passed',checks:evidence,mode:'ec04-native-clip-only',release:'blocked'},null,2));
 }else if(process.env.PLANEJA_EC04_DESKTOP_LONG_ONLY==='1'){
  page=await desktopVideoJourney(page,{title:'Vídeo EC04 Desktop 1080p QA',profile:'1080p',width:1920,height:1080,scenes:[2,2],seconds:4,key:'1080p-short'});mark('EC04 desktop independent 1080p short actual media');
  page=await desktopVideoJourney(page,{title:'Vídeo EC04 Desktop 180s QA',profile:'720p',width:1280,height:720,scenes:Array.from({length:24},(_,i)=>i%2?8:7),seconds:180,key:'720p-180s'});mark('EC04 desktop independent 720p 180s / 24 scenes actual media');
  await writeFile(join(out,'desktop-e2e.json'),JSON.stringify({status:'passed',checks:evidence,mode:'ec04-native-long-only',longNative:{status:'passed',independentDecode:'pending'},release:'blocked'},null,2));
 }else{
 await expect(page.locator('.studio-sidebar .brand img')).toBeVisible();await expect.poll(()=>page.locator('.studio-sidebar .brand img').evaluate(i=>i.complete&&i.naturalWidth>0)).toBe(true);
 await page.getByRole('button',{name:'Começar planejamento'}).click();
 await page.getByLabel('Ano letivo').selectOption('2027');await page.getByLabel('Ano / série').selectOption('5');
 await page.getByLabel('Nome da turma').fill('Turma Desktop QA');
 await page.getByLabel('Disciplina',{exact:true}).selectOption('Matemática');
 await page.getByRole('button',{name:'Salvar e continuar'}).click();
 await page.getByLabel('Periodicidade',{exact:true}).selectOption('bimestral');
 await page.getByLabel('Data inicial').fill('2027-03-01');await page.getByLabel('Data final').fill('2027-04-30');
 await page.getByLabel('Objetivos do período').fill('Frações QA');await page.getByLabel('Conteúdos do período').fill('Partes QA');
 await page.getByRole('button',{name:'Salvar período'}).click();await page.getByRole('button',{name:'Planejar aula'}).click();
 await page.getByLabel('Título da aula').fill('Aula Desktop QA');await page.getByLabel('Data da aula').fill('2027-03-05');
 await page.getByLabel('Duração (minutos)').fill('50');await page.getByLabel('Objetivo da aula').fill('Comparar frações QA');
 await page.getByLabel('Metodologia').fill('Discussão QA');await page.getByLabel('Atividades').fill('Exercícios QA');await page.getByLabel('Recursos',{exact:true}).fill('Papel');await page.getByLabel('Avaliação').fill('Observação');
 await page.getByRole('button',{name:'Salvar aula'}).click();await expect(page.getByRole('heading',{name:'Plano de aula salvo'})).toBeVisible();
 await page.screenshot({path:join(out,'desktop-aula.png')});mark('profile, class, period, lesson persisted through GUI');
 await page.getByRole('button',{name:'Configurações',exact:true}).click();
 await page.getByLabel('Reduzir animações').check();await page.getByLabel('Componentes confortáveis').check();
 await expect(page.getByLabel('Componentes confortáveis')).toBeEnabled();
 await desktop.close();desktop=null;
 page=await openDesktop();await ensureProfile(page);
 await page.getByRole('button',{name:'Configurações',exact:true}).click();
 await expect(page.getByLabel('Reduzir animações')).toBeChecked();await expect(page.getByLabel('Componentes confortáveis')).toBeChecked();
 await page.getByRole('button',{name:'Meus planos'}).click();await expect(page.getByText('Aula Desktop QA',{exact:false})).toBeVisible();
 mark('reopen, preferences and saved lesson');
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Relatórios',exact:true}).click();
 await page.getByLabel('Tipo de relatório').selectOption('plan');
 await page.getByLabel('Data inicial').fill('2027-01-01');await page.getByLabel('Data final').fill('2027-12-31');
 await page.getByRole('button',{name:'Atualizar prévia'}).click();await expect(page.locator('.report-paper')).toContainText('Frações QA');
 await page.getByLabel('Conferi o conteúdo do relatório').check();await page.getByRole('button',{name:'Confirmar revisão'}).click();
 // Test-only selection of the Save As destination, after the real app policy.
 // No testing hook is present in the distributed main process.
 const csv=join(out,'relatorio-desktop.csv');
 await desktop.evaluate(({BrowserWindow},destination)=>{
  const ses=BrowserWindow.getAllWindows()[0].webContents.session;
  globalThis.__planejaDownload={status:'waiting'};
  ses.once('will-download',(_event,item)=>{
   const options=item.getSaveDialogOptions();
   globalThis.__planejaDownload={status:'started',dialog:options?.title==='Salvar documento do PlanejaTech'};
   item.setSavePath(destination);
   item.once('done',(_e,state)=>globalThis.__planejaDownload={...globalThis.__planejaDownload,status:state});
  });
 },csv);
 await page.getByRole('button',{name:'Baixar CSV'}).click();
 await expect.poll(()=>desktop.evaluate(()=>globalThis.__planejaDownload?.status),{timeout:30000}).toBe('completed');
 assert.equal(await desktop.evaluate(()=>globalThis.__planejaDownload?.dialog),true);
 assert.match(await readFile(csv,'utf8'),/Frações QA/);
 const pdf=await desktop.evaluate(async({BrowserWindow})=>{const p=await BrowserWindow.getAllWindows()[0].webContents.printToPDF({pageSize:'A4',printBackground:true});return p.toString('base64')});
 const bytes=Buffer.from(pdf,'base64');assert.equal(bytes.subarray(0,4).toString(),'%PDF');await writeFile(join(out,'relatorio-desktop.pdf'),bytes);
 mark('real CSV download and Electron A4 PDF; native Save As selection simulated by test');
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
 await page.getByRole('button',{name:'Preparar arte com IA',exact:true}).click();await page.getByLabel('Tema da arte').selectOption('cores');await page.getByLabel('Estilo da arte').selectOption('outline');await expect(page.getByLabel('Instrução para a IA de imagens')).toHaveValue(/Formas e cores.*Contorno para colorir/);await page.getByRole('button',{name:'Copiar instrução de arte'}).click();await expect(page.getByRole('region',{name:'Preparar criação de arte'}).getByRole('status')).toContainText('Nenhuma solicitação foi enviada');await page.getByRole('button',{name:'Fechar criação de arte'}).click();
 await page.getByRole('button',{name:'Criar kit pedagógico'}).click();await page.getByLabel('Tema',{exact:true}).fill('Animais da floresta Desktop QA');
 await page.getByRole('button',{name:'Preparar kit offline'}).click();await expect(page.getByRole('heading',{name:'Kit pedagógico: Animais da floresta Desktop QA'})).toBeVisible();
 await page.getByRole('button',{name:'Editar texto'}).click();await page.getByLabel('Texto do material').fill('História Desktop QA.');
 await page.getByLabel('Importar ilustração PNG ou JPEG').setInputFiles(resolve('tests/fixtures/arte-ficticia-qa.png'));await expect(page.locator('.creative-print-preview canvas')).toBeVisible();
 await page.locator('.creative-tabs').getByRole('button',{name:'Rotina visual',exact:true}).click();await page.getByRole('button',{name:'Mover cartão 1 para baixo'}).click();await page.getByLabel('Nome do cartão 1').fill('Roda Desktop QA');await expect(page.locator('.creative-print-preview .creative-routine-cards')).toContainText('Roda Desktop QA');
 await page.getByRole('button',{name:'Salvar na biblioteca'}).click();await expect(page.locator('.creative-export [role=status]')).toContainText('Kit guardado');
 await expect(page.getByRole('button',{name:'Imprimir / salvar PDF'})).toBeDisabled();await page.getByLabel('Conferi os materiais para uso pedagógico').check();await page.getByRole('button',{name:'Confirmar revisão'}).click();
 await expect(page.getByRole('button',{name:'Imprimir / salvar PDF'})).toBeEnabled();await expect(page.locator('.creative-print')).toContainText('História Desktop QA.');
 await page.emulateMedia({media:'print'});await expect(page.locator('.creative-print')).toBeVisible();await expect(page.locator('.creative-print .creative-sheet')).toHaveCount(6);await page.emulateMedia({media:'screen'});
 const creativePDF=await desktop.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.printToPDF({pageSize:'A4',printBackground:true})).toString('base64'));
 assert.equal(Buffer.from(creativePDF,'base64').subarray(0,4).toString(),'%PDF');await writeFile(join(out,'estudio-criativo-desktop.pdf'),Buffer.from(creativePDF,'base64'));
 await page.screenshot({path:join(out,'estudio-criativo-desktop.png')});mark('creative kit offline, edit, review, local library and A4 PDF');
 await page.getByRole('button',{name:'Minha biblioteca'}).click();await page.getByRole('button',{name:'Abrir Animais da floresta Desktop QA'}).click();await expect(page.locator('.creative-print')).toContainText('História Desktop QA.');await expect(page.locator('.creative-print-preview canvas')).toBeVisible();
 // Animated film via the installed renderer, local encoder and native download policy.
 await page.getByRole('button',{name:'Voltar ao Estúdio',exact:true}).click();
 await page.getByRole('button',{name:'Vídeos animados',exact:true}).click();
 await page.getByRole('button',{name:'Começar do zero',exact:true}).click();
 await page.getByLabel('Título do filme').fill('Filme Desktop QA');await page.getByLabel('Texto da cena').fill('Amizade QA');await page.getByLabel('Duração').selectOption('1');
 await page.getByRole('button',{name:'Adicionar cena',exact:true}).click();await page.getByLabel('Texto da cena').fill('Juntos na floresta QA');await page.getByLabel('Duração').selectOption('1');await page.getByRole('button',{name:'Mover cena para cima'}).click();
 await page.getByRole('button',{name:'Salvar projeto',exact:true}).click();await expect(page.locator('.film-export [role=status]')).toContainText('Projeto guardado');
 await page.getByLabel('Conferi o filme para uso pedagógico').check();await page.getByRole('button',{name:'Confirmar revisão',exact:true}).click();await expect(page.getByRole('button',{name:'Exportar vídeo'})).toBeEnabled();
 await page.getByRole('button',{name:'Exportar vídeo'}).click();const film=page.locator('.film-export video');await expect(film).toBeVisible({timeout:30000});await expect.poll(()=>film.evaluate(v=>v.readyState),{timeout:30000}).toBeGreaterThanOrEqual(2);
 await desktop.evaluate(({BrowserWindow},destination)=>{globalThis.__planejaMovie='waiting';BrowserWindow.getAllWindows()[0].webContents.session.once('will-download',(_e,item)=>{const suffix=item.getFilename().endsWith('.mp4')?'.mp4':'.webm';globalThis.__planejaMovieFile=destination+suffix;item.setSavePath(globalThis.__planejaMovieFile);item.once('done',(_e,state)=>globalThis.__planejaMovie=state)})},join(out,'filme-desktop'));
 await page.getByRole('button',{name:'Salvar arquivo de vídeo'}).click();await expect.poll(()=>desktop.evaluate(()=>globalThis.__planejaMovie),{timeout:30000}).toBe('completed');const movieBytes=await readFile(await desktop.evaluate(()=>globalThis.__planejaMovieFile));assert.ok(movieBytes.length>1024);assert.ok(movieBytes.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))||movieBytes.subarray(4,8).toString()==='ftyp');
 await page.getByRole('button',{name:'Meus filmes',exact:true}).click();await page.getByRole('button',{name:'Abrir Filme Desktop QA'}).click();await expect(page.getByLabel('Texto da cena')).toHaveValue('Juntos na floresta QA');await page.screenshot({path:join(out,'filme-desktop.png')});mark('film edit, review, actual video export, local playback and reopen');
 await page.getByRole('button',{name:'Voltar ao Estúdio',exact:true}).click();await page.getByRole('button',{name:'Explorar ideias criativas'}).click();await page.getByRole('button',{name:/Teatro de personagens/}).click();await page.getByRole('button',{name:'Começar do zero',exact:true}).click();await page.getByLabel('Título da criação').fill('Teatro Desktop QA');await page.getByLabel('Conteúdo da criação').fill('História fictícia para encenação.');await page.getByRole('button',{name:'Receber proposta offline'}).click();await page.getByRole('button',{name:'Pedir nova proposta',exact:true}).click();await expect(page.getByLabel('Conteúdo da criação')).toHaveValue('História fictícia para encenação.');await page.getByRole('button',{name:'Recusar proposta',exact:true}).click();await page.getByRole('button',{name:'Salvar rascunho'}).click();await expect(page.getByText('Rascunho guardado na biblioteca.',{exact:true})).toBeVisible();mark('creative idea, alternative rejected, own draft saved');



 // New Estúdio 2.2 in the installed Electron renderer, using its actual
 // file-chooser event and the original PNG bytes, never the legacy raster.
 const studioApi=async(path,body)=>page.evaluate(async({path,body})=>{const headers={Authorization:'Bearer '+sessionStorage.getItem('planejatech.session.v2')};const session=await(await fetch('/session',{headers})).json();const response=await fetch(path,{method:'POST',headers:{...headers,'Content-Type':'application/json','X-CSRF-Token':session.csrfToken},body:JSON.stringify(body)});if(!response.ok)throw Error('studio QA '+response.status);return response.json();},{path,body});
 const uiClick=name=>page.getByRole('button',{name,exact:true}).click(),uiLabel=name=>page.getByLabel(name,{exact:true});
 await uiClick('Voltar ao ateliê');await expect(page.getByRole('heading',{name:'Estúdio Criativo',exact:true})).toBeVisible();await uiClick('Estúdio Criativo 2.2');await uiClick('Criação rápida');await uiLabel('Título do projeto').fill('Acervo EC02 Desktop QA');await uiLabel('Tema').fill('Bosque fictício');await uiLabel('Objetivos pedagógicos').fill('Imaginação');await uiClick('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
 const studioProject=(await studioApi('/api/studio2',{action:'list'})).find(x=>x.title==='Acervo EC02 Desktop QA');assert.ok(studioProject);
 await uiLabel('Nome do personagem').fill('Luna Desktop QA');await uiLabel('Como você imagina o personagem?').fill('Raposa fictícia');await uiClick('Criar proposta de personagem');await uiLabel('Autorização da imagem').selectOption('own');await uiLabel('Proveniência da imagem').fill('Desenho fictício QA');
 const chooserPromise=page.waitForEvent('filechooser');await uiLabel('Importar desenho de referência').click();const chooser=await chooserPromise;await chooser.setFiles(resolve('tests/fixtures/arte-ficticia-qa.png'));await expect(page.getByText('Imagem pronta para revisão',{exact:true})).toBeVisible();
 const sourcePng=await readFile(resolve('tests/fixtures/arte-ficticia-qa.png')),sourceHash=createHash('sha256').update(sourcePng).digest('hex'),studioAssets=await studioApi('/api/studio2/assets',{action:'list',projectId:studioProject.id});assert.equal(studioAssets.length,1);const studioAsset=studioAssets[0];assert.equal(studioAsset.status,'ready');assert.equal(studioAsset.sha256,sourceHash);assert.equal(studioAsset.bytes,sourcePng.length);
 const studioRead=await studioApi('/api/studio2/assets',{action:'read',assetId:studioAsset.id,offset:0,length:studioAsset.bytes});assert.deepEqual(Buffer.from(studioRead.data,'base64'),sourcePng);
 await uiClick('Usar personagem');await uiClick('Adicionar cena');await uiLabel('Personagem da cena 1').selectOption({label:'Luna Desktop QA · versão 1'});await uiClick('Adicionar slide');await uiLabel('Personagem do slide 1').selectOption({label:'Luna Desktop QA · versão 1'});await uiClick('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
 const studioSaved=await studioApi('/api/studio2',{action:'get',projectId:studioProject.id}),character=studioSaved.draft.characters[0];assert.equal(character.approvedAssetId,studioAsset.id);assert.equal(studioSaved.draft.scenes[0].characterVersionId,character.id);assert.equal(studioSaved.draft.slides[0].characterVersionId,character.id);await page.screenshot({path:join(out,'desktop-studio2-character.png')});
 await desktop.close();desktop=null;page=await openDesktop();await ensureProfile(page);await uiClick('Estúdio Criativo');await uiClick('Estúdio Criativo 2.2');await uiClick('Biblioteca de projetos');await uiClick('Abrir Acervo EC02 Desktop QA');await expect(uiLabel('Personagem da cena 1')).toHaveValue(character.id);await expect(uiLabel('Personagem do slide 1')).toHaveValue(character.id);assert.deepEqual(await studioApi('/api/studio2',{action:'get',projectId:studioProject.id}),studioSaved);
 const studioRestored=await studioApi('/api/studio2/assets',{action:'read',assetId:studioAsset.id,offset:0,length:studioAsset.bytes});assert.deepEqual(Buffer.from(studioRestored.data,'base64'),sourcePng);await writeFile(join(out,'desktop-studio2-original.json'),JSON.stringify({bytes:sourcePng.length,sha256:sourceHash,assetId:studioAsset.id,characterVersionId:character.id,fileChooser:'observed; file selection driven by QA',reopened:true},null,2));await page.screenshot({path:join(out,'desktop-studio2-reopened.png')});mark('Estúdio 2.2 installed Electron file chooser, original PNG hash and bytes, character version shared, reopening preserved');
 // EC03: the same installed application with an explicit Chromium synthetic
 // microphone device, never a fake permission UI or teacher recording.
 await desktop.close();desktop=null;page=await openDesktop({syntheticMic:true});await ensureProfile(page);await desktop.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].focus());
 await uiClick('Estúdio Criativo');await uiClick('Estúdio Criativo 2.2');await uiClick('Criação rápida');
 await uiLabel('Título do projeto').fill('Áudio EC03 Desktop QA');await uiLabel('Tema').fill('Escuta fictícia');await uiLabel('Objetivos pedagógicos').fill('Escuta e imaginação');await uiLabel('Tipo de projeto').selectOption('video');await uiClick('Adicionar cena');await uiClick('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();await uiClick('Áudio');
 const audioProject=(await studioApi('/api/studio2',{action:'list'})).find(x=>x.title==='Áudio EC03 Desktop QA');assert.ok(audioProject);
 const audioBefore=await studioApi('/api/studio2',{action:'get',projectId:audioProject.id}),audioPanel=()=>page.getByRole('region',{name:'Áudio do projeto',exact:true});
 const audioClick=name=>audioPanel().getByRole('button',{name,exact:true}).click();
 const assetList=()=>studioApi('/api/studio2/assets',{action:'list',projectId:audioProject.id});
 // Observe actual main-process permission categories and actual Chromium
 // outcomes, without replacing, resolving, or granting getUserMedia.
 const micMainCategories=[];
 const observeMainCategory=(line,source)=>{
  const found=String(line).match(/\bPLANEJA_DESKTOP_AUDIO_(CHECK|REQUEST) ([a-z_]{1,64})\b/);
  if(found&&micMainCategories.length<100)micMainCategories.push({kind:found[1],category:found[2],source});
 };
 desktop.on('console',message=>observeMainCategory(message.text(),'main_console'));
 for(const stream of [desktop.process().stdout,desktop.process().stderr]){
  let pending='';
  stream?.on('data',chunk=>{
   pending=(pending+String(chunk)).slice(-16384);
   const lines=pending.split(/\r?\n/);pending=lines.pop()??'';
   for(const line of lines)observeMainCategory(line,'process_stream');
  });
 }
 await page.evaluate(()=>{
  window.qaObservedStreams=[];window.qaMicRequests=[];
  if(!navigator.mediaDevices?.getUserMedia)return;
  const native=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async options=>{
   const observed={audio:!!options?.audio,video:!!options?.video,state:'pending'};window.qaMicRequests.push(observed);
   try{const stream=await native(options);window.qaObservedStreams.push(stream);observed.state='resolved';observed.audioTracks=stream.getAudioTracks().length;observed.videoTracks=stream.getVideoTracks().length;return stream;}
   catch(error){observed.state='rejected';observed.error=['NotAllowedError','NotFoundError','NotReadableError','AbortError','SecurityError','OverconstrainedError','NotSupportedError','TypeError'].includes(error?.name)?error.name:'other';throw error;}
  }});
 });
 const boundedDiagnostic=(promise,fallback)=>Promise.race([promise.catch(()=>fallback),new Promise(resolve=>{const timer=setTimeout(()=>resolve(fallback),8000);timer.unref()})]);
 async function collectMicDiagnostic(imageName,error){
  // Only categorical renderer state: no arbitrary DOM text, URL, device name
  // or account information. This is evidence on failure, not a fallback pass.
  const renderer=await boundedDiagnostic(page.evaluate(()=>{
   const panel=document.querySelector('[aria-label="Áudio do projeto"]');
   const classify=text=>/microfone.*(?:negad|indisponível)/i.test(text)?'denied_or_unavailable':/gravando/i.test(text)?'recording':/aguardando autorização/i.test(text)?'awaiting_authorization':/gravação cancelada/i.test(text)?'cancelled':/áudio pronto para revisão/i.test(text)?'preview_ready':'other';
   return {secureContext:isSecureContext,visibility:document.visibilityState,hasFocus:document.hasFocus(),microphoneAPI:typeof navigator.mediaDevices?.getUserMedia==='function',audioContext:typeof AudioContext==='function',mediaRecorder:typeof MediaRecorder==='function',microphonePolicy:(document.permissionsPolicy??document.featurePolicy)?.allowsFeature?.('microphone')??null,alerts:[...panel?.querySelectorAll('[role="alert"]')??[]].map(el=>classify(el.textContent??'')),statuses:[...panel?.querySelectorAll('[role="status"]')??[]].map(el=>classify(el.textContent??'')),requests:window.qaMicRequests??[]};
  }),{state:'unavailable'});
  const installed=await boundedDiagnostic(desktop.evaluate(({app,BrowserWindow})=>{
   const w=BrowserWindow.getAllWindows()[0];return {syntheticDeviceSwitch:app.commandLine.hasSwitch('use-fake-device-for-media-stream'),fakePermissionSwitch:app.commandLine.hasSwitch('use-fake-ui-for-media-stream'),visible:w?.isVisible()??false,focused:w?.isFocused()??false,windowCount:BrowserWindow.getAllWindows().length};
  }),{state:'unavailable'});
  // The existing failure-artifact allowlist uploads desktop-failure.json
  // and PNGs only. Preserve exact categorical observations in that existing
  // record, not in an inaccessible auxiliary result or raw command trace.
  let native={state:'not_written'};
  try{
   const text=await readFile(join(out,imageName.replace(/\.png$/,'-native-diagnostic.json')),'utf8');
   if(text.length>32768)throw Error('Native diagnostic exceeds limit');
   const x=JSON.parse(text.replace(/^\uFEFF/,''));
   const safeTitle=value=>typeof value==='string'&&value.length<=96&&!/[\\/@]|[A-Za-z0-9_-]{40,}/.test(value)?value:'[redacted]';
   const count=value=>Number.isInteger(value)?value:null;
   const windows=Array.isArray(x.nativeWindows)?x.nativeWindows.slice(0,20).map(w=>({title:safeTitle(w.title),uiaTitle:safeTitle(w.uiaTitle??''),class:safeTitle(w.class??''),owned:w.owned===true,visible:w.visible===true,enabled:w.enabled===true,buttons:Array.isArray(w.buttons)?w.buttons.slice(0,40).map(safeTitle):[],nativeControls:Array.isArray(w.nativeControls)?w.nativeControls.slice(0,40).map(c=>({class:safeTitle(c.class),id:count(c.id),title:safeTitle(c.title),visible:c.visible===true,enabled:c.enabled===true})):[],msaaControls:Array.isArray(w.msaaControls)?w.msaaControls.slice(0,40).map(c=>({title:safeTitle(c.title),role:count(c.role),state:count(c.state),eligible:c.eligible===true})):[],nativeExactCount:count(w.nativeExactCount),uiaExactCount:count(w.uiaExactCount),msaaExactCount:count(w.msaaExactCount)})):[];
   native={state:x.diagnosticUnavailable===true?'partial':'observed',ownerValid:x.ownerValid===true,ownerPidMatch:x.ownerPidMatch===true,sameSession:x.sameSession===true,launchPidMatch:x.launchPidMatch===true,ownerEnabled:x.ownerEnabled===true,uiaAvailable:x.uiaAvailable===true,ownedPopupCount:Number.isInteger(x.ownedPopupCount)?x.ownedPopupCount:null,targetMainWindow:safeTitle(x.targetMainWindow??''),nativeWindows:windows,exactTitleObserved:x.exactTitleObserved===true,exactButtonObserved:x.exactButtonObserved===true,method:['win32_button','uia_invoke','msaa_default_action'].includes(x.method)?x.method:'none'};
  }catch{}
  const nativeError={status:Number.isInteger(error?.status)?error.status:null,code:['ENOENT','ETIMEDOUT','EACCES','EPERM'].includes(error?.code)?error.code:null};
  microphoneFailure={step:imageName.includes('-deny')?'deny':imageName.includes('-authorize')?'authorize':'record',renderer,installed,native,nativeError,mainCategories:[...micMainCategories]};
  console.log('DESKTOP_MIC_DIAGNOSTIC '+JSON.stringify(microphoneFailure));
 }

 async function nativeMicrophoneButton(buttonName,imageName){
  // Use Windows UI Automation against the installed Electron process only.
  // No API interception, no automatic permission grant and no arbitrary input.
  // The launched child PID is not proof of native dialog ownership. Ask
  // the actual Electron main process for its BrowserWindow HWND and PID.
  const identity=await desktop.evaluate(({BrowserWindow})=>{
   const windows=BrowserWindow.getAllWindows();if(windows.length!==1)throw Error('Expected one installed application window');
   const w=windows[0],handle=w.getNativeWindowHandle();
   const hwnd=handle.length===8?handle.readBigUInt64LE():handle.length===4?BigInt(handle.readUInt32LE()):0n;
   return {pid:process.pid,hwnd:hwnd.toString()};
  });
  assert.ok(Number.isInteger(identity.pid)&&identity.pid>0&&/^[1-9][0-9]{0,19}$/.test(identity.hwnd),'Native owner identity unavailable');
  const script=String.raw`
  $ErrorActionPreference='Stop'
  Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Drawing,Accessibility
  Add-Type -ReferencedAssemblies @([Accessibility.IAccessible].Assembly.Location) -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;
using Accessibility;
public static class PlanejaOwnedDialog {
 [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetLastActivePopup(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder value, int max);
 delegate bool WindowVisitor(IntPtr h, IntPtr user);
 [DllImport("user32.dll")] static extern bool EnumWindows(WindowVisitor callback, IntPtr user);
 [DllImport("user32.dll")] static extern bool EnumThreadWindows(uint thread, WindowVisitor callback, IntPtr user);
 [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, WindowVisitor callback, IntPtr user);
 [DllImport("user32.dll")] public static extern bool IsChild(IntPtr parent,IntPtr child);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder name,int max);
 [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr SendMessageTimeout(IntPtr h,uint msg,UIntPtr wp,StringBuilder lp,uint flags,uint millis,out UIntPtr result);
 [DllImport("user32.dll",SetLastError=true)] static extern IntPtr SendMessageTimeout(IntPtr h,uint msg,UIntPtr wp,IntPtr lp,uint flags,uint millis,out UIntPtr result);
 [StructLayout(LayoutKind.Sequential)] public struct ScreenRect { public int Left,Top,Right,Bottom; public int Width {get{return Right-Left;}} public int Height {get{return Bottom-Top;}} }
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out ScreenRect rect);
 [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr hwnd,uint id,ref Guid iid,[MarshalAs(UnmanagedType.Interface)] out IAccessible value);
 [DllImport("oleacc.dll")] static extern int WindowFromAccessibleObject(IAccessible value,out IntPtr hwnd);
 [DllImport("oleacc.dll")] static extern int AccessibleChildren(IAccessible value,int start,int count,[Out,MarshalAs(UnmanagedType.LPArray,SizeParamIndex=2,ArraySubType=UnmanagedType.Struct)] object[] children,out int got);
 public static ScreenRect Bounds(IntPtr h){ScreenRect r;if(!GetWindowRect(h,out r))return new ScreenRect();return r;}
 public static string ClassName(IntPtr h){var b=new StringBuilder(128);GetClassName(h,b,b.Capacity);return b.ToString();}
 public static string ControlTitle(IntPtr popup,IntPtr child,uint pid){
  if(!IsChild(popup,child)||Pid(child)!=pid||!String.Equals(ClassName(child),"Button",StringComparison.OrdinalIgnoreCase))return "";
  string caption=Title(child);if(caption.Length>0)return caption;
  // WM_GETTEXT is the bounded system query for a verified cross-process
  // Button child; GetWindowText alone cannot reliably read its label.
  var b=new StringBuilder(128);UIntPtr result;
  if(SendMessageTimeout(child,0x000D,new UIntPtr((uint)b.Capacity),b,3,500,out result)==IntPtr.Zero)return "";
  return b.ToString();
 }
 public static string NormalizeLabel(string title){string sentinel=((char)1).ToString();return (title??"").Replace("&&",sentinel).Replace("&","").Replace(sentinel,"&").Trim();}
 public static IntPtr[] SameProcessChildren(IntPtr popup,uint pid){
  var found=new List<IntPtr>();WindowVisitor visitor=(h,u)=>{if(Pid(h)==pid&&IsChild(popup,h)&&found.Count<96)found.Add(h);return found.Count<96;};
  EnumChildWindows(popup,visitor,IntPtr.Zero);return found.ToArray();
 }
 static bool Inside(ScreenRect outer,ScreenRect inner){return inner.Width>0&&inner.Height>0&&inner.Left>=outer.Left&&inner.Top>=outer.Top&&inner.Right<=outer.Right&&inner.Bottom<=outer.Bottom;}
 public static bool IsExactNativeButton(IntPtr popup,IntPtr child,uint pid,string expected){
  return IsWindow(child)&&IsChild(popup,child)&&Pid(child)==pid&&IsWindowVisible(child)&&IsWindowEnabled(child)&&String.Equals(ClassName(child),"Button",StringComparison.OrdinalIgnoreCase)&&Inside(Bounds(popup),Bounds(child))&&String.Equals(NormalizeLabel(ControlTitle(popup,child,pid)),expected,StringComparison.Ordinal);
 }
 public static bool ClickExactNativeButton(IntPtr owner,IntPtr popup,IntPtr child,uint pid,string expected){
  if(!Owns(popup,owner,pid)||!IsWindowVisible(popup)||!IsExactNativeButton(popup,child,pid,expected))return false;
  // Real BM_CLICK on the verified native Button HWND, never WM_COMMAND or
  // injection into an Electron callback. Actual UI result is checked later.
  UIntPtr result;return SendMessageTimeout(child,0x00F5,UIntPtr.Zero,IntPtr.Zero,3,5000,out result)!=IntPtr.Zero;
 }
 public sealed class MsaaButton {
  internal IAccessible Accessible;internal object Child;
  public string Name {get;internal set;} public bool Eligible {get;internal set;} public int Role {get;internal set;} public int State {get;internal set;}
 }
 static bool WithinPopup(IAccessible value,IntPtr popup,uint pid){
  IntPtr h;return WindowFromAccessibleObject(value,out h)==0&&h!=IntPtr.Zero&&Pid(h)==pid&&(h==popup||IsChild(popup,h));
 }
 static bool ObserveMsaaButton(IAccessible value,object child,IntPtr popup,uint pid,out MsaaButton item){
  item=null;try{
   if(!WithinPopup(value,popup,pid))return false;object role=value.get_accRole(child);if(!(role is int)||(int)role!=0x2b)return false; // ROLE_SYSTEM_PUSHBUTTON
   object rawState=value.get_accState(child);int state=rawState is int?(int)rawState:-1;
   var r=new ScreenRect();int width,height;
   value.accLocation(out r.Left,out r.Top,out width,out height,child);if(width<=0||height<=0||width>4096||height>4096)return false;
   r.Right=r.Left+width;r.Bottom=r.Top+height;
   item=new MsaaButton{Accessible=value,Child=child,Name=value.get_accName(child)??"",Role=(int)role,State=state,Eligible=state>=0&&(state&0x18001)==0&&Inside(Bounds(popup),r)};return true; // unavailable/invisible/offscreen
  }catch{return false;}
 }
 static void FindMsaa(IAccessible value,IntPtr popup,uint pid,int depth,ref int examined,List<MsaaButton> found){
  if(depth>8||examined>=96||!WithinPopup(value,popup,pid))return;
  examined++;MsaaButton self;if(ObserveMsaaButton(value,0,popup,pid,out self)){found.Add(self);return;}
  int count;try{count=Math.Min(value.accChildCount,96-examined);}catch{return;}
  if(count<=0)return;var children=new object[count];int got;
  if(AccessibleChildren(value,0,count,children,out got)<0)return;
  for(int i=0;i<got&&i<children.Length&&examined<96;i++){
   var accessible=children[i] as IAccessible;
   if(accessible!=null){FindMsaa(accessible,popup,pid,depth+1,ref examined,found);continue;}
   if(children[i] is int){examined++;MsaaButton item;if(ObserveMsaaButton(value,children[i],popup,pid,out item))found.Add(item);}
  }
 }
 public static MsaaButton[] MsaaButtons(IntPtr popup,uint pid){
  var found=new List<MsaaButton>();if(Pid(popup)!=pid||!IsWindowVisible(popup))return found.ToArray();
  Guid iid=typeof(IAccessible).GUID;IAccessible root;
  try{if(AccessibleObjectFromWindow(popup,unchecked((uint)-4),ref iid,out root)==0&&root!=null){int examined=0;FindMsaa(root,popup,pid,0,ref examined,found);}}catch{}
  return found.ToArray();
 }
 public static bool InvokeExactMsaa(IntPtr owner,IntPtr popup,uint pid,MsaaButton selected,string expected){
  if(!Owns(popup,owner,pid)||!IsWindowVisible(popup)||selected==null)return false;
  MsaaButton fresh;if(!ObserveMsaaButton(selected.Accessible,selected.Child,popup,pid,out fresh)||!fresh.Eligible||!String.Equals(NormalizeLabel(fresh.Name),expected,StringComparison.Ordinal))return false;
  selected.Accessible.accDoDefaultAction(selected.Child);return true;
 }
 public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h,out p); return p; }
 public static uint ThreadId(IntPtr h) { uint p; return GetWindowThreadProcessId(h,out p); }
 public static string Title(IntPtr h) { var b=new StringBuilder(256); GetWindowText(h,b,b.Capacity); return b.ToString(); }
 public static bool Owns(IntPtr child, IntPtr main, uint pid) {
  if(child==IntPtr.Zero||child==main||!IsWindow(child)||Pid(child)!=pid)return false;
  IntPtr h=child;
  for(int depth=0;depth<8;depth++){
   h=GetWindow(h,4); // GW_OWNER
   if(h==IntPtr.Zero||Pid(h)!=pid)return false;
   if(h==main)return true;
  }
  return false;
 }
 public static IntPtr[] SameProcessWindows(IntPtr main,uint pid){
  var found=new List<IntPtr>();
  Action<IntPtr> add=h=>{if(h!=IntPtr.Zero&&Pid(h)==pid&&!found.Contains(h)&&found.Count<64)found.Add(h);};
  add(main);add(GetLastActivePopup(main));add(GetWindow(main,6)); // GW_ENABLEDPOPUP
  WindowVisitor visitor=(h,u)=>{add(h);return true;};
  uint t=ThreadId(main);if(t!=0)EnumThreadWindows(t,visitor,IntPtr.Zero);
  EnumWindows(visitor,IntPtr.Zero);return found.ToArray();
 }
}
'@
  $appPid=[uint32]$env:PLANEJA_QA_MIC_PID
  $owner=[IntPtr]::new([long]$env:PLANEJA_QA_MIC_HWND)
  $pidFilter=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ProcessIdProperty,[int]$appPid)
  $buttonType=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Button)
  $buttonFilter=[System.Windows.Automation.AndCondition]::new($pidFilter,$buttonType,[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty,$env:PLANEJA_QA_MIC_BUTTON))
  $sameProcessButton=[System.Windows.Automation.AndCondition]::new($pidFilter,$buttonType)
  function Safe-Title([string]$name) {
   if(!$name){return ''}
   if($name.Length -gt 96 -or $name.Contains([string][char]92) -or $name -match '(https?://|/|[A-Za-z0-9_-]{40,}|@)'){return '[redacted]'}
   return $name
  }
  $ownerValid=[PlanejaOwnedDialog]::IsWindow($owner)
  $ownerPidMatch=$ownerValid -and [PlanejaOwnedDialog]::Pid($owner) -eq $appPid
  $sameSession=$false
  try{$sameSession=(Get-Process -Id ([int]$appPid)).SessionId -eq (Get-Process -Id $PID).SessionId}catch{}
  $launchPidMatch=$appPid -eq [uint32]$env:PLANEJA_QA_MIC_LAUNCH_PID
  $dialog=$null;$dialogHandle=[IntPtr]::Zero;$button=$null;$nativeButton=[IntPtr]::Zero;$msaaButton=$null;$method='none';$exactTitleObserved=$false;$exactButtonObserved=$false
  $records=@();$ownedCount=0;$uiaAvailable=$false
  if($ownerPidMatch -and $sameSession){
   $deadline=[DateTime]::UtcNow.AddSeconds(35)
   do{
    $records=@();$ownedCount=0
    foreach($h in [PlanejaOwnedDialog]::SameProcessWindows($owner,$appPid)){
     $owned=[PlanejaOwnedDialog]::Owns($h,$owner,$appPid)
     if($owned){$ownedCount++}
     $visible=[PlanejaOwnedDialog]::IsWindowVisible($h)
     $title=[PlanejaOwnedDialog]::Title($h)
     $controls=@();$nativeControls=@();$msaaControls=@();$uiaTitle='';$candidate=$null;$exact=@();$nativeExact=@();$msaaExact=@()
     # Inspect controls only inside the exact owned, visible modal. The
     # actual B6 runner returned its correct HWND/title but no UIA buttons.
     if($owned -and $visible){
      try{
       $candidate=[System.Windows.Automation.AutomationElement]::FromHandle($h)
       if($candidate.Current.ProcessId -eq $appPid){$uiaAvailable=$true;$uiaTitle=$candidate.Current.Name}
      }catch{}
      if($title -ceq 'Microfone do PlanejaTech' -or $uiaTitle -ceq 'Microfone do PlanejaTech'){
       $exactTitleObserved=$true;$dialog=$candidate;$dialogHandle=$h
       # Enumerate actual child controls in this HWND, including class and
       # control ID for evidence. Read text only on the standard Button class.
       foreach($child in [PlanejaOwnedDialog]::SameProcessChildren($h,$appPid)){
        $class=[PlanejaOwnedDialog]::ClassName($child);$caption=''
        if($class -ieq 'Button'){$caption=[PlanejaOwnedDialog]::ControlTitle($h,$child,$appPid)}
        if($nativeControls.Count -lt 40){$nativeControls+=@{class=(Safe-Title $class);id=[PlanejaOwnedDialog]::GetDlgCtrlID($child);title=(Safe-Title $caption);visible=[PlanejaOwnedDialog]::IsWindowVisible($child);enabled=[PlanejaOwnedDialog]::IsWindowEnabled($child)}}
        if([PlanejaOwnedDialog]::IsExactNativeButton($h,$child,$appPid,$env:PLANEJA_QA_MIC_BUTTON)){$nativeExact+=,$child}
       }
       if($nativeExact.Count -eq 1){$nativeButton=$nativeExact[0];$method='win32_button';$exactButtonObserved=$true}
       # If standard native Button discovery is unavailable, use the exact
       # popup's accessibility tree. No unrelated desktop UI or blind clicks.
       if($nativeExact.Count -eq 0 -and !$exactButtonObserved -and $candidate -and $candidate.Current.ProcessId -eq $appPid){
        try{
         foreach($control in $candidate.FindAll([System.Windows.Automation.TreeScope]::Descendants,$sameProcessButton)){
          if($controls.Count -lt 40){$controls+=(Safe-Title $control.Current.Name)}
          if($control.Current.IsEnabled -and !$control.Current.IsOffscreen -and [PlanejaOwnedDialog]::NormalizeLabel($control.Current.Name) -ceq $env:PLANEJA_QA_MIC_BUTTON){$exact+=,$control}
         }
         if($exact.Count -eq 1){$button=$exact[0];$method='uia_invoke';$exactButtonObserved=$true}
        }catch{}
       }
       if($nativeExact.Count -eq 0 -and $exact.Count -eq 0 -and !$exactButtonObserved){
        foreach($item in [PlanejaOwnedDialog]::MsaaButtons($h,$appPid)){
         if($msaaControls.Count -lt 40){$msaaControls+=@{title=(Safe-Title $item.Name);role=$item.Role;state=$item.State;eligible=$item.Eligible}}
         if($item.Eligible -and [PlanejaOwnedDialog]::NormalizeLabel($item.Name) -ceq $env:PLANEJA_QA_MIC_BUTTON){$msaaExact+=,$item}
        }
        if($msaaExact.Count -eq 1){$msaaButton=$msaaExact[0];$method='msaa_default_action';$exactButtonObserved=$true}
       }
      }
     }
     if($records.Count -lt 20){$records+=@{title=(Safe-Title $title);uiaTitle=(Safe-Title $uiaTitle);class=(Safe-Title ([PlanejaOwnedDialog]::ClassName($h)));owned=$owned;visible=$visible;enabled=[PlanejaOwnedDialog]::IsWindowEnabled($h);buttons=$controls;nativeControls=$nativeControls;msaaControls=$msaaControls;nativeExactCount=$nativeExact.Count;uiaExactCount=$exact.Count;msaaExactCount=$msaaExact.Count}}
     if($exactButtonObserved){break}
    }
    if($exactButtonObserved){break}
    Start-Sleep -Milliseconds 300
   }while([DateTime]::UtcNow -lt $deadline)
  }
  $diagnostic=@{ownerValid=$ownerValid;ownerPidMatch=$ownerPidMatch;sameSession=$sameSession;launchPidMatch=$launchPidMatch;ownerEnabled=($ownerPidMatch -and [PlanejaOwnedDialog]::IsWindowEnabled($owner));uiaAvailable=$uiaAvailable;ownedPopupCount=$ownedCount;nativeWindows=$records;targetMainWindow=$(if($ownerPidMatch){Safe-Title ([PlanejaOwnedDialog]::Title($owner))}else{''});exactTitleObserved=$exactTitleObserved;exactButtonObserved=$exactButtonObserved;method=$method}
  $diagnostic | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 $env:PLANEJA_QA_MIC_DIAGNOSTIC
  if($exactTitleObserved -and [PlanejaOwnedDialog]::Owns($dialogHandle,$owner,$appPid) -and [PlanejaOwnedDialog]::IsWindowVisible($dialogHandle)){
   $rect=[PlanejaOwnedDialog]::Bounds($dialogHandle)
   if($rect.Width -gt 0 -and $rect.Height -gt 0){
    $bitmap=[System.Drawing.Bitmap]::new([int]$rect.Width,[int]$rect.Height);$graphics=[System.Drawing.Graphics]::FromImage($bitmap)
    try{$graphics.CopyFromScreen([int]$rect.Left,[int]$rect.Top,0,0,$bitmap.Size);$bitmap.Save($env:PLANEJA_QA_MIC_IMAGE,[System.Drawing.Imaging.ImageFormat]::Png)}finally{$graphics.Dispose();$bitmap.Dispose()}
   }
  }
  if(!$ownerPidMatch -or !$sameSession -or !$exactTitleObserved -or !$exactButtonObserved -or ![PlanejaOwnedDialog]::Owns($dialogHandle,$owner,$appPid) -or ![PlanejaOwnedDialog]::IsWindowVisible($dialogHandle)){throw 'Verified native microphone dialog/button not observed'}
  if(!$rect -or $rect.Width -lt 1 -or $rect.Height -lt 1){throw 'Native microphone dialog not visible'}
  if($method -ceq 'win32_button'){
   if(![PlanejaOwnedDialog]::ClickExactNativeButton($owner,$dialogHandle,$nativeButton,$appPid,$env:PLANEJA_QA_MIC_BUTTON)){throw 'Verified Win32 Button click failed'}
  }elseif($method -ceq 'uia_invoke'){
   if(!$button -or $button.Current.ProcessId -ne $appPid -or [PlanejaOwnedDialog]::NormalizeLabel($button.Current.Name) -cne $env:PLANEJA_QA_MIC_BUTTON -or !$button.Current.IsEnabled -or $button.Current.IsOffscreen){throw 'Verified UIA Button became unavailable'}
   $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  }elseif($method -ceq 'msaa_default_action'){
   if(![PlanejaOwnedDialog]::InvokeExactMsaa($owner,$dialogHandle,$appPid,$msaaButton,$env:PLANEJA_QA_MIC_BUTTON)){throw 'Verified MSAA button action failed'}
  }else{throw 'Native button observation unavailable'}
  Write-Output 'native-dialog-observed-and-invoked'
  `;
  // Installed QA deliberately strips PATH; this is the OS-provided UI
  // Automation host, not a PATH restoration or a product dependency.
  assert.ok(process.env.SystemRoot,'Windows SystemRoot required for native dialog QA');
  const systemPowerShell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  try{
   const output=execFileSync(systemPowerShell,['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',timeout:50000,env:{...process.env,PLANEJA_QA_MIC_PID:String(identity.pid),PLANEJA_QA_MIC_LAUNCH_PID:String(desktop.process().pid),PLANEJA_QA_MIC_HWND:identity.hwnd,PLANEJA_QA_MIC_BUTTON:buttonName,PLANEJA_QA_MIC_IMAGE:join(out,imageName),PLANEJA_QA_MIC_DIAGNOSTIC:join(out,imageName.replace(/\.png$/,'-native-diagnostic.json'))}});
   assert.match(output,/native-dialog-observed-and-invoked/);
  }catch(error){
   try{await collectMicDiagnostic(imageName,error);}catch{microphoneFailure={state:'diagnostic_unavailable'};console.log('DESKTOP_MIC_DIAGNOSTIC '+JSON.stringify(microphoneFailure));}
   throw error;
  }
 }
 // Verify actual denial, then a fresh native grant and actual media track.
 await audioClick('Gravar minha voz');await audioClick('Cancelar');assert.deepEqual(await assetList(),[]);
 await audioClick('Gravar minha voz');await audioClick('Autorizar e iniciar');await nativeMicrophoneButton('Cancelar','desktop-ec03-native-deny.png');await expect(audioPanel().getByRole('alert')).toContainText(/microfone.*(?:negad|indisponível)/i);assert.deepEqual(await assetList(),[]);
 await audioClick('Gravar minha voz');await audioClick('Autorizar e iniciar');await nativeMicrophoneButton('Autorizar gravação','desktop-ec03-native-authorize.png');await expect(audioPanel().getByRole('status').filter({hasText:/Gravando/})).toBeVisible({timeout:30000});
 await expect.poll(()=>page.evaluate(()=>window.qaObservedStreams.at(-1)?.getAudioTracks().length)).toBe(1);assert.equal(await page.evaluate(()=>window.qaObservedStreams.at(-1).getVideoTracks().length),0);
 await audioClick('Cancelar gravação');await expect.poll(()=>page.evaluate(()=>window.qaObservedStreams.every(s=>s.getTracks().every(t=>t.readyState==='ended')))).toBe(true);assert.deepEqual(await assetList(),[]);assert.deepEqual(await studioApi('/api/studio2',{action:'get',projectId:audioProject.id}),audioBefore);
 async function observedAudio(){
  const a=audioPanel().locator('audio');await expect(a).toBeVisible();await expect.poll(()=>a.evaluate(el=>el.readyState)).toBeGreaterThanOrEqual(2);
  return a.evaluate(async el=>{const bytes=await(await fetch(el.currentSrc||el.src)).arrayBuffer(),byteLength=bytes.byteLength;if(!byteLength)throw Error('Empty audio source');const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join(''),ctx=new AudioContext();try{const pcm=await ctx.decodeAudioData(bytes),v=pcm.getChannelData(0);return {byteLength,hash,duration:pcm.duration,rms:Math.sqrt(v.reduce((n,s)=>n+s*s,0)/v.length),peak:v.reduce((n,s)=>Math.max(n,Math.abs(s)),0)}}finally{await ctx.close()}});
 }
 await audioClick('Gravar minha voz');await audioClick('Autorizar e iniciar');await nativeMicrophoneButton('Autorizar gravação','desktop-ec03-native-record.png');await expect(audioPanel().getByText(/00:01/)).toBeVisible({timeout:20000});await audioClick('Parar gravação');await expect(audioPanel().getByText('Áudio pronto para revisão',{exact:true})).toBeVisible();const recordingProof=await observedAudio();assert.ok(recordingProof.duration>.5&&recordingProof.rms>0);assert.equal(await page.evaluate(()=>window.qaObservedStreams.every(s=>s.getTracks().every(t=>t.readyState==='ended'))),true);
 // Real WAV file chosen via Chromium's actual installed filechooser.
 // Use a nonmusical calibration square wave with an auxiliary JUNK chunk.
 const calibration=Buffer.alloc(96056);calibration.write('RIFF');calibration.writeUInt32LE(calibration.length-8,4);calibration.write('WAVEfmt ',8);calibration.writeUInt32LE(16,16);calibration.writeUInt16LE(1,20);calibration.writeUInt16LE(1,22);calibration.writeUInt32LE(48000,24);calibration.writeUInt32LE(96000,28);calibration.writeUInt16LE(2,32);calibration.writeUInt16LE(16,34);calibration.write('JUNK',36);calibration.writeUInt32LE(4,40);calibration.write('QA!!',44);calibration.write('data',48);calibration.writeUInt32LE(96000,52);for(let i=0;i<48000;i++)calibration.writeInt16LE(i%32<16?5000:-5000,56+i*2);
 const calibrationPath=join(out,'ec03-calibracao.wav'),calibrationHash=createHash('sha256').update(calibration).digest('hex');await writeFile(calibrationPath,calibration);
 await uiLabel('Autorização do áudio').selectOption('authorized');await uiLabel('Proveniência do áudio').fill('Sinal próprio autorizado QA');
 const audioChooserPromise=page.waitForEvent('filechooser');await uiLabel('Importar WAV autorizado').click();const audioChooser=await audioChooserPromise;await audioChooser.setFiles(calibrationPath);await expect(audioPanel().getByText('Áudio pronto para revisão',{exact:true})).toBeVisible();
 const allAudio=await assetList(),audioOriginal=allAudio.find(x=>x.sha256===calibrationHash),audioDerived=allAudio.find(x=>x.originalAssetId===audioOriginal?.id&&x.canonical);assert.ok(audioOriginal&&audioDerived);assert.notEqual(audioOriginal.id,audioDerived.id);
 const audioRead=await studioApi('/api/studio2/assets',{action:'read',assetId:audioOriginal.id,offset:0,length:calibration.length});assert.deepEqual(Buffer.from(audioRead.data,'base64'),calibration);
 const previewProof=await observedAudio();assert.equal(previewProof.byteLength,audioDerived.bytes);assert.equal(previewProof.hash,audioDerived.sha256);assert.ok(Math.abs(previewProof.duration-1)<.02&&previewProof.rms>.03);
 await audioClick('Usar áudio');await uiLabel('Volume da trilha 1').fill('40');await uiLabel('Entrada gradual da trilha 1 (ms)').fill('100');await uiLabel('Saída gradual da trilha 1 (ms)').fill('100');await audioClick('Ouvir mistura local');
 await expect(audioPanel().getByText(/Mistura de prévia pronta para ouvir/)).toBeVisible();const mixProof=await observedAudio();assert.ok(Math.abs(mixProof.duration-1)<.02&&mixProof.rms>.001&&mixProof.rms<previewProof.rms&&mixProof.peak<1);assert.notEqual(mixProof.hash,previewProof.hash);
 await uiClick('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();const savedAudio=await studioApi('/api/studio2',{action:'get',projectId:audioProject.id});assert.equal(savedAudio.draft.tracks.length,1);assert.equal(savedAudio.draft.tracks[0].assetId,audioDerived.id);assert.equal(savedAudio.draft.tracks[0].volume,40);
 await page.screenshot({path:join(out,'desktop-ec03-mix.png')});await desktop.close();desktop=null;page=await openDesktop();await ensureProfile(page);await uiClick('Estúdio Criativo');await uiClick('Estúdio Criativo 2.2');await uiClick('Biblioteca de projetos');await uiClick('Abrir Áudio EC03 Desktop QA');await uiClick('Áudio');await expect(uiLabel('Volume da trilha 1')).toHaveValue('40');assert.deepEqual(await studioApi('/api/studio2',{action:'get',projectId:audioProject.id}),savedAudio);
 const audioRestored=await studioApi('/api/studio2/assets',{action:'read',assetId:audioOriginal.id,offset:0,length:calibration.length});assert.deepEqual(Buffer.from(audioRestored.data,'base64'),calibration);
 await page.screenshot({path:join(out,'desktop-ec03-reopened.png')});await writeFile(join(out,'desktop-ec03-audio.json'),JSON.stringify({microphoneSource:'Chromium synthetic QA device, no physical microphone or human voice',nativeDialogsObserved:true,nativeDenialObserved:true,cancelledTracksReleased:true,mainPermissionCategories:micMainCategories,recordingProof,original:{id:audioOriginal.id,sha256:calibrationHash,bytes:calibration.length},derived:{id:audioDerived.id,sha256:audioDerived.sha256},previewProof,mixProof,reopened:true},null,2));mark('Estúdio 2.2 installed Electron native microphone deny/grant with synthetic QA source, WAV original/derived, observed PCM mix and reopened draft');
 page=await desktopVideoJourney(page,{title:'Vídeo EC04 Desktop QA',profile:'720p',width:1280,height:720,scenes:[2,2],seconds:4,key:'720p-short',allowCancel:true});mark('EC04 installed desktop real audiovisual file, native Save As and reopened');
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Alunos',exact:true}).click();
 await page.getByLabel('Nome do aluno').fill('Estudante Portfólio Desktop QA');await page.getByLabel('Ingresso na turma').fill('2027-02-01');await page.getByRole('button',{name:/Salvar aluno/}).click();
 await page.getByRole('button',{name:'Ver ficha de Estudante Portfólio Desktop QA'}).click();await page.getByRole('button',{name:'Portfólio',exact:true}).click();await page.getByLabel('Data da experiência').fill('2027-03-05');await page.getByLabel('Tipo de registro').selectOption({label:'Produção e criação'});await page.getByLabel('Descrição observada').fill('Produção Desktop QA');await page.getByRole('button',{name:'Guardar no portfólio'}).click();await expect(page.getByText('Produção Desktop QA',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Preparar portfólio'}).click();await page.getByRole('button',{name:'Atualizar prévia'}).click();await expect(page.locator('.report-paper')).toContainText('Produção Desktop QA');await page.getByLabel('Conferi o conteúdo do relatório').check();await page.getByRole('button',{name:'Confirmar revisão'}).click();await expect(page.getByRole('button',{name:'Baixar DOCX'})).toBeEnabled();mark('portfolio, local evidence and reviewed report');
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Meus planos',exact:true}).click();
 await expect(page.getByText('Aula Desktop QA',{exact:false})).toBeVisible();
 // A canceled native navigation can leave Playwright's pending-document
 // bookkeeping waiting for a commit that never occurs. Observe the actual
 // Electron webContents instead, and use a different loopback origin with
 // a request counter so we never contact an external service in this test.
 let requests=0;
 const sentinel=createServer((_req,res)=>{requests++;res.end('QA forbidden origin')});
 await new Promise((resolve,reject)=>{sentinel.once('error',reject);sentinel.listen(0,'127.0.0.1',resolve)});
 try{
  const target='http://127.0.0.1:'+sentinel.address().port+'/forbidden';
  const before=await desktop.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.getURL());
  await desktop.evaluate(({BrowserWindow},target)=>{
   const wc=BrowserWindow.getAllWindows()[0].webContents;
   globalThis.__planejaNav={requested:0,committed:0};
   for(const name of ['will-frame-navigate','will-navigate'])wc.on(name,(event,value)=>{if((event.url??value)===target)globalThis.__planejaNav.requested++});
   wc.on('did-navigate',(_event,value)=>{if(value===target)globalThis.__planejaNav.committed++});
  },target);
  assert.equal(await page.evaluate(target=>window.open(target,'_blank')===null,target),true);
  assert.equal(desktop.windows().length,1);
  await page.evaluate(target=>{location.href=target},target);
  await expect.poll(()=>desktop.evaluate(()=>globalThis.__planejaNav.requested),{timeout:15000}).toBeGreaterThan(0);
  await expect.poll(()=>desktop.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.isLoadingMainFrame()),{timeout:15000}).toBe(false);
  const observed=await desktop.evaluate(async({BrowserWindow})=>{
   const wc=BrowserWindow.getAllWindows()[0].webContents;
   return {...globalThis.__planejaNav,url:wc.getURL(),content:await wc.executeJavaScript("document.body.innerText.includes('Aula Desktop QA')"),windows:BrowserWindow.getAllWindows().length};
  });
  assert.equal(observed.url,before);assert.equal(observed.content,true);assert.equal(observed.committed,0);assert.equal(observed.windows,1);assert.equal(requests,0);
  mark('unauthorized navigation observed and denied; original content, one window, zero requests to distinct loopback origin');
 }finally{await new Promise(resolve=>{sentinel.close(resolve);sentinel.closeAllConnections()})}
 // EC06 normal installed journey, fixture only. No external model transport.
 const ec06Cfg=await studioApi('/api/assistant-external',{action:'inspect'});assert.equal(ec06Cfg.mode,'contract_test');
 await studioApi('/api/assistant-external',{action:'save',operationId:crypto.randomUUID(),revision:ec06Cfg.revision,provider:'openai',model:'gpt-6.1-terra',enabled:true,budgetMicros:1000000000});
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();await uiClick('Estúdio Criativo 2.2');await uiClick('Criação rápida');await uiLabel('Título do projeto').fill('IA EC06 Desktop QA');await uiLabel('Tema').fill('Papel e cores');await uiClick('Guardar rascunho');
 await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
 const ec06Project=(await studioApi('/api/studio2',{action:'list'})).find(p=>p.title==='IA EC06 Desktop QA');assert.ok(ec06Project);const ec06Before=await studioApi('/api/studio2',{action:'get',projectId:ec06Project.id});
 const ec06Panel=()=>page.getByRole('region',{name:'Assistente criativo'}),ec06Proposal=()=>ec06Panel().getByRole('region',{name:'Proposta de IA'}),ec06Dialog=()=>page.getByRole('dialog',{name:'Autorizar consulta de IA'});
 await expect(ec06Panel().getByText(/simulada/)).toBeVisible();await ec06Panel().getByLabel('Descreva sua ideia').fill('Capivara de papel Mira');await ec06Panel().getByRole('button',{name:'Preparar consulta'}).click();await expect(ec06Dialog()).toBeVisible();await ec06Dialog().getByRole('button',{name:'Cancelar'}).click();
 assert.deepEqual(await studioApi('/api/studio2',{action:'get',projectId:ec06Project.id}),ec06Before);
 await ec06Panel().getByRole('button',{name:'Preparar consulta'}).click();await ec06Dialog().getByRole('button',{name:'Autorizar consulta'}).click();await expect(ec06Proposal()).toBeVisible();assert.deepEqual(await studioApi('/api/studio2',{action:'get',projectId:ec06Project.id}),ec06Before);
 const ec06Original=await ec06Proposal().getByLabel('Descrição da proposta').inputValue();await ec06Proposal().getByRole('button',{name:'Outra proposta'}).click();await ec06Dialog().getByRole('button',{name:'Autorizar consulta'}).click();await expect(ec06Proposal().getByLabel('Descrição da proposta')).not.toHaveValue(ec06Original);
 await ec06Proposal().getByLabel('Descrição da proposta').fill('Mira revisada pelo professor QA');await ec06Proposal().getByRole('button',{name:'Usar proposta'}).click();await expect(ec06Proposal()).toHaveCount(0);
 const ec06After=await studioApi('/api/studio2',{action:'get',projectId:ec06Project.id});assert.equal(ec06After.revision,ec06Before.revision+1);assert.equal(ec06After.reviewed,false);assert.ok(ec06After.draft.characters.some(c=>c.description==='Mira revisada pelo professor QA'));await page.screenshot({path:join(out,'desktop-ec06-applied.png')});
 await desktop.close();desktop=null;page=await openDesktop();await ensureProfile(page);await uiClick('Estúdio Criativo');await uiClick('Estúdio Criativo 2.2');await uiClick('Biblioteca de projetos');await uiClick('Abrir IA EC06 Desktop QA');assert.deepEqual(await studioApi('/api/studio2',{action:'get',projectId:ec06Project.id}),ec06After);await page.screenshot({path:join(out,'desktop-ec06-reopened.png')});mark('EC06 installed consultive fixture, explicit consent, editable alternative, acceptance and reopening');
 await desktop.close();desktop=null;
 // Same domain and same local database: reopen using actual web server and Chromium.
 lease=acquireFrontendLease(base.dir);const installedLauncher=await import(pathToFileURL(join(root,'packaging','homologacao','launcher.mjs')).href);const installedPackage=JSON.parse(await readFile(join(root,'package.json'),'utf8'));web=await installedLauncher.startHomologation(base.dir,null,{interfaceKind:'desktop',expectedVersionName:installedPackage.version});browser=await chromium.launch({headless:true});
 const bp=await browser.newPage();await bp.goto(web.launchUrl);await ensureTerms(bp,{forbid:true,timeout:90000});await ensureProfile(bp);
 await bp.getByRole('button',{name:'Meus planos'}).click();await expect(bp.getByText('Aula Desktop QA',{exact:false})).toBeVisible();
 await bp.screenshot({path:join(out,'web-mesma-base.png')});await browser.close();browser=null;await web.close();web=null;lease.close();lease=null;
 const db=new DatabaseSync(dbPath,{readOnly:true});
 try{assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.equal(db.prepare('SELECT count(*) n FROM lessons').get().n,1);assert.equal(db.prepare('PRAGMA user_version').get().user_version,studioMigrations.at(-1).version);assert.equal(db.prepare('SELECT count(*) n FROM creative_kits').get().n,2);assert.equal(db.prepare('SELECT count(*) n FROM animation_projects').get().n,1)}finally{db.close()}
 mark('web reads the same data; SQLite intact and one lesson');
 await writeFile(join(out,'desktop-e2e.json'),JSON.stringify({status:'passed',checks:evidence,clientWindows10_11:'not_run',nativePrintDialog:'not_run',nativeSaveDialogClick:'not_run',realProvider:'not_run',release:'blocked',longNative:{status:'not_run',reason:'Dedicated opt-in PLANEJA_EC04_DESKTOP_LONG_ONLY=1 required'}},null,2));
 }
}catch(error){await writeFile(join(out,'desktop-failure.json'),JSON.stringify({status:'failed',checks:evidence,error:microphoneFailure?'Native microphone dialog observation failed':String(error?.message??error).slice(0,2000),...(microphoneFailure?{microphoneDiagnostic:microphoneFailure}:{})},null,2));throw error}
finally{await desktop?.close();await browser?.close();await web?.close();lease?.close()}
