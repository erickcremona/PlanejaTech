import {readFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
function req(v){if(!v)throw Error('closed result rejected')}
export function validate(o){
 req(o&&Object.keys(o).sort().join('|')===['schema','commit','run_id','status','stage','initial_off','marked_before','confirmed_action_performed','process_absent','new_process','reopened_off','image','cleanup','product','gate_effect'].sort().join('|'));
 req(o.schema==='lgpd-native-restart-fixture-v1'&&/^[a-f0-9]{40}$/.test(o.commit)&&/^[0-9]{1,20}$/.test(o.run_id)&&o.product==='not_tested'&&o.gate_effect==='none'&&o.confirmed_action_performed===false);
 req(['passed','failed','not_executed'].includes(o.status)&&['setup','sdk','build','emulator','initial','marked','force_stop','restart','complete'].includes(o.stage)&&['user_api35_x86_64','not_checked'].includes(o.image)&&['confirmed','inconclusive'].includes(o.cleanup));
 const steps=[o.initial_off,o.marked_before,o.process_absent,o.new_process,o.reopened_off];req(steps.every(x=>typeof x==='boolean')&&steps.every((x,i)=>!x||steps.slice(0,i).every(Boolean)));
 if(o.status==='not_executed')req(steps.every(x=>!x));
 if(o.status==='passed')req(steps.every(Boolean)&&o.stage==='complete'&&o.image==='user_api35_x86_64'&&o.cleanup==='confirmed');
 return o;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const b=readFileSync(process.argv[2]);req(b.length<=32768);validate(JSON.parse(b));console.log('bounded fixture report only');}
