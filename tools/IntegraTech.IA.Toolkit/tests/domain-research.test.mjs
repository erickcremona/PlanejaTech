import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fullContext as context, preparationFor, researchRequest } from './domain-fixture.mjs';
const research = await import('../scripts/lib/domain-research.mjs').catch(() => ({}));
test('pesquisa: coleta conteúdo e exige nova consulta com hash idêntico', async () => {
  const input = preparationFor(); delete input.sources[0].receipt;
  const preparation = await research.collectResearch({ context, preparation: input, request: researchRequest });
  assert.match(preparation.sources[0].receipt.content_sha256, /^[a-f0-9]{64}$/);
  await assert.doesNotReject(research.verifyResearch({ context, preparation, request: researchRequest }));
  await assert.rejects(research.verifyResearch({ context, preparation, request: () => ({ status: 200, body: Buffer.from('Fonte foi alterada') }) }), /mudou/i);
});
test('pesquisa: aguarda transporte assíncrono antes de aceitar status e corpo', async () => {
  const preparation = preparationFor(); delete preparation.sources[0].receipt;
  const collected = await research.collectResearch({ context, preparation, request: async () => {
    await Promise.resolve();
    return { status: 200, body: Buffer.from('Fonte consultada de forma assíncrona') };
  } });
  assert.match(collected.sources[0].receipt.content_sha256, /^[a-f0-9]{64}$/);
});
test('pesquisa: erro de rede, erro HTTP, corpo vazio, limite e evidência ausente bloqueiam', async () => {
  for (const request of [() => { throw new Error('TLS failure'); }, () => ({ status: 403, body: Buffer.from('denied') }), () => ({ status: 200, body: Buffer.alloc(0) }), () => ({ status: 200, body: Buffer.alloc(2 * 1024 * 1024 + 1) })])
    await assert.rejects(research.collectResearch({ context, preparation: preparationFor(), request }));
  const preparation = preparationFor(); delete preparation.sources[0].receipt;
  await assert.rejects(research.verifyResearch({ context, preparation, request: researchRequest }), /evidência/i);
});
test('pesquisa: redirecionamento privado e loop não recebem acesso', async () => {
  for (const location of ['https://127.0.0.1/private', 'http://example.com', 'https://[::1]/', 'https://localhost/admin', 'https://10.0.0.1', 'https://service.internal', 'https://169.254.169.254']) {
    let calls = 0;
    await assert.rejects(research.collectResearch({ context, preparation: preparationFor(), request: () => { calls++; return { status: 302, location, body: Buffer.alloc(0) }; } }));
    assert.equal(calls, 1);
  }
  await assert.rejects(research.collectResearch({ context, preparation: preparationFor(), request: () => ({ status: 302, location: 'https://www.w3.org/TR/WCAG22/', body: Buffer.alloc(0) }) }));
});
test('pesquisa: bloqueia endereços não públicos e aceita 192.0.66.109', async () => {
  for (const ip of ['10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.1.1', '127.0.0.1', '0.1.2.3', '224.0.0.1', '100.64.0.1', '192.0.2.1', '198.18.0.1', '198.51.100.1', '203.0.113.1']) assert.throws(() => research.publicHttps(`https://${ip}/`), undefined, ip);
  assert.equal(research.publicHttps('https://192.0.66.109/').hostname, '192.0.66.109');
});
test('pesquisa: revalidação identifica URL alterada e orienta substituição oficial', async () => {
  const preparation = preparationFor();
  let error;
  try { await research.verifyResearch({ context, preparation, request: () => ({ status: 200, body: Buffer.from('Conteúdo atualizado') }) }); } catch (caught) { error = caught; }
  assert.ok(error);
  assert.match(error.message, /technology \(learn\.microsoft\.com\)/);
  assert.match(error.message, /publicação oficial equivalente.*revise os achados.*research-collect.*SHA-256/);
});
test('pesquisa: DNS direto valida cada resposta e fixa IP no curl preservando domínio TLS', async () => {
  let invocation;
  const response = await research.httpsRequest('https://public.example.org/path', {
    env: {}, resolveHost: async host => { assert.equal(host, 'public.example.org'); return ['93.184.216.34']; },
    directoryFactory: () => { const dir = mkdtempSync(join(tmpdir(), 'research-test-')); writeFileSync(join(dir, 'headers'), ''); writeFileSync(join(dir, 'body'), 'ok'); return dir; },
    runCurl: (_command, args, options) => { invocation = { args, options }; return '200'; }
  });
  assert.equal(response.status, 200);
  assert.equal(invocation.args[0], '-q');
  assert.ok(invocation.args.includes('--globoff'));
  assert.ok(invocation.args.includes('--resolve'));
  assert.ok(invocation.args.includes('public.example.org:443:93.184.216.34'));
  assert.ok(invocation.args.includes('https://public.example.org/path'));
  assert.deepEqual(invocation.options.env, {});
  rmSync(invocation.args[invocation.args.indexOf('--output') + 1].replace(/body$/, ''), { recursive: true, force: true });
});
test('pesquisa: DNS seleciona somente registros IPv4 para domínios dual-stack', async () => {
  let observed;
  const addresses = await research.resolvePublic('www.rfc-editor.org', (host, options, callback) => {
    observed = { host, options };
    callback(null, [{ address: '104.18.20.81', family: 4 }]);
  });
  assert.equal(observed.host, 'www.rfc-editor.org');
  assert.equal(observed.options.family, 4);
  assert.deepEqual(addresses, ['104.18.20.81']);
});
test('pesquisa: proxy não verificável bloqueia antes de DNS ou curl, sem fallback direto', async () => {
  for (const key of ['HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy']) {
    let calls = 0;
    await assert.rejects(research.httpsRequest('https://public.example.org/path', {
      env: { [key]: 'http://proxy.example:8080', NO_PROXY: 'public.example.org' },
      resolveHost: async () => { calls++; return ['93.184.216.34']; },
      runCurl: () => { calls++; throw new Error('must not call curl'); }
    }), /proxy.*não verificada/i);
    assert.equal(calls, 0);
  }
  const proxy = ['http://user', ':secret@proxy.example:8080'].join('');
  await assert.rejects(research.httpsRequest('https://public.example.org/', { env: { HTTPS_PROXY: proxy } }), /credenciais embutidas/);
});
test('pesquisa: DNS inválido e hostname com globbing são bloqueados antes de curl', async () => {
  await assert.rejects(research.httpsRequest('https://public.example.org/', { env: {}, resolveHost: async () => { throw new Error('Falha de DNS'); } }), /DNS/i);
  assert.throws(() => research.publicHttps('https://{public.example.org,127.0.0.1}/'), /HTTPS público/);
  let invoked = false;
  await assert.rejects(research.httpsRequest('https://public.example.org/', { env: {}, resolveHost: async () => ['127.0.0.1'], runCurl: () => { invoked = true; throw new Error('must not call curl'); } }), /destino/i);
  assert.equal(invoked, false);
});

