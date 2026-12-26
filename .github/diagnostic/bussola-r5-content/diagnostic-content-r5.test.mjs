import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {verifyContent} from './diagnostic-content-r5.mjs';
// Entirely synthetic keyword fixtures, not authentic legislation.
const html=s=>Buffer.from('<!doctype html><html><head><title>Fixture</title></head><body>'+s+'</body></html>');
const ldb='Lei n. 9.394, 20 de dezembro de 1996. Art. 24o avaliacao continua e recuperacao. Art. 26o base nacional comum. Art. 31o acompanhamento sem o objetivo de promocao.';
const lgpd='Lei n. 13.709, 14 de agosto de 2018. Art. 6o necessidade. Art. 14o melhor interesse. Art. 15o termino. Art. 16o conservacao. Art. 18o titular. Art. 46o seguranca.';
const bncc=['Resolucao CNE/CP n. 4 de 17 de dezembro de 2018','2/2017. Educacao Infantil Ensino Fundamental Ensino Medio','autonomia curriculos aprendizagens essenciais'];
const anpd=['Enunciado CD/ANPD n. 1 de 22 de maio de 2023','art. 7o ou no art. 11 melhor interesse caso concreto art. 14','Secao 1 No 98 24 de maio de 2023 pagina 129','codigo 05152023052400129'];
function pdf(lines){
 const stream='BT /F1 12 Tf 40 750 Td '+lines.map((l,i)=>(i?'0 -18 Td ':'')+'('+l.replace(/[()\\]/g,'\\$&')+') Tj').join(' ')+' ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream'];
 let output='%PDF-1.4\n';const offsets=[0]; for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(output));output+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';} const xref=Buffer.byteLength(output); output+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';return Buffer.from(output);
}
const observed=(id,b)=>assert.equal(verifyContent(id,b).content_status,'expected_markers_observed');
test('LDB synthetic visible article markers',()=>observed('ldb',html(ldb)));
test('LGPD synthetic visible article markers',()=>observed('lgpd',html(lgpd)));
test('HTML challenge rejected including otherwise matching markers',()=>assert.equal(verifyContent('ldb',html('Verify you are human. '+ldb)).content_status,'challenge_or_access_denied'));
test('script/comment hidden markers cannot pass',()=>assert.equal(verifyContent('lgpd',html('<script>'+lgpd+'</script><!-- '+lgpd+' -->')).content_status,'required_markers_missing'));
test('wrong law cannot pass',()=>assert.equal(verifyContent('ldb',html(lgpd)).content_status,'required_markers_missing'));
test('PDF URL served HTML challenge rejected',()=>assert.equal(verifyContent('bncc',html('Just a moment')).content_status,'challenge_or_access_denied'));
test('ANPD rejects landing HTML even if text matches',()=>assert.equal(verifyContent('anpd',html(anpd.join(' '))).content_status,'format_mismatch'));
test('truncated PDF cannot pass',()=>assert.equal(verifyContent('bncc',Buffer.from('%PDF-1.4 invalid')).content_status,'pdf_termination_unverified'));
test('size bound',()=>assert.equal(verifyContent('ldb',Buffer.alloc(2*1024*1024+1)).content_status,'body_rejected'));
const parser=spawnSync('pdftotext',['-v'],{encoding:'utf8',timeout:3000,maxBuffer:4096});
const skip=parser.error||parser.status!==0?'stock pdftotext unavailable':false;
test('BNCC valid synthetic PDF text extracted by real stock parser',{skip},()=>observed('bncc',pdf(bncc)));
test('ANPD synthetic PDF markers plus exact publication and code',{skip},()=>observed('anpd',pdf(anpd)));
test('ANPD PDF missing authenticity code marker is unverified',{skip},()=>assert.equal(verifyContent('anpd',pdf(anpd.slice(0,3))).content_status,'required_markers_missing'));
test('PDF with wrong markers rejected',{skip},()=>assert.equal(verifyContent('bncc',pdf(anpd)).content_status,'required_markers_missing'));
test('PDF magic+EOF spoof rejected',{skip},()=>assert.equal(verifyContent('bncc',Buffer.from('%PDF-1.4\nnot a pdf\n%%EOF')).content_status,'pdf_text_unverified'));

