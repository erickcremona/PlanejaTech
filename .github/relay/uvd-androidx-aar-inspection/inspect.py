import sys,os,io,re,json,zipfile,stat,hashlib,struct,xml.etree.ElementTree as ET, pathlib, tempfile
SHA='f15a0bd7d51f4bb8dffdd3a2cf5829f9a7de9ad4ba2682fa85d619032050581f'
TARGETS={
'androidx/webkit/WebViewCompat':{'addWebMessageListener','removeWebMessageListener'},
'androidx/webkit/WebViewCompat$WebMessageListener':{'onPostMessage'},
'androidx/webkit/WebViewFeature':{'isFeatureSupported','WEB_MESSAGE_LISTENER'},
'androidx/webkit/WebMessageCompat':{'getData','getType'},
'androidx/webkit/JavaScriptReplyProxy':{'postMessage'}
}
def need(x):
 if not x: raise ValueError('static_contract')
def sha(b): return hashlib.sha256(b).hexdigest()
def zipread(b,maxentries=2048,maxbytes=32*1024*1024):
 z=zipfile.ZipFile(io.BytesIO(b))
 infos=z.infolist(); need(0<len(infos)<=maxentries)
 seen=set(); total=0; data={}
 for i in infos:
  n=i.filename; mode=i.external_attr>>16
  need(len(n)<=240 and re.fullmatch(r'[A-Za-z0-9_.$+@/ -]+',n) is not None and not n.startswith('/') and not any(t in ('','.','..') for t in n.rstrip('/').split('/')))
  need(n.casefold() not in seen); seen.add(n.casefold())
  need(stat.S_IFMT(mode) in (0,stat.S_IFREG,stat.S_IFDIR) and not i.flag_bits&1 and i.compress_type in (0,8))
  total+=i.file_size; need(total<=maxbytes and i.file_size<=16*1024*1024)
  if i.is_dir(): need(i.file_size==0); continue
  raw=z.read(i);need(len(raw)==i.file_size);data[n]=raw
 # No extraction, all entries CRC checked by stdlib.
 return data
def fields(b):
 s=b.decode('utf-8','strict'); need(len(s)<=65536)
 out={}
 for line in s.splitlines():
  line=line.strip()
  if not line or line.startswith(('#','!')):continue
  k,sep,v=line.partition('=');need(sep and re.fullmatch(r'[A-Za-z][A-Za-z0-9.]*',k) and k not in out and len(v)<=256)
  out[k]=v.strip()
 return {k:v for k,v in out.items() if k in ('aarFormatVersion','aarMetadataVersion','minCompileSdk','minCompileSdkExtension','minAndroidGradlePluginVersion','forceCompileSdkPreview') and re.fullmatch(r'[A-Za-z0-9._-]{1,80}',v)}
def manifest(b):
 need(len(b)<65536 and b.lstrip().startswith(b'<?xml') or len(b)<65536 and b.lstrip().startswith(b'<manifest'))
 need(not re.search(br'<!DOCTYPE|<!ENTITY',b,re.I))
 x=ET.fromstring(b);need(x.tag=='manifest')
 ns='{http://schemas.android.com/apk/res/android}'
 uses=x.findall('uses-sdk');need(len(uses)<=1)
 out={}
 if uses:
  for key in ('minSdkVersion','targetSdkVersion','maxSdkVersion'):
   v=uses[0].get(ns+key)
   if v is not None:need(re.fullmatch(r'[0-9]{1,4}|[A-Za-z][A-Za-z0-9_]{0,39}',v)); out[key]=v
 return out
def parse_class(b,owner,names):
 need(len(b)<=2*1024*1024)
 pos=0
 def take(n):
  nonlocal pos
  need(0<=n<=len(b)-pos);r=b[pos:pos+n];pos+=n;return r
 def u1():return take(1)[0]
 def u2():return int.from_bytes(take(2),'big')
 def u4():return int.from_bytes(take(4),'big')
 need(u4()==0xcafebabe); minor,major=u2(),u2(); count=u2();need(1<count<20000)
 cp=[None]*count;i=1
 while i<count:
  t=u1()
  if t==1: cp[i]=(t,take(u2()))
  elif t in (3,4):take(4)
  elif t in (5,6):take(8);i+=1
  elif t in (7,8,16,19,20):cp[i]=(t,u2())
  elif t in (9,10,11,12,17,18):take(4)
  elif t==15:take(3)
  else:need(False)
  i+=1
 def string(i):
  need(0<i<count and cp[i] is not None and cp[i][0]==1)
  return cp[i][1].decode('ascii','strict')
 def cls(i):
  need(0<i<count and cp[i] is not None and cp[i][0]==7);return string(cp[i][1])
 access=u2();need(cls(u2())==owner);u2()
 for _ in range(u2()):u2()
 def attrs():
  for _ in range(u2()):u2();take(u4())
 result=[]
 for kind in ('field','method'):
  for _ in range(u2()):
   flags=u2();n=u2();d=u2()
   # Only allowlisted member names; never output arbitrary strings/constants.
   if cp[n] and cp[n][0]==1 and cp[n][1] in {v.encode('ascii') for v in names}:
    name=string(n);desc=string(d)
    need(re.fullmatch(r'[A-Za-z0-9_/$;()[\]BCDFIJSZV]+',desc) and len(desc)<=512)
    result.append({'kind':kind,'name':name,'descriptor':desc,'public':bool(flags&1),'static':bool(flags&8),'abstract':bool(flags&1024)})
   attrs()
 attrs();need(pos==len(b))
 return {'major':major,'minor':minor,'members':result}
