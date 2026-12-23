import hashlib,json,pathlib,sys,zipfile
root=pathlib.Path(sys.argv[1]); out=pathlib.Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
run='sdd-c882b3b92a0e-84a13c19fcffb008e720'
files=sorted([p for p in (root/'qa-artifacts/loops'/run).rglob('*') if p.is_file()]+[root/'.planejatech/sdd-writer.json'])
assert len(files)<128 and all(not p.is_symlink() and p.stat().st_size<=2*1024*1024 for p in files)
assert sum(p.stat().st_size for p in files)<12*1024*1024
manifest={'schema_version':1,'kind':'official-loop-state-after-hosted-validation','source_commit':'ed601596f097286bd59b865acd2f1dae3d536883','controller_commit':'a58ccc95cc9c6ebf333e68c3eddb1cd81ca5844f','input_archive_sha256':'37c67712d55b826e38ea8dd27cc6edbf485d2032bd98881c552e8a7462f2bb96','run_id':run,'files':[{'path':str(p.relative_to(root)),'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'size':p.stat().st_size} for p in files]}
with zipfile.ZipFile(out/'state.zip','w',compression=zipfile.ZIP_DEFLATED) as z:
 for p in files:z.write(p,str(p.relative_to(root)))
 z.writestr('MANIFEST.json',json.dumps(manifest,indent=2)+'\n')
print('Archived official state, writer, oracles and journals; not a delivery receipt')
