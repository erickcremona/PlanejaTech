// Defensive local screen, not anonymization or a claim that all PII can be found.
// No records or blocked input are returned to the renderer or provider.
const pattern=/(?:[@＠]|https?\s*:\s*\/\/|www\.|data\s*:|\b(?:cpf|rg|cnh|telefone|e[ -]?mail|matr[ií]cula|endere[cç]o|data de nascimento|nome (?:do|da) (?:alun[oa]|crian[çc]a)|(?:alun[oa]|crian[çc]a) chamad[oa]|laudo (?:do|da))\b|\+?\p{Nd}[\p{Nd}(). /-]{7,}\p{Nd}|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b)/iu;
const normalized=v=>v.normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const particles=new Set(['de','da','do','das','dos','e']);
function block(){throw Error('creative_personal_data');}
function valid(v,max){
 if(typeof v!=='string'||!v.isWellFormed()||!v||v!==v.trim().normalize('NFC')||[...v].length>max||/[\p{Cc}\p{Cf}\p{Cs}]/u.test(v)||pattern.test(v)||pattern.test(v.normalize('NFKC')))block();
 return v;
}
export function screenCreativeFreeFields(db,description,style){
 valid(description,400);valid(style,120);
 const candidate=[normalized(description),normalized(style)];
 const words=new Set(candidate.flatMap(x=>x.split(' ')));
 const compact=candidate.map(x=>x.replaceAll(' ',''));
 // Bound results. On an unexpectedly large/unavailable local roster, block
 // free online text rather than inspecting only a prefix. The catalog remains.
 const rows=db.prepare('SELECT name AS n FROM students UNION SELECT name_snapshot AS n FROM attendance_marks UNION SELECT name_snapshot AS n FROM assessment_results LIMIT 10001').all();
 if(rows.length>10000)block();
 for(const {n} of rows){
  if(typeof n!=='string'||!n.isWellFormed())block();
  const value=normalized(n);if(!value)block();
  const nameParts=value.split(' ').filter(x=>!particles.has(x));
  if((nameParts.length?nameParts:[value]).some(x=>words.has(x)||x.length>=5&&compact.some(y=>y.includes(x))))block();
  const joined=value.replaceAll(' ','');
  if(joined.length>=5&&compact.some(x=>x.includes(joined)))block();
 }
 return {description,style};
}
