function axeAttachment(attachment){
 try{
  if(attachment?.name!=='axe-results'||attachment.contentType!=='application/json'||typeof attachment.body!=='string'||attachment.body.length>1024*1024)return false;
  const axe=JSON.parse(Buffer.from(attachment.body,'base64').toString('utf8')), url=new URL(axe.url);
  return axe.testEngine?.name==='axe-core'&&typeof axe.testEngine.version==='string'&&url.protocol==='http:'&&url.hostname==='127.0.0.1'&&Array.isArray(axe.violations)&&!axe.violations.length&&Array.isArray(axe.passes)&&axe.passes.length>0&&axe.passes.every(p=>typeof p.id==='string'&&Array.isArray(p.nodes)&&p.nodes.length>0);
 }catch{return false;}
}
// The Playwright stock JSON reporter, invoked once per explicit file. This
// attests results from the approved tests, not honesty of arbitrary test code.
export function inspectUiReport(report,file,accessibility){
 const failed={count:0,reason_code:accessibility?'ui_accessibility_failed':'ui_browser_failed'};
 if(!report||!Array.isArray(report.errors)||report.errors.length||!Array.isArray(report.suites))return failed;
 const stats=report.stats;
 if(!Number.isSafeInteger(stats?.expected)||stats.expected<1||stats.unexpected!==0||stats.flaky!==0||stats.skipped!==0)return failed;
 let count=0,valid=true,missingEvidence=false;
 function visit(suite){
  if(suite.file!==undefined&&suite.file!==file)valid=false;
  for(const spec of suite.specs??[]){
   if(spec.file!==file||!Array.isArray(spec.tests)||!spec.tests.length)valid=false;
   for(const test of spec.tests??[]){
    if(test.status!=='expected'||test.results?.length!==1||test.results[0].status!=='passed')valid=false;
    if(accessibility){
     const attachments=test.results?.[0]?.attachments;
     if(attachments===undefined||Array.isArray(attachments)&&!attachments.some(a=>a?.name==='axe-results'))missingEvidence=true;
     else if(!Array.isArray(attachments)||!attachments.some(axeAttachment))valid=false;
    }
    count++;
   }
  }
  for(const child of suite.suites??[])visit(child);
 }
 for(const suite of report.suites)visit(suite);
 if(!valid||count!==stats.expected)return failed;
 if(missingEvidence)return {count:0,reason_code:'ui_accessibility_evidence_missing'};
 return {count,reason_code:null};
}
export function parseUiReport(report,file,accessibility){
 return inspectUiReport(report,file,accessibility).count;
}
