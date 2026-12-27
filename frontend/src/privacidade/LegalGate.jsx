import {acceptanceFromPrivacy} from './legal-continuation.mjs';
import React,{useEffect,useRef,useState} from 'react';
import './legal.css';
import {RightsPanel} from './RightsPanel.jsx';

const essentials=[
 ['▣','Trabalho local','Planeje sem internet. Proteja os arquivos exportados e as cópias.'],
 ['♡','Proteção de alunos','O melhor interesse das crianças vem primeiro. O aceite não autoriza dados de terceiros.'],
 ['✦','IA só se você quiser','É opcional. Não envie nomes, fotos, voz ou relatos de crianças.'],
 ['✓','Você tem direitos','Consulte, corrija e solicite providências sobre dados, conforme o caso.']
];
const docs={terms:'Termos de uso',notice:'Aviso de privacidade',rights:'Direitos e contato',backup:'Preservar meus dados'};
function DocumentText({text}){return <div className="legal-document">{text.split(/\r?\n/).filter(Boolean).map((line,i)=>line.startsWith('### ')?<h4 key={i}>{line.slice(4)}</h4>:line.startsWith('## ')?<h3 key={i}>{line.slice(3)}</h3>:line.startsWith('# ')?<h3 key={i}>{line.slice(2)}</h3>:<p key={i}>{line.replaceAll('**','')}</p>)}</div>;}
export function LegalGate({privacy,catalogOnly,onContinue,heading,post}){
 const [checked,setChecked]=useState(false),[refused,setRefused]=useState(false),[doc,setDoc]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[recovery,setRecovery]=useState(null);
 const dialog=useRef(null),opener=useRef(null),close=useRef(null),pending=useRef(false);
 useEffect(()=>{heading.current?.focus()},[refused,heading]);
 useEffect(()=>{if(doc&&!dialog.current.open){dialog.current.showModal();close.current?.focus()}},[doc]);
 const show=(kind,event)=>{opener.current=event.currentTarget;setDoc(kind)};
 const finish=()=>{dialog.current?.close()};
 const afterClose=()=>{setDoc(null);opener.current?.focus();opener.current=null};
 function refuse(){if(recovery)return;setChecked(false);setError('');setRefused(true);}
 async function accept(){
  if((!checked&&!recovery)||catalogOnly||pending.current)return;
  if(recovery?.state==='reload'){window.location.reload();return;}
  const acceptance=recovery?.acceptance??acceptanceFromPrivacy(privacy);
  if(!acceptance){setChecked(false);setError('Não foi possível conferir a versão atual. Reabra o PlanejaTech.');return;}
  pending.current=true;setBusy(true);setError('');
  try{
   const result=await onContinue(acceptance,{recover:!!recovery});
   if(result?.state==='accepted_load_failed'){setRecovery({acceptance,state:'accepted'});setError('Seu aceite foi registrado, mas não foi possível abrir os dados. Tente abrir novamente, sem novo aceite.');}
   else if(result?.state==='reload_required'){setRecovery({acceptance,state:'reload'});setError('A versão ou os documentos atuais mudaram. Reabra o PlanejaTech para conferir o registro atual.');}
   else if(result?.state==='uncertain'){setRecovery({acceptance,state:'uncertain'});setError('Não foi possível conferir se o aceite foi registrado. Confira antes de tentar novamente.');}
   else if(result?.state==='not_accepted'||result?.state==='documents_changed'){setRecovery(null);setChecked(false);setError(result.state==='documents_changed'?'A versão ou os documentos foram atualizados. Leia e confirme os Termos novamente.':'O aceite ainda não consta no dispositivo. Você pode confirmar novamente.');}
  }
  catch{setRecovery({acceptance,state:'uncertain'});setError('Não foi possível conferir se o aceite foi registrado. Confira antes de tentar novamente.');}
  finally{pending.current=false;setBusy(false);}
 }
 return <section className="legal-gate">
  <div className="legal-draft">HOMOLOGAÇÃO FICTÍCIA · MINUTAS EM REVISÃO JURÍDICA</div>
  {refused?<><span className="eyebrow">Sua escolha</span><h1 ref={heading} tabIndex={-1}>Você escolheu não aceitar</h1><p>Não é possível iniciar o produto sem aceitar os Termos de uso. Você ainda pode ler os documentos e consultar seus direitos.</p>{privacy.existingProfile&&<p className="legal-warning">Seus dados continuam no dispositivo. Nenhum dado foi apagado.</p>}<button type="button" className="primary" onClick={()=>setRefused(false)}>Voltar aos Termos de uso</button></>:<>
   <span className="eyebrow">Boas-vindas ao PlanejaTech</span><h1 ref={heading} tabIndex={-1}>{privacy.existingProfile?'Antes de continuar':'Antes de começar'}</h1>
   <p>Conheça os cuidados essenciais com seus dados e os de sua turma. Você decide se quer continuar.</p>
   {privacy.release&&<p className="info">Versão do aplicativo: <strong>{privacy.release.versionName}</strong>. Confirme os Termos para esta versão.</p>}
   {privacy.existingProfile&&<p className="legal-warning"><strong>Seus dados continuam no dispositivo.</strong> Precisamos que você leia os documentos atuais antes de reabrir seu Estúdio.</p>}
   <div className="legal-warning"><strong>Estamos em homologação.</strong><p>Use somente informações inventadas. Não cadastre dados reais de crianças, famílias ou escolas.</p></div>
   <h2>O essencial em um minuto</h2>
   <div className="legal-cards">{essentials.map(([icon,title,detail])=><article key={title}><h3><span aria-hidden="true">{icon}</span> {title}</h3><p>{detail}</p></article>)}</div>
   <h2>Leia os documentos</h2>
   <div className="legal-rows">{['terms','notice'].map(kind=><button key={kind} type="button" className="secondary legal-doc" onClick={e=>show(kind,e)} aria-label={docs[kind]+' · versão '+privacy[kind].version}><span><strong>{docs[kind]}</strong><small>Minuta {privacy[kind].version} · {privacy[kind].date.split('-').reverse().join('/')}</small></span><span aria-hidden="true">›</span></button>)}</div>
   {catalogOnly?<p className="legal-warning">Para aceitar os Termos e cadastrar ou recuperar seu perfil, abra o PlanejaTech completo. Este modo de catálogo não pode registrar aceite.</p>:<div className="legal-choice"><label><input type="checkbox" checked={checked} disabled={busy||!!recovery} onChange={e=>setChecked(e.target.checked)}/><span><strong>Li e aceito os Termos de uso, versão {privacy.terms.version}, e estou ciente de que este é um ambiente de testes com dados fictícios.</strong><small>O aceite não autoriza IA externa nem tratamento genérico de dados de outras pessoas.</small></span></label><div className="legal-buttons"><button className="secondary" type="button" disabled={busy||!!recovery} onClick={refuse}>Não aceito — sair</button><button className="primary" type="button" disabled={(!checked&&!recovery)||busy} onClick={accept}>{busy?'Aguarde…':recovery?.state==='accepted'?'Tentar abrir sem novo aceite':recovery?.state==='reload'?'Reabrir PlanejaTech':recovery?'Conferir aceite':privacy.invalidProfileRevision?'Aceitar e reparar meu perfil':privacy.existingProfile?'Aceitar e voltar ao meu Estúdio':'Aceitar e cadastrar meu perfil'}</button></div>{error&&<p role="alert" className="error">{error}</p>}</div>}
  </>}
  <div className="legal-footer"><button type="button" className="legal-link" onClick={e=>show('notice',e)}>Aviso de privacidade</button><button type="button" className="legal-link" onClick={e=>show('rights',e)}>Direitos e contato</button>{privacy.existingProfile&&<button type="button" className="legal-link" onClick={e=>show('backup',e)}>Preservar meus dados</button>}</div>
  <dialog ref={dialog} className="legal-dialog" aria-labelledby="legal-doc-title" onClose={afterClose}>
   <header><h2 id="legal-doc-title">{docs[doc]??'Documento'}</h2><button className="secondary" ref={close} type="button" onClick={finish}>Fechar</button></header>
   {doc==='terms'||doc==='notice'? <DocumentText text={privacy[doc].text}/>:doc==='rights'||doc==='backup'?<RightsPanel post={post} existingProfile={privacy.existingProfile} catalogOnly={catalogOnly}/>:null}
  </dialog>
 </section>
}
