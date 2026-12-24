import {flipFuses,getCurrentFuseWire,FuseVersion,FuseV1Options,FuseState} from '@electron/fuses';
const executable=process.argv[2];
if(!executable)throw Error('missing executable');
const off=[FuseV1Options.RunAsNode,FuseV1Options.EnableNodeOptionsEnvironmentVariable,FuseV1Options.GrantFileProtocolExtraPrivileges];
await flipFuses(executable,{version:FuseVersion.V1,...Object.fromEntries(off.map(f=>[f,false]))});
const actual=await getCurrentFuseWire(executable);
if(off.some(f=>actual[f]!==FuseState.DISABLE))throw Error('fuse not applied');
console.log('Electron binary fuses verified: RunAsNode, NodeOptions and file protocol extra privileges disabled');
