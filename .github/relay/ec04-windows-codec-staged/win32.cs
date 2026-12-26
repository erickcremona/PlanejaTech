using System;
using System.Runtime.InteropServices;
using System.Text;
public static class FixtureWin32 {
 [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
 [DllImport("kernel32.dll")] static extern uint WTSGetActiveConsoleSessionId();
 [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
 [DllImport("user32.dll")] static extern IntPtr GetThreadDesktop(uint threadId);
 [DllImport("user32.dll", SetLastError=true)] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
 [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
 [DllImport("user32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformationW(IntPtr obj,int index,IntPtr buffer,uint length,out uint needed);
 [DllImport("wtsapi32.dll",SetLastError=true)] static extern bool WTSQuerySessionInformationW(IntPtr server,uint session,int info,out IntPtr buffer,out uint bytes);
 [DllImport("wtsapi32.dll")] static extern void WTSFreeMemory(IntPtr data);
 [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hwnd);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
 [DllImport("user32.dll")] public static extern bool IsChild(IntPtr parent,IntPtr child);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern int GetClassNameW(IntPtr hwnd,StringBuilder name,int maxChars);
 [DllImport("user32.dll",SetLastError=true)] static extern int GetDlgCtrlID(IntPtr hwnd);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr SendMessageTimeoutW(IntPtr hwnd,uint message,IntPtr wparam,StringBuilder lparam,uint flags,uint timeout,out IntPtr result);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true,EntryPoint="SendMessageTimeoutW")] static extern IntPtr SendMessageTimeoutPtr(IntPtr hwnd,uint message,IntPtr wparam,IntPtr lparam,uint flags,uint timeout,out IntPtr result);
 [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left,Top,Right,Bottom; }
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd,out Rect rect);
 static string Name(IntPtr obj) {
  if(obj==IntPtr.Zero)return null;
  uint size; GetUserObjectInformationW(obj,2,IntPtr.Zero,0,out size);
  if(size<2||size>1024)return null;
  IntPtr p=Marshal.AllocHGlobal((int)size);
  try{return GetUserObjectInformationW(obj,2,p,size,out size)?Marshal.PtrToStringUni(p):null;}
  finally{Marshal.FreeHGlobal(p);}
 }
 public static bool StationVisible(){
  IntPtr p=Marshal.AllocHGlobal(12);
  try{uint n;return GetUserObjectInformationW(GetProcessWindowStation(),1,p,12,out n)&&n==12&&(Marshal.ReadInt32(p,8)&1)!=0;}
  finally{Marshal.FreeHGlobal(p);}
 }
 public static bool SameInputDesktop(){
  IntPtr d=OpenInputDesktop(0,false,1); // DESKTOP_READOBJECTS; no switch or write
  if(d==IntPtr.Zero)return false;
  try{string a=Name(d),b=Name(GetThreadDesktop(GetCurrentThreadId()));return a!=null&&b!=null&&String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
  finally{CloseDesktop(d);}
 }
 public static bool ActiveSession(uint id){
  IntPtr p;uint bytes;
  if(id==0||!WTSQuerySessionInformationW(IntPtr.Zero,id,8,out p,out bytes))return false; // WTSConnectState
  try{return bytes>=4&&Marshal.ReadInt32(p)==0;}finally{WTSFreeMemory(p);}
 }
 public static bool ConsoleMatches(uint id){return WTSGetActiveConsoleSessionId()==id;}
 public static bool Own(IntPtr hwnd,uint pid){uint actual;return hwnd!=IntPtr.Zero&&IsWindow(hwnd)&&GetWindowThreadProcessId(hwnd,out actual)!=0&&actual==pid;}
 public static string ReadOwnText(IntPtr hwnd,uint pid){
  if(!Own(hwnd,pid))throw new InvalidOperationException("unexpected window owner");
  StringBuilder b=new StringBuilder(256);IntPtr r;
  if(SendMessageTimeoutW(hwnd,0x000D,new IntPtr(b.Capacity),b,3,1500,out r)==IntPtr.Zero)throw new TimeoutException("own text timeout");
  long length=r.ToInt64();
  if(length<0||length>=b.Capacity-1||length!=b.Length)throw new InvalidOperationException("own text truncated or inconsistent");
  return b.ToString();
 }
 public static string ClassNameOwn(IntPtr hwnd,uint pid){
  if(!Own(hwnd,pid))throw new InvalidOperationException("unexpected class owner");
  StringBuilder b=new StringBuilder(256);int length=GetClassNameW(hwnd,b,b.Capacity);
  if(length<=0||length>=b.Capacity-1||length!=b.Length)throw new InvalidOperationException("class name unavailable");return b.ToString();
 }
 public static int ControlIdOwn(IntPtr parent,IntPtr child,uint pid){
  if(!Own(parent,pid)||!Own(child,pid)||!IsChild(parent,child))throw new InvalidOperationException("unexpected control owner");
  return GetDlgCtrlID(child);
 }
 public static void ClickOwnButton(IntPtr parent,IntPtr button,uint pid,string expectedClass,int expectedControlId){
  if(!Own(parent,pid)||!Own(button,pid)||!IsChild(parent,button)||!IsWindowVisible(button)||GetForegroundWindow()!=parent||!expectedClass.StartsWith("WindowsForms10.BUTTON.",StringComparison.OrdinalIgnoreCase)||ClassNameOwn(button,pid)!=expectedClass||ControlIdOwn(parent,button,pid)!=expectedControlId||ReadOwnText(button,pid)!="QA: confirmar")throw new InvalidOperationException("own button boundary denied");
  IntPtr r;if(SendMessageTimeoutPtr(button,0x00F5,IntPtr.Zero,IntPtr.Zero,3,1500,out r)==IntPtr.Zero)throw new TimeoutException("own button timeout"); // BM_CLICK (not global physical input)
 }
 public static void CloseOwnWindow(IntPtr hwnd,uint pid){
  if(!Own(hwnd,pid))throw new InvalidOperationException("unexpected window owner");
  IntPtr r;if(SendMessageTimeoutPtr(hwnd,0x0010,IntPtr.Zero,IntPtr.Zero,3,1500,out r)==IntPtr.Zero)throw new TimeoutException("own close timeout");
 }
}
