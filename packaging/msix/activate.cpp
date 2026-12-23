// CI driver: ask Windows to activate the registered application identity.
#include <windows.h>
#include <shobjidl.h>
#include <iostream>
int wmain(int argc,wchar_t** argv){
 if(argc!=2)return 2;
 HRESULT hr=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
 if(FAILED(hr))return 3;
 IApplicationActivationManager* manager=nullptr;
 hr=CoCreateInstance(CLSID_ApplicationActivationManager,nullptr,CLSCTX_LOCAL_SERVER,IID_PPV_ARGS(&manager));
 DWORD pid=0;
 if(SUCCEEDED(hr)){
  hr=manager->ActivateApplication(argv[1],nullptr,AO_NOERRORUI,&pid);
  manager->Release();
 }
 CoUninitialize();
 if(FAILED(hr)||!pid){std::wcerr<<L"MSIX activation HRESULT 0x"<<std::hex<<hr<<L"\n";return 1;}
 std::cout<<pid<<"\n";
 return 0;
}
