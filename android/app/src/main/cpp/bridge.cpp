#include <jni.h>
#include <node.h>
#include <node_api.h>
#include <string>
#include <vector>
#include <cstring>
#include <algorithm>
#include <cstdlib>
#include <sys/stat.h>

static JavaVM* vm=nullptr;
static jclass vault=nullptr;
extern "C" JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* javaVm, void*) {
 vm=javaVm; JNIEnv* env=nullptr;
 if(vm->GetEnv(reinterpret_cast<void**>(&env),JNI_VERSION_1_6)!=JNI_OK)return JNI_ERR;
 jclass local=env->FindClass("br/com/planejatech/homologacao/Vault");if(!local)return JNI_ERR;
 vault=static_cast<jclass>(env->NewGlobalRef(local));env->DeleteLocalRef(local);return vault?JNI_VERSION_1_6:JNI_ERR;
}
static void secureEnv(const std::string& home) {
 umask(0077);setenv("HOME",home.c_str(),1);setenv("TMPDIR",home.c_str(),1);unsetenv("NODE_OPTIONS");unsetenv("NODE_TLS_REJECT_UNAUTHORIZED");unsetenv("NODE_USE_ENV_PROXY");
}
static std::string str(JNIEnv* env,jstring val){const char* p=env->GetStringUTFChars(val,nullptr);if(!p)return {};std::string s(p);env->ReleaseStringUTFChars(val,p);return s;}
extern "C" JNIEXPORT jint JNICALL Java_br_com_planejatech_homologacao_MainActivity_startNode(JNIEnv* env,jclass,jstring script,jstring data,jstring handoff,jstring mode,jstring lib,jstring home,jint versionCode,jstring versionName,jstring releaseSource){
 secureEnv(str(env,home));std::vector<std::string> strings={"node",str(env,script),str(env,data),str(env,handoff),str(env,mode),str(env,lib),std::to_string(versionCode),str(env,versionName),str(env,releaseSource)};
 std::vector<char> bytes;size_t size=0;for(auto& s:strings)size+=s.size()+1;bytes.reserve(size);std::vector<char*> args;for(auto& s:strings){auto offset=bytes.size();bytes.insert(bytes.end(),s.begin(),s.end());bytes.push_back('\0');args.push_back(bytes.data()+offset);}args.push_back(nullptr);return node::Start(static_cast<int>(strings.size()),args.data());
}
static napi_value crypt(napi_env env,napi_callback_info info,const char* method){
 size_t argc=1,length=0; napi_value input,result;void* bytes=nullptr;
 if(napi_get_cb_info(env,info,&argc,&input,nullptr,nullptr)!=napi_ok||argc!=1||napi_get_buffer_info(env,input,&bytes,&length)!=napi_ok||length==0||length>32768){napi_throw_error(env,nullptr,"credential_protection_unavailable");return nullptr;}
 JNIEnv* j=nullptr;bool attached=false;auto status=vm->GetEnv(reinterpret_cast<void**>(&j),JNI_VERSION_1_6);if(status==JNI_EDETACHED){if(vm->AttachCurrentThread(&j,nullptr)!=JNI_OK){napi_throw_error(env,nullptr,"credential_protection_unavailable");return nullptr;}attached=true;}
 if(!j){napi_throw_error(env,nullptr,"credential_protection_unavailable");return nullptr;}
 jbyteArray source=j->NewByteArray(static_cast<jsize>(length));jbyteArray out=nullptr;
 if(source){j->SetByteArrayRegion(source,0,static_cast<jsize>(length),static_cast<jbyte*>(bytes));auto mid=j->GetStaticMethodID(vault,method,"([B)[B");if(mid&&!j->ExceptionCheck())out=static_cast<jbyteArray>(j->CallStaticObjectMethod(vault,mid,source));}
 bool ok=!j->ExceptionCheck()&&out; if(j->ExceptionCheck())j->ExceptionClear();
 if(ok){jsize count=j->GetArrayLength(out);std::vector<jbyte> dst(count);j->GetByteArrayRegion(out,0,count,dst.data());ok=count>0&&count<=32768&&!j->ExceptionCheck()&&napi_create_buffer_copy(env,count,dst.data(),nullptr,&result)==napi_ok;std::fill(dst.begin(),dst.end(),0);j->SetByteArrayRegion(out,0,count,dst.data());}
 if(source){std::vector<jbyte> zero(length,0);j->SetByteArrayRegion(source,0,length,zero.data());j->DeleteLocalRef(source);}if(out)j->DeleteLocalRef(out);if(j->ExceptionCheck())j->ExceptionClear();if(attached)vm->DetachCurrentThread();
 if(!ok){napi_throw_error(env,nullptr,"credential_protection_unavailable");return nullptr;}return result;
}
static napi_value protect(napi_env e,napi_callback_info i){return crypt(e,i,"protect");}
static napi_value unprotect(napi_env e,napi_callback_info i){return crypt(e,i,"unprotect");}
NAPI_MODULE_INIT(){napi_property_descriptor p[]={{"protect",nullptr,protect,nullptr,nullptr,nullptr,napi_default,nullptr},{"unprotect",nullptr,unprotect,nullptr,nullptr,nullptr,napi_default,nullptr}};if(napi_define_properties(env,exports,2,p)!=napi_ok)return nullptr;return exports;}
