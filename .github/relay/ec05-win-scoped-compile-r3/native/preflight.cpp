// Metadata-only preflight for a future separately approved dedicated Windows 11 host.
// No reader launch, no GraphicsCaptureItem creation/session/frame pool,
// no audio activation/stream, no global screen/audio, no network.
// Requires an already-installed MSVC/Windows SDK with C++/WinRT headers.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclientactivationparams.h>
#include <windows.graphics.capture.interop.h>
#include <winrt/base.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <iostream>
#include <cstdint>
#if !defined(_M_X64) || defined(_M_ARM64) || defined(_M_ARM64EC)
#error EC05 requires native AMD64 compiler target
#endif
static_assert(sizeof(void*)==8,"EC05 x64 pointer width");
namespace wgc=winrt::Windows::Graphics::Capture;
static const char* boolean(bool v){return v?"true":"false";}
int wmain(){
    OSVERSIONINFOEXW osv{};osv.dwOSVersionInfoSize=sizeof(osv);
#pragma warning(push)
#pragma warning(disable:4996)
    const bool version=GetVersionExW(reinterpret_cast<OSVERSIONINFOW*>(&osv))!=FALSE;
#pragma warning(pop)
    DWORD sid=0; const DWORD active=WTSGetActiveConsoleSessionId();
    const bool console=ProcessIdToSessionId(GetCurrentProcessId(),&sid)!=FALSE&&sid!=0&&active!=0xffffffffu&&sid==active;
    const bool notRemote=GetSystemMetrics(SM_REMOTESESSION)==0;
    LARGE_INTEGER qf{},qa{},qb{};
    const bool qpc=QueryPerformanceFrequency(&qf)!=FALSE&&qf.QuadPart>0&&QueryPerformanceCounter(&qa)!=FALSE&&QueryPerformanceCounter(&qb)!=FALSE&&qb.QuadPart>=qa.QuadPart;
    USHORT processMachine=0xffff,nativeMachine=0xffff;
    using QueryMachine=BOOL (WINAPI*)(HANDLE,USHORT*,USHORT*);
    auto kernel=GetModuleHandleW(L"kernel32.dll");
    auto machineFn=kernel?reinterpret_cast<QueryMachine>(GetProcAddress(kernel,"IsWow64Process2")):nullptr;
    const bool nativeX64=machineFn&&machineFn(GetCurrentProcess(),&processMachine,&nativeMachine)!=FALSE&&processMachine==IMAGE_FILE_MACHINE_UNKNOWN&&nativeMachine==IMAGE_FILE_MACHINE_AMD64;
    bool supported=false,factory=false,endpoint=false,api=false;
    bool apt=false;
    try{
        winrt::init_apartment(winrt::apartment_type::multi_threaded);apt=true;
        supported=wgc::GraphicsCaptureSession::IsSupported();
        if(supported){
            auto f=winrt::get_activation_factory<wgc::GraphicsCaptureItem>().as<IGraphicsCaptureItemInterop>();
            factory=static_cast<bool>(f);
        }
        winrt::com_ptr<IMMDeviceEnumerator> e;
        if(SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(e.put())))){
            winrt::com_ptr<IMMDevice> d;DWORD state=0;
            endpoint=SUCCEEDED(e->GetDefaultAudioEndpoint(eRender,eConsole,d.put()))&&SUCCEEDED(d->GetState(&state))&&(state&DEVICE_STATE_ACTIVE)!=0;
        }
    }catch(...){/* closed booleans only */}
    // Presence only, no ActivateAudioInterfaceAsync invocation or stream.
    HMODULE m=LoadLibraryExW(L"Mmdevapi.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
    if(m){api=GetProcAddress(m,"ActivateAudioInterfaceAsync")!=nullptr;FreeLibrary(m);}
    if(apt)winrt::uninit_apartment();
    // Header compile check: does not enable the process-loopback path.
    AUDIOCLIENT_ACTIVATION_PARAMS layout{};
    layout.ActivationType=AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
    const bool header=layout.ActivationType==AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
    const auto freq=qpc?static_cast<unsigned long long>(qf.QuadPart):0ull;
    std::cout<<"{\"schema\":\"ec05-windows-scoped-preflight-v1\",\"scope\":\"metadata_only\",\"major\":"<<(version?osv.dwMajorVersion:0)
       <<",\"minor\":"<<(version?osv.dwMinorVersion:0)<<",\"build\":"<<(version?osv.dwBuildNumber:0)
       <<",\"compiledMachine\":\"x64\",\"nativeMachine\":"<<(nativeX64?"\"x64\"":"\"unsupported\"")<<",\"processNativeX64\":"<<boolean(nativeX64)<<",\"consoleSession\":"<<boolean(console)<<",\"notRemote\":"<<boolean(notRemote)
       <<",\"qpcMonotonic\":"<<boolean(qpc)<<",\"qpcFrequency\":"<<freq
       <<",\"wgcSupported\":"<<boolean(supported)<<",\"windowInteropFactory\":"<<boolean(factory)
       <<",\"activeRenderEndpoint\":"<<boolean(endpoint)<<",\"processLoopbackApiExport\":"<<boolean(api)
       <<",\"processLoopbackHeader\":"<<boolean(header)<<",\"captureStarted\":false,\"audioOpened\":false,\"readerOpened\":false}\n";
    return version&&osv.dwMajorVersion==10&&osv.dwMinorVersion==0&&osv.dwBuildNumber>=22000&&nativeX64&&console&&notRemote&&qpc&&supported&&factory&&endpoint&&api&&header?0:1;
}
