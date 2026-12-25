// The reserved axe- namespace supports explicit states without accepting arbitrary
// attachment names. Every such attachment must satisfy the same evidence contract.
const isAxeName=name=>typeof name==='string'&&name.length<=64&&/^axe-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name);
function axeAttachment(attachment){
 try{
  if(!isAxeName(attachment?.name)||attachment.contentType!=='application/json'||typeof attachment.body!=='string'||attachment.body.length>1024*1024)return false;
  const decoded=Buffer.from(attachment.body,'base64');
  if(decoded.toString('base64')!==attachment.body)return false;
  const axe=JSON.parse(decoded.toString('utf8')), url=new URL(axe.url);
  return axe.testEngine?.name==='axe-core'&&typeof axe.testEngine.version==='string'&&axe.testEngine.version.trim().length>0&&url.protocol==='http:'&&url.hostname==='127.0.0.1'&&Array.isArray(axe.violations)&&!axe.violations.length&&Array.isArray(axe.passes)&&axe.passes.length>0&&axe.passes.every(p=>typeof p.id==='string'&&Array.isArray(p.nodes)&&p.nodes.length>0);
 }catch{return false;}
}
function axeEvidence(attachments){
 if(attachments===undefined)return 'missing';
 if(!Array.isArray(attachments))return 'invalid';
 const names=new Set();
 for(const attachment of attachments){
  const name=attachment?.name;
  if(typeof name!=='string'||!name.startsWith('axe-'))continue;
  if(!isAxeName(name)||names.has(name)||!axeAttachment(attachment))return 'invalid';
  names.add(name);
 }
 return names.size?'valid':'missing';
}
// The Playwright stock JSON reporter, invoked once per explicit file. This
// attests results from the approved tests, not honesty of arbitrary test code.
export function parseUiReport(report,file,accessibility){
 if(!report||!Array.isArray(report.errors)||report.errors.length||!Array.isArray(report.suites))return 0;
 const stats=report.stats;
 if(!Number.isSafeInteger(stats?.expected)||stats.expected<1||stats.unexpected!==0||stats.flaky!==0||stats.skipped!==0)return 0;
 let count=0,valid=true;
 function visit(suite){
  if(suite.file!==undefined&&suite.file!==file)valid=false;
  for(const spec of suite.specs??[]){
   if(spec.file!==file||!Array.isArray(spec.tests)||!spec.tests.length)valid=false;
   for(const test of spec.tests??[]){
    if(test.status!=='expected'||test.results?.length!==1||test.results[0].status!=='passed')valid=false;
    if(accessibility&&axeEvidence(test.results?.[0]?.attachments)!=='valid')valid=false;
    count++;
   }
  }
  for(const child of suite.suites??[])visit(child);
 }
 for(const suite of report.suites)visit(suite);
 return valid&&count===stats.expected?count:0;
}