def inspect(b):
 need(len(b)==295710 and sha(b)==SHA)
 a=zipread(b);need('AndroidManifest.xml' in a and 'classes.jar' in a)
 m=manifest(a['AndroidManifest.xml'])
 metadata='META-INF/com/android/build/gradle/aar-metadata.properties'
 aar_meta=fields(a[metadata]) if metadata in a else None
 j=zipread(a['classes.jar'])
 signatures={}
 for owner,names in TARGETS.items():
  p=owner+'.class'
  signatures[owner]=parse_class(j[p],owner,names) if p in j else None
 # Hash/size only for notices; do not claim copied notice text or legal sufficiency.
 notice=[]
 for where,entries in [('aar',a),('classes.jar',j)]:
  for n,v in entries.items():
   if re.search(r'(^|/)(LICENSE|NOTICE|COPYING|DEPENDENCIES)([._-][A-Za-z0-9_.-]+)?$',n,re.I):
    notice.append({'container':where,'entry':n,'bytes':len(v),'sha256':sha(v)})
 return {'status':'static_bytes_inspected','manifest_sdk':m,'aar_metadata':aar_meta,'class_signatures':signatures,'notice_files':notice,'aar_entries':len(a),'jar_entries':len(j),'classes_jar_sha256':sha(a['classes.jar']),'nested_jars':sum(n.endswith('.jar') for n in a if n!='classes.jar')}
def selftest():
 def z(entries):
  b=io.BytesIO()
  with zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED) as f:
   for n,v in entries:f.writestr(n,v)
  return b.getvalue()
 assert zipread(z([('a/b',b'x')]))=={'a/b':b'x'}
 for bad in ('../x','/x','a/../x','a\\b'):
  try:zipread(z([(bad,b'x')]))
  except ValueError:pass
  else:raise AssertionError('unsafe zip accepted')
 try:zipread(z([('a',b'1'),('A',b'2')]))
 except ValueError:pass
 else:raise AssertionError('duplicate accepted')
 assert manifest(b'<manifest xmlns:android="http://schemas.android.com/apk/res/android"><uses-sdk android:minSdkVersion="26"/></manifest>')=={'minSdkVersion':'26'}
 assert fields(b'minCompileSdk=35\nminAndroidGradlePluginVersion=8.9.1\n')=={'minCompileSdk':'35','minAndroidGradlePluginVersion':'8.9.1'}
 # synthetic minimal class with public method ()V
 def u2(n):return struct.pack('>H',n)
 def utf(s):return b'\x01'+u2(len(s))+s
 c=b'\xca\xfe\xba\xbe'+u2(0)+u2(52)+u2(5)+utf(b'X')+b'\x07'+u2(1)+utf(b'foo')+utf(b'()V')+u2(1)+u2(2)+u2(0)+u2(0)+u2(0)+u2(1)+u2(1)+u2(3)+u2(4)+u2(0)+u2(0)
 assert parse_class(c,'X',{'foo'})['members'][0]['descriptor']=='()V'
 for b in (c[:-1],c+b'\x00'):
  try:parse_class(b,'X',{'foo'})
  except ValueError:pass
  else:raise AssertionError('malformed class')
 print('synthetic parser tests passed')
if __name__=='__main__':
 if sys.argv[1:]==['--selftest']:selftest();sys.exit(0)
 tmp,out=map(pathlib.Path,sys.argv[1:])
 result={'schema':'androidx-aar-static-inspection-v1','coordinate':'androidx.webkit:webkit:1.18.0','approval':False,'signature_verified':False,'runtime_verified':False,'dependency_resolution':False,'binary_published':False,'metadata_receipt_sha256':'7bd8d2a87f65bc0422d5b33c5016cb7177237dea9142eee141a5504a661f1a32','retrieval':json.loads((tmp/'retrieval.json').read_text()),'inspection':{'status':'not_run'}}
 try:
  if result['retrieval']['status']=='exact_bytes_verified':result['inspection']=inspect((tmp/'artifact.aar').read_bytes())
 except Exception:
  result['inspection']={'status':'static_parser_blocked','reason':'malformed_unsupported_or_limit'}
 finally:
  (tmp/'artifact.aar').unlink(missing_ok=True)
  (out/'inspection.json').write_text(json.dumps(result,indent=2)+'\n')
 sys.exit(0 if result['inspection']['status']=='static_bytes_inspected' else 2)
