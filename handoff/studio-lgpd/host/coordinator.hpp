#pragma once
// PROSPECTIVE host-only C++17 coordinator. This file is not in the active app,
// not an APK and not registered as a JavaScriptInterface/N-API renderer API.
#include <algorithm>
#include <cstdint>
#include <mutex>
#include <optional>
#include <string>
#include <unordered_set>
namespace lgpd {
enum class Mode{Existing,New,Repair};
enum class State{Idle,Pending,Granted,Reserved,AwaitRollback,Committing,AwaitReadback,Committed,NotCommitted,Unknown};
enum class ReserveResult{Reserved,Denied};
enum class CancelResult{Rejected,Acknowledged,Pending};
enum class Finish{CommitObserved,RollbackConfirmed,Uncertain};
enum class TerminalOutcome{None,NotStarted,RolledBack,Committed};
// All fields established by the authenticated native composition and trusted
// Node backend. Never use UA, HTML or renderer-supplied claims as authority.
// payload is the SHA256 of the full normalized canonical authorized payload;
// session and csrf are private digests. No secret or grant is returned.
struct Binding{Mode mode;std::string session,csrf,origin,release,terms,notice,flow,identity;uint64_t revision;std::string payload,operation;uint64_t hostEpoch,releaseCode;std::string releaseSource,releaseScope,termsVersion,noticeVersion;};
class Coordinator {
 mutable std::mutex mu_;State state_=State::Idle;std::optional<Binding> bound_;
 std::string challenge_,terminalOperation_;TerminalOutcome terminalOutcome_=TerminalOutcome::None;
 // Bounded process-memory anti-replay history; never serialized or logged.
 std::unordered_set<std::string> seenChallenges_,seenOperations_;uint64_t host_=0,issued_=0,lastTime_=0;bool resumed_=false,checked_=false;
 static bool hexDigest(const std::string& s,size_t n){return s.size()==n&&std::all_of(s.begin(),s.end(),[](unsigned char c){return(c>='0'&&c<='9')||(c>='a'&&c<='f');});}
 static bool hash(const std::string& s){return hexDigest(s,64);}
 static bool small(const std::string& s){return !s.empty()&&s.size()<=256;}
 static bool valid(const Binding& b){
  return hash(b.session)&&hash(b.csrf)&&hash(b.terms)&&hash(b.notice)&&hash(b.payload)&&small(b.origin)&&small(b.release)&&small(b.flow)&&small(b.identity)&&small(b.operation)&&b.hostEpoch&&
   b.releaseCode>0&&b.releaseCode<=2100000000&&hexDigest(b.releaseSource,40)&&hash(b.releaseScope)&&small(b.termsVersion)&&b.termsVersion.size()<=32&&small(b.noticeVersion)&&b.noticeVersion.size()<=32&&b.identity=="teacher_profile:1"&&((b.mode==Mode::New&&b.revision==0)||((b.mode==Mode::Existing||b.mode==Mode::Repair)&&b.revision>0));
 }
 static bool same(const Binding& a,const Binding& b){return a.mode==b.mode&&a.session==b.session&&a.csrf==b.csrf&&a.origin==b.origin&&a.release==b.release&&a.terms==b.terms&&a.notice==b.notice&&a.flow==b.flow&&a.identity==b.identity&&a.revision==b.revision&&a.payload==b.payload&&a.operation==b.operation&&a.hostEpoch==b.hostEpoch&&a.releaseCode==b.releaseCode&&a.releaseSource==b.releaseSource&&a.releaseScope==b.releaseScope&&a.termsVersion==b.termsVersion&&a.noticeVersion==b.noticeVersion;}
 bool terminal()const{return state_==State::Idle||state_==State::Committed||state_==State::NotCommitted;}
 bool live(uint64_t epoch)const{return resumed_&&epoch==host_;}
 bool matching(const std::string& op)const{return bound_&&bound_->operation==op;}
 void complete(State terminalState){
  terminalOperation_=bound_?bound_->operation:std::string{};
  terminalOutcome_=terminalState==State::Committed?TerminalOutcome::Committed:(state_==State::Pending||state_==State::Granted)?TerminalOutcome::NotStarted:TerminalOutcome::RolledBack;
  bound_.reset();challenge_.clear();checked_=false;state_=terminalState;
 }
 bool fresh(uint64_t now){if(now<lastTime_||now<issued_||now-issued_>=300000)return false;lastTime_=now;return true;}
 CancelResult revoke(){
  switch(state_){
   case State::Pending:case State::Granted:complete(State::NotCommitted);return CancelResult::Acknowledged; // No transaction reserved.
   case State::Reserved:checked_=false;state_=State::AwaitRollback;return CancelResult::Pending;
   case State::AwaitRollback:case State::Committing:case State::AwaitReadback:case State::Unknown:return CancelResult::Pending;
   default:return CancelResult::Rejected;
  }
 }
 bool validGesture(const std::string& id,uint64_t generation,uint64_t now){
  if(state_!=State::Pending||!live(generation)||id!=challenge_)return false;
  if(!fresh(now)){complete(State::NotCommitted);return false;}return true;
 }
public:
 Coordinator()=default;Coordinator(const Coordinator&)=delete;Coordinator& operator=(const Coordinator&)=delete;
 // Host-only lifecycle. A newer Activity can attach only after prior active
 // operation reaches an authoritative terminal; unknown cannot be reset.
 bool attach(uint64_t epoch){std::lock_guard<std::mutex> l(mu_);if(!epoch||epoch<=host_||!terminal())return false;host_=epoch;resumed_=true;return true;}
 // Node-only entry: the challenge ID is minted by trusted backend CSPRNG;
 // this lab accepts an injected opaque ID and never creates a weak RNG.
 bool begin(const Binding& b,const std::string& id,uint64_t now){std::lock_guard<std::mutex> l(mu_);if(!terminal()||!live(b.hostEpoch)||!valid(b)||!hash(id)||seenChallenges_.size()>=1024||seenOperations_.size()>=1024||seenChallenges_.count(id)||seenOperations_.count(b.operation))return false;seenChallenges_.insert(id);seenOperations_.insert(b.operation);bound_=b;challenge_=id;issued_=lastTime_=now;checked_=false;state_=State::Pending;return true;}
 // Java/JNI private explicit accessible checkbox and confirm events only.
 // A JS click/autofill callback must NEVER map to these methods.
 bool mark(const std::string& id,uint64_t epoch,bool selected,uint64_t now){std::lock_guard<std::mutex> l(mu_);if(!validGesture(id,epoch,now))return false;checked_=selected;return true;}
 bool confirm(const std::string& id,uint64_t epoch,uint64_t now){std::lock_guard<std::mutex> l(mu_);if(!validGesture(id,epoch,now)||!checked_)return false;checked_=false;state_=State::Granted;return true;}
 // Node thread only. No grant/nonce is returned to the renderer; this
 // single transition reserves the in-memory authorization for exact payload.
 ReserveResult reserve(const Binding& b,uint64_t now){std::lock_guard<std::mutex> l(mu_);if(state_!=State::Granted)return ReserveResult::Denied;if(!bound_||!live(b.hostEpoch)||!same(*bound_,b)||!fresh(now)){complete(State::NotCommitted);return ReserveResult::Denied;}state_=State::Reserved;return ReserveResult::Reserved;}
 // The synchronous SQLite transaction calls the guard immediately before
 // COMMIT. Mutex is held only across short state compare/set; no callback.
 // Guard's success is NOT an acceptance receipt.
 bool guard(const Binding& b,uint64_t now){std::lock_guard<std::mutex> l(mu_);if(state_!=State::Reserved)return false;if(!bound_||!live(b.hostEpoch)||!same(*bound_,b)||!fresh(now)){state_=State::AwaitRollback;return false;}state_=State::Committing;return true;}
 // Explicit dialog cancellation is scoped to that exact challenge and host.
 // A delayed callback from an earlier modal in the same Activity is inert.
 CancelResult cancel(const std::string& id,uint64_t epoch){std::lock_guard<std::mutex> l(mu_);if(!live(epoch)||!bound_||id!=challenge_)return CancelResult::Rejected;return revoke();}
 // Node-authoritative invalidation after a verified revision mutation.
 CancelResult invalidate(const std::string& op){std::lock_guard<std::mutex> l(mu_);if(!matching(op))return CancelResult::Rejected;return revoke();}
 CancelResult close(uint64_t epoch){std::lock_guard<std::mutex> l(mu_);if(!live(epoch))return CancelResult::Rejected;resumed_=false;return revoke();}
 // Node-only actual transaction outcome, never browser claims. An ambiguous
 // exception or possible commit is unknown; no retry from absence of rows.
 bool finish(const std::string& op,Finish result){std::lock_guard<std::mutex> l(mu_);if(!matching(op))return false;
  if(result==Finish::CommitObserved&&state_==State::Committing){state_=State::AwaitReadback;return true;}
  if((state_==State::Reserved||state_==State::AwaitRollback||state_==State::Committing)&&result==Finish::RollbackConfirmed){complete(State::NotCommitted);return true;}
  if((state_==State::Reserved||state_==State::AwaitRollback||state_==State::Committing)&&result==Finish::Uncertain){state_=State::Unknown;return true;}return false;
 }
 // completeReadback is the trusted Node verifier's *already established*
 // AN03-S8 outcome, not a raw UI bool; this lab does not duplicate the
 // historical SQLite verifier nor authorize unknown recovery after restart.
 bool readback(const std::string& op,bool completeReadback){std::lock_guard<std::mutex> l(mu_);if(!matching(op)||(state_!=State::AwaitReadback&&state_!=State::Unknown))return false;if(!completeReadback){state_=State::Unknown;return false;}complete(State::Committed);return true;}
 // Diagnostic-only state does not expose binding, grant, nonce or payload.
 TerminalOutcome terminalStatus(const std::string& op)const{std::lock_guard<std::mutex> l(mu_);return op==terminalOperation_?terminalOutcome_:TerminalOutcome::None;}
 State state()const{std::lock_guard<std::mutex> l(mu_);return state_;}
};
// The only renderer-facing result shape. It deliberately has no authority;
// forged notices are harmless because Node reserves the private coordinator.
enum class NoticeResult{Denied,Authorized};
struct RendererNotice{std::string challenge;NoticeResult result;};
class NativeBoundary {
 Coordinator core_;
public:
 class UiPort {
  Coordinator& c_;explicit UiPort(Coordinator& c):c_(c){}friend class NativeBoundary;
 public:
  bool attach(uint64_t epoch){return c_.attach(epoch);}
  bool mark(const std::string& id,uint64_t epoch,bool selected,uint64_t now){return c_.mark(id,epoch,selected,now);}
  RendererNotice confirm(const std::string& id,uint64_t epoch,uint64_t now){return {id,c_.confirm(id,epoch,now)?NoticeResult::Authorized:NoticeResult::Denied};}
  CancelResult cancel(const std::string& id,uint64_t epoch){return c_.cancel(id,epoch);}
  CancelResult close(uint64_t epoch){return c_.close(epoch);}
 };
 class NodePort {
  Coordinator& c_;explicit NodePort(Coordinator& c):c_(c){}friend class NativeBoundary;
 public:
  bool begin(const Binding& b,const std::string& id,uint64_t now){return c_.begin(b,id,now);}
  ReserveResult reserve(const Binding& b,uint64_t now){return c_.reserve(b,now);}
  bool guard(const Binding& b,uint64_t now){return c_.guard(b,now);}
  CancelResult invalidate(const std::string& op){return c_.invalidate(op);}
  bool finish(const std::string& op,Finish f){return c_.finish(op,f);}
  bool readback(const std::string& op,bool verified){return c_.readback(op,verified);}
  TerminalOutcome terminalStatus(const std::string& op){return c_.terminalStatus(op);}
 };
 // Composition constructs these ports in native process memory. UI callbacks
 // never hold NodePort; backend calls never receive UiPort. No port/handle
 // is registered in a WebView or renderer. A real JNI/Node-API adapter must
 // preserve these boundaries and demonstrate they are not exposed to HTML.
 UiPort ui(){return UiPort(core_);}NodePort node(){return NodePort(core_);}
};
}
