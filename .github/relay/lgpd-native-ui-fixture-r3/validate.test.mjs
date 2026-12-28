import test from 'node:test';import assert from 'node:assert/strict';import {validate} from './validate.mjs';
const x={schema:'lgpd-native-restart-fixture-v1',commit:'a'.repeat(40),run_id:'1',status:'passed',stage:'complete',initial_off:true,marked_before:true,confirmed_action_performed:false,process_absent:true,new_process:true,reopened_off:true,image:'user_api35_x86_64',cleanup:'confirmed',product:'not_tested',gate_effect:'none'};
test('positive exact process lifecycle',()=>assert.doesNotThrow(()=>validate(x)));
for(const k of ['initial_off','marked_before','process_absent','new_process','reopened_off'])test('no pass if '+k+' unobserved',()=>assert.throws(()=>validate({...x,[k]:false})));
test('confirmation must never occur',()=>assert.throws(()=>validate({...x,confirmed_action_performed:true})));
test('no raw data',()=>assert.throws(()=>validate({...x,pid:123})));
test('legitimate partial failed observation',()=>assert.doesNotThrow(()=>validate({...x,status:'failed',stage:'marked',marked_before:false,process_absent:false,new_process:false,reopened_off:false})));
test('preflight blocked',()=>assert.doesNotThrow(()=>validate({...x,status:'not_executed',stage:'sdk',image:'not_checked',initial_off:false,marked_before:false,process_absent:false,new_process:false,reopened_off:false})));
