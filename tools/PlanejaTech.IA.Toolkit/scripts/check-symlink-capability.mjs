import { symlinkCapability } from './lib/host-capabilities.mjs';

const capability = symlinkCapability();
console.log(JSON.stringify(capability));
if (capability.status !== 'available') process.exitCode = 1;
