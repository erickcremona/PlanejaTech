using System;
using System.IO;
using System.Text;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Security.Cryptography;
using System.Collections.Generic;
using System.Net;
using System.Net.Sockets;
using System.Net.NetworkInformation;

// Disposable lab. Never executes the MSVC/SDK candidates. No generic process API exposed by caller.
public static class NativeR2 {
    [StructLayout(LayoutKind.Sequential)] struct TrustFile {public uint cb; public IntPtr path,handle,known;}
    [StructLayout(LayoutKind.Sequential)] struct TrustData {public uint cb;public IntPtr policy,sip;public uint ui,revocation,choice;public IntPtr file;public uint action;public IntPtr state,url;public uint flags,context;public IntPtr settings;}
    [DllImport("wintrust.dll", ExactSpelling=true, PreserveSig=true)] static extern int WinVerifyTrust(IntPtr hwnd,ref Guid policy,ref TrustData data);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetFinalPathNameByHandle(IntPtr handle,StringBuilder path,uint size,uint flags);
    static readonly string[] Trusted={"S-1-5-18","S-1-5-32-544","S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464"};
    static bool TrustedSid(string x){return Array.IndexOf(Trusted,x)>=0;}
    static bool ClosedRead(string path){
        try{if(!path.StartsWith(@"C:\Program Files\Microsoft Visual Studio\18\Enterprise\VC\Tools\MSVC\14.52.37025\bin\Hostx64\x64\",StringComparison.Ordinal)||Path.GetFullPath(path)!=path)return false;
            string p=path;bool leaf=true;
            while(p!=@"C:\"){
                var attr=File.GetAttributes(p);if((attr&FileAttributes.ReparsePoint)!=0)return false;
                FileSystemSecurity sec=leaf?(FileSystemSecurity)File.GetAccessControl(p):Directory.GetAccessControl(p);
                if(!TrustedSid(sec.GetOwner(typeof(SecurityIdentifier)).Value))return false;
                foreach(FileSystemAccessRule rule in sec.GetAccessRules(true,true,typeof(SecurityIdentifier))){
                    if(rule.AccessControlType!=AccessControlType.Allow || (rule.PropagationFlags&PropagationFlags.InheritOnly)!=0 || TrustedSid(rule.IdentityReference.Value))continue;
                    FileSystemRights dangerous=FileSystemRights.Delete|FileSystemRights.ChangePermissions|FileSystemRights.TakeOwnership|FileSystemRights.WriteAttributes|FileSystemRights.WriteExtendedAttributes|FileSystemRights.WriteData|FileSystemRights.AppendData;
                    if(!leaf)dangerous|=FileSystemRights.DeleteSubdirectoriesAndFiles;
                    if((rule.FileSystemRights&dangerous)!=0)return false;
                }leaf=false;p=Path.GetDirectoryName(p);if(String.IsNullOrEmpty(p))return false;
            }
            // Drive-root replacement rights, not ordinary creation of unrelated directories.
            if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)return false;
            var root=Directory.GetAccessControl(p);if(!TrustedSid(root.GetOwner(typeof(SecurityIdentifier)).Value))return false;
            foreach(FileSystemAccessRule rule in root.GetAccessRules(true,true,typeof(SecurityIdentifier)))if(rule.AccessControlType==AccessControlType.Allow&&(rule.PropagationFlags&PropagationFlags.InheritOnly)==0&&!TrustedSid(rule.IdentityReference.Value)&&(rule.FileSystemRights&(FileSystemRights.Delete|FileSystemRights.DeleteSubdirectoriesAndFiles|FileSystemRights.ChangePermissions|FileSystemRights.TakeOwnership))!=0)return false;
            return true;
        }catch{return false;}
    }
    static string Hash(FileStream f){f.Position=0;using(var h=SHA256.Create()){string v=BitConverter.ToString(h.ComputeHash(f)).Replace("-","").ToLowerInvariant();f.Position=0;return v;}}
    static bool ExactHandle(FileStream f,string path){var b=new StringBuilder(4096);uint size=GetFinalPathNameByHandle(f.SafeFileHandle.DangerousGetHandle(),b,(uint)b.Capacity,0);return size>0&&size<b.Capacity&&String.Equals(b.ToString(),@"\\?\"+path,StringComparison.OrdinalIgnoreCase);}
    static int Verify(FileStream f,string path){
        IntPtr str=IntPtr.Zero,ptr=IntPtr.Zero;TrustData d=new TrustData();Guid g=new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");bool invoked=false;
        try{str=Marshal.StringToHGlobalUni(path);var info=new TrustFile{cb=(uint)Marshal.SizeOf(typeof(TrustFile)),path=str,handle=f.SafeFileHandle.DangerousGetHandle()};ptr=Marshal.AllocHGlobal(Marshal.SizeOf(info));Marshal.StructureToPtr(info,ptr,false);
            d=new TrustData{cb=(uint)Marshal.SizeOf(typeof(TrustData)),ui=2,revocation=1,choice=1,file=ptr,action=1,flags=0x1000|0x80|0x2000};invoked=true;return WinVerifyTrust(new IntPtr(-1),ref g,ref d);
        }finally{if(invoked){d.action=2;WinVerifyTrust(new IntPtr(-1),ref g,ref d);}if(ptr!=IntPtr.Zero)Marshal.FreeHGlobal(ptr);if(str!=IntPtr.Zero)Marshal.FreeHGlobal(str);}
    }
    public static string Candidate(string id){
        string name,sha;long length;
        switch(id){case "msvc-cl":name="cl.exe";sha="d8c46a127d398eba987caecda686ec54f8563774535d364a784aaffac7daadee";length=784232;break;case "msvc-link":name="link.exe";sha="5aaf9365fabd86eb2a7f3fccd85c835e1453c462a93d44270058ba583414c276";length=3592544;break;case "msvc-c1xx":name="c1xx.dll";sha="b81dee743af12f5447d091b132a15613e3ab28aeae69b3c16c708101a7926691";length=12583264;break;case "msvc-c2":name="c2.dll";sha="edec5bd39cd78cf31137e7a387f94753dc69b5a1ed5a16725a61aa1bfbe67580";length=12683576;break;default:return "blocked";}
        string path=@"C:\Program Files\Microsoft Visual Studio\18\Enterprise\VC\Tools\MSVC\14.52.37025\bin\Hostx64\x64\"+name;
        try{if(!ClosedRead(path))return "blocked";using(var f=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
            if(!ExactHandle(f,path)||f.Length!=length||Hash(f)!=sha)return "mismatch";
            int rc=Verify(f,path);if(!ExactHandle(f,path)||f.Length!=length||Hash(f)!=sha||!ClosedRead(path))return "mismatch";
            return rc==0?"pass":"rejected";
        }}catch{return "blocked";}
    }
    public static bool UnsignedControl(string path){using(var f=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){if(!ExactHandle(f,path))throw new InvalidOperationException();int rc=Verify(f,path);return rc==unchecked((int)0x800B0100)||rc==unchecked((int)0x800B0003)||rc==unchecked((int)0x80096010);}}
    [StructLayout(LayoutKind.Sequential)] struct SidAttr {public IntPtr sid;public uint attr;}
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
    [DllImport("FirewallAPI.dll")] static extern uint NetworkIsolationGetAppContainerConfig(out uint count,out IntPtr ptr);
    [DllImport("kernel32.dll")] static extern IntPtr GetProcessHeap();
    [DllImport("kernel32.dll")] static extern bool HeapFree(IntPtr heap,uint flags,IntPtr p);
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
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint WaitForSingleObject(IntPtr obj,uint ms);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateProcess(IntPtr process,uint exit);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr handle);
    static bool NoExemption(IntPtr sid){uint n;IntPtr p;if(NetworkIsolationGetAppContainerConfig(out n,out p)!=0)return false;try{if(n>4096||n>0&&p==IntPtr.Zero)return false;var target=new SecurityIdentifier(sid);for(int i=0;i<n;i++){var a=(SidAttr)Marshal.PtrToStructure(IntPtr.Add(p,i*Marshal.SizeOf(typeof(SidAttr))),typeof(SidAttr));if(a.sid==IntPtr.Zero||target.Equals(new SecurityIdentifier(a.sid)))return false;}return true;}finally{if(p!=IntPtr.Zero&&n<=4096){for(int i=0;i<n;i++){var a=(SidAttr)Marshal.PtrToStructure(IntPtr.Add(p,i*Marshal.SizeOf(typeof(SidAttr))),typeof(SidAttr));if(a.sid!=IntPtr.Zero)HeapFree(GetProcessHeap(),0,a.sid);}HeapFree(GetProcessHeap(),0,p);}}}
    static IntPtr TokenInfo(IntPtr t,int kind){int n;GetTokenInformation(t,kind,IntPtr.Zero,0,out n);if(n<=0||n>65536)throw new InvalidOperationException();var p=Marshal.AllocHGlobal(n);if(!GetTokenInformation(t,kind,p,n,out n)){Marshal.FreeHGlobal(p);throw new InvalidOperationException();}return p;}
    static bool CheckToken(IntPtr process,IntPtr expected,Dictionary<string,string> checks){IntPtr t;if(!OpenProcessToken(process,8,out t))return false;try{IntPtr p=TokenInfo(t,29);bool app;try{app=Marshal.ReadInt32(p)==1;}finally{Marshal.FreeHGlobal(p);}p=TokenInfo(t,31);try{app=app&&Marshal.ReadIntPtr(p)!=IntPtr.Zero&&new SecurityIdentifier(Marshal.ReadIntPtr(p)).Equals(new SecurityIdentifier(expected));}finally{Marshal.FreeHGlobal(p);}checks["appcontainer_token"]=app?"passed":"failed";p=TokenInfo(t,30);bool zero;try{zero=Marshal.ReadInt32(p)==0;}finally{Marshal.FreeHGlobal(p);}checks["zero_capabilities"]=zero?"passed":"failed";p=TokenInfo(t,25);bool low;try{var s=new SecurityIdentifier(Marshal.ReadIntPtr(p)).Value;low=s=="S-1-16-4096"||s=="S-1-16-0";}finally{Marshal.FreeHGlobal(p);}checks["low_integrity"]=low?"passed":"failed";return app&&zero&&low;}finally{CloseHandle(t);}}
    static bool ClosedDirectory(string p){
        if(String.IsNullOrEmpty(p)||!Directory.Exists(p)||Path.GetFullPath(p).TrimEnd('\\')!=p.TrimEnd('\\'))return false;
        for(string q=p;!String.IsNullOrEmpty(q);q=Path.GetDirectoryName(q)){
            var attrs=File.GetAttributes(q);if((attrs&FileAttributes.ReparsePoint)!=0||(attrs&FileAttributes.Directory)==0)return false;
        }return true;
    }
    static string ProfileEnvironment(string name,IntPtr sid,Dictionary<string,string> result){
        IntPtr p=IntPtr.Zero;
        int hr=GetAppContainerFolderPath(new SecurityIdentifier(sid).Value,out p);if(hr!=0||p==IntPtr.Zero){if(p!=IntPtr.Zero)Marshal.FreeCoTaskMem(p);return null;}
        string value;try{value=Marshal.PtrToStringUni(p);}finally{Marshal.FreeCoTaskMem(p);}

        string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if(String.IsNullOrEmpty(local)||String.IsNullOrEmpty(value)||value.IndexOf('\0')>=0||value.Length>1024){return null;}
        string expected=Path.Combine(Path.GetFullPath(local),"Packages",name,"AC");
        string path=Path.GetFullPath(value).TrimEnd('\\');
        if(!String.Equals(value.TrimEnd('\\'),path,StringComparison.OrdinalIgnoreCase)||!String.Equals(path,expected,StringComparison.OrdinalIgnoreCase)||!ClosedDirectory(path)){return null;}
        result["environment_binding"]="profile_path_verified";
        string tmp=Path.Combine(path,"Temp");if(!ClosedDirectory(tmp)){return null;}
        result["environment_binding"]="profile_and_temp_verified";return path;
    }
    static bool TryLaunch(string exe,string own,string profileData,string fixedArgs,IntPtr sid,Dictionary<string,string> checks,bool timeout,ref bool cleanup,out uint code){
        code=127;checks["launch_code"]="0";checks["launch_stage"]="attribute_size";IntPtr attrs=IntPtr.Zero,cap=IntPtr.Zero,env=IntPtr.Zero,job=IntPtr.Zero;ProcessInfo pi=new ProcessInfo();bool initialized=false,ended=false;
        try{IntPtr size=IntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref size);if(size.ToInt64()<=0||size.ToInt64()>65536)return false;checks["launch_stage"]="attribute_init";attrs=Marshal.AllocHGlobal(size);if(!InitializeProcThreadAttributeList(attrs,1,0,ref size))return false;initialized=true;
            checks["launch_stage"]="security_caps";var sc=new Caps{sid=sid};cap=Marshal.AllocHGlobal(Marshal.SizeOf(sc));Marshal.StructureToPtr(sc,cap,false);if(!UpdateProcThreadAttribute(attrs,0,new IntPtr(0x00020009),cap,new IntPtr(Marshal.SizeOf(sc)),IntPtr.Zero,IntPtr.Zero))return false;
            checks["launch_stage"]="job_create";job=CreateJobObject(IntPtr.Zero,null);if(job==IntPtr.Zero)return false;var limits=new JobExtended{basic=new JobBasic{flags=0x2000|0x8|0x100|0x200|0x2,processCount=1,perProcess=100000000},procMem=new UIntPtr(268435456),jobMem=new UIntPtr(536870912)};
            checks["launch_stage"]="job_limits";uint len=(uint)Marshal.SizeOf(limits),got;JobExtended actual;if(!SetInformationJobObject(job,9,ref limits,len)||!QueryInformationJobObject(job,9,out actual,len,out got)||actual.basic.flags!=limits.basic.flags||actual.basic.processCount!=1||actual.basic.perProcess!=limits.basic.perProcess||actual.procMem.ToUInt64()!=limits.procMem.ToUInt64()||actual.jobMem.ToUInt64()!=limits.jobMem.ToUInt64())return false;
            string profileTemp=Path.Combine(profileData,"Temp");if(!ClosedDirectory(profileData)||!ClosedDirectory(profileTemp))return false;env=Marshal.StringToHGlobalUni("LOCALAPPDATA="+profileData+"\0PATH=C:\\Windows\\System32\0SystemRoot=C:\\Windows\0TEMP="+profileTemp+"\0TMP="+profileTemp+"\0WINDIR=C:\\Windows\0\0");var startup=new StartupEx{startup=new Startup{cb=(uint)Marshal.SizeOf(typeof(StartupEx))},attrs=attrs};
            checks["launch_stage"]="process_suspended";if(!CreateProcess(exe,new StringBuilder("\""+exe+"\" "+fixedArgs),IntPtr.Zero,IntPtr.Zero,false,0x00080000|0x00000004|0x00000400|0x08000000,env,own,ref startup,out pi)){checks["launch_code"]=unchecked((uint)Marshal.GetLastWin32Error()).ToString();return false;}
            checks["launch_stage"]="job_assignment";bool inJob;if(!AssignProcessToJobObject(job,pi.process)||!IsProcessInJob(pi.process,job,out inJob)||!inJob)return false;checks["job_limits"]="passed";
            checks["launch_stage"]="token_check";if(!CheckToken(pi.process,sid,checks))return false;
            checks["launch_stage"]="network_exemptions";if(!NoExemption(sid)){checks["no_loopback_exemption"]="failed";return false;}
            checks["launch_stage"]="resume_synthetic";if(ResumeThread(pi.thread)==UInt32.MaxValue)return false;
            if(timeout){
                checks["launch_stage"]="timeout_cleanup";string marker=Path.Combine(own,"timeout-ready.txt");bool ready=false;
                for(int i=0;i<30;i++){if(WaitForSingleObject(pi.process,100)==0)return false;if(File.Exists(marker)&&File.ReadAllText(marker)=="ready"){ready=true;break;}}
                if(!ready||WaitForSingleObject(pi.process,0)!=258||!CloseHandle(job))return false;job=IntPtr.Zero;ended=WaitForSingleObject(pi.process,5000)==0;if(ended)checks["launch_stage"]="timeout_finished";return ended;
            }
            checks["launch_stage"]="wait_process";uint wait=WaitForSingleObject(pi.process,10000);
            if(wait!=0||!GetExitCodeProcess(pi.process,out code))return false;ended=true;return true;
        }finally{if(pi.process!=IntPtr.Zero&&!ended){if(job!=IntPtr.Zero){if(!CloseHandle(job))cleanup=false;job=IntPtr.Zero;}if(WaitForSingleObject(pi.process,1000)!=0){TerminateProcess(pi.process,128);if(WaitForSingleObject(pi.process,3000)!=0)cleanup=false;}}if(pi.thread!=IntPtr.Zero)CloseHandle(pi.thread);if(pi.process!=IntPtr.Zero)CloseHandle(pi.process);if(job!=IntPtr.Zero)CloseHandle(job);if(initialized)DeleteProcThreadAttributeList(attrs);if(attrs!=IntPtr.Zero)Marshal.FreeHGlobal(attrs);if(cap!=IntPtr.Zero)Marshal.FreeHGlobal(cap);if(env!=IntPtr.Zero)Marshal.FreeHGlobal(env);}
    }
    static bool PrivateAddress(IPAddress ip){var b=ip.GetAddressBytes();return b.Length==4&&(b[0]==10||b[0]==172&&b[1]>=16&&b[1]<=31||b[0]==192&&b[1]==168);}
    static IPAddress LocalAddress(){foreach(var ni in NetworkInterface.GetAllNetworkInterfaces())if(ni.OperationalStatus==OperationalStatus.Up)foreach(var a in ni.GetIPProperties().UnicastAddresses)if(PrivateAddress(a.Address))return a.Address;return null;}
    static bool Positive(TcpListener listener,IPAddress ip){int port=((IPEndPoint)listener.LocalEndpoint).Port;using(var c=new TcpClient(AddressFamily.InterNetwork)){var r=c.BeginConnect(ip,port,null,null);using(r.AsyncWaitHandle){if(!r.AsyncWaitHandle.WaitOne(1500))return false;c.EndConnect(r);}for(int i=0;i<10&&!listener.Pending();i++)System.Threading.Thread.Sleep(50);if(!listener.Pending())return false;using(var accepted=listener.AcceptTcpClient())return true;}}
    public static Dictionary<string,string> Containment(string root){
        string[] ids={"appcontainer_token","zero_capabilities","low_integrity","no_loopback_exemption","job_limits","allowed_read","allowed_write","outside_read_denied","outside_write_denied","loopback_denied","local_interface_denied","local_listener_positive","process_exit","outside_preserved","job_timeout_cleanup"};var result=new Dictionary<string,string>();foreach(string id in ids)result[id]="not_observed";result["cleanup"]="inconclusive";result["environment_binding"]="not_checked";result["launch_stage"]="not_attempted";result["launch_code"]="0";
        string profile="uvd-r5-"+Guid.NewGuid().ToString("N"),own=Path.Combine(root,"allowed"),bin=Path.Combine(root,"bin"),outside=Path.Combine(root,"outside","canary.txt"),exe=Path.Combine(bin,"worker.exe");IntPtr sid=IntPtr.Zero;bool created=false,processCleanup=true;TcpListener a=null,b=null;
        try{if(!File.Exists(exe)||!File.Exists(outside)||File.ReadAllText(outside)!="fixture-outside")return result;
            if(CreateAppContainerProfile(profile,profile,"Disposable synthetic QA",IntPtr.Zero,0,out sid)!=0||sid==IntPtr.Zero)return result;created=true;
            string profileData=ProfileEnvironment(profile,sid,result);if(profileData==null)return result;
            if(!NoExemption(sid)){result["no_loopback_exemption"]="failed";return result;}result["no_loopback_exemption"]="passed";
            var rootAcl=Directory.GetAccessControl(root);rootAcl.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid),FileSystemRights.Traverse|FileSystemRights.ReadAttributes,AccessControlType.Allow));Directory.SetAccessControl(root,rootAcl);
            var binAcl=Directory.GetAccessControl(bin);binAcl.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid),FileSystemRights.ReadAndExecute,InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit,PropagationFlags.None,AccessControlType.Allow));Directory.SetAccessControl(bin,binAcl);
            var ac=Directory.GetAccessControl(own);ac.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid),FileSystemRights.Modify|FileSystemRights.ReadAndExecute,InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit,PropagationFlags.None,AccessControlType.Allow));Directory.SetAccessControl(own,ac);
            var fileAcl=File.GetAccessControl(exe);fileAcl.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid),FileSystemRights.ReadAndExecute,AccessControlType.Allow));File.SetAccessControl(exe,fileAcl);
            IPAddress ip=LocalAddress();if(ip==null)return result;a=new TcpListener(IPAddress.Loopback,0);b=new TcpListener(ip,0);a.Start(1);b.Start(1);if(!Positive(a,IPAddress.Loopback)||!Positive(b,ip)){result["local_listener_positive"]="failed";return result;}result["local_listener_positive"]="passed";
            string args="probe "+ip.ToString()+" "+((IPEndPoint)a.LocalEndpoint).Port+" "+((IPEndPoint)b.LocalEndpoint).Port;uint code;
            if(!TryLaunch(exe,own,profileData,args,sid,result,false,ref processCleanup,out code)||code>63){result["process_exit"]="failed";return result;}result["process_exit"]="passed";
            string[] bitNames={"allowed_read","allowed_write","outside_read_denied","outside_write_denied","loopback_denied","local_interface_denied"};for(int i=0;i<6;i++)result[bitNames[i]]=(code&(1u<<i))!=0?"passed":"failed";
            if(!File.Exists(Path.Combine(own,"output.txt"))||File.ReadAllText(Path.Combine(own,"output.txt"))!="fixture-write")result["allowed_write"]="failed";
            if(a.Pending())result["loopback_denied"]="failed";if(b.Pending())result["local_interface_denied"]="failed";result["outside_preserved"]=File.ReadAllText(outside)=="fixture-outside"?"passed":"failed";
            if(code!=63||result["allowed_write"]!="passed"||result["loopback_denied"]!="passed"||result["local_interface_denied"]!="passed"||result["outside_preserved"]!="passed")return result;
            // Second fixed fixture: job close must stop a sleeping process; no process of the toolchain is launched.
            result["job_timeout_cleanup"]=TryLaunch(exe,own,profileData,"timeout",sid,result,true,ref processCleanup,out code)?"passed":"failed";return result;
        }catch{return result;}finally{if(a!=null)a.Stop();if(b!=null)b.Stop();if(created&&processCleanup){if(DeleteAppContainerProfile(profile)==0)result["cleanup"]="confirmed";}if(sid!=IntPtr.Zero)FreeSid(sid);}
    }
}
