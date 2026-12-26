// Standalone Windows Media Foundation feasibility probe. No product code,
// no external files except explicit synthetic candidate output; no DLL download.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#include <strmif.h>
#include <codecapi.h>
#include <oleauto.h>
#pragma comment(lib,"strmiids.lib")
#pragma comment(lib,"oleaut32.lib")
#include <wrl/client.h>
#include <vector>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cwchar>
#include <string>
#include <filesystem>
#include <stdexcept>
#include <algorithm>
#include <chrono>

using Microsoft::WRL::ComPtr;
constexpr UINT32 W=1280,H=720,FPS=24,RATE=48000,SECONDS=180,FRAMES=FPS*SECONDS;
constexpr LONGLONG TICKS=10000000;
static std::chrono::steady_clock::time_point started;
static void check(HRESULT hr,const char* phase){
 if(FAILED(hr)){std::fprintf(stderr,"FAIL stage=%s HRESULT=0x%08lX\n",phase,static_cast<unsigned long>(hr));throw std::runtime_error(phase);}
}
static void need(bool b,const char* phase){if(!b){std::fprintf(stderr,"FAIL stage=%s\n",phase);throw std::runtime_error(phase);}}
static void deadline(){need(std::chrono::steady_clock::now()-started<std::chrono::seconds(60),"elapsed soft deadline");}
// Round rational input clocks, not a running floating accumulation.
static LONGLONG tick(UINT32 n,UINT32 rate){return (static_cast<LONGLONG>(n)*TICKS+rate/2)/rate;}
static void enumerate(const GUID& category,const GUID& major,const GUID& in,const GUID& out,const char* label){
 IMFActivate** found=nullptr;UINT32 count=0;
 MFT_REGISTER_TYPE_INFO src{major,in},dst{major,out};
 HRESULT hr=MFTEnumEx(category,MFT_ENUM_FLAG_SYNCMFT|MFT_ENUM_FLAG_LOCALMFT|MFT_ENUM_FLAG_SORTANDFILTER,&src,&dst,&found,&count);
 std::fprintf(stdout,"MFT %s enumeration hr=0x%08lX count=%u\n",label,static_cast<unsigned long>(hr),count);
 if(SUCCEEDED(hr))for(UINT32 i=0;i<count;i++){
  WCHAR* name=nullptr;UINT32 len=0;
  if(SUCCEEDED(found[i]->GetAllocatedString(MFT_FRIENDLY_NAME_Attribute,&name,&len))){std::fprintf(stdout,"MFT candidate %ls\n",name);CoTaskMemFree(name);}
 }
 if(found){for(UINT32 i=0;i<count;i++)found[i]->Release();CoTaskMemFree(found);}
 check(hr,"MFT enumeration");
 // A zero enumeration is a diagnostic observation, not definitive proof that
 // all SinkWriter transforms are unavailable. Actual profile negotiation follows.
}
static ComPtr<IMFMediaType> type(){ComPtr<IMFMediaType> t;check(MFCreateMediaType(&t),"MFCreateMediaType");return t;}
static void media(IMFMediaType* t,const GUID& major,const GUID& subtype){
 check(t->SetGUID(MF_MT_MAJOR_TYPE,major),"set major");check(t->SetGUID(MF_MT_SUBTYPE,subtype),"set subtype");
}
static void video(IMFMediaType* t,bool output){
 media(t,MFMediaType_Video,output?MFVideoFormat_H264:MFVideoFormat_NV12);
 check(MFSetAttributeSize(t,MF_MT_FRAME_SIZE,W,H),"video size");
 check(MFSetAttributeRatio(t,MF_MT_FRAME_RATE,FPS,1),"video rate");
 check(MFSetAttributeRatio(t,MF_MT_PIXEL_ASPECT_RATIO,1,1),"video aspect");
 check(t->SetUINT32(MF_MT_INTERLACE_MODE,MFVideoInterlace_Progressive),"video progressive");
 if(output){
  check(t->SetUINT32(MF_MT_AVG_BITRATE,4000000),"video bit rate");
  // H.264 main profile, level left to installed MFT negotiation. No profile fallback.
  check(t->SetUINT32(MF_MT_MPEG2_PROFILE,77),"video profile");
 }else{
  check(t->SetUINT32(MF_MT_DEFAULT_STRIDE,W),"NV12 stride");
  check(t->SetUINT32(MF_MT_SAMPLE_SIZE,W*H*3/2),"NV12 bytes");
  check(t->SetUINT32(MF_MT_FIXED_SIZE_SAMPLES,TRUE),"NV12 fixed layout");
 }
}
static void audio(IMFMediaType* t,bool output){
 media(t,MFMediaType_Audio,output?MFAudioFormat_AAC:MFAudioFormat_PCM);
 check(t->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS,1),"audio mono");
 check(t->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND,RATE),"audio rate");
 check(t->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE,16),"audio sample bits");
 if(output){
  check(t->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND,12000),"AAC bit rate");
  check(t->SetUINT32(MF_MT_AAC_PAYLOAD_TYPE,0),"AAC payload");
 }else{
  check(t->SetUINT32(MF_MT_AUDIO_BLOCK_ALIGNMENT,2),"PCM block");
  check(t->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND,RATE*2),"PCM bytes/s");
  check(t->SetUINT32(MF_MT_ALL_SAMPLES_INDEPENDENT,TRUE),"PCM independent");
 }
}
static ComPtr<IMFSample> sample(const BYTE* data,DWORD bytes,LONGLONG time,LONGLONG duration){
 ComPtr<IMFMediaBuffer> buffer;ComPtr<IMFSample> s;
 check(MFCreateMemoryBuffer(bytes,&buffer),"media buffer");BYTE* dst=nullptr;
 DWORD max=0,used=0;check(buffer->Lock(&dst,&max,&used),"buffer lock");
 if(max<bytes){buffer->Unlock();need(false,"buffer capacity");}
 memcpy(dst,data,bytes);check(buffer->Unlock(),"buffer unlock");
 check(buffer->SetCurrentLength(bytes),"buffer length");
 check(MFCreateSample(&s),"create sample");check(s->AddBuffer(buffer.Get()),"add buffer");
 check(s->SetSampleTime(time),"sample timestamp");check(s->SetSampleDuration(duration),"sample duration");return s;
}
static void frame(std::vector<BYTE>& b,UINT32 i){
 // NV12 limited-range Y' marker bars exactly match independent crop geometry.
 std::fill(b.begin(),b.begin()+W*H,75);std::fill(b.begin()+W*H,b.end(),128);
 for(UINT32 bit=0;bit<13;bit++)for(UINT32 y=190;y<260;y++){
  auto begin=b.begin()+y*W+40+bit*40;std::fill(begin,begin+40,(i>>bit)&1?235:16);
 }
 // Additional spatially-moving nonmusical calibration shape.
 UINT32 left=(i*13)%1000;
 for(UINT32 y=380;y<520;y++){auto begin=b.begin()+y*W+left;std::fill(begin,begin+180,180);}
}
static int16_t pcm(UINT32 i){
 // Nonmusical diagnostic square-wave bursts, no external or protected material.
 const bool active=(i>=RATE&&i<RATE+RATE/4)||(i>=(SECONDS-1)*RATE&&i<(SECONDS-1)*RATE+RATE/4);
 return active?(i%48<24?11468:-11468):0;
}
int wmain(int argc,wchar_t** argv){
 if(argc!=2){std::fprintf(stderr,"Usage: mf-mp4-probe.exe new-candidate.mp4\n");return 2;}
 const std::filesystem::path target=std::filesystem::absolute(argv[1]);
 if(target.extension()!=L".mp4"||std::filesystem::exists(target)){std::fprintf(stderr,"FAIL new .mp4 destination required\n");return 2;}
 bool co=false,mf=false;started=std::chrono::steady_clock::now();
 try{
  check(CoInitializeEx(nullptr,COINIT_MULTITHREADED),"COM startup");co=true;
  check(MFStartup(MF_VERSION,MFSTARTUP_FULL),"Media Foundation startup");mf=true;
  enumerate(MFT_CATEGORY_VIDEO_ENCODER,MFMediaType_Video,MFVideoFormat_NV12,MFVideoFormat_H264,"video NV12->AVC");
  enumerate(MFT_CATEGORY_AUDIO_ENCODER,MFMediaType_Audio,MFAudioFormat_PCM,MFAudioFormat_AAC,"audio PCM->AAC");
  ComPtr<IMFAttributes> attrs;check(MFCreateAttributes(&attrs,4),"writer attributes");
  check(attrs->SetGUID(MF_TRANSCODE_CONTAINERTYPE,MFTranscodeContainerType_MPEG4),"MP4 container");
  check(attrs->SetUINT32(MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS,FALSE),"explicit software transform scope");
  check(attrs->SetUINT32(MF_SINK_WRITER_DISABLE_THROTTLING,TRUE),"explicit sample timing, no wall clock");
  ComPtr<IMFSinkWriter> writer;check(MFCreateSinkWriterFromURL(target.c_str(),nullptr,attrs.Get(),&writer),"create MP4 sink");
  DWORD vs=0,as=0;auto vo=type(),vi=type(),ao=type(),ai=type();video(vo.Get(),true);video(vi.Get(),false);audio(ao.Get(),true);audio(ai.Get(),false);
  check(writer->AddStream(vo.Get(),&vs),"H264 output negotiation");
  // The H.264 MFT documents this property as pre-SetOutputType. Supply
  // it through the initial SinkWriter encoder configuration, rather than
  // setting it after negotiation or rewriting any output timestamps.
  ComPtr<IMFAttributes> videoEncoding;check(MFCreateAttributes(&videoEncoding,1),"video encoder parameters");
  check(videoEncoding->SetUINT32(CODECAPI_AVEncMPVDefaultBPictureCount,0),"request B picture count zero");
  check(writer->SetInputMediaType(vs,vi.Get(),videoEncoding.Get()),"NV12 input negotiation with B picture count zero");
  check(writer->AddStream(ao.Get(),&as),"AAC output negotiation");
  check(writer->SetInputMediaType(as,ai.Get(),nullptr),"PCM input negotiation");
  check(writer->BeginWriting(),"begin exact negotiated format");
  // Observe the actual instantiated encoder before sending any media. No
  // post-negotiation SetValue: the encoder might already ignore this property.
  ComPtr<ICodecAPI> actualCodec;
  check(writer->GetServiceForStream(vs,GUID_NULL,__uuidof(ICodecAPI),reinterpret_cast<void**>(actualCodec.GetAddressOf())),"actual video encoder ICodecAPI");
  const auto supported=actualCodec->IsSupported(&CODECAPI_AVEncMPVDefaultBPictureCount);
  const auto modifiable=actualCodec->IsModifiable(&CODECAPI_AVEncMPVDefaultBPictureCount);
  std::printf("B picture API support=0x%08lX modifiable=0x%08lX requested=0\n",static_cast<unsigned long>(supported),static_cast<unsigned long>(modifiable));
  need(supported==S_OK,"actual video encoder B picture property unsupported");
  VARIANT minValue{},maxValue{},stepValue{};
  const auto range=actualCodec->GetParameterRange(&CODECAPI_AVEncMPVDefaultBPictureCount,&minValue,&maxValue,&stepValue);
  std::printf("B picture API range=0x%08lX types=%u,%u,%u",static_cast<unsigned long>(range),minValue.vt,maxValue.vt,stepValue.vt);
  if(SUCCEEDED(range)&&minValue.vt==VT_UI4&&maxValue.vt==VT_UI4&&stepValue.vt==VT_UI4)std::printf(" values=%lu,%lu,%lu",minValue.ulVal,maxValue.ulVal,stepValue.ulVal);
  std::printf("\n");VariantClear(&minValue);VariantClear(&maxValue);VariantClear(&stepValue);
  VARIANT configured{};const auto got=actualCodec->GetValue(&CODECAPI_AVEncMPVDefaultBPictureCount,&configured);
  const bool zero=got==S_OK&&configured.vt==VT_UI4&&configured.ulVal==0;
  std::printf("B picture API get=0x%08lX type=%u actual=%lu\n",static_cast<unsigned long>(got),configured.vt,configured.vt==VT_UI4?configured.ulVal:0ul);
  VariantClear(&configured);
  need(zero,"actual video encoder did not confirm B picture count zero before encoding");
  actualCodec.Reset();
  constexpr UINT32 BLOCK=960,TOTAL=RATE*SECONDS;std::vector<BYTE> pixels(W*H*3/2);std::vector<int16_t> words(BLOCK);
  UINT32 v=0,a=0;
  while(v<FRAMES||a<TOTAL){
   deadline();
   if(a==TOTAL||(v<FRAMES&&tick(v,FPS)<=tick(a,RATE))){
    frame(pixels,v);const auto t=tick(v,FPS),d=tick(v+1,FPS)-t;
    auto s=sample(pixels.data(),static_cast<DWORD>(pixels.size()),t,d);
    check(writer->WriteSample(vs,s.Get()),"write exact video frame");v++;
   }else{
    UINT32 n=std::min(BLOCK,TOTAL-a);for(UINT32 i=0;i<n;i++)words[i]=pcm(a+i);
    const auto t=tick(a,RATE),d=tick(a+n,RATE)-t;
    auto s=sample(reinterpret_cast<const BYTE*>(words.data()),n*2,t,d);
    check(writer->WriteSample(as,s.Get()),"write exact PCM block");a+=n;
   }
  }
  need(v==FRAMES&&a==TOTAL,"exact input counts");
  deadline();check(writer->Finalize(),"finalize MP4");writer.Reset();
  need(std::filesystem::is_regular_file(target)&&std::filesystem::file_size(target)>0&&std::filesystem::file_size(target)<=64*1024*1024,"output cap");
  std::printf("CANDIDATE_ONLY format=MP4 video=AVC audio=AAC width=%u height=%u framesSubmitted=%u audioSamplesSubmitted=%u duration100ns=%lld bytes=%llu\n",W,H,v,a,tick(v,FPS),static_cast<unsigned long long>(std::filesystem::file_size(target)));
  MFShutdown();mf=false;CoUninitialize();co=false;return 0;
 }catch(const std::exception& e){std::fprintf(stderr,"FAILED_OR_NOT_RUN %s\n",e.what());if(mf)MFShutdown();if(co)CoUninitialize();return 1;}
}
