// Original, offline pedagogical starting points; no claims of official curriculum mapping.
export const creativeAges={
 infantil:[['infantil-1','Bebês · até 1 ano e 6 meses'],['infantil-2','1 ano e 7 meses a 3 anos e 11 meses'],['infantil-3','4 a 5 anos']],
 fundamental:[['fundamental-1','Anos iniciais'],['fundamental-2','Anos finais']],
 medio:[['medio','Ensino Médio']]
};
export const creativeKinds=[
 ['story','Histórias ilustradas'],['art','Artes e moldes'],['cards','Jogos e cartões'],
 ['routine','Rotina visual'],['play','Brincadeiras e vivências'],['poster','Cartazes e murais'],
 ['activity','Atividades'],['presentation','Apresentações'],['assessment','Avaliações revisáveis']
];
export const allowedKinds=segment=>creativeKinds.filter(([k])=>segment==='infantil'? !['activity','presentation','assessment'].includes(k):!['routine','play'].includes(k));
export const routineDefaults=()=>['Acolhimento','Roda de conversa','Brincadeira','Higiene','Lanche','Vivência','Descanso','Despedida'].map((label,icon)=>({label,icon}));
export const creativeDurations=[['day','1 dia'],['week','1 semana'],['month','1 mês']];
export const derivedAge=r=>r?.segment==='infantil'?'infantil-'+r.grade:r?.segment==='fundamental'?(r.grade<=5?'fundamental-1':'fundamental-2'):'medio';
export const labelForKind=k=>creativeKinds.find(([id])=>id===k)?.[1]??'Material';
const ageText={
 'infantil-1':'Ofereça em intervalos breves, respeitando o interesse, o descanso e as iniciativas dos bebês. Use materiais grandes, seguros, laváveis, sem peças soltas; supervisão contínua do adulto.',
 'infantil-2':'Ofereça escolhas simples, momentos de movimento e exploração. Use materiais grandes, seguros e atóxicos, sem peças soltas; o adulto supervisiona e prepara recortes.',
 'infantil-3':'Convide as crianças a explorar, imaginar, escolher materiais e compartilhar descobertas. Use materiais atóxicos e supervisione ferramentas, sem exigir um resultado artístico igual.',
 'fundamental-1':'Use exemplos concretos, linguagem clara e espaço para diferentes formas de expressão; adapte a complexidade ao ano da turma.',
 'fundamental-2':'Inclua investigação, argumentação, trabalho coletivo e produção autoral; ajuste ao componente e aos conhecimentos prévios.',
 medio:'Inclua reflexão crítica, análise de evidências e autonomia; ajuste ao componente curricular e ao itinerário da escola.'
};
export function offlineItem(kind,theme,age){
 const context=ageText[age];
 if(!context)throw new TypeError('invalid age');
 const lower=theme;
 const variants={
 story:['História: '+theme,'Vamos imaginar uma descoberta sobre '+lower+'.\nO que você vê, ouve e sente? Imagine um personagem que encontra algo interessante pelo caminho. Ele convida a turma a descobrir o que pode acontecer a seguir.\nConverse: o que você faria? Como a história poderia terminar? Incentive as crianças a criar seu próprio final.'],
 art:['Ateliê: '+theme,'Prepare papel de diferentes texturas, materiais seguros para desenho e uma coleção de formas grandes. Convide a turma a escolher, combinar cores, produzir marcas e experimentar uma composição livre sobre '+lower+'.\nObserve as escolhas e escute as explicações, sem modelo obrigatório.'],
 cards:['Cartões: '+theme,'Prepare cartões em pares com imagens ou símbolos relacionados ao tema. Explore as figuras nomeando e descrevendo, comparando formas e criando associações. Para os maiores, convide a brincar de memória com regras combinadas. Para bebês, use somente imagens grandes apresentadas pelo adulto, sem peças soltas.'],
 routine:['Rotina: '+theme,'Organize com a turma os cartões que representam as vivências do dia, em ordem flexível.\nUse cartões com imagens para conversar sobre o que acontece agora e depois. Ajuste a sequência conforme as necessidades da turma.'],
 play:['Vivências: '+theme,'Organize uma exploração sensorial e uma roda de conversa; convide a turma a observar, perguntar, brincar e compartilhar ideias sobre '+lower+'. Sugira movimento, faz de conta e exploração de materiais, respeitando a participação voluntária.\nRegistre o que realmente ocorreu e planeje a próxima oportunidade a partir das observações.'],
 poster:['Mural: '+theme,'Monte um painel coletivo com o título '+lower+'. Reserve espaço para desenhos, palavras ditadas, descobertas e contribuições. Use imagens autorizadas ou criações próprias; privilegie produções e vozes das crianças.'],
 activity:['Atividade: '+theme,'Apresente uma situação-problema relacionada ao tema. Convide a turma a levantar hipóteses, investigar em pequenos grupos, representar descobertas e comparar estratégias. Finalize com uma síntese construída em conjunto.'],
 presentation:['Apresentação: '+theme,'Slide 1 — Pergunta mobilizadora.\nSlide 2 — O que já sabemos?\nSlide 3 — Exemplo concreto ou fonte a conferir.\nSlide 4 — Discussão e investigação.\nSlide 5 — Síntese produzida pela turma.'],
 assessment:['Avaliação: '+theme,'Questão 1: explique uma ideia central do tema e dê um exemplo.\nQuestão 2: compare duas situações e justifique sua resposta.\nCritérios: clareza, pertinência e justificativa.\nReferência de correção: professor adapta e confere a resposta esperada conforme o conteúdo efetivamente trabalhado.']
 };
 if(kind==='story'&&/animal|animais|floresta|bicho|natureza/i.test(theme)&&age.startsWith('infantil')){
  variants.story=['A raposinha curiosa',age==='infantil-1'?'Olhe a raposinha. Ela para e escuta. Uu, uu! É a coruja. Onde está a coruja? Mostre a figura e espere a reação do bebê. Repita com pausas e gestos.':age==='infantil-2'?'A raposinha caminhava pela floresta. Ouviu: uu, uu! Era a coruja. Ela viu uma borboleta e acompanhou suas asas. Que som você quer imitar? Vamos inventar um gesto para cada animal.':'A raposinha acordou curiosa. No caminho ouviu um som diferente: uu, uu! A coruja explicou que cada animal tem seu próprio jeito de se comunicar. Juntas encontraram a capivara perto da água e observaram uma borboleta nas flores. Ao voltar, a raposinha contou que escutar e observar era tão divertido quanto falar.\nConverse: que sons você ouve onde mora? Que outro encontro poderia acontecer? Convide a turma a inventar e desenhar o final.'];
 }
 const [title,body]=variants[kind]??[];
 if(!title)throw new TypeError('invalid kind');
 return {kind,title,text:body+'\n\n'+context,...(kind==='routine'?{routineItems:routineDefaults()}: {})};
}

