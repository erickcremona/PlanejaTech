// Original synthetic capability probe only. No LO/MSI, no real media,
// no system-wide capture publication or synchronization qualification.
// API reference: Microsoft Windows-classic-samples/ApplicationLoopback
// and DXGI_OUTDUPL_FRAME_INFO. No sample source copied.
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wrl.h>
#include <wrl/implements.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <audioclientactivationparams.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <mmsystem.h>
#include <propidl.h>
#include <vector>
#include <cmath>
#include <cstdio>
#include <string>
#include <cwchar>
using Microsoft::WRL::ComPtr;
using Microsoft::WRL::RuntimeClass;
using Microsoft::WRL::RuntimeClassFlags;
using Microsoft::WRL::ClassicCom;
using Microsoft::WRL::FtmBase;
constexpr wchar_t klass[]=L"IsolatedObserverFixtureV1";
constexpr double pi=3.14159265358979323846;
constexpr unsigned rate=44100,tone=997;
bool enablePhysicalDpi(){if(SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2))return true;return AreDpiAwarenessContextsEqual(GetThreadDpiAwarenessContext(),DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)!=FALSE;}
WAVEFORMATEX pcm(){WAVEFORMATEX f{};f.wFormatTag=WAVE_FORMAT_PCM;f.nChannels=2;f.nSamplesPerSec=rate;f.wBitsPerSample=16;f.nBlockAlign=4;f.nAvgBytesPerSec=rate*4;return f;}
LRESULT CALLBACK PaintWnd(HWND w,UINT m,WPARAM a,LPARAM b){
 static bool flip=false;
 if(m==WM_TIMER){flip=!flip;InvalidateRect(w,nullptr,FALSE);return 0;}
 if(m==WM_PAINT){PAINTSTRUCT p{};auto dc=BeginPaint(w,&p);RECT r{};GetClientRect(w,&r);auto brush=CreateSolidBrush(flip?RGB(0,255,0):RGB(255,0,255));if(brush){FillRect(dc,&r,brush);DeleteObject(brush);}EndPaint(w,&p);return 0;}
 if(m==WM_DESTROY){PostQuitMessage(0);return 0;}return DefWindowProcW(w,m,a,b);
}
int fixture(){
 WNDCLASSW cl{};cl.lpfnWndProc=PaintWnd;cl.hInstance=GetModuleHandleW(nullptr);cl.lpszClassName=klass;
 if(!RegisterClassW(&cl))return 2;
 HWND w=CreateWindowExW(0,klass,L"Synthetic capability control",WS_OVERLAPPEDWINDOW,40,40,500,360,nullptr,nullptr,cl.hInstance,nullptr);
 if(!w)return 3;
 auto f=pcm();HWAVEOUT device=nullptr;
 if(waveOutOpen(&device,WAVE_MAPPER,&f,0,0,CALLBACK_NULL)!=MMSYSERR_NOERROR)return 4;
 std::vector<short> samples(rate*20*2);for(unsigned i=0;i<rate*20;++i){short v=short(10000*std::sin(2*pi*tone*i/rate));samples[i*2]=samples[i*2+1]=v;}
 WAVEHDR h{};h.lpData=reinterpret_cast<LPSTR>(samples.data());h.dwBufferLength=static_cast<DWORD>(samples.size()*sizeof(short));
 bool prepared=waveOutPrepareHeader(device,&h,sizeof h)==MMSYSERR_NOERROR;
 bool playing=prepared&&waveOutWrite(device,&h,sizeof h)==MMSYSERR_NOERROR;
 if(!playing){bool unprepared=!prepared||waveOutUnprepareHeader(device,&h,sizeof h)==MMSYSERR_NOERROR;bool closed=waveOutClose(device)==MMSYSERR_NOERROR;if(!unprepared||!closed)ExitProcess(6);return 5;}
 ShowWindow(w,SW_SHOW);UpdateWindow(w);SetForegroundWindow(w);const bool timer=SetTimer(w,1,250,nullptr)!=0;
 ULONGLONG until=GetTickCount64()+19000;MSG msg{};bool done=!timer;
 while(!done&&GetTickCount64()<until){while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){if(msg.message==WM_QUIT){done=true;break;}TranslateMessage(&msg);DispatchMessageW(&msg);}Sleep(10);}
 if(timer)KillTimer(w,1);if(IsWindow(w))DestroyWindow(w);
 const bool reset=waveOutReset(device)==MMSYSERR_NOERROR,unprepared=waveOutUnprepareHeader(device,&h,sizeof h)==MMSYSERR_NOERROR,closed=waveOutClose(device)==MMSYSERR_NOERROR;
 // Keep sample storage alive if the audio driver fails to release it. The parent bounds termination and refuses success.
 if(!reset||!unprepared||!closed)ExitProcess(6);return timer?0:7;
}
struct WinSearch{DWORD pid;HWND window;};
BOOL CALLBACK findFixture(HWND w,LPARAM p){auto s=reinterpret_cast<WinSearch*>(p);DWORD pid=0;GetWindowThreadProcessId(w,&pid);wchar_t name[128]{};if(pid==s->pid&&IsWindowVisible(w)&&GetClassNameW(w,name,128)&&wcscmp(name,klass)==0){s->window=w;return FALSE;}return TRUE;}
bool ownedForeground(HWND w,DWORD pid){DWORD p=0;GetWindowThreadProcessId(w,&p);return p==pid&&GetForegroundWindow()==w&&IsWindowVisible(w)&&!IsIconic(w);}
bool coordinates(HWND w,POINT& center,POINT& quarter){RECT r{};if(!GetClientRect(w,&r)||r.right-r.left<16||r.bottom-r.top<16)return false;center={(r.right-r.left)/2,(r.bottom-r.top)/2};quarter={(r.right-r.left)/4,(r.bottom-r.top)/4};return ClientToScreen(w,&center)&&ClientToScreen(w,&quarter);}
bool stableOwnedPoints(HWND w,DWORD pid,POINT center,POINT quarter){POINT c{},q{};return ownedForeground(w,pid)&&coordinates(w,c,q)&&c.x==center.x&&c.y==center.y&&q.x==quarter.x&&q.y==quarter.y&&WindowFromPoint(center)==w&&WindowFromPoint(quarter)==w;}
int color(const unsigned char* p){if(p[0]==255&&p[1]==0&&p[2]==255)return 1;if(p[0]==0&&p[1]==255&&p[2]==0)return 2;return 0;}
bool pixels(HWND w,DWORD pid,bool& timestamp){
 if(!ownedForeground(w,pid))return false;POINT center{},quarter{};if(!coordinates(w,center,quarter))return false;
 ComPtr<IDXGIFactory1> factory;if(FAILED(CreateDXGIFactory1(IID_PPV_ARGS(&factory))))return false;
 ComPtr<IDXGIAdapter1> a;ComPtr<IDXGIOutput> o;DXGI_OUTPUT_DESC od{};bool found=false;
 for(UINT i=0;!found;++i){a.Reset();if(factory->EnumAdapters1(i,&a)!=S_OK)break;for(UINT j=0;;++j){o.Reset();if(a->EnumOutputs(j,&o)!=S_OK)break;if(FAILED(o->GetDesc(&od))||!od.AttachedToDesktop||od.Rotation!=DXGI_MODE_ROTATION_IDENTITY)continue;RECT d=od.DesktopCoordinates;if(PtInRect(&d,center)&&PtInRect(&d,quarter)){found=true;break;}}}if(!found)return false;
 UINT x=UINT(center.x-od.DesktopCoordinates.left),y=UINT(center.y-od.DesktopCoordinates.top),qx=UINT(quarter.x-od.DesktopCoordinates.left),qy=UINT(quarter.y-od.DesktopCoordinates.top);
 ComPtr<ID3D11Device> dev;ComPtr<ID3D11DeviceContext> ctx;D3D_FEATURE_LEVEL level;
 if(FAILED(D3D11CreateDevice(a.Get(),D3D_DRIVER_TYPE_UNKNOWN,nullptr,0,nullptr,0,D3D11_SDK_VERSION,&dev,&level,&ctx)))return false;
 ComPtr<IDXGIOutput1> o1;ComPtr<IDXGIOutputDuplication> dup;if(FAILED(o.As(&o1))||FAILED(o1->DuplicateOutput(dev.Get(),&dup)))return false;
 D3D11_TEXTURE2D_DESC crop{};crop.Width=2;crop.Height=crop.MipLevels=crop.ArraySize=1;crop.Format=DXGI_FORMAT_B8G8R8A8_UNORM;crop.SampleDesc.Count=1;crop.Usage=D3D11_USAGE_STAGING;crop.CPUAccessFlags=D3D11_CPU_ACCESS_READ;
 ComPtr<ID3D11Texture2D> dst;if(FAILED(dev->CreateTexture2D(&crop,nullptr,&dst)))return false;
 auto deadline=GetTickCount64()+3000;int colors=0;LONGLONG last=0;
 while(GetTickCount64()<deadline&&ownedForeground(w,pid)){
  if(!stableOwnedPoints(w,pid,center,quarter))return false;
  DXGI_OUTDUPL_FRAME_INFO info{};ComPtr<IDXGIResource> resource;HRESULT hr=dup->AcquireNextFrame(100,&info,&resource);if(hr==DXGI_ERROR_WAIT_TIMEOUT)continue;if(FAILED(hr))return false;
  int observed=0;ComPtr<ID3D11Texture2D> src;D3D11_TEXTURE2D_DESC desc{};
  const bool stable=stableOwnedPoints(w,pid,center,quarter);
  if(stable&&info.LastPresentTime.QuadPart>last&&info.AccumulatedFrames>0&&!info.ProtectedContentMaskedOut&&SUCCEEDED(resource.As(&src))){
   src->GetDesc(&desc);
   if(desc.Format==crop.Format&&x<desc.Width&&y<desc.Height&&qx<desc.Width&&qy<desc.Height&&stableOwnedPoints(w,pid,center,quarter)){
    D3D11_BOX b1{x,y,0,x+1,y+1,1},b2{qx,qy,0,qx+1,qy+1,1};
    ctx->CopySubresourceRegion(dst.Get(),0,0,0,0,src.Get(),0,&b1);ctx->CopySubresourceRegion(dst.Get(),0,1,0,0,src.Get(),0,&b2);
    D3D11_MAPPED_SUBRESOURCE map{};if(SUCCEEDED(ctx->Map(dst.Get(),0,D3D11_MAP_READ,0,&map))){auto b=static_cast<const unsigned char*>(map.pData);int p=color(b),q=color(b+4);if(p&&p==q)observed=p;ctx->Unmap(dst.Get(),0);}
   }
   if(observed){last=info.LastPresentTime.QuadPart;timestamp=true;colors|=observed;}
  }
  HRESULT released=dup->ReleaseFrame();if(FAILED(released)||!stableOwnedPoints(w,pid,center,quarter))return false;
  if(colors==3)return true;
 }
 return false;
}
class Activation final:public RuntimeClass<RuntimeClassFlags<ClassicCom>,FtmBase,IActivateAudioInterfaceCompletionHandler>{public:
 HANDLE completed=CreateEventW(nullptr,TRUE,FALSE,nullptr);HRESULT result=E_FAIL;ComPtr<IAudioClient> client;
 ~Activation(){if(completed)CloseHandle(completed);}
 STDMETHODIMP ActivateCompleted(IActivateAudioInterfaceAsyncOperation* op) override {ComPtr<IUnknown> obj;HRESULT h=E_FAIL;auto c=op->GetActivateResult(&h,&obj);result=FAILED(c)?c:h;if(SUCCEEDED(result))result=obj.As(&client);SetEvent(completed);return S_OK;}
};
bool capture(DWORD pid,bool& activated,bool& qpc){
 auto handler=Microsoft::WRL::Make<Activation>();if(!handler||!handler->completed)return false;
 AUDIOCLIENT_ACTIVATION_PARAMS params{};params.ActivationType=AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;params.ProcessLoopbackParams.TargetProcessId=pid;params.ProcessLoopbackParams.ProcessLoopbackMode=PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE;
 PROPVARIANT v{};v.vt=VT_BLOB;v.blob.cbSize=sizeof(params);v.blob.pBlobData=reinterpret_cast<BYTE*>(&params);
 ComPtr<IActivateAudioInterfaceAsyncOperation> operation;if(FAILED(ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,__uuidof(IAudioClient),&v,handler.Get(),&operation)))return false;
 if(WaitForSingleObject(handler->completed,5000)!=WAIT_OBJECT_0)return false;
 if(FAILED(handler->result)||!handler->client)return false;activated=true;auto client=handler->client;auto f=pcm();
 if(FAILED(client->Initialize(AUDCLNT_SHAREMODE_SHARED,AUDCLNT_STREAMFLAGS_LOOPBACK|AUDCLNT_STREAMFLAGS_EVENTCALLBACK|AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,0,0,&f,nullptr)))return false;
 HANDLE event=CreateEventW(nullptr,FALSE,FALSE,nullptr);if(!event)return false;
 ComPtr<IAudioCaptureClient> cap;bool started=false,ok=false;
 if(SUCCEEDED(client->SetEventHandle(event))&&SUCCEEDED(client->GetService(IID_PPV_ARGS(&cap)))&&SUCCEEDED(client->Start())){
  started=true;std::vector<double> values;auto deadline=GetTickCount64()+3000;bool bad=false;
  while(!bad&&GetTickCount64()<deadline&&values.size()<8192){WaitForSingleObject(event,100);UINT32 n=0;if(FAILED(cap->GetNextPacketSize(&n))){bad=true;break;}
   for(unsigned k=0;n&&k<128&&values.size()<8192;++k){BYTE* data=nullptr;UINT32 frames=0;DWORD flags=0;UINT64 pos=0,clock=0;
    if(FAILED(cap->GetBuffer(&data,&frames,&flags,&pos,&clock))){bad=true;break;}
    if(flags&AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR)bad=true;else if(clock)qpc=true;
    if(frames>rate||(!data&&frames&&!(flags&AUDCLNT_BUFFERFLAGS_SILENT)))bad=true;
    if(!bad&&!(flags&AUDCLNT_BUFFERFLAGS_SILENT)){auto p=reinterpret_cast<const short*>(data);for(UINT32 i=0;i<frames&&values.size()<8192;++i)values.push_back(p[2*i]/32768.0);}else if(!bad){for(UINT32 i=0;i<frames&&values.size()<8192;++i)values.push_back(0.0);}
    if(FAILED(cap->ReleaseBuffer(frames))||FAILED(cap->GetNextPacketSize(&n))){bad=true;break;}
   }
  }
  // Capability only: presence of own tone, not continuity or A/V sync.
  if(!bad&&qpc&&values.size()>=2048){for(size_t start=0;start+2048<=values.size();start+=2048){double e=0,c=0,s=0;for(size_t i=0;i<2048;++i){auto x=values[start+i];e+=x*x;c+=x*std::cos(2*pi*tone*i/rate);s+=x*std::sin(2*pi*tone*i/rate);}if(e>1.0&&2*(c*c+s*s)/(2048*e)>.5){ok=true;break;}}}
 }
 if(started&&FAILED(client->Stop()))ok=false;cap.Reset();handler->client.Reset();client.Reset();CloseHandle(event);return ok;
}
int wmain(int argc,wchar_t** argv){
 if(!enablePhysicalDpi())return 2;
 if(argc==2&&wcscmp(argv[1],L"--fixture")==0)return fixture();if(argc!=1)return 2;
 DWORD session=0;LARGE_INTEGER freq{};bool interactive=ProcessIdToSessionId(GetCurrentProcessId(),&session)&&session!=0;HDESK d=OpenInputDesktop(0,FALSE,DESKTOP_READOBJECTS);interactive=interactive&&d!=nullptr;if(d)CloseDesktop(d);
 bool clock=QueryPerformanceFrequency(&freq)&&freq.QuadPart>0,foreground=false,frame=false,present=false,act=false,aq=false,audio=false,childClean=false;
 HRESULT co=CoInitializeEx(nullptr,COINIT_MULTITHREADED);if(interactive&&clock&&SUCCEEDED(co)){
  wchar_t path[32768]{};DWORD count=GetModuleFileNameW(nullptr,path,32768);HANDLE job=CreateJobObjectW(nullptr,nullptr);JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  if(count>0&&count<32768&&job&&SetInformationJobObject(job,JobObjectExtendedLimitInformation,&limits,sizeof(limits))){STARTUPINFOW si{};si.cb=sizeof(si);PROCESS_INFORMATION pi{};std::wstring cmd=L"\""+std::wstring(path)+L"\" --fixture";
   if(CreateProcessW(path,cmd.data(),nullptr,nullptr,FALSE,CREATE_SUSPENDED,nullptr,nullptr,&si,&pi)){
    WinSearch w{pi.dwProcessId,nullptr};
    if(AssignProcessToJobObject(job,pi.hProcess)&&ResumeThread(pi.hThread)!=DWORD(-1)){auto deadline=GetTickCount64()+3000;
     while(GetTickCount64()<deadline&&WaitForSingleObject(pi.hProcess,0)==WAIT_TIMEOUT){EnumWindows(findFixture,reinterpret_cast<LPARAM>(&w));if(w.window&&ownedForeground(w.window,w.pid)){foreground=true;break;}Sleep(20);}
     if(foreground){frame=pixels(w.window,w.pid,present);if(frame&&present&&WaitForSingleObject(pi.hProcess,0)==WAIT_TIMEOUT)audio=capture(w.pid,act,aq);}
    }
    // Prefer normal WM_CLOSE and verify process termination and successful waveOut cleanup.
    DWORD waited=WaitForSingleObject(pi.hProcess,0),exitCode=STILL_ACTIVE;
    if(waited==WAIT_TIMEOUT&&w.window){DWORD owner=0;GetWindowThreadProcessId(w.window,&owner);if(owner==pi.dwProcessId&&PostMessageW(w.window,WM_CLOSE,0,0))waited=WaitForSingleObject(pi.hProcess,3000);}
    childClean=waited==WAIT_OBJECT_0&&GetExitCodeProcess(pi.hProcess,&exitCode)&&exitCode==0;
    if(waited!=WAIT_OBJECT_0){TerminateProcess(pi.hProcess,10);WaitForSingleObject(pi.hProcess,3000);}
    CloseHandle(pi.hThread);CloseHandle(pi.hProcess);
   }
  }
  if(job)CloseHandle(job);
 }
 if(SUCCEEDED(co))CoUninitialize();
 bool ready=interactive&&clock&&foreground&&frame&&present&&act&&aq&&audio&&childClean;
 std::printf("{\"interactive\":%s,\"qpc\":%s,\"foreground_owned\":%s,\"dxgi_two_colors\":%s,\"present_qpc\":%s,\"process_loopback_activated\":%s,\"audio_qpc\":%s,\"own_tone\":%s,\"dpi_physical\":true,\"child_clean_exit\":%s,\"capability_only\":true,\"ready\":%s}\n",interactive?"true":"false",clock?"true":"false",foreground?"true":"false",frame?"true":"false",present?"true":"false",act?"true":"false",aq?"true":"false",audio?"true":"false",childClean?"true":"false",ready?"true":"false");return ready?0:1;
}
