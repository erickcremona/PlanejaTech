import {test,expect} from '@playwright/test';
import {fixture} from './acomp-fixture.mjs';
import {readFile} from 'node:fs/promises';
import {validateVideoBlob} from '../src/animation-export.mjs';

test('cancelar uma gravação preserva o filme e permite gerar nova cópia',async({page})=>{
 test.setTimeout(60_000);
 const h=await fixture(page);
 try{
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await page.getByRole('button',{name:'Vídeos animados',exact:true}).click();
  await page.getByRole('button',{name:'Começar do zero',exact:true}).click();
  await page.getByLabel('Título do filme').fill('Filme teste cancelamento');
  await page.getByLabel('Texto da cena').fill('A coruja observa as flores.');
  await page.getByLabel('Personagem').selectOption('owl');
  await page.getByLabel('Movimento').selectOption('walk');
  await page.getByLabel('Duração').selectOption('5');
  await page.getByLabel('Conferi o filme para uso pedagógico').check();
  await page.getByRole('button',{name:'Confirmar revisão',exact:true}).click();
  const exp=page.getByRole('button',{name:'Exportar vídeo',exact:true});
  await expect(exp).toBeEnabled();
  await exp.click();
  await expect(page.getByText(/Gerando vídeo…/)).toBeVisible();
  await page.getByRole('button',{name:'Cancelar exportação',exact:true}).click();
  await expect(page.getByText(/Exportação cancelada/)).toBeVisible();
  await expect(page.locator('.film-export video')).toHaveCount(0);
  await expect(page.getByLabel('Texto da cena')).toHaveValue('A coruja observa as flores.');
  await expect(exp).toBeEnabled();
  // A canceled recorder must not retain its stream, lock the editor or leave
  // a false success. The next attempt must produce a real playable video.
  await exp.click();
  const video=page.locator('.film-export video');
  await expect(video).toBeVisible({timeout:20000});
  await expect.poll(()=>video.evaluate(v=>v.readyState),{timeout:20000}).toBeGreaterThanOrEqual(2);
  const frame=()=>video.evaluate(v=>{const c=document.createElement('canvas');c.width=160;c.height=90;const ctx=c.getContext('2d');ctx.drawImage(v,0,0,160,90);const rgb=ctx.getImageData(0,0,160,90).data;let fingerprint=2166136261;for(let i=0;i<rgb.length;i+=4){fingerprint=Math.imul(fingerprint^rgb[i],16777619);fingerprint=Math.imul(fingerprint^rgb[i+1],16777619);fingerprint=Math.imul(fingerprint^rgb[i+2],16777619)}return fingerprint>>>0});
  const first=await frame();
  await video.evaluate(v=>{v.muted=true;return v.play()});
  await expect.poll(()=>video.evaluate(v=>v.currentTime),{timeout:10000}).toBeGreaterThan(.75);
  await video.evaluate(v=>v.pause());
  expect(await frame()).not.toBe(first);
  expect(await video.evaluate(v=>[v.videoWidth,v.videoHeight])).toEqual([640,360]);
  const save=page.getByRole('button',{name:'Salvar arquivo de vídeo',exact:true});
  await expect(save).toBeEnabled();
  const pending=page.waitForEvent('download');await save.click();const download=await pending;
  expect(await download.failure()).toBeNull();
  const suffix=download.suggestedFilename().split('.').at(-1),bytes=await readFile(await download.path());
  expect(['mp4','webm']).toContain(suffix);
  expect(await validateVideoBlob(new Blob([bytes],{type:'video/'+suffix}))).toBe('video/'+suffix);
 }finally{await h.close()}
});
