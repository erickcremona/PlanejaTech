using System;
using System.IO;
using System.Text;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Diagnostics.Eventing.Reader;
using System.Globalization;
using System.Xml;
using System.Collections.Generic;
using System.Net;
using System.Net.Sockets;
using System.Net.NetworkInformation;

// Disposable lab. Never executes the MSVC/SDK candidates. No generic process API exposed by caller.
public static class NativeR7 {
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
    static bool TryLaunch(string exe,string own,string profileData,string fixedArgs,IntPtr sid,Dictionary<string,string> checks,bool timeout,ref bool cleanup,out uint code,out uint pid,out string image){
        image=null;pid=0;code=127;checks["launch_code"]="0";checks["launch_stage"]="attribute_size";IntPtr attrs=IntPtr.Zero,cap=IntPtr.Zero,env=IntPtr.Zero,job=IntPtr.Zero;ProcessInfo pi=new ProcessInfo();bool initialized=false,ended=false;
        try{IntPtr size=IntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref size);if(size.ToInt64()<=0||size.ToInt64()>65536)return false;checks["launch_stage"]="attribute_init";attrs=Marshal.AllocHGlobal(size);if(!InitializeProcThreadAttributeList(attrs,1,0,ref size))return false;initialized=true;
            checks["launch_stage"]="security_caps";var sc=new Caps{sid=sid};cap=Marshal.AllocHGlobal(Marshal.SizeOf(sc));Marshal.StructureToPtr(sc,cap,false);if(!UpdateProcThreadAttribute(attrs,0,new IntPtr(0x00020009),cap,new IntPtr(Marshal.SizeOf(sc)),IntPtr.Zero,IntPtr.Zero))return false;
            checks["launch_stage"]="job_create";job=CreateJobObject(IntPtr.Zero,null);if(job==IntPtr.Zero)return false;var limits=new JobExtended{basic=new JobBasic{flags=0x2000|0x8|0x100|0x200|0x2,processCount=1,perProcess=100000000},procMem=new UIntPtr(268435456),jobMem=new UIntPtr(536870912)};
            checks["launch_stage"]="job_limits";uint len=(uint)Marshal.SizeOf(limits),got;JobExtended actual;if(!SetInformationJobObject(job,9,ref limits,len)||!QueryInformationJobObject(job,9,out actual,len,out got)||actual.basic.flags!=limits.basic.flags||actual.basic.processCount!=1||actual.basic.perProcess!=limits.basic.perProcess||actual.procMem.ToUInt64()!=limits.procMem.ToUInt64()||actual.jobMem.ToUInt64()!=limits.jobMem.ToUInt64())return false;
            string profileTemp=Path.Combine(profileData,"Temp");if(!ClosedDirectory(profileData)||!ClosedDirectory(profileTemp))return false;env=Marshal.StringToHGlobalUni("LOCALAPPDATA="+profileData+"\0PATH=C:\\Windows\\System32\0SystemRoot=C:\\Windows\0TEMP="+profileTemp+"\0TMP="+profileTemp+"\0WINDIR=C:\\Windows\0\0");var startup=new StartupEx{startup=new Startup{cb=(uint)Marshal.SizeOf(typeof(StartupEx))},attrs=attrs};
            checks["launch_stage"]="process_suspended";if(!CreateProcess(exe,new StringBuilder("\""+exe+"\" "+fixedArgs),IntPtr.Zero,IntPtr.Zero,false,0x00080000|0x00000004|0x00000400|0x08000000,env,own,ref startup,out pi)){checks["launch_code"]=unchecked((uint)Marshal.GetLastWin32Error()).ToString();return false;}
            pid=pi.pid;checks["launch_stage"]="job_assignment";bool inJob;if(!AssignProcessToJobObject(job,pi.process)||!IsProcessInJob(pi.process,job,out inJob)||!inJob)return false;checks["job_limits"]="passed";
            checks["launch_stage"]="token_check";if(!CheckToken(pi.process,sid,checks))return false;
            checks["launch_stage"]="network_exemptions";if(!NoExemption(sid)){checks["no_loopback_exemption"]="failed";return false;}
            checks["no_loopback_exemption"]="passed";image=NativeImage(pi.process,exe);if(image==null)return false;checks["launch_stage"]="resume_synthetic";if(ResumeThread(pi.thread)==UInt32.MaxValue)return false;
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
    static bool Positive(TcpListener listener,IPAddress ip){int port=((IPEndPoint)listener.LocalEndpoint).Port;using(var c=new TcpClient(AddressFamily.InterNetwork)){var r=c.BeginConnect(ip,port,null,null);using(r.AsyncWaitHandle){if(!r.AsyncWaitHandle.WaitOne(1500))return false;c.EndConnect(r);}for(int i=0;i<10&&!listener.Pending();i++)System.Threading.Thread.Sleep(50);if(!listener.Pending())return false;using(var accepted=listener.AcceptTcpClient())return accepted.Client.RemoteEndPoint.Equals(c.Client.LocalEndPoint)&&!listener.Pending();}}
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool QueryFullProcessImageName(IntPtr p,uint flags,StringBuilder text,ref uint size);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern uint QueryDosDevice(string name,StringBuilder target,int count);
    [DllImport("fwpuclnt.dll",CharSet=CharSet.Unicode,ExactSpelling=true)] static extern uint FwpmEngineOpen0(string server,uint authn,IntPtr identity,IntPtr session,out IntPtr engine);
    [DllImport("fwpuclnt.dll",ExactSpelling=true)] static extern uint FwpmEngineClose0(IntPtr engine);
    [DllImport("fwpuclnt.dll",ExactSpelling=true)] static extern uint FwpmLayerGetById0(IntPtr engine,ushort id,out IntPtr layer);
    [DllImport("fwpuclnt.dll",ExactSpelling=true)] static extern void FwpmFreeMemory0(ref IntPtr memory);
    static string NativeImage(IntPtr process,string exe){
        var b=new StringBuilder(4096);uint size=(uint)b.Capacity;if(!QueryFullProcessImageName(process,1,b,ref size)||size==0||size>=b.Capacity)return null;
        if(exe.Length<4||exe[1]!=':'||exe[2]!='\\')return null;
        var dev=new StringBuilder(4096);if(QueryDosDevice(exe.Substring(0,2),dev,dev.Capacity)==0)return null;
        string expected=dev.ToString().Split('\0')[0]+exe.Substring(2);
        return String.Equals(expected,b.ToString(),StringComparison.OrdinalIgnoreCase)?b.ToString():null;
    }
    static long Cursor(){
        try{var i=EventLogSession.GlobalSession.GetLogInformation("Security",PathType.LogName);
            if(!i.OldestRecordNumber.HasValue||!i.RecordCount.HasValue||i.RecordCount.Value<1)return -1;
            return checked(i.OldestRecordNumber.Value+i.RecordCount.Value-1);
        }catch{return -1;}
    }
    static bool ConnectLayer(ushort id){
        IntPtr engine=IntPtr.Zero,layer=IntPtr.Zero;
        try{if(FwpmEngineOpen0(null,10,IntPtr.Zero,IntPtr.Zero,out engine)!=0||engine==IntPtr.Zero)return false;
            if(FwpmLayerGetById0(engine,id,out layer)!=0||layer==IntPtr.Zero)return false;
            // FWPM_LAYER0 first field is layerKey. Read only that field of the exact returned object.
            return (Guid)Marshal.PtrToStructure(layer,typeof(Guid))==new Guid("c38d57d1-05a7-4c33-904f-7fbceee60e82");
        }catch{return false;}finally{if(layer!=IntPtr.Zero)FwpmFreeMemory0(ref layer);if(engine!=IntPtr.Zero)FwpmEngineClose0(engine);}
    }
    static string Field(XmlDocument doc,string name){var n=doc.SelectSingleNode("//*[local-name()='EventData']/*[local-name()='Data' and @Name='"+name+"']");return n==null?"":n.InnerText.Trim();}
    static string EventEvidence(uint pid,IPAddress ip,int port,DateTime start,DateTime end,long cursor,string image){
        if(pid==0||cursor<0||String.IsNullOrEmpty(image))return "not_checked";
        try{
            string p=pid.ToString(CultureInfo.InvariantCulture),h="0x"+pid.ToString("x",CultureInfo.InvariantCulture);
            string st=start.ToString("yyyy-MM-ddTHH:mm:ss.fffffffZ",CultureInfo.InvariantCulture),en=end.AddSeconds(4).ToString("yyyy-MM-ddTHH:mm:ss.fffffffZ",CultureInfo.InvariantCulture);
            string xpath="*[System[Provider[@Name='Microsoft-Windows-Security-Auditing'] and (EventID=5157) and (EventRecordID>"+cursor.ToString(CultureInfo.InvariantCulture)+") and TimeCreated[@SystemTime>='"+st+"' and @SystemTime<='"+en+"']]] and *[EventData[(Data[@Name='ProcessID']='"+p+"' or Data[@Name='ProcessID']='"+h+"') and Data[@Name='DestPort']='"+port.ToString(CultureInfo.InvariantCulture)+"' and Data[@Name='DestAddress']='"+ip.ToString()+"' and Data[@Name='Protocol']='6' and Data[@Name='Direction']='%%14593']]";
            // Publication lag: wait one bounded interval before querying the closed exact window.
            System.Threading.Thread.Sleep(4000);
            var q=new EventLogQuery("Security",PathType.LogName,xpath);q.ReverseDirection=true;string result="not_found";
            using(var reader=new EventLogReader(q)){
                for(int n=0;n<8;n++){using(var ev=reader.ReadEvent(TimeSpan.FromMilliseconds(400))){
                    if(ev==null)break;var doc=new XmlDocument();doc.XmlResolver=null;doc.LoadXml(ev.ToXml());
                    if(!String.Equals(Field(doc,"Application"),image,StringComparison.OrdinalIgnoreCase)){result="identity_mismatch";continue;}
                    ushort layer;ulong filter;
                    if(!UInt16.TryParse(Field(doc,"LayerRTID"),out layer)||!UInt64.TryParse(Field(doc,"FilterRTID"),out filter)||filter==0||!ConnectLayer(layer)){result="layer_unverified";continue;}
                    string v=Field(doc,"FilterOrigin");
                    if(String.Equals(v,"AppContainer Loopback",StringComparison.OrdinalIgnoreCase))return "appcontainer_loopback";
                    if(String.Equals(v,"UWP Default",StringComparison.OrdinalIgnoreCase))return "uwp_default";
                    result="matched_block";
                }}
            }
            return result;
        }catch{return "unavailable";}
    }

    static void InitializeRoute(Dictionary<string,string> r,string prefix){
        foreach(string k in new[]{"before","after","listener","process","socket"})r[prefix+k]="not_observed";
        r[prefix+"code"]="0";r[prefix+"event"]="not_checked";r[prefix+"decision"]="inconclusive";
    }
    static string Decision(Dictionary<string,string> r,string p){
        if(r[p+"listener"]=="connection"||r[p+"socket"]=="connected")return "connection_observed";
        if(r[p+"before"]=="passed"&&r[p+"after"]=="passed"&&r[p+"listener"]=="none"&&r[p+"process"]=="passed"&&(r[p+"socket"]=="timed_out"||r[p+"socket"]=="access_denied"||r[p+"socket"]=="socket_error")&&r[p+"event"]==(p=="loopback_"?"appcontainer_loopback":"uwp_default"))return "denied";
        return "inconclusive";
    }
    static bool Route(string prefix,IPAddress ip,string exe,string own,string profileData,IntPtr sid,Dictionary<string,string> r,ref bool processCleanup){
        TcpListener l=null;
        try{
            l=new TcpListener(ip,0);l.Start(1);
            int port=((IPEndPoint)l.LocalEndpoint).Port;
            if(port<1024||!Positive(l,ip)){r[prefix+"before"]="failed";return false;}
            r[prefix+"before"]="passed";if(l.Pending()){r[prefix+"listener"]="connection";return false;}
            uint code,pid;string image;long cursor=Cursor();if(cursor<0)return false;DateTime start=DateTime.UtcNow;
            bool ran=TryLaunch(exe,own,profileData,"probe "+ip.ToString()+" "+port.ToString(CultureInfo.InvariantCulture),sid,r,false,ref processCleanup,out code,out pid,out image);
            DateTime end=DateTime.UtcNow;
            r[prefix+"process"]=ran?"passed":"failed";
            if(ran){
                if(code==65)r[prefix+"socket"]="connected";
                else if(code==66)r[prefix+"socket"]="timed_out";
                else if(code==67)r[prefix+"socket"]="unexpected_error";
                else if(code>65536&&code<=131071){uint n=code-65536;r[prefix+"code"]=n.ToString(CultureInfo.InvariantCulture);r[prefix+"socket"]=n==10013?"access_denied":"socket_error";}
                else r[prefix+"process"]="failed";
            }
            // Observe any accepted connection before another host positive can create one.
            if(processCleanup){for(int i=0;i<5&&!l.Pending();i++)System.Threading.Thread.Sleep(50);
                if(l.Pending()){r[prefix+"listener"]="connection";using(var a=l.AcceptTcpClient()){}}
                else r[prefix+"listener"]="none";
                if(!l.Pending())r[prefix+"after"]=Positive(l,ip)?"passed":"failed";
                else r[prefix+"after"]="failed";
            }
            if(pid!=0&&image!=null)r[prefix+"event"]=EventEvidence(pid,ip,port,start,end,cursor,image);
            return processCleanup&&Decision(r,prefix)!="connection_observed";
        }catch{return false;}
        finally{if(l!=null)l.Stop();r[prefix+"decision"]=Decision(r,prefix);}
    }
    public static Dictionary<string,string> Containment(string root){
        var r=new Dictionary<string,string>();foreach(string k in new[]{"appcontainer_token","zero_capabilities","low_integrity","no_loopback_exemption","job_limits"})r[k]="not_observed";
        r["cleanup"]="inconclusive";r["environment_binding"]="not_checked";r["launch_stage"]="not_attempted";r["launch_code"]="0";r["timeout"]="not_observed";
        InitializeRoute(r,"loopback_");InitializeRoute(r,"local_interface_");
        string profile="uvd-r7-"+Guid.NewGuid().ToString("N"),own=Path.Combine(root,"allowed"),bin=Path.Combine(root,"bin"),exe=Path.Combine(bin,"worker.exe");IntPtr sid=IntPtr.Zero;bool created=false,processCleanup=true;
        try{
            if(!File.Exists(exe)||CreateAppContainerProfile(profile,profile,"Disposable synthetic network QA",IntPtr.Zero,0,out sid)!=0||sid==IntPtr.Zero)return r;created=true;
            string profileData=ProfileEnvironment(profile,sid,r);if(profileData==null)return r;
            if(!NoExemption(sid)){r["no_loopback_exemption"]="failed";return r;}r["no_loopback_exemption"]="passed";
            var rootAcl=Directory.GetAccessControl(root);rootAcl.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid),FileSystemRights.Traverse|FileSystemRights.ReadAttributes,AccessControlType.Allow));Directory.SetAccessControl(root,rootAcl);
            var binAcl=Directory.GetAccessControl(bin);binAcl.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid),FileSystemRights.ReadAndExecute,InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit,PropagationFlags.None,AccessControlType.Allow));Directory.SetAccessControl(bin,binAcl);
            var ac=Directory.GetAccessControl(own);ac.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid),FileSystemRights.Modify|FileSystemRights.ReadAndExecute,InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit,PropagationFlags.None,AccessControlType.Allow));Directory.SetAccessControl(own,ac);
            var fileAcl=File.GetAccessControl(exe);fileAcl.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid),FileSystemRights.ReadAndExecute,AccessControlType.Allow));File.SetAccessControl(exe,fileAcl);
            IPAddress ip=LocalAddress();if(ip==null)return r;
            if(!Route("loopback_",IPAddress.Loopback,exe,own,profileData,sid,r,ref processCleanup))return r;
            if(!Route("local_interface_",ip,exe,own,profileData,sid,r,ref processCleanup))return r;
            if(r["loopback_decision"]!="denied"||r["local_interface_decision"]!="denied")return r;
            uint code,pid;string image;r["timeout"]=TryLaunch(exe,own,profileData,"timeout",sid,r,true,ref processCleanup,out code,out pid,out image)?"passed":"failed";
            return r;
        }catch{return r;}finally{if(created&&processCleanup){if(DeleteAppContainerProfile(profile)==0)r["cleanup"]="confirmed";}if(sid!=IntPtr.Zero)FreeSid(sid);}
    }
}
