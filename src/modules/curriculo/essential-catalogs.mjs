import {areas,infantFields,itinerary} from './segmentos.mjs';
export const catalogNames=Object.freeze({schools:'Escolas',infantil:'Campos de experiências',fundamental:'Componentes do Fundamental',medio:'Componentes do Médio',periods:'Periodicidades',shifts:'Turnos',instruments:'Instrumentos avaliativos',resources:'Recursos',models:'Modelos de documentos',concepts:'Conceitos avaliativos',observationKinds:'Aspectos de acompanhamento'});
const raw={
 schools:[],infantil:infantFields,fundamental:['Matemática','Língua Portuguesa','Ciências','História','Geografia','Arte','Educação Física','Língua Inglesa','Ensino Religioso','Outra'],
 medio:Object.entries(areas).flatMap(([area,components])=>[...components.map(label=>({label,area,kind:'fgb'})),{label:itinerary(area),area,kind:'ifa'}]),
 periods:['Semanal','Quinzenal','Mensal','Bimestral','Trimestral','Semestral','Anual','Outro'],
 shifts:['Manhã','Tarde','Integral','Noite'],
 instruments:['Atividade','Prova','Projeto','Produção textual','Observação','Tarefa','Avaliação diagnóstica','Autoavaliação','Seminário','Portfólio','Recuperação'],
 resources:['Papel e lápis','Livros','Jogos pedagógicos','Materiais recicláveis','Projetor','Quadro','Vídeo','Áudio','Computador','Materiais manipuláveis','Biblioteca','Laboratório'],
 concepts:['Em desenvolvimento','Adequado','Aprofundado','Precisa de retomada'],
 observationKinds:['Aprendizagem','Participação','Organização e autonomia','Interação e colaboração','Observação pedagógica','Intervenção','Atividade de recuperação','Devolutiva','Próximo passo'],
 models:['Plano de aula','Sequência didática','Plano semanal','Plano bimestral','Relatório descritivo','Relatório individual de acompanhamento','Parecer descritivo','Registro para conselho de classe']
};
export const catalogKey=value=>value.trim().normalize('NFC').toLocaleLowerCase('pt-BR');
const slug=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
export const periodCodes=['semanal','outro','mensal','bimestral','trimestral','semestral','outro','outro'];
export const seedOptions=Object.freeze(Object.entries(raw).flatMap(([group,items])=>items.map((entry,index)=>{
 const obj=typeof entry==='string'?{label:entry}:entry;
 return Object.freeze({id:'seed-'+group.toLowerCase()+'-'+slug(obj.label),group,label:obj.label,area:obj.area??'',kind:obj.kind??(group==='periods'?periodCodes[index]:''),active:true,revision:1,seed:true});
})));
const sql=value=>"'"+String(value).replaceAll("'","''")+"'";
export function seedSql(){
 return seedOptions.map(o=>'INSERT INTO essential_options(id,group_id,label,label_key,area,kind,active,revision,seed,seed_version) VALUES('+[o.id,o.group,o.label,catalogKey(o.label),o.area,o.kind].map(sql).join(',')+',1,1,1,1);').join('\n');
}
