import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
// Static wiring checks supplement (not replace) target-device E2E.
// A successful scripted restart must never repair an unobserved release receipt.
test('QA helper exposes an explicit forbid mode before any acceptance click',()=>{
 const s=read('frontend/tests/profile-fixture.mjs');
 const guard=s.indexOf('if(forbid)');
 assert.ok(guard>=0&&guard<s.indexOf('await consent.check()'),'restart must fail rather than click an unexpected legal gate');
 assert.match(s.slice(guard,s.indexOf('await consent.check()')),/toHaveCount\(0\)/);
});
test('ordinary Android and desktop restarts use the non-accepting mode',()=>{
 const android=read('android/qa-e2e.mjs'),desktop=read('desktop/installed-e2e.mjs');
 assert.match(android,/forbid:started&&!expectUpdate/);
 assert.match(desktop,/forbid:desktopOpened/);
});
test('installed Windows web and desktop actually reopen updated release before successful receipt',()=>{
 const s=read('packaging/releases/qa-windows-upgrade.mjs');
 assert.match(s,/await closeApplication\(\);\s*await openApplication\(\);\s*await ensureTerms\(page,\{forbid:true/);
 assert.ok(s.indexOf('sameVersionReopened=true')<s.indexOf("writeFile(join(out,'windows-upgrade-'"));
});
test('release Android actually force-stops and reopens same version without accepting again',()=>{
 const s=read('android/qa-upgrade.mjs');
 assert.match(s,/await openAndObserve\('same-version-reopen'/);
 assert.match(s,/assert\.doesNotMatch\(reopened,\/Antes de \(começar\|continuar\)\//);
 assert.ok(s.indexOf("await openAndObserve('same-version-reopen'")<s.indexOf("writeFileSync(join(out,'upgrade-result.json'"));
});
test('cross-interface reopen of same data/version must not autoaccept; Windows workflow retains proof',()=>{
 const s=read('desktop/installed-e2e.mjs');
 assert.match(s,/await bp.goto\(web.launchUrl\);await ensureTerms\(bp,\{forbid:true/);
 for(const file of ['.github/workflows/windows-portatil.yml','.github/workflows/planeja-desktop.yml']){
  const workflow=read(file);
  assert.match(workflow,/\$verifiedUpgrade.sameVersionReopened -ne \$true/);
  assert.match(workflow,/same_version_reopened=\$verifiedUpgrade.sameVersionReopened/);
 }
});
