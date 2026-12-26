const { chromium }=require(process.argv[2]+'/frontend/node_modules/playwright');
const {writeFileSync}=require('node:fs');
(async()=>{const browser=await chromium.launch({headless:false,chromiumSandbox:true});try{
 const page=await browser.newPage({viewport:{width:900,height:1000}});const logs=[];
 page.on('console',m=>{if(m.text().startsWith('EC04_'))logs.push(m.text())});
 await page.goto('http://127.0.0.1:8765/');
 for(const [label,n] of [['Play complete control',1],['Play truncated control',2]]){
  await page.getByRole('button',{name:label,exact:true}).click({timeout:15000});
  await page.waitForFunction(x=>globalThis.witnessResults.length===x,n,{timeout:22000});
 }
 const results=await page.evaluate(()=>globalThis.witnessResults);
 await page.screenshot({path:process.argv[3]+'/browser-witness.png'});
 writeFileSync(process.argv[3]+'/browser-witness.json',JSON.stringify({version:browser.version(),results,logs},null,2));
 }finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
