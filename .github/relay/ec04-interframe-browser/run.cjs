const {chromium}=require(process.argv[2]+'/frontend/node_modules/playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
const root=process.argv[2],out=process.argv[3],folder=path.join(root,'.github','relay','ec04-interframe-browser');
const results=[],origin='http://127.0.0.1:8765';
const write=()=>fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({classification:'standalone-webcodecs-interframe-capability',results,productE2E:'NOT_RUN',formalGate:'NOT_RUN',release:false},null,2));
(async()=>{
 fs.mkdirSync(out,{recursive:true});write();
 const browser=await chromium.launch({headless:false,chromiumSandbox:true});
 try{
  for(const seconds of [1,2,10,60]){
   const item={seconds,status:'failed',stage:'navigation'},dir=path.join(out,'duration-'+seconds);results.push(item);fs.mkdirSync(dir);write();
   const context=await browser.newContext({acceptDownloads:true,viewport:{width:1000,height:900}}),page=await context.newPage();
   let outside=0;
   // Restrict the test page to its synthetic loopback assets. This is not OS isolation.
   await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==origin){outside++;return r.abort()}return r.continue()});
   try{
    await page.goto(origin+'/',{waitUntil:'load',timeout:20000});
    await page.locator('#seconds').selectOption(String(seconds));
    item.stage='encode';write();
    await page.getByRole('button',{name:'Encode synthetic frames',exact:true}).click({timeout:15000});
    await page.waitForFunction(()=>{const s=document.querySelector('#result').textContent;try{return ['failed','raw-packets-not-product-webm'].includes(JSON.parse(s).status)}catch{return false}},null,{timeout:135000});
    const result=JSON.parse(await page.locator('#result').textContent());
    fs.writeFileSync(path.join(dir,'browser-encode.json'),JSON.stringify(result,null,2));
    await page.screenshot({path:path.join(dir,'browser.png')});
    assert.equal(result.status,'raw-packets-not-product-webm');
    assert.equal(result.observedChunks,seconds*24);assert.equal(result.audioTracks,0);assert.equal(outside,0);
    item.stage='downloads';write();
    const save=async(label,file,expected)=>{
     const dl=page.waitForEvent('download',{timeout:20000});
     await page.getByRole('link',{name:label,exact:true}).click({timeout:15000});
     const d=await dl;assert.equal(d.suggestedFilename(),expected);await d.saveAs(file);
    };
    const raw=path.join(dir,'qa-interframe.ivf'),meta=path.join(dir,'qa-interframe.json');
    await save('Download raw IVF packets (QA only)',raw,'qa-interframe.ivf');
    await save('Download exact packet timestamp manifest (QA only)',meta,'qa-interframe.json');
    const bytes=fs.readFileSync(raw);assert.equal(bytes.length,result.bytes);assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),result.sha256);assert.equal(outside,0);
    item.stage='independent-verifier';write();
    const verified=cp.execFileSync('python3',[path.join(folder,'verify-browser-handoff.py'),raw,meta,path.join(dir,'qa-verified.webm')],{encoding:'utf8',timeout:140000,maxBuffer:65536});
    const v=JSON.parse(verified);assert.equal(v.productE2E,'NOT_RUN');assert.equal(v.frames,seconds*24);assert.equal(v.audioTracks,0);assert.equal(v.allBinaryIndexMarkersDecoded,true);
    fs.writeFileSync(path.join(dir,'independent.json'),JSON.stringify(v,null,2));item.status='observed-pass';item.stage='complete';item.independent=v;write();
   }catch(e){item.errorClass=e?.name==='AssertionError'?'assertion':'execution';item.pageOutsideRequests=outside;write();throw e}
   finally{await context.close()}
  }
 }finally{await browser.close();write()}
})().catch(e=>{console.error('Standalone capability failed, see retained stage evidence:',e?.name);process.exitCode=1;});
