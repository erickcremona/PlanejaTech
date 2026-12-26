import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {httpsRequest,publicHttps,inspectResearchRoute} from '../../../tools/PlanejaTech.IA.Toolkit/scripts/lib/domain-research.mjs';
const file=process.argv[2],out=process.argv[3],p=JSON.parse(fs.readFileSync(file));
const ids=['android-muxer','android-extractor','mdn-audio'];
const target=p.sources.filter(s=>ids.includes(s.id));if(target.length!==3)throw Error('required probe sources missing');
const alternative=raw=>{
 const u=new URL(raw);if(u.hostname!=='raw.githubusercontent.com')throw Error('unexpected pinned source');
 const [owner,repo,ref,...path]=u.pathname.slice(1).split('/');
 if(!/^[a-f0-9]{40}$/.test(ref))throw Error('source not pinned');
 return 'https://api.github.com/repos/'+owner+'/'+repo+'/contents/'+path.join('/')+'?ref='+ref;
};
const digest=b=>createHash('sha256').update(b).digest('hex');
async function observe(urlText,mode){
 let url=publicHttps(urlText);const visited=new Set(),stages=[];
 try{
  for(let i=0;i<4;i++){
   if(visited.has(url.href))throw Error('redirect_loop');visited.add(url.href);
   const response=await httpsRequest(url.href);
   stages.push({host:url.hostname,status:response.status,bytes:Buffer.isBuffer(response.body)?response.body.length:0});
   if([301,302,303,307,308].includes(response.status)){if(!response.location)throw Error('missing_redirect');url=publicHttps(new URL(response.location,url).href);continue;}
   if(response.status<200||response.status>=300||!Buffer.isBuffer(response.body)||!response.body.length||response.body.length>2*1024*1024||!response.body.toString('utf8').trim())return {status:'ineligible_response',stages};
   let decoded=response.body,blob=null;
   if(mode==='api'){const o=JSON.parse(response.body.toString('utf8'));if(o.encoding!=='base64'||typeof o.content!=='string'||typeof o.sha!=='string'||! /^[a-f0-9]{40}$/.test(o.sha))throw Error('invalid_api_source');decoded=Buffer.from(o.content,'base64');blob=createHash('sha1').update(Buffer.from('blob '+decoded.length+'\0')).update(decoded).digest('hex');if(blob!==o.sha||decoded.length!==o.size)throw Error('source_blob_mismatch');}
   return {status:'observed_response',stages,bodySha256:digest(response.body),decodedSha256:digest(decoded),decodedBytes:decoded.length,blob};
  }
  return {status:'redirect_limit',stages};
 }catch(e){const m=String(e?.message??'');const category=/proxy/i.test(m)?'proxy_policy':/DNS/i.test(m)?'dns':/HTTPS falhou/i.test(m)?'curl_or_tls_or_transport':/público|endereç/i.test(m)?'public_destination_policy':/redirect/i.test(m)?'redirect':/api_source|blob_mismatch/.test(m)?m:'other';return {status:'blocked',category,stages};}
}
const evidence={schema_version:1,approval:false,receipt:false,scope:'diagnostic only',route:inspectResearchRoute().reason_code,targets:[]};
for(const s of target){evidence.targets.push({id:s.id,original:await observe(s.url,'raw'),alternative:await observe(alternative(s.url),'api')});fs.writeFileSync(out,JSON.stringify(evidence,null,2)+'\n');}
