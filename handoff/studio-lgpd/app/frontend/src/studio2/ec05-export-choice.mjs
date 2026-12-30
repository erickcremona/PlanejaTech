const COMPATIBLE='libreoffice-compatible';
function context(c){
 const p=c?.saved,d=p?.draft;
 if(c?.dirty!==false||c?.busy!==false||c?.playing!==false||p?.reviewed!==true||typeof p.id!=='string'||!p.id||!Number.isSafeInteger(p.revision)||p.revision<1||d?.kind!=='slides'||!Array.isArray(d.slides)||!d.slides.length||!Array.isArray(d.tracks)||d.tracks.length>1)return null;
 if(d.slides.some(s=>!s||typeof s.id!=='string'||!s.id)||d.tracks.some(t=>!t||typeof t.assetId!=='string'||!t.assetId))return null;
 const individual=d.slides.some(s=>Boolean(s.audioAssetId)),video=d.slides.some(s=>Boolean(s.videoAssetId)),global=d.tracks.length>0;
 if(global&&individual)return null;
 const signature=JSON.stringify([d.tracks.map(t=>t.assetId),d.slides.map(s=>[s.id,s.audioAssetId??null,s.videoAssetId??null])]);
 return Object.freeze({id:p.id,revision:p.revision,individual,video,global,signature});
}
function fresh(snapshot,profile=null){return Object.freeze({snapshot,profile,audio:false,video:false});}
export function openChoice(c){const snap=context(c);return snap?fresh(snap):null;}
export function choiceAvailability(s){return Object.freeze({compatible:Boolean(s?.snapshot&&!s.snapshot.global),standard:false});}
export function chooseProfile(s,p){if(!s?.snapshot)return null;return fresh(s.snapshot,p===COMPATIBLE&&choiceAvailability(s).compatible?COMPATIBLE:null);}
export function setConsent(s,k,v){
 if(!s?.snapshot||s.profile!==COMPATIBLE)return null;
 if(typeof v!=='boolean'||!(k==='audio'&&s.snapshot.individual||k==='video'&&s.snapshot.video))return fresh(s.snapshot);
 return Object.freeze({...s,[k]:v});
}
export const cancelChoice=()=>null;
export function prepareChoice(s,c,operationId){
 const now=context(c),old=s?.snapshot;
 if(!now||!old||typeof operationId!=='string'||!operationId||old.id!==now.id||old.revision!==now.revision||old.signature!==now.signature||s.profile!==COMPATIBLE||now.global||now.individual&&s.audio!==true||now.video&&s.video!==true)return null;
 return Object.freeze({action:'preparePresentation',operationId,projectId:now.id,expectedRevision:now.revision,format:'pptx',readerProfile:COMPATIBLE,...(now.individual?{omitPerSlideAudioConfirmed:true}:{}),...(now.video?{videoOmission:true}:{})});
}
