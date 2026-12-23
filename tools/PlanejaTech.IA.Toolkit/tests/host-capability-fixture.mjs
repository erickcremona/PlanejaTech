import {symlinkCapability} from '../scripts/lib/host-capabilities.mjs';

export function symlinkTest(test,name,optionsOrFn,maybeFn){
 const options=typeof optionsOrFn==='function'?{}:optionsOrFn??{};
 const fn=typeof optionsOrFn==='function'?optionsOrFn:maybeFn;
 const capability=symlinkCapability('directory');
 const skip=capability.status==='unavailable'?`${capability.reason_code} (${capability.error_code}); host must permit directory junctions/symlinks to execute this security oracle.`:options.skip;
 return test(name,{...options,...(skip?{skip}: {})},fn);
}

export function fileSymlinkTest(test,name,fn){
 const capability=symlinkCapability('file');
 const skip=capability.status==='unavailable'?`${capability.reason_code} (${capability.error_code}); host must permit file symlinks to execute this security oracle.`:undefined;
 return test(name,{...(skip?{skip}: {})},fn);
}
