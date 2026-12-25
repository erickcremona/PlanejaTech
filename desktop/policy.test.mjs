import test from 'node:test';import assert from 'node:assert/strict';
import {externalDestination,localRequest,allowedDownload,desktopWindowOptions} from './policy.mjs';
const origin='http://127.0.0.1:54321';
test('origem exata do servidor e blobs próprios; nenhum host, porta ou esquema externo',()=>{
 for(const v of [origin,origin+'/assets/main.js',origin+'/api/profile','blob:'+origin+'/abc','data:image/png;base64,abc'])assert.equal(localRequest(v,origin),true);
 for(const v of ['file:///etc/passwd','https://example.com',origin+'.evil.test',origin.replace('54321','54322'),'blob:https://example.com/a','javascript:alert(1)','data:text/html,test',origin.replace('127.0.0.1','localhost')])assert.equal(localRequest(v,origin),false);
});
test('links externos limitados aos destinos oficiais e sessões opt-in',()=>{
 const login='https://auth.openai.com/api/accounts/authorize?state=ficticio&redirect_uri=http%3A%2F%2F127.0.0.1%3A54322%2Fauth%2Fcallback&response_type=code&resource=https%3A%2F%2Fapi.openai.com%2Fv1';
 assert.equal(externalDestination(login,false),null);assert.equal(externalDestination(login,true),login);
 assert.equal(externalDestination('https://chatgpt.com/settings/usage',false),'https://chatgpt.com/settings/usage');
 for(const v of ['https://auth.openai.com.evil.example/api/accounts/authorize','https://auth.openai.com@evil.example/api/accounts/authorize','https://auth.openai.com/api/accounts/authorize/evil','https://chatgpt.com/settings/usage?forward=x','https://auth.openai.com/api/accounts/authorize?redirect_uri=https%3A%2F%2Fevil.example&response_type=code&resource=https%3A%2F%2Fapi.openai.com%2Fv1','file:///C:/test','https://chatgpt.com:444/settings/usage'])assert.equal(externalDestination(v,true),null);
});
test('download exige blob da sessão e nome simples, sem caminho nem executável',()=>{
 assert.equal(allowedDownload('blob:'+origin+'/abc','frequencia.csv',origin),true);
 for(const name of ['../dados.csv','C:\\temp\\dados.csv','relatorio.exe','relatorio.csv.exe','CON.csv','relatorio.pdf '])assert.equal(allowedDownload('blob:'+origin+'/abc',name,origin),false);
 assert.equal(allowedDownload(origin+'/report.csv','relatorio.csv',origin),false);
});
test('janela não entrega privilégios de Node ou conteúdo remoto ao renderer',()=>{
 const p=desktopWindowOptions().webPreferences;
 assert.equal(p.sandbox,true);assert.equal(p.contextIsolation,true);assert.equal(p.nodeIntegration,false);assert.equal(p.webSecurity,true);assert.equal(p.webviewTag,false);assert.equal(p.devTools,false);assert.equal(p.preload,undefined);
});
test('vídeo local aceita somente extensões e MIME de vídeo coerentes, mantendo origem',()=>{
 const blob='blob:'+origin+'/abc';
 assert.equal(allowedDownload(blob,'floresta.webm',origin,'video/webm'),true);
 assert.equal(allowedDownload(blob,'floresta.mp4',origin,'video/mp4'),true);
 assert.equal(allowedDownload(blob,'floresta.mp4',origin,'video/webm'),false);
 assert.equal(allowedDownload(blob,'floresta.webm',origin,'text/html'),false);
 assert.equal(allowedDownload(blob,'floresta.webm',origin),false);
 assert.equal(allowedDownload('blob:https://x.invalid/a','floresta.mp4',origin,'video/mp4'),false);
 assert.equal(allowedDownload(blob,'../floresta.mp4',origin,'video/mp4'),false);
});
