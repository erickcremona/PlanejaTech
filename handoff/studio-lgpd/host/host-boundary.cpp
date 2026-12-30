#include "coordinator.hpp"
#include <iostream>
#include <sstream>
#include <chrono>
#include <sys/file.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
using namespace lgpd;
static uint64_t ticks(){return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();}
static bool bind(std::istream& i,Binding& b){std::string mode; if(!(i>>mode>>b.session>>b.csrf>>b.origin>>b.release>>b.terms>>b.notice>>b.flow>>b.identity>>b.revision>>b.payload>>b.operation>>b.hostEpoch>>b.releaseCode>>b.releaseSource>>b.releaseScope>>b.termsVersion>>b.noticeVersion))return false;b.mode=mode=="new"?Mode::New:mode=="existing"?Mode::Existing:Mode::Repair;return mode=="new"||mode=="existing"||mode=="repair";}
// Host-only stable inode flock. Never unlinks, truncates or resets a lock.
class JournalLock{
 int dir_=-1,fd_=-1;std::string path_;
 static int nibble(char c){return c>='0'&&c<='9'?c-'0':c>='a'&&c<='f'?c-'a'+10:-1;}
 static bool owner(const struct stat& s,mode_t mode){return s.st_uid==geteuid()&&(s.st_mode&0777)==mode;}
 static bool same(const struct stat& a,const struct stat& b){return a.st_dev==b.st_dev&&a.st_ino==b.st_ino;}
 public:
 ~JournalLock(){if(fd_>=0)close(fd_);if(dir_>=0)close(dir_);}
 bool valid()const{
  if(dir_<0||fd_<0)return false;
  struct stat d{},p{},a{},b{};
  return fstat(dir_,&d)==0&&lstat(path_.c_str(),&p)==0&&S_ISDIR(d.st_mode)&&S_ISDIR(p.st_mode)&&owner(d,0700)&&same(d,p)&&
   fstat(fd_,&a)==0&&fstatat(dir_,".native-legal-instance.lock",&b,AT_SYMLINK_NOFOLLOW)==0&&S_ISREG(a.st_mode)&&S_ISREG(b.st_mode)&&owner(a,0600)&&owner(b,0600)&&a.st_nlink==1&&b.st_nlink==1&&a.st_size==0&&b.st_size==0&&same(a,b);
 }
 bool acquire(const std::string& hex){
  if(fd_>=0||dir_>=0||hex.empty()||hex.size()>2048||hex.size()%2)return false;
  std::string p;for(size_t i=0;i<hex.size();i+=2){int x=nibble(hex[i]),y=nibble(hex[i+1]);if(x<0||y<0||(!x&&!y))return false;p.push_back(char(x*16+y));}
  if(p.empty()||p[0]!='/')return false;
  int d=open(p.c_str(),O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);if(d<0)return false;
  struct stat ds{};if(fstat(d,&ds)||!S_ISDIR(ds.st_mode)||!owner(ds,0700)){close(d);return false;}
  int fd=openat(d,".native-legal-instance.lock",O_RDWR|O_CREAT|O_NOFOLLOW|O_CLOEXEC|O_NONBLOCK,0600);if(fd<0){close(d);return false;}
  struct stat fs{};if(fstat(fd,&fs)||!S_ISREG(fs.st_mode)||!owner(fs,0600)||fs.st_nlink!=1||fs.st_size!=0||flock(fd,LOCK_EX|LOCK_NB)!=0){close(fd);close(d);return false;}
  dir_=d;fd_=fd;path_=p;
  // File and containing directory are durable; kernel owns lock lifetime.
  return valid()&&fsync(fd_)==0&&fsync(dir_)==0;
 }
};
int main(){JournalLock journalLock;NativeBoundary n;auto ui=n.ui();auto node=n.node();std::string line; if(!ui.attach(1))return 2;std::cout<<"ready"<<std::endl;
 while(std::getline(std::cin,line)){if(line.size()>4096)return 3;std::istringstream in(line);std::string c,id,op,next;Binding b;bool result=false;in>>c;
  if(c=="lockJournal"&&in>>id&&!(in>>next))result=journalLock.acquire(id);
  else if(c=="journalLockValid"&&!(in>>next))result=journalLock.valid();
  else if(c=="begin"&&bind(in,b)&&in>>id&&!(in>>next))result=node.begin(b,id,ticks());
  else if(c=="reserve"&&bind(in,b)&&!(in>>next))result=node.reserve(b,ticks())==ReserveResult::Reserved;
  else if(c=="guard"&&bind(in,b)&&!(in>>next))result=node.guard(b,ticks());
  else if(c=="mark"&&in>>id>>op&&!(in>>next))result=(op=="1"||op=="0")&&ui.mark(id,1,op=="1",ticks());
  else if(c=="confirm"&&in>>id&&!(in>>next))result=ui.confirm(id,1,ticks()).result==NoticeResult::Authorized;
  else if(c=="cancel"&&in>>id&&!(in>>next))result=ui.cancel(id,1)!=CancelResult::Rejected;
  else if(c=="invalidate"&&in>>id&&!(in>>next))result=node.invalidate(id)!=CancelResult::Rejected;
  else if(c=="terminalStatus"&&in>>id&&!(in>>next)){auto r=node.terminalStatus(id);std::cout<<(r==TerminalOutcome::NotStarted?"not_started":r==TerminalOutcome::RolledBack?"rolled_back":r==TerminalOutcome::Committed?"committed":"none")<<std::endl;continue;}
  else if(c=="cancelResult"&&in>>id&&!(in>>next)){auto r=ui.cancel(id,1);std::cout<<(r==CancelResult::Acknowledged?"ack":r==CancelResult::Pending?"pending":"rejected")<<std::endl;continue;}
  else if(c=="finish"&&in>>id>>op&&!(in>>next))result=(op=="commit"||op=="rollback"||op=="unknown")&&node.finish(id,op=="commit"?Finish::CommitObserved:op=="rollback"?Finish::RollbackConfirmed:Finish::Uncertain);
  else if(c=="readback"&&in>>id>>op&&!(in>>next))result=(op=="1"||op=="0")&&node.readback(id,op=="1");
  else if(c=="close"&&!(in>>next)){ui.close(1);return 0;}
  std::cout<<(result?"yes":"no")<<std::endl;
 }return 0;}
