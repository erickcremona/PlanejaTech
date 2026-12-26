import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyContent} from './diagnostic-content-r6.mjs';
// Synthetic keyword fragments only; these are not a legal reproduction.
const title='CAMARA DOS DEPUTADOS Centro de Documentacao e Informacao Lei 9.394, de 20 de dezembro de 1996';
const a24='Art. 24. A educacao basica. V - A verificacao do rendimento escolar observara os seguintes criterios: a) avaliacao continua e cumulativa: prevalencia dos aspectos qualitativos sobre os quantitativos; b) outro; e) obrigatoriedade de estudos de recuperacao: de preferencia paralelos ao periodo letivo; baixo rendimento escolar, regimentos. VI - outro. Art. 25. outros.';
const a26='Art. 26. Os curriculos da educacao infantil, do ensino fundamental e do ensino medio: base nacional comum, parte diversificada, caracteristicas regionais e locais. § 9º-B. Educacao politica e direitos da cidadania: componente curricular obrigatorio (Lei nº 15.468, de 13/7/2026). Art. 26-A. outros.';
const a31='Art. 31. A educacao infantil. I - avaliacao mediante acompanhamento e registro do desenvolvimento das criancas, sem o objetivo de promocao. V - expedicao de documentacao: processos de desenvolvimento e aprendizagem da crianca. Art. 32. outros.';
const html=s=>Buffer.from('<!doctype html><html><head><title>Fixture</title></head><body>'+s+'</body></html>');
const body=({b24=a24,b26=a26,b31=a31,prefix='',suffix=''}={})=>html([title,prefix,b24,b26,b31,suffix].join(' '));
const verify=x=>verifyContent('ldb',x);
test('synthetic updated LDB markers in actual article scopes',()=>assert.equal(verify(body()).content_status,'expected_markers_observed'));
test('older version missing 2026 update unverified',()=>{const d=verify(body({b26:a26.replace(/§ 9º-B.*?Art\. 26-A\./,'Art. 26-A.')}));assert.equal(d.markers.art26Current9B,false);assert.equal(d.content_status,'required_markers_missing');});
test('wrong update date unverified',()=>assert.equal(verify(body({b26:a26.replace('13/7/2026','13/7/2025')})).markers.art26Current9B,false));
test('update marker only elsewhere cannot satisfy scoped art26',()=>{const d=verify(body({b26:a26.replace(/§ 9º-B.*?Art\. 26-A\./,'Art. 26-A.'),suffix:a26.slice(a26.indexOf('§'))}));assert.equal(d.markers.art26Current9B,false);});
test('recovery outside V/e cannot satisfy article',()=>{const d=verify(body({b24:a24.replace('e) obrigatoriedade','f) obrigatoriedade')}));assert.equal(d.markers.art24Ve,false);});
test('qualitative marker omitted rejects',()=>assert.equal(verify(body({b24:a24.replace('prevalencia dos aspectos qualitativos sobre os quantitativos','')})).markers.art24Va,false));
test('infantil no-promotion marker omitted rejects',()=>assert.equal(verify(body({b31:a31.replace('sem o objetivo de promocao','com objetivo de promocao')})).markers.art31I,false));
test('infantil documentation marker omitted rejects',()=>assert.equal(verify(body({b31:a31.replace('V - expedicao de documentacao','V - outra atividade')})).markers.art31V,false));
test('duplicate act heading fails scope',()=>assert.equal(verify(body({prefix:a24})).markers.art24Va,false));
test('wrong title rejected',()=>assert.equal(verify(html(title.replace('9.394','13.709')+' '+[a24,a26,a31].join(' '))).markers.identity,false));
test('landing/challenge rejected',()=>assert.equal(verify(body({prefix:'Verify you are human'})).content_status,'challenge_or_access_denied'));
test('script-only markers rejected',()=>assert.equal(verify(html('<script>'+[title,a24,a26,a31].join(' ')+'</script>')).content_status,'required_markers_missing'));
test('PDF format cannot qualify HTML endpoint',()=>assert.equal(verify(Buffer.from('%PDF-1.4\n%%EOF')).content_status,'format_mismatch'));
test('size bound rejects oversize content',()=>assert.equal(verify(Buffer.alloc(2*1024*1024+1)).content_status,'body_rejected'));

