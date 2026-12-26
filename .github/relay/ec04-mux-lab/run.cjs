const {chromium}=require(process.argv[2]+'/frontend/node_modules/playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const fixture=process.argv[3],out=process.argv[4],origin='http://127.0.0.1:8765';
(async()=>{
 const browser=await chromium.launch({headless:false,chromiumSandbox:true});
 try{
  const context=await browser.newContext({acceptDownloads:true,viewport:{width:1000,height:800}}),p=await context.newPage();
  let outside=0;await p.route('**/*',r=>{if(new URL(r.request().url()).origin!==origin){outside++;return r.abort()}return r.continue()});
  await p.goto(origin+'/',{waitUntil:'load',timeout:20000});
  await p.getByLabel('Raw fixture',{exact:true}).setInputFiles(path.join(fixture,'qa-interframe.ivf'));
  await p.getByLabel('Timestamp manifest',{exact:true}).setInputFiles(path.join(fixture,'qa-interframe.json'));
  await p.getByRole('button',{name:'Mux original packets',exact:true}).click({timeout:15000});
  await p.waitForFunction(()=>{try{const r=JSON.parse(document.querySelector('#result').textContent);return r.status==='failed'||r.classification==='standalone-mux-feasibility-unverified-output'}catch{return false}},null,{timeout:120000});
  const result=JSON.parse(await p.locator('#result').textContent());
  fs.writeFileSync(path.join(out,'browser-result.json'),JSON.stringify({...result,externalPageRequests:outside},null,2));await p.screenshot({path:path.join(out,'browser.png')});
  assert.equal(result.classification,'standalone-mux-feasibility-unverified-output');assert.equal(result.productE2E,'NOT_RUN');assert.equal(outside,0);
  const pending=p.waitForEvent('download',{timeout:20000});await p.getByRole('link',{name:'Download unpromoted QA WebM',exact:true}).click({timeout:15000});const d=await pending;
  assert.equal(d.suggestedFilename(),'candidate-unpromoted.webm');
  const dest=path.join(out,'candidate-unpromoted.webm');await d.saveAs(dest);
  const media=fs.readFileSync(dest);assert.equal(media.length,result.bytes);assert.equal(crypto.createHash('sha256').update(media).digest('hex'),result.sha256);assert.equal(outside,0);
 }finally{await browser.close()}
})().catch(e=>{console.error('Isolated mux capability failed:',e?.name);process.exitCode=1});