test('pesquisa: query de credencial aparente é bloqueada sem enviar nem revelar valor',async()=>{
 for(const key of ['api_key','API%5FKEY','access%5Ftoken','client-secret','token','X-Amz-Signature','password','Authorization','session_id']){
  const marker='FiccaoValorNaoRevelar';
  let invoked=false;
  await assert.rejects(research.httpsRequest('https://public.example.org/search?'+key+'='+marker,{
   env:{},resolveHost:()=>{invoked=true;throw new Error('unexpected DNS');},runCurl:()=>{invoked=true;throw new Error('unexpected curl');}
  }),error=>/credencial/i.test(error.message)&&!error.message.includes(marker));
  assert.equal(invoked,false);
 }
 assert.equal(research.publicHttps('https://public.example.org/search?query=version&lang=pt').searchParams.get('query'),'version');
});
test('pesquisa: mensagem de revalidação não expõe path ou query da fonte',async()=>{
 const preparation=preparationFor();
 const source=preparation.sources[0];
 source.url='https://learn.microsoft.com/fictitious-private-detail?query=fixture-not-for-log';
 await assert.rejects(research.verifyResearch({context,preparation,request:() => ({status:200,body:Buffer.from('fixture changed')})}),error=>
  /learn\.microsoft\.com/.test(error.message)&&!error.message.includes('fictitious-private-detail')&&!error.message.includes('fixture-not-for-log'));
});
test('pesquisa: TEST-NET-3 é bloqueada sem rejeitar o restante do prefixo público 203.0/16',()=>{
 assert.throws(()=>research.publicHttps('https://203.0.113.1/'),/HTTPS público/);
 assert.equal(research.publicHttps('https://203.0.114.1/').hostname,'203.0.114.1');
});
