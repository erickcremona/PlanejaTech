// Diagnostic only: exact R3 input and guarded transport. No receipts or remote writes.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
const sha=b=>createHash('sha256').update(b).digest('hex');
const PREP='5766eb8355944911c443f6b787ef302361757b39c60799ffbb7df39e3abe0e20';
const TRANSPORT='bb0ba715da55e1a09119fe90938f1ce5abe998c99ad8259a56f97bcc8317648f';
const IDS=['ldb','bncc','lgpd','anpd'];
const TARGETS=['ldb'];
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
function ldbScope(t,start,end){
  const hits=[...t.matchAll(start)];
  if(hits.length!==1)return '';
  const after=t.slice(hits[0].index);
  const at=after.search(end);
  if(at<1||at>18000)return '';
  return after.slice(0,at);
}
function ldbMarkers(t){
  const s24=ldbScope(t,/\bart\.?\s*24\.\s*a educacao basica/g,/\bart\.?\s*25\./);
  const s26=ldbScope(t,/\bart\.?\s*26\.\s*os curriculos/g,/\bart\.?\s*26-a\./);
  const s31=ldbScope(t,/\bart\.?\s*31\.\s*a educacao infantil/g,/\bart\.?\s*32\./);
  const v24=s24.match(/\bv\s*[-–]\s*a verificacao do rendimento escolar observara os seguintes criterios\s*:(.{1,4500}?)\bvi\s*[-–]/)?.[1]??'';
  return {
    identity:/camara dos deputados/.test(t)&&/centro de documentacao e informacao/.test(t)&&/lei\s*(?:n[.o ]*)?9[. ]?394.{0,40}20 de dezembro de 1996/.test(t),
    art24Va:/\ba\)\s*avaliacao continua e cumulativa.{0,350}prevalencia dos aspectos qualitativos sobre os quantitativos/.test(v24),
    art24Ve:/\be\)\s*obrigatoriedade de estudos de recuperacao.{0,250}de preferencia paralelos ao periodo letivo.{0,250}baixo rendimento escolar.{0,250}regimentos/.test(v24),
    art26Caput:/os curriculos da educacao infantil, do ensino fundamental e do ensino medio.{0,100}base nacional comum.{0,250}parte diversificada.{0,250}caracteristicas regionais e locais/.test(s26),
    art26Current9B:/§\s*9\s*(?:o\s*)?[-–]\s*b\.\s*educacao politica e direitos da cidadania.{0,180}componente curricular obrigatorio.{0,250}lei\s*(?:n[.o ]*)?15[. ]?468.{0,50}13\s*\/\s*7\s*\/\s*2026/.test(s26),
    art31I:/\bi\s*[-–]\s*avaliacao mediante acompanhamento e registro do desenvolvimento das criancas.{0,150}sem o objetivo de promocao/.test(s31),
    art31V:/\bv\s*[-–]\s*expedicao de documentacao.{0,150}processos de desenvolvimento e aprendizagem da crianca/.test(s31)
  };
}

function markers(id,t){
  if(id==='ldb')return ldbMarkers(t);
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

