import test from 'node:test';
import assert from 'node:assert/strict';
import {sceneFrameAt,wrapCaption,layoutCaption,drawScene} from '../frontend/src/animation-render.mjs';
import {checkAnimationScenes,supportedAnimationMime,exportAnimation,animationFileName,validateVideoBlob} from '../frontend/src/animation-export.mjs';

const scene={text:'Olá, floresta!',background:'forest',character:'fox',motion:'walk',duration:2};
const other={text:'A tartaruga faz amizade.',background:'garden',character:'turtle',motion:'still',duration:3};

test('timeline repeats scene with local time and clamps at the end',()=>{
 assert.deepEqual(sceneFrameAt([scene,other],-1),{index:0,scene,elapsedSeconds:0});
 assert.deepEqual(sceneFrameAt([scene,other],1),{index:0,scene,elapsedSeconds:1});
 assert.deepEqual(sceneFrameAt([scene,other],2.25),{index:1,scene:other,elapsedSeconds:.25});
 assert.deepEqual(sceneFrameAt([scene,other],42),{index:1,scene:other,elapsedSeconds:3});
});
test('caption wrap retains every grapheme even without spaces',()=>{
 const ctx={measureText:value=>({width:[...value].length*8})};
 assert.deepEqual(wrapCaption(ctx,'Olá turma querida',80),['Olá turma','querida']);
 assert.deepEqual(wrapCaption(ctx,'abcdefghijklmnopqrst',40),['abcde','fghij','klmno','pqrst']);
 assert.deepEqual(wrapCaption(ctx,'linha 1\nlinha 2',120),['linha 1','linha 2']);
});
test('recording is bounded to legal scenes and total duration',()=>{
 assert.equal(checkAnimationScenes([scene,other]),5);
 assert.equal(checkAnimationScenes(Array(4).fill({...scene,duration:15})),60);
 for(const input of [[],Array(13).fill(scene),Array(5).fill({...scene,duration:15}),[{...scene,duration:0}],[{...scene,duration:1.5}],[{...scene,duration:16}],[{...scene,background:'<img>'}],[{...scene,character:'https://x.invalid'}],[{...scene,motion:'flash'}],[{...scene,text:'a'.repeat(221)}]])assert.throws(()=>checkAnimationScenes(input));
});
test('no browser runtime does not pretend video export is supported; cancellation before capture',async()=>{
 assert.equal(supportedAnimationMime(),null);
 await assert.rejects(exportAnimation([scene]),/não oferece|não suporta|indisponível/i);
 const controller=new AbortController();controller.abort();
 await assert.rejects(exportAnimation([scene],{signal:controller.signal}),{name:'AbortError'});
});
test('file names are sanitized with real container extension and no path',()=>{
 assert.equal(animationFileName('A floresta acordou!','video/webm;codecs=vp8'),'A-floresta-acordou.webm');
 assert.equal(animationFileName('../joão/CON.exe','video/mp4'),'joao-CON-exe.mp4');
 assert.equal(animationFileName('..','video/webm'),'Animacao.webm');
 assert.equal(animationFileName('CON','video/mp4'),'Animacao-CON.mp4');
 assert.throws(()=>animationFileName('malicioso','text/html'));
});
test('wrong container, empty, text MIME and oversized output do not become video',async()=>{
 for(const blob of [new Blob([],{type:'video/webm'}),new Blob(['<html>'],{type:'video/mp4'}),new Blob(['abc'],{type:'text/plain'}),new Blob([new Uint8Array(16*1024*1024+1)],{type:'video/webm'}),new Blob([new Uint8Array([0x1a,0x45,0xdf,0xa3])],{type:'video/mp4'})])await assert.rejects(validateVideoBlob(blob));
 const webmHeader=new Uint8Array([0x1a,0x45,0xdf,0xa3,0x9f,0x42,0x82,0x84,0x77,0x65,0x62,0x6d,0,0,0,0]);
 assert.equal(await validateVideoBlob(new Blob([webmHeader],{type:'video/webm;codecs=vp8'})),'video/webm');
 const mp4Header=new Uint8Array([0,0,0,16,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d,0,0,0,0]);
 assert.equal(await validateVideoBlob(new Blob([mp4Header],{type:'video/mp4'})),'video/mp4');
});
test('drawScene requires a positive-sized canvas',()=>{
 assert.throws(()=>drawScene({width:0,height:360},scene,0));
});

test('caption layout never runs above the canvas and retains content despite many line breaks',()=>{const ctx={font:'',measureText(value){return {width:[...value].length*(Number(this.font.match(/ (\d+)px/)?.[1])||23)}}};const result=layoutCaption(ctx,('a\n').repeat(100));assert.ok(result.top>=12);assert.equal(result.lines.join(' ').replace(/\s/g,''),'a'.repeat(100));});
