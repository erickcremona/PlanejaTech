// Diagnostic only. Exact R3 prep and guarded transport. No receipts, no writes,
// no environment changes, no proxy/TLS/SSRF override. Do not run in product code.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const expectedPrep = '8b0f08e2844768f4fd8c4e621ce54ef78494b5c72c3602803beb9fee06f33cfb';
const expectedTransport = 'bb0ba715da55e1a09119fe90938f1ce5abe998c99ad8259a56f97bcc8317648f';
const ids = ['ldb','bncc','lgpd','anpd'];
const maxBytes = 2*1024*1024;
const redirects = new Set([301,302,303,307,308]);
const sha = b => createHash('sha256').update(b).digest('hex');
function sanitizeError(e) {
  // Exact known guard text classes, never return raw message, stderr or stack.
  const m = typeof e?.message === 'string' ? e.message : '';
  if (m.startsWith('Pesquisa exige destino HTTPS público') || m.startsWith('Pesquisa não aceita credencial')) return 'destination_rejected';
  if (m.startsWith('Proxy inválido') || m.startsWith('Proxy configurado')) return 'proxy_guard';
  if (m.startsWith('Falha de DNS')) return 'dns_error';
  if (m.startsWith('Destino rejeitado pelo filtro')) return 'public_address_rejected';
  if (m.startsWith('Consulta HTTPS falhou')) return 'https_transport_error_unclassified';
  return 'guard_or_transport_error_unclassified';
}
async function main() {
  // Syntax: node diagnostic-r3.mjs <exact-checkout> <exact-r3-prep-path>
  if (process.argv.length !== 4) throw new Error('arguments');
  const repo = resolve(process.argv[2]);
  const prepFile = resolve(process.argv[3]);
  const transport = resolve(repo,'tools/PlanejaTech.IA.Toolkit/scripts/lib/domain-research.mjs');
  if (sha(readFileSync(transport)) !== expectedTransport) throw new Error('transport_mismatch');
  const input = readFileSync(prepFile);
  if (sha(input) !== expectedPrep) throw new Error('prep_mismatch');
  const prep = JSON.parse(input);
  if (prep.sources.length !== 12 || prep.sources.some(s=>s.receipt)) throw new Error('prep_shape_mismatch');
  const { publicHttps, httpsRequest } = await import(pathToFileURL(transport).href);
  const out = [];
  for (const id of ids) {
    const selected = prep.sources.filter(s => s.id === id && s.required === true);
    if (selected.length !== 1) throw new Error('source_identity');
    const row = {id,redirect_count:0,hops:[],outcome:'unclassified'};
    let u;
    try {
      u = publicHttps(selected[0].url);
      const visited = new Set();
      // Identical four-hop bound and status codes to toolkit consult().
      for (let i=0;i<4;i++) {
        if (visited.has(u.href)) { row.outcome='redirect_loop'; break; }
        visited.add(u.href);
        let response;
        try { response = await httpsRequest(u.href); }
        catch(e) { row.hops.push({host:u.hostname,http_status:null,body_bytes:null,error_class:sanitizeError(e)}); row.outcome='blocked'; break; }
        const status = Number.isInteger(response.status) && response.status >= 100 && response.status <= 599 ? response.status : null;
        const bytes = Buffer.isBuffer(response.body) ? response.body.length : null;
        row.hops.push({host:u.hostname,http_status:status,body_bytes:bytes});
        // Status and length only; official toolkit also tests non-whitespace.
        // No claim of accessible or valid document, do not inspect or emit content.
        if (redirects.has(status)) {
          row.redirect_count++;
          if (!response.location) { row.outcome='redirect_missing_destination'; break; }
          try { u = publicHttps(new URL(response.location,u).href); }
          catch(e) { row.outcome=sanitizeError(e); break; }
          if (i===3) { row.outcome='redirect_limit'; break; }
          continue;
        }
        if (status===null || status<200 || status>=300) row.outcome='non_2xx_status';
        else if (bytes===null || bytes===0 || bytes>maxBytes) row.outcome='body_size_or_type_rejected';
        else row.outcome='2xx_nonempty_body_only';
        break;
      }
    } catch(e) { row.outcome=sanitizeError(e); }
    out.push(row);
  }
  // No source URL, query, exception, body or content hash. Not a replacement
  // for research-diagnose/collect/specialist-check.
  console.log(JSON.stringify({diagnostic_only:true,approval:false,receipt_count:0,sources:out},null,2));
}
main().catch(()=>{ console.error(JSON.stringify({diagnostic_only:true,error_class:'input_or_execution_preflight_failed'})); process.exitCode=2; });
