"""Dev-only exact EC05 V2 inventory check; no product changes."""
import hashlib,json,pathlib
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
root=pathlib.Path('.')
relay=root/'.github/relay'
inv=relay/'ec05-owned-inventory.json'
assert sha(inv)=='fec805b71ea6b342f5c6f408d743a60ba35fbc06d4f731454e941bc22b6e2095'
rows=json.loads(inv.read_text())
assert len(rows)==17 and len({r['path'] for r in rows})==17
for r in rows:
 p=root/r['path']; assert p.stat().st_size==r['bytes'] and sha(p)==r['candidate'],r['path']
assert sha(root/'frontend/package-lock.json')=='2a553c1398c46dcfcc50356e793ca9c0304b099cccc29b6a226bfb826315352e'
assert sha(root/'tests/estudio2-compose.test.mjs')=='1bbe1032c62d1eef67a74159c04bf0dcc447a2bdec475d5b1980c5ea28905d57'
print('Exact 17 EC05 V3 print-stage diagnostic files, frontend lock and frozen EC04 oracle verified.')
print('Historical V2 full local result 380/381 PASS; V3 predecessor 385/386 across named suites; frozen migration oracle expects before-v23; successor target before-v24. NOT adjudicated.')
print('Gate writer/official review/release/physical-device evidence not invoked.')
