import assert from 'node:assert/strict';
import {encodeExactDeepFixture} from './diagnostic-transport.mjs';
let nested=1;for(let i=0;i<4000;i++)nested={child:nested};
const cases=[{action:'save',expectedRevision:nested,draft:{title:'Fictício'}},{action:'approve',expectedRevision:nested},{action:'duplicate',sourceId:nested,sourceRevision:1},{action:'duplicate',sourceId:'fictício',sourceRevision:nested},{action:'save',draft:{unknown:nested}},{action:'save',draft:{scenes:[{unknown:nested,text:'Fictício'}]}}];
for(const c of cases)assert.equal(encodeExactDeepFixture(c),JSON.stringify(c));
console.log(JSON.stringify({encoding_byte_equal:true,cases:cases.length,depth:4000,platform:process.platform}));
