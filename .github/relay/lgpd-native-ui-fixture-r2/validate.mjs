import {readFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const ids=['touch_click','keyboard_click','refuse_and_back','recreate_while_marked','background_reopen','finish_reopen'];
const stageList=['setup','sdk','build','emulator','instrumentation','restart','complete','legacy_initial','control_reopen','control_ready','legacy_check_state','legacy_confirm_state','corrected_reopen','corrected_check_state','corrected_confirm_callback','keyboard_reopen','keyboard_focus_check','keyboard_check_click','keyboard_check_state','keyboard_focus_confirm','keyboard_confirm_click','keyboard_confirm_callback',...ids,...['control','legacy_check','legacy_confirm','corrected_check','corrected_confirm'].flatMap(p=>['bounds','down','up'].map(x=>p+'_'+x))];
function req(v){if(!v)throw Error('closed report rejected')}
const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
const click=a=>Array.isArray(a)&&a[0]===1&&a[1]===1&&a[2]===1;
const consumed=a=>same(a,[1,1,0,0,1]);
export function validate(o){
 req(o&&Object.keys(o).sort().join('|')===['schema','commit','run_id','status','stage','scenarios','callback_count','process_restart','image','cleanup','product','gate_effect','baseline_callbacks','baseline_finding','control_tap','old_checkbox','old_confirm','new_checkbox','new_confirm'].sort().join('|'));
 req(o.schema==='lgpd-native-ui-fixture-v2'&&/^[a-f0-9]{40}$/.test(o.commit)&&/^[0-9]{1,20}$/.test(o.run_id)&&o.product==='not_tested'&&o.gate_effect==='none');
 req(['passed','failed','not_executed'].includes(o.status)&&stageList.includes(o.stage));
 req(Array.isArray(o.scenarios)&&o.scenarios.length<=ids.length&&o.scenarios.every((x,i)=>x===ids[i]));
 req(Number.isInteger(o.callback_count)&&o.callback_count>=0&&o.callback_count<=20&&[0,1].includes(o.baseline_callbacks)&&typeof o.control_tap==='boolean');
 req(['passed','failed','not_observed'].includes(o.process_restart)&&['user_api35_x86_64','not_checked'].includes(o.image)&&['confirmed','inconclusive'].includes(o.cleanup));
 for(const a of [o.old_checkbox,o.old_confirm,o.new_checkbox,o.new_confirm]) req(a===null||Array.isArray(a)&&a.length===5&&a.slice(0,3).every(x=>Number.isInteger(x)&&x>=0&&x<=20)&&a.slice(3).every(x=>[0,1].includes(x)));
 req(['not_observed','focus_consumed_checkbox','focus_consumed_confirm','not_reproduced'].includes(o.baseline_finding));
 if(o.baseline_finding==='focus_consumed_checkbox')req(o.control_tap&&o.baseline_callbacks===0&&consumed(o.old_checkbox)&&o.old_confirm===null);
 if(o.baseline_finding==='focus_consumed_confirm')req(o.control_tap&&o.baseline_callbacks===0&&click(o.old_checkbox)&&consumed(o.old_confirm));
 if(o.baseline_finding==='not_reproduced')req(o.control_tap&&o.baseline_callbacks===1&&click(o.old_checkbox)&&click(o.old_confirm));
 if(o.scenarios.includes('touch_click'))req(o.baseline_finding!=='not_observed'&&click(o.new_checkbox)&&click(o.new_confirm)&&o.callback_count>=o.baseline_callbacks+1);
 if(o.status==='not_executed')req(o.scenarios.length===0&&o.callback_count===0&&o.process_restart==='not_observed'&&o.baseline_finding==='not_observed');
 if(o.status==='passed')req(o.stage==='complete'&&o.scenarios.length===ids.length&&o.callback_count===o.baseline_callbacks+2&&o.process_restart==='passed'&&o.image==='user_api35_x86_64'&&o.cleanup==='confirmed');
 return o;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const b=readFileSync(process.argv[2]);req(b.length<=32768);validate(JSON.parse(b));console.log('bounded fixture report only');}
