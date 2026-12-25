// Ateliê: deterministic suggestions for teacher-led creation. No network,
// people, official curriculum codes or automatic evaluation are involved.
import {creativeAges} from './catalog.mjs';

export const ideaCategories=Object.freeze([
 {id:'story',label:'Histórias interativas',kind:'story',icon:'📖',description:'Invente personagens, escolhas e finais diferentes.'},
 {id:'theater',label:'Teatro de personagens',kind:'play',icon:'🎭',description:'Crie uma cena para brincar de representar.'},
 {id:'game',label:'Jogos e ordenação',kind:'cards',icon:'🧩',description:'Explore pares, sequências e descobertas, sem competição.'},
 {id:'art',label:'Artes abertas e moldes',kind:'art',icon:'🎨',description:'Explore materiais e formas, sem um resultado obrigatório.'},
 {id:'emotion',label:'Emoções e combinados',kind:'poster',icon:'💛',description:'Converse sobre sentimentos e construa combinados juntos.'},
 {id:'play',label:'Brincadeiras e exploração',kind:'play',icon:'🍃',description:'Imagine vivências corporais, sensoriais e de investigação.'}
].map(Object.freeze));

const ages=creativeAges.infantil.map(([k])=>k);
const guidance={
 'infantil-1':'Para bebês: proponha breves momentos de interação. Observe gestos e olhares, aguarde respostas e respeite pausas. O adulto conduz e utiliza materiais grandes, íntegros, laváveis, sem peças soltas; supervisão contínua.',
 'infantil-2':'Para crianças bem pequenas: ofereça duas escolhas concretas, gestos e palavras simples. O adulto prepara os materiais grandes, íntegros e atóxicos, sem peças soltas; supervisione e permita participar ou observar.',
 'infantil-3':'Para crianças de 4 a 5 anos: convide a criar outras possibilidades, explicar escolhas e conversar em grupo. O adulto adapta os materiais e supervisiona recortes e ferramentas. Respeite a participação voluntária e as diferentes formas de expressão.'
};
const prompts={
 story:[
 ['Um encontro inesperado','Um personagem descobre algo diferente pelo caminho. Convide a imaginar quem ele encontra e como pede ajuda.\nPossibilidade A: ele chama um amigo para descobrir juntos.\nPossibilidade B: ele observa com calma e conta a novidade depois.\nRoda de conversa: qual final você inventaria? Como o personagem se sentiu?'],
 ['A escolha do caminho','Dois caminhos aparecem durante uma aventura. Imagine uma surpresa em cada um e convide a turma a escolher.\nPossibilidade A: o personagem encontra alguém que precisa de companhia.\nPossibilidade B: volta por outro caminho e descobre algo novo.\nRoda de conversa: o que mudaria se você fosse o personagem? Que outro desfecho podemos criar?']
 ],
 theater:[
 ['Personagens se encontram','Cena 1: professor apresenta dois personagens com jeitos diferentes, usando gestos ou cartões grandes.\nCena 2: personagem A diz: “Posso brincar com você?”. Personagem B sugere uma forma de brincar juntos.\nCena 3: a turma inventa gesto, fala ou novo final. Convide as crianças a escolher papéis; representar não é obrigatório.'],
 ['Uma visita imaginária','Cena 1: o professor anuncia a chegada de uma visita imaginária.\nCena 2: um personagem pergunta: “O que podemos descobrir juntos?”. Outro apresenta uma ideia.\nCena 3: crianças podem sugerir falas, gestos e objetos imaginários. Encenem outro final se houver interesse.']
 ],
 game:[
 ['Pares de descobertas','Mostre figuras grandes relacionadas ao tema. Observe semelhanças e diferenças. Convide a encontrar um par possível e criar outra associação.\nAdapte a brincadeira com imagens apresentadas pelo adulto; para os maiores, proponha memória ou pares cooperativos. Não use pontuação, tempo obrigatório ou vencedores.'],
 ['Uma sequência que muda','Apresente imagens grandes de acontecimentos e explore o que vem antes, durante e depois. Convide a turma a propor uma nova ordem e contar a própria versão.\nPara os menores, o adulto apresenta uma figura de cada vez. Para os maiores, deixe construir outras sequências, sem uma única resposta obrigatória.']
 ],
 art:[
 ['Marcas e formas','Ofereça superfícies adequadas e materiais de desenho seguros. Convide a experimentar traços, cores, texturas e formas livremente.\nPrepare moldes grandes opcionais, sem exigir que sejam copiados. Converse sobre as escolhas e organize uma exposição das produções com autorização.'],
 ['Composição coletiva','Escolha com a turma um fundo de papel e formas grandes preparadas pelo adulto. Explore diferentes posições e combinações.\nConvide a criar livremente uma composição coletiva, sem modelo único. Deixe espaço para marcas individuais, diferentes ideias e descobertas.']
 ],
 emotion:[
 ['Um cartão, muitos sentimentos','Proponha figuras grandes que representem diferentes sentimentos em situações imaginadas. Converse: como o personagem pode estar se sentindo? O que poderia acolhê-lo?\nNão imponha rótulos à criança nem exija relato pessoal. Crie com a turma um combinado de cuidado, respeito e escuta.'],
 ['Nossa roda de convivência','Apresente um personagem imaginado em duas situações: quando deseja brincar e quando precisa de pausa. Explore emoções possíveis com gestos e imagens.\nConvide a turma a inventar cartões de combinados: pedir licença, ouvir, compartilhar e respeitar o espaço. Eles podem ser revistos em outras rodas.']
 ],
 play:[
 ['Exploração dos sentidos','Organize um espaço seguro para perceber cores, texturas, formas e movimentos. O adulto apresenta os materiais e acompanha a exploração, sem exigir tocar ou experimentar.\nConvide a descrever descobertas por gestos, palavras ou desenhos. Registre o que ocorreu e pense em outra oportunidade.'],
 ['Movimento e faz de conta','Em um espaço livre e seguro, imagine um percurso relacionado ao tema. Convide a criar gestos, posições e caminhos diferentes, sem velocidade obrigatória.\nO adulto acompanha e adapta o movimento às possibilidades individuais. Alterne exploração e pausa; deixe as crianças propor novas ideias.']
 ]
};
function validString(value,max,{multiline=false,required=true}={}){
 if(typeof value!=='string'||!value.isWellFormed()||(multiline?/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u:/[\u0000-\u001f\u007f-\u009f]/u).test(value))throw TypeError('invalid_text');
 const clean=value.trim().normalize('NFC');
 if((required&&!clean)||[...clean].length>max)throw TypeError('invalid_text');
 return clean;
}
function shape(input,keys){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!keys.includes(k)))throw TypeError('invalid_idea_input');
}
function config(input){
 const category=ideaCategories.find(x=>x.id===input.category);
 if(!category||!ages.includes(input.age))throw TypeError('invalid_idea_choices');
 return {category,age:input.age,theme:validString(input.theme,160)};
}
export function ideaProposal(input){
 shape(input,['category','age','theme','variant']);
 const {category,age,theme}=config(input);
 const variant=input.variant??0;
 if(!Number.isSafeInteger(variant)||variant<0)throw TypeError('invalid_variant');
 const [name,body]=prompts[category.id][variant%prompts[category.id].length];
 return {category:category.id,kind:category.kind,age,theme,title:name+' · '+theme,text:body+'\n\n'+guidance[age]};
}
// Blank and suggested material share the validated creative-kits store and
// retain the exact same review/duplicate/export permissions as existing kits.
export function ideaDraft(input){
 shape(input,['category','kind','age','theme','title','text']);
 const {category,age,theme}=config(input);
 if(input.kind!==category.kind)throw TypeError('invalid_kind');
 return {segment:'infantil',age,theme,duration:'day',origin:'offline',items:[{kind:category.kind,title:validString(input.title,220),text:validString(input.text,2200,{multiline:true})}]};
}
