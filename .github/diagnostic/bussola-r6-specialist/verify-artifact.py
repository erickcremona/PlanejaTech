#!/usr/bin/env python3
import hashlib,json,pathlib,re,stat,sys,zipfile
def sha(b): return hashlib.sha256(b).hexdigest()
def req(ok):
    if not ok: raise ValueError("artifact_identity_or_contract_mismatch")
def main():
    req(len(sys.argv)==5)
    zp,ctx,base,dest=map(pathlib.Path,sys.argv[1:])
    req(zp.stat().st_size==14086 and sha(zp.read_bytes())=="7cf0bb2e7e99edd137bd45d4ccc7ed209d87be77bf2e383729ce8ba99e19a02e")
    req(sha(ctx.read_bytes())=="21af4b8cc49c73e048877bb91a1d700194bd201bdc5616ba443ef0065ea5be45")
    raw=base.read_bytes();req(sha(raw)=="5766eb8355944911c443f6b787ef302361757b39c60799ffbb7df39e3abe0e20")
    with zipfile.ZipFile(zp) as z:
        info=z.infolist();names={i.filename for i in info}
        req(len(info)==len(names)==13 and sum(i.file_size for i in info)==54375)
        req(all(not i.is_dir() and not stat.S_ISLNK(i.external_attr>>16) and re.fullmatch(r"[a-zA-Z0-9._-]+",i.filename) and i.file_size<=131072 for i in info))
        manifest=z.read("SHA256SUMS");req(sha(manifest)=="440b865bafc3f1c88647b3416e0b6e21d6f617af18bef70e1daf1b905ca32dd7")
        rows={}
        for line in manifest.decode("ascii").splitlines():
            m=re.fullmatch(r"([a-f0-9]{64})  ([a-zA-Z0-9._-]+)",line);req(m is not None and m[2] not in rows and m[2]!="SHA256SUMS");rows[m[2]]=m[1]
        req(len(rows)==12 and set(rows)==names-{"SHA256SUMS"})
        for n,h in rows.items():req(sha(z.read(n))==h)
        req(z.read("head.txt").strip()==b"3a1db8197365692de5845cb67af83a491df17f56")
        for n in ["collect.exit","network-diagnose.exit","offline.exit","process.exit","specialist-check.exit"]:req(z.read(n).strip()==b"0")
        req(json.loads(z.read("runtime.json"))["platform"]=="win32")
        req(json.loads(z.read("specialist-check.json"))=={"status":"ready","context_sha256":"d2a24aae965e6568cb2750a8b380bac6575e8c4d0e0be269645245f0fbd07090","preparation_sha256":"d60a147cabe79713dfdd8098efd2854f32ce3b587b00619e1cf3acbfaa8e722c","capability_recommendations":"complete"})
        got=z.read("domain-preparation-with-receipts.json");req(sha(got)=="7a9865f5d2a833bde2ee2700fe26f44e98b6b54266be4ffd6829ddcab8c47df4")
    orig=json.loads(raw);p=json.loads(got);req(len(p["sources"])==12)
    for s in p["sources"]:
        r=s.pop("receipt",None);req(s["required"] is True and isinstance(r,dict) and re.fullmatch(r"[a-f0-9]{64}",r["content_sha256"]) and 0<r["bytes"]<=2097152)
    req(orig==p)
    with dest.open("xb") as f:f.write(got)
    print(json.dumps({"verified":True,"artifact_id":17936898654,"origin_run":52013245043,"head":"3a1db8197365692de5845cb67af83a491df17f56","manifest_members":12,"receipts":12,"new_receipts":0,"approval":False}))
if __name__=="__main__":
    try:main()
    except Exception:
        print('{"verified":false,"error_class":"artifact_identity_or_contract_failed"}',file=sys.stderr);sys.exit(2)

