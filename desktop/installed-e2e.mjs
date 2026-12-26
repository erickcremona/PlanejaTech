import assert from 'node:assert/strict';
import {join,resolve,win32} from 'node:path';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {_electron,chromium,expect} from '../frontend/node_modules/@playwright/test/index.mjs';
import {ensureProfile} from '../frontend/tests/profile-fixture.mjs';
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
let desktop,web,lease,browser,microphoneFailure=null;const evidence=[];
function mark(s){evidence.push(s);console.log('PASS '+s)}
async function openDesktop({syntheticMic=false}={}){
 desktop=await _electron.launch({executablePath:exe,args:['--offline',...(syntheticMic?['--use-fake-device-for-media-stream']:[])],env:{...process.env,LOCALAPPDATA:local,ELECTRON_RUN_AS_NODE:'1'},timeout:120000});
 const page=await desktop.firstWindow({timeout:120000});page.setDefaultTimeout(30000);
 await expect(page.getByRole('heading',{name:'Cadastre seu perfil'}).or(page.getByRole('button',{name:'Começar planejamento'}))).toBeVisible({timeout:90000});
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

try{
 let page=await openDesktop();mark('installed native window, sandbox, renderer isolation, exclusive lease');
 await ensureProfile(page);
 if(process.env.PLANEJA_EC04_DESKTOP_LONG_ONLY==='1'){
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
 await desktop.close();desktop=null;
 // Same domain and same local database: reopen using actual web server and Chromium.
 lease=acquireFrontendLease(base.dir);web=await startHomologation(base.dir);browser=await chromium.launch({headless:true});
 const bp=await browser.newPage();await bp.goto(web.launchUrl);await ensureProfile(bp);
 await bp.getByRole('button',{name:'Meus planos'}).click();await expect(bp.getByText('Aula Desktop QA',{exact:false})).toBeVisible();
 await bp.screenshot({path:join(out,'web-mesma-base.png')});await browser.close();browser=null;await web.close();web=null;lease.close();lease=null;
 const db=new DatabaseSync(dbPath,{readOnly:true});
 try{assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.equal(db.prepare('SELECT count(*) n FROM lessons').get().n,1);assert.equal(db.prepare('PRAGMA user_version').get().user_version,studioMigrations.at(-1).version);assert.equal(db.prepare('SELECT count(*) n FROM creative_kits').get().n,2);assert.equal(db.prepare('SELECT count(*) n FROM animation_projects').get().n,1)}finally{db.close()}
 mark('web reads the same data; SQLite intact and one lesson');
 await writeFile(join(out,'desktop-e2e.json'),JSON.stringify({status:'passed',checks:evidence,clientWindows10_11:'not_run',nativePrintDialog:'not_run',nativeSaveDialogClick:'not_run',realProvider:'not_run',release:'blocked',longNative:{status:'not_run',reason:'Dedicated opt-in PLANEJA_EC04_DESKTOP_LONG_ONLY=1 required'}},null,2));
 }
}catch(error){await writeFile(join(out,'desktop-failure.json'),JSON.stringify({status:'failed',checks:evidence,error:microphoneFailure?'Native microphone dialog observation failed':String(error?.message??error).slice(0,2000),...(microphoneFailure?{microphoneDiagnostic:microphoneFailure}:{})},null,2));throw error}
finally{await desktop?.close();await browser?.close();await web?.close();lease?.close()}
