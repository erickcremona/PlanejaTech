#!/usr/bin/env python3
"""Exact receipt-artifact preflight only. Never fetch or issue receipts."""
import hashlib, json, pathlib, re, sys, zipfile
def sha(b): return hashlib.sha256(b).hexdigest()
def require(ok):
    if not ok: raise ValueError("artifact_identity_or_contract_mismatch")
def main():
    if len(sys.argv)!=5: raise ValueError("arguments")
    zp, ctx, base, dest=map(pathlib.Path,sys.argv[1:])
    require(zp.stat().st_size==14324)
    require(sha(zp.read_bytes())=="29f05f2bb876fd38bba0bd3914ed71b9687db800f1158289231ca553dde52b7c")
    context=ctx.read_bytes(); original=base.read_bytes()
    require(sha(context)=="21af4b8cc49c73e048877bb91a1d700194bd201bdc5616ba443ef0065ea5be45")
    require(sha(original)=="38b12ae33ebce4e6b61755837aa916d193f101acf0f14ae79342aba2b20fca82")
    with zipfile.ZipFile(zp) as z:
        infos=z.infolist(); names=[i.filename for i in infos]
        require(len(names)==15 and len(set(names))==15 and sum(i.file_size for i in infos)==54009)
        require(all(not i.is_dir() and re.fullmatch(r"[a-zA-Z0-9._-]+",i.filename) and i.file_size<=131072 for i in infos))
        manifest=z.read("SHA256SUMS")
        require(sha(manifest)=="0da00061d80c30dccb497adedc7cabffcb1c03eb4e6e830da0fae2d7695948d4")
        rows={}
        for line in manifest.decode("ascii").splitlines():
            m=re.fullmatch(r"([a-f0-9]{64})  \./([a-zA-Z0-9._-]+)",line); require(m is not None)
            require(m[2] not in rows and m[2]!="SHA256SUMS");rows[m[2]]=m[1]
        require(len(rows)==14 and set(rows)==set(names)-{"SHA256SUMS"})
        for name,digest in rows.items(): require(sha(z.read(name))==digest)
        require(z.read("head.txt").strip()==b"4c51af1a2ca7479ac7a253aa47e8617e024e4d58")
        require(z.read("runtime-blob.txt").strip()==b"e527663eaaa893a5e31043495452a9b8b5ec6b08")
        require(z.read("collect.exit").strip()==b"0" and z.read("network-diagnose.exit").strip()==b"0" and z.read("specialist-check.exit").strip()==b"2")
        require(z.read("specialist-check.stderr").decode().startswith("Fonte anpd (www.in.gov.br) mudou entre consultas:"))
        receipt_bytes=z.read("domain-preparation-with-receipts.json")
        require(sha(receipt_bytes)=="7ea85221a5f6816b348fd5a81d3dc600529b69d39b2024eb2988bbc868ae298e")
    old=json.loads(original); got=json.loads(receipt_bytes)
    require(got["context_sha256"]==old["context_sha256"]=="d2a24aae965e6568cb2750a8b380bac6575e8c4d0e0be269645245f0fbd07090")
    require(len(old["sources"])==len(got["sources"])==12)
    for source in got["sources"]:
        r=source.pop("receipt",None)
        require(source["required"] is True and isinstance(r,dict) and re.fullmatch(r"[a-f0-9]{64}",r["content_sha256"]) and 0<r["bytes"]<=2097152)
    require(got==old)
    # Only exact unmodified input original receipt bytes, ephemeral file; never upload.
    with dest.open("xb") as f: f.write(receipt_bytes)
    print(json.dumps({"verified":True,"artifact_id":17935624184,"origin_run":52009257435,"manifest_members":14,"receipt_count":12,"new_receipt_count":0,"approval":False}))
if __name__=="__main__":
    try: main()
    except Exception:
        print(json.dumps({"verified":False,"error_class":"artifact_or_contract_preflight_failed"}),file=sys.stderr)
        sys.exit(2)

