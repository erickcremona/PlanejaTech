import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,lstatSync,writeFileSync} from 'node:fs';
import {resolve,join,relative} from 'node:path';
import {verifyPackageManifest} from './catalog-online-launcher.mjs';
const root=resolve(process.argv[2]??'');
const m={};
function walk(dir){for(const entry of readdirSync(dir,{withFileTypes:true})){const path=join(dir,entry.name),rel=relative(root,path).replaceAll('\\','/');if(entry.isSymbolicLink())throw Error('package link');if(entry.isDirectory())walk(path);else if(entry.isFile()&&rel!=='SHA256SUMS.json'){if(lstatSync(path).nlink!==1)throw Error('package hardlink');m[rel]=createHash('sha256').update(readFileSync(path)).digest('hex')}else if(!entry.isFile())throw Error('package item')}}
walk(root);writeFileSync(join(root,'SHA256SUMS.json'),JSON.stringify(Object.fromEntries(Object.entries(m).sort(([a],[b])=>a.localeCompare(b))),null,2)+'\n');if(!verifyPackageManifest(root))throw Error('package manifest not verified');console.log('Manifest verified',Object.keys(m).length);
