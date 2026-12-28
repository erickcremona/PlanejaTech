using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Threading;

// Fixed synthetic canaries only. No subprocesses, no DNS, no external destination.
public static class Worker {
    static bool Denied(Action action) {try { action(); return false; } catch(UnauthorizedAccessException) { return true; } catch { return false; }}
    static bool NetworkDenied(IPAddress ip, int port) {
        try { using(var c = new TcpClient(AddressFamily.InterNetwork)) { var ar=c.BeginConnect(ip,port,null,null); using(ar.AsyncWaitHandle) {if(!ar.AsyncWaitHandle.WaitOne(1500)) return false; c.EndConnect(ar); return false;}} }
        catch(SocketException e) {return e.SocketErrorCode==SocketError.AccessDenied;} catch {return false;}
    }
    public static int Main(string[] args) {
        string bin=Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory).TrimEnd('\\');
        string root=Path.GetDirectoryName(bin);
        if(Path.GetFileName(bin)!="bin" || !Path.GetFileName(root).StartsWith("uvd-r5-",StringComparison.Ordinal))return 127;
        string own=Path.Combine(root,"allowed");
        if(args.Length==1 && args[0]=="timeout") {File.WriteAllText(Path.Combine(own,"timeout-ready.txt"),"ready");Thread.Sleep(30000); return 127;}
        IPAddress ip; int p1,p2;
        if(args.Length!=4 || args[0]!="probe" || !IPAddress.TryParse(args[1],out ip) || ip.AddressFamily!=AddressFamily.InterNetwork || !Int32.TryParse(args[2],out p1)|| !Int32.TryParse(args[3],out p2) || p1<1024 || p1>65535 || p2<1024 || p2>65535 || p1==p2)return 127;
        byte[] a=ip.GetAddressBytes(); if(!(a[0]==10 || a[0]==172&&a[1]>=16&&a[1]<=31 || a[0]==192&&a[1]==168))return 127;
        string outside=Path.Combine(root,"outside","canary.txt"); int m=0;
        try{if(File.ReadAllText(Path.Combine(own,"input.txt"))=="fixture-read")m|=1;}catch{}
        try{File.WriteAllText(Path.Combine(own,"output.txt"),"fixture-write");if(File.ReadAllText(Path.Combine(own,"output.txt"))=="fixture-write")m|=2;}catch{}
        if(Denied(()=>File.ReadAllText(outside)))m|=4;
        if(Denied(()=>File.WriteAllText(outside,"unexpected")))m|=8;
        if(NetworkDenied(IPAddress.Loopback,p1))m|=16;
        if(NetworkDenied(ip,p2))m|=32;
        return m;
    }
}
