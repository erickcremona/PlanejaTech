import {readFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const ids=['initial_off','programmatic_autofill','accessibility_click','touch_click','keyboard_click','refuse_and_back','recreate_while_marked','background_reopen','finish_reopen'];
function req(v){if(!v)throw Error('closed report rejected')}
export function validate(o){
 req(o&&Object.keys(o).sort().join('|')===['schema','commit','run_id','status','stage','scenarios','callback_count','process_restart','image','cleanup','product','gate_effect'].sort().join('|'));
 req(o.schema==='lgpd-native-ui-fixture-v1'&&/^[a-f0-9]{40}$/.test(o.commit)&&/^[0-9]{1,20}$/.test(o.run_id)&&o.product==='not_tested'&&o.gate_effect==='none');
 req(['passed','failed','not_executed'].includes(o.status)&&['setup','sdk','build','emulator','instrumentation','restart','complete',...ids].includes(o.stage));
 req(Array.isArray(o.scenarios)&&o.scenarios.length<=ids.length&&o.scenarios.every((x,i)=>x===ids[i]));
 req(Number.isInteger(o.callback_count)&&o.callback_count>=0&&o.callback_count<=20&&['passed','failed','not_observed'].includes(o.process_restart)&&['user_api35_x86_64','not_checked'].includes(o.image)&&['confirmed','inconclusive'].includes(o.cleanup));
 if(o.status==='not_executed')req(o.scenarios.length===0&&o.callback_count===0&&o.process_restart==='not_observed');
 if(o.status==='passed')req(o.stage==='complete'&&o.scenarios.length===ids.length&&o.callback_count===3&&o.process_restart==='passed'&&o.image==='user_api35_x86_64'&&o.cleanup==='confirmed');
 return o;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const b=readFileSync(process.argv[2]);req(b.length<=32768);validate(JSON.parse(b));console.log('bounded fixture report only');}
