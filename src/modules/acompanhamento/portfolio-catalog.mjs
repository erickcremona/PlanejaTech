// Category snapshots remain meaningful even when the teacher renames or deactivates the option.
export const portfolioCategories=Object.freeze([
 {id:'seed-observationkinds-producao-e-criacao',label:'Produção e criação'},
 {id:'seed-observationkinds-escuta-e-expressao',label:'Escuta e expressão'},
 {id:'seed-observationkinds-vivencia-e-descoberta',label:'Vivência e descoberta'}
]);
const key=v=>String(v??'').normalize('NFC').toLocaleLowerCase('pt-BR');
export const isPortfolioCategory=(id,label)=>portfolioCategories.some(c=>c.id===id||key(c.label)===key(label));
export const isPortfolioObservation=o=>o?.kind==='observation'&&isPortfolioCategory(o.categoryId,o.categoryLabel);
