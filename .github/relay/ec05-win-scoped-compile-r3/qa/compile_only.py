"""One-shot scoped compiler/linker only. Never launches or uploads generated PE."""
import sys,pathlib,os,tempfile,hashlib,json,shutil
from compile_contract import pe_x64,select_toolset
from owned_win_job import run_owned
import guard
ROOT=pathlib.Path(__file__).resolve().parents[1]
VS=pathlib.Path(r'C:\Program Files\Microsoft Visual Studio\18\Enterprise\VC\Tools\MSVC')
SDK=pathlib.Path(r'C:\Program Files (x86)\Windows Kits\10')
SDK_VERSION='10.0.26100.0'
WINDOWS=pathlib.Path(r'C:\Windows')
MAX_PE=64*1024*1024
def require(ok,reason):
    if not ok:raise ValueError(reason)
def scoped(p,root,directory=False):
    # Reject symlinks/reparse path escape; installed exact official VS/SDK roots.
    target=p.resolve(strict=True);base=root.resolve(strict=True)
    require(target==p.absolute() and target.is_relative_to(base) and not p.is_symlink() and (p.is_dir() if directory else p.is_file()),'tool_scope')
    return target
def sha(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
    return h.hexdigest()
def executable_x64(p):
    require(p.is_file() and p.stat().st_size<=MAX_PE and pe_x64(p.read_bytes()),'pe_not_native_x64')
def main():
    result={'scope':'compile_only','compilePassed':False,'linkPassed':False,'peX64':False,'binaryExecuted':False,'hostQualified':False,'readerObserved':False,'captureStarted':False,'artifactUploaded':False,'cleanupObserved':False,'msvcVersion':None,'sdkVersion':SDK_VERSION,'compilerSha256':None,'linkerSha256':None,'binarySha256':None,'binaryBytes':None,'sdkHeaders':{},'sdkLibraries':{},'stage':'guard','reason':'blocked'}
    temp=None;code=1
    try:
        guard.main()
        result['stage']='tool_preflight'
        require(sys.platform=='win32' and os.environ.get('PROCESSOR_ARCHITECTURE','').upper()=='AMD64','host_architecture')
        require(pathlib.Path(os.environ['SystemRoot'])==WINDOWS,'system_root')
        vc=scoped(select_toolset(VS),VS,True);result['msvcVersion']=vc.name
        toolbin=scoped(vc/'bin'/'Hostx64'/'x64',vc,True)
        cl=scoped(toolbin/'cl.exe',vc);link=scoped(toolbin/'link.exe',vc)
        executable_x64(cl);executable_x64(link)
        result['compilerSha256']=sha(cl);result['linkerSha256']=sha(link)
        inc=SDK/'Include'/SDK_VERSION;libs=SDK/'Lib'/SDK_VERSION
        incs=[scoped(vc/'include',vc,True),*[scoped(inc/n,SDK,True) for n in ('ucrt','shared','um','winrt','cppwinrt')]]
        libdirs=[scoped(vc/'lib'/'x64',vc,True),scoped(libs/'ucrt'/'x64',SDK,True),scoped(libs/'um'/'x64',SDK,True)]
        headerNames=('windows.h','mmdeviceapi.h','audioclientactivationparams.h','windows.graphics.capture.interop.h')
        for n in headerNames:
            found=[(folder,p/n) for folder,p in zip(('ucrt','shared','um','winrt','cppwinrt'),incs[1:]) if (p/n).is_file()]
            result['sdkHeaders'][n]=[folder for folder,_ in found]
            for _,p in found:scoped(p,SDK)
        for n in ('winrt/base.h','winrt/Windows.Graphics.Capture.h'):
            p=inc/'cppwinrt'/n;result['sdkHeaders'][n]=['cppwinrt'] if p.is_file() else []
            if p.is_file():scoped(p,SDK)
        for n in ('windowsapp.lib','ole32.lib','user32.lib','kernel32.lib','runtimeobject.lib'):
            p=libs/'um'/'x64'/n;result['sdkLibraries'][n]=p.is_file()
            if p.is_file():scoped(p,SDK)
        for n in ('libcmt.lib','libcpmt.lib'):
            p=vc/'lib'/'x64'/n;result['sdkLibraries'][n]=p.is_file()
            if p.is_file():scoped(p,vc)
        p=libs/'ucrt'/'x64'/'libucrt.lib';result['sdkLibraries']['libucrt.lib']=p.is_file()
        if p.is_file():scoped(p,SDK)
        require(all(len(v)==1 for v in result['sdkHeaders'].values()),'sdk_header')
        require(all(result['sdkLibraries'].values()),'sdk_library')
        # Fresh own output area, no repository or user data modifications.
        runner=pathlib.Path(os.environ['RUNNER_TEMP']).resolve(strict=True);require(runner.is_dir(),'runner_temp')
        temp=pathlib.Path(tempfile.mkdtemp(prefix='ec05-compile-only-',dir=runner))
        source=temp/'preflight.cpp';manifest=temp/'preflight.manifest';obj=temp/'preflight.obj';binary=temp/'preflight.exe'
        shutil.copyfile(ROOT/'native'/'preflight.cpp',source);shutil.copyfile(ROOT/'native'/'preflight.manifest',manifest)
        require(sha(source)==sha(ROOT/'native'/'preflight.cpp') and sha(manifest)==sha(ROOT/'native'/'preflight.manifest'),'source_copy')
        env={'SystemRoot':str(WINDOWS),'WINDIR':str(WINDOWS),'COMSPEC':str(WINDOWS/'System32'/'cmd.exe'),'PATH':str(toolbin)+';'+str(WINDOWS/'System32'),'INCLUDE':';'.join(map(str,incs)),'LIB':';'.join(map(str,libdirs)),'TEMP':str(temp),'TMP':str(temp)}
        guard.main();result['stage']='compile'
        rc=run_owned(cl,['/nologo','/std:c++17','/EHsc','/W4','/MT','/DUNICODE','/D_UNICODE','/D_WIN32_WINNT=0x0A00','/c',source,'/Fo'+str(obj)],env,temp,120)
        require(rc==0 and obj.is_file() and 0<obj.stat().st_size<=MAX_PE,'compile_failed');result['compilePassed']=True
        guard.main();result['stage']='link'
        rc=run_owned(link,['/NOLOGO','/MACHINE:X64','/SUBSYSTEM:CONSOLE','/MANIFEST:EMBED','/MANIFESTINPUT:'+str(manifest),'/OUT:'+str(binary),obj,'windowsapp.lib','runtimeobject.lib','ole32.lib','user32.lib','kernel32.lib'],env,temp,60)
        require(rc==0 and binary.is_file(),'link_failed');result['linkPassed']=True
        result['stage']='pe_validation';executable_x64(binary);result['peX64']=True;result['binarySha256']=sha(binary);result['binaryBytes']=binary.stat().st_size
        require(sha(cl)==result['compilerSha256'] and sha(link)==result['linkerSha256'],'tool_drift')
        guard.main();result['stage']='complete';result['reason']='compiled_only';code=0
    except Exception as e:
        allowed={'host_architecture','system_root','tool_scope','tool_family_not_unique','pe_not_native_x64','sdk_header','sdk_library','runner_temp','source_copy','compile_failed','link_failed','tool_drift','job_create','job_config','closed_io','handle_list_size','handle_list_init','handle_list','process_create','job_assign','process_resume','process_timeout_or_wait','exit_status','job_accounting','unexpected_child_or_cleanup'}
        result['reason']=str(e) if isinstance(e,ValueError) and str(e) in allowed else 'closed_preflight_failure'
    finally:
        if temp is not None:
            try:shutil.rmtree(temp);result['cleanupObserved']=not temp.exists()
            except Exception:result['cleanupObserved']=False
        else:result['cleanupObserved']=True
        if not result['cleanupObserved']:result['reason']='cleanup_blocked';code=1
        print(json.dumps(result,sort_keys=True))
    return code
if __name__=='__main__':sys.exit(main())
