#!/usr/bin/env python3
"""Verify exact R6 specialist artifact and stage only four generated documents."""
import hashlib,json,pathlib,re,stat,sys,zipfile,os,subprocess
ZIP_SHA="242ba580dbdb0de74fc8017e97952856359cc4959b5c04af48a53161b0130ceb"
MANIFEST_SHA="23d209dea51eb2597fe050c7c782d5574839f33f26406b6f4b33cd661c2ad47c"
SOURCE="3a1db8197365692de5845cb67af83a491df17f56"
CONTROL="98d29c357b87b2b366d9f546a73e70dbb21ec6e9"
CTX="d2a24aae965e6568cb2750a8b380bac6575e8c4d0e0be269645245f0fbd07090";PREP="d60a147cabe79713dfdd8098efd2854f32ce3b587b00619e1cf3acbfaa8e722c"
SKILL="234fe6638cc8f41c4e88278fac6e5c75ee9b0878f82cbab81a5dca1fdececb04"
PATHS={"references/domain-specialist.json":"35633278463226a4d064c05b37bb0c9445de3f237849d8e3f21a2e507da351c1","references/domain-preparation.json":"7a9865f5d2a833bde2ee2700fe26f44e98b6b54266be4ffd6829ddcab8c47df4","tools/PlanejaTech.IA.Toolkit/fabrica/skills/planejatech-especialista-dominio/SKILL.md":SKILL,".agents/skills/planejatech-especialista-dominio/SKILL.md":SKILL}
OTHERS={"checkout-clean.json","copy-context-binding.json","materialization-result.json","original-verification.json","preparation-binding.json","specialist-prepare.exit","specialist-prepare.json","specialist-status.exit","specialist-status.json"}
def sha(b):return hashlib.sha256(b).hexdigest()
def req(v):
    if not v:raise ValueError("binding_failed")
def verify(zp,stage):
    req(zp.stat().st_size==32405 and sha(zp.read_bytes())==ZIP_SHA)
    with zipfile.ZipFile(zp) as z:
        infos=z.infolist();names={i.filename for i in infos}
        req(len(infos)==len(names)==14 and names==OTHERS|{"SHA256SUMS"}|{"generated/"+x for x in PATHS} and sum(i.file_size for i in infos)==95222)
        req(all(not i.is_dir() and not stat.S_ISLNK(i.external_attr>>16) and i.file_size<=131072 for i in infos))
        manifest=z.read("SHA256SUMS");req(sha(manifest)==MANIFEST_SHA)
        seen={}
        for line in manifest.decode("ascii").splitlines():
            m=re.fullmatch(r"([a-f0-9]{64})  ([a-zA-Z0-9._/-]+)",line);req(m is not None and m[2] not in seen and m[2]!="SHA256SUMS");seen[m[2]]=m[1]
        req(set(seen)==names-{"SHA256SUMS"})
        for n,h in seen.items():req(sha(z.read(n))==h)
        for rel,h in PATHS.items():req(seen["generated/"+rel]==h)
        clean=json.loads(z.read("checkout-clean.json"));req(clean=={"source_head":SOURCE,"control_head":CONTROL,"source_clean":True,"control_clean":True,"disposable_only":True})
        r=json.loads(z.read("materialization-result.json"));req(r["status"]=="materialized-in-disposable-copy" and r["generated"]==PATHS and r["context_sha256"]==CTX and r["preparation_sha256"]==PREP and r["skill_sha256"]==SKILL and r["consultation"]=="not recorded" and r["implementation"]=="not authorized")
        req(z.read("specialist-prepare.exit").strip()==b"0" and z.read("specialist-status.exit").strip()==b"0")
        stage.mkdir()
        for rel in PATHS:
            dest=stage/rel;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(z.read("generated/"+rel))
    return {"verified":True,"artifact_id":17937174572,"source_head":SOURCE,"materialization_head":CONTROL,"manifest_members":13,"context_sha256":CTX,"preparation_sha256":PREP,"skill_sha256":SKILL,"new_receipts":0,"approval":False}
def main():
    req(len(sys.argv)==3)
    if sys.argv[1]=="--download":
        req(os.environ.get("GITHUB_REPOSITORY")=="erickcremona/PlanejaTech" and os.environ.get("GH_TOKEN"))
        work=pathlib.Path(sys.argv[2]);work.mkdir()
        end="repos/erickcremona/PlanejaTech/actions/artifacts/17937174572"
        m=subprocess.run(["gh","api",end],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=30,check=True)
        a=json.loads(m.stdout);req(a["id"]==17937174572 and a["size_in_bytes"]==32405 and a["expired"] is False and a["name"]=="bussola-r6-specialist-candidate-materialization" and a["digest"]=="sha256:"+ZIP_SHA and a["workflow_run"]["id"]==52014623979 and a["workflow_run"]["head_sha"]==CONTROL)
        zp=work/"original.zip"
        with zp.open("xb") as f:subprocess.run(["gh","api",end+"/zip"],stdout=f,stderr=subprocess.DEVNULL,timeout=60,check=True)
        result=verify(zp,work/"generated");(work/"artifact-verification.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf8")
    else:
        result=verify(pathlib.Path(sys.argv[1]),pathlib.Path(sys.argv[2]));print(json.dumps(result))
if __name__=="__main__":
    try:main()
    except Exception:print("artifact_binding_failed",file=sys.stderr);sys.exit(2)

