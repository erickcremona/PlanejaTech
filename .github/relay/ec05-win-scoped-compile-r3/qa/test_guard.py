import unittest
from guard import check,REPO,REF,ACTOR,WORKFLOW,FILES
def fixture():
    m={'scope':'compile_only','repo':REPO,'ref':REF,'actor':ACTOR,'workflow':WORKFLOW,'nonce':'1'*32,'issued':100,'expires':200,'imageVersion':'20261213.340.1','files':{n:'2'*64 for n in FILES}}
    env={'GITHUB_ACTIONS':'true','GITHUB_REPOSITORY':REPO,'GITHUB_REPOSITORY_OWNER':ACTOR,'GITHUB_ACTOR':ACTOR,'GITHUB_TRIGGERING_ACTOR':ACTOR,'GITHUB_REF':REF,'GITHUB_EVENT_NAME':'push','GITHUB_RUN_ATTEMPT':'1','GITHUB_WORKFLOW_REF':WORKFLOW,'RUNNER_OS':'Windows','RUNNER_ARCH':'X64','RUNNER_ENVIRONMENT':'github-hosted','ImageOS':'win25-vs2026','ImageVersion':m['imageVersion'],'GITHUB_SHA':'3'*40}
    ev={'repository':{'full_name':REPO,'owner':{'login':ACTOR},'private':False,'visibility':'public'},'after':'3'*40,'head_commit':{'id':'3'*40},'sender':{'login':ACTOR},'ref':REF,'created':True,'deleted':False,'forced':False,'before':'0'*40}
    return env,ev,m,150,{'platform':'win32','machine':'AMD64','build':26100,'is64':True}
class Guard(unittest.TestCase):
    def test_valid(self):check(*fixture())
    def test_wrong_env(self):
        for k in ('GITHUB_ACTOR','GITHUB_REPOSITORY','GITHUB_RUN_ATTEMPT','GITHUB_EVENT_NAME','GITHUB_REF','RUNNER_ENVIRONMENT','RUNNER_ARCH','ImageOS','ImageVersion','GITHUB_SHA'):
            a=fixture();a[0][k]='bad'
            with self.assertRaises(ValueError):check(*a)
    def test_private_repo_and_old_branch(self):
        for k,v in [('private',True),('visibility','private')]:
            a=fixture();a[1]['repository'][k]=v
            with self.assertRaises(ValueError):check(*a)
        for k,v in [('before','4'*40),('created',False),('forced',True),('deleted',True)]:
            a=fixture();a[1][k]=v
            with self.assertRaises(ValueError):check(*a)
    def test_expired_and_extra_file(self):
        a=fixture()
        with self.assertRaises(ValueError):check(*a[:3],200,a[4])
        a[2]['files']['secret']='0'*64
        with self.assertRaises(ValueError):check(*a)
    def test_explicit_scope_closed_time_and_pin(self):
        for k,v in [('scope','reader'),('issued',True),('expires',1301),('imageVersion','20261213.394.1')]:
            a=fixture();a[2][k]=v
            with self.assertRaises(ValueError):check(*a)
    def test_sender_trigger_and_os(self):
        a=fixture();a[1]['sender']['login']='someone'
        with self.assertRaises(ValueError):check(*a)
        a=fixture();a[0]['GITHUB_TRIGGERING_ACTOR']='someone'
        with self.assertRaises(ValueError):check(*a)
        a=fixture();a[4]['machine']='ARM64'
        with self.assertRaises(ValueError):check(*a)
if __name__=='__main__':unittest.main()
