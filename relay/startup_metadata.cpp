// Diagnostic only: create one owned empty window; metadata query only.
// No render/capture/sample generation, no product or device identifier output.
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <mmdeviceapi.h>
#include <mmsystem.h>
#include <wrl.h>
#include <cstdio>
#include <cwchar>
#include <string>
using Microsoft::WRL::ComPtr;
constexpr wchar_t klass[]=L"PlanejaSyntheticStartupMetadataV1";
LRESULT CALLBACK wnd(HWND w,UINT m,WPARAM a,LPARAM b){
 if(m==WM_DESTROY){PostQuitMessage(0);return 0;}
 return DefWindowProcW(w,m,a,b);
}
int child(){
 WNDCLASSW cl{};cl.lpfnWndProc=wnd;cl.hInstance=GetModuleHandleW(nullptr);cl.lpszClassName=klass;
 if(!RegisterClassW(&cl))return 2;
 HWND w=CreateWindowExW(0,klass,L"Synthetic startup only",WS_OVERLAPPEDWINDOW,40,40,320,240,nullptr,nullptr,cl.hInstance,nullptr);
 if(!w)return 3;
 ShowWindow(w,SW_SHOW);UpdateWindow(w);SetForegroundWindow(w);
 auto deadline=GetTickCount64()+8000;MSG msg{};
 while(GetTickCount64()<deadline){
  while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){if(msg.message==WM_QUIT)return 0;TranslateMessage(&msg);DispatchMessageW(&msg);}
  if(!IsWindow(w))return 4;Sleep(10);
 }
 if(IsWindow(w))DestroyWindow(w);return 5;
}
struct Found{DWORD pid;HWND window;};
BOOL CALLBACK find(HWND w,LPARAM p){
 auto f=reinterpret_cast<Found*>(p);DWORD pid=0;GetWindowThreadProcessId(w,&pid);wchar_t c[128]{};
 if(pid==f->pid&&IsWindowVisible(w)&&GetClassNameW(w,c,128)&&wcscmp(c,klass)==0){f->window=w;return FALSE;}return TRUE;
}
bool owner(HWND w,DWORD pid){DWORD actual=0;return w&&IsWindow(w)&&GetWindowThreadProcessId(w,&actual)!=0&&actual==pid;}
const char* j(bool b){return b?"true":"false";}
int wmain(int argc,wchar_t** argv){
 if(argc==2&&wcscmp(argv[1],L"--fixture")==0)return child();
 if(argc!=1)return 1;
 DWORD session=0;bool interactive=ProcessIdToSessionId(GetCurrentProcessId(),&session)&&session!=0;HDESK desktop=OpenInputDesktop(0,FALSE,DESKTOP_READOBJECTS);interactive=interactive&&desktop!=nullptr;if(desktop)CloseDesktop(desktop);
 bool audioMetadata=true,anyWave=waveOutGetNumDevs()>0,enumerator=false,endpointQueried=false,endpoint=false;
 HRESULT co=CoInitializeEx(nullptr,COINIT_MULTITHREADED);bool com=SUCCEEDED(co);
 if(com){ComPtr<IMMDeviceEnumerator> en;ComPtr<IMMDevice> dev;
  enumerator=SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&en)))&&en.Get()!=nullptr;
  if(enumerator){endpointQueried=true;endpoint=SUCCEEDED(en->GetDefaultAudioEndpoint(eRender,eConsole,&dev))&&dev.Get()!=nullptr;}
  dev.Reset();en.Reset();CoUninitialize();
 }
 bool created=false,assigned=false,resumed=false,visible=false,foreground=false,closeSent=false,exited=false,clean=false;
 int childCode=-1;
 if(interactive){
  wchar_t path[32768]{};DWORD count=GetModuleFileNameW(nullptr,path,32768);
  HANDLE job=CreateJobObjectW(nullptr,nullptr);JOBOBJECT_EXTENDED_LIMIT_INFORMATION lim{};lim.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  if(job&&count>0&&count<32768&&SetInformationJobObject(job,JobObjectExtendedLimitInformation,&lim,sizeof(lim))){
   STARTUPINFOW si{};si.cb=sizeof(si);PROCESS_INFORMATION pi{};std::wstring cmd=L"\""+std::wstring(path)+L"\" --fixture";
   created=CreateProcessW(path,cmd.data(),nullptr,nullptr,FALSE,CREATE_SUSPENDED,nullptr,nullptr,&si,&pi)!=FALSE;
   if(created){Found f{pi.dwProcessId,nullptr};assigned=AssignProcessToJobObject(job,pi.hProcess)!=FALSE;resumed=assigned&&ResumeThread(pi.hThread)!=DWORD(-1);
    if(resumed){auto deadline=GetTickCount64()+3500;
     while(GetTickCount64()<deadline&&WaitForSingleObject(pi.hProcess,0)==WAIT_TIMEOUT){
      EnumWindows(find,reinterpret_cast<LPARAM>(&f));
      if(f.window&&owner(f.window,f.pid)&&IsWindowVisible(f.window)){visible=true;foreground=foreground||GetForegroundWindow()==f.window;if(foreground)break;}
      Sleep(20);
     }
     if(visible&&owner(f.window,f.pid))closeSent=PostMessageW(f.window,WM_CLOSE,0,0)!=FALSE;
    }
    DWORD state=WaitForSingleObject(pi.hProcess,closeSent?3000:0);
    if(state!=WAIT_OBJECT_0){TerminateProcess(pi.hProcess,10);state=WaitForSingleObject(pi.hProcess,1000);}
    DWORD raw=0;exited=state==WAIT_OBJECT_0&&GetExitCodeProcess(pi.hProcess,&raw)!=FALSE;
    if(exited){switch(raw){case 0:case 2:case 3:case 4:case 5:case 10:childCode=static_cast<int>(raw);break;default:childCode=-1;}}
    clean=exited&&childCode==0&&closeSent;CloseHandle(pi.hThread);CloseHandle(pi.hProcess);
   }
  }
  if(job)CloseHandle(job);
 }
 bool ready=interactive&&audioMetadata&&created&&assigned&&resumed&&visible&&closeSent&&exited&&clean;
 char code[16]="null";if(exited)std::snprintf(code,sizeof code,"%d",childCode);
 std::printf("{\"schema\":\"synthetic-startup-metadata-v1\",\"interactive\":%s,\"com_initialized\":%s,\"audio_metadata_attempted\":%s,\"waveout_any\":%s,\"endpoint_enumerator_created\":%s,\"default_endpoint_query_attempted\":%s,\"default_render_endpoint\":%s,\"child_created\":%s,\"job_assigned\":%s,\"child_resumed\":%s,\"owned_window_visible\":%s,\"foreground_owned\":%s,\"close_sent\":%s,\"child_exited\":%s,\"child_exit_code\":%s,\"child_clean_exit\":%s,\"ready\":%s}\n",j(interactive),j(com),j(audioMetadata),j(anyWave),j(enumerator),j(endpointQueried),j(endpoint),j(created),j(assigned),j(resumed),j(visible),j(foreground),j(closeSent),j(exited),code,j(clean),j(ready));
 return ready?0:1;
}
