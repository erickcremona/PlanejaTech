# Build-time only: update icon resources in the staged executable, not an installed app.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Executable,[Parameter(Mandatory)][string]$Icon)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class PlanejaIconResource {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr BeginUpdateResource(string file, bool deleteExisting);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool UpdateResource(IntPtr update, IntPtr type, IntPtr name, ushort language, byte[] data, uint bytes);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool EndUpdateResource(IntPtr update, bool discard);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr LoadLibraryEx(string file, IntPtr reserved, uint flags);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr FindResourceEx(IntPtr module, IntPtr type, IntPtr name, ushort language);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern uint SizeofResource(IntPtr module, IntPtr resource);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern IntPtr LoadResource(IntPtr module, IntPtr resource);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern IntPtr LockResource(IntPtr resource);
    [DllImport("kernel32.dll")]
    static extern bool FreeLibrary(IntPtr module);
    static void Check(bool result) { if (!result) throw new Win32Exception(Marshal.GetLastWin32Error()); }
    static void Put(IntPtr h, int type, int id, byte[] bytes) {
        foreach (ushort lang in new ushort[]{0,1033})
            Check(UpdateResource(h,(IntPtr)type,(IntPtr)id,lang,bytes,(uint)bytes.Length));
    }
    public static void Apply(string exe, string icon) {
        byte[] ico=File.ReadAllBytes(icon);
        if(ico.Length<6 || BitConverter.ToUInt16(ico,0)!=0 || BitConverter.ToUInt16(ico,2)!=1) throw new InvalidDataException("ICO header");
        int count=BitConverter.ToUInt16(ico,4);
        if(count<1 || count>32 || ico.Length<6+16*count) throw new InvalidDataException("ICO entries");
        byte[] group=new byte[6+14*count]; Array.Copy(ico,group,6);
        byte[][] images=new byte[count][];
        for(int i=0;i<count;i++){
            int src=6+16*i,dst=6+14*i;
            uint size=BitConverter.ToUInt32(ico,src+8),off=BitConverter.ToUInt32(ico,src+12);
            if(size==0 || off<6+16*count || (ulong)off+size>(ulong)ico.Length) throw new InvalidDataException("ICO image bounds");
            images[i]=new byte[(int)size]; Array.Copy(ico,(int)off,images[i],0,(int)size);
            Array.Copy(ico,src,group,dst,12);
            Array.Copy(BitConverter.GetBytes((ushort)(31000+i)),0,group,dst+12,2);
        }
        IntPtr h=BeginUpdateResource(exe,false); Check(h!=IntPtr.Zero);
        bool committed=false;
        try {
            for(int i=0;i<count;i++) Put(h,3,31000+i,images[i]);
            // Numeric group 1 takes precedence in Explorer's first-icon lookup.
            Put(h,14,1,group);
            Check(EndUpdateResource(h,false)); committed=true;
        } finally {if(!committed) EndUpdateResource(h,true);}
        IntPtr module=LoadLibraryEx(exe,IntPtr.Zero,2); Check(module!=IntPtr.Zero);
        try{
            IntPtr r=FindResourceEx(module,(IntPtr)14,(IntPtr)1,1033); Check(r!=IntPtr.Zero);
            if(SizeofResource(module,r)!=group.Length) throw new InvalidDataException("icon group length");
            byte[] actual=new byte[group.Length]; Marshal.Copy(LockResource(LoadResource(module,r)),actual,0,actual.Length);
            for(int i=0;i<actual.Length;i++) if(actual[i]!=group[i]) throw new InvalidDataException("icon group mismatch");
            for(int i=0;i<count;i++){
                r=FindResourceEx(module,(IntPtr)3,(IntPtr)(31000+i),1033); Check(r!=IntPtr.Zero);
                if(SizeofResource(module,r)!=images[i].Length) throw new InvalidDataException("icon image length");
                actual=new byte[images[i].Length]; Marshal.Copy(LockResource(LoadResource(module,r)),actual,0,actual.Length);
                for(int j=0;j<actual.Length;j++) if(actual[j]!=images[i][j]) throw new InvalidDataException("icon image mismatch");
            }
        } finally {FreeLibrary(module);}
    }
}
'@
[PlanejaIconResource]::Apply((Resolve-Path -LiteralPath $Executable).Path,(Resolve-Path -LiteralPath $Icon).Path)
Write-Output 'PlanejaTech EXE icon resources verified'
