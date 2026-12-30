// Disposable Linux host fixture. Private IPC is test-driver authority, never HTTP.
import {createHostBoundary} from './host-boundary.mjs';
import {startLocalApplication} from '../app/src/runtime/local-app.mjs';
const host=await createHostBoundary(),mode=process.argv[3]??'none';
const killSelf=()=>process.kill(process.pid,'SIGKILL');
const node={...host.node,...(mode==='beforeCommit'?{guard:b=>{const result=host.node.guard(b);if(result)killSelf();return result}}:{}),...(mode==='afterCommit'?{readback:()=>killSelf()}:{})};
const release={schema:1,kind:'fixture',versionCode:100042,versionName:'6.5.100042-fixture',source:'1'.repeat(40)};
const app=await startLocalApplication({dataDirectory:process.argv[2],versionedTermsFixture:release,nativeLegalHost:node,nativeAttemptJournal:true,nativeJournalBinding:process.argv[4]??"required"});
process.send({ready:true,pid:process.pid,launchUrl:app.launchUrl,address:app.address});
process.on('message',async m=>{
 if(m.action==='mark')process.send({ok:host.ui.mark(m.id,true)});
 else if(m.action==='confirm')process.send({ok:host.ui.confirm(m.id)});
 else if(m.action==='cancel')process.send({ok:host.ui.cancelResult(m.id)});
 else if(m.action==='inventory')process.send({inventory:app.nativeJournalInventory?.()??null});
 else if(m.action==='stop'){await app.close();await host.close();process.send({closed:true});process.disconnect();}
});
