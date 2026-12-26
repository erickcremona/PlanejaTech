export const desktopRequired=Object.freeze(['package.json','desktop/main.mjs','desktop/policy.mjs','desktop/planejatech.ico','src/runtime/local-app.mjs','frontend/dist/index.html','frontend/dist/.vite/manifest.json','packaging/homologacao/session-lock.mjs','packaging/homologacao/private-storage.mjs','packaging/homologacao/catalog-native-proof.mjs','packaging/homologacao/catalog-online-launcher.mjs','packaging/homologacao/launcher.mjs']);
const url=v=>{try{return new URL(v)}catch{return null}};
export function localRequest(value,origin){
 const u=url(value);if(!u||u.username||u.password)return false;
 if(u.protocol==='http:'&&u.origin===origin)return true;
 if(u.protocol==='blob:'&&u.origin===origin)return true;
 return u.protocol==='data:'&&/^data:image\/(?:png|jpeg|gif|webp|svg\+xml)(?:;|,)/i.test(value);
}
export function externalDestination(value,online){
 const u=url(value);if(!u||u.protocol!=='https:'||u.username||u.password||u.hash)return null;
 if(u.origin==='https://chatgpt.com'&&u.pathname==='/settings/usage'&&!u.search)return u.href;
 if(online===true&&u.origin==='https://auth.openai.com'&&u.pathname==='/api/accounts/authorize'){
  const q=u.searchParams,redirect=q.get('redirect_uri'),r=url(redirect);
  if(new Set(q.keys()).size!==Array.from(q.keys()).length||!r||r.protocol!=='http:'||r.hostname!=='127.0.0.1'||!r.port||r.pathname!=='/auth/callback'||r.username||r.password||r.search||r.hash||q.get('response_type')!=='code'||q.get('resource')!=='https://api.openai.com/v1')return null;
  return u.href;
 }
 return null;
}
export function allowedDownload(value,name,origin,mime){
 const u=url(value);
 if(u?.protocol!=='blob:'||u.origin!==origin||typeof name!=='string'||name.length>160||!/^[\p{L}\p{N}][\p{L}\p{N} _.-]*\.(?:csv|html|pdf|docx|txt|webm|mp4|pptx)$/iu.test(name)||name.includes('..')||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(name))return false;
 const ext=name.slice(name.lastIndexOf('.')+1).toLowerCase();
 // Video has a dedicated extension/type pair, not an arbitrary download rule.
 if(ext==='pptx')return mime==='application/vnd.openxmlformats-officedocument.presentationml.presentation';
 if(ext==='webm'||ext==='mp4')return typeof mime==='string'&&mime.toLowerCase().split(';')[0].trim()==='video/'+ext;
 return true;
}
// A consent decision comes only from the native main-process dialog; a
// renderer-supplied token or boolean is never used as authorization.
export function allowedAudioCapture({origin,requestingOrigin,isMainFrame,isMainWebContents,permission,mediaTypes,consentGranted}={}){
 const u=url(origin);
 return u?.protocol==='http:'&&u.hostname==='127.0.0.1'&&!!u.port&&origin===u.origin&&
  requestingOrigin===origin&&isMainFrame===true&&isMainWebContents===true&&
  permission==='media'&&Array.isArray(mediaTypes)&&mediaTypes.length===1&&mediaTypes[0]==='audio'&&consentGranted===true;
}
export function desktopWindowOptions(){
 return {width:1280,height:860,minWidth:390,minHeight:620,show:false,title:'PlanejaTech - Estúdio Desktop (Homologação)',backgroundColor:'#f4f6fb',webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,webviewTag:false,devTools:false,spellcheck:false,partition:'planeja-estudio-desktop'}};
}