// Pure, local prompt preparation. Only catalog choices enter the prompt;
// the teacher may copy it to a separately chosen service at their discretion.
export const artSubjects=[['floresta','Animais da floresta'],['natureza','Plantas e natureza'],['cores','Formas e cores'],['rotina','Rotina e convivência'],['ceu','Céu e espaço'],['historias','Personagens de fantasia'],['matematica','Matemática e padrões'],['cultura','Cultura e diversidade']];
export const artStyles=[['watercolor','Aquarela suave'],['cutpaper','Papel recortado'],['outline','Contorno para colorir'],['flat','Ilustração simples e colorida']];
export const artFormats=[['poster','Cartaz vertical'],['story','Cena de história'],['cards','Cartões ilustrados'],['activity','Folha de atividade']];
export function artPrompt({age,subject,style,format}){
 const ageLabel=Object.values(creativeAges).flat().find(([id])=>id===age)?.[1];
 const topic=artSubjects.find(([id])=>id===subject)?.[1],look=artStyles.find(([id])=>id===style)?.[1],output=artFormats.find(([id])=>id===format)?.[1];
 if(!ageLabel||!topic||!look||!output)throw TypeError('invalid_art_choices');
 return `Crie uma ilustração pedagógica original sobre ${topic}, destinada a ${ageLabel}. Formato: ${output}. Estilo: ${look}. Use composição legível, contraste adequado, diversidade respeitosa e espaço livre para o professor adaptar. Sem marcas, logotipos, personagens protegidos, nomes, fotografias; sem dados pessoais de crianças; sem texto pequeno ou ilegível. ${age.startsWith('infantil')?'Priorize figuras grandes, brincadeira e exploração, sem avaliação ou comparação das crianças.':'Adequar complexidade ao nível de ensino.'} A imagem será conferida pelo professor antes de uso.`;
}
