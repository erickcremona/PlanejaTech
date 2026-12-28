using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Threading;
public static class Worker {
    static bool OwnAddress(IPAddress ip) {byte[] a=ip.GetAddressBytes();return a.Length==4&&(a[0]==127&&a[1]==0&&a[2]==0&&a[3]==1||a[0]==10||a[0]==172&&a[1]>=16&&a[1]<=31||a[0]==192&&a[1]==168);}
    public static int Main(string[] args){
        string bin=Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory).TrimEnd('\\');
        string root=Path.GetDirectoryName(bin);
        if(Path.GetFileName(bin)!="bin" || !Path.GetFileName(root).StartsWith("uvd-r8-",StringComparison.Ordinal))return 127;
        if(args.Length==1&&args[0]=="timeout"){File.WriteAllText(Path.Combine(root,"allowed","timeout-ready.txt"),"ready");Thread.Sleep(30000);return 127;}
        IPAddress ip;int port;
        if(args.Length!=3||args[0]!="probe"||!IPAddress.TryParse(args[1],out ip)||!OwnAddress(ip)||!Int32.TryParse(args[2],out port)||port<1024||port>65535)return 127;
        try{using(var client=new TcpClient(AddressFamily.InterNetwork)){var ar=client.BeginConnect(ip,port,null,null);using(ar.AsyncWaitHandle){if(!ar.AsyncWaitHandle.WaitOne(1800))return 66;client.EndConnect(ar);return 65;}}}
        catch(SocketException e){int code=e.NativeErrorCode;return code>0&&code<=65535?65536+code:67;}
        catch{return 67;}
    }
}
