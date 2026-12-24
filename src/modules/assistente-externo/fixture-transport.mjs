// No network. Exercise the real request builder/response parser with canned protocol-shaped responses.
import {createProviderTransport} from './transport.mjs';
export const fixtureKey='PlanejaTech-FIXTURE-NOT-A-KEY';
export function makeFixtureTransport(){return createProviderTransport({fetchImpl:async(url,opts)=>{
 const body=JSON.parse(opts.body),common='Sugestão fictícia do contrato: organize uma proposta coerente com o segmento e o tema; revise e adapte ao planejamento antes de usar.';
 const prompt=body.input??body.messages?.[0]?.content??body.contents?.[0]?.parts?.[0]?.text;
 const text=prompt?.includes('Educação Infantil')?'Sugestão fictícia do contrato: organize vivências, brincadeiras e observação descritiva sem notas, classificação ou provas formais. Revise para o contexto da turma.':common;
 let data;if(url.startsWith('https://api.openai.com/'))data={status:'completed',model:body.model,output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}],usage:{input_tokens:250,output_tokens:150}};
 else if(url.startsWith('https://api.anthropic.com/'))data={model:body.model,stop_reason:'end_turn',content:[{type:'text',text}],usage:{input_tokens:250,output_tokens:150}};
 else if(url.startsWith('https://generativelanguage.googleapis.com/'))data={modelVersion:url.split('/models/')[1].split(':')[0],candidates:[{finishReason:'STOP',content:{parts:[{text}]}}],usageMetadata:{promptTokenCount:250,candidatesTokenCount:130,thoughtsTokenCount:20,totalTokenCount:400}};
 else throw Error('unknown_fixture_url');
 return new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
}})}
