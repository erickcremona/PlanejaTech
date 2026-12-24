import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,lstatSync,writeFileSync} from 'node:fs';
import {resolve,join,relative} from 'node:path';
import {verifyPackageManifest} from '../homologacao/catalog-online-launcher.mjs';
import {desktopRequired} from '../../desktop/policy.mjs';
const root=resolve(process.argv[2]??'');
const m={};
function walk(dir){for(const entry of readdirSync(dir,{withFileTypes:true})){
 const file=join(dir,entry.name),name=relative(root,file).replaceAll('\\','/');
 if(entry.isSymbolicLink())throw Error('package link');
 if(entry.isDirectory())walk(file);
 else if(entry.isFile()&&name!=='SHA256SUMS.json'){if(lstatSync(file).nlink!==1)throw Error('package hardlink');m[name]=createHash('sha256').update(readFileSync(file)).digest('hex')}
 else if(!entry.isFile())throw Error('package item');
}}
walk(root);writeFileSync(join(root,'SHA256SUMS.json'),JSON.stringify(Object.fromEntries(Object.entries(m).sort(([a],[b])=>a.localeCompare(b))),null,2)+'\n');
if(!verifyPackageManifest(root,desktopRequired))throw Error('package manifest not verified');
console.log('Desktop resources verified',Object.keys(m).length);
