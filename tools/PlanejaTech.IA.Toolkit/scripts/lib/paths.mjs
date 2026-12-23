import { lstatSync, readFileSync, openSync, readSync, fstatSync, closeSync, constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, relative, isAbsolute, dirname, basename } from 'node:path';
import { scanText } from './secret-patterns.mjs';

export function assertNoLinks(path) {
  let current = resolve(path);
  while (true) {
    let stat;
    try { stat = lstatSync(current); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (stat?.isSymbolicLink()) throw new Error('link/junction não permitido');
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
}
export function contained(root, name) {
  if (typeof name !== 'string' || !name || name.includes(':') || isAbsolute(name)) throw new Error('caminho relativo obrigatório');
  const full = resolve(root, name);
  const rel = relative(resolve(root), full);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('caminho fora do destino');
  assertNoLinks(full);
  return full;
}
export function assertSanitized(text) {
  if (scanText(text).length || /(?:password|passwd|api[_-]?key|client[_-]?secret|access[_-]?token|connectionstrings?)\s*["']?\s*[:=]\s*["']?\S+/i.test(text)
    || /Bearer\s+[a-z\d._~+/=-]{12,}/i.test(text)
    || /-----BEGIN (?:\w+ )?PRIVATE KEY-----/.test(text)) throw new Error('possível segredo: conteúdo bloqueado');
}
function reviewPath(root, name) {
  const full = contained(root, name);
  if (name.split(/[\\/]/).some(part => /^\.|^(secrets?|qa-artifacts|runtime-publish|bin|obj|node_modules)$/i.test(part))
    || /(?:appsettings.*\.json|\.pem|\.pfx|\.key|\.db|\.sqlite|\.log)$/i.test(basename(name))) throw new Error('arquivo sensível/operacional não permitido no pacote');
  return full;
}
export function readReviewFile(root, name) {
  const full = reviewPath(root, name);
  if (reviewRasterKind(name)) throw new Error('transporte de imagens indisponível');
  const stat = lstatSync(full);
  if (!stat.isFile() || stat.size > 256 * 1024) throw new Error('arquivo não textual ou acima do limite');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(full));
  if (text.includes('\0')) throw new Error('arquivo binário');
  assertSanitized(text);
  return text;
}

// Raster detection for a LOCAL diagnostic only. A filename/header is never
// proof of a well-formed raster, safe metadata, or safe visual content.
export function reviewRasterKind(name) {
  if(typeof name !== 'string') return null;
  if(/\.png$/i.test(name)) return 'png';
  if(/\.jpe?g$/i.test(name)) return 'jpeg';
  return null;
}
const imageLimits=Object.freeze({count:8, file_bytes:4*1024*1024, total_bytes:12*1024*1024});
const imageHash=value=>createHash('sha256').update(value).digest('hex');
function readImageInventoryRow(root, name, expected, remaining) {
  if(name.length>240 || name.split('/').some(part=>!part||part==='.'||part==='..') || /[\\\u0000-\u001f\u007f]/u.test(name))
    throw new Error('invalid image path');
  assertSanitized(name);
  const full=reviewPath(root,name);
  const initial=lstatSync(full);
  const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.nlink===b.nlink&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
  if(!initial.isFile() || initial.nlink!==1 || initial.size<3 || initial.size>Math.min(imageLimits.file_bytes,remaining))
    throw new Error('invalid image size/type');
  const fd=openSync(full,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  try{
    const opened=fstatSync(fd);
    if(!opened.isFile()||!same(initial,opened))throw new Error('input changed');
    const bytes=Buffer.alloc(opened.size);
    for(let count=0;count<bytes.length;){
      const read=readSync(fd,bytes,count,bytes.length-count,count);
      if(read<1)throw new Error('input changed');
      count+=read;
    }
    if(readSync(fd,Buffer.alloc(1),0,1,bytes.length)!==0||!same(opened,fstatSync(fd)))throw new Error('input changed');
    assertNoLinks(full);
    if(!same(opened,lstatSync(full)))throw new Error('input changed');
    const type=reviewRasterKind(name);
    // Only signature matching; full canonical decoding is not implemented.
    const signature=type==='png'?Buffer.from([137,80,78,71,13,10,26,10]):Buffer.from([255,216,255]);
    if(!bytes.subarray(0,signature.length).equals(signature))throw new Error('mismatched signature');
    const sha256=imageHash(bytes);
    if(!/^[a-f0-9]{64}$/.test(expected??'')||expected!==sha256)throw new Error('candidate hash divergence');
    return {path:name,sha256,bytes:bytes.length,type_hint:type};
  }finally{closeSync(fd);}
}

// Deliberate fail-closed barrier. Never send a raster through the UTF-8
// bundle or claim visual inspection. This manifest is not an approval.
export function reviewVisualDiagnostic(root, files, candidate, provider) {
  const images=files.filter(name=>reviewRasterKind(name)&&!candidate?.removed?.includes(name));
  if(!images.length)return null;
  const blocked=(reason_code,reason)=>({status:'blocked',reason_code,reason});
  if(!/^[a-f0-9]{64}$/.test(candidate?.sha256??'')||!candidate.hashes||!Array.isArray(candidate.removed))
    return blocked('review_visual_candidate_required','Vincule o arquivo visual aos hashes do candidato. Nenhuma imagem foi enviada.');
  try{
    if(images.length>imageLimits.count || new Set(images.map(name=>name.toLowerCase())).size!==images.length)throw new Error('image count');
    let total=0;
    const rows=images.sort((a,b)=>a<b?-1:a>b?1:0).map(name=>{
      const row=readImageInventoryRow(root,name,Object.hasOwn(candidate.hashes,name)?candidate.hashes[name]:null,imageLimits.total_bytes-total);
      total+=row.bytes;
      return row;
    });
    const details={schema_version:1,status:'inventory_only',candidate_sha256:candidate.sha256,provider,images:rows};
    const unsupported=provider!=='codex';
    return {...blocked(unsupported?'review_visual_provider_unsupported':'review_visual_transport_unavailable',
      unsupported?'O provedor não tem transporte visual implementado neste dispatcher. Nenhuma imagem foi enviada.':
      'O pacote contém imagem. Falta transporte visual sanitizado, aprovação específica dos pixels e capacidade comprovada do provedor. Nenhuma imagem foi enviada; não converta, omita ou trate hash como prova visual.'),
      visual_manifest:{...details,manifest_sha256:imageHash(JSON.stringify(details)),sanitized:false,visual_inspection:'not_performed',transmission:'not_started',provider_capability:unsupported?'unsupported':'not_checked'}};
  }catch{
    return blocked('review_visual_input_invalid','O arquivo visual não atende ao inventário local permitido, ao limite de bytes ou ao hash do candidato. Nenhuma imagem foi enviada.');
  }
}
