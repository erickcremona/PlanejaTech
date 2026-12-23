import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const source = readFileSync(resolve(root, 'tools/PlanejaTech.IA.Toolkit/scripts/verify-model.mjs'), 'utf8');
const manifest = JSON.parse(readFileSync(resolve(root, 'tools/PlanejaTech.IA.Toolkit/fabrica/project-template.json'), 'utf8'));
const workflow = readFileSync(resolve(root, '.github/workflows/validate.yml'), 'utf8');

test('verificação integral não requer runtime nem projetos de produto', () => {
  assert.match(source, /toolkit_tests/);
  assert.match(source, /local_evals/);
  assert.match(source, /secret_patterns/);
  assert.doesNotMatch(source, /\bdotnet\b|solution_build|host_lifecycle|generated_(?:worker|api|console)|adopted_(?:api|console)/i);
  const projects=manifest.files.filter(path=>/\.(?:sln|csproj)$/i.test(path)).sort();
  assert.deepEqual(projects,['tools/PlanejaTech.IA.Toolkit/tests/fixtures/dotnet-offline/tests/Architecture.Fixture/Architecture.Fixture.csproj','tools/PlanejaTech.IA.Toolkit/tests/fixtures/dotnet-offline/tests/deep/Atendimento.Tests/Atendimento.Tests.csproj']);
  assert.doesNotMatch(manifest.files.join('\n'), /(?:^|\/)(?:global\.json|Directory\.Build\.props)$/i);
  assert.match(workflow, /npm run verify/);
  assert.doesNotMatch(workflow, /setup-dotnet|dotnet-version|\bdotnet\b/i);
});

test('timeout global de verify cobre a suíte serial medida', () => {
  assert.match(source, /timeoutMs:\s*Math\.max\(1,\s*60\s*\*\s*60\s*\*\s*1000\s*-\s*\(Date\.now\(\)\s*-\s*started\)\)/);
  assert.match(source, /--test-isolation=none/);
  assert.match(source, /--test-concurrency=1/);
  assert.match(source, /test_file:\s*file\.split/);
  assert.match(source, /writeFileSync\(tapPath, reports\.join/);
  assert.match(source, /status,completed_at:new Date\(\)\.toISOString\(\)/);
  assert.match(source, /--test-reporter=tap/);
});

test('verification reports sanitized archive/tracked scan scope and blocked findings before emitting evidence',()=>{
  assert.match(source,/check:\s*'secret_patterns',\s*status:\s*secrets\.status,\s*scope:\s*secrets\.scope/);
  assert.match(source,/findings_count:\s*secrets\.findings\.length/);
  assert.doesNotMatch(source,/findings:\s*secrets\.findings/);
  assert.match(source,/nodeVersionSupported\(process\.version\)/);
});
