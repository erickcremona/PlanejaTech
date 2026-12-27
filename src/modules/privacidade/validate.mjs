import {terms} from './terms.mjs';
import {storageProblem as problem} from '../../runtime/database.mjs';
export function normalizeAcceptance(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==3||!Object.hasOwn(value,'accepted')||!Object.hasOwn(value,'version')||!Object.hasOwn(value,'sha256')||value.accepted!==true||value.version!==terms.version||value.sha256!==terms.sha256)throw problem('validation_error','acceptance');
 return {accepted:true,version:terms.version,sha256:terms.sha256};
}
