// Disposable fixture only. IPC is test driver authority, never HTTP/HTML.
import {createHostBoundary} from './host-boundary.mjs';
import {startLocalApplication} from '../app/src/runtime/local-app.mjs';
const release={schema:1,kind:'fixture',versionCode:100042,versionName:'6.5.100042-fixture',source:'1'.repeat(40)};
const host=await createHostBoundary();
const app=await startLocalApplication({dataDirectory:process.argv[2],versionedTermsFixture:release,nativeLegalHost:host.node});
process.send({ready:true,pid:process.pid,launchUrl:app.launchUrl,address:app.address});
process.on('message',async m=>{
 if(m.action==='mark')process.send({ok:host.ui.mark(m.id,true)});
 else if(m.action==='confirm')process.send({ok:host.ui.confirm(m.id)});
 else if(m.action==='stop'){await app.close();await host.close();process.send({closed:true});process.disconnect();}
});
