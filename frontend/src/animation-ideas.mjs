export const filmAges=[['infantil-1','Bebês · até 1 ano e 6 meses'],['infantil-2','1 ano e 7 meses a 3 anos e 11 meses'],['infantil-3','4 a 5 anos']];
export const backgrounds=[['forest','Floresta'],['sky','Céu'],['classroom','Sala de aula'],['garden','Jardim'],['sea','Mar']];
export const characters=[['fox','Raposa'],['owl','Coruja'],['turtle','Tartaruga'],['bird','Pássaro'],['butterfly','Borboleta'],['none','Sem personagem']];
export const motions=[['still','Parado'],['float','Flutuar suavemente'],['walk','Caminhar'],['pop','Aparecer']];
export const blankScene=()=>({text:'',background:'forest',character:'fox',motion:'float',duration:6});
export const filmSeconds=scenes=>scenes.reduce((s,x)=>s+x.duration,0);
export function blankFilm(age='infantil-3'){return {title:'Meu filme animado',age,scenes:[blankScene()]}}
const ideas=[
 ['A floresta acordou. O que podemos observar?','Uma raposa curiosa encontra uma tartaruga.','Juntas descobrem uma nova maneira de brincar. Que outro final você inventaria?'],
 ['Um pássaro vê algo diferente perto do jardim.','A borboleta convida o pássaro a explorar outras cores.','Cada personagem compartilha uma ideia. Vamos contar outra história?'],
 ['A coruja observa o céu. O que será aquela forma?','Uma tartaruga segue devagar, olhando ao redor.','As duas fazem uma descoberta. Mostre com gestos o que aconteceu.']
];
export function localFilmProposal(theme,age,index=0){
 const title=String(theme||'Minha história').trim().slice(0,120)||'Minha história';
 const n=((index%ideas.length)+ideas.length)%ideas.length,pairs=[['fox','turtle','fox'],['bird','butterfly','bird'],['owl','turtle','owl']];
 const scenes=ideas[n].map((text,i)=>({...blankScene(),text:age==='infantil-1'?text.split(/[.!?]/)[0]+'.':text,background:n===1?'garden':n===2&&i===0?'sky':'forest',character:pairs[n][i],duration:age==='infantil-1'?4:6}));
 return {title,age,scenes};
}
export function scenesFromSuggestion(text){
 if(typeof text!=='string'||!text.trim()||text.length>2640||/<\/?[A-Za-z!]|(?:https?:\/\/|www\.)/i.test(text))throw new Error('Confira o texto: use apenas uma sugestão curta, sem links ou código.');
 const chunks=[];for(const paragraph of text.trim().split(/\n+/).filter(s=>s.trim())){let rest=paragraph.trim();while(rest.length>220){let cut=rest.lastIndexOf(' ',220);if(cut<1)cut=220;chunks.push(rest.slice(0,cut));rest=rest.slice(cut).trimStart()}if(rest)chunks.push(rest)}
 if(!chunks.length||chunks.length>12)throw new Error('A sugestão precisa caber em até 12 cenas. Edite o texto antes de usar.');
 return chunks.map((text,i)=>({...blankScene(),text,character:characters[i%5][0],duration:Math.min(6,Math.floor(60/chunks.length))}));
}
