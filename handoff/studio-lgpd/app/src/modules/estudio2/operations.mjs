import {invalid,mutate} from '../acompanhamento/common.mjs';

const countLimit=50000,bytesLimit=16*1024*1024,resultLimit=512;

// Receipts are shared by all Estúdio operations, including legacy receipts and
// reservations for uploads that were later aborted. The bounds are local store
// configuration, not input accepted through an API.
export function studioMutation(db,{operationLimitCount=countLimit,operationLimitBytes=bytesLimit}={}){
 if(!Number.isSafeInteger(operationLimitCount)||operationLimitCount<1||operationLimitCount>countLimit||
    !Number.isSafeInteger(operationLimitBytes)||operationLimitBytes<1||operationLimitBytes>bytesLimit)invalid('operationQuota');
 // The operations primary key begins with action. Bound scanning even when a
 // restored database from an older version has more than the permitted rows.
 const scope="action >= 'studio2.' AND action < 'studio2/'";
 const count=db.prepare(`SELECT count(*) AS n FROM (SELECT 1 FROM operations WHERE ${scope} LIMIT ?)`);
 const bytes=db.prepare(`SELECT coalesce(sum(length(CAST(action AS BLOB))+length(CAST(operation_id AS BLOB))+length(CAST(payload_hash AS BLOB))+length(CAST(result_json AS BLOB))),0) AS n FROM operations WHERE ${scope}`);
 return (action,input,work,replay)=>{
  if(!action.startsWith('studio2.'))invalid('operationQuota');
  // mutate checks the existing receipt/hash first and invokes work within its
  // write transaction. Thus replay/conflict still work at or above quota.
  return mutate(db,action,input,()=>{
   if(count.get(operationLimitCount).n>=operationLimitCount)invalid('operationQuota');
   const used=bytes.get().n;
   if(used>=operationLimitBytes)invalid('operationQuota');
   const result=work(),serialized=JSON.stringify(result.receipt);
   const resultBytes=Buffer.byteLength(serialized,'utf8');
   // The operation id is a validated UUID, and mutate stores a 64-byte hex
   // digest. Accounting includes keys and payload hash, not only result_json.
   const added=Buffer.byteLength(action,'utf8')+36+64+resultBytes;
   if(resultBytes>resultLimit||used+added>operationLimitBytes)invalid('operationQuota');
   // A failed size check rolls back the work and no receipt is inserted.
   return result;
  },replay);
 };
}
