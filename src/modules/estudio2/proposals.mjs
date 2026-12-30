// Browser-safe, deterministic local suggestions. No provider or I/O.
const ages=new Set(['infantil-1','infantil-2','infantil-3']),kinds=new Set(['kit','video','slides']);
const bad=/<\/?[a-z][^>]*>|<[!?][^>]*>|[a-z][a-z0-9+.-]*:\/\/|(?:^|[^\w])(?:www\.|\/\/[a-z0-9]|javascript:|data:[^\s,]*,|file:|blob:|mailto:|tel:[+0-9])/iu;
const invalid=field=>{throw Object.assign(new Error('validation_error'),{code:'validation_error',field});};
function text(value,field,max,required=true){if(typeof value!=='string'||!value.isWellFormed()||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value))invalid(field);const s=value.trim().normalize('NFC');if(required&&!s||[...s].length>max||bad.test(s))invalid(field);return s;}
function variant(value){if(!Number.isSafeInteger(value)||value<0||value>100000)invalid('variant');return value;}
const limit=(v,n)=>[...v].slice(0,n).join('');
const agePrompt={'infantil-1':'Explore gestos, sons e objetos seguros com mediação próxima.', 'infantil-2':'Convide a experimentar, imitar e brincar em pequenos grupos.', 'infantil-3':'Convide a imaginar, conversar e criar junto com a turma.'};
const directions=['Descobrir juntos','Inventar outra possibilidade','Explorar com calma','Compartilhar descobertas'];
export function makeStudioProposal({kind,age,theme,objectives,variant:v=0}={}){
 if(!kinds.has(kind)||!ages.has(age))invalid('kind');
 theme=text(theme,'theme',400);objectives=text(objectives,'objectives',1500);v=variant(v);
 const direction=directions[v%directions.length],guidance=agePrompt[age],base=`${direction}: ${limit(theme,240)}. ${guidance} Objetivo: ${limit(objectives,900)}.`;
 const materials=kind==='kit'?[{kind:'story',title:'História para imaginar',text:`${base} Crie uma pequena história e deixe as crianças escolherem o próximo acontecimento.`},{kind:'art',title:'Arte com formas e cores',text:`${base} Ofereça materiais adequados à idade e acolha as diferentes produções.`},{kind:'play',title:'Brincadeira em grupo',text:`${base} Convide a turma a experimentar movimentos e combinar novas regras.`},{kind:'cards',title:'Cartões para conversar',text:`${base} Prepare cartões simples para observar, nomear e compartilhar.`}]:[];
 return {title:limit(`${direction}: ${theme}`,120),notes:`${base} Modelo local para adaptar; confira com a turma antes de usar.`,materials};
}
export function makeCharacterProposal({name,description,style,variant:v=0}={}){
 name=text(name,'name',80);description=text(description,'description',600);style=text(style,'style',120,false);v=variant(v);
 const endings=['Sugestão: explore gestos gentis.','Sugestão: imagine uma expressão curiosa.','Sugestão: varie o gesto, mantendo a aparência.','Sugestão: convide a compartilhar uma descoberta.'];
 const suffix=' '+endings[v%endings.length];return {name,description:[...description].length+[...suffix].length<=600?description+suffix:description,style};
}
