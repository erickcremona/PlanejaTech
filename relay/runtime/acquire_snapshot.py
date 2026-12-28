"""Controlled InRelease HTTPS acquisition helper for a future trusted runner.
Unit tests use fake response objects only. No network request on import."""
import hashlib,re,ssl,urllib.request,datetime as dt,time
from acquisition_receipt import uri,SUITES
from package_preflight import need as require
# Official Ubuntu archive signing keys, see https://wiki.ubuntu.com/Security/FAQ.
UBUNTU_SIGNERS=('f6ecb3762474eda9d21b7022871920d1991bc93c','790bc7277767219c42c86f933b4fe6acc0b21f32')
def validsig_fingerprint(status):
 records=[]
 for line in status.splitlines():
  if not line.startswith('[GNUPG:] '):continue
  fields=line[len('[GNUPG:] '):].split()
  if not fields:continue
  require(fields[0] not in {'BADSIG','ERRSIG','REVKEYSIG','EXPKEYSIG','EXPSIG','NO_PUBKEY','FAILURE'},'gpg_failed_status')
  if fields[0]=='VALIDSIG':
   require(len(fields)>=3 and re.fullmatch(r'[A-Fa-f0-9]{40,64}',fields[1]),'gpg_status')
   records.append(fields[1].lower())
 require(len(records)==1 and records[0] in UBUNTU_SIGNERS,'archive_signer')
 return records[0]
def read_response(response,requested,cap=2*1024**2):
 require(type(cap) is int and 0<cap<=2*1024**2,'response_cap')
 require(requested in {uri(suite) for suite in SUITES} and response.geturl()==requested and response.status==200,'transport_response_mismatch')
 length=response.headers.get('Content-Length')
 if length is not None:require(isinstance(length,str) and re.fullmatch(r'[0-9]{1,10}',length) and 0<int(length)<=cap,'response_length')
 data=bytearray();deadline=time.monotonic()+60
 while True:
  require(time.monotonic()<=deadline,'response_timeout')
  b=response.read(min(65536,cap+1-len(data)))
  if not b:break
  data.extend(b);require(len(data)<=cap,'response_cap')
 require(len(data)>0 and (length is None or int(length)==len(data)),'response_length_mismatch')
 raw=bytes(data)
 return raw,{'requested_https_uri':requested,'effective_https_uri':response.geturl(),'http_status':200,'redirect_count':0,'inrelease_bytes':len(raw),'inrelease_sha256':hashlib.sha256(raw).hexdigest()}
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs):return None
def fetch_inrelease(suite,ca_bundle='/etc/ssl/certs/ca-certificates.crt'):
 # Trusted isolated controller only. Does not bypass configured proxies.
 requested=uri(suite)
 ctx=ssl.create_default_context(cafile=ca_bundle)
 require(ctx.check_hostname and ctx.verify_mode==ssl.CERT_REQUIRED,'tls_disabled')
 opener=urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx),NoRedirect())
 req=urllib.request.Request(requested,headers={'Accept':'application/octet-stream','Accept-Encoding':'identity','User-Agent':'EC05-bounded-preflight'})
 with opener.open(req,timeout=30) as response:
  require(response.headers.get('Content-Encoding','identity').lower()=='identity','response_encoding')
  raw,record=read_response(response,requested)
 record.update({'suite':suite,'tls_cert_verified':True,'acquired_at':dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')})
 return raw,record
