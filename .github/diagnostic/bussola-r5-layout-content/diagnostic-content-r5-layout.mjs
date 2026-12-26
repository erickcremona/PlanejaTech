// Diagnostic only: exact R3 input and guarded transport. No receipts or remote writes.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
const sha=b=>createHash('sha256').update(b).digest('hex');
const PREP='1098e6a8ba7eeeed4e1cbd068f9d6bc24173a3917853682ec5e2010a82fccec2';
const TRANSPORT='bb0ba715da55e1a09119fe90938f1ce5abe998c99ad8259a56f97bcc8317648f';
const IDS=['ldb','bncc','lgpd','anpd'];
const TARGETS=['anpd'];
const MAX=2*1024*1024, REDIRECTS=new Set([301,302,303,307,308]);
function entities(s) {
  const named={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",ordm:'º',ordf:'ª',aacute:'á',agrave:'à',acirc:'â',atilde:'ã',eacute:'é',ecirc:'ê',iacute:'í',oacute:'ó',ocirc:'ô',otilde:'õ',uacute:'ú',ccedil:'ç'};
  return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi,(m,d,h,n)=>{
    if(d||h){const c=parseInt(d||h,d?10:16);return c>0&&c<=0x10ffff&&!(c>=0xd800&&c<=0xdfff)?String.fromCodePoint(c):' ';}
    return named[n.toLowerCase()]??' ';
  });
}
function normalize(t){return t.normalize('NFKD').replace(/\p{M}/gu,'').replace(/[ºª°]/g,' ').toLowerCase().replace(/\s+/g,' ').trim();}
const htmlText=s=>normalize(entities(s.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ').replace(/<[^>]*>/g,' ')));
const challenge=s=>/just a moment|verify (?:that )?you are human|attention required|checking your browser|access denied|acesso negado|verifique se voce e humano|captcha obrigatorio|enable javascript to continue|cookies to continue|request blocked/.test(s);
const article=(text,n,marker)=>{const re=new RegExp('\\bart\\.?\\s*'+n+'(?:\\s*[oº°])?(?![0-9])','g');let m;while((m=re.exec(text))){let fragment=text.slice(m.index,m.index+2600).split(/\bart\.?\s*\d+/).slice(1,2)[0]??'';if(marker.test(fragment))return true;}return false;};
function markers(id,t){
  if(id==='ldb')return {
    identity:/lei\s*(?:n[.o ]*)?9[. ]?394/.test(t)&&/20 de dezembro de 1996/.test(t),
    art24:article(t,24,/recuperacao/)&&article(t,24,/continua|cumulativa/),
    art26:article(t,26,/base nacional comum|parte diversificada/),
    art31:article(t,31,/acompanhamento|registro/)&&article(t,31,/sem o objetivo de promocao|sem objetivo de promocao/)
  };
  if(id==='lgpd')return {
    identity:/lei\s*(?:n[.o ]*)?13[. ]?709/.test(t)&&/14 de agosto de 2018/.test(t),
    art6:article(t,6,/necessidade|finalidade/),
    art14:article(t,14,/melhor interesse/),
    art15:article(t,15,/termino/),
    art16:article(t,16,/conservacao/),
    art18:article(t,18,/titular|confirmacao/),
    art46:article(t,46,/seguranca/)
  };
  if(id==='bncc')return {
    identity:/resolucao.{0,90}(?:n[.o ]*)?4.{0,80}17 de dezembro de 2018/.test(t),
    previous2017:/2(?:\s*\/\s*|.{0,30}dezembro de )2017/.test(t),
    stages:/educacao infantil/.test(t)&&/ensino fundamental/.test(t)&&/ensino medio/.test(t),
    autonomy:/autonomia|diversifica|curriculos/.test(t),
    essential:/aprendizagens essenciais|direitos de aprendizagem/.test(t)
  };
  return {
    identity:/enunciado.{0,70}(?:n[.o ]*)?1.{0,80}22 de maio de 2023/.test(t),
    art7and11:/\b7\s*(?:o\s*)?ou\s*(?:no\s+)?(?:art\.?\s*)?11\b|\barts?\.?\s*7.{0,30}11/.test(t),
    bestInterest:/melhor interesse/.test(t),
    caseConcrete:/caso concreto/.test(t),
    art14:/art\.?\s*14\b/.test(t),
    douPublication:/24 de maio de 2023/.test(t)&&/secao\s*1/.test(t)&&/\b98\b/.test(t)&&/\b129\b/.test(t),
    authenticityCode:/\b05152023052400129\b/.test(t)
  };
}
function anpdScopedClause(body){
  // Observed official DOU page has two columns; the ANPD act is lower-right.
  // Read bounded parser geometry from same bytes, no OCR, no external XML loads.
  const p=spawnSync('pdftotext',['-bbox-layout','-','-'],{input:body,encoding:'utf8',timeout:10000,maxBuffer:MAX,stdio:['pipe','pipe','pipe'],shell:false});
  if(p.error||p.status!==0||typeof p.stdout!=='string')return null;
  const pages=[...p.stdout.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)];
  if(pages.length!==1)return null;
  const attr=(s,n)=>{const m=s.match(new RegExp('\\b'+n+'="([0-9]+(?:\\.[0-9]+)?)"'));return m?Number(m[1]):NaN;};
  const width=attr(pages[0][1],'width'),height=attr(pages[0][1],'height');
  if(!(width>100&&width<2000&&height>100&&height<3000))return null;
  const right=[];
  for(const row of pages[0][2].matchAll(/<line\b([^>]*)>([\s\S]*?)<\/line>/g)){
    const words=[];
    for(const w of row[2].matchAll(/<word\b([^>]*)>([\s\S]*?)<\/word>/g)){
      const x=attr(w[1],'xMin'),x2=attr(w[1],'xMax'),y=attr(w[1],'yMin'),y2=attr(w[1],'yMax');
      if(![x,x2,y,y2].every(Number.isFinite)||x2<x||y2<y)return null;
      if(x>=width*0.50&&x2<=width&&y>=height*0.60&&y2<=height*0.82)words.push({x,y,t:entities(w[2])});
    }
    if(words.length){words.sort((a,b)=>a.x-b.x);right.push({y:Math.min(...words.map(w=>w.y)),x:words[0].x,t:words.map(w=>w.t).join(' ')});}
  }
  // Physical order within the observed right-column area, not whole-page text.
  right.sort((a,b)=>a.y-b.y||a.x-b.x);
  const t=normalize(right.map(r=>r.t).join(' '));
  const titles=[...t.matchAll(/enunciado\s+cd\s*\/\s*anpd\s+(?:n[.o ]*)?1[ ,.\s]+de\s+22\s+de\s+maio\s+de\s+2023/g)];
  if(titles.length!==1)return null;
  const after=t.slice(titles[0].index+titles[0][0].length);
  const starts=[...after.matchAll(/editar o presente enunciado\s*:/g)];
  if(starts.length!==1)return null;
  const rest=after.slice(starts[0].index+starts[0][0].length);
  const ends=[...rest.matchAll(/este enunciado entra em vigor na data de sua publicacao/g)];
  if(ends.length!==1||ends[0].index>1200)return null;
  const clause=rest.slice(0,ends[0].index).trim();
  if(!clause||/\b(?:portaria|resolucao|enunciado)\b/.test(clause))return null;
  return clause;
}

export function verifyContent(id,body){
  const out={format:'unverified',markers:{},content_status:'unverified'};
  if(!IDS.includes(id)||!Buffer.isBuffer(body)||body.length<1||body.length>MAX)return {...out,content_status:'body_rejected'};
  const pdfExpected=id==='bncc'||id==='anpd';
  const pdf=body.subarray(0,5).toString('ascii')==='%PDF-';
  let t;
  if(pdfExpected&&pdf){
    out.format='pdf';
    if(!/%%EOF\s*$/.test(body.subarray(Math.max(0,body.length-1024)).toString('latin1')))return {...out,content_status:'pdf_termination_unverified'};
    const parse=spawnSync('pdftotext',['-layout','-','-'],{input:body,encoding:'utf8',timeout:10000,maxBuffer:MAX,stdio:['pipe','pipe','pipe'],shell:false});
    if(parse.error?.code==='ENOENT')return {...out,content_status:'pdf_parser_unavailable'};
    if(parse.error||parse.status!==0||typeof parse.stdout!=='string'||!parse.stdout.trim())return {...out,content_status:'pdf_text_unverified'};
    t=normalize(parse.stdout);
  }else{
    const str=body.toString('utf8');
    if(/^\s*(?:<!doctype html[^>]*>\s*)?<html\b/i.test(str.replace(/^\uFEFF/,''))||/<html\b[^>]*>/i.test(str.slice(0,1024))) {
      out.format='html';t=htmlText(str);
      if(challenge(t))return {...out,content_status:'challenge_or_access_denied'};
      if(pdfExpected)return {...out,content_status:'format_mismatch'};
    }else return {...out,format:pdf?'pdf':'other',content_status:'format_mismatch'};
  }
  if(challenge(t))return {...out,content_status:'challenge_or_access_denied'};
  out.markers=markers(id,t);
  if(id==='anpd'){
    const clause=anpdScopedClause(body);
    out.markers.normativeScope=clause!==null;
    const m=markers('anpd',clause??'');
    out.markers.art7and11=m.art7and11;
    out.markers.bestInterest=/observado e prevalecente o seu melhor interesse/.test(clause??'');
    out.markers.caseConcrete=m.caseConcrete;
    out.markers.art14=m.art14;
    // Require relationships in this same operative clause, with no cross-column joins.
    out.markers.orderedNormativeClause=/art\.?\s*7\s*(?:o\s*)?ou\s*(?:no\s+)?art\.?\s*11.{0,160}lgpd.{0,40}desde que observado e prevalecente o seu melhor interesse.{0,50}avaliado no caso concreto.{0,60}art\.?\s*14/.test(clause??'');
  }
  out.content_status=Object.values(out.markers).every(Boolean)?'expected_markers_observed':'required_markers_missing';
  return out;
}
function errorClass(e){const m=typeof e?.message==='string'?e.message:'';if(m.startsWith('Pesquisa exige destino HTTPS público')||m.startsWith('Pesquisa não aceita credencial'))return 'destination_rejected';if(m.startsWith('Proxy inválido')||m.startsWith('Proxy configurado'))return 'proxy_guard';if(m.startsWith('Falha de DNS'))return 'dns_error';if(m.startsWith('Destino rejeitado pelo filtro'))return 'public_address_rejected';if(m.startsWith('Consulta HTTPS falhou'))return 'https_transport_error_unclassified';return 'guard_or_transport_error_unclassified';}
async function main(){
  if(process.argv.length!==4)throw new Error('arguments');
  const transport=resolve(process.argv[2],'tools/PlanejaTech.IA.Toolkit/scripts/lib/domain-research.mjs');
  if(sha(readFileSync(transport))!==TRANSPORT)throw new Error('transport_mismatch');
  const raw=readFileSync(resolve(process.argv[3]));if(sha(raw)!==PREP)throw new Error('prep_mismatch');
  const prep=JSON.parse(raw);if(prep.sources.length!==12||prep.sources.some(s=>s.receipt))throw new Error('prep_shape');
  const {publicHttps,httpsRequest}=await import(pathToFileURL(transport).href);
  const rows=[];
  for(const id of TARGETS){
    const selected=prep.sources.filter(s=>s.id===id&&s.required===true);if(selected.length!==1)throw new Error('source_identity');
    const row={id,redirect_count:0,hops:[],content_status:'unverified'};
    try{
      let u=publicHttps(selected[0].url);const visited=new Set();
      for(let i=0;i<4;i++){
        if(visited.has(u.href)){row.content_status='redirect_loop';break;}visited.add(u.href);
        let r;try{r=await httpsRequest(u.href);}catch(e){row.hops.push({host:u.hostname,http_status:null,body_bytes:null,error_class:errorClass(e)});row.content_status='transport_blocked';break;}
        const status=Number.isInteger(r.status)&&r.status>=100&&r.status<=599?r.status:null;
        row.hops.push({host:u.hostname,http_status:status,body_bytes:Buffer.isBuffer(r.body)?r.body.length:null});
        if(REDIRECTS.has(status)){row.redirect_count++;if(!r.location){row.content_status='redirect_missing_destination';break;}u=publicHttps(new URL(r.location,u).href);if(i===3)row.content_status='redirect_limit';continue;}
        if(status===null||status<200||status>=300){row.content_status='non_2xx_status';break;}
        Object.assign(row,verifyContent(id,r.body));break;
      }
    }catch(e){row.content_status=errorClass(e);}
    rows.push(row);
  }
  console.log(JSON.stringify({diagnostic_only:true,approval:false,receipt_count:0,sources:rows},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error(JSON.stringify({diagnostic_only:true,error_class:'input_or_execution_preflight_failed'}));process.exitCode=2;});

