"""Dev-only exact EC05 V2 inventory check; no product changes."""
import hashlib,json,pathlib
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
root=pathlib.Path('.')
relay=root/'.github/relay'
inv=relay/'ec05-owned-inventory.json'
assert sha(inv)=='07180ccde4ec70e52ad85810e83a5e4d06471169118416ca6df3bd7630037f42'
rows=json.loads(inv.read_text())
assert len(rows)==16 and len({r['path'] for r in rows})==16
for r in rows:
 p=root/r['path']; assert p.stat().st_size==r['bytes'] and sha(p)==r['candidate'],r['path']
assert sha(root/'frontend/package-lock.json')=='2a553c1398c46dcfcc50356e793ca9c0304b099cccc29b6a226bfb826315352e'
assert sha(root/'tests/estudio2-compose.test.mjs')=='1bbe1032c62d1eef67a74159c04bf0dcc447a2bdec475d5b1980c5ea28905d57'
print('Exact 16 EC05 V2 files, frontend lock and frozen EC04 oracle verified.')
print('Historical full local result 380/381 PASS; frozen migration oracle expects before-v23; successor target before-v24. NOT adjudicated.')
print('Gate writer/official review/release/physical-device evidence not invoked.')
