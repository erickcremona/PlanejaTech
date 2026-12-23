import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
assert.equal(process.platform,'win32');
assert.equal(process.cwd().toLowerCase(),resolve(dirname(fileURLToPath(import.meta.url)),'../..').toLowerCase());
assert.equal(process.argv.length,2);
for(const k of ['NODE_OPTIONS','NODE_PATH','ELECTRON_RUN_AS_NODE'])assert.equal(process.env[k],undefined);
process.exitCode=23;
