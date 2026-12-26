// Diagnostic-only deadlines; preserve the first real outcome without retry.
export class DeadlineError extends Error {
 constructor(operation){super('diagnostic operation deadline');this.name='DeadlineError';this.operation=operation}
}
export async function boundedOperation(operation,ms,fn){
 if(!Number.isInteger(ms)||ms<=0)throw TypeError('positive integer deadline required');
 let timer;
 const end=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new DeadlineError(operation)),ms)});
 try{return await Promise.race([Promise.resolve().then(fn),end])}
 finally{clearTimeout(timer)}
}
