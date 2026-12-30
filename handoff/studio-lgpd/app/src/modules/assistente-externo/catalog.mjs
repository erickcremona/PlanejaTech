// Versioned research snapshot. Internal conservative ceilings (not supplier invoice rates).
// All monetary units are integer micro-USD per million tokens. No arbitrary endpoint/model.
export const priceVersion='2026-12-23-ceiling-v1';
export const priceValidUntil='2026-12-31T23:59:59Z';
export const models=Object.freeze([
 Object.freeze({provider:'openai',label:'OpenAI',id:'gpt-6.1-terra',modelLabel:'GPT-6.1 Terra',maxInput:1050000,maxOutput:128000,inputRate:6000000,outputRate:15000000,source:'https://developers.openai.com/api/docs/models/gpt-6.1-terra'}),
 Object.freeze({provider:'anthropic',label:'Anthropic',id:'claude-sonnet-5-6',modelLabel:'Claude Sonnet 5.6',maxInput:1000000,maxOutput:128000,inputRate:10000000,outputRate:30000000,source:'https://platform.claude.com/docs/en/models/overview'}),
 Object.freeze({provider:'google',label:'Google',id:'gemini-3.5-flash-lite',modelLabel:'Gemini 3.5 Flash-Lite',maxInput:1048576,maxOutput:65536,inputRate:1500000,outputRate:10000000,source:'https://aistudio.google.com/docs/models/gemini-3.5-flash-lite'})
]);
export const segments=Object.freeze({infantil:'Educação Infantil',fundamental:'Ensino Fundamental',medio:'Ensino Médio'});
export const topics=Object.freeze({general:'Tema geral de aprendizagem',literacy:'Linguagem e leitura',math:'Matemática e raciocínio',science:'Ciências e investigação',history:'História e sociedade',arts:'Arte e criatividade',movement:'Corpo e movimento',nature:'Natureza e ambiente',animated_story:'Roteiro de vídeo educativo animado',animated_story_alternative:'Novo roteiro de vídeo educativo animado, por outra perspectiva'});
export const kinds=Object.freeze({plan:{label:'Estrutura de aula ou vivência',field:'methodology'},activities:{label:'Atividades',field:'activities'},assessment:{label:'Avaliação',field:'assessment'},rubrics:{label:'Rubrica / critérios',field:'assessment'},test:{label:'Prova ou atividade avaliativa',field:'assessment'},materials:{label:'Materiais de apoio',field:'resources'},adaptation:{label:'Adaptação pedagógica',field:'activities'}});
const invalid=()=>{throw Error('invalid_provider_input')};
export function modelFor(provider,id){const row=models.find(m=>m.provider===provider&&m.id===id);if(!row)invalid();return row}
export function quoteCost(m,now=new Date()){const r=modelFor(m.provider,m.id);if(!(now instanceof Date)||!Number.isFinite(now.getTime())||now.getTime()>Date.parse(priceValidUntil)||now.getTime()<Date.parse('2026-12-23T00:00:00Z'))throw Error('price_stale');return usageCost(r,{input:r.maxInput,output:r.maxOutput})}
export function usageCost(m,usage){const r=modelFor(m.provider,m.id);for(const [n,v] of [['maxInput',usage?.input],['maxOutput',usage?.output]])if(!Number.isSafeInteger(v)||v<0||v>r[n])invalid();
 const numerator=BigInt(usage.input)*BigInt(r.inputRate)+BigInt(usage.output)*BigInt(r.outputRate),value=Number((numerator+999999n)/1000000n);if(!Number.isSafeInteger(value))invalid();return value}
export function promptFor(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join('|')!=='kind|segment|topic'||typeof input.segment!=='string'||typeof input.kind!=='string'||typeof input.topic!=='string'||!Object.hasOwn(segments,input.segment)||!Object.hasOwn(kinds,input.kind)||!Object.hasOwn(topics,input.topic))invalid();
 if(input.segment==='infantil'&&['test','rubrics'].includes(input.kind))invalid();
 const guidance=input.segment==='infantil'?'Priorize brincadeiras, interações, vivências e observação descritiva, sem notas, provas formais ou classificação.':input.segment==='medio'?'Respeite o currículo da rede, sem presumir itinerários, escalas ou habilidades oficiais.':'Respeite o currículo da rede sem presumir escalas ou habilidades oficiais.';
 return 'Você é um apoio pedagógico ao professor brasileiro. Produza uma sugestão em português, com até 1000 caracteres, clara, prática e editável. Não invente códigos BNCC, dados de estudantes ou fatos da turma. Professor revisará o resultado. Segmento: '+segments[input.segment]+'. Tema neutro: '+topics[input.topic]+'. Tipo: '+kinds[input.kind].label+'. '+guidance+(input.topic.startsWith('animated_story')?' Proponha cenas curtas, em linhas separadas, com uma legenda de até 220 caracteres por cena. Sugira personagens fictícios e ações criativas; não determine atividade obrigatória.': '');
}
export function formatUSD(micros){return new Intl.NumberFormat('pt-BR',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:6}).format(micros/1e6)}
