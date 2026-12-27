import {writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {releaseVersion} from './version.mjs';
import {validateReleaseIdentity} from '../../src/runtime/application-release.mjs';
import {encodeReleaseMetadata} from '../../src/runtime/application-release-metadata.mjs';

export function writeInstalledRelease(root,{run,source}={}){
 if(typeof run!=='string'||!(/^[1-9][0-9]*$/u.test(run)))throw Error('invalid_release_identity');
 const v=releaseVersion(run);
 const identity=validateReleaseIdentity({schema:1,kind:'packaged',versionCode:v.code,versionName:v.name,source},{expectedKind:'packaged'});
 const {bytes}=encodeReleaseMetadata(identity,{expectedKind:'packaged'});
 // The staging root is supplied by the build, never by UI. A second writer
 // may not silently alter a sealed release identity.
 writeFileSync(join(resolve(root),'src/runtime/installed-release.json'),bytes,{flag:'wx',mode:0o600});
 return identity;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==3)throw Error('invalid_release_stage');
 const identity=writeInstalledRelease(process.argv[2],{run:process.env.GITHUB_RUN_NUMBER,source:process.env.GITHUB_SHA});
 console.log('Prepared installed release '+identity.versionName);
}
