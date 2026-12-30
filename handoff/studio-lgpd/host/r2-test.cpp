#include "coordinator.hpp"
#include <atomic>
#include <cstdlib>
#include <iostream>
#include <thread>
#include <type_traits>
#include <vector>
using namespace lgpd;
static void require(bool v,const char* why){if(!v){std::cerr<<"FAIL "<<why<<'\n';std::exit(1);}}
static std::string hex(char c){return std::string(64,c);}
static Binding input(Mode m=Mode::New){return {m,hex('a'),hex('b'),"http://127.0.0.1:48123","release-qa-r17",hex('c'),hex('d'),"flow-profile","teacher_profile:1",m==Mode::New?0u:9u,hex('e'),"operation-qa",1,100017,std::string(40,'a'),hex('b'),"0.1","0.1"};}
static bool grant(Coordinator& c,Binding b,std::string id,uint64_t now=10){return c.begin(b,id,now)&&c.mark(id,b.hostEpoch,true,now+1)&&c.confirm(id,b.hostEpoch,now+2);}
static void groups(){
 for(auto mode:{Mode::Existing,Mode::New,Mode::Repair}){
  Coordinator c;auto b=input(mode);require(c.attach(1),"attach host");require(grant(c,b,hex('1')),"actual native OFF/ON/confirm yields one grant");require(c.reserve(b,13)==ReserveResult::Reserved,"matching exact binding reserves");require(c.reserve(b,13)==ReserveResult::Denied,"single reserve");require(c.guard(b,14),"guard succeeds");require(c.cancel(hex('1'),1)==CancelResult::Pending,"cancel after guard not ack");require(c.finish(b.operation,Finish::CommitObserved),"actual commit result accepted");require(c.state()==State::AwaitReadback,"commit not UI success before readback");require(!c.begin(b,hex('2'),15),"readback pending blocks new gesture");require(c.readback(b.operation,false)==false,"partial readback not success");require(c.state()==State::Unknown,"partial readback unknown");require(!c.begin(b,hex('3'),16),"unknown blocks retry");require(c.readback(b.operation,true),"complete readback confirms receipt");require(c.state()==State::Committed,"committed receipt");require(c.reserve(b,17)==ReserveResult::Denied,"no replay after commit");
 }
 std::cout<<"PASS existing/new/repair, single use and full readback barrier\n";
}
static void gestures(){
 Coordinator c;auto b=input();require(c.attach(1),"attach");require(c.begin(b,hex('1'),100),"begin pending");require(!c.confirm(hex('1'),1,101),"confirm OFF denied");require(!c.mark(hex('2'),1,true,101),"wrong challenge denied");require(c.mark(hex('1'),1,true,101),"explicit on");require(c.mark(hex('1'),1,false,102),"explicit off");require(!c.confirm(hex('1'),1,103),"OFF after ON denies");require(c.mark(hex('1'),1,true,104)&&c.confirm(hex('1'),1,105),"new explicit on and confirm");require(!c.confirm(hex('1'),1,106),"confirm replay denied");require(c.cancel(hex('1'),1)==CancelResult::Acknowledged,"unreserved cancel ack");require(c.reserve(b,107)==ReserveResult::Denied,"revoked grant denied");
 Coordinator d;require(d.attach(1),"attach");require(d.begin(b,hex('2'),0),"begin expiry");require(!d.mark(hex('2'),1,true,300000),"TTL expired");require(d.state()==State::NotCommitted,"expiry before reserve terminal");require(d.attach(2),"new host");b.hostEpoch=2;require(!d.begin(b,hex('3'),300001),"expired operation cannot be reused");b.operation="new-operation-qa";require(!d.begin(b,hex('2'),300001),"expired challenge cannot be reused");require(d.begin(b,hex('3'),300001),"new operation and explicit gesture");require(!d.mark(hex('3'),1,true,300002),"old epoch rejected");require(d.close(2)==CancelResult::Acknowledged,"close pending cancels");require(!d.confirm(hex('3'),2,300003),"close invalidates");
 Coordinator history;auto x=input();require(history.attach(1)&&grant(history,x,hex('a')),"first unique operation");require(history.cancel(hex('a'),1)==CancelResult::Acknowledged,"first terminal cancel");auto y=x;y.operation="second-operation-qa";require(grant(history,y,hex('b')),"second unique operation");require(history.cancel(hex('b'),1)==CancelResult::Acknowledged,"second terminal cancel");require(!history.begin(x,hex('c'),20),"older operation cannot be replayed after intervening operation");y.operation="third-operation-qa";require(!history.begin(y,hex('a'),20),"older challenge cannot be replayed after intervening operation");
 std::cout<<"PASS OFF/ON/OFF, wrong id, stale epoch, expiry, close and historical replay\n";
}
static void bindings(){
 const auto good=input(Mode::Repair);
 std::vector<Binding> wrong(18,good);wrong[0].mode=Mode::Existing;wrong[1].session=hex('f');wrong[2].csrf=hex('f');wrong[3].origin="http://127.0.0.1:48200";wrong[4].release="other";wrong[5].terms=hex('f');wrong[6].notice=hex('f');wrong[7].flow="other";wrong[8].identity="other";wrong[9].revision=10;wrong[10].payload=hex('f');wrong[11].operation="other";wrong[12].hostEpoch=2;wrong[13].releaseCode++;wrong[14].releaseSource=std::string(40,'f');wrong[15].releaseScope=hex('f');wrong[16].termsVersion="0.2";wrong[17].noticeVersion="0.2";
 for(auto x:wrong){Coordinator c;require(c.attach(1),"attach");require(grant(c,good,hex('1')),"grant");require(c.reserve(x,13)==ReserveResult::Denied,"changed binding denies");require(c.reserve(good,14)==ReserveResult::Denied,"wrong context revokes grant rather than fallback");}
 Coordinator c;require(c.attach(1)&&grant(c,good,hex('2')),"granted");require(c.reserve(good,13)==ReserveResult::Reserved,"reserve");auto bad=good;bad.payload=hex('f');require(!c.guard(bad,14),"final recheck exact payload");require(c.state()==State::AwaitRollback,"bad final guard requires rollback proof");require(c.finish(good.operation,Finish::RollbackConfirmed),"terminal negative proof");require(c.state()==State::NotCommitted,"rollback acknowledged");
 std::cout<<"PASS full binding mutations and final guard recheck\n";
}
static void races(){
 int guardWins=0,cancelWins=0;for(int i=0;i<200;i++){
  Coordinator c;auto b=input();require(c.attach(1)&&grant(c,b,hex('1')),"grant");require(c.reserve(b,13)==ReserveResult::Reserved,"reserve");
  std::atomic<bool> start{false};bool guard=false;CancelResult cancel=CancelResult::Rejected;
  std::thread a([&]{while(!start.load(std::memory_order_acquire))std::this_thread::yield();guard=c.guard(b,14);});
  std::thread z([&]{while(!start.load(std::memory_order_acquire))std::this_thread::yield();cancel=c.cancel(hex('1'),1);});
  start.store(true,std::memory_order_release);a.join();z.join();require(cancel==CancelResult::Pending,"reserved/committing always pending cancel");
  if(guard){guardWins++;require(c.state()==State::Committing,"guard winner not commit");require(c.finish(b.operation,Finish::CommitObserved),"commit observed");require(c.readback(b.operation,true),"full readback");require(c.state()==State::Committed,"late cancel never deletes receipt");}
  else{cancelWins++;require(c.state()==State::AwaitRollback,"cancel winner requires rollback");require(c.finish(b.operation,Finish::RollbackConfirmed),"rollback ack");require(c.state()==State::NotCommitted,"only confirmed rollback negative");}
 }
 Coordinator c;auto b=input();require(c.attach(1)&&grant(c,b,hex('3'))&&c.reserve(b,13)==ReserveResult::Reserved&&c.guard(b,14),"guard");require(c.finish(b.operation,Finish::Uncertain),"uncertain");require(c.state()==State::Unknown,"unknown");require(!c.begin(b,hex('4'),15),"new attempt blocked");require(c.cancel(hex('3'),1)==CancelResult::Pending,"no fake refusal");require(!c.readback(b.operation,false),"absence incomplete");require(c.state()==State::Unknown,"absence not negative");
 std::cout<<"PASS actual 200 two-thread cancel/guard races; guard="<<guardWins<<" cancel="<<cancelWins<<", unknown fail closed\n";
}
template<class T,class=void>struct HasReserve:std::false_type{};
template<class T>struct HasReserve<T,std::void_t<decltype(std::declval<T&>().reserve(std::declval<Binding>(),0))>>:std::true_type{};
template<class T,class=void>struct HasConfirm:std::false_type{};
template<class T>struct HasConfirm<T,std::void_t<decltype(std::declval<T&>().confirm(std::string{},0,0))>>:std::true_type{};
static void ports(){
 static_assert(!HasReserve<RendererNotice>::value&&!HasConfirm<RendererNotice>::value);
 static_assert(!HasReserve<NativeBoundary::UiPort>::value&&!HasConfirm<NativeBoundary::NodePort>::value);
 static_assert(!std::is_constructible_v<NativeBoundary::UiPort,RendererNotice>);
 static_assert(!std::is_constructible_v<NativeBoundary::NodePort,RendererNotice>);
 NativeBoundary native;auto ui=native.ui();auto node=native.node();auto b=input();require(ui.attach(1),"native host");require(node.begin(b,hex('1'),10),"trusted backend challenge");
 RendererNotice spoof{hex('1'),NoticeResult::Authorized};require(spoof.result==NoticeResult::Authorized,"renderer may forge notification");require(node.reserve(b,11)==ReserveResult::Denied,"forged notice is never authority");
 auto off=ui.confirm(hex('1'),1,12);require(off.result==NoticeResult::Denied,"native checkbox initially OFF");require(ui.mark(hex('1'),1,true,13),"explicit native checkbox");auto on=ui.confirm(hex('1'),1,14);require(on.challenge==hex('1')&&on.result==NoticeResult::Authorized,"notification only signals challenge/result");
 require(node.reserve(b,15)==ReserveResult::Reserved,"only private native grant reserves");require(ui.close(1)==CancelResult::Pending,"actual teardown must wait for rollback");require(!node.guard(b,16),"closed host fails guard");require(node.finish(b.operation,Finish::RollbackConfirmed),"confirmed rollback");
 std::cout<<"PASS typed authority split; renderer notice is untrusted and cannot reserve\n";
}
static void staleExplicitCancel(){
 NativeBoundary native;auto ui=native.ui();auto node=native.node();auto a=input();require(ui.attach(1),"same Activity attaches once");
 const auto challengeA=hex('a'),challengeB=hex('b');require(node.begin(a,challengeA,10)&&ui.mark(challengeA,1,true,11),"A pending");require(ui.confirm(challengeA,1,12).result==NoticeResult::Authorized,"A granted");require(ui.cancel(challengeA,1)==CancelResult::Acknowledged,"A completed cancellation");
 auto b=a;b.operation="operation-b-qa";require(node.begin(b,challengeB,20)&&ui.mark(challengeB,1,true,21),"B new challenge same Activity");require(ui.confirm(challengeB,1,22).result==NoticeResult::Authorized,"B granted");
 // Callback captures its exact native dialog challenge; same Activity epoch
 // is insufficient authority for cancelling a subsequent dialog.
 require(ui.cancel(challengeA,1)==CancelResult::Rejected,"stale explicit cancel A must not revoke B");
 require(node.reserve(b,23)==ReserveResult::Reserved,"B remains eligible after stale explicit cancel");
 require(ui.cancel(challengeA,1)==CancelResult::Rejected,"stale A cannot revoke reserved B");require(ui.cancel(challengeB,2)==CancelResult::Rejected,"wrong epoch cannot revoke reserved B");
 require(node.guard(b,24),"B guard");require(ui.cancel(challengeA,1)==CancelResult::Rejected,"stale A cannot mark committing B pending");require(node.finish(b.operation,Finish::CommitObserved)&&node.readback(b.operation,true),"B complete after full readback");
 // Also reproduce when A ended by successful COMMIT/full readback rather
 // than cancellation. Its callback must not affect a fresh pending B.
 NativeBoundary other;auto ui2=other.ui();auto node2=other.node();auto m=input();require(ui2.attach(1)&&node2.begin(m,challengeA,10)&&ui2.mark(challengeA,1,true,11),"A2 pending");require(ui2.confirm(challengeA,1,12).result==NoticeResult::Authorized,"A2 granted");require(node2.reserve(m,13)==ReserveResult::Reserved&&node2.guard(m,14)&&node2.finish(m.operation,Finish::CommitObserved)&&node2.readback(m.operation,true),"A2 committed");m.operation="operation-b2-qa";require(node2.begin(m,challengeB,20),"B2 pending after committed A");require(ui2.cancel(challengeA,1)==CancelResult::Rejected,"stale A2 cannot cancel pending B2");require(ui2.mark(challengeB,1,true,21)&&ui2.confirm(challengeB,1,22).result==NoticeResult::Authorized,"B2 remains confirmable");require(ui2.close(1)==CancelResult::Acknowledged,"real lifecycle close still revokes current B2 before reserve");require(node2.reserve(m,23)==ReserveResult::Denied,"closed host cannot reserve B2");
 std::cout<<"PASS stale explicit cancellation rejected within same Activity; B remains authorized\n";
}
int main(){groups();gestures();bindings();races();ports();staleExplicitCancel();std::cout<<"6/6 groups passed; native in-process lab only\n";}
