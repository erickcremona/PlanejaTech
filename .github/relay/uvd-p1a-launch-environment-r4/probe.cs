using System;
using System.IO;
using System.Text;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Collections.Generic;

// R4: exact profile-local environment correction, no resume. No candidate, network, or ResumeThread API.
public static class LaunchProbe {
    [StructLayout(LayoutKind.Sequential)] struct Caps {public IntPtr sid,capabilities;public uint count,reserved;}
    [StructLayout(LayoutKind.Sequential)] struct Startup {public uint cb;public IntPtr reserved,desktop,title;public uint x,y,xSize,ySize,xCount,yCount,fill,flags;public ushort show,reserved2;public IntPtr reservedPtr,inHandle,outHandle,errHandle;}
    [StructLayout(LayoutKind.Sequential)] struct StartupEx {public Startup startup;public IntPtr attrs;}
    [StructLayout(LayoutKind.Sequential)] struct ProcessInfo {public IntPtr process,thread;public uint pid,tid;}
    [StructLayout(LayoutKind.Sequential)] struct JobBasic {public long perProcess,perJob;public uint flags;public UIntPtr minWS,maxWS;public uint processCount;public UIntPtr affinity;public uint priority,scheduling;}
    [StructLayout(LayoutKind.Sequential)] struct IO {public ulong a,b,c,d,e,f;}
    [StructLayout(LayoutKind.Sequential)] struct JobExtended {public JobBasic basic;public IO io;public UIntPtr procMem,jobMem,peakProcMem,peakJobMem;}
    [DllImport("userenv.dll",CharSet=CharSet.Unicode,ExactSpelling=true)] static extern int CreateAppContainerProfile(string name,string display,string description,IntPtr caps,uint count,out IntPtr sid);
    [DllImport("userenv.dll",CharSet=CharSet.Unicode,ExactSpelling=true)] static extern int DeleteAppContainerProfile(string name);
    [DllImport("userenv.dll",CharSet=CharSet.Unicode,ExactSpelling=true)] static extern int GetAppContainerFolderPath(string sidString,out IntPtr path);
    [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr p,int count,uint flags,ref IntPtr size);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr p,uint flags,IntPtr attribute,IntPtr value,IntPtr size,IntPtr prev,IntPtr outSize);
    [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr p);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string app,StringBuilder command,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr environment,string cwd,ref StartupEx startup,out ProcessInfo pi);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attrs,string name);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int info,ref JobExtended data,uint length);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int info,out JobExtended data,uint length,out uint retLength);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool IsProcessInJob(IntPtr process,IntPtr job,out bool result);
    [DllImport("advapi32.dll",SetLastError=true)] static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
    [DllImport("advapi32.dll",SetLastError=true)] static extern bool GetTokenInformation(IntPtr token,int info,IntPtr ptr,int size,out int got);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint WaitForSingleObject(IntPtr obj,uint ms);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateProcess(IntPtr process,uint exit);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr handle);
    static void Fail(Dictionary<string,object> r,string kind,uint code){r["code_kind"]=kind;r["code"]=code;}
    static uint Last(){return unchecked((uint)Marshal.GetLastWin32Error());}
    static bool Error(Dictionary<string,object> r,uint code){Fail(r,code==0?"logical":"win32",code);return false;}
    static bool Logical(Dictionary<string,object> r){Fail(r,"logical",0);return false;}
    static IntPtr ReadToken(IntPtr token,int kind,Dictionary<string,object> r){
        int bytes;bool sized=GetTokenInformation(token,kind,IntPtr.Zero,0,out bytes);uint e=Last();
        if(sized||e!=122||bytes<=0||bytes>65536){Error(r,e==122?0:e);return IntPtr.Zero;}
        IntPtr ptr=Marshal.AllocHGlobal(bytes);int got;
        if(!GetTokenInformation(token,kind,ptr,bytes,out got)){e=Last();Marshal.FreeHGlobal(ptr);Error(r,e);return IntPtr.Zero;}
        if(got<=0||got>bytes){Marshal.FreeHGlobal(ptr);Logical(r);return IntPtr.Zero;}return ptr;
    }
    static bool VerifyToken(IntPtr process,IntPtr sid,Dictionary<string,object> r){
        r["stage"]="open_process_token";IntPtr t;if(!OpenProcessToken(process,8,out t))return Error(r,Last());
        try{
            r["stage"]="token_is_appcontainer";IntPtr p=ReadToken(t,29,r);if(p==IntPtr.Zero)return false;bool ok;try{ok=Marshal.ReadInt32(p)==1;}finally{Marshal.FreeHGlobal(p);}if(!ok)return Logical(r);
            r["stage"]="token_appcontainer_sid";p=ReadToken(t,31,r);if(p==IntPtr.Zero)return false;try{IntPtr actual=Marshal.ReadIntPtr(p);ok=actual!=IntPtr.Zero&&new SecurityIdentifier(actual).Equals(new SecurityIdentifier(sid));}finally{Marshal.FreeHGlobal(p);}if(!ok)return Logical(r);
            r["stage"]="token_capabilities";p=ReadToken(t,30,r);if(p==IntPtr.Zero)return false;try{ok=Marshal.ReadInt32(p)==0;}finally{Marshal.FreeHGlobal(p);}if(!ok)return Logical(r);
            r["stage"]="token_integrity";p=ReadToken(t,25,r);if(p==IntPtr.Zero)return false;try{string val=new SecurityIdentifier(Marshal.ReadIntPtr(p)).Value;ok=val=="S-1-16-4096"||val=="S-1-16-0";}finally{Marshal.FreeHGlobal(p);}if(!ok)return Logical(r);
            r["stage"]="token_verified";Fail(r,"none",0);return true;
        }finally{CloseHandle(t);}
    }
    static bool ClosedDirectory(string p){
        if(String.IsNullOrEmpty(p)||!Directory.Exists(p)||Path.GetFullPath(p).TrimEnd('\\')!=p.TrimEnd('\\'))return false;
        for(string q=p;!String.IsNullOrEmpty(q);q=Path.GetDirectoryName(q)){
            var attrs=File.GetAttributes(q);if((attrs&FileAttributes.ReparsePoint)!=0||(attrs&FileAttributes.Directory)==0)return false;
        }return true;
    }
    static string ProfileEnvironment(string name,IntPtr sid,Dictionary<string,object> result){
        result["stage"]="resolve_profile_path";IntPtr p=IntPtr.Zero;
        int hr=GetAppContainerFolderPath(new SecurityIdentifier(sid).Value,out p);if(hr!=0||p==IntPtr.Zero){Fail(result,hr==0?"logical":"hresult",unchecked((uint)hr));if(p!=IntPtr.Zero)Marshal.FreeCoTaskMem(p);return null;}
        string value;try{value=Marshal.PtrToStringUni(p);}finally{Marshal.FreeCoTaskMem(p);}
        result["stage"]="validate_profile_path";
        string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if(String.IsNullOrEmpty(local)||String.IsNullOrEmpty(value)||value.IndexOf('\0')>=0||value.Length>1024){Logical(result);return null;}
        string expected=Path.Combine(Path.GetFullPath(local),"Packages",name,"AC");
        string path=Path.GetFullPath(value).TrimEnd('\\');
        if(!String.Equals(value.TrimEnd('\\'),path,StringComparison.OrdinalIgnoreCase)||!String.Equals(path,expected,StringComparison.OrdinalIgnoreCase)||!ClosedDirectory(path)){Logical(result);return null;}
        result["environment_binding"]="profile_path_verified";result["stage"]="validate_profile_temp";
        string tmp=Path.Combine(path,"Temp");if(!ClosedDirectory(tmp)){Logical(result);return null;}
        result["environment_binding"]="profile_and_temp_verified";return path;
    }
    public static Dictionary<string,object> Observe(string root){
        var result=new Dictionary<string,object>{{"environment_binding","not_checked"},{"stage","initialize_fixture"},{"code_kind","logical"},{"code",(uint)0},{"process_created",false},{"process_terminated","not_applicable"},{"profile_deleted","not_run"}};
        string normalized=Path.GetFullPath(root).TrimEnd('\\');string parent=Path.GetDirectoryName(normalized);string expectedParent=Path.GetFullPath(Environment.GetEnvironmentVariable("RUNNER_TEMP")).TrimEnd('\\');if(!String.Equals(parent,expectedParent,StringComparison.OrdinalIgnoreCase)||!Path.GetFileName(normalized).StartsWith("uvd-r4-",StringComparison.Ordinal))return result;
        string bin=Path.Combine(normalized,"bin"),own=Path.Combine(normalized,"allowed"),exe=Path.Combine(bin,"worker.exe");
        if(!File.Exists(exe)||!Directory.Exists(own))return result;
        string profile="uvd-r4-"+Guid.NewGuid().ToString("N");IntPtr sid=IntPtr.Zero,attrs=IntPtr.Zero,cap=IntPtr.Zero,env=IntPtr.Zero,job=IntPtr.Zero;ProcessInfo pi=new ProcessInfo();bool created=false,initialized=false,verified=false;
        try{
            result["stage"]="create_profile";int hr=CreateAppContainerProfile(profile,profile,"Disposable suspended diagnosis",IntPtr.Zero,0,out sid);if(hr!=0||sid==IntPtr.Zero){Fail(result,hr==0?"logical":"hresult",unchecked((uint)hr));return result;}created=true;result["profile_deleted"]="inconclusive";
            string profileData=ProfileEnvironment(profile,sid,result);if(profileData==null)return result;string profileTemp=Path.Combine(profileData,"Temp");
            result["stage"]="grant_fixture_read";var id=new SecurityIdentifier(sid);
            var rootAcl=Directory.GetAccessControl(normalized);rootAcl.AddAccessRule(new FileSystemAccessRule(id,FileSystemRights.Traverse|FileSystemRights.ReadAttributes,AccessControlType.Allow));Directory.SetAccessControl(normalized,rootAcl);
            var binAcl=Directory.GetAccessControl(bin);binAcl.AddAccessRule(new FileSystemAccessRule(id,FileSystemRights.ReadAndExecute,InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit,PropagationFlags.None,AccessControlType.Allow));Directory.SetAccessControl(bin,binAcl);
            var ac=Directory.GetAccessControl(own);ac.AddAccessRule(new FileSystemAccessRule(id,FileSystemRights.Modify|FileSystemRights.ReadAndExecute,InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit,PropagationFlags.None,AccessControlType.Allow));Directory.SetAccessControl(own,ac);
            var fa=File.GetAccessControl(exe);fa.AddAccessRule(new FileSystemAccessRule(id,FileSystemRights.ReadAndExecute,AccessControlType.Allow));File.SetAccessControl(exe,fa);
            result["stage"]="attribute_list_size";IntPtr size=IntPtr.Zero;bool sized=InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref size);uint e=Last();if(sized||e!=122||size.ToInt64()<=0||size.ToInt64()>65536){Error(result,e==122?0:e);return result;}
            result["stage"]="initialize_attribute_list";attrs=Marshal.AllocHGlobal(size);if(!InitializeProcThreadAttributeList(attrs,1,0,ref size)){Error(result,Last());return result;}initialized=true;
            result["stage"]="update_security_capabilities";var sc=new Caps{sid=sid};cap=Marshal.AllocHGlobal(Marshal.SizeOf(sc));Marshal.StructureToPtr(sc,cap,false);if(!UpdateProcThreadAttribute(attrs,0,new IntPtr(0x00020009),cap,new IntPtr(Marshal.SizeOf(sc)),IntPtr.Zero,IntPtr.Zero)){Error(result,Last());return result;}
            result["stage"]="create_job";job=CreateJobObject(IntPtr.Zero,null);if(job==IntPtr.Zero){Error(result,Last());return result;}
            var limits=new JobExtended{basic=new JobBasic{flags=0x2000|0x8|0x100|0x200|0x2,processCount=1,perProcess=100000000},procMem=new UIntPtr(268435456),jobMem=new UIntPtr(536870912)};uint len=(uint)Marshal.SizeOf(limits),got;JobExtended actual;
            result["stage"]="set_job_limits";if(!SetInformationJobObject(job,9,ref limits,len)){Error(result,Last());return result;}
            result["stage"]="query_job_limits";if(!QueryInformationJobObject(job,9,out actual,len,out got)){Error(result,Last());return result;}
            result["stage"]="compare_job_flags";if(actual.basic.flags!=limits.basic.flags){Logical(result);return result;}
            result["stage"]="compare_job_process_count";if(actual.basic.processCount!=1){Logical(result);return result;}
            result["stage"]="compare_job_cpu";if(actual.basic.perProcess!=limits.basic.perProcess){Logical(result);return result;}
            result["stage"]="compare_job_process_memory";if(actual.procMem.ToUInt64()!=limits.procMem.ToUInt64()){Logical(result);return result;}
            result["stage"]="compare_job_memory";if(actual.jobMem.ToUInt64()!=limits.jobMem.ToUInt64()){Logical(result);return result;}
            env=Marshal.StringToHGlobalUni("LOCALAPPDATA="+profileData+"\0PATH=C:\\Windows\\System32\0SystemRoot=C:\\Windows\0TEMP="+profileTemp+"\0TMP="+profileTemp+"\0WINDIR=C:\\Windows\0\0");var startup=new StartupEx{startup=new Startup{cb=(uint)Marshal.SizeOf(typeof(StartupEx))},attrs=attrs};
            result["stage"]="create_process_suspended";if(!CreateProcess(exe,new StringBuilder("\""+exe+"\""),IntPtr.Zero,IntPtr.Zero,false,0x00080000|0x00000004|0x00000400|0x08000000,env,own,ref startup,out pi)){Error(result,Last());return result;}
            result["process_created"]=true;result["process_terminated"]="inconclusive";
            result["stage"]="assign_process_to_job";if(!AssignProcessToJobObject(job,pi.process)){Error(result,Last());return result;}
            result["stage"]="is_process_in_job";bool inJob;if(!IsProcessInJob(pi.process,job,out inJob)){Error(result,Last());return result;}if(!inJob){Logical(result);return result;}
            verified=VerifyToken(pi.process,sid,result);return result;
        }catch{if((string)result["code_kind"]=="none")Logical(result);return result;}
        finally{
            // Never resume; terminate only the exact own suspended process handle, then confirm cleanup.
            bool closed=true,ended=pi.process==IntPtr.Zero;
            if(job!=IntPtr.Zero){closed=CloseHandle(job);job=IntPtr.Zero;}
            if(pi.process!=IntPtr.Zero){ended=WaitForSingleObject(pi.process,1000)==0;if(!ended){TerminateProcess(pi.process,128);ended=WaitForSingleObject(pi.process,5000)==0;}result["process_terminated"]=ended?"confirmed":"inconclusive";CloseHandle(pi.process);}
            if(pi.thread!=IntPtr.Zero)CloseHandle(pi.thread);
            if(initialized)DeleteProcThreadAttributeList(attrs);if(attrs!=IntPtr.Zero)Marshal.FreeHGlobal(attrs);if(cap!=IntPtr.Zero)Marshal.FreeHGlobal(cap);if(env!=IntPtr.Zero)Marshal.FreeHGlobal(env);
            if(created&&ended&&closed)result["profile_deleted"]=DeleteAppContainerProfile(profile)==0?"confirmed":"inconclusive";
            if(sid!=IntPtr.Zero)FreeSid(sid);
            if(verified&&(!ended||!closed||(string)result["profile_deleted"]!="confirmed")){result["stage"]="cleanup";Logical(result);}
        }
    }
}
