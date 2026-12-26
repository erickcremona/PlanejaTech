// Isolated QA APK instrumentation ONLY; do not distribute this overlay.
// Explicit compile-time opt-in. No URLs, messages, IDs, media bytes or user data.
const enabled=import.meta.env?.VITE_B7_LEGACY_DIAGNOSTIC==='1';
const names=new Set(['AbortError','Error','NotSupportedError','InvalidStateError','SecurityError','TypeError','UnknownError','EncodingError','QuotaExceededError','NotReadableError']);
const reasons=new Map([
 ['Exportação cancelada.','aborted'],
 ['Formato de vídeo não suportado.','blob-format'],
 ['O vídeo não contém dados válidos ou excede 16 MB.','blob-size'],
 ['O vídeo não tem um cabeçalho WebM válido.','blob-webm-header'],
 ['O vídeo não tem um cabeçalho MP4 válido.','blob-mp4-header'],
 ['O dispositivo não conseguiu reproduzir o vídeo gerado.','decode-rejected'],
 ['A gravação de vídeo está indisponível neste dispositivo. Você ainda pode salvar e reproduzir o projeto.','unsupported-recorder'],
 ['Não foi possível obter uma faixa de vídeo silenciosa.','capture-track-count'],
 ['Mantenha o aplicativo aberto durante a exportação.','visibility-hidden'],
 ['Não foi possível codificar o filme neste dispositivo.','recorder-error'],
 ['O vídeo excedeu 16 MB. Reduza a duração e tente novamente.','recorder-size-limit'],
 ['A gravação foi interrompida antes de concluir.','recorder-incomplete'],
 ['A gravação foi interrompida. Mantenha o aplicativo aberto e tente novamente.','tick-gap'],
 ['Tempo limite da gravação atingido.','recorder-watchdog'],
 ['Use de 1 a 12 cenas.','scene-count'],
 ['Uma cena contém valores inválidos.','scene-invalid'],
 ['O filme pode ter até 60 segundos.','scene-duration'],
 ['Não foi possível gerar o vídeo.','unknown-error']
]);
const stages=new Set(['ui-render-begin','ui-render-catch','ui-render-success','ui-render-end','export-enter','capture-begin','capture-success','recorder-construct-begin','recorder-construct-success','recorder-start-call','recorder-start-return','recorder-start-event','recorder-stop-call','recorder-stop-event','recorder-error-event','recorder-data','recorder-failure','tick-gap','visibility-change','blob-validation-begin','blob-validation-success','decode-begin','decode-load','decode-loaded','decode-error','decode-timeout','decode-invalid','decode-success','export-catch','export-end']);
const mimes=new Set(['video/webm;codecs=vp8','video/webm;codecs=vp9','video/webm','video/mp4;codecs=avc1.42001E','video/mp4']);
export function classifyError(error){
 try{return {name:names.has(error?.name)?error.name:'unknown',reason:reasons.get(error?.message)??'unclassified'}}catch{return {name:'unknown',reason:'unclassified'}}
}
export function sanitizedRecord(stage,fields={}){
 if(!stages.has(stage))return null;
 const r={stage};
 for(const key of ['bytes','duration','elapsed','gap','width','height','ready','network','videoTracks','audioTracks','errorCode']){
  const v=fields[key];if(Number.isFinite(v)&&v>=0)r[key]=v;else if(key==='duration'&&v===Infinity)r[key]='Infinity';
 }
 if(typeof fields.hidden==='boolean')r.hidden=fields.hidden;
 if(typeof fields.aborted==='boolean')r.aborted=fields.aborted;
 if(fields.error!==undefined)r.error=classifyError(fields.error);
 if(mimes.has(fields.mime))r.mime=fields.mime;
 if(['recording','inactive','paused'].includes(fields.state))r.state=fields.state;
 return r;
}
export function b7Diag(stage,fields={}){
 // Never allow diagnostic errors to reach product control flow; no consumer is normal.
 if(!enabled)return;
 try{const sink=globalThis.__b7LegacyDiagnosticSink;if(typeof sink!=='function')return;const record=sanitizedRecord(stage,fields);if(record)sink(record)}catch{}
}
