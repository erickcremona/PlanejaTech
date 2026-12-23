import { readFileSync, writeFileSync } from 'node:fs';
import { collectResearch } from '../tools/IntegraTech.IA.Toolkit/scripts/lib/domain-research.mjs';
const context=JSON.parse(readFileSync('research-input/contexto-inicial.json','utf8'));
const full=JSON.parse(readFileSync('research-input/levantamento-dominio-com-tecnologia.json','utf8'));
const diagnostics=[];
for(const source of full.sources){
  // A transport-only probe, not a consultation or accepted preparation; do not retain partial receipts.
  const probe={...structuredClone(full),sources:[source],synthesis:[{topic:'Diagnóstico de transporte',finding:'Verificar acesso à referência selecionada.',kind:'hypothesis',source_ids:[source.id]}],coverage:[{topic:'Diagnóstico de transporte',rationale:'Somente verificar acesso.',source_ids:[source.id]}],capability_recommendations:{categories:['plugins','skills','agents','tools'].map(category=>({category,outcome:'defer',rationale:'Não avaliado nesta sondagem.',item_ids:[]})),items:[]}};
  try { await collectResearch({context,preparation:probe}); diagnostics.push({id:source.id,host:new URL(source.url).hostname,status:'accessible'}); }
  catch(error){ diagnostics.push({id:source.id,host:new URL(source.url).hostname,status:'blocked',reason:String(error.message).slice(0,400)}); }
  console.log(JSON.stringify(diagnostics.at(-1)));
}
writeFileSync('research-output/source-diagnostics.json',JSON.stringify(diagnostics,null,2)+'\n',{flag:'wx'});
