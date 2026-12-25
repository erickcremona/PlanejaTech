import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(path)=>readFileSync(path,'utf8');
test('identidade aprovada é compartilhada pelo favicon e marca, com recurso local servido',()=>{
 const svg=read('frontend/public/planejatech-icon.svg');
 for(const color of ['#101b46','#373e82','#fbfaff','#edaa39','#9ca1f5']) assert.ok(svg.includes(color),color);
 assert.match(read('frontend/index.html'),/rel="icon"[^>]*href="\/planejatech-icon\.svg"/);
 assert.match(read('frontend/src/main.jsx'),/src="\/planejatech-icon\.svg"/);
 assert.match(read('src/runtime/local-app.mjs'),/['"]planejatech-icon\.svg['"]/);
});
test('launcher Android declara ícone adaptativo e alternativo',()=>{
 assert.match(read('android/app/src/main/AndroidManifest.xml'),/android:icon="@mipmap\/ic_planejatech"/);
 assert.match(read('android/app/src/main/AndroidManifest.xml'),/android:roundIcon="@mipmap\/ic_planejatech"/);
 const xml=read('android/app/src/main/res/mipmap-anydpi-v26/ic_planejatech.xml');
 assert.match(xml,/<adaptive-icon/);
 assert.match(xml,/@drawable\/planejatech_foreground/);
 const png=readFileSync('android/app/src/main/res/mipmap-nodpi/ic_planejatech.png');
 assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
});
test('Windows usa ICO multirresolução na janela, instalador e atalho',()=>{
 const ico=readFileSync('desktop/planejatech.ico');
 assert.equal(ico.readUInt16LE(2),1);
 const n=ico.readUInt16LE(4);const sizes=[];
 for(let i=0;i<n;i++)sizes.push(ico[6+16*i]||256);
 for(const size of [16,32,48,256])assert.ok(sizes.includes(size),String(size));
 assert.match(read('desktop/main.mjs'),/icon:join\(root,'desktop\/planejatech\.ico'\)/);
 assert.match(read('desktop/policy.mjs'),/desktop\/planejatech\.ico/);
 const iss=read('packaging/desktop/installer.iss');
 assert.match(iss,/SetupIconFile=.*planejatech\.ico/);assert.match(iss,/IconFilename:.*planejatech\.ico/);
 assert.match(read('.github/workflows/planeja-desktop.yml'),/set-app-icon\.ps1/);
});
