import {test,expect} from '@playwright/test';
import {fixture} from './acomp-fixture.mjs';
const id=()=>crypto.randomUUID();
test('runtime browser continua legado após migração do novo acervo e retomada',async({page})=>{
 const h=await fixture(page);
 try{
  const nav=page.getByRole('navigation',{name:'Menu principal'});await nav.getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Estúdio Criativo',exact:true})).toBeVisible();
  const old=await h.api('/api/animation',{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Animação legada QA',age:'infantil-3',scenes:[{text:'Cena fictícia',background:'forest',character:'fox',motion:'walk',duration:4}]},confirmed:true});
  const project=await h.api('/api/studio2',{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Novo projeto QA',age:'infantil-3',kind:'video',theme:'Floresta',objectives:'Brincar',scenes:[],slides:[],tracks:[],characters:[]}});
  await h.reopen();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();
  expect(await h.api('/api/studio2',{action:'get',projectId:project.id})).toEqual(project);
  expect(await h.api('/api/animation',{action:'get',projectId:old.id})).toEqual(old);
  await nav.getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Estúdio Criativo',exact:true})).toBeVisible();
 }finally{await h.close()}
});
