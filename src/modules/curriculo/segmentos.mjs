// Shared, data-only contract for local curriculum and the browser.
// Grade codes are scoped to the segment; existing Fundamental records are unchanged.
export const segments=[['fundamental','Ensino Fundamental'],['infantil','Educação Infantil'],['medio','Ensino Médio']];
export const infantFields=['O eu, o outro e o nós','Corpo, gestos e movimentos','Traços, sons, cores e formas','Escuta, fala, pensamento e imaginação','Espaços, tempos, quantidades, relações e transformações','Campos de experiências integrados'];
export const infantGroups=[['1','Bebês (creche, até 1 ano e 6 meses)'],['2','Crianças bem pequenas (creche, 1 ano e 7 meses a 3 anos e 11 meses)'],['3','Crianças pequenas (pré-escola, 4 a 5 anos e 11 meses)']];
export const areas={
 'Linguagens e suas Tecnologias':['Língua Portuguesa','Língua Inglesa','Arte','Educação Física'],
 'Matemática e suas Tecnologias':['Matemática'],
 'Ciências da Natureza':['Biologia','Física','Química'],
 'Ciências Humanas e Sociais Aplicadas':['Filosofia','Geografia','História','Sociologia']
};
export const itinerary=area=>'Itinerário de aprofundamento · '+area;
export const validSegment=segment=>segments.some(([value])=>value===segment);
export const validGrade=(segment,grade)=>validSegment(segment)&&Number.isSafeInteger(grade)&&grade>=1&&grade<=(segment==='fundamental'?9:3);
export function validReference(segment,name){
 if(segment==='fundamental')return true;
 if(segment==='infantil')return infantFields.includes(name);
 return segment==='medio'&&Object.entries(areas).some(([area,components])=>components.includes(name)||itinerary(area)===name);
}
export function referenceArea(name){return Object.entries(areas).find(([area,components])=>components.includes(name)||itinerary(area)===name)?.[0]||''}
export function gradeOptions(segment){return segment==='infantil'?infantGroups:Array.from({length:segment==='medio'?3:9},(_,i)=>[String(i+1),segment==='medio'?(i+1)+'ª série':(i+1)+'º ano'])}

export function canonicalReference(segment,name){
 if(segment==='fundamental')return name;
 const key=v=>v.toLocaleLowerCase('pt-BR').normalize('NFC');
 const references=segment==='infantil'?infantFields:segment==='medio'?Object.entries(areas).flatMap(([area,components])=>[...components,itinerary(area)]):[];
 return references.find(v=>key(v)===key(name))??name;
}
