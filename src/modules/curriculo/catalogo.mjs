// Production remains unavailable until an official local source is verified.
// Test fixtures are deliberately separate; never present one as BNCC.
export function unavailableCatalog(){return Object.freeze({info:Object.freeze({available:false,kind:'unavailable',message:'Catálogo BNCC oficial ainda não conferido. Você pode continuar sem selecionar habilidade.'}),search:()=>[],lookup:()=>null});}
export function createCatalog(data,{allowFixture=false}={}){
 if(!allowFixture||data?.kind!=='qa_fixture'||typeof data.source!=='string'||!data.source.trim()||typeof data.version!=='string'||!data.version.trim()||!Array.isArray(data.entries)||!data.entries.length||data.entries.length>1000)throw Error('catalog_not_verified');
 const map=new Map();
 for(const item of data.entries){if(typeof item.id!=='string'||!item.id.startsWith('FICTICIO-')||typeof item.text!=='string'||!item.text.trim()||item.text.length>500||map.has(item.id))throw Error('catalog_not_verified');map.set(item.id,Object.freeze({id:item.id,text:item.text,source:data.source,version:data.version,kind:'qa_fixture'}));}
 return Object.freeze({info:Object.freeze({available:true,kind:'qa_fixture',source:data.source,version:data.version}),lookup:id=>map.get(id)??null,search:q=>typeof q==='string'?[...map.values()].filter(x=>(x.id+' '+x.text).toLocaleLowerCase('pt-BR').includes(q.trim().toLocaleLowerCase('pt-BR'))):[]});
}
